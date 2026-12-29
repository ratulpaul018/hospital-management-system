/** "My care": what a patient needs between visits. */
import { Hono } from "hono";
import { z } from "zod";
import { emergencyNumber, openCase, say } from "../agents.ts";
import { audit } from "../audit.ts";
import { ownPatient, type User } from "../auth.ts";
import { config } from "../config.ts";
import { decJson, enc } from "../crypto.ts";
import { one, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint } from "../http.ts";
import { consent } from "../notify.ts";
import { check, verdict } from "../safety.ts";
import { clinicDay } from "../scheduling.ts";

export const care = new Hono();

/** Medicines are shown only after the identity check, like the prescription they come from. */
function verifiedPatient(user: User): string {
  const id = ownPatient(user);
  if (!user.identity_verified) throw new ApiError(403, "IDENTITY_REQUIRED");
  return id;
}

async function medicines(tx: Tx, patientId: string) {
  const list = await tx`select r.id, r.item_no, r.is_on, r.times, r.starts_at, r.ends_at, p.content_enc, d.full_name as doctor
    from medicine_reminders r join prescriptions p on p.id = r.prescription_id and p.status = 'signed' join doctors d on d.id = p.doctor_id
    where r.patient_id = ${patientId} and r.ends_at > now() - interval '1 day' order by r.starts_at desc, r.item_no`;
  const day = clinicDay(), zone = config.timezone;
  const doses = await tx`select m.reminder_id, m.due_at, x.taken_at from medicine_due(${day}::date::timestamp at time zone ${zone}, (${day}::date + 1)::timestamp at time zone ${zone}, ${zone}) m
    left join medicine_doses x on x.reminder_id = m.reminder_id and x.due_at = m.due_at where m.patient_id = ${patientId} order by m.due_at`;
  return await Promise.all(list.map(async ({ content_enc, item_no, ...r }) => {
    const { medicine, dose, instructions } = (await decJson(content_enc)).items[item_no];
    return { ...r, medicine, dose, instructions, today: doses.filter((x) => x.reminder_id === r.id).map(({ due_at, taken_at }) => ({ due_at, taken_at })) };
  }));
}

endpoint(care, "GET", "/me/care", { access: ["patient"] }, async ({ tx, user }) => {
  const id = ownPatient(user);
  return {
    verified: user.identity_verified, messaging: await consent(tx, id, "messaging"),
    medicines: user.identity_verified ? await medicines(tx, id) : [],
    check_ins: await tx`select k.appointment_id as id, k.answer, k.asked_at, a.starts_at, d.full_name as doctor from check_ins k join appointments a on a.id = k.appointment_id
      join doctors d on d.id = a.doctor_id where k.patient_id = ${id} and k.asked_at > now() - interval '7 days' order by k.asked_at desc`,
    next_visit: await one(tx`select a.id, a.starts_at, a.mode, d.full_name as doctor from appointments a join doctors d on d.id = a.doctor_id
      where a.patient_id = ${id} and a.status = 'confirmed' and a.starts_at > now() order by a.starts_at limit 1`) ?? null,
    follow_ups: await tx`select f.id, f.due_date, f.doctor_id, d.full_name as doctor from follow_ups f join doctors d on d.id = f.doctor_id where f.patient_id = ${id} and f.status = 'pending' order by f.due_date`,
    reports: user.identity_verified ? await tx`select id, title, created_at, viewed_at from documents where patient_id = ${id} and shared_with_patient order by created_at desc limit 3` : [],
    questions: await one(tx`select count(*) filter (where from_patient and answered_at is null) as waiting, count(*) filter (where not from_patient and read_at is null) as unread from messages where patient_id = ${id}`),
  };
});

endpoint(care, "PUT", "/me/medicines/:id", { access: ["patient"], body: z.object({ is_on: z.boolean() }) }, async ({ tx, user, id, body }) => {
  const r = await tx`update medicine_reminders set is_on = ${body.is_on} where id::text = ${id} and patient_id = ${verifiedPatient(user)}`;
  if (!r.count) throw new ApiError(404, "Medicine not found");
  await audit(tx, user, "medicine.reminder_changed", "medicine_reminder", id, { is_on: body.is_on });
  return { ok: true };
});

endpoint(care, "POST", "/me/medicines/:id/taken", { access: ["patient"], body: z.object({ due_at: z.iso.datetime({ offset: true }), taken: z.boolean() }) }, async ({ tx, user, id, body }) => {
  const patientId = verifiedPatient(user), at = new Date(body.due_at);
  const dose = await one(tx`select reminder_id from medicine_due(${at}, ${new Date(at.getTime() + 1000)}, ${config.timezone}) where reminder_id::text = ${id} and patient_id = ${patientId}`);
  if (!dose || clinicDay(at) !== clinicDay()) throw new ApiError(404, "This dose is not due today.");
  // Ticking an evening dose in the morning by mistake would silence its reminder.
  if (body.taken && at.getTime() > Date.now() + 2 * 3600_000) throw new ApiError(409, "You can mark this dose from two hours before its time.");
  if (body.taken) await tx`insert into medicine_doses (reminder_id, due_at) values (${dose.reminder_id}, ${at}) on conflict do nothing`;
  else await tx`delete from medicine_doses where reminder_id = ${dose.reminder_id} and due_at = ${at}`;
  return { ok: true };
});

const Answer = z.object({ answer: z.enum(["better", "same", "worse"]), note: z.string().max(2000).default("") });
endpoint(care, "POST", "/me/check-ins/:id", { access: ["patient"], body: Answer }, async ({ tx, user, id, body }) => {
  const k = await one(tx`select k.*, d.full_name as doctor, a.hospital_id from check_ins k join appointments a on a.id = k.appointment_id join doctors d on d.id = a.doctor_id
    where k.appointment_id::text = ${id} and k.patient_id = ${ownPatient(user)} and k.asked_at > now() - interval '7 days' for update of k`);
  if (!k) throw new ApiError(404, "This check-in is closed. Please send a question or book a visit.");
  // The answer can change while the check-in is open, because a patient may feel better first and worse later.
  await tx`update check_ins set answer = ${body.answer}, note_enc = ${body.note ? await enc(body.note) : ""}, answered_at = now() where appointment_id = ${k.appointment_id}`;
  await audit(tx, user, "check_in.answered", "appointment", id);
  const v = check(body.note), text = `Check-in after the visit to ${k.doctor}: ${body.answer}. ${body.note}`.trim();
  if (v.level === "emergency") {
    const opened = await openCase({ tx, user, text, verdict: v, conversationId: null, hospitalId: k.hospital_id }, "emergency");
    return { warning: say(user.language, "emergency", { n: await emergencyNumber(tx), ref: opened.ref }), case_ref: opened.ref };
  }
  if (body.answer !== "worse" || (k.answer === "worse" && !body.note)) {
    if (body.note) await tx`insert into tasks (kind, title, patient_id, assigned_role, hospital_id) values ('check_in', 'A nurse or doctor should read this patient\'s note after the visit', ${k.patient_id}, 'nurse', ${k.hospital_id})`;
    return { warning: null, case_ref: null };
  }
  const opened = await openCase({ tx, user, text, verdict: verdict("clinical", ["check_in_worse"]), conversationId: null, hospitalId: k.hospital_id }, "urgent");
  return { warning: null, case_ref: opened.ref };
});
