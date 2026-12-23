"""Doctor-only work: consultation notes, prescriptions and follow-ups."""
import hashlib
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import scheduling
from ..audit import audit
from ..auth import DB, User, require
from ..crypto import dec, dec_json, enc, enc_json
from ..db import one, rows

r = APIRouter(prefix="/api/clinical")


def doctor(user: User = Depends(require("doctor"))) -> User:
    if not user.doctor_id:
        raise HTTPException(403, "Your account is not linked to a doctor profile. Ask an administrator.")
    return user


def my_visit(conn, user, appt_id):
    a = one(conn, """select a.*, p.full_name as patient, p.date_of_birth, p.sex from appointments a join patients p on p.id = a.patient_id
                     where a.id::text = %s and a.doctor_id = %s""", appt_id, user.doctor_id)
    if not a:
        raise HTTPException(404, "Visit not found")
    return a


@r.get("/visits/{appt_id}")
def visit(appt_id: str, user: User = Depends(doctor), conn=DB):
    a = my_visit(conn, user, appt_id)
    c = one(conn, "select id, notes_enc from consultations where appointment_id = %s", a["id"])
    rx = rows(conn, "select id, status, content_enc, signed_at from prescriptions where consultation_id = %s order by created_at desc", c["id"]) if c else []
    audit(conn, user, "visit.opened", "appointment", a["id"])
    return {"visit": a, "consultation": {"id": c["id"], "notes": dec(c["notes_enc"])} if c else None,
            "prescriptions": [{**x, **dec_json(x.pop("content_enc"))} for x in rx]}


class Notes(BaseModel):
    notes: str = Field(min_length=1, max_length=20000)


@r.put("/visits/{appt_id}/notes")
def save_notes(appt_id: str, b: Notes, user: User = Depends(doctor), conn=DB):
    a = my_visit(conn, user, appt_id)
    if a["status"] not in ("checked_in", "in_consultation", "completed"):
        raise HTTPException(409, "Check the patient in before writing notes.")
    c = one(conn, """insert into consultations (appointment_id, patient_id, doctor_id, notes_enc) values (%s,%s,%s,%s)
        on conflict (appointment_id) do update set notes_enc = excluded.notes_enc, updated_at = now() returning id""", a["id"], a["patient_id"], user.doctor_id, enc(b.notes))
    if a["status"] == "checked_in":
        scheduling.set_status(conn, user, a["id"], "in_consultation")
    audit(conn, user, "consultation.saved", "consultation", c["id"])
    return c


class Item(BaseModel):
    medicine: str = Field(min_length=1, max_length=200)
    dose: str = Field(min_length=1, max_length=100)
    frequency: str = Field(min_length=1, max_length=100)
    duration: str = Field(min_length=1, max_length=100)
    instructions: str = Field("", max_length=300)


class Prescription(BaseModel):
    items: list[Item] = Field(min_length=1, max_length=30)
    advice: str = Field("", max_length=3000)


@r.post("/visits/{appt_id}/prescriptions", status_code=201)
def draft(appt_id: str, b: Prescription, user: User = Depends(doctor), conn=DB):
    a = my_visit(conn, user, appt_id)
    c = one(conn, "select id from consultations where appointment_id = %s", a["id"])
    if not c:
        raise HTTPException(409, "Save the consultation notes first.")
    conn.execute("delete from prescriptions where consultation_id = %s and status = 'draft'", (c["id"],))
    x = one(conn, "insert into prescriptions (consultation_id, patient_id, doctor_id, content_enc) values (%s,%s,%s,%s) returning id",
            c["id"], a["patient_id"], user.doctor_id, enc_json(b.model_dump()))
    audit(conn, user, "prescription.drafted", "prescription", x["id"])
    return x


def my_rx(conn, user, rx_id):
    x = one(conn, "select * from prescriptions where id::text = %s and doctor_id = %s for update", rx_id, user.doctor_id)
    if not x:
        raise HTTPException(404, "Prescription not found")
    return x


@r.post("/prescriptions/{rx_id}/sign")
def sign(rx_id: str, user: User = Depends(doctor), conn=DB):
    x = my_rx(conn, user, rx_id)
    if x["status"] != "draft":
        raise HTTPException(409, "This prescription is already signed.")
    digest = hashlib.sha256(dec(x["content_enc"]).encode()).hexdigest()
    conn.execute("update prescriptions set status = 'signed', signed_at = now(), signed_by = %s, content_sha256 = %s where id = %s", (user.id, digest, x["id"]))
    audit(conn, user, "prescription.signed", "prescription", x["id"], sha256=digest)
    return {"ok": True}


@r.post("/prescriptions/{rx_id}/void")
def void(rx_id: str, user: User = Depends(doctor), conn=DB):
    x = my_rx(conn, user, rx_id)
    if x["status"] != "signed":
        raise HTTPException(409, "Only a signed prescription can be voided.")
    conn.execute("update prescriptions set status = 'void' where id = %s", (x["id"],))
    audit(conn, user, "prescription.voided", "prescription", x["id"])
    return {"ok": True}


class FollowUp(BaseModel):
    due_date: date
    note: str = Field("", max_length=1000)


@r.post("/visits/{appt_id}/follow-ups", status_code=201)
def follow_up(appt_id: str, b: FollowUp, user: User = Depends(doctor), conn=DB):
    a = my_visit(conn, user, appt_id)
    if not scheduling.today() <= b.due_date <= scheduling.today() + timedelta(days=730):
        raise HTTPException(422, "Choose a date in the next two years.")
    f = one(conn, "insert into follow_ups (patient_id, doctor_id, appointment_id, due_date, note_enc) values (%s,%s,%s,%s,%s) returning id",
            a["patient_id"], user.doctor_id, a["id"], b.due_date, enc(b.note) if b.note else "")
    audit(conn, user, "follow_up.created", "follow_up", f["id"])
    return f


@r.get("/follow-ups")
def follow_ups(user: User = Depends(doctor), conn=DB):
    return [{**f, "note": dec(f.pop("note_enc"))} for f in rows(conn, """select f.id, f.patient_id, f.due_date, f.note_enc, p.full_name as patient from follow_ups f
        join patients p on p.id = f.patient_id where f.doctor_id = %s and f.status = 'pending' order by f.due_date limit 100""", user.doctor_id)]


@r.post("/follow-ups/{fid}/done")
def follow_up_done(fid: str, user: User = Depends(doctor), conn=DB):
    n = conn.execute("update follow_ups set status = 'done' where id::text = %s and doctor_id = %s", (fid, user.doctor_id)).rowcount
    if not n:
        raise HTTPException(404, "Follow-up not found")
    audit(conn, user, "follow_up.done", "follow_up", fid)
    return {"ok": True}
