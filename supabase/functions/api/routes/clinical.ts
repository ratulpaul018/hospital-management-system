/** Doctor-only work: consultation notes, prescriptions and follow-ups. */
import { Hono } from "hono";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { User } from "../auth.ts";
import { dec, decJson, enc, encJson } from "../crypto.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { type Call, endpoint } from "../http.ts";
import { addDays, addTimeOff, clinicDay, setStatus } from "../scheduling.ts";

export const clinical = new Hono();

/** Like endpoint(), but only for a doctor whose login is linked to a doctor profile. */
function doctorEndpoint<S extends z.ZodType = z.ZodUndefined>(method: "GET" | "POST" | "PUT", path: string, options: { body?: S; status?: 201 }, handler: (call: Call<z.output<S>>) => Promise<unknown>) {
  endpoint(clinical, method, path, { access: ["doctor"], ...options }, (call: Call<z.output<S>>) => {
    if (!call.user.doctor_id) throw new ApiError(403, "Your account is not linked to a doctor profile. Ask an administrator.");
    return handler(call);
  });
}

doctorEndpoint("GET", "/clinical/profile", {}, async ({ tx, user }) => ({
  ...await one(tx`select d.id, d.full_name, d.full_name_bn, d.title, d.qualifications, d.bio, d.consultation_minutes, d.is_active, d.phone, d.show_phone, d.licence_number, d.licence_country, d.licence_checked_at, s.name as specialty, s.name_bn as specialty_bn
    from doctors d join specialties s on s.id = d.specialty_id where d.id = ${user.doctor_id}`),
  places: await tx`select h.id as hospital_id, h.name as hospital, h.timezone, h.verified_at is not null as verified, c.currency, dh.fee, coalesce(nullif(dh.reception_phone, ''), h.phone) as reception_phone, dh.is_active,
      coalesce((select jsonb_agg(jsonb_build_object('weekday', x.weekday, 'start_time', x.start_time, 'end_time', x.end_time) order by x.weekday, x.start_time)
        from doctor_schedules x where x.doctor_id = dh.doctor_id and x.hospital_id = h.id), '[]') as schedule
    from doctor_hospitals dh join hospitals h on h.id = dh.hospital_id join areas a on a.id = h.area_id join countries c on c.code = a.country_code
    where dh.doctor_id = ${user.doctor_id} order by h.name`,
  time_off: await tx`select id, starts_at, ends_at from doctor_time_off where doctor_id = ${user.doctor_id} and ends_at > now() order by starts_at`,
}));

// Name and specialty stay with the administrator. Fees and weekly shifts belong to each hospital.
// The doctor decides whether their own number is public.
const Profile = z.object({ full_name_bn: z.string().max(120).default(""), qualifications: z.string().max(300).default(""), bio: z.string().max(2000).default(""),
  phone: z.string().trim().max(40).regex(/^[0-9+() -]*$/, "Use digits only").optional(), show_phone: z.boolean().optional() });
doctorEndpoint("PUT", "/clinical/profile", { body: Profile }, async ({ tx, user, body }) => {
  await tx`update doctors set full_name_bn = ${body.full_name_bn.trim() || null}, qualifications = ${body.qualifications}, bio = ${body.bio},
    phone = coalesce(${body.phone ?? null}, phone), show_phone = coalesce(${body.show_phone ?? null}::boolean, show_phone) where id = ${user.doctor_id}`;
  await audit(tx, user, "doctor.profile_saved", "doctor", user.doctor_id);
  return { ok: true };
});

doctorEndpoint("POST", "/clinical/time-off", { body: z.object({ starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }) }), status: 201 }, ({ tx, user, body }) =>
  addTimeOff(tx, user, user.doctor_id!, new Date(body.starts_at), new Date(body.ends_at)));

doctorEndpoint("POST", "/clinical/time-off/:id/cancel", {}, async ({ tx, user, id }) => {
  const r = await tx`delete from doctor_time_off where id::text = ${id} and doctor_id = ${user.doctor_id} and ends_at > now()`;
  if (!r.count) throw new ApiError(404, "Leave not found");
  await audit(tx, user, "doctor.time_off_cancelled", "doctor", user.doctor_id);
  return { ok: true };
});

async function myVisit(tx: Tx, user: User, id: string): Promise<Row> {
  const a = await one(tx`select a.*, p.full_name as patient, p.date_of_birth, p.sex, h.name as hospital, h.timezone from appointments a join patients p on p.id = a.patient_id join hospitals h on h.id = a.hospital_id
    where a.id::text = ${id} and a.doctor_id = ${user.doctor_id}`);
  if (!a) throw new ApiError(404, "Visit not found");
  return a;
}

doctorEndpoint("GET", "/clinical/visits/:id", {}, async ({ tx, user, id }) => {
  const visit = await myVisit(tx, user, id);
  const c = await one(tx`select id, notes_enc from consultations where appointment_id = ${visit.id}`);
  const prescriptions = c ? await tx`select id, status, content_enc, signed_at from prescriptions where consultation_id = ${c.id} order by created_at desc` : [];
  await audit(tx, user, "visit.opened", "appointment", visit.id);
  return {
    visit, consultation: c ? { id: c.id, notes: await dec(c.notes_enc) } : null,
    prescriptions: await Promise.all(prescriptions.map(async ({ content_enc, ...x }) => ({ ...x, ...await decJson(content_enc) }))),
  };
});

doctorEndpoint("PUT", "/clinical/visits/:id/notes", { body: z.object({ notes: z.string().min(1).max(20_000) }) }, async ({ tx, user, id, body }) => {
  const a = await myVisit(tx, user, id);
  if (!["checked_in", "in_consultation", "completed"].includes(a.status)) throw new ApiError(409, "Check the patient in before writing notes.");
  const c = await one(tx`insert into consultations (appointment_id, patient_id, doctor_id, notes_enc) values (${a.id}, ${a.patient_id}, ${user.doctor_id}, ${await enc(body.notes)})
    on conflict (appointment_id) do update set notes_enc = excluded.notes_enc, updated_at = now() returning id`);
  if (a.status === "checked_in") await setStatus(tx, user, a.id, "in_consultation");
  await audit(tx, user, "consultation.saved", "consultation", c.id);
  return c;
});

const Prescription = z.object({
  items: z.array(z.object({
    medicine: z.string().min(1).max(200), dose: z.string().min(1).max(100), frequency: z.string().min(1).max(100),
    duration: z.string().min(1).max(100), instructions: z.string().max(300).default(""),
    /** Reminder times at the clinic's clock and for how many days. Only the doctor sets them. */
    times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 08:00")).max(6).default([]).transform((t) => [...new Set(t)].sort()),
    days: z.number().int().min(1).max(365).nullish().transform((d) => d ?? null),
  }).refine((x) => (x.times.length > 0) === (x.days !== null), { path: ["reminders"], message: "Give both the times and the number of days, or neither." })).min(1).max(30),
  advice: z.string().max(3000).default(""),
});
doctorEndpoint("POST", "/clinical/visits/:id/prescriptions", { body: Prescription, status: 201 }, async ({ tx, user, id, body }) => {
  const a = await myVisit(tx, user, id);
  const c = await one(tx`select id from consultations where appointment_id = ${a.id}`);
  if (!c) throw new ApiError(409, "Save the consultation notes first.");
  await tx`delete from prescriptions where consultation_id = ${c.id} and status = 'draft'`;
  const x = await one(tx`insert into prescriptions (consultation_id, patient_id, doctor_id, content_enc) values (${c.id}, ${a.patient_id}, ${user.doctor_id}, ${await encJson(body)}) returning id`);
  await audit(tx, user, "prescription.drafted", "prescription", x.id);
  for (const { medicine } of body.items) { // offered to this doctor next time
    await tx`insert into doctor_medicine_names (doctor_id, name) values (${user.doctor_id}, ${medicine.trim()}) on conflict (doctor_id, name) do update set uses = doctor_medicine_names.uses + 1`;
  }
  return x;
});

doctorEndpoint("GET", "/clinical/medicine-names", {}, async ({ tx, user, c }) => {
  const like = `${(c.req.query("q") ?? "").slice(0, 60).replace(/[\\%_]/g, "\\$&")}%`;
  return (await tx`select name from (
      select name, uses, 0 as place from doctor_medicine_names where doctor_id = ${user.doctor_id} and name ilike ${like}
      union all select name, 0, 1 from medicine_names where name ilike ${like}
    ) x group by name order by min(place), max(uses) desc, name limit 15`).map((x) => x.name);
});

async function myPrescription(tx: Tx, user: User, id: string): Promise<Row> {
  const x = await one(tx`select * from prescriptions where id::text = ${id} and doctor_id = ${user.doctor_id} for update`);
  if (!x) throw new ApiError(404, "Prescription not found");
  return x;
}

doctorEndpoint("POST", "/clinical/prescriptions/:id/sign", {}, async ({ tx, user, id }) => {
  const x = await myPrescription(tx, user, id);
  if (x.status !== "draft") throw new ApiError(409, "This prescription is already signed.");
  const content = await dec(x.content_enc), sha256 = createHash("sha256").update(content).digest("hex");
  await tx`update prescriptions set status = 'signed', signed_at = now(), signed_by = ${user.id}, content_sha256 = ${sha256} where id = ${x.id}`;
  const items = (JSON.parse(content) as { items: { times?: string[]; days?: number | null }[] }).items;
  for (const [i, { times, days }] of items.entries()) { // the period runs from now for exactly that many days, so no dose is lost or added
    if (times?.length && days) await tx`insert into medicine_reminders (prescription_id, item_no, patient_id, times, ends_at)
      values (${x.id}, ${i}, ${x.patient_id}, ${times}::time[], now() + make_interval(days => ${days}))`;
  }
  await audit(tx, user, "prescription.signed", "prescription", x.id, { sha256 });
  return { ok: true };
});

doctorEndpoint("POST", "/clinical/prescriptions/:id/void", {}, async ({ tx, user, id }) => {
  const x = await myPrescription(tx, user, id);
  if (x.status !== "signed") throw new ApiError(409, "Only a signed prescription can be voided.");
  await tx`update prescriptions set status = 'void' where id = ${x.id}`;
  await audit(tx, user, "prescription.voided", "prescription", x.id);
  return { ok: true };
});

doctorEndpoint("POST", "/clinical/visits/:id/follow-ups", { body: z.object({ due_date: z.iso.date(), note: z.string().max(1000).default("") }), status: 201 }, async ({ tx, user, id, body }) => {
  const a = await myVisit(tx, user, id), today = clinicDay();
  if (body.due_date < today || body.due_date > addDays(today, 730)) throw new ApiError(422, "Choose a date in the next two years.");
  const f = await one(tx`insert into follow_ups (patient_id, doctor_id, appointment_id, due_date, note_enc)
    values (${a.patient_id}, ${user.doctor_id}, ${a.id}, ${body.due_date}, ${body.note ? await enc(body.note) : ""}) returning id`);
  await audit(tx, user, "follow_up.created", "follow_up", f.id);
  return f;
});

doctorEndpoint("GET", "/clinical/follow-ups", {}, async ({ tx, user }) => {
  const list = await tx`select f.id, f.patient_id, f.due_date, f.note_enc, p.full_name as patient from follow_ups f
    join patients p on p.id = f.patient_id where f.doctor_id = ${user.doctor_id} and f.status = 'pending' order by f.due_date limit 100`;
  return await Promise.all(list.map(async ({ note_enc, ...f }) => ({ ...f, note: await dec(note_enc) })));
});

doctorEndpoint("POST", "/clinical/follow-ups/:id/done", {}, async ({ tx, user, id }) => {
  const r = await tx`update follow_ups set status = 'done' where id::text = ${id} and doctor_id = ${user.doctor_id}`;
  if (!r.count) throw new ApiError(404, "Follow-up not found");
  await audit(tx, user, "follow_up.done", "follow_up", id);
  return { ok: true };
});
