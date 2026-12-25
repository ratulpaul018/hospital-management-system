/** Users, clinic setup, automation monitoring, audit and analytics. */
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { User } from "../auth.ts";
import { config } from "../config.ts";
import { one, type Row, setting, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint } from "../http.ts";
import { provider } from "../llm.ts";
import { notifyStaff } from "../notify.ts";
import { notifyAbout, whenText } from "../scheduling.ts";

export const admin = new Hono();
const ADMIN = ["admin" as const];

// ---------- users ----------
endpoint(admin, "GET", "/admin/users", { access: ADMIN }, ({ tx }) =>
  tx`select u.id, u.email, u.full_name, u.role, u.is_active, u.created_at, d.id as doctor_id, d.full_name as doctor_profile
    from users u left join doctors d on d.user_id = u.id order by (u.role = 'patient'), u.role, u.email limit 500`);

/** Supabase Auth creates the login and emails the invitation. This is the only place that uses the secret key. */
async function inviteLogin(email: string, fullName: string): Promise<string> {
  const redirect = encodeURIComponent(`${config.siteUrls[0]}/reset-password`);
  const r = await fetch(`${config.authUrl}/invite?redirect_to=${redirect}`, {
    method: "POST", signal: AbortSignal.timeout(20_000), body: JSON.stringify({ email, data: { full_name: fullName } }),
    headers: { apikey: config.secretKey, Authorization: `Bearer ${config.secretKey}`, "Content-Type": "application/json" },
  }).catch(() => { throw new ApiError(502, "Supabase Auth could not be reached."); });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status < 500 ? 400 : 502, `Supabase: ${body.msg ?? body.message ?? r.status}`);
  return body.id;
}

const Invite = z.object({ email: z.email(), full_name: z.string().min(2).max(120), role: z.enum(["doctor", "receptionist", "nurse", "admin", "auditor"]) });
endpoint(admin, "POST", "/admin/users", { access: ADMIN, body: Invite, status: 201 }, async ({ tx, user, body: b }) => {
  if (await one(tx`select 1 from users where lower(email) = lower(${b.email})`)) throw new ApiError(409, "This email already has an account. Change its role in the list instead.");
  const id = await inviteLogin(b.email, b.full_name);
  await tx`insert into users (id, email, full_name, role) values (${id}, ${b.email.toLowerCase()}, ${b.full_name}, ${b.role})
    on conflict (id) do update set role = excluded.role, full_name = excluded.full_name`;
  await audit(tx, user, "user.invited", "user", id, { role: b.role });
  return { id };
});

const UserPatch = z.object({ role: z.enum(["patient", "doctor", "receptionist", "nurse", "admin", "auditor"]).optional(), is_active: z.boolean().optional() });
endpoint(admin, "PATCH", "/admin/users/:id", { access: ADMIN, body: UserPatch }, async ({ tx, user, id, body: b }) => {
  if (id === user.id) throw new ApiError(409, "You cannot change your own role or disable yourself.");
  const r = await tx`update users set role = coalesce(${b.role ?? null}::user_role, role), is_active = coalesce(${b.is_active ?? null}::boolean, is_active) where id::text = ${id}`;
  if (!r.count) throw new ApiError(404, "User not found");
  await audit(tx, user, "user.changed", "user", id, b);
  return { ok: true };
});

// ---------- clinic setup ----------
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Enter a time such as 09:00");
const Money = z.number().min(0).nullish();
const Doctor = z.object({
  full_name: z.string().min(3).max(120), title: z.string().min(2).max(120), specialty_id: z.number().int(),
  qualifications: z.string().max(300).default(""), bio: z.string().max(2000).default(""), consultation_minutes: z.number().int().min(5).max(180).default(20),
  fee_bdt: Money, is_active: z.boolean().default(true), user_id: z.string().nullish(),
  schedule: z.array(z.object({ weekday: z.number().int().min(0).max(6), start_time: Time, end_time: Time })).max(30).default([]),
});

endpoint(admin, "GET", "/admin/doctors", { access: ADMIN }, ({ tx }) =>
  tx`select d.*, s.name as specialty, coalesce((select jsonb_agg(jsonb_build_object('weekday', x.weekday, 'start_time', x.start_time, 'end_time', x.end_time) order by x.weekday, x.start_time)
      from doctor_schedules x where x.doctor_id = d.id), '[]') as schedule
    from doctors d join specialties s on s.id = d.specialty_id order by d.full_name`);

async function saveDoctor(tx: Tx, user: User, b: z.output<typeof Doctor>, id: string | null): Promise<Row> {
  if (b.user_id && !await one(tx`select 1 from users where id::text = ${b.user_id} and role = 'doctor'`)) throw new ApiError(422, "The linked login must have the doctor role.");
  if (b.schedule.some((s) => s.end_time.slice(0, 5) <= s.start_time.slice(0, 5))) throw new ApiError(422, "Each shift must end after it starts.");
  const { schedule, ...rest } = b, values = { ...rest, fee_bdt: b.fee_bdt ?? null, user_id: b.user_id || null };
  const d = await one(id ? tx`update doctors set ${tx(values)} where id::text = ${id} returning id` : tx`insert into doctors ${tx(values)} returning id`);
  if (!d) throw new ApiError(404, "Doctor not found");
  await tx`delete from doctor_schedules where doctor_id = ${d.id}`;
  if (schedule.length) await tx`insert into doctor_schedules ${tx(schedule.map((s) => ({ doctor_id: d.id, ...s })))}`;
  await audit(tx, user, "doctor.saved", "doctor", d.id);
  return d;
}
endpoint(admin, "POST", "/admin/doctors", { access: ADMIN, body: Doctor, status: 201 }, ({ tx, user, body }) => saveDoctor(tx, user, body, null));
endpoint(admin, "PUT", "/admin/doctors/:id", { access: ADMIN, body: Doctor }, ({ tx, user, body, id }) => saveDoctor(tx, user, body, id));

const TimeOff = z.object({ starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }) });
endpoint(admin, "POST", "/admin/doctors/:id/time-off", { access: ["admin", "receptionist"], body: TimeOff, status: 201 }, async ({ tx, user, id, body }) => {
  const from = new Date(body.starts_at), to = new Date(body.ends_at);
  if (to <= from) throw new ApiError(422, "The end must be after the start.");
  await tx`insert into doctor_time_off (doctor_id, starts_at, ends_at) values (${id}, ${from}, ${to})`;
  const clashes = await tx`select id, starts_at from appointments where doctor_id::text = ${id} and status = 'confirmed' and starts_at < ${to} and ends_at > ${from} order by starts_at`;
  for (const a of clashes) await notifyAbout(tx, a.id, "doctor_unavailable", `:${Math.floor(a.starts_at.getTime() / 1000)}`);
  if (clashes.length) {
    const { full_name } = await one(tx`select full_name from doctors where id::text = ${id}`);
    const title = `Move ${clashes.length} appointment(s): ${full_name} is away from ${whenText(from)}`;
    const task = await one(tx`insert into tasks (kind, title) values ('reschedule', ${title}) returning id`);
    await notifyStaff(tx, ["receptionist"], "staff_task", `task:${task.id}`, { title });
  }
  await audit(tx, user, "doctor.time_off", "doctor", id);
  return { appointments_to_move: clashes.length };
});

endpoint(admin, "GET", "/admin/services", { access: ADMIN }, ({ tx }) => tx`select * from services order by name`);

const Service = z.object({ name: z.string().min(2).max(120), name_bn: z.string().max(120).default(""), description: z.string().max(500).default(""), price_bdt: Money, is_active: z.boolean().default(true) });
endpoint(admin, "POST", "/admin/services", { access: ADMIN, body: Service, status: 201 }, async ({ tx, user, body: b }) => {
  const s = await one(tx`insert into services (name, name_bn, description, price_bdt, is_active) values (${b.name}, ${b.name_bn}, ${b.description}, ${b.price_bdt ?? null}, ${b.is_active})
    on conflict (name) do update set name_bn = excluded.name_bn, description = excluded.description, price_bdt = excluded.price_bdt, is_active = excluded.is_active returning id`);
  await audit(tx, user, "service.saved", "service", s.id, { price: b.price_bdt ?? null });
  return s;
});

const Clinic = z.object({ name: z.string().min(2).max(80), phone: z.string().max(40).default(""), address: z.string().max(300).default(""), emergency_number: z.string().regex(/^[0-9+ -]{2,20}$/, "Enter a phone number").default("999") });
endpoint(admin, "PUT", "/admin/clinic", { access: ADMIN, body: Clinic }, async ({ tx, user, body }) => {
  await tx`update app_settings set value = ${tx.json(body)}, updated_at = now() where key = 'clinic'`;
  await audit(tx, user, "clinic.changed", "setting", "clinic");
  return { ok: true };
});

endpoint(admin, "PUT", "/admin/ai", { access: ["admin", "doctor"], body: z.object({ enabled: z.boolean() }) }, async ({ tx, user, body }) => {
  await tx`update app_settings set value = ${tx.json(body.enabled)}, updated_at = now() where key = 'ai_enabled'`;
  await audit(tx, user, body.enabled ? "ai.enabled" : "ai.disabled", "setting", "ai_enabled");
  return { ok: true };
});

// ---------- overview, automation, audit ----------
endpoint(admin, "GET", "/admin/overview", { access: ADMIN }, async ({ tx }) => {
  const zone = config.timezone;
  const counts = await one(tx`select (select count(*) from patients) as patients,
    (select count(*) from appointments where date_trunc('month', starts_at at time zone ${zone}) = date_trunc('month', now() at time zone ${zone}) and status <> 'cancelled') as appointments,
    (select count(*) from escalations where status = 'open') as alerts,
    (select count(*) from outbox_events where event_type like '%reminder' and status = 'delivered') as delivered,
    (select count(*) from outbox_events where event_type like '%reminder' and status in ('delivered', 'failed', 'dead')) as finished,
    (select count(*) from follow_ups where status = 'pending') as follow_ups,
    (select count(*) from appointments where status = 'no_show') as no_shows,
    (select count(*) from appointments where status in ('completed', 'no_show')) as closed`);
  const trend = await tx`select to_char(m, 'Mon') as label, (select count(*) from appointments a where a.status <> 'cancelled' and date_trunc('month', a.starts_at at time zone ${zone}) = m) as value
    from generate_series(date_trunc('month', now() at time zone ${zone}) - interval '5 months', date_trunc('month', now() at time zone ${zone}), interval '1 month') m order by m`;
  return {
    ...counts, trend, n8n_configured: !!config.n8nWebhookUrl, ai_enabled: await setting(tx, "ai_enabled"), ai_provider: provider(),
    activity: await tx`select action, at from audit_logs where (action not like '%viewed' and action not like '%opened') or action = 'escalation.opened' order by id desc limit 6`,
  };
});

endpoint(admin, "GET", "/admin/automation", { access: ["admin", "auditor"] }, async ({ tx }) => ({
  n8n_configured: !!config.n8nWebhookUrl, sms_enabled: config.smsEnabled,
  scheduler_running: (await one(tx`select last_run > now() - interval '5 minutes' as ok from private.scheduler`))?.ok ?? false,
  counts: await tx`select event_type, status, count(*) as n from outbox_events where created_at > now() - interval '30 days' group by 1, 2 order by 1, 2`,
  events: await tx`select id, event_type, channel, regexp_replace(recipient, '^(.{2}).*(@.*|.{2})$', '\\1***\\2') as recipient, status, attempts, last_error, created_at, delivered_at
    from outbox_events order by created_at desc limit 100`,
  ai: await tx`select agent, count(*) as turns, count(*) filter (where escalated) as escalated, count(*) filter (where grounded = false) as no_source,
      count(*) filter (where injection_suspected) as injection, round(avg(latency_ms))::int as avg_ms
    from ai_events where created_at > now() - interval '30 days' group by agent order by turns desc`,
}));

endpoint(admin, "POST", "/admin/automation/:id/retry", { access: ADMIN }, async ({ tx, user, id }) => {
  const r = await tx`update outbox_events set status = 'pending', attempts = 0, next_attempt_at = now() where id::text = ${id} and status in ('failed', 'dead')`;
  if (!r.count) throw new ApiError(409, "Only failed notifications can be retried.");
  await audit(tx, user, "notification.retried", "outbox_event", id);
  return { ok: true };
});

endpoint(admin, "GET", "/admin/audit", { access: ["admin", "auditor"] }, ({ tx, c }) => {
  const before = Number(c.req.query("before")) || 0;
  return tx`select l.id, l.at, l.actor_role, coalesce(u.email, '') as actor, l.action, l.entity, l.entity_id, l.ip, l.meta from audit_logs l
    left join users u on u.id = l.actor_id where l.action ilike ${`%${c.req.query("action") ?? ""}%`} ${before ? tx`and l.id < ${before}` : tx``} order by l.id desc limit 100`;
});

/** Quotes a cell when needed, and stops spreadsheet programs from running a name as a formula. */
const cell = (v: unknown) => {
  const s = String(v).replace(/^[=+\-@\t]/, "'$&");
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
endpoint(admin, "GET", "/admin/reports/appointments.csv", { access: ADMIN }, async ({ tx, user }) => {
  const list = await tx`select a.starts_at, d.full_name, s.name, a.visit_type, a.status, a.source from appointments a
    join doctors d on d.id = a.doctor_id join specialties s on s.id = d.specialty_id order by a.starts_at`;
  const lines = [["date", "doctor", "specialty", "visit_type", "status", "source"], // operational data only, no patient names
    ...list.map((a) => [whenText(a.starts_at), a.full_name, a.name, a.visit_type, a.status, a.source])];
  await audit(tx, user, "report.exported", "report", "appointments");
  return new Response(lines.map((l) => l.map(cell).join(",") + "\r\n").join(""), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="appointments.csv"' } });
});
