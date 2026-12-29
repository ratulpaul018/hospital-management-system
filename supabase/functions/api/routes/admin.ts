/** Users, clinic setup, automation monitoring, audit and analytics. */
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { User } from "../auth.ts";
import { config } from "../config.ts";
import { one, type Row, setting, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { provider } from "../llm.ts";
import { notifyAccount } from "../notify.ts";
import { addTimeOff, clinicHours, whenText } from "../scheduling.ts";

export const admin = new Hono();
const ADMIN = ["admin" as const];

// ---------- users ----------
endpoint(admin, "GET", "/admin/users", { access: ADMIN }, ({ tx }) =>
  tx`select u.id, u.email, u.full_name, u.role, u.is_active, u.created_at, d.id as doctor_id, d.full_name as doctor_profile, l.last_sign_in_at,
      r.requested, r.status as request_status, r.created_at as requested_at
    from users u left join doctors d on d.user_id = u.id left join auth.users l on l.id = u.id
      left join access_requests r on r.user_id = u.id order by (r.status = 'pending') is true desc, (u.role = 'patient'), u.role, u.email limit 1000`);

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

/** Every role an administrator can hand out. Admin is missing on purpose: private.admin_emails decides that. */
const StaffRole = z.enum(["doctor", "receptionist", "nurse", "auditor"]);
const Invite = z.object({ email: z.email(), full_name: z.string().min(2).max(120), role: StaffRole });
endpoint(admin, "POST", "/admin/users", { access: ADMIN, body: Invite, status: 201 }, async ({ tx, user, body: b }) => {
  if (await one(tx`select 1 from users where lower(email) = lower(${b.email})`)) throw new ApiError(409, "This email already has an account. Change its role in the list instead.");
  const id = await inviteLogin(b.email, b.full_name);
  await tx`insert into users (id, email, full_name, role) values (${id}, ${b.email.toLowerCase()}, ${b.full_name}, ${b.role})
    on conflict (id) do update set role = excluded.role, full_name = excluded.full_name`;
  await audit(tx, user, "user.invited", "user", id, { role: b.role });
  return { id };
});

const Decision = z.discriminatedUnion("approve", [z.object({ approve: z.literal(true), role: StaffRole }), z.object({ approve: z.literal(false) })]);
endpoint(admin, "POST", "/admin/users/:id/decision", { access: ADMIN, body: Decision }, async ({ tx, user, id, body: b }) => {
  const r = await one(tx`update access_requests set status = ${b.approve ? "approved" : "rejected"}, decided_at = now(), decided_by = ${user.id}
    where user_id::text = ${id} and status = 'pending' returning requested`);
  if (!r) throw new ApiError(409, "This request has already been decided.");
  if (b.approve) await tx`update users set role = ${b.role} where id::text = ${id}`;
  await audit(tx, user, b.approve ? "user.access_approved" : "user.access_rejected", "user", id, { requested: r.requested, ...(b.approve && { role: b.role }) });
  await notifyAccount(tx, id, b.approve ? "access_approved" : "access_rejected", `access-decided:${id}`);
  return { ok: true };
});

const UserPatch = z.object({ role: z.enum(["patient", ...StaffRole.options]).optional(), is_active: z.boolean().optional() });
endpoint(admin, "PATCH", "/admin/users/:id", { access: ADMIN, body: UserPatch }, async ({ tx, user, id, body: b }) => {
  if (id === user.id) throw new ApiError(409, "You cannot change your own role or disable yourself.");
  const old = await one(tx`select role from users where id::text = ${id} for update`);
  if (!old) throw new ApiError(404, "User not found");
  if (b.role && old.role === "admin") throw new ApiError(409, "The administrators are fixed. Their role cannot be changed here.");
  // Giving a role by hand also settles a waiting or rejected sign-up request.
  if (b.role && b.role !== "patient") await tx`update access_requests set status = 'approved', decided_at = now(), decided_by = ${user.id} where user_id::text = ${id} and status <> 'approved'`;
  await tx`update users set role = coalesce(${b.role ?? null}::user_role, role), is_active = coalesce(${b.is_active ?? null}::boolean, is_active) where id::text = ${id}`;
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
  const { closed_days } = await clinicHours(tx);
  if (b.schedule.some((s) => closed_days.includes(s.weekday))) throw new ApiError(422, "A shift is on a day when the clinic is closed. Remove it, or change the closed days first.");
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
  if (!await one(tx`select 1 from doctors where id::text = ${id}`)) throw new ApiError(404, "Doctor not found");
  return await addTimeOff(tx, user, id, new Date(body.starts_at), new Date(body.ends_at));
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

const Hours = z.object({ closed_days: z.array(z.number().int().min(0).max(6)).max(6, "The clinic must open on at least one day.").transform((d) => [...new Set(d)].sort()), open: Time, close: Time });
endpoint(admin, "PUT", "/admin/hours", { access: ADMIN, body: Hours }, async ({ tx, user, body }) => {
  if (body.close <= body.open) throw new ApiError(422, "Closing time must be after opening time.");
  await tx`insert into app_settings (key, value) values ('hours', ${tx.json(body)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  await audit(tx, user, "clinic.hours_changed", "setting", "hours");
  // Booked visits are never cancelled automatically. The administrator is told how many fall on a closed day.
  const { n } = await one(tx`select count(*) as n from appointments where status = 'confirmed' and starts_at > now()
    and extract(isodow from starts_at at time zone ${config.timezone})::int - 1 = any(${body.closed_days}::int[])`);
  return { visits_on_closed_days: n };
});

endpoint(admin, "PUT", "/admin/ai", { access: ["admin", "doctor"], body: z.object({ enabled: z.boolean() }) }, async ({ tx, user, body }) => {
  await tx`update app_settings set value = ${tx.json(body.enabled)}, updated_at = now() where key = 'ai_enabled'`;
  await audit(tx, user, body.enabled ? "ai.enabled" : "ai.disabled", "setting", "ai_enabled");
  return { ok: true };
});

// ---------- overview, automation, audit ----------
endpoint(admin, "GET", "/admin/overview", { access: ADMIN }, async ({ tx }) => {
  const zone = config.timezone;
  const counts = await one(tx`select (select count(*) from patients) as patients, (select count(*) from doctors where is_active) as doctors,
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

const EventFilter = z.object({ status: z.enum(["", "delivered", "waiting", "failed", "dead", "skipped"]).default(""), page: z.coerce.number().int().min(0).max(1000).default(0) });
endpoint(admin, "GET", "/admin/automation", { access: ["admin", "auditor"] }, async ({ tx, c }) => {
  const { status, page } = await parse(EventFilter, c.req.query()), wanted = status === "waiting" ? ["pending", "dispatched"] : [status];
  return {
  n8n_configured: !!config.n8nWebhookUrl, sms_enabled: config.smsEnabled,
  scheduler_running: (await one(tx`select last_run > now() - interval '5 minutes' as ok from private.scheduler`))?.ok ?? false,
  today: await one(tx`select count(*) as created, count(*) filter (where status = 'delivered') as delivered, count(*) filter (where status in ('failed', 'dead')) as undelivered
    from outbox_events where created_at >= (now() at time zone ${config.timezone})::date::timestamp at time zone ${config.timezone}`),
  /** The most recent failure since the last delivery: it tells the administrator what to repair. */
  problem: (await one(tx`select last_error from outbox_events where last_error is not null and status in ('failed', 'dead') and last_error not like 'Not sent%'
    and created_at > coalesce((select max(delivered_at) from outbox_events), '-infinity') order by created_at desc limit 1`))?.last_error ?? null,
  counts: await tx`select event_type, status, count(*) as n from outbox_events where created_at > now() - interval '30 days' group by 1, 2 order by 1, 2`,
  events: await tx`select id, event_type, channel, regexp_replace(recipient, '^(.{2}).*(@.*|.{2})$', '\\1***\\2') as recipient, status, attempts, last_error, created_at, delivered_at
    from outbox_events ${status ? tx`where status::text = any(${wanted})` : tx``} order by created_at desc, id limit 26 offset ${page * 25}`,
  ai: await tx`select agent, count(*) as turns, count(*) filter (where escalated) as escalated, count(*) filter (where grounded = false) as no_source,
      count(*) filter (where injection_suspected) as injection, round(avg(latency_ms))::int as avg_ms
    from ai_events where created_at > now() - interval '30 days' group by agent order by turns desc`,
  };
});

endpoint(admin, "POST", "/admin/automation/:id/retry", { access: ADMIN }, async ({ tx, user, id }) => {
  const r = await tx`update outbox_events set status = 'pending', attempts = 0, next_attempt_at = now() where id::text = ${id} and status in ('failed', 'dead')`;
  if (!r.count) throw new ApiError(409, "Only failed notifications can be retried.");
  await audit(tx, user, "notification.retried", "outbox_event", id);
  return { ok: true };
});

const AuditFilter = z.object({ action: z.string().max(100).default(""), who: z.string().max(100).default(""), day: z.union([z.literal(""), z.iso.date()]).default(""), before: z.coerce.number().int().min(0).default(0) });
endpoint(admin, "GET", "/admin/audit", { access: ["admin", "auditor"] }, async ({ tx, c }) => {
  const { action, who, day, before } = await parse(AuditFilter, c.req.query()), zone = config.timezone;
  const names = action.split(",").map((a) => `%${a.trim()}%`);
  return await tx`select l.id, l.at, l.actor_role, coalesce(u.email, '') as actor, coalesce(u.full_name, '') as actor_name, l.action, l.entity, l.entity_id, l.ip, l.meta from audit_logs l
    left join users u on u.id = l.actor_id where l.action ilike any(${names}) ${who ? tx`and (u.email ilike ${`%${who}%`} or u.full_name ilike ${`%${who}%`} or l.actor_role::text ilike ${`%${who}%`})` : tx``}
      ${day ? tx`and l.at >= ${day}::date::timestamp at time zone ${zone} and l.at < (${day}::date + 1)::timestamp at time zone ${zone}` : tx``} ${before ? tx`and l.id < ${before}` : tx``} order by l.id desc limit 100`;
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
