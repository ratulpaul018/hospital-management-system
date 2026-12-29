import { Hono } from "hono";
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { audit } from "../audit.ts";
import { ownPatient, rateLimit } from "../auth.ts";
import { config } from "../config.ts";
import { one, type Row } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint } from "../http.ts";
import { isContact, isMobile, mobile } from "../phone.ts";
import { notifyPatient, notifyStaff, sameSecret, sendDirectEmail } from "../notify.ts";
import { twins } from "./patients.ts";
import { clinicDay, dayText, whenText } from "../scheduling.ts";

export const me = new Hono();

const bnNumber = (n: number) => new Intl.NumberFormat("bn-BD").format(n);
const bnDate = (at: Date, time = false) => new Intl.DateTimeFormat("bn-BD", { timeZone: config.timezone, day: "numeric", month: "long", ...(time && { hour: "numeric", minute: "2-digit", hour12: true }) }).format(at);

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

endpoint(me, "PUT", "/me/language", { access: "signed-in", body: z.object({ language: z.enum(["en", "bn"]) }) }, async ({ tx, user, body }) => {
  await tx`update users set language = ${body.language} where id = ${user.id}`;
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
  phone: z.string().max(30).refine(isMobile, "Enter an 11-digit mobile number starting with 01.").transform(mobile), address: z.string().max(300).default(""),
  blood_group: z.string().max(5).default(""), emergency_contact: z.string().max(120).refine(isContact, "Emergency contact needs one 11-digit mobile number starting with 01.").default(""),
  privacy: z.literal(true), ai_processing: z.boolean().default(false), messaging: z.boolean().default(false),
});
endpoint(me, "PUT", "/me/profile", { access: ["patient"], body: Profile }, async ({ tx, user, body: b }) => {
  if (b.date_of_birth > clinicDay()) throw new ApiError(422, "Date of birth is in the future.");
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
      const task = await one(tx`insert into tasks (kind, title, patient_id) values ('duplicate', 'Possible duplicate patient record: please review', ${pid}) returning id`);
      await notifyStaff(tx, ["receptionist"], "staff_task", `task:${task.id}`, { title: "Possible duplicate patient record" });
    }
  }
  await tx`update users set full_name = ${b.full_name} where id = ${user.id}`;
  for (const kind of ["privacy", "ai_processing", "messaging"] as const) {
    const last = await one(tx`select granted from consents where patient_id = ${pid} and kind = ${kind} order by id desc limit 1`);
    if (last?.granted === b[kind]) continue;
    await tx`insert into consents (patient_id, kind, granted, policy_version) values (${pid}, ${kind}, ${b[kind]}, ${config.policyVersion})`;
    await audit(tx, user, "consent.changed", "patient", pid, { kind, granted: b[kind] });
  }
  if (!old) await notifyPatient(tx, pid, "patient_registered", `registered:${pid}`);
  await audit(tx, user, "profile.saved", "patient", pid);
  return { patient_id: pid };
});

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
    for (const a of await tx`select a.id, a.starts_at, d.full_name as doctor, d.full_name_bn from appointments a join doctors d on d.id = a.doctor_id
        where a.patient_id = ${pid} and a.status = 'confirmed' and a.starts_at between now() and now() + interval '36 hours'`) {
      add(`appointment:${a.id}:${a.starts_at.getTime()}`, `Appointment with ${a.doctor}, ${whenText(a.starts_at)}`,
        `অ্যাপয়েন্টমেন্ট: ${a.full_name_bn || a.doctor}, ${bnDate(a.starts_at, true)}`, "/app/appointments");
    }
    const visit = await one(tx`select a.id from appointments a where a.patient_id = ${pid} and a.status = 'confirmed' and a.starts_at > now()
        and not exists (select 1 from intake_forms f where f.patient_id = a.patient_id and f.created_at > now() - interval '90 days') order by a.starts_at limit 1`);
    if (visit) add(`intake:${visit.id}`, "Complete intake form", "ইনটেক ফর্ম পূরণ করুন", "/app/intake");
    const docs = await one(tx`select count(*) as n, max(created_at) as last from documents where patient_id = ${pid} and shared_with_patient and viewed_at is null`);
    if (docs.n) add(`reports:${docs.n}:${docs.last.getTime()}`, `New report available (${docs.n})`, `নতুন রিপোর্ট (${bnNumber(docs.n)})`, "/app/records", false, docs.n);
    const mail = await one(tx`select count(*) as n, max(id) as last from messages where patient_id = ${pid} and not from_patient and read_at is null`);
    if (mail.n) add(`messages:${mail.last}`, `${mail.n} unread message(s)`, `${bnNumber(mail.n)}টি অপঠিত বার্তা`, "/app/messages", false, mail.n);
    const asked = await one(tx`select appointment_id from check_ins where patient_id = ${pid} and answer is null and asked_at > now() - interval '7 days' order by asked_at desc limit 1`);
    if (asked) add(`checkin:${asked.appointment_id}`, "Tell us how you are after your visit", "ভিজিটের পর কেমন আছেন জানান", "/app/care", true);
    for (const f of await tx`select id, due_date from follow_ups where patient_id = ${pid} and status = 'pending' and due_date <= current_date + 14`) {
      const due = dayText(f.due_date).slice(0, 6);
      add(`followup:${f.id}`, `Book your follow-up (due ${due})`, `ফলো-আপ বুক করুন (${bnDate(new Date(`${f.due_date}T06:00:00Z`))})`, "/doctors");
    }
    return await done();
  }
  if (["doctor", "nurse", "admin"].includes(user.role) && (n = await count(tx`select count(*) as n, max(ref) as last from escalations where status = 'open'`))) {
    add(`cases:${n}:${last}`, `${n} open clinical case(s)`, `${n}টি খোলা ক্লিনিক্যাল কেস`, user.role === "admin" ? "/app" : "/app/escalations", true, n);
  }
  if (["receptionist", "nurse"].includes(user.role) && (n = await count(tx`select count(*) as n, extract(epoch from max(created_at))::text as last from tasks where status = 'open'`))) add(`tasks:${n}:${last}`, `${n} open task(s)`, `${n}টি কাজ বাকি`, "/app/tasks", false, n);
  if (user.role !== "auditor" && (n = await count(tx`select count(*) as n, max(id) as last from messages where from_patient and read_at is null
      and ${user.role === "doctor" ? tx`side = 'doctor' and doctor_id = ${user.doctor_id}` : tx`side = ${user.role === "admin" ? "admin" : "staff"}`}`))) add(`messages:${n}:${last}`, `${n} unread message(s)`, `${n}টি অপঠিত বার্তা`, "/app/messages", false, n);
  if (user.role === "admin") {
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
