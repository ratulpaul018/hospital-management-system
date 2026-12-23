from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, Field

from .. import scheduling
from ..auth import DB, User, current_user, require
from ..db import one, rows

r = APIRouter(prefix="/api/appointments")
LIST = """select a.id, a.patient_id, a.doctor_id, a.starts_at, a.ends_at, a.visit_type, a.status, a.serial_no, a.source,
    p.full_name as patient, p.phone, p.identity_verified_at is not null as verified, d.full_name as doctor, s.name as specialty, s.name_bn as specialty_bn,
    exists (select 1 from reviews r where r.appointment_id = a.id) as reviewed
    from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join specialties s on s.id = d.specialty_id """


def owned(conn, user: User, appt_id: str) -> dict:
    a = one(conn, "select * from appointments where id::text = %s", appt_id)
    if not a or (user.role == "patient" and str(a["patient_id"]) != user.patient_id) or \
            (user.role == "doctor" and str(a["doctor_id"]) != user.doctor_id) or user.role in ("auditor",):
        raise HTTPException(404, "Appointment not found")
    return a


@r.get("")
def list_appointments(start: date | None = None, end: date | None = None, user: User = Depends(current_user), conn=DB):
    if user.role == "patient":
        return rows(conn, LIST + "where a.patient_id = %s order by a.starts_at desc limit 200", user.patient_id) if user.patient_id else []
    if user.role == "auditor":
        raise HTTPException(403, "Your role does not allow this action.")
    start = start or scheduling.today()
    lo = datetime.combine(start, datetime.min.time(), scheduling.tz())
    hi = datetime.combine((end or start) + timedelta(days=1), datetime.min.time(), scheduling.tz())
    if user.role == "doctor":
        return rows(conn, LIST + "where a.doctor_id = %s and a.starts_at >= %s and a.starts_at < %s order by a.starts_at", user.doctor_id, lo, hi)
    return rows(conn, LIST + "where a.starts_at >= %s and a.starts_at < %s order by a.starts_at limit 1000", lo, hi)


class Booking(BaseModel):
    doctor_id: str
    starts_at: AwareDatetime
    visit_type: Literal["Consultation", "Follow-up", "Review"] = "Consultation"
    patient_id: str | None = None


@r.post("", status_code=201)
def book(b: Booking, user: User = Depends(require("patient", "receptionist", "nurse", "admin")), conn=DB):
    if user.role == "patient":
        if not user.patient_id:
            raise HTTPException(409, "PROFILE_REQUIRED")
        pid, source = user.patient_id, "web"
    else:
        if not b.patient_id or not one(conn, "select 1 from patients where id::text = %s", b.patient_id):
            raise HTTPException(422, "Choose a patient.")
        pid, source = b.patient_id, "front_desk"
    return scheduling.book(conn, user, pid, b.doctor_id, b.starts_at, b.visit_type, source)


class Move(BaseModel):
    starts_at: AwareDatetime


@r.post("/{appt_id}/reschedule")
def reschedule(appt_id: str, b: Move, user: User = Depends(current_user), conn=DB):
    return scheduling.reschedule(conn, user, owned(conn, user, appt_id), b.starts_at)


class Status(BaseModel):
    status: Literal["checked_in", "in_consultation", "completed", "cancelled", "no_show"]


@r.post("/{appt_id}/status")
def status(appt_id: str, b: Status, user: User = Depends(current_user), conn=DB):
    owned(conn, user, appt_id)
    if user.role == "patient" and b.status != "cancelled":
        raise HTTPException(403, "Your role does not allow this action.")
    if user.role == "receptionist" and b.status in ("in_consultation", "completed"):
        raise HTTPException(403, "Only clinical staff can do this.")
    scheduling.set_status(conn, user, appt_id, b.status)
    return {"ok": True}


class Review(BaseModel):
    rating: int = Field(ge=1, le=5)


@r.post("/{appt_id}/review")
def review(appt_id: str, b: Review, user: User = Depends(require("patient")), conn=DB):
    a = owned(conn, user, appt_id)
    if a["status"] != "completed":
        raise HTTPException(409, "You can rate a visit after it is completed.")
    conn.execute("insert into reviews (appointment_id, doctor_id, rating) values (%s,%s,%s) on conflict (appointment_id) do update set rating = excluded.rating",
                 (a["id"], a["doctor_id"], b.rating))
    return {"ok": True}
