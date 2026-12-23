"""Patient lists, medical records, documents and intake forms."""
from datetime import date
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from .. import safety
from ..audit import audit
from ..auth import DB, User, current_user, patient_access, require, require_patient
from ..crypto import dec, dec_bytes, dec_json, enc_bytes, enc_json
from ..db import one, rows

r = APIRouter(prefix="/api")
MAX_FILE = 10 * 1024 * 1024
MAGIC = {b"%PDF-": "application/pdf", b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg"}


@r.get("/patients")
def search(q: str = "", user: User = Depends(require("doctor", "nurse", "receptionist", "admin")), conn=DB):
    like = f"%{q.strip()}%"
    mine = "and exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = %s)" if user.role == "doctor" else ""
    args = [like, like] + ([user.doctor_id] if mine else [])
    return rows(conn, f"""select p.id, p.full_name, p.date_of_birth, p.sex, p.phone, p.identity_verified_at, p.possible_duplicate_of,
        (select max(starts_at) from appointments a where a.patient_id = p.id and a.status = 'completed') as last_visit
        from patients p where (p.full_name ilike %s or p.phone like %s) {mine} order by p.full_name limit 100""", *args)


class NewPatient(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    date_of_birth: date
    sex: Literal["female", "male", "other"]
    phone: str = Field(pattern=r"^\+?[0-9]{8,15}$")
    email: str = Field("", max_length=200)
    messaging: bool = False


@r.post("/patients", status_code=201)
def create(b: NewPatient, user: User = Depends(require("receptionist", "nurse", "admin")), conn=DB):
    dup = one(conn, "select id from patients where phone = %s or (lower(full_name) = lower(%s) and date_of_birth = %s) limit 1", b.phone, b.full_name, b.date_of_birth)
    p = one(conn, """insert into patients (full_name, date_of_birth, sex, phone, email, possible_duplicate_of) values (%s,%s,%s,%s,%s,%s) returning id""",
            b.full_name, b.date_of_birth, b.sex, b.phone, b.email or None, dup["id"] if dup else None)
    conn.execute("insert into consents (patient_id, kind, granted, policy_version) values (%s,'messaging',%s,'front_desk')", (p["id"], b.messaging))
    audit(conn, user, "patient.created", "patient", p["id"])
    return {"id": p["id"], "possible_duplicate": bool(dup)}


@r.post("/patients/{patient_id}/verify-identity")
def verify_in_person(patient_id: str, user: User = Depends(require("receptionist", "nurse")), conn=DB):
    conn.execute("update patients set identity_verified_at = now(), identity_method = 'in_person' where id::text = %s", (patient_id,))
    audit(conn, user, "identity.verified_in_person", "patient", patient_id)
    return {"ok": True}


@r.get("/patients/{patient_id}")
def record(patient_id: str, user: User = Depends(current_user), conn=DB):
    p = one(conn, "select * from patients where id::text = %s", patient_id)
    if not p:
        raise HTTPException(404, "Patient not found")
    patient_access(conn, user, patient_id, clinical=False)
    try:
        patient_access(conn, user, patient_id, clinical=True)
        clinical = True
    except HTTPException:
        clinical = False
    out = {"patient": p, "clinical_access": clinical, "appointments": rows(conn, """select a.id, a.starts_at, a.status, a.visit_type, d.full_name as doctor
        from appointments a join doctors d on d.id = a.doctor_id where a.patient_id = %s order by a.starts_at desc limit 50""", p["id"])}
    if clinical:
        seen = user.role != "patient"
        out["consultations"] = [{**c, "notes": dec(c.pop("notes_enc"))} for c in rows(conn, """select c.id, c.notes_enc, c.created_at, c.appointment_id, d.full_name as doctor
            from consultations c join doctors d on d.id = c.doctor_id where c.patient_id = %s order by c.created_at desc""", p["id"])] if seen else []
        out["prescriptions"] = [{**x, **dec_json(x.pop("content_enc"))} for x in rows(conn, f"""select x.id, x.status, x.content_enc, x.signed_at, x.created_at, d.full_name as doctor, d.qualifications
            from prescriptions x join doctors d on d.id = x.doctor_id where x.patient_id = %s {"" if seen else "and x.status = 'signed'"} order by x.created_at desc""", p["id"])]
        out["documents"] = rows(conn, f"""select id, kind, title, filename, mime, size_bytes, shared_with_patient, viewed_at, created_at from documents
            where patient_id = %s {"" if seen else "and shared_with_patient"} order by created_at desc""", p["id"])
        out["follow_ups"] = [{**f, "note": dec(f.pop("note_enc"))} for f in rows(conn, """select f.id, f.due_date, f.status, f.note_enc, d.full_name as doctor
            from follow_ups f join doctors d on d.id = f.doctor_id where f.patient_id = %s order by f.due_date desc""", p["id"])]
        out["intake"] = [{**f, "answers": dec_json(f.pop("answers_enc"))} for f in rows(conn, """select id, status, answers_enc, needs_attention, created_at, reviewed_at
            from intake_forms where patient_id = %s order by created_at desc limit 10""", p["id"])]
        audit(conn, user, "record.viewed", "patient", p["id"])
    return out


@r.post("/patients/{patient_id}/documents", status_code=201)
async def upload(patient_id: str, title: str = Form(min_length=2, max_length=120), kind: Literal["lab_report", "imaging", "referral", "other"] = Form("lab_report"),
                 share: bool = Form(False), file: UploadFile = File(), user: User = Depends(require("doctor", "nurse")), conn=DB):
    patient_access(conn, user, patient_id, clinical=True)
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise HTTPException(413, "The file is larger than 10 MB.")
    mime = next((m for sig, m in MAGIC.items() if data.startswith(sig)), None)
    if not mime:
        raise HTTPException(415, "Only PDF, PNG and JPEG files are accepted.")
    d = one(conn, """insert into documents (patient_id, kind, title, filename, mime, size_bytes, content_enc, shared_with_patient, uploaded_by)
        values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id""", patient_id, kind, title, (file.filename or "file")[:150], mime, len(data), enc_bytes(data), share, user.id)
    audit(conn, user, "document.uploaded", "document", d["id"], shared=share)
    return d


@r.post("/documents/{doc_id}/share")
def share(doc_id: str, user: User = Depends(require("doctor", "nurse")), conn=DB):
    d = one(conn, "select id, patient_id from documents where id::text = %s", doc_id)
    if not d:
        raise HTTPException(404, "Document not found")
    patient_access(conn, user, d["patient_id"], clinical=True)
    conn.execute("update documents set shared_with_patient = true where id = %s", (d["id"],))
    audit(conn, user, "document.shared", "document", d["id"])
    return {"ok": True}


@r.get("/documents/{doc_id}")
def download(doc_id: str, user: User = Depends(current_user), conn=DB):
    d = one(conn, "select * from documents where id::text = %s", doc_id)
    if not d or (user.role == "patient" and not d["shared_with_patient"]):
        raise HTTPException(404, "Document not found")
    patient_access(conn, user, d["patient_id"], clinical=True)
    if user.role == "patient":
        conn.execute("update documents set viewed_at = coalesce(viewed_at, now()) where id = %s", (d["id"],))
    audit(conn, user, "document.opened", "document", d["id"])
    return Response(dec_bytes(d["content_enc"]), media_type=d["mime"], headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(d['filename'])}", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


class Intake(BaseModel):
    reason: str = Field(min_length=3, max_length=2000)
    duration: str = Field("", max_length=200)
    conditions: str = Field("", max_length=2000)
    medicines: str = Field("", max_length=2000)
    allergies: str = Field("", max_length=1000)
    surgeries: str = Field("", max_length=1000)
    pregnant: Literal["yes", "no", "not_applicable", "prefer_not_to_say"] = "not_applicable"
    confirmed: Literal[True]


@r.post("/intake", status_code=201)
def submit_intake(b: Intake, user: User = Depends(require_patient), conn=DB):
    answers = b.model_dump(exclude={"confirmed"})
    verdict = safety.check(" . ".join(str(v) for v in answers.values()))
    f = one(conn, "insert into intake_forms (patient_id, answers_enc, needs_attention) values (%s,%s,%s) returning id",
            user.patient_id, enc_json(answers), verdict.level == "emergency")
    if verdict.level == "emergency":
        from ..notify import notify_staff
        from ..scheduling import when_text
        case = one(conn, """insert into escalations (patient_id, urgency, detected_by, matched, summary_enc, sla_due_at)
            values (%s,'emergency','rules',%s,%s, now() + interval '5 minutes') returning *""", user.patient_id, verdict.matched,
            enc_json({"messages": ["From intake form: " + b.reason]}))
        notify_staff(conn, ["doctor", "nurse"], "escalation_alert", f"esc:{case['id']}:emergency", ref=case["ref"], urgency="emergency", when=when_text(case["sla_due_at"]))
    audit(conn, user, "intake.submitted", "intake_form", f["id"])
    return {"id": f["id"], "emergency": verdict.level == "emergency"}


@r.get("/intake/queue")
def intake_queue(user: User = Depends(require("nurse", "doctor")), conn=DB):
    mine = "and exists (select 1 from appointments a where a.patient_id = f.patient_id and a.doctor_id = %s)" if user.role == "doctor" else ""
    return rows(conn, f"""select f.id, f.patient_id, p.full_name, f.needs_attention, f.created_at from intake_forms f join patients p on p.id = f.patient_id
        where f.status = 'submitted' {mine} order by f.needs_attention desc, f.created_at""", *([user.doctor_id] if mine else []))


@r.post("/intake/{form_id}/review")
def review_intake(form_id: str, user: User = Depends(require("nurse", "doctor")), conn=DB):
    f = one(conn, "select id, patient_id from intake_forms where id::text = %s", form_id)
    if not f:
        raise HTTPException(404, "Form not found")
    patient_access(conn, user, f["patient_id"], clinical=True)
    conn.execute("update intake_forms set status = 'reviewed', reviewed_by = %s, reviewed_at = now() where id = %s", (user.id, f["id"]))
    audit(conn, user, "intake.reviewed", "intake_form", f["id"])
    return {"ok": True}
