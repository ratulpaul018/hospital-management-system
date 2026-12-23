"""Writes approved, minimal-content notifications to the outbox and hands them to n8n."""
import smtplib
from email.message import EmailMessage

import httpx

from .config import settings
from .db import one, rows, setting, tx

MAX_ATTEMPTS = 5


def consent(conn, patient_id, kind: str) -> bool:
    row = one(conn, "select granted from consents where patient_id = %s and kind = %s order by id desc limit 1", patient_id, kind)
    return bool(row and row["granted"])


def _enqueue(conn, event: str, lang: str, channel: str, recipient: str, dedupe: str, status="pending", error=None, **ctx):
    t = one(conn, """select * from notification_templates where event_type = %s and approved and language in (%s,'en')
                     order by (language = %s) desc limit 1""", event, lang, lang)
    if not t:
        return
    ctx = {"clinic": (setting(conn, "clinic") or {}).get("name", "Clinic"), **ctx}
    subject, body = t["subject"], t["body"]
    for k, v in ctx.items():
        subject, body = subject.replace("{%s}" % k, str(v)), body.replace("{%s}" % k, str(v))
    subject = " ".join(subject.split())
    conn.execute("""insert into outbox_events (event_type, channel, recipient, subject, body, dedupe_key, status, last_error)
                    values (%s,%s,%s,%s,%s,%s,%s,%s) on conflict (dedupe_key) do nothing""",
                 (event, channel, recipient, subject, body, dedupe, status, error))


def notify_patient(conn, patient_id, event: str, dedupe: str, **ctx):
    p = one(conn, """select p.full_name, coalesce(u.email, p.email) as email, p.phone, coalesce(u.language,'en') as lang
                     from patients p left join users u on u.id = p.user_id where p.id = %s""", patient_id)
    ok = consent(conn, patient_id, "messaging")
    targets = [("email", p["email"])] + ([("sms", p["phone"])] if settings().sms_enabled else [])
    for channel, to in targets:
        if to:
            _enqueue(conn, event, p["lang"], channel, to, f"{dedupe}:{channel}",
                     "pending" if ok else "skipped", None if ok else "Patient has not agreed to messages",
                     name=p["full_name"], **ctx)


def notify_staff(conn, roles: list[str], event: str, dedupe: str, **ctx):
    for u in rows(conn, "select id, email from users where is_active and role::text = any(%s)", roles):
        _enqueue(conn, event, "en", "email", u["email"], f"{dedupe}:{u['id']}", **ctx)


def dispatch() -> int:
    """Send due events to n8n. n8n reports the final result to /api/automation/n8n/callback."""
    s = settings()
    if not s.n8n_webhook_url:
        return 0
    with tx() as conn:
        # An accepted event with no result after 15 minutes counts as a failed attempt.
        conn.execute("""update outbox_events set status = case when attempts >= %s then 'dead' else 'failed' end::outbox_status,
                        last_error = 'n8n accepted it but never reported a result', next_attempt_at = now()
                        where status = 'dispatched' and dispatched_at < now() - interval '15 minutes'""", (MAX_ATTEMPTS,))
        batch = rows(conn, """update outbox_events set status = 'dispatched', attempts = attempts + 1, dispatched_at = now()
            where id in (select id from outbox_events where status in ('pending','failed') and next_attempt_at <= now()
                         order by (event_type = 'escalation_alert') desc, created_at limit 25 for update skip locked)
            returning id, event_type, channel, recipient, subject, body""")
    for e in batch:
        try:
            r = httpx.post(s.n8n_webhook_url, headers={"X-HMS-Secret": s.n8n_shared_secret}, timeout=10,
                           json={**e, "id": str(e["id"]), "message": e["body"],
                                 "notification_id": str(e["id"]), "idempotency_key": str(e["id"])})
            r.raise_for_status()
        except httpx.HTTPError as ex:
            with tx() as conn:
                record_result(conn, e["id"], False, f"n8n unreachable: {type(ex).__name__}")
    return len(batch)


def record_result(conn, event_id, ok: bool, error: str | None) -> bool:
    if ok:
        r = conn.execute("""update outbox_events set status = 'delivered', delivered_at = now(), last_error = null
                            where id = %s and status <> 'delivered'""", (event_id,))
    else:
        r = conn.execute("""update outbox_events set last_error = %s,
                status = case when attempts >= %s then 'dead' else 'failed' end::outbox_status,
                next_attempt_at = now() + make_interval(mins => (2 ^ attempts)::int)
            where id = %s and status = 'dispatched'""", ((error or "unknown error")[:500], MAX_ATTEMPTS, event_id))
    return r.rowcount == 1


def send_direct_email(to: str, subject: str, body: str) -> None:
    """Identity codes go straight from the API to the mail server, never through n8n."""
    s = settings()
    if not s.smtp_host:
        raise RuntimeError("SMTP is not configured")
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.smtp_from, to, subject
    msg.set_content(body)
    if s.smtp_port == 465:
        server = smtplib.SMTP_SSL(s.smtp_host, 465, timeout=15)
    else:
        server = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15)
    with server:
        if s.smtp_user:
            if s.smtp_port != 465:
                server.starttls()
            server.login(s.smtp_user, s.smtp_password)
        server.send_message(msg)
