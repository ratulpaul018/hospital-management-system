/** Background work, started every minute by Supabase Cron (see migration 0003). */
import { config } from "./config.ts";
import { sql, transaction } from "./db.ts";
import { dispatch, notifyPatient, notifySide, notifyStaff } from "./notify.ts";
import { emergencyNumber } from "./agents.ts";
import { dayText, timeText, whenText } from "./scheduling.ts";
import { syncVideoCalls } from "./video.ts";

async function remind(): Promise<void> {
  await transaction(async (tx) => {
    const due = await tx`select a.id, a.patient_id, a.starts_at, a.serial_no, a.mode, d.full_name as doctor, h.name as hospital, h.timezone
      from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
      where a.status = 'confirmed' and a.starts_at between now() + interval '1 hour' and now() + interval '24 hours'
        and a.created_at < now() - interval '1 hour'
        and not exists (select 1 from doctor_time_off x where x.doctor_id = a.doctor_id and (x.hospital_id is null or x.hospital_id = a.hospital_id) and x.starts_at < a.ends_at and x.ends_at > a.starts_at)
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'reminder:' || a.id || ':' || floor(extract(epoch from a.starts_at)) || ':%')`;
    for (const a of due) { // the start time is part of the key, so a moved appointment gets a new reminder
      await notifyPatient(tx, a.patient_id, "appointment_reminder", `reminder:${a.id}:${Math.floor(a.starts_at.getTime() / 1000)}`,
        { doctor: `${a.doctor} (${a.hospital})`, when: whenText(a.starts_at, a.timezone), serial: a.serial_no, mode: a.mode });
    }
    const followUps = await tx`select f.id, f.patient_id, f.due_date, d.full_name as doctor from follow_ups f join doctors d on d.id = f.doctor_id
      where f.status = 'pending' and f.due_date <= (now() at time zone ${config.timezone})::date + 3
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'followup:' || f.id || ':%')`;
    for (const f of followUps) {
      await notifyPatient(tx, f.patient_id, "follow_up_reminder", `followup:${f.id}`, { doctor: f.doctor, when: dayText(f.due_date) });
    }
    const forms = await tx`select a.id, a.patient_id, a.starts_at, d.full_name as doctor, h.timezone from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
      where a.status = 'confirmed' and a.starts_at between now() + interval '2 hours' and now() + interval '48 hours'
        and a.created_at < now() - interval '1 hour'
        and not exists (select 1 from doctor_time_off x where x.doctor_id = a.doctor_id and (x.hospital_id is null or x.hospital_id = a.hospital_id) and x.starts_at < a.ends_at and x.ends_at > a.starts_at)
        and not exists (select 1 from intake_forms i where i.patient_id = a.patient_id and i.created_at > now() - interval '90 days')
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'intake:' || a.id || ':%')`;
    for (const a of forms) await notifyPatient(tx, a.patient_id, "intake_reminder", `intake:${a.id}`, { doctor: a.doctor, when: whenText(a.starts_at, a.timezone) });
    // One email for each run of unread messages: the key holds the oldest unread one.
    const unread = await tx`select m.patient_id, min(m.id) as first from messages m where not m.from_patient and m.read_at is null
      group by m.patient_id having min(m.created_at) between now() - interval '1 day' and now() - interval '15 minutes'
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'unread:' || m.patient_id || ':' || min(m.id) || ':%')`;
    for (const m of unread) await notifyPatient(tx, m.patient_id, "new_message", `unread:${m.patient_id}:${m.first}`);
    const visits = await tx`select a.id, a.patient_id, d.full_name as doctor from appointments a join doctors d on d.id = a.doctor_id
      where a.status = 'completed' and a.ends_at between now() - interval '5 days' and now() - interval '3 days'
        and not exists (select 1 from reviews r where r.appointment_id = a.id)
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'rate:' || a.id || ':%')`;
    for (const a of visits) await notifyPatient(tx, a.patient_id, "rate_visit", `rate:${a.id}`, { doctor: a.doctor });
  });
}

/** One email for each patient and time, however many medicines are due. Looks back ten minutes in case a run was missed. */
async function medicines(): Promise<void> {
  await transaction(async (tx) => {
    const due = await tx`select m.patient_id, m.due_at from medicine_due(now() - interval '10 minutes', now(), ${config.timezone}) m
      where m.is_on and not exists (select 1 from medicine_doses x where x.reminder_id = m.reminder_id and x.due_at = m.due_at)
        and (select granted from consents c where c.patient_id = m.patient_id and c.kind = 'messaging' order by c.id desc limit 1)
      group by m.patient_id, m.due_at`;
    for (const m of due) await notifyPatient(tx, m.patient_id, "medicine_time", `medicine:${m.patient_id}:${m.due_at.getTime() / 1000}`, { time: timeText(m.due_at) });
  });
}

async function care(): Promise<void> {
  await transaction(async (tx) => {
    // From 10 in the morning on the day after a completed visit.
    const visits = await tx`insert into check_ins (appointment_id, patient_id)
      select a.id, a.patient_id from appointments a, (select now() at time zone ${config.timezone} as local) n
      where a.status = 'completed' and n.local::time >= '10:00' and (a.starts_at at time zone ${config.timezone})::date between n.local::date - 2 and n.local::date - 1
      on conflict do nothing returning appointment_id, patient_id, (select d.full_name from doctors d join appointments v on v.doctor_id = d.id where v.id = appointment_id) as doctor`;
    for (const a of visits) await notifyPatient(tx, a.patient_id, "check_in", `check_in:${a.appointment_id}`, { doctor: a.doctor, emergency: await emergencyNumber(tx) });

    const calls = await tx`select a.id, a.patient_id, a.starts_at, a.mode, d.full_name as doctor, h.timezone from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
      where a.status = 'confirmed' and a.mode <> 'clinic' and a.starts_at between now() and now() + interval '15 minutes'
        and not exists (select 1 from doctor_time_off x where x.doctor_id = a.doctor_id and (x.hospital_id is null or x.hospital_id = a.hospital_id) and x.starts_at < a.ends_at and x.ends_at > a.starts_at)`;
    for (const a of calls) await notifyPatient(tx, a.patient_id, `call_soon_${a.mode}`, `call:${a.id}:${a.starts_at.getTime() / 1000}`, { doctor: a.doctor, when: whenText(a.starts_at, a.timezone) });

    // One reminder for each run of unanswered questions.
    const late = await tx`select side, doctor_id, hospital_id, min(id) as first from messages where from_patient and answered_at is null
      group by patient_id, side, doctor_id, hospital_id having min(created_at) between now() - interval '3 days' and now() - interval '24 hours'`;
    for (const q of late) await notifySide(tx, { side: q.side, doctor_id: q.doctor_id, hospital_id: q.hospital_id }, "question_late", `question_late:${q.first}`);
  });
}

async function escalateUnacknowledged(): Promise<void> {
  await transaction(async (tx) => {
    const late = await tx`update escalations set level = level + 1,
        sla_due_at = now() + case urgency when 'emergency' then interval '5 minutes' else interval '30 minutes' end
      where status = 'open' and sla_due_at < now() and level < 5 returning id, ref, urgency, level, sla_due_at, hospital_id`;
    for (const e of late) {
      await notifyStaff(tx, ["doctor", "nurse", "admin"], "escalation_alert", `esc:${e.id}:${e.level}:${e.sla_due_at.getTime()}`,
        { ref: e.ref, urgency: `OVERDUE ${e.urgency}`, when: whenText(e.sla_due_at) }, e.hospital_id);
      if (e.hospital_id) await notifyStaff(tx, ["admin"], "escalation_alert", `esc:${e.id}:${e.level}:${e.sla_due_at.getTime()}`, { ref: e.ref, urgency: `OVERDUE ${e.urgency}`, when: whenText(e.sla_due_at) });
    }
  });
}

/** Each step runs even when an earlier one fails, most urgent first. */
export async function runJobs(): Promise<Record<string, string>> {
  const steps: Record<string, () => Promise<unknown>> = {
    escalations: escalateUnacknowledged,
    medicines,
    care,
    reminders: remind,
    video: syncVideoCalls,
    dispatch,
    cleanup: () => sql`delete from rate_limits where resets_at < now()`,
  };
  const result: Record<string, string> = {};
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
      result[name] = "ok";
    } catch (ex) {
      console.error(`job ${name} failed:`, (ex as Error).name, (ex as { code?: string }).code ?? "");
      result[name] = "failed";
    }
  }
  if (!Object.values(result).includes("failed")) await sql`update private.scheduler set last_run = now()`;
  return result;
}
