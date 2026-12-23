"""Celery worker and schedule."""
from celery import Celery

from . import notify
from .config import settings
from .db import rows, tx
from .scheduling import tz, when_text

app = Celery("hms", broker=settings().redis_url)
app.conf.update(
    timezone=settings().clinic_timezone, task_ignore_result=True, broker_connection_retry_on_startup=True,
    beat_schedule_filename="/tmp/celerybeat",
    beat_schedule={
        "dispatch": {"task": "hms.dispatch", "schedule": 10.0, "options": {"expires": 10}},
        "escalations": {"task": "hms.escalate_unacknowledged", "schedule": 60.0, "options": {"expires": 60}},
        "reminders": {"task": "hms.reminders", "schedule": 300.0, "options": {"expires": 300}},
    },
)


@app.task(name="hms.dispatch")
def dispatch():
    notify.dispatch()


@app.task(name="hms.reminders")
def reminders():
    with tx() as conn:
        due = rows(conn, """select a.id, a.patient_id, a.starts_at, a.serial_no, d.full_name as doctor
            from appointments a join doctors d on d.id = a.doctor_id
            where a.status = 'confirmed' and a.starts_at between now() + interval '1 hour' and now() + interval '24 hours'
              and a.created_at < now() - interval '1 hour'""")
        for a in due:
            # The start time is part of the key, so a moved appointment gets a new reminder.
            notify.notify_patient(conn, a["patient_id"], "appointment_reminder",
                                  f"reminder:{a['id']}:{int(a['starts_at'].timestamp())}",
                                  doctor=a["doctor"], when=when_text(a["starts_at"]), serial=a["serial_no"])
        for f in rows(conn, """select f.id, f.patient_id, f.due_date, d.full_name as doctor from follow_ups f
                join doctors d on d.id = f.doctor_id
                where f.status = 'pending' and f.due_date <= (now() at time zone %s)::date + 3""", str(tz())):
            notify.notify_patient(conn, f["patient_id"], "follow_up_reminder", f"followup:{f['id']}",
                                  doctor=f["doctor"], when=f["due_date"].strftime("%d %b %Y"))


@app.task(name="hms.escalate_unacknowledged")
def escalate_unacknowledged():
    with tx() as conn:
        late = rows(conn, """update escalations set level = level + 1,
                sla_due_at = now() + case urgency when 'emergency' then interval '5 minutes' else interval '30 minutes' end
            where status = 'open' and sla_due_at < now() and level < 5 returning id, ref, urgency, level, sla_due_at""")
        for e in late:
            notify.notify_staff(conn, ["doctor", "nurse", "admin"], "escalation_alert", f"esc:{e['id']}:{e['level']}",
                                ref=e["ref"], urgency=f"OVERDUE {e['urgency']}", when=when_text(e["sla_due_at"]))
