import { Hono } from "hono";
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { audit } from "../audit.ts";
import { ownPatient, rateLimit } from "../auth.ts";
import { config } from "../config.ts";
import { one, type Row } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint } from "../http.ts";
import { notifyPatient, notifyStaff, sameSecret, sendDirectEmail } from "../notify.ts";
import { clinicDay, dayText, whenText } from "../scheduling.ts";

export const me = new Hono();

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

const Profile = z.object({
  full_name: z.string().min(2).max(120), date_of_birth: z.iso.date(), sex: z.enum(["female", "male", "other"]),
  phone: z.string().regex(/^\+?[0-9]{8,15}$/, "Enter a valid mobile number"), address: z.string().max(300).default(""),
  blood_group: z.string().max(5).default(""), emergency_contact: z.string().max(120).default(""),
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
    const twin = await one(tx`select id from patients where user_id is distinct from ${user.id} and
      (phone = ${b.phone} or (lower(full_name) = lower(${b.full_name}) and date_of_birth = ${b.date_of_birth})) limit 1`);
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
  const out: { text: string; text_bn: string; href: string; urgent: boolean }[] = [];
  const add = (text: string, text_bn: string, href: string, urgent = false) => out.push({ text, text_bn, href, urgent });
  const count = async (query: PromiseLike<Row[]>): Promise<number> => (await one(query)).n;
  let n: number;
  if (user.role === "patient") {
    if (!user.patient_id) {
      add("Complete your patient profile", "রোগীর প্রোফাইল পূরণ করুন", "/app/settings", true);
      return out;
    }
    const pid = user.patient_id;
    if (!user.identity_verified) add("Verify your identity to open your records", "রেকর্ড দেখতে পরিচয় নিশ্চিত করুন", "/app/settings", true);
    for (const a of await tx`select starts_at from appointments where patient_id = ${pid} and status = 'confirmed' and starts_at between now() and now() + interval '36 hours'`) {
      add(`Appointment ${whenText(a.starts_at)}`, `অ্যাপয়েন্টমেন্ট ${whenText(a.starts_at)}`, "/app/appointments");
    }
    if (await count(tx`select count(*) as n from appointments a where a.patient_id = ${pid} and a.status = 'confirmed' and a.starts_at > now()
        and not exists (select 1 from intake_forms f where f.patient_id = a.patient_id and f.created_at > now() - interval '90 days')`)) add("Complete intake form", "ইনটেক ফর্ম পূরণ করুন", "/app/intake");
    if ((n = await count(tx`select count(*) as n from documents where patient_id = ${pid} and shared_with_patient and viewed_at is null`))) add(`New report available (${n})`, `নতুন রিপোর্ট (${n})`, "/app/records");
    if ((n = await count(tx`select count(*) as n from messages where patient_id = ${pid} and not from_patient and read_at is null`))) add(`${n} unread message(s)`, `${n}টি অপঠিত বার্তা`, "/app/messages");
    if (await count(tx`select count(*) as n from check_ins where patient_id = ${pid} and answer is null and asked_at > now() - interval '7 days'`)) add("Tell us how you are after your visit", "ভিজিটের পর কেমন আছেন জানান", "/app/care", true);
    for (const f of await tx`select due_date from follow_ups where patient_id = ${pid} and status = 'pending' and due_date <= current_date + 14`) {
      const due = dayText(f.due_date).slice(0, 6);
      add(`Book your follow-up (due ${due})`, `ফলো-আপ বুক করুন (${due})`, "/doctors");
    }
    return out;
  }
  if (["doctor", "nurse", "admin"].includes(user.role) && (n = await count(tx`select count(*) as n from escalations where status = 'open'`))) {
    add(`${n} open clinical case(s)`, `${n}টি খোলা ক্লিনিক্যাল কেস`, user.role === "admin" ? "/app" : "/app/escalations", true);
  }
  if (user.role === "receptionist" && (n = await count(tx`select count(*) as n from tasks where status = 'open' and assigned_role = 'receptionist'`))) add(`${n} open task(s)`, `${n}টি কাজ বাকি`, "/app");
  if (user.role !== "auditor" && (n = await count(tx`select count(*) as n from messages where from_patient and read_at is null
      and ${user.role === "doctor" ? tx`side = 'doctor' and doctor_id = ${user.doctor_id}` : tx`side = ${user.role === "admin" ? "admin" : "staff"}`}`))) add(`${n} unread message(s)`, `${n}টি অপঠিত বার্তা`, "/app/messages");
  if (user.role === "admin") {
    if ((n = await count(tx`select count(*) as n from outbox_events where status = 'dead'`))) add(`${n} notification(s) could not be delivered`, `${n}টি নোটিফিকেশন পাঠানো যায়নি`, "/app/automation", true);
    if ((n = await count(tx`select count(*) as n from kb_documents where status = 'pending'`))) add(`${n} document(s) waiting for approval`, `${n}টি ডকুমেন্ট অনুমোদনের অপেক্ষায়`, "/app/knowledge");
  }
  return out;
});
