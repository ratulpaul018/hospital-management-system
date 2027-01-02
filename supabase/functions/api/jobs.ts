/** Background work, started every minute by Supabase Cron (see migration 0003). */
import { config } from "./config.ts";
import { one, sql, transaction, type Tx } from "./db.ts";
import { dispatch, enqueue, notifyPatient, notifySide, notifyStaff } from "./notify.ts";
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

/** Extra reminders that a signed-in patient can switch off in Settings. */
const wantsExtras = (tx: Tx, patient: ReturnType<Tx>) => tx`not exists (select 1 from patients w join users u on u.id = w.user_id where w.id = ${patient} and not u.optional_emails)`;

async function extras(): Promise<void> {
  await transaction(async (tx) => {
    const soon = await tx`select a.id, a.patient_id, a.starts_at, d.full_name as doctor, h.name as hospital, h.timezone
      from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
      where a.status = 'confirmed' and a.mode = 'clinic' and a.starts_at between now() + interval '30 minutes' and now() + interval '2 hours'
        and a.created_at < now() - interval '3 hours' and ${wantsExtras(tx, tx`a.patient_id`)}
        and not exists (select 1 from doctor_time_off x where x.doctor_id = a.doctor_id and (x.hospital_id is null or x.hospital_id = a.hospital_id) and x.starts_at < a.ends_at and x.ends_at > a.starts_at)
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'soon:' || a.id || ':' || floor(extract(epoch from a.starts_at)) || ':%')`;
    for (const a of soon) await notifyPatient(tx, a.patient_id, "appointment_soon", `soon:${a.id}:${Math.floor(a.starts_at.getTime() / 1000)}`,
      { doctor: `${a.doctor} (${a.hospital})`, when: whenText(a.starts_at, a.timezone) });

    const overdue = await tx`select f.id, f.patient_id, f.due_date, d.full_name as doctor from follow_ups f join doctors d on d.id = f.doctor_id
      where f.status = 'pending' and f.due_date between (now() at time zone ${config.timezone})::date - 7 and (now() at time zone ${config.timezone})::date - 1
        and (now() at time zone ${config.timezone})::time >= '10:00' and ${wantsExtras(tx, tx`f.patient_id`)}
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'overdue:' || f.id || ':%')`;
    for (const f of overdue) await notifyPatient(tx, f.patient_id, "follow_up_overdue", `overdue:${f.id}`, { doctor: f.doctor, when: dayText(f.due_date) });

    // One email a day at most, however many courses end.
    const ending = await tx`select distinct r.patient_id, (now() at time zone ${config.timezone})::date::text as day from medicine_reminders r
      where r.is_on and r.ends_at between now() and now() + interval '1 day' and r.ends_at - r.starts_at > interval '2 days'
        and (now() at time zone ${config.timezone})::time >= '09:00' and ${wantsExtras(tx, tx`r.patient_id`)}
        and not exists (select 1 from outbox_events o where o.dedupe_key like 'course:' || r.patient_id || ':' || (now() at time zone ${config.timezone})::date || ':%')`;
    for (const m of ending) await notifyPatient(tx, m.patient_id, "course_ending", `course:${m.patient_id}:${m.day}`);
  });
}

/** Free databases hold 500 MB. Warn well before that. */
const WARN_MB = 350;
/** One morning email to each doctor, staff member and administrator who has something to do. */
async function digests(): Promise<void> {
  await transaction(async (tx) => {
    const { day, hour, size } = await one(tx`select (now() at time zone ${config.timezone})::date::text as day,
      extract(hour from now() at time zone ${config.timezone})::int as hour, (pg_database_size(current_database()) / 1048576)::int as size`);
    if (hour < 8 || hour >= 12) return;
    const today = tx`(a.starts_at at time zone ${config.timezone})::date = ${day}::date and a.status in ('confirmed', 'checked_in')`;
    const doctors = await tx`select u.id, u.email,
        (select count(*) from appointments a where a.doctor_id = d.id and ${today}) as visits,
        (select count(*) from prescriptions p where p.doctor_id = d.id and p.status = 'draft') as drafts,
        (select count(*) from messages m where m.side = 'doctor' and m.doctor_id = d.id and m.from_patient and m.answered_at is null) as questions
      from users u join doctors d on d.user_id = u.id where u.is_active and u.role = 'doctor' and u.optional_emails`;
    for (const d of doctors) {
      if (d.visits || d.drafts || d.questions) await enqueue(tx, "doctor_day", "en", "email", d.email, `day:${day}:${d.id}`, { visits: d.visits, drafts: d.drafts, questions: d.questions });
    }
    const staff = await tx`select u.id, u.email,
        (select count(*) from appointments a where a.hospital_id = m.hospital_id and ${today}) as visits,
        (select count(*) from tasks t where t.status = 'open' and (t.hospital_id is null or t.hospital_id = m.hospital_id)) as tasks,
        (select count(*) from messages q where q.side = 'hospital' and q.hospital_id = m.hospital_id and q.from_patient and q.answered_at is null) as questions
      from users u join hospital_members m on m.user_id = u.id where u.is_active and u.role in ('nurse', 'receptionist') and u.optional_emails`;
    for (const s of staff) {
      if (s.visits || s.tasks || s.questions) await enqueue(tx, "staff_day", "en", "email", s.email, `day:${day}:${s.id}`, { visits: s.visits, tasks: s.tasks, questions: s.questions });
    }
    const w = await one(tx`select (select count(*) from access_requests where status = 'pending') as signups, (select count(*) from site_messages where status = 'new') as messages`);
    const admins = await tx`select id, email, optional_emails from users where is_active and role = 'admin'`;
    for (const a of admins) {
      if (a.optional_emails && (w.signups || w.messages)) await enqueue(tx, "admin_day", "en", "email", a.email, `day:${day}:${a.id}`, { signups: w.signups, messages: w.messages, size });
      // Once a week, and also to those who switched the morning email off.
      if (size >= WARN_MB) await enqueue(tx, "storage_warning", "en", "email", a.email, `storage:${Math.floor(Date.parse(day) / 604800000)}:${a.id}`, { size });
    }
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
    extras,
    digests,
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
