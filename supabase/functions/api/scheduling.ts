/** Slots, booking and status changes. Every availability answer in the product comes from here. */
import type { User } from "./auth.ts";
import { audit } from "./audit.ts";
import { config } from "./config.ts";
import { one, type Row, setting, type Tx } from "./db.ts";
import { ApiError } from "./errors.ts";
import { notifyPatient, notifyStaff } from "./notify.ts";

const NEXT: Record<string, string[]> = {
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["in_consultation", "completed", "cancelled"],
  in_consultation: ["completed"],
};

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
const whenFormat = new Intl.DateTimeFormat("en-US", { timeZone: config.timezone, weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
const parts = (format: Intl.DateTimeFormat, at: Date) => Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));

/** The clinic's calendar day, as "2026-12-23". */
export function clinicDay(at = new Date()): string {
  const p = parts(dayFormat, at);
  return `${p.year}-${p.month}-${p.day}`;
}
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
/** "Wed 23 Dec 2026, 10:00 AM" */
export function whenText(at: Date): string {
  const p = parts(whenFormat, at);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod}`;
}
/** "10:00 AM" */
export const timeText = (at: Date) => whenText(at).split(", ")[1];
/** "23 Dec 2026" */
export function dayText(day: string): string {
  const p = parts(new Intl.DateTimeFormat("en-US", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }), new Date(`${day}T00:00:00Z`));
  return `${p.day} ${p.month} ${p.year}`;
}

/** 0 = Monday ... 6 = Sunday, the same numbers as doctor_schedules.weekday. */
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export type Hours = { closed_days: number[]; open: string; close: string };
export const clinicHours = async (tx: Tx): Promise<Hours> => (await setting(tx, "hours")) ?? { closed_days: [], open: "09:00", close: "20:00" };

export async function slots(tx: Tx, doctorId: string, start: string, days = 1): Promise<Date[]> {
  const closed = (await clinicHours(tx)).closed_days;
  return (await tx`select t from free_slots(${doctorId}, ${start}, ${days}, ${config.timezone}) t`).map((r) => r.t).filter((t) => !closed.includes(weekdayOf(clinicDay(t))));
}

/** The first week, of the next three, that has free times. */
export async function nextFreeWeek(tx: Tx, doctorId: string): Promise<Date[]> {
  for (let week = 0; week < 3; week++) {
    const found = await slots(tx, doctorId, addDays(clinicDay(), 7 * week), 7);
    if (found.length) return found;
  }
  return [];
}

export async function notifyAbout(tx: Tx, appointmentId: string, event: string, suffix = "") {
  const a = await one(tx`select a.*, d.full_name as doctor from appointments a join doctors d on d.id = a.doctor_id where a.id = ${appointmentId}`);
  await notifyPatient(tx, a.patient_id, event, `${event}:${appointmentId}${suffix}`, { doctor: a.doctor, when: whenText(a.starts_at), serial: a.serial_no, mode: a.mode });
}

/** Locks the doctor's day, re-checks the slot, then writes. The exclusion constraint is the final guard. */
async function writeSlot(tx: Tx, doctorId: string, startsAt: Date, save: (tx: Tx, end: Date, serial: number) => Promise<Row>): Promise<Row> {
  const day = clinicDay(startsAt);
  await tx`select pg_advisory_xact_lock(hashtextextended(${`${doctorId}:${day}`}, 0))`;
  if (!(await slots(tx, doctorId, day)).some((t) => t.getTime() === startsAt.getTime())) {
    throw new ApiError(409, "That time is no longer available. Please choose another.");
  }
  const { serial, minutes } = await one(tx`
    select (select coalesce(max(serial_no), 0) + 1 from appointments where doctor_id = ${doctorId}
              and (starts_at at time zone ${config.timezone})::date = ${day}::date) as serial,
           (select consultation_minutes from doctors where id = ${doctorId}) as minutes`);
  try {
    return await tx.savepoint((inner) => save(inner as Tx, new Date(startsAt.getTime() + minutes * 60_000), serial)) as Row;
  } catch (ex) {
    if ((ex as { code?: string }).code === "23P01") throw new ApiError(409, "That time overlaps another appointment. Please choose another.");
    throw ex;
  }
}

export async function book(tx: Tx, user: User, patientId: string, doctorId: string, startsAt: Date, visitType = "Consultation", source = "web", mode = "clinic"): Promise<Row> {
  if (mode === "video" && !config.videoEnabled) throw new ApiError(422, "Video appointments are not available yet.");
  if (mode === "phone" && !(await one(tx`select phone from patients where id::text = ${patientId}`))?.phone) throw new ApiError(422, "Add a phone number first, so the doctor can call.");
  const appt = await writeSlot(tx, doctorId, startsAt, (inner, end, serial) => one(inner`
    insert into appointments (patient_id, doctor_id, starts_at, ends_at, visit_type, serial_no, source, created_by, mode)
    values (${patientId}, ${doctorId}, ${startsAt}, ${end}, ${visitType}, ${serial}, ${source}, ${user.id}, ${mode}) returning id, starts_at, serial_no, status, mode`));
  await audit(tx, user, "appointment.booked", "appointment", appt.id, { source });
  await notifyAbout(tx, appt.id, "appointment_confirmed");
  return appt;
}

export async function reschedule(tx: Tx, user: User, appt: Row, startsAt: Date): Promise<Row> {
  if (appt.status !== "confirmed") throw new ApiError(409, "Only confirmed appointments can be moved.");
  const moved = await writeSlot(tx, appt.doctor_id, startsAt, (inner, end, serial) => one(inner`
    update appointments set starts_at = ${startsAt}, ends_at = ${end}, serial_no = ${serial}, updated_at = now()
    where id = ${appt.id} and status = 'confirmed' returning id, starts_at, serial_no, status`));
  if (!moved) throw new ApiError(409, "This appointment has just changed. Refresh and try again.");
  await audit(tx, user, "appointment.rescheduled", "appointment", appt.id);
  await notifyAbout(tx, appt.id, "appointment_moved", `:${Math.floor(startsAt.getTime() / 1000)}`);
  return moved;
}

export async function setStatus(tx: Tx, user: User, appointmentId: string, status: string): Promise<void> {
  const appt = await one(tx`select status from appointments where id::text = ${appointmentId} for update`);
  if (!appt) throw new ApiError(404, "Appointment not found");
  if (!NEXT[appt.status]?.includes(status)) throw new ApiError(409, `Cannot change ${appt.status} to ${status}.`);
  await tx`update appointments set status = ${status}, updated_at = now() where id::text = ${appointmentId}`;
  await audit(tx, user, `appointment.${status}`, "appointment", appointmentId);
  if (status === "cancelled") await notifyAbout(tx, appointmentId, "appointment_cancelled");
  if (status === "no_show") await notifyAbout(tx, appointmentId, "appointment_missed");
}

/** Puts an accidental check-in or no-show back to confirmed, within ten minutes. */
export async function undoStatus(tx: Tx, user: User, appointmentId: string, from: "checked_in" | "no_show"): Promise<void> {
  const appt = await one(tx`select status, updated_at > now() - interval '10 minutes' as recent from appointments where id::text = ${appointmentId} for update`);
  if (!appt || appt.status !== from) throw new ApiError(409, "This appointment has changed since. Refresh and check it.");
  if (!appt.recent) throw new ApiError(409, "It is too late to undo this.");
  try {
    await tx.savepoint((inner) => inner`update appointments set status = 'confirmed', updated_at = now() where id::text = ${appointmentId}`);
  } catch (ex) {
    if ((ex as { code?: string }).code === "23P01") throw new ApiError(409, "That time has been booked again, so this cannot be undone.");
    throw ex;
  }
  // A "you missed your appointment" message that has not left yet is withdrawn.
  if (from === "no_show") await tx`delete from outbox_events where dedupe_key like ${`appointment_missed:${appointmentId}%`} and status = 'pending'`;
  await audit(tx, user, `appointment.undo_${from}`, "appointment", appointmentId);
}

/** Undoes a cancellation: only for the person who cancelled, within 10 minutes, and only while the time is still free. */
export async function restore(tx: Tx, user: User, appt: Row): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`${appt.doctor_id}:${clinicDay(appt.starts_at)}`}, 0))`;
  const a = await one(tx`select status, cancelled_by, cancelled_at > now() - interval '10 minutes' as recent from appointments where id = ${appt.id} for update`);
  if (a.status !== "cancelled" || a.cancelled_by !== user.id || !a.recent) throw new ApiError(409, "This cancellation can no longer be undone.");
  if (!(await slots(tx, appt.doctor_id, clinicDay(appt.starts_at))).some((t) => t.getTime() === appt.starts_at.getTime())) {
    throw new ApiError(409, "That time is no longer available. Please choose another.");
  }
  try {
    await tx.savepoint((inner) => inner`update appointments set status = 'confirmed', cancel_reason = null, cancelled_at = null, cancelled_by = null, updated_at = now() where id = ${appt.id}`);
  } catch (ex) {
    if ((ex as { code?: string }).code === "23P01") throw new ApiError(409, "That time overlaps another appointment. Please choose another.");
    throw ex;
  }
  await audit(tx, user, "appointment.restored", "appointment", appt.id);
  await notifyAbout(tx, appt.id, "appointment_confirmed", `:restored:${Date.now()}`);
}

/** Marks a doctor as away. Patients with a visit in that time are told, and the front desk gets one task to move them. */
export async function addTimeOff(tx: Tx, user: User, doctorId: string, from: Date, to: Date): Promise<{ appointments_to_move: number }> {
  if (to <= from) throw new ApiError(422, "The end must be after the start.");
  if (to <= new Date()) throw new ApiError(422, "This time has already passed.");
  await tx`insert into doctor_time_off (doctor_id, starts_at, ends_at) values (${doctorId}, ${from}, ${to})`;
  const clashes = await tx`select id, starts_at from appointments where doctor_id::text = ${doctorId} and status = 'confirmed' and starts_at < ${to} and ends_at > ${from} order by starts_at`;
  for (const a of clashes) await notifyAbout(tx, a.id, "doctor_unavailable", `:${Math.floor(a.starts_at.getTime() / 1000)}`);
  if (clashes.length) {
    const { full_name } = await one(tx`select full_name from doctors where id::text = ${doctorId}`);
    const title = `Move ${clashes.length} appointment(s): ${full_name} is away from ${whenText(from)}`;
    const task = await one(tx`insert into tasks (kind, title) values ('reschedule', ${title}) returning id`);
    await notifyStaff(tx, ["receptionist"], "staff_task", `task:${task.id}`, { title });
  }
  await audit(tx, user, "doctor.time_off", "doctor", doctorId);
  return { appointments_to_move: clashes.length };
}
