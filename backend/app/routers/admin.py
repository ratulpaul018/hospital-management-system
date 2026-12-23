"""Users, clinic setup, automation monitoring, audit and analytics, plus the endpoints n8n calls."""
import csv
import hmac
import io
from datetime import time
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Response
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, EmailStr, Field

from .. import llm, notify, scheduling
from ..audit import audit
from ..auth import DB, User, require
from ..config import settings
from ..db import one, rows, setting

r = APIRouter(prefix="/api/admin")
ADMIN = require("admin")
Role = Literal["patient", "doctor", "receptionist", "nurse", "admin", "auditor"]


# ---------- users ----------
@r.get("/users")
def users(user: User = Depends(ADMIN), conn=DB):
    return rows(conn, """select u.id, u.email, u.full_name, u.role, u.is_active, u.created_at, d.id as doctor_id, d.full_name as doctor_profile
        from users u left join doctors d on d.user_id = u.id order by (u.role = 'patient'), u.role, u.email limit 500""")


class Invite(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    role: Literal["doctor", "receptionist", "nurse", "admin", "auditor"]


def supabase_admin(method: str, path: str, **kw) -> dict:
    s = settings()
    try:
        res = httpx.request(method, f"{s.auth_base}{path}", timeout=20, headers={
            "apikey": s.supabase_secret_key, "Authorization": f"Bearer {s.supabase_secret_key}"}, **kw)
    except httpx.HTTPError:
        raise HTTPException(502, "Supabase Auth could not be reached.")
    if res.status_code >= 400:
        body = res.json() if "json" in res.headers.get("content-type", "") else {}
        raise HTTPException(400 if res.status_code < 500 else 502, f"Supabase: {body.get('msg') or body.get('message') or res.status_code}")
    return res.json()


@r.post("/users", status_code=201)
def invite(b: Invite, user: User = Depends(ADMIN), conn=DB):
    if one(conn, "select 1 from users where lower(email) = lower(%s)", b.email):
        raise HTTPException(409, "This email already has an account. Change its role in the list instead.")
    created = supabase_admin("POST", "/invite", params={"redirect_to": f"{settings().public_url}/reset-password"},
                             json={"email": b.email, "data": {"full_name": b.full_name}})
    conn.execute("insert into users (id, email, full_name, role) values (%s,%s,%s,%s) on conflict (id) do update set role = excluded.role, full_name = excluded.full_name",
                 (created["id"], b.email.lower(), b.full_name, b.role))
    audit(conn, user, "user.invited", "user", created["id"], role=b.role)
    return {"id": created["id"]}


class UserPatch(BaseModel):
    role: Role | None = None
    is_active: bool | None = None


@r.patch("/users/{uid}")
def patch_user(uid: str, b: UserPatch, user: User = Depends(ADMIN), conn=DB):
    if uid == user.id:
        raise HTTPException(409, "You cannot change your own role or disable yourself.")
    n = conn.execute("update users set role = coalesce(%s::user_role, role), is_active = coalesce(%s, is_active) where id::text = %s", (b.role, b.is_active, uid)).rowcount
    if not n:
        raise HTTPException(404, "User not found")
    audit(conn, user, "user.changed", "user", uid, **b.model_dump(exclude_none=True))
    return {"ok": True}


# ---------- clinic setup ----------
class Shift(BaseModel):
    weekday: int = Field(ge=0, le=6)
    start_time: time
    end_time: time


class DoctorIn(BaseModel):
    full_name: str = Field(min_length=3, max_length=120)
    title: str = Field(min_length=2, max_length=120)
    specialty_id: int
    qualifications: str = Field("", max_length=300)
    bio: str = Field("", max_length=2000)
    consultation_minutes: int = Field(20, ge=5, le=180)
    fee_bdt: float | None = Field(None, ge=0)
    is_active: bool = True
    user_id: str | None = None
    schedule: list[Shift] = Field(default=[], max_length=30)


@r.get("/doctors")
def doctors(user: User = Depends(ADMIN), conn=DB):
    out = rows(conn, "select d.*, s.name as specialty from doctors d join specialties s on s.id = d.specialty_id order by d.full_name")
    for d in out:
        d["schedule"] = rows(conn, "select weekday, start_time, end_time from doctor_schedules where doctor_id = %s order by weekday, start_time", d["id"])
    return out


def _save_doctor(conn, user, b: DoctorIn, did: str | None):
    if b.user_id and not one(conn, "select 1 from users where id::text = %s and role = 'doctor'", b.user_id):
        raise HTTPException(422, "The linked login must have the doctor role.")
    if any(s.end_time <= s.start_time for s in b.schedule):
        raise HTTPException(422, "Each shift must end after it starts.")
    v = (b.full_name, b.title, b.specialty_id, b.qualifications, b.bio, b.consultation_minutes, b.fee_bdt, b.is_active, b.user_id or None)
    if did:
        d = one(conn, """update doctors set full_name=%s, title=%s, specialty_id=%s, qualifications=%s, bio=%s, consultation_minutes=%s, fee_bdt=%s, is_active=%s, user_id=%s
                         where id::text = %s returning id""", *v, did)
        if not d:
            raise HTTPException(404, "Doctor not found")
    else:
        d = one(conn, """insert into doctors (full_name, title, specialty_id, qualifications, bio, consultation_minutes, fee_bdt, is_active, user_id)
                         values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id""", *v)
    conn.execute("delete from doctor_schedules where doctor_id = %s", (d["id"],))
    for s in b.schedule:
        conn.execute("insert into doctor_schedules (doctor_id, weekday, start_time, end_time) values (%s,%s,%s,%s)", (d["id"], s.weekday, s.start_time, s.end_time))
    audit(conn, user, "doctor.saved", "doctor", d["id"])
    return d


@r.post("/doctors", status_code=201)
def add_doctor(b: DoctorIn, user: User = Depends(ADMIN), conn=DB):
    return _save_doctor(conn, user, b, None)


@r.put("/doctors/{did}")
def edit_doctor(did: str, b: DoctorIn, user: User = Depends(ADMIN), conn=DB):
    return _save_doctor(conn, user, b, did)


class TimeOff(BaseModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime


@r.post("/doctors/{did}/time-off", status_code=201)
def time_off(did: str, b: TimeOff, user: User = Depends(require("admin", "receptionist")), conn=DB):
    if b.ends_at <= b.starts_at:
        raise HTTPException(422, "The end must be after the start.")
    conn.execute("insert into doctor_time_off (doctor_id, starts_at, ends_at) values (%s,%s,%s)", (did, b.starts_at, b.ends_at))
    clash = one(conn, "select count(*) as n from appointments where doctor_id::text = %s and status = 'confirmed' and starts_at < %s and ends_at > %s", did, b.ends_at, b.starts_at)["n"]
    audit(conn, user, "doctor.time_off", "doctor", did)
    return {"appointments_to_move": clash}


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    name_bn: str = Field("", max_length=120)
    description: str = Field("", max_length=500)
    price_bdt: float | None = Field(None, ge=0)
    is_active: bool = True


@r.get("/services")
def services(user: User = Depends(ADMIN), conn=DB):
    return rows(conn, "select * from services order by name")


@r.post("/services", status_code=201)
def add_service(b: ServiceIn, user: User = Depends(ADMIN), conn=DB):
    s = one(conn, """insert into services (name, name_bn, description, price_bdt, is_active) values (%s,%s,%s,%s,%s)
        on conflict (name) do update set name_bn = excluded.name_bn, description = excluded.description, price_bdt = excluded.price_bdt, is_active = excluded.is_active returning id""",
        b.name, b.name_bn, b.description, b.price_bdt, b.is_active)
    audit(conn, user, "service.saved", "service", s["id"], price=b.price_bdt)
    return s


class Clinic(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    phone: str = Field("", max_length=40)
    address: str = Field("", max_length=300)
    emergency_number: str = Field("999", pattern=r"^[0-9+ -]{2,20}$")


@r.put("/clinic")
def clinic(b: Clinic, user: User = Depends(ADMIN), conn=DB):
    conn.execute("update app_settings set value = %s, updated_at = now() where key = 'clinic'", (Jsonb(b.model_dump()),))
    audit(conn, user, "clinic.changed", "setting", "clinic")
    return {"ok": True}


class Switch(BaseModel):
    enabled: bool


@r.put("/ai")
def ai_switch(b: Switch, user: User = Depends(require("admin", "doctor")), conn=DB):
    conn.execute("update app_settings set value = %s, updated_at = now() where key = 'ai_enabled'", (Jsonb(b.enabled),))
    audit(conn, user, "ai.enabled" if b.enabled else "ai.disabled", "setting", "ai_enabled")
    return {"ok": True}


# ---------- overview, automation, audit ----------
@r.get("/overview")
def overview(user: User = Depends(ADMIN), conn=DB):
    zone = settings().clinic_timezone
    counts = one(conn, """select (select count(*) from patients) as patients,
        (select count(*) from appointments where date_trunc('month', starts_at at time zone %(z)s) = date_trunc('month', now() at time zone %(z)s) and status <> 'cancelled') as appointments,
        (select count(*) from escalations where status = 'open') as alerts,
        (select count(*) from outbox_events where event_type like '%%reminder' and status = 'delivered') as delivered,
        (select count(*) from outbox_events where event_type like '%%reminder' and status in ('delivered','failed','dead')) as finished,
        (select count(*) from follow_ups where status = 'pending') as follow_ups,
        (select count(*) from appointments where status = 'no_show') as no_shows,
        (select count(*) from appointments where status in ('completed','no_show')) as closed""".replace("%(z)s", "%s"), zone, zone)
    trend = rows(conn, """select to_char(m, 'Mon') as label, (select count(*) from appointments a where a.status <> 'cancelled'
        and date_trunc('month', a.starts_at at time zone %s) = m) as value
        from generate_series(date_trunc('month', now() at time zone %s) - interval '5 months', date_trunc('month', now() at time zone %s), interval '1 month') m order by m""", zone, zone, zone)
    return {**counts, "trend": trend, "n8n_configured": bool(settings().n8n_webhook_url), "ai_enabled": setting(conn, "ai_enabled"), "ai_provider": llm.provider(),
            "activity": rows(conn, "select action, at from audit_logs where action not like '%viewed' and action not like '%opened' or action = 'escalation.opened' order by id desc limit 6")}


@r.get("/automation")
def automation(user: User = Depends(require("admin", "auditor")), conn=DB):
    return {"n8n_configured": bool(settings().n8n_webhook_url), "sms_enabled": settings().sms_enabled,
            "counts": rows(conn, "select event_type, status, count(*) as n from outbox_events where created_at > now() - interval '30 days' group by 1, 2 order by 1, 2"),
            "events": rows(conn, """select id, event_type, channel, regexp_replace(recipient, '^(.{2}).*(@.*|.{2})$', '\\1***\\2') as recipient, status, attempts, last_error, created_at, delivered_at
                                   from outbox_events order by created_at desc limit 100"""),
            "ai": rows(conn, """select agent, count(*) as turns, count(*) filter (where escalated) as escalated, count(*) filter (where grounded = false) as no_source,
                               count(*) filter (where injection_suspected) as injection, round(avg(latency_ms))::int as avg_ms
                               from ai_events where created_at > now() - interval '30 days' group by agent order by turns desc""")}


@r.post("/automation/{event_id}/retry")
def retry(event_id: str, user: User = Depends(ADMIN), conn=DB):
    n = conn.execute("update outbox_events set status = 'pending', attempts = 0, next_attempt_at = now() where id::text = %s and status in ('failed','dead')", (event_id,)).rowcount
    if not n:
        raise HTTPException(409, "Only failed notifications can be retried.")
    audit(conn, user, "notification.retried", "outbox_event", event_id)
    return {"ok": True}


@r.get("/audit")
def audit_log(action: str = "", before: int = 0, user: User = Depends(require("admin", "auditor")), conn=DB):
    return rows(conn, """select l.id, l.at, l.actor_role, coalesce(u.email, '') as actor, l.action, l.entity, l.entity_id, l.ip, l.meta from audit_logs l
        left join users u on u.id = l.actor_id where l.action ilike %s and (%s = 0 or l.id < %s) order by l.id desc limit 100""", f"%{action}%", before, before)


@r.get("/reports/appointments.csv")
def report(user: User = Depends(ADMIN), conn=DB):
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["date", "doctor", "specialty", "visit_type", "status", "source"])  # operational data only, no patient names
    for a in rows(conn, """select a.starts_at, d.full_name, s.name, a.visit_type, a.status, a.source from appointments a
            join doctors d on d.id = a.doctor_id join specialties s on s.id = d.specialty_id order by a.starts_at"""):
        w.writerow([scheduling.when_text(a["starts_at"]), a["full_name"], a["name"], a["visit_type"], a["status"], a["source"]])
    audit(conn, user, "report.exported", "report", "appointments")
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="appointments.csv"'})


# ---------- called by n8n ----------
hook = APIRouter(prefix="/api/automation/n8n")


def from_n8n(x_hms_secret: str = Header("")):
    s = settings().n8n_shared_secret
    if not s or not hmac.compare_digest(x_hms_secret.encode(), s.encode()):
        raise HTTPException(401, "Bad secret")


class Result(BaseModel):
    event_id: str
    status: Literal["delivered", "failed"]
    error: str | None = Field(None, max_length=5000)


@hook.post("/callback", dependencies=[Depends(from_n8n)])
def callback(b: Result, conn=DB):
    changed = notify.record_result(conn, b.event_id, b.status == "delivered", b.error)
    return {"recorded": changed}


@hook.get("/summary", dependencies=[Depends(from_n8n)])
def summary(conn=DB):
    """Counts only. No patient data leaves through this endpoint."""
    zone = settings().clinic_timezone
    s = one(conn, """select (select count(*) from appointments where (starts_at at time zone %s)::date = (now() at time zone %s)::date and status <> 'cancelled') as visits_today,
        (select count(*) from escalations where status = 'open') as open_cases, (select count(*) from tasks where status = 'open') as open_tasks,
        (select count(*) from outbox_events where status = 'dead') as undelivered,
        (select count(*) from outbox_events where status = 'dead' and created_at > now() - interval '1 day') as undelivered_today,
        (select count(*) from kb_documents where status = 'approved' and expires_at < current_date + 14) as documents_expiring""", zone, zone)
    return {**s, "admin_emails": ",".join(x["email"] for x in rows(conn, "select email from users where role = 'admin' and is_active")),
            "clinic": (setting(conn, "clinic") or {}).get("name", "Clinic")}


# ---------- the same n8n calls, at the addresses the n8n Cloud workflows use ----------
cloud = APIRouter(prefix="/api", dependencies=[Depends(from_n8n)])


class CloudResult(BaseModel):
    notification_id: str
    status: Literal["delivered", "failed"]


@cloud.post("/notifications/callback")
def cloud_callback(b: CloudResult, conn=DB):
    return {"recorded": notify.record_result(conn, b.notification_id, b.status == "delivered", None)}


@cloud.get("/notifications/undelivered-summary")
def cloud_undelivered(conn=DB):
    s = summary(conn)
    return {"count": s["undelivered_today"], "admin_emails": s["admin_emails"]}


@cloud.get("/metrics/daily-summary")
def cloud_daily(conn=DB):
    s = summary(conn)
    zone = settings().clinic_timezone
    done = one(conn, """select count(*) as n from appointments where status = 'completed'
        and (starts_at at time zone %s)::date = (now() at time zone %s)::date - 1""", zone, zone)["n"]
    return {"appointments_total": s["visits_today"], "completed_visits": done, "escalations": s["open_cases"],
            "undelivered": s["undelivered"], "admin_emails": s["admin_emails"]}
