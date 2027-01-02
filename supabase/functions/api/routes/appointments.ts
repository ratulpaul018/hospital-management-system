import { Hono } from "hono";
import { z } from "zod";
import { ownPatient, patientAccess, type User } from "../auth.ts";
import { config } from "../config.ts";
import { decJson } from "../crypto.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { myHospital } from "../scope.ts";
import { addDays, book, clinicDay, reschedule, restore, setStatus, undoStatus, zoneOf } from "../scheduling.ts";

export const appointments = new Hono();

const Instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

async function owned(tx: Tx, user: User, id: string): Promise<Row> {
  const a = await one(tx`select * from appointments where id::text = ${id}`);
  if (!a || user.role === "auditor" || (user.role === "patient" && a.patient_id !== user.patient_id) || (user.role === "doctor" && a.doctor_id !== user.doctor_id)
    || ((user.role === "receptionist" || user.role === "nurse") && a.hospital_id !== user.hospital_id)) {
    throw new ApiError(404, "Appointment not found");
  }
  return a;
}

const Range = z.object({ start: z.iso.date().optional(), end: z.iso.date().optional() });
endpoint(appointments, "GET", "/appointments", { access: ["patient", "doctor", "receptionist", "nurse", "admin"] }, async ({ tx, user, c }) => {
  const list = tx`select a.id, a.patient_id, a.doctor_id, a.starts_at, a.ends_at, a.visit_type, a.status, a.serial_no, a.source, a.mode, a.cancel_reason, a.created_at,
    p.full_name as patient, p.phone, p.identity_verified_at is not null as verified, d.full_name as doctor, s.name as specialty, s.name_bn as specialty_bn,
    a.hospital_id, h.name as hospital, h.timezone,
    exists (select 1 from reviews r where r.appointment_id = a.id) as reviewed,
    ${user.role === "patient" || user.role === "doctor" ? tx`(select v.link from video_calls v where v.appointment_id = a.id and v.starts_at = a.starts_at)` : tx`null`} as call_link
    from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join specialties s on s.id = d.specialty_id join hospitals h on h.id = a.hospital_id`;
  if (user.role === "patient") return user.patient_id ? await tx`${list} where a.patient_id = ${user.patient_id} order by a.starts_at desc limit 200` : [];
  const { start = clinicDay(), end } = await parse(Range, c.req.query());
  const staff = user.role === "receptionist" || user.role === "nurse";
  const zone = staff && user.hospital_id ? await zoneOf(tx, user.hospital_id) : config.timezone, after = addDays(end ?? start, 1);
  const day = await tx`${list} where a.starts_at >= ${start}::date::timestamp at time zone ${zone} and a.starts_at < ${after}::date::timestamp at time zone ${zone}
    ${user.role === "doctor" ? tx`and a.doctor_id = ${user.doctor_id}` : tx``}
    ${staff ? tx`and a.hospital_id = ${user.hospital_id}::uuid` : tx``} order by a.starts_at limit 1000`;
  if (user.role !== "doctor" || !day.length) return day;
  // The doctor also sees why the patient is coming, from the intake form sent for that visit.
  const forms = await tx`select distinct on (appointment_id) appointment_id, answers_enc from intake_forms where appointment_id = any(${day.map((a) => a.id)}) order by appointment_id, created_at desc`;
  const reasons = new Map(await Promise.all(forms.map(async (f) => [f.appointment_id, (await decJson(f.answers_enc)).reason] as const)));
  return day.map((a) => ({ ...a, reason: reasons.get(a.id) ?? null }));
});

/** For the Doctor filter: every doctor who works here, also those who are not on the website yet. */
endpoint(appointments, "GET", "/appointments/doctors", { access: ["receptionist", "nurse", "admin"] }, ({ tx, user }) =>
  tx`select d.id, d.full_name from doctors d where d.is_active ${user.role === "admin" ? tx`` : tx`and exists (select 1 from doctor_hospitals x where x.doctor_id = d.id and x.hospital_id = ${user.hospital_id}::uuid and x.is_active)`} order by d.full_name`);

const Booking = z.object({ doctor_id: z.string(), hospital_id: z.uuid().nullish(), starts_at: Instant, visit_type: z.enum(["Consultation", "Follow-up", "Review"]).default("Consultation"), mode: z.enum(["clinic", "phone", "video"]).default("clinic"), patient_id: z.string().nullish() });
endpoint(appointments, "POST", "/appointments", { access: ["patient", "receptionist", "nurse", "admin"], body: Booking, status: 201 }, async ({ tx, user, body: b }) => {
  const visit = { doctorId: b.doctor_id, startsAt: b.starts_at, visitType: b.visit_type, mode: b.mode };
  if (user.role === "patient") return await book(tx, user, { ...visit, patientId: ownPatient(user), hospitalId: b.hospital_id });
  // Front desk and nurses book at their own hospital, for a patient that hospital knows.
  const hospitalId = user.role === "admin" ? b.hospital_id : myHospital(user);
  if (!b.patient_id || !await one(tx`select 1 from patients where id::text = ${b.patient_id}`)) throw new ApiError(422, "Choose a patient.");
  await patientAccess(tx, user, b.patient_id, false);
  return await book(tx, user, { ...visit, patientId: b.patient_id, hospitalId, source: "front_desk" });
});

endpoint(appointments, "POST", "/appointments/:id/reschedule", { access: "signed-in", body: z.object({ starts_at: Instant }) }, async ({ tx, user, id, body }) =>
  await reschedule(tx, user, await owned(tx, user, id), body.starts_at));

const Status = z.object({
  status: z.enum(["checked_in", "in_consultation", "completed", "cancelled", "no_show"]),
  // A fixed list, because free text could hold health information.
  reason: z.enum(["schedule", "feeling_better", "other_doctor", "booked_by_mistake", "other"]).optional(),
});
endpoint(appointments, "POST", "/appointments/:id/status", { access: "signed-in", body: Status }, async ({ tx, user, id, body }) => {
  await owned(tx, user, id);
  if (user.role === "patient" && body.status !== "cancelled") throw new ApiError(403, "Your role does not allow this action.");
  if (user.role === "receptionist" && ["in_consultation", "completed"].includes(body.status)) throw new ApiError(403, "Only clinical staff can do this.");
  await setStatus(tx, user, id, body.status);
  if (body.status === "cancelled") await tx`update appointments set cancel_reason = ${body.reason ?? null}, cancelled_at = now(), cancelled_by = ${user.id} where id::text = ${id}`;
  return { ok: true };
});

endpoint(appointments, "POST", "/appointments/:id/restore", { access: "signed-in" }, async ({ tx, user, id }) => {
  await restore(tx, user, await owned(tx, user, id));
  return { ok: true };
});

endpoint(appointments, "POST", "/appointments/:id/undo", { access: ["doctor", "receptionist", "nurse", "admin"], body: z.object({ from: z.enum(["checked_in", "no_show"]) }) }, async ({ tx, user, id, body }) => {
  await owned(tx, user, id);
  await undoStatus(tx, user, id, body.from);
  return { ok: true };
});

endpoint(appointments, "POST", "/appointments/:id/review", { access: ["patient"], body: z.object({ rating: z.number().int().min(1).max(5) }) }, async ({ tx, user, id, body }) => {
  const a = await owned(tx, user, id);
  if (a.status !== "completed") throw new ApiError(409, "You can rate a visit after it is completed.");
  await tx`insert into reviews (appointment_id, doctor_id, rating) values (${a.id}, ${a.doctor_id}, ${body.rating}) on conflict (appointment_id) do update set rating = excluded.rating`;
  return { ok: true };
});
