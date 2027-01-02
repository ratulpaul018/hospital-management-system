/** Writes approved, minimal-content notifications to the outbox and hands them to n8n. */
import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { config } from "./config.ts";
import { one, setting, transaction, type Tx } from "./db.ts";
import { ApiError } from "./errors.ts";

const MAX_ATTEMPTS = 5;

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };
let waiting = false;
/** Hands new notifications to n8n right after the reply, so an emergency alert does not wait for the next scheduled run. */
export function dispatchSoon(): void {
  if (!waiting) return;
  waiting = false;
  EdgeRuntime.waitUntil(dispatch().catch((ex) => console.error("dispatch failed:", ex.name)));
}

export function sameSecret(given: string | undefined, expected: string): boolean {
  const a = Buffer.from(given ?? ""), b = Buffer.from(expected);
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
export function requireN8n(given: string | undefined): void {
  if (!sameSecret(given, config.n8nSecret)) throw new ApiError(401, "Bad secret");
}

export async function consent(tx: Tx, patientId: string, kind: string): Promise<boolean> {
  return !!(await one(tx`select granted from consents where patient_id = ${patientId} and kind = ${kind} order by id desc limit 1`))?.granted;
}

type Values = Record<string, string | number>;
export async function enqueue(tx: Tx, event: string, lang: string, channel: string, recipient: string, dedupe: string, values: Values, skipped: string | null = null) {
  const template = await one(tx`select subject, body from notification_templates where event_type = ${event} and approved and language in (${lang}, 'en')
    order by (language = ${lang}) desc limit 1`);
  if (!template) return;
  const all: Values = { clinic: (await setting(tx, "clinic"))?.name ?? "Clinic", site: config.siteUrls[0], ...values };
  const fill = (text: string) => Object.entries(all).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, () => String(v)), text);
  await tx`insert into outbox_events (event_type, channel, recipient, subject, body, dedupe_key, status, last_error)
    values (${event}, ${channel}, ${recipient}, ${fill(template.subject).split(/\s+/).join(" ").trim()}, ${fill(template.body)}, ${dedupe}, ${skipped ? "skipped" : "pending"}, ${skipped})
    on conflict (dedupe_key) do nothing`;
  waiting ||= !skipped;
}

/** Added to the doctor's name, so that nobody travels to the clinic for a call. */
const CALL: Record<string, Record<string, string>> = { en: { phone: " (phone call)", video: " (video call)" }, bn: { phone: " (ফোন কল)", video: " (ভিডিও কল)" } };
export async function notifyPatient(tx: Tx, patientId: string, event: string, dedupe: string, values: Values = {}): Promise<void> {
  const p = await one(tx`select p.full_name, coalesce(u.email, p.email) as email, p.phone, coalesce(u.language, 'en') as lang
    from patients p left join users u on u.id = p.user_id where p.id = ${patientId}`);
  const skipped = await consent(tx, patientId, "messaging") ? null : "Patient has not agreed to messages";
  const call = CALL[p.lang]?.[values.mode];
  const targets = [["email", p.email], ...(config.smsEnabled ? [["sms", p.phone]] : [])];
  for (const [channel, to] of targets) {
    if (to) await enqueue(tx, event, p.lang, channel, to, `${dedupe}:${channel}`, { name: p.full_name, ...values, ...(call && { doctor: values.doctor + call }) }, skipped);
  }
}

/** Staff are told about their own hospital only; with no hospital, everyone with the role. If nobody has it, the administrators. */
export async function notifyStaff(tx: Tx, roles: string[], event: string, dedupe: string, values: Values, hospitalId: string | null = null): Promise<void> {
  const find = (wanted: string[]) => tx`select u.id, u.email from users u where u.is_active and u.role::text = any(${wanted}) and (u.role in ('admin', 'auditor') or ${hospitalId}::uuid is null
    or exists (select 1 from hospital_members m where m.user_id = u.id and m.hospital_id = ${hospitalId}::uuid)
    or exists (select 1 from doctors d join doctor_hospitals dh on dh.doctor_id = d.id and dh.is_active where d.user_id = u.id and dh.hospital_id = ${hospitalId}::uuid))`;
  let people = await find(roles);
  if (!people.length) people = await find(["admin"]);
  for (const u of people) await enqueue(tx, event, "en", "email", u.email, `${dedupe}:${u.id}`, values);
}

/** Tells a person about their own account. Not a health message, so it needs no messaging consent. */
export async function notifyAccount(tx: Tx, userId: string, event: string, dedupe: string): Promise<void> {
  const u = await one(tx`select email, full_name, language from users where id = ${userId}`);
  if (u) await enqueue(tx, event, u.language, "email", u.email, dedupe, { name: u.full_name });
}

/** Tells the chosen side about a question. Returns false when nobody there has an active account. */
export async function notifySide(tx: Tx, s: { side: string; doctor_id: string | null; hospital_id: string | null }, event: string, dedupe: string): Promise<boolean> {
  const people = s.side === "doctor"
    ? await tx`select u.id, u.email from users u join doctors d on d.user_id = u.id where d.id = ${s.doctor_id} and u.is_active and u.role = 'doctor'`
    : s.side === "admin" ? await tx`select id, email from users where is_active and role = 'admin'`
    : await tx`select u.id, u.email from users u join hospital_members m on m.user_id = u.id where m.hospital_id = ${s.hospital_id}::uuid and u.is_active and u.role in ('nurse', 'receptionist')`;
  for (const u of people) await enqueue(tx, event, "en", "email", u.email, `${dedupe}:${u.id}`, {});
  return people.length > 0;
}

/** Alerts the doctors and nurses of the hospital about a case; all of them when there is no hospital. */
export const notifyClinicians = (tx: Tx, hospitalId: string | null, dedupe: string, values: Values): Promise<void> =>
  notifyStaff(tx, ["doctor", "nurse"], "escalation_alert", dedupe, values, hospitalId);

/** Sends due events to n8n, together in one call. n8n reports each result to /api/automation/n8n/callback. */
export async function dispatch(): Promise<number> {
  if (!config.n8nWebhookUrl) return 0;
  const batch = await transaction(async (tx) => {
    // Accepted without a result after 15 minutes counts as a failed attempt.
    await tx`update outbox_events set status = (case when attempts >= ${MAX_ATTEMPTS} then 'dead' else 'failed' end)::outbox_status,
      last_error = 'n8n accepted it but never reported a result', next_attempt_at = now()
      where status = 'dispatched' and dispatched_at < now() - interval '15 minutes'`;
    // Messages that waited while n8n was not connected are out of date: do not send them all at once when it returns.
    await tx`update outbox_events set status = 'dead', last_error = 'Not sent: it waited more than a day for n8n'
      where status in ('pending', 'failed') and next_attempt_at < now() - interval '1 day'`;
    // "It is time for your medicine" must never arrive hours later.
    await tx`update outbox_events set status = 'dead', last_error = 'Not sent: it was too late to be useful'
      where status in ('pending', 'failed') and event_type in ('medicine_time', 'call_soon_phone', 'call_soon_video') and created_at < now() - interval '30 minutes'`;
    return await tx`update outbox_events set status = 'dispatched', attempts = attempts + 1, dispatched_at = now()
      where id in (select id from outbox_events where status in ('pending', 'failed') and next_attempt_at <= now()
                   order by (event_type = 'escalation_alert') desc, created_at limit 25 for update skip locked)
      returning id, event_type, channel, recipient, subject, body`;
  });
  if (!batch.length) return 0;
  try {
    const r = await fetch(config.n8nWebhookUrl, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json", "X-HMS-Secret": config.n8nSecret },
      body: JSON.stringify({ events: batch }),
    });
    await r.body?.cancel();
    if (!r.ok) throw new ApiError(r.status, `n8n answered with error ${r.status}`);
  } catch (ex) { // a network error's own text contains the private webhook address
    const reason = ex instanceof ApiError ? ex.message : "n8n could not be reached";
    await transaction(async (tx) => {
      for (const e of batch) await recordResult(tx, e.id, false, reason);
    });
  }
  return batch.length;
}

export async function recordResult(tx: Tx, eventId: string, ok: boolean, error: string | null): Promise<boolean> {
  const r = ok
    ? await tx`update outbox_events set status = 'delivered', delivered_at = now(), last_error = null where id::text = ${eventId} and status <> 'delivered'`
    : await tx`update outbox_events set last_error = ${(error || "unknown error").slice(0, 500)},
        status = (case when attempts >= ${MAX_ATTEMPTS} then 'dead' else 'failed' end)::outbox_status,
        next_attempt_at = now() + make_interval(mins => (2 ^ attempts)::int)
        where id::text = ${eventId} and status = 'dispatched'`;
  return r.count === 1;
}

/** Identity codes go straight to the mail server, never through n8n. */
export async function sendDirectEmail(to: string, subject: string, text: string): Promise<void> {
  if (!config.smtpHost) throw new Error("SMTP is not configured");
  const { createTransport } = await import("nodemailer");
  const mail = createTransport({
    host: config.smtpHost, port: config.smtpPort, secure: config.smtpPort === 465, requireTLS: config.smtpPort !== 465 && !!config.smtpUser,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
    connectionTimeout: 15_000, socketTimeout: 15_000,
  });
  try {
    await mail.sendMail({ from: config.smtpFrom, to, subject, text });
  } finally {
    mail.close();
  }
}
