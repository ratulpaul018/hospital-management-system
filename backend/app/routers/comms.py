"""Patient-clinic messages, the AI assistant, escalations, tasks and live chat takeover."""
import hashlib
import hmac
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from .. import agents, notify
from ..audit import audit
from ..auth import DB, User, current_user, optional_user, patient_access, rate_limit, require
from ..crypto import dec, dec_json, enc
from ..db import one, rows, setting

r = APIRouter(prefix="/api")


# ---------- secure messages ----------
def thread_access(conn, user: User, patient_id: str):
    if user.role in ("admin", "auditor"):
        raise HTTPException(403, "Your role does not allow this action.")
    patient_access(conn, user, patient_id, clinical=False)


@r.get("/messages")
def threads(user: User = Depends(require("doctor", "nurse", "receptionist")), conn=DB):
    mine = "where exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = %s)" if user.role == "doctor" else ""
    return rows(conn, f"""select p.id as patient_id, p.full_name, max(m.created_at) as last_at,
        count(*) filter (where m.from_patient and m.read_at is null) as unread
        from messages m join patients p on p.id = m.patient_id {mine} group by p.id order by last_at desc limit 100""", *([user.doctor_id] if mine else []))


@r.get("/messages/{patient_id}")
def read_thread(patient_id: str, user: User = Depends(current_user), conn=DB):
    thread_access(conn, user, patient_id)
    conn.execute("update messages set read_at = now() where patient_id::text = %s and read_at is null and from_patient = %s", (patient_id, user.role != "patient"))
    return [{**m, "body": dec(m.pop("body_enc"))} for m in rows(conn, """select m.id, m.from_patient, m.body_enc, m.created_at, u.full_name as sender, u.role
        from messages m join users u on u.id = m.sender_id where m.patient_id::text = %s order by m.id limit 500""", patient_id)]


class Text(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@r.post("/messages/{patient_id}", status_code=201)
def send(patient_id: str, b: Text, user: User = Depends(current_user), conn=DB):
    thread_access(conn, user, patient_id)
    rate_limit("msg", user.id, 30, 60)
    if not one(conn, "select 1 from patients where id::text = %s", patient_id):
        raise HTTPException(404, "Patient not found")
    m = one(conn, "insert into messages (patient_id, sender_id, from_patient, body_enc) values (%s,%s,%s,%s) returning id", patient_id, user.id, user.role == "patient", enc(b.text))
    warning = None
    if user.role == "patient":  # the same red-flag rules watch every channel
        from .. import safety
        v = safety.check(b.text)
        if v.level == "emergency":
            state = {"conn": conn, "user": user, "conv": {"id": None}, "text": b.text, "verdict": v, "lang": user.language}
            case = agents.open_case(state, "emergency")
            warning = agents.t(state, "emergency", n=(setting(conn, "clinic") or {}).get("emergency_number", "999"), ref=case["ref"])
    audit(conn, user, "message.sent", "patient", patient_id)
    return {"id": m["id"], "warning": warning}


# ---------- assistant ----------
def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Start(BaseModel):
    language: Literal["en", "bn"] = "en"
    ai_consent: bool = False


@r.post("/assistant/conversations", status_code=201)
def start(b: Start, request: Request, user: User | None = Depends(optional_user), conn=DB):
    rate_limit("conv", request.client.host, 20, 3600)
    token = secrets.token_urlsafe(32)
    consent = b.ai_consent
    if user and user.patient_id:
        consent = consent and notify.consent(conn, user.patient_id, "ai_processing")
    c = one(conn, "insert into conversations (user_id, patient_id, token_hash, language, ai_consent) values (%s,%s,%s,%s,%s) returning *",
            user.id if user else None, user.patient_id if user else None, _token_hash(token), b.language, consent)
    s = {"lang": b.language}
    hello = {"reply": agents.t(s, "hello"), "quick": agents.menu(s)}
    m = _save(conn, c["id"], "assistant", hello["reply"], "receptionist", [], hello["quick"])
    return {"id": c["id"], "token": token, "messages": [m], "language_model": consent and agents.llm.provider() != "none"}


def _save(conn, cid, role, text, agent=None, sources=(), quick=()):
    m = one(conn, """insert into conversation_messages (conversation_id, role, body_enc, agent, sources, quick_replies) values (%s,%s,%s,%s,%s,%s)
        returning id, role, agent, sources, quick_replies, created_at""", cid, role, enc(text), agent, Jsonb(list(sources)), Jsonb(list(quick)))
    return {**m, "text": text}


def _conversation(conn, cid: str, token: str, user: User | None):
    c = one(conn, "select * from conversations where id::text = %s for update", cid)
    if not c or not hmac.compare_digest(c["token_hash"], _token_hash(token)):
        raise HTTPException(404, "Conversation not found")
    if c["user_id"] and (not user or user.id != str(c["user_id"])):
        raise HTTPException(403, "Sign in again to continue this conversation.")
    if user and not c["user_id"]:  # visitor signed in halfway through
        conn.execute("update conversations set user_id = %s, patient_id = %s where id = %s", (user.id, user.patient_id, c["id"]))
        conn.execute("update escalations set patient_id = %s where conversation_id = %s and patient_id is null", (user.patient_id, c["id"]))
    elif user and user.patient_id and not c["patient_id"]:
        conn.execute("update conversations set patient_id = %s where id = %s", (user.patient_id, c["id"]))
    if c["ai_consent"] and user and user.patient_id and not notify.consent(conn, user.patient_id, "ai_processing"):
        c["ai_consent"] = False
    return c


class Turn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    action: str = Field("", max_length=120)


@r.post("/assistant/conversations/{cid}/messages")
def turn(cid: str, b: Turn, request: Request, x_conversation_token: str = Header(), user: User | None = Depends(optional_user), conn=DB):
    rate_limit("chat", f"{request.client.host}:{cid}", 20, 60)
    rate_limit("chat-ip", request.client.host, 200, 3600)
    c = _conversation(conn, cid, x_conversation_token, user)
    _save(conn, c["id"], "user", b.text)
    out = agents.respond(conn, user, c, b.text, b.action)
    m = _save(conn, c["id"], "assistant", out["reply"], out["agent"], out["sources"], out["quick"])
    return {**m, "links": out["links"], "escalated": out["escalated"], "handled_by": c["handled_by"]}


@r.get("/assistant/conversations/{cid}/messages")
def history(cid: str, after: int = 0, x_conversation_token: str = Header(), user: User | None = Depends(optional_user), conn=DB):
    c = _conversation(conn, cid, x_conversation_token, user)
    return {"handled_by": c["handled_by"], "messages": [{**m, "text": dec(m.pop("body_enc"))} for m in rows(conn, """select id, role, agent, sources, quick_replies, body_enc, created_at
        from conversation_messages where conversation_id = %s and id > %s order by id limit 200""", c["id"], after)]}


# ---------- staff side of chat ----------
def can_see_chat(conn, user: User, cid: str):
    c = one(conn, "select * from conversations where id::text = %s", cid)
    if not c:
        raise HTTPException(404, "Conversation not found")
    # Reception sees only chats handed to it; clinicians see chats with a case.
    case = one(conn, "select 1 from escalations where conversation_id = %s limit 1", c["id"])
    if not ((user.role == "receptionist" and c["handled_by"] == "human") or (user.role in ("doctor", "nurse") and (case or c["handled_by"] == "human"))):
        raise HTTPException(403, "You do not have access to this conversation.")
    return c


@r.get("/conversations")
def waiting(user: User = Depends(require("receptionist", "nurse", "doctor")), conn=DB):
    return rows(conn, """select c.id, c.updated_at, c.language, p.full_name from conversations c left join patients p on p.id = c.patient_id
        where c.handled_by = 'human' and c.updated_at > now() - interval '7 days' order by c.updated_at desc limit 50""")


@r.get("/conversations/{cid}")
def transcript(cid: str, user: User = Depends(require("receptionist", "nurse", "doctor")), conn=DB):
    c = can_see_chat(conn, user, cid)
    audit(conn, user, "conversation.viewed", "conversation", c["id"])
    return {"handled_by": c["handled_by"], "messages": [{**m, "text": dec(m.pop("body_enc"))} for m in rows(conn,
        "select id, role, agent, body_enc, created_at from conversation_messages where conversation_id = %s order by id", c["id"])]}


@r.post("/conversations/{cid}/reply")
def reply(cid: str, b: Text, user: User = Depends(require("receptionist", "nurse", "doctor")), conn=DB):
    c = can_see_chat(conn, user, cid)
    conn.execute("update conversations set handled_by = 'human', updated_at = now() where id = %s", (c["id"],))
    audit(conn, user, "conversation.replied", "conversation", c["id"])
    return _save(conn, c["id"], "staff", b.text, user.role)


# ---------- escalations and tasks ----------
@r.get("/escalations")
def escalations(status: Literal["active", "resolved"] = "active", user: User = Depends(require("doctor", "nurse")), conn=DB):
    cond = "e.status <> 'resolved'" if status == "active" else "e.status = 'resolved'"
    return [{**e, "messages": dec_json(e.pop("summary_enc"))["messages"], "resolution": dec(e.pop("resolution_enc"))} for e in rows(conn, f"""
        select e.*, p.full_name as patient, p.phone, a.full_name as acknowledged_name from escalations e left join patients p on p.id = e.patient_id
        left join users a on a.id = e.acknowledged_by where {cond} order by (e.status = 'open') desc, (e.urgency = 'emergency') desc, e.created_at limit 100""")]


@r.post("/escalations/{eid}/acknowledge")
def acknowledge(eid: str, user: User = Depends(require("doctor", "nurse")), conn=DB):
    n = conn.execute("update escalations set status = 'acknowledged', acknowledged_by = %s, acknowledged_at = now() where id::text = %s and status = 'open'", (user.id, eid)).rowcount
    if not n:
        raise HTTPException(409, "Someone has already taken this case.")
    audit(conn, user, "escalation.acknowledged", "escalation", eid)
    return {"ok": True}


@r.post("/escalations/{eid}/resolve")
def resolve(eid: str, b: Text, user: User = Depends(require("doctor", "nurse")), conn=DB):
    n = conn.execute("update escalations set status = 'resolved', resolved_by = %s, resolved_at = now(), resolution_enc = %s where id::text = %s and status = 'acknowledged'",
                     (user.id, enc(b.text), eid)).rowcount
    if not n:
        raise HTTPException(409, "Acknowledge the case before resolving it.")
    audit(conn, user, "escalation.resolved", "escalation", eid)
    return {"ok": True}


@r.get("/tasks")
def tasks(user: User = Depends(require("receptionist", "admin", "nurse")), conn=DB):
    return rows(conn, """select t.id, t.kind, t.title, t.created_at, t.patient_id, t.conversation_id, p.full_name as patient from tasks t
        left join patients p on p.id = t.patient_id where t.status = 'open' order by t.created_at limit 100""")


@r.post("/tasks/{tid}/done")
def task_done(tid: str, user: User = Depends(require("receptionist", "admin", "nurse")), conn=DB):
    conn.execute("update tasks set status = 'done', done_by = %s where id::text = %s", (user.id, tid))
    audit(conn, user, "task.done", "task", tid)
    return {"ok": True}
