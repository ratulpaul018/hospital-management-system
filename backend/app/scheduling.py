"""Slots, booking and status changes. Every availability answer in the product comes from here."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from psycopg import errors

from .audit import audit
from .config import settings
from .db import one, rows
from .notify import notify_patient

LEAD = timedelta(minutes=30)
HORIZON_DAYS = 60
NEXT = {
    "confirmed": {"checked_in", "cancelled", "no_show"},
    "checked_in": {"in_consultation", "completed", "cancelled"},
    "in_consultation": {"completed"},
}


def tz() -> ZoneInfo:
    return ZoneInfo(settings().clinic_timezone)


def today() -> date:
    return datetime.now(tz()).date()


def slots(conn, doctor_id, start: date, days: int = 1) -> list[datetime]:
    doctor = one(conn, "select consultation_minutes from doctors where id = %s and is_active", doctor_id)
    if not doctor:
        return []
    start = max(start, today())
    end = min(start + timedelta(days=days), today() + timedelta(days=HORIZON_DAYS + 1))
    lo, hi = (datetime.combine(d, datetime.min.time(), tz()) for d in (start, end))
    busy = rows(conn, """
        select starts_at, ends_at from appointments
         where doctor_id = %s and status not in ('cancelled','no_show') and starts_at < %s and ends_at > %s
        union all
        select starts_at, ends_at from doctor_time_off where doctor_id = %s and starts_at < %s and ends_at > %s""",
        doctor_id, hi, lo, doctor_id, hi, lo)
    sched = rows(conn, "select * from doctor_schedules where doctor_id = %s order by start_time", doctor_id)
    step = timedelta(minutes=doctor["consultation_minutes"])
    earliest = datetime.now(timezone.utc) + LEAD
    out = []
    for i in range((end - start).days):
        day = start + timedelta(days=i)
        for s in sched:
            if s["weekday"] != day.weekday():
                continue
            t = datetime.combine(day, s["start_time"], tz())
            stop = datetime.combine(day, s["end_time"], tz())
            while t + step <= stop:
                if t >= earliest and not any(b["starts_at"] < t + step and b["ends_at"] > t for b in busy):
                    out.append(t)
                t += step
    return sorted(set(out))


def next_slot(conn, doctor_id) -> datetime | None:
    for week in range(3):
        found = slots(conn, doctor_id, today() + timedelta(days=7 * week), 7)
        if found:
            return found[0]
    return None


def when_text(dt: datetime) -> str:
    return dt.astimezone(tz()).strftime("%a %d %b %Y, %I:%M %p")


def _notify(conn, appt_id, event: str, suffix: str = ""):
    a = one(conn, """select a.*, d.full_name as doctor from appointments a join doctors d on d.id = a.doctor_id
                     where a.id = %s""", appt_id)
    notify_patient(conn, a["patient_id"], event, f"{event}:{appt_id}{suffix}",
                   doctor=a["doctor"], when=when_text(a["starts_at"]), serial=a["serial_no"])


def _write_slot(conn, doctor_id, starts_at: datetime, save):
    """Locks the doctor's day, re-checks the slot, then writes. The exclusion constraint is the final guard."""
    if starts_at.tzinfo is None:
        raise HTTPException(422, "Time zone is required")
    day = starts_at.astimezone(tz()).date()
    conn.execute("select pg_advisory_xact_lock(hashtextextended(%s, 0))", (f"{doctor_id}:{day}",))
    if starts_at not in slots(conn, doctor_id, day):
        raise HTTPException(409, "That time is no longer available. Please choose another.")
    lo = datetime.combine(day, datetime.min.time(), tz())
    serial = one(conn, "select coalesce(max(serial_no), 0) + 1 as n from appointments where doctor_id = %s and starts_at >= %s and starts_at < %s",
                 doctor_id, lo, lo + timedelta(days=1))["n"]
    minutes = one(conn, "select consultation_minutes as m from doctors where id = %s", doctor_id)["m"]
    try:
        with conn.transaction():
            return save(starts_at + timedelta(minutes=minutes), serial)
    except errors.ExclusionViolation:
        raise HTTPException(409, "That time overlaps another appointment. Please choose another.")


def book(conn, user, patient_id, doctor_id, starts_at: datetime, visit_type="Consultation", source="web") -> dict:
    appt = _write_slot(conn, doctor_id, starts_at, lambda end, serial: one(conn, """
        insert into appointments (patient_id, doctor_id, starts_at, ends_at, visit_type, serial_no, source, created_by)
        values (%s,%s,%s,%s,%s,%s,%s,%s) returning id, starts_at, serial_no, status""",
        patient_id, doctor_id, starts_at, end, visit_type, serial, source, user.id))
    audit(conn, user, "appointment.booked", "appointment", appt["id"], source=source)
    _notify(conn, appt["id"], "appointment_confirmed")
    return appt


def reschedule(conn, user, appt: dict, starts_at: datetime) -> dict:
    if appt["status"] != "confirmed":
        raise HTTPException(409, "Only confirmed appointments can be moved.")
    new = _write_slot(conn, appt["doctor_id"], starts_at, lambda end, serial: one(conn, """
        update appointments set starts_at = %s, ends_at = %s, serial_no = %s, updated_at = now()
        where id = %s and status = 'confirmed' returning id, starts_at, serial_no, status""",
        starts_at, end, serial, appt["id"]))
    if not new:
        raise HTTPException(409, "This appointment has just changed. Refresh and try again.")
    audit(conn, user, "appointment.rescheduled", "appointment", appt["id"])
    _notify(conn, appt["id"], "appointment_confirmed", f":{int(starts_at.timestamp())}")
    return new


def set_status(conn, user, appt_id, status: str) -> None:
    appt = one(conn, "select status from appointments where id = %s for update", appt_id)
    if not appt:
        raise HTTPException(404, "Appointment not found")
    if status not in NEXT.get(appt["status"], set()):
        raise HTTPException(409, f"Cannot change {appt['status']} to {status}.")
    conn.execute("update appointments set status = %s, updated_at = now() where id = %s", (status, appt_id))
    audit(conn, user, f"appointment.{status}", "appointment", appt_id)
    if status == "cancelled":
        _notify(conn, appt_id, "appointment_cancelled")
