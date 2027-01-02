import { Hono } from "hono";
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { audit } from "../audit.ts";
import { ownPatient, rateLimit } from "../auth.ts";
import { config } from "../config.ts";
import { one, type Row } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { encBytes } from "../crypto.ts";
import { bytesValue, fileType, readFile, readForm } from "../files.ts";
import { isContact, isMobile, mobile } from "../phone.ts";
import { notifyPatient, notifyStaff, sameSecret, sendDirectEmail } from "../notify.ts";
import { twins } from "./patients.ts";
import { clinicDay, dayText, whenText } from "../scheduling.ts";
import { caseScope, patientHospital } from "../scope.ts";

export const me = new Hono();

const bnNumber = (n: number) => new Intl.NumberFormat("bn-BD").format(n);
const bnDate = (at: Date, time = false, zone = config.timezone) => new Intl.DateTimeFormat("bn-BD", { timeZone: zone, day: "numeric", month: "long", ...(time && { hour: "numeric", minute: "2-digit", hour12: true }) }).format(at);

endpoint(me, "GET", "/me", { access: "signed-in" }, async ({ tx, user }) => {
  const { ip: _, ...account } = user;
  if (!user.patient_id) return { ...account, profile: null, consents: null };
  const consents = await tx`select distinct on (kind) kind, granted from consents where patient_id = ${user.patient_id} order by kind, id desc`;
  return {
    ...account,
    profile: await one(tx`select id, full_name, date_of_birth, sex, phone, address, blood_group, emergency_contact, identity_verified_at from patients where id = ${user.patient_id}`),
    consents: Object.fromEntries(consents.map((c) => [c.kind, c.granted])),
  };
});

endpoint(me, "GET", "/me/email-preferences", { access: "signed-in" }, async ({ tx, user }) =>
  await one(tx`select optional_emails from users where id = ${user.id}`));
endpoint(me, "PUT", "/me/email-preferences", { access: "signed-in", body: z.object({ optional_emails: z.boolean() }) }, async ({ tx, user, body }) => {
  await tx`update users set optional_emails = ${body.optional_emails} where id = ${user.id}`;
  return { ok: true };
});

endpoint(me, "PUT", "/me/language", { access: "signed-in", body: z.object({ language: z.enum(["en", "bn"]) }) }, async ({ tx, user, body }) => {
  await tx`update users set language = ${body.language} where id = ${user.id}`;
  return { ok: true };
});

endpoint(me, "PUT", "/me/message-privacy", { access: ["patient", "doctor", "receptionist", "nurse", "admin"], body: z.object({ who: z.enum(["everyone", "care_team", "admin_only"]) }) }, async ({ tx, user, body }) => {
  await tx`update users set message_privacy = ${body.who} where id = ${user.id}`;
  await audit(tx, user, "messaging.privacy_changed", "user", user.id, { who: body.who });
  return { ok: true };
});

/** What the assistant remembers about this person. Every query uses the id from the verified token, never one from the request.
 * The schema is strict and has no free text, so nothing about health can be saved. */
const AiMemory = z.strictObject({ language: z.enum(["en", "bn"]).nullable(), hospital_id: z.uuid().nullable(), area_id: z.number().int().nullable(), contact: z.enum(["phone", "message", "email"]).nullable() });
endpoint(me, "GET", "/me/ai-memory", { access: "signed-in" }, async ({ tx, user }) =>
  await one(tx`select language, hospital_id, area_id, contact, updated_at from user_ai_memory where user_id = ${user.id}`) ?? { language: null, hospital_id: null, area_id: null, contact: null, updated_at: null });

endpoint(me, "PUT", "/me/ai-memory", { access: "signed-in", body: AiMemory }, async ({ tx, user, body: b }) => {
  if (b.hospital_id && !await one(tx`select 1 from hospitals where id = ${b.hospital_id} and is_active and verified_at is not null`)) throw new ApiError(422, "Choose a hospital from the list.");
  if (b.area_id && !await one(tx`select 1 from areas where id = ${b.area_id}`)) throw new ApiError(422, "Choose an area.");
  await tx`insert into user_ai_memory ${tx({ user_id: user.id, ...b })} on conflict (user_id) do update set language = excluded.language, hospital_id = excluded.hospital_id, area_id = excluded.area_id, contact = excluded.contact, updated_at = now()`;
  await audit(tx, user, "ai_memory.saved", "user", user.id);
  return { ok: true };
});

endpoint(me, "POST", "/me/ai-memory/clear", { access: "signed-in" }, async ({ tx, user }) => {
  await tx`delete from user_ai_memory where user_id = ${user.id}`;
  await audit(tx, user, "ai_memory.cleared", "user", user.id);
  return { ok: true };
});

/** Sign-in happens at Supabase Auth, so the website reports it here for the audit log. Each session is recorded once. */
endpoint(me, "POST", "/me/session", { access: "signed-in", body: z.object({ event: z.enum(["signed_in", "signed_out"]), session: z.string().regex(/^[0-9a-f-]{8,40}$/i) }), limit: ({ user }) => rateLimit("session", user!.id, 60, 3600) }, async ({ tx, user, body }) => {
  const action = `account.${body.event}`;
  await tx`select pg_advisory_xact_lock(hashtextextended(${`session:${body.session}`}, 0))`;
  if (!await one(tx`select 1 from audit_logs where action = ${action} and actor_id = ${user.id} and entity_id = ${body.session} limit 1`)) await audit(tx, user, action, "session", body.session);
  return { ok: true };
});

const Profile = z.object({
  full_name: z.string().min(2).max(120), date_of_birth: z.iso.date(), sex: z.enum(["female", "male", "other"]),
  phone: z.string().max(30).refine(isMobile, "Enter an 11-digit Bangladesh mobile number starting with 01 (01XXXXXXXXX).").transform(mobile), address: z.string().max(300).default(""),
  blood_group: z.string().max(5).default(""), emergency_contact: z.string().max(120).refine(isContact, "Emergency contact needs one 11-digit mobile number starting with 01.").default(""),
  privacy: z.literal(true), ai_processing: z.boolean().default(false), messaging: z.boolean().default(false),
  health: z.boolean().optional(), abroad: z.boolean().optional(), guardian: z.boolean().optional(),
});
endpoint(me, "PUT", "/me/profile", { access: ["patient"], body: Profile }, async ({ tx, user, body: b }) => {
  if (b.date_of_birth > clinicDay()) throw new ApiError(422, "Date of birth is in the future.");
  // Asked by the version 9 website. A child's record needs a parent or guardian, and the record is kept outside Bangladesh.
  if (b.abroad === false) throw new ApiError(422, "Without this consent the clinic cannot save your profile.");
  const adult = `${Number(clinicDay().slice(0, 4)) - 18}${clinicDay().slice(4)}`;
  if (b.health !== undefined && b.date_of_birth > adult && !b.guardian) throw new ApiError(422, "A parent or guardian must agree for a patient under 18.");
  const old = await one(tx`select * from patients where user_id = ${user.id} for update`);
  const values = { full_name: b.full_name, date_of_birth: b.date_of_birth, sex: b.sex, phone: b.phone, address: b.address, blood_group: b.blood_group, emergency_contact: b.emergency_contact };
  let pid: string;
  if (old) {
    if (old.identity_verified_at && (old.date_of_birth !== b.date_of_birth || old.full_name !== b.full_name)) {
      throw new ApiError(409, "Your identity is already verified. Ask the front desk to change your name or date of birth.");
    }
    pid = old.id;
    await tx`update patients set ${tx(values)} where id = ${pid}`;
  } else {
    // A likely duplicate is only flagged. A person at the clinic decides; records are never merged automatically.
    const twin = (await twins(tx, b))[0];
    pid = (await one(tx`insert into patients ${tx({ ...values, user_id: user.id, email: user.email, possible_duplicate_of: twin?.id ?? null })} returning id`)).id;
    if (twin) {
      const hospitalId = await patientHospital(tx, twin.id);
      const task = await one(tx`insert into tasks (kind, title, patient_id, hospital_id) values ('duplicate', 'Possible duplicate patient record: please review', ${pid}, ${hospitalId}) returning id`);
      await notifyStaff(tx, ["receptionist"], "staff_task", `task:${task.id}`, { title: "Possible duplicate patient record" }, hospitalId);
    }
  }
  await tx`update users set full_name = ${b.full_name} where id = ${user.id}`;
  for (const kind of ["privacy", "ai_processing", "messaging", "health", "abroad", "guardian"] as const) {
    if (b[kind] === undefined) continue;
    const last = await one(tx`select granted from consents where patient_id = ${pid} and kind = ${kind} order by id desc limit 1`);
    if (last?.granted === b[kind]) continue;
    await tx`insert into consents (patient_id, kind, granted, policy_version) values (${pid}, ${kind}, ${b[kind]!}, ${config.policyVersion})`;
    await audit(tx, user, "consent.changed", "patient", pid, { kind, granted: b[kind] });
  }
  if (!old) await notifyPatient(tx, pid, "patient_registered", `registered:${pid}`);
  await audit(tx, user, "profile.saved", "patient", pid);
  return { patient_id: pid };
});

/** A person waiting for doctor access sends their licence for an administrator to check. */
const Licence = z.object({ specialty_id: z.coerce.number().int(), licence_number: z.string().trim().min(2).max(60), licence_country: z.string().length(2), hospital_id: z.uuid().nullable() });
endpoint(me, "POST", "/me/licence", { access: ["patient"], limit: ({ user }) => rateLimit("licence", user!.id, 10, 3600) }, async ({ tx, user, c }) => {
  if (user.access_request?.requested !== "doctor" || user.access_request.status !== "pending") throw new ApiError(409, "Only a waiting doctor sign-up can send a licence.");
  const form = await readForm(c);
  const b = await parse(Licence, { ...Object.fromEntries(["specialty_id", "licence_number", "licence_country"].map((k) => [k, form.get(k)])), hospital_id: form.get("hospital_id") || null });
  if (b.hospital_id && !await one(tx`select 1 from hospitals where id = ${b.hospital_id} and is_active and verified_at is not null`)) throw new ApiError(422, "Choose a hospital from the list.");
  if (!await one(tx`select 1 from specialties where id = ${b.specialty_id}`) || !await one(tx`select 1 from countries where code = ${b.licence_country}`)) throw new ApiError(422, "Choose a specialty and a country.");
  const file = await readFile(form);
  const mime = file && fileType(file.data);
  if (file && !mime) throw new ApiError(415, "Only PDF, PNG and JPEG files are accepted.");
  if (file && file.data.length > 3 * 1024 * 1024) throw new ApiError(413, "The proof must be smaller than 3 MB.");
  await tx`update access_requests set specialty_id = ${b.specialty_id}, licence_number = ${b.licence_number}, licence_country = ${b.licence_country}, hospital_id = ${b.hospital_id} where user_id = ${user.id}`;
  if (file) await tx`update access_requests set proof_enc = ${bytesValue(tx, await encBytes(file.data))}, proof_name = ${file.name}, proof_mime = ${mime!} where user_id = ${user.id}`;
  await audit(tx, user, "licence.submitted", "user", user.id);
  return { ok: true };
});

endpoint(me, "GET", "/me/licence", { access: ["patient"] }, async ({ tx, user }) =>
  await one(tx`select specialty_id, licence_number, licence_country, hospital_id, proof_name from access_requests where user_id = ${user.id}`) ?? {});

const codeHash = (userId: string, code: string) => createHmac("sha256", config.encryptionKey).update(`${userId}:${code}`).digest("hex");

endpoint(me, "POST", "/me/identity/code", {
  access: ["patient"],
  limit: async ({ user }) => { ownPatient(user!); await rateLimit("otp", user!.id, 3, 600); },
}, async ({ tx, user }) => {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  try {
    await sendDirectEmail(user.email, "Your verification code", `Your verification code is ${code}. It works for 10 minutes. Never share it, not even with clinic staff.`);
  } catch (ex) {
    console.error("identity code not sent:", (ex as { code?: string }).code ?? (ex as Error).name);
    throw new ApiError(503, "We could not send the code. The front desk can verify your identity in person.");
  }
  await tx`insert into identity_codes (user_id, code_hash, expires_at) values (${user.id}, ${codeHash(user.id, code)}, now() + interval '10 minutes')
    on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`;
  await audit(tx, user, "identity.code_sent", "patient", user.patient_id);
  return { ok: true };
});

endpoint(me, "POST", "/me/identity/verify", {
  access: ["patient"], body: z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6 digits"), date_of_birth: z.iso.date() }),
}, async ({ tx, user, body, c }) => {
  const patientId = ownPatient(user);
  const row = await one(tx`update identity_codes set attempts = attempts + 1 where user_id = ${user.id} and expires_at > now() and attempts < 5 returning code_hash`);
  const { date_of_birth } = await one(tx`select date_of_birth from patients where id = ${patientId}`);
  if (!row || !sameSecret(codeHash(user.id, body.code), row.code_hash) || date_of_birth !== body.date_of_birth) {
    await audit(tx, user, "identity.failed", "patient", patientId);
    // Returned, not thrown: the transaction must commit so that the failed attempt is counted.
    return c.json({ detail: "The code or date of birth is not right, or the code has expired." }, 400);
  }
  await tx`delete from identity_codes where user_id = ${user.id}`;
  await tx`update patients set identity_verified_at = now(), identity_method = 'email_code_and_dob' where id = ${patientId}`;
  await audit(tx, user, "identity.verified", "patient", patientId);
  return { ok: true };
});

endpoint(me, "GET", "/me/notifications", { access: "signed-in" }, async ({ tx, user }) => {
  const out: { key: string; text: string; text_bn: string; href: string; urgent: boolean; read: boolean; count: number }[] = [];
  // A key names what the notification is about. New facts give a new key, so it shows as unread again.
  const add = (key: string, text: string, text_bn: string, href: string, urgent = false, count = 1) => out.push({ key, text, text_bn, href, urgent, read: false, count });
  const done = async () => {
    // One entry for each event, newest first. A patient without a profile has none yet.
    for (const e of await tx`select id, body, body_bn, href, urgent from app_notifications where user_id = ${user.id} order by id desc limit 40`) add(`e:${e.id}`, e.body, e.body_bn, e.href, e.urgent);
    const seen = new Set((await tx`select key from notification_reads where user_id = ${user.id} and key = any(${out.map((n) => n.key)})`).map((r) => r.key));
    return out.map((n) => ({ ...n, read: seen.has(n.key) }));
  };
  // For staff the key also holds the newest item, so that a new case is unread again even when the total stays the same.
  const count = async (query: PromiseLike<Row[]>): Promise<number> => { const r = await one(query); last = r.last ?? 0; return r.n; };
  let n: number, last: string | number = 0;
  if (user.role === "patient") {
    if (!user.patient_id) {
      add("profile", "Complete your patient profile", "রোগীর প্রোফাইল পূরণ করুন", "/app/settings", true);
      return await done();
    }
    const pid = user.patient_id;
    if (!user.identity_verified) add("identity", "Verify your identity to open your records", "রেকর্ড দেখতে পরিচয় নিশ্চিত করুন", "/app/settings", true);
    for (const a of await tx`select a.id, a.starts_at, d.full_name as doctor, d.full_name_bn, h.timezone from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
        where a.patient_id = ${pid} and a.status = 'confirmed' and a.starts_at between now() and now() + interval '36 hours'`) {
      add(`appointment:${a.id}:${a.starts_at.getTime()}`, `Appointment with ${a.doctor}, ${whenText(a.starts_at, a.timezone)}`,
        `অ্যাপয়েন্টমেন্ট: ${a.full_name_bn || a.doctor}, ${bnDate(a.starts_at, true, a.timezone)}`, "/app/appointments");
    }
    const visit = await one(tx`select a.id from appointments a where a.patient_id = ${pid} and a.status = 'confirmed' and a.starts_at > now()
        and not exists (select 1 from intake_forms f where f.patient_id = a.patient_id and f.created_at > now() - interval '90 days') order by a.starts_at limit 1`);
    if (visit) add(`intake:${visit.id}`, "Complete intake form", "ইনটেক ফর্ম পূরণ করুন", "/app/intake");
    const docs = await one(tx`select count(*) as n, max(created_at) as last from documents where patient_id = ${pid} and shared_with_patient and viewed_at is null`);
    if (docs.n) add(`reports:${docs.n}:${docs.last.getTime()}`, `New report available (${docs.n})`, `নতুন রিপোর্ট (${bnNumber(docs.n)})`, "/app/records", false, docs.n);
    const mail = await one(tx`select count(*) as n, max(id) as last from messages where patient_id = ${pid} and not from_patient and read_at is null`);
    if (mail.n) {
      const t = await one(tx`select side, doctor_id, hospital_id from messages where id = ${mail.last}`);
      add(`messages:${mail.last}`, `${mail.n} unread message(s)`, `${bnNumber(mail.n)}টি অপঠিত বার্তা`, `/app/messages?to=${t.doctor_id ?? t.hospital_id ?? t.side}`, false, mail.n);
    }
    const asked = await one(tx`select appointment_id from check_ins where patient_id = ${pid} and answer is null and asked_at > now() - interval '7 days' order by asked_at desc limit 1`);
    if (asked) add(`checkin:${asked.appointment_id}`, "Tell us how you are after your visit", "ভিজিটের পর কেমন আছেন জানান", "/app/care", true);
    for (const f of await tx`select id, due_date from follow_ups where patient_id = ${pid} and status = 'pending' and due_date <= current_date + 14`) {
      const due = dayText(f.due_date).slice(0, 6);
      add(`followup:${f.id}`, `Book your follow-up (due ${due})`, `ফলো-আপ বুক করুন (${bnDate(new Date(`${f.due_date}T06:00:00Z`))})`, "/doctors");
    }
    return await done();
  }
  if (["doctor", "nurse"].includes(user.role) && (n = await count(tx`select count(*) as n, max(ref) as last from escalations e where status = 'open' and ${caseScope(tx, user)} and not exists (select 1 from app_notifications an where an.user_id = ${user.id} and an.dedupe_key = 'esc:' || e.id)`))) {
    add(`cases:${n}:${last}`, `${n} open clinical case(s)`, `${n}টি খোলা ক্লিনিক্যাল কেস`, "/app/escalations", true, n);
  }
  if (["receptionist", "nurse"].includes(user.role) && (n = await count(tx`select count(*) as n, extract(epoch from max(created_at))::text as last from tasks where status = 'open' and (hospital_id is null or hospital_id = ${user.hospital_id}::uuid)`))) add(`tasks:${n}:${last}`, `${n} open task(s)`, `${n}টি কাজ বাকি`, "/app/tasks", false, n);
  const mine = () => user.role === "doctor" ? tx`side = 'doctor' and doctor_id = ${user.doctor_id}` : user.role === "admin" ? tx`side = 'admin'` : tx`side = 'staff' and hospital_id = ${user.hospital_id}::uuid`;
  if (user.role !== "auditor" && (n = await count(tx`select count(*) as n, max(id) as last from messages where from_patient and read_at is null and ${mine()}`))) {
    const t = await one(tx`select patient_id from messages where id = ${last}`);
    add(`messages:${n}:${last}`, `${n} unread message(s)`, `${n}টি অপঠিত বার্তা`, `/app/messages?patient=${t.patient_id}`, false, n);
  }
  if (user.role !== "auditor" && (n = await count(tx`select count(*) as n, max(id) as last from direct_messages where recipient_id = ${user.id} and read_at is null`))) {
    const t = await one(tx`select sender_id from direct_messages where id = ${last}`);
    add(`direct:${n}:${last}`, `${n} message(s) from colleagues`, `সহকর্মীদের ${bnNumber(n)}টি বার্তা`, `/app/messages?with=${t.sender_id}`, false, n);
  }
  if (user.role === "admin") {
    // Administrators do not read cases, but they are told that some are waiting.
    if ((n = await count(tx`select count(*) as n, max(ref) as last from escalations e where status = 'open' and not exists (select 1 from app_notifications an where an.user_id = ${user.id} and an.dedupe_key = 'esc:' || e.id)`))) add(`cases:${n}:${last}`, `${n} open clinical case(s)`, `${n}টি খোলা ক্লিনিক্যাল কেস`, "/app/escalations", true, n);
    if ((n = await count(tx`select count(*) as n, extract(epoch from max(created_at))::text as last from access_requests where status = 'pending'`))) add(`access:${n}:${last}`, `${n} sign-up(s) waiting for approval`, `${n}টি সাইন-আপ অনুমোদনের অপেক্ষায়`, "/app/users", true, n);
    if ((n = await count(tx`select count(*) as n, extract(epoch from max(created_at))::text as last from outbox_events where status = 'dead'`))) add(`dead:${n}:${last}`, `${n} notification(s) could not be delivered`, `${n}টি নোটিফিকেশন পাঠানো যায়নি`, "/app/automation", true, n);
    if ((n = await count(tx`select count(*) as n, extract(epoch from max(created_at))::text as last from kb_documents where status = 'pending'`))) add(`approvals:${n}:${last}`, `${n} document(s) waiting for approval`, `${n}টি ডকুমেন্ট অনুমোদনের অপেক্ষায়`, "/app/knowledge", false, n);
  }
  return await done();
});

endpoint(me, "POST", "/me/notifications/read", { access: "signed-in", body: z.object({ keys: z.array(z.string().max(120)).min(1).max(50) }) }, async ({ tx, user, body }) => {
  for (const key of body.keys) await tx`insert into notification_reads (user_id, key) values (${user.id}, ${key}) on conflict do nothing`;
  return { ok: true };
});
