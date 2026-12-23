from datetime import date

from fastapi import APIRouter, HTTPException, Query

from .. import llm, scheduling
from ..auth import DB
from ..config import settings
from ..db import one, rows, setting

r = APIRouter(prefix="/api/public")


@r.get("/config")
def config(conn=DB):
    s = settings()
    return {"supabase_url": s.supabase_url, "supabase_key": s.supabase_publishable_key, "timezone": s.clinic_timezone,
            "policy_version": s.policy_version, "clinic": setting(conn, "clinic"), "ai_enabled": setting(conn, "ai_enabled"),
            "ai_provider": llm.provider(), "demo": s.app_env == "demo"}


@r.get("/specialties")
def specialties(conn=DB):
    return rows(conn, "select * from specialties order by id")


@r.get("/services")
def services(conn=DB):
    return rows(conn, "select id, name, name_bn, description, price_bdt from services where is_active order by name")


_DOCTOR = """select d.id, d.full_name, d.title, d.qualifications, d.bio, d.consultation_minutes, d.fee_bdt, d.specialty_id,
    s.name as specialty, s.name_bn as specialty_bn, round(avg(r.rating), 1)::float as rating, count(r.rating) as reviews
    from doctors d join specialties s on s.id = d.specialty_id left join reviews r on r.doctor_id = d.id
    where d.is_active {} group by d.id, s.id order by d.full_name"""


@r.get("/doctors")
def doctors(conn=DB):
    out = rows(conn, _DOCTOR.format(""))
    for d in out:
        d["next_available"] = scheduling.next_slot(conn, d["id"])
    return out


@r.get("/doctors/{doctor_id}")
def doctor(doctor_id: str, conn=DB):
    d = one(conn, _DOCTOR.format("and d.id::text = %s"), doctor_id)
    if not d:
        raise HTTPException(404, "Doctor not found")
    d["next_available"] = scheduling.next_slot(conn, d["id"])
    d["schedule"] = rows(conn, "select weekday, start_time, end_time from doctor_schedules where doctor_id = %s order by weekday, start_time", d["id"])
    return d


@r.get("/doctors/{doctor_id}/slots")
def doctor_slots(doctor_id: str, start: date, days: int = Query(1, ge=1, le=42), conn=DB):
    if not one(conn, "select 1 from doctors where id::text = %s and is_active", doctor_id):
        raise HTTPException(404, "Doctor not found")
    return scheduling.slots(conn, doctor_id, start, days)


@r.get("/health")
def health(conn=DB):
    one(conn, "select 1")
    return {"ok": True}
