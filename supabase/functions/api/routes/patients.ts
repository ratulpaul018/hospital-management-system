/** Patient lists, medical records, documents and intake forms. */
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import { ownPatient, patientAccess } from "../auth.ts";
import { dec, decBytes, decJson, encBytes, encJson } from "../crypto.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { bytesValue, documentBytes, fileType, readFile, readForm } from "../files.ts";
import { endpoint, parse } from "../http.ts";
import { notifyClinicians, notifyPatient } from "../notify.ts";
import { isMobile, mobile } from "../phone.ts";
import { check } from "../safety.ts";
import { whenText } from "../scheduling.ts";
import { atHospital, myHospital, patientHospital } from "../scope.ts";

export const patients = new Hono();

/** The last 10 digits, so "+880 1712-345678" and "01712345678" count as the same number. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);

/** Records that look like the same person: same mobile number, or same name and date of birth. */
type Person = { id?: string | null; full_name: string; date_of_birth: string | null; phone: string | null };
export const twins = (tx: Tx, p: Person, hospitalId?: string | null) =>
  tx`select id, full_name, phone, date_of_birth from patients
    where merged_into is null and id is distinct from ${p.id ?? null}::uuid ${hospitalId === undefined ? tx`` : tx`and ${atHospital(tx, tx`patients.id`, hospitalId)}`} and (
      (${phoneKey(p.phone ?? "")} <> '' and right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) = ${phoneKey(p.phone ?? "")})
      or (lower(btrim(full_name)) = lower(btrim(${p.full_name})) and date_of_birth = ${p.date_of_birth}::date))
    order by created_at limit 5`;

endpoint(patients, "GET", "/patients", { access: ["doctor", "nurse", "receptionist", "admin"] }, async ({ tx, user, c }) => {
  const like = `%${(c.req.query("q") ?? "").trim()}%`;
  const staff = user.role === "receptionist" || user.role === "nurse";
  const here = (column: ReturnType<typeof tx>) => staff ? tx`and ${column} = ${user.hospital_id}::uuid` : user.role === "doctor" ? tx`and a.doctor_id = ${user.doctor_id}` : tx``;
  const list = await tx`select p.id, p.full_name, p.date_of_birth, extract(year from age(p.date_of_birth))::int as age, p.sex, p.phone, p.identity_verified_at, p.possible_duplicate_of,
      exists (select 1 from patients o where o.id <> p.id and o.merged_into is null ${staff ? tx`and ${atHospital(tx, tx`o.id`, user.hospital_id)}` : tx``} and (
        (coalesce(p.phone, '') <> '' and right(regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10))
        or (lower(btrim(o.full_name)) = lower(btrim(p.full_name)) and o.date_of_birth = p.date_of_birth))) as duplicate,
      (select max(starts_at) from appointments a where a.patient_id = p.id and a.status = 'completed' ${here(tx`a.hospital_id`)}) as last_visit,
      (select min(starts_at) from appointments a where a.patient_id = p.id and a.status = 'confirmed' and a.starts_at > now() ${here(tx`a.hospital_id`)}) as next_visit
    from patients p where p.merged_into is null and (p.full_name ilike ${like} or p.phone like ${like})
      ${user.role === "doctor" ? tx`and exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = ${user.doctor_id})` : tx``}
      ${staff ? tx`and ${atHospital(tx, tx`p.id`, user.hospital_id)}` : tx``}
    order by p.full_name limit 100`;
  // Administrators run the clinic, not the care: the list shows them enough to tell two people apart. The record itself has the full contact details.
  return user.role === "admin" ? list.map((p) => ({ ...p, date_of_birth: null, phone: p.phone && `••• ${p.phone.slice(-4)}` })) : list;
});

const NewPatient = z.object({
  full_name: z.string().min(2).max(120), date_of_birth: z.iso.date(), sex: z.enum(["female", "male", "other"]),
  phone: z.string().max(30).refine(isMobile, "Enter an 11-digit Bangladesh mobile number starting with 01 (01XXXXXXXXX).").transform(mobile), hospital_id: z.uuid().nullish(), email: z.string().max(200).default(""), messaging: z.boolean().default(false), privacy: z.literal(true), allow_duplicate: z.boolean().default(false),
});
endpoint(patients, "POST", "/patients", { access: ["receptionist", "nurse", "admin"], body: NewPatient, status: 201 }, async ({ tx, user, body: b, c }) => {
  // One registration per phone number at a time, so a double click cannot create two records.
  await tx`select pg_advisory_xact_lock(hashtextextended(${`patient:${phoneKey(b.phone)}`}, 0))`;
  // Staff are shown look-alikes at their own hospital only, so that one hospital never sees another's patients.
  const hospitalId = user.role === "admin" ? b.hospital_id ?? null : myHospital(user);
  const found = await twins(tx, b, user.role === "admin" ? undefined : hospitalId);
  if (found.length && !b.allow_duplicate) return c.json({ duplicates: found }, 200); // nothing is saved
  const p = await one(tx`insert into patients (full_name, date_of_birth, sex, phone, email, possible_duplicate_of, registered_hospital_id)
    values (${b.full_name.trim()}, ${b.date_of_birth}, ${b.sex}, ${b.phone}, ${b.email || null}, ${found[0]?.id ?? null}, ${hospitalId}) returning id`);
  await tx`insert into consents (patient_id, kind, granted, policy_version) values (${p.id}, 'privacy', true, 'front_desk'), (${p.id}, 'messaging', ${b.messaging}, 'front_desk')`;
  await audit(tx, user, "patient.created", "patient", p.id, { duplicate_override: !!found.length });
  return { id: p.id, possible_duplicate: !!found.length };
});

// ---------- one person, two records ----------
/** Both records, if the system has a reason to think they are one person. */
async function pair(tx: Tx, a: string, b: string): Promise<[Row, Row]> {
  const rows = a === b ? [] : await tx`select * from patients where id::text in (${a}, ${b}) order by id for update`;
  if (rows.length !== 2) throw new ApiError(404, "Patient not found");
  if (rows.some((p) => p.merged_into)) throw new ApiError(409, "One of these records has already been merged.");
  const [x, y] = rows[0].id === a ? [rows[0], rows[1]] : [rows[1], rows[0]];
  if (x.possible_duplicate_of !== y.id && y.possible_duplicate_of !== x.id && !(await twins(tx, x as Person)).some((p) => p.id === y.id)) throw new ApiError(409, "These records are not marked as possible duplicates.");
  return [x, y];
}

/** For the side-by-side view: who the records belong to and how much is in them. Counts only, never the content. */
endpoint(patients, "GET", "/patients/:id/compare/:other", { access: ["admin"] }, async ({ tx, user, id, c }) => {
  const both = await pair(tx, id, c.req.param("other") ?? "");
  const rows = await tx`select p.id, p.full_name, p.date_of_birth, p.sex, p.phone, p.email, p.address, p.created_at, p.user_id is not null as has_login, p.identity_verified_at is not null as verified, h.name as hospital,
      (select count(*) from appointments x where x.patient_id = p.id) as visits, (select count(*) from messages x where x.patient_id = p.id) as messages,
      (select count(*) from documents x where x.patient_id = p.id) as documents, (select count(*) from prescriptions x where x.patient_id = p.id) as prescriptions
    from patients p left join hospitals h on h.id = p.registered_hospital_id where p.id in (${both[0].id}, ${both[1].id})`;
  await audit(tx, user, "patient.compared", "patient", both[0].id, { other: both[1].id });
  return both.map((p) => rows.find((r) => r.id === p.id));
});

const LINKED = ["appointments", "consultations", "prescriptions", "follow_ups", "documents", "intake_forms", "messages", "conversations", "escalations", "tasks", "medicine_reminders", "check_ins", "consents"];
/** :id is the record that is kept. Everything happens in this request's transaction: all of it, or nothing. */
endpoint(patients, "POST", "/patients/:id/merge", { access: ["admin"], body: z.object({ other_id: z.uuid(), confirm: z.literal(true) }) }, async ({ tx, user, id, body }) => {
  const [kept, gone] = await pair(tx, id, body.other_id);
  if (kept.user_id && gone.user_id) throw new ApiError(409, "Both records have their own sign-in, so they cannot be merged here. Ask the patient which account they use, and disable the other one first.");
  const choices = await tx`select distinct on (patient_id, kind) patient_id, kind, granted from consents where patient_id in (${kept.id}, ${gone.id}) order by patient_id, kind, id desc`;
  await tx`select set_config('hms.merge_into', ${kept.id}, true)`;
  const moved: Record<string, unknown[]> = {};
  for (const table of LINKED) {
    const rows = await tx`update ${tx(table)} t set patient_id = ${kept.id} where t.patient_id = ${gone.id} returning to_jsonb(t) ->> 'id' as id, to_jsonb(t) ->> 'appointment_id' as visit`
      .catch((ex) => { throw (ex as { code?: string }).code === "23P01" ? new ApiError(409, "Both records have a visit at the same time. Cancel or move one of the two visits first.") : ex; });
    if (rows.length) moved[table] = rows.map((r) => r.id ?? r.visit);
  }
  await tx`select set_config('hms.merge_into', '', true)`;
  // Where the two records disagree about a consent, "no" wins until the patient chooses again.
  for (const kind of new Set(choices.map((x) => x.kind))) {
    const both = choices.filter((x) => x.kind === kind);
    if (both.length === 2 && both[0].granted !== both[1].granted) await tx`insert into consents (patient_id, kind, granted, policy_version) values (${kept.id}, ${kind}, false, 'record_merge')`;
  }
  // The sign-in moves only if the kept record has none. Its identity check goes with it: a check of the other record says nothing about who signs in.
  const login = !kept.user_id && gone.user_id;
  await tx`update patients set merged_into = ${kept.id}, merged_at = now(), user_id = null, possible_duplicate_of = null where id = ${gone.id}`;
  const fill = (k: string) => kept[k] || gone[k] || kept[k];
  await tx`update patients set ${tx({ phone: fill("phone"), email: fill("email"), address: fill("address"), blood_group: fill("blood_group"), emergency_contact: fill("emergency_contact"), registered_hospital_id: fill("registered_hospital_id"),
    possible_duplicate_of: kept.possible_duplicate_of === gone.id ? null : kept.possible_duplicate_of,
    ...(login && { user_id: gone.user_id, identity_verified_at: gone.identity_verified_at, identity_method: gone.identity_method }) })} where id = ${kept.id}`;
  await tx`update patients set possible_duplicate_of = ${kept.id} where possible_duplicate_of = ${gone.id} and id <> ${kept.id}`;
  await tx`update tasks set status = 'done', done_by = ${user.id} where kind = 'duplicate' and patient_id = ${kept.id} and status = 'open'`;
  await tx`insert into patient_merges (kept_id, merged_id, merged_by, moved) values (${kept.id}, ${gone.id}, ${user.id}, ${tx.json({ ...moved, login: !!login } as never)})`;
  await audit(tx, user, "patient.merged", "patient", kept.id, { merged: gone.id, login_moved: !!login, moved: Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v.length])) });
  return { id: kept.id };
});

endpoint(patients, "POST", "/patients/:id/verify-identity", { access: ["receptionist", "nurse"] }, async ({ tx, user, id }) => {
  await patientAccess(tx, user, id, false);
  await tx`update patients set identity_verified_at = now(), identity_method = 'in_person' where id::text = ${id}`;
  await audit(tx, user, "identity.verified_in_person", "patient", id);
  return { ok: true };
});

endpoint(patients, "GET", "/patients/:id", { access: "signed-in" }, async ({ tx, user, id }) => {
  const patient = await one(tx`select * from patients where id::text = ${id}`);
  if (!patient) throw new ApiError(404, "Patient not found");
  // A merged record is empty: an administrator is shown where everything went.
  if (patient.merged_into && user.role === "admin") return { patient, clinical_access: false, duplicate_id: null, appointments: [] };
  await patientAccess(tx, user, id, false);
  const mayReadClinical = await patientAccess(tx, user, id, true).then(() => true, (ex) => { if (ex instanceof ApiError) return false; throw ex; });
  // Front desk and nurses see only what happened at their own hospital. Sharing between hospitals needs the patient's consent (version 8).
  const atDesk = user.role === "receptionist" || user.role === "nurse";
  const mine = (column: ReturnType<typeof tx>) => atDesk ? tx`and ${column} = ${user.hospital_id}::uuid` : tx``;
  const basic = {
    patient, clinical_access: mayReadClinical,
    duplicate_id: user.role === "patient" ? null : (await twins(tx, patient, atDesk ? user.hospital_id : undefined))[0]?.id ?? (atDesk ? null : patient.possible_duplicate_of),
    appointments: await tx`select a.id, a.starts_at, a.status, a.visit_type, a.mode, a.serial_no, d.full_name as doctor, h.name as hospital, h.timezone
      from appointments a join doctors d on d.id = a.doctor_id join hospitals h on h.id = a.hospital_id
      where a.patient_id = ${patient.id} ${mine(tx`a.hospital_id`)} order by a.starts_at desc limit 50`,
  };
  if (!mayReadClinical) return basic;

  const staff = user.role !== "patient"; // patients see signed prescriptions and shared files only, never the doctor's notes
  const consultations = staff ? await tx`select c.id, c.notes_enc, c.created_at, c.appointment_id, d.full_name as doctor
    from consultations c join doctors d on d.id = c.doctor_id join appointments v on v.id = c.appointment_id
    where c.patient_id = ${patient.id} ${mine(tx`v.hospital_id`)} order by c.created_at desc` : [];
  const prescriptions = await tx`select x.id, x.status, x.content_enc, x.signed_at, x.created_at, d.full_name as doctor, d.qualifications
    from prescriptions x join doctors d on d.id = x.doctor_id join consultations c on c.id = x.consultation_id join appointments v on v.id = c.appointment_id
    where x.patient_id = ${patient.id} ${mine(tx`v.hospital_id`)} ${staff ? tx`` : tx`and x.status = 'signed'`} order by x.created_at desc`;
  const documents = await tx`select id, kind, title, filename, mime, size_bytes, shared_with_patient, viewed_at, created_at from documents
    where patient_id = ${patient.id} ${mine(tx`hospital_id`)} ${staff ? tx`` : tx`and shared_with_patient`} order by created_at desc`;
  const followUps = await tx`select f.id, f.due_date, f.status, f.note_enc, d.full_name as doctor
    from follow_ups f join doctors d on d.id = f.doctor_id left join appointments v on v.id = f.appointment_id
    where f.patient_id = ${patient.id} ${mine(tx`v.hospital_id`)} order by f.due_date desc`;
  const intake = await tx`select id, status, answers_enc, needs_attention, created_at, reviewed_at from intake_forms where patient_id = ${patient.id} ${mine(tx`hospital_id`)} order by created_at desc limit 10`;
  const checkIns = await tx`select k.appointment_id as id, k.answer, k.note_enc, k.answered_at, d.full_name as doctor from check_ins k
    join appointments a on a.id = k.appointment_id join doctors d on d.id = a.doctor_id where k.patient_id = ${patient.id} and k.answer is not null ${mine(tx`a.hospital_id`)} order by k.answered_at desc limit 20`;
  await audit(tx, user, "record.viewed", "patient", patient.id);
  return {
    ...basic, documents,
    consultations: await Promise.all(consultations.map(async ({ notes_enc, ...x }) => ({ ...x, notes: await dec(notes_enc) }))),
    prescriptions: await Promise.all(prescriptions.map(async ({ content_enc, ...x }) => ({ ...x, ...await decJson(content_enc) }))),
    follow_ups: await Promise.all(followUps.map(async ({ note_enc, ...x }) => ({ ...x, note: await dec(note_enc) }))),
    check_ins: await Promise.all(checkIns.map(async ({ note_enc, ...x }) => ({ ...x, note: await dec(note_enc) }))),
    intake: await Promise.all(intake.map(async ({ answers_enc, ...x }) => ({ ...x, answers: await decJson(answers_enc) }))),
  };
});

const Upload = z.object({ title: z.string().min(2).max(120), kind: z.enum(["lab_report", "imaging", "referral", "other"]).default("lab_report"), share: z.stringbool().default(false) });
endpoint(patients, "POST", "/patients/:id/documents", { access: ["doctor", "nurse"], status: 201 }, async ({ tx, user, id, c }) => {
  await patientAccess(tx, user, id, true);
  const form = await readForm(c);
  const { title, kind, share } = await parse(Upload, { title: form.get("title"), kind: form.get("kind") ?? undefined, share: form.get("share") ?? undefined });
  const file = await readFile(form);
  if (!file) throw new ApiError(422, "Choose a file.");
  const mime = fileType(file.data);
  if (!mime) throw new ApiError(415, "Only PDF, PNG and JPEG files are accepted.");
  const hospitalId = user.hospital_id ?? (await one(tx`select hospital_id from appointments where patient_id::text = ${id} and doctor_id = ${user.doctor_id}::uuid order by starts_at desc limit 1`))?.hospital_id ?? null;
  const d = await one(tx`insert into documents (patient_id, kind, title, filename, mime, size_bytes, content_enc, shared_with_patient, uploaded_by, hospital_id)
    values (${id}, ${kind}, ${title}, ${file.name}, ${mime}, ${file.data.length}, ${bytesValue(tx, await encBytes(file.data))}, ${share}, ${user.id}, ${hospitalId}) returning id`);
  if (share) await notifyPatient(tx, id, "report_ready", `report:${d.id}`);
  await audit(tx, user, "document.uploaded", "document", d.id, { shared: share });
  return d;
});

endpoint(patients, "POST", "/documents/:id/share", { access: ["doctor", "nurse"] }, async ({ tx, user, id }) => {
  const d = await one(tx`select id, patient_id, hospital_id from documents where id::text = ${id}`);
  if (!d || (user.role === "nurse" && d.hospital_id !== user.hospital_id)) throw new ApiError(404, "Document not found");
  await patientAccess(tx, user, d.patient_id, true);
  await tx`update documents set shared_with_patient = true where id = ${d.id}`;
  await notifyPatient(tx, d.patient_id, "report_ready", `report:${d.id}`);
  await audit(tx, user, "document.shared", "document", d.id);
  return { ok: true };
});

endpoint(patients, "GET", "/documents/:id", { access: "signed-in" }, async ({ tx, user, id }) => {
  const d = await one(tx`select id, patient_id, filename, mime, shared_with_patient, hospital_id from documents where id::text = ${id}`);
  if (!d || (user.role === "patient" && !d.shared_with_patient) || (user.role === "nurse" && d.hospital_id !== user.hospital_id)) throw new ApiError(404, "Document not found");
  await patientAccess(tx, user, d.patient_id, true);
  const content = await decBytes(await documentBytes(tx, d.id));
  if (user.role === "patient") await tx`update documents set viewed_at = coalesce(viewed_at, now()) where id = ${d.id}`;
  await audit(tx, user, "document.opened", "document", d.id);
  return new Response(content, { headers: { "Content-Type": d.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(d.filename)}` } });
});

const Intake = z.object({
  reason: z.string().min(3).max(2000), duration: z.string().max(200).default(""), conditions: z.string().max(2000).default(""),
  medicines: z.string().max(2000).default(""), allergies: z.string().max(1000).default(""), surgeries: z.string().max(1000).default(""),
  pregnant: z.enum(["yes", "no", "not_applicable", "prefer_not_to_say"]).default("not_applicable"), confirmed: z.literal(true),
  appointment_id: z.uuid().nullish(),
});
endpoint(patients, "POST", "/intake", { access: ["patient"], body: Intake, status: 201 }, async ({ tx, user, body }) => {
  const patientId = ownPatient(user), { confirmed: _, appointment_id, ...answers } = body;
  // The chosen visit, or else the next one. Only the patient's own upcoming visits can be linked.
  const visit = await one(tx`select id, hospital_id from appointments where patient_id = ${patientId} and status = 'confirmed' and starts_at > now()
    ${appointment_id ? tx`and id = ${appointment_id}` : tx``} order by starts_at limit 1`);
  if (appointment_id && !visit) throw new ApiError(422, "Choose one of your upcoming visits.");
  const v = check(Object.values(answers).join(" . ")), emergency = v.level === "emergency";
  const hospitalId = visit?.hospital_id ?? await patientHospital(tx, patientId);
  const f = await one(tx`insert into intake_forms (patient_id, appointment_id, hospital_id, answers_enc, needs_attention)
    values (${patientId}, ${visit?.id ?? null}, ${hospitalId}, ${await encJson(answers)}, ${emergency}) returning id`);
  if (emergency) {
    const opened = await one(tx`insert into escalations (patient_id, hospital_id, urgency, detected_by, matched, summary_enc, sla_due_at)
      values (${patientId}, ${hospitalId}, 'emergency', 'rules', ${v.matched}, ${await encJson({ messages: [`From intake form: ${body.reason}`] })}, now() + interval '5 minutes') returning id, ref, sla_due_at`);
    await notifyClinicians(tx, hospitalId, `esc:${opened.id}:emergency`, { ref: opened.ref, urgency: "emergency", when: whenText(opened.sla_due_at) });
  }
  await audit(tx, user, "intake.submitted", "intake_form", f.id);
  return { id: f.id, emergency };
});

/** The patient's own forms: status and visit only. The answers are not sent back. */
endpoint(patients, "GET", "/intake/mine", { access: ["patient"] }, async ({ tx, user }) => user.patient_id ? await tx`
  select f.id, f.status, f.created_at, f.reviewed_at, a.starts_at, d.full_name as doctor
  from intake_forms f left join appointments a on a.id = f.appointment_id left join doctors d on d.id = a.doctor_id
  where f.patient_id = ${user.patient_id} order by f.created_at desc limit 10` : []);

endpoint(patients, "GET", "/intake/queue", { access: ["nurse", "doctor"] }, ({ tx, user }) =>
  tx`select f.id, f.patient_id, p.full_name, f.needs_attention, f.created_at from intake_forms f join patients p on p.id = f.patient_id
    where f.status = 'submitted' ${user.role === "doctor" ? tx`and exists (select 1 from appointments a where a.patient_id = f.patient_id and a.doctor_id = ${user.doctor_id})` : tx`and f.hospital_id = ${user.hospital_id}::uuid`}
    order by f.needs_attention desc, f.created_at`);

endpoint(patients, "POST", "/intake/:id/review", { access: ["nurse", "doctor"] }, async ({ tx, user, id }) => {
  const f = await one(tx`select id, patient_id, hospital_id from intake_forms where id::text = ${id}`);
  if (!f || (user.role === "nurse" && f.hospital_id !== user.hospital_id)) throw new ApiError(404, "Form not found");
  await patientAccess(tx, user, f.patient_id, true);
  await tx`update intake_forms set status = 'reviewed', reviewed_by = ${user.id}, reviewed_at = now() where id = ${f.id}`;
  await audit(tx, user, "intake.reviewed", "intake_form", f.id);
  return { ok: true };
});
