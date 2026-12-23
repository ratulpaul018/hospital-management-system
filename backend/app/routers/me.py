import hashlib
import hmac
import secrets
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import notify
from ..audit import audit
from ..auth import DB, User, current_user, rate_limit, require, require_patient
from ..config import settings
from ..db import one, rows, tx
from ..scheduling import when_text

r = APIRouter(prefix="/api/me")


@r.get("")
def me(user: User = Depends(current_user), conn=DB):
    profile = consents = None
    if user.patient_id:
        profile = one(conn, "select id, full_name, date_of_birth, sex, phone, address, blood_group, emergency_contact, identity_verified_at from patients where id = %s", user.patient_id)
        consents = {c["kind"]: c["granted"] for c in rows(conn, "select distinct on (kind) kind, granted from consents where patient_id = %s order by kind, id desc", user.patient_id)}
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role, "language": user.language,
            "patient_id": user.patient_id, "doctor_id": user.doctor_id, "identity_verified": user.identity_verified,
            "profile": profile, "consents": consents}


class Language(BaseModel):
    language: Literal["en", "bn"]


@r.put("/language")
def language(body: Language, user: User = Depends(current_user), conn=DB):
    conn.execute("update users set language = %s where id = %s", (body.language, user.id))
    return {"ok": True}


class Profile(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    date_of_birth: date
    sex: Literal["female", "male", "other"]
    phone: str = Field(pattern=r"^\+?[0-9]{8,15}$")
    address: str = Field("", max_length=300)
    blood_group: str = Field("", max_length=5)
    emergency_contact: str = Field("", max_length=120)
    privacy: Literal[True]
    ai_processing: bool = False
    messaging: bool = False


@r.put("/profile")
def save_profile(b: Profile, user: User = Depends(require("patient")), conn=DB):
    if b.date_of_birth > date.today():
        raise HTTPException(422, "Date of birth is in the future.")
    old = one(conn, "select * from patients where user_id = %s for update", user.id)
    values = (b.full_name, b.date_of_birth, b.sex, b.phone, b.address, b.blood_group, b.emergency_contact)
    if old:
        if old["identity_verified_at"] and (old["date_of_birth"], old["full_name"]) != (b.date_of_birth, b.full_name):
            raise HTTPException(409, "Your identity is already verified. Ask the front desk to change your name or date of birth.")
        pid = old["id"]
        conn.execute("""update patients set full_name=%s, date_of_birth=%s, sex=%s, phone=%s, address=%s, blood_group=%s, emergency_contact=%s
                        where id = %s""", (*values, pid))
    else:
        # A likely duplicate is only flagged. A person at the clinic decides; records are never merged automatically.
        dup = one(conn, """select id from patients where user_id is distinct from %s and
              (phone = %s or (lower(full_name) = lower(%s) and date_of_birth = %s)) limit 1""", user.id, b.phone, b.full_name, b.date_of_birth)
        pid = one(conn, """insert into patients (full_name, date_of_birth, sex, phone, address, blood_group, emergency_contact, user_id, email, possible_duplicate_of)
              values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id""", *values, user.id, user.email, dup["id"] if dup else None)["id"]
        if dup:
            task = one(conn, "insert into tasks (kind, title, patient_id) values ('duplicate', 'Possible duplicate patient record: please review', %s) returning id", pid)
            notify.notify_staff(conn, ["receptionist"], "staff_task", f"task:{task['id']}", title="Possible duplicate patient record")
    conn.execute("update users set full_name = %s where id = %s", (b.full_name, user.id))
    for kind in ("privacy", "ai_processing", "messaging"):
        granted = getattr(b, kind)
        if (last := one(conn, "select granted from consents where patient_id = %s and kind = %s order by id desc limit 1", pid, kind)) is None or last["granted"] != granted:
            conn.execute("insert into consents (patient_id, kind, granted, policy_version) values (%s,%s,%s,%s)", (pid, kind, granted, settings().policy_version))
            audit(conn, user, "consent.changed", "patient", pid, kind=kind, granted=granted)
    if not old:
        notify.notify_patient(conn, pid, "patient_registered", f"registered:{pid}")
    audit(conn, user, "profile.saved", "patient", pid)
    return {"patient_id": pid}


def _hash(user_id: str, code: str) -> str:
    return hmac.new(settings().data_encryption_key.encode(), f"{user_id}:{code}".encode(), hashlib.sha256).hexdigest()


@r.post("/identity/code")
def send_code(user: User = Depends(require_patient)):
    rate_limit("otp", user.id, 3, 600)
    code = f"{secrets.randbelow(10**6):06d}"
    try:
        notify.send_direct_email(user.email, "Your verification code", f"Your verification code is {code}. It works for 10 minutes. Never share it, not even with clinic staff.")
    except (OSError, RuntimeError):
        raise HTTPException(503, "We could not send the code. The front desk can verify your identity in person.")
    with tx() as conn:
        conn.execute("""insert into identity_codes (user_id, code_hash, expires_at) values (%s,%s, now() + interval '10 minutes')
            on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0""", (user.id, _hash(user.id, code)))
        audit(conn, user, "identity.code_sent", "patient", user.patient_id)
    return {"ok": True}


class Code(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")
    date_of_birth: date


@r.post("/identity/verify")
def verify_code(b: Code, user: User = Depends(require_patient)):
    with tx() as conn:  # own transaction: a failed attempt must still be counted
        row = one(conn, "update identity_codes set attempts = attempts + 1 where user_id = %s and expires_at > now() and attempts < 5 returning code_hash", user.id)
        dob = one(conn, "select date_of_birth from patients where id = %s", user.patient_id)["date_of_birth"]
        ok = bool(row) and hmac.compare_digest(row["code_hash"], _hash(user.id, b.code)) and dob == b.date_of_birth
        if ok:
            conn.execute("delete from identity_codes where user_id = %s", (user.id,))
            conn.execute("update patients set identity_verified_at = now(), identity_method = 'email_code_and_dob' where id = %s", (user.patient_id,))
        audit(conn, user, "identity.verified" if ok else "identity.failed", "patient", user.patient_id)
    if not ok:
        raise HTTPException(400, "The code or date of birth is not right, or the code has expired.")
    return {"ok": True}


@r.get("/notifications")
def notifications(user: User = Depends(current_user), conn=DB):
    out = []
    add = lambda text, text_bn, href, urgent=False: out.append({"text": text, "text_bn": text_bn, "href": href, "urgent": urgent})
    n = lambda sql, *a: one(conn, sql, *a)["n"]
    if user.role == "patient":
        if not user.patient_id:
            add("Complete your patient profile", "রোগীর প্রোফাইল পূরণ করুন", "/app/settings", True)
            return out
        if not user.identity_verified:
            add("Verify your identity to open your records", "রেকর্ড দেখতে পরিচয় নিশ্চিত করুন", "/app/settings", True)
        for a in rows(conn, "select starts_at from appointments where patient_id = %s and status = 'confirmed' and starts_at between now() and now() + interval '36 hours'", user.patient_id):
            add(f"Appointment {when_text(a['starts_at'])}", f"অ্যাপয়েন্টমেন্ট {when_text(a['starts_at'])}", "/app/appointments")
        if n("""select count(*) as n from appointments a where a.patient_id = %s and a.status = 'confirmed' and a.starts_at > now()
                and not exists (select 1 from intake_forms f where f.patient_id = a.patient_id and f.created_at > now() - interval '90 days')""", user.patient_id):
            add("Complete intake form", "ইনটেক ফর্ম পূরণ করুন", "/app/intake")
        if c := n("select count(*) as n from documents where patient_id = %s and shared_with_patient and viewed_at is null", user.patient_id):
            add(f"New report available ({c})", f"নতুন রিপোর্ট ({c})", "/app/records")
        if c := n("select count(*) as n from messages where patient_id = %s and not from_patient and read_at is null", user.patient_id):
            add(f"{c} unread message(s)", f"{c}টি অপঠিত বার্তা", "/app/messages")
        for f in rows(conn, "select due_date from follow_ups where patient_id = %s and status = 'pending' and due_date <= current_date + 14", user.patient_id):
            add(f"Book your follow-up (due {f['due_date']:%d %b})", f"ফলো-আপ বুক করুন ({f['due_date']:%d %b})", "/doctors")
        return out
    if user.role in ("doctor", "nurse", "admin"):
        if c := n("select count(*) as n from escalations where status = 'open'"):
            add(f"{c} open clinical case(s)", f"{c}টি খোলা ক্লিনিক্যাল কেস", "/app/escalations" if user.role != "admin" else "/app", True)
    if user.role == "receptionist":
        if c := n("select count(*) as n from tasks where status = 'open' and assigned_role = 'receptionist'"):
            add(f"{c} open task(s)", f"{c}টি কাজ বাকি", "/app")
    if user.role in ("receptionist", "nurse"):
        if c := n("select count(*) as n from messages where from_patient and read_at is null"):
            add(f"{c} unread message(s)", f"{c}টি অপঠিত বার্তা", "/app/messages")
    if user.role == "admin":
        if c := n("select count(*) as n from outbox_events where status = 'dead'"):
            add(f"{c} notification(s) could not be delivered", f"{c}টি নোটিফিকেশন পাঠানো যায়নি", "/app/automation", True)
        if c := n("select count(*) as n from kb_documents where status = 'pending'"):
            add(f"{c} document(s) waiting for approval", f"{c}টি ডকুমেন্ট অনুমোদনের অপেক্ষায়", "/app/knowledge")
    return out
