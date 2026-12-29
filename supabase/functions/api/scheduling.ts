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

const formats = new Map<string, Intl.DateTimeFormat>();
function parts(zone: string, options: Intl.DateTimeFormatOptions, at: Date, locale = "en-US") {
  const key = `${locale}${zone}${options.hour ? "t" : "d"}`;
  let format = formats.get(key);
  if (!format) formats.set(key, format = new Intl.DateTimeFormat(locale, { timeZone: zone, ...options }));
  return Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
}
const DAY: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit" };
const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true };

/** The calendar day at that place, as "2026-12-23". */
export function clinicDay(at = new Date(), zone = config.timezone): string {
  const p = parts(zone, DAY, at, "en-CA");
  return `${p.year}-${p.month}-${p.day}`;
}
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
/** "Wed 23 Dec 2026, 10:00 AM", on the clock of the hospital. */
export function whenText(at: Date, zone = config.timezone): string {
  const p = parts(zone, WHEN, at);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod}`;
}
/** "10:00 AM" */
export const timeText = (at: Date, zone = config.timezone) => whenText(at, zone).split(", ")[1];
/** "23 Dec 2026" */
export function dayText(day: string): string {
  const p = parts("UTC", { day: "2-digit", month: "short", year: "numeric" }, new Date(`${day}T00:00:00Z`));
  return `${p.day} ${p.month} ${p.year}`;
}

export async function slots(tx: Tx, doctorId: string, hospitalId: string, start: string, days = 1): Promise<Date[]> {
  return (await tx`select t from free_slots(${doctorId}, ${hospitalId}, ${start}, ${days}) t`).map((r) => r.t);
}

/** The first week, of the next three, that has free times. */
export async function nextFreeWeek(tx: Tx, doctorId: string, hospitalId: string, zone: string): Promise<Date[]> {
  for (let week = 0; week < 3; week++) {
    const found = await slots(tx, doctorId, hospitalId, addDays(clinicDay(new Date(), zone), 7 * week), 7);
    if (found.length) return found;
  }
  return [];
}

export const zoneOf = async (tx: Tx, hospitalId: string): Promise<string> => (await one(tx`select timezone from hospitals where id = ${hospitalId}`))?.timezone ?? config.timezone;

export async function notifyAbout(tx: Tx, appointmentId: string, event: string, suffix = "") {
  const a = await one(tx`select a.*, d.full_name as doctor, h.name as hospital, h.timezone from appointments a join doctors d on d.id = a.doctor_id
    join hospitals h on h.id = a.hospital_id where a.id = ${appointmentId}`);
  await notifyPatient(tx, a.patient_id, event, `${event}:${appointmentId}${suffix}`,
    { doctor: `${a.doctor} (${a.hospital})`, when: whenText(a.starts_at, a.timezone), serial: a.serial_no, mode: a.mode });
}

/** Locks the doctor's day, re-checks the slot, then writes. The exclusion constraint is the final guard. */
async function writeSlot(tx: Tx, doctorId: string, hospitalId: string, startsAt: Date, save: (tx: Tx, end: Date, serial: number) => Promise<Row>): Promise<Row> {
  const zone = await zoneOf(tx, hospitalId), day = clinicDay(startsAt, zone);
  await tx`select pg_advisory_xact_lock(hashtextextended(${`${doctorId}:${day}`}, 0))`;
  if (!(await slots(tx, doctorId, hospitalId, day)).some((t) => t.getTime() === startsAt.getTime())) {
    throw new ApiError(409, "That time is no longer available. Please choose another.");
  }
  const { serial, minutes } = await one(tx`
    select (select coalesce(max(serial_no), 0) + 1 from appointments where doctor_id = ${doctorId} and hospital_id = ${hospitalId}
              and (starts_at at time zone ${zone})::date = ${day}::date) as serial,
           (select consultation_minutes from doctors where id = ${doctorId}) as minutes`);
  try {
    return await tx.savepoint((inner) => save(inner as Tx, new Date(startsAt.getTime() + minutes * 60_000), serial)) as Row;
  } catch (ex) {
    if ((ex as { code?: string }).code === "23P01") throw new ApiError(409, "That time overlaps another appointment. Please choose another.");
    throw ex;
  }
}

export type Booking = { patientId: string; doctorId: string; hospitalId?: string | null; startsAt: Date; visitType?: string; source?: string; mode?: string };

/** A doctor can be booked at a hospital only when both are in public search. */
export async function book(tx: Tx, user: User, b: Booking): Promise<Row> {
  const { patientId, doctorId, startsAt, visitType = "Consultation", source = "web", mode = "clinic" } = b;
  if (mode === "video" && !config.videoEnabled) throw new ApiError(422, "Video appointments are not available yet.");
  if (mode === "phone" && !(await one(tx`select phone from patients where id::text = ${patientId}`))?.phone) throw new ApiError(422, "Add a phone number first, so the doctor can call.");
  const places = await tx`select h.id, h.online_booking from doctor_hospitals dh join doctors d on d.id = dh.doctor_id join hospitals h on h.id = dh.hospital_id
    where d.id::text = ${doctorId} and d.is_active and d.licence_checked_at is not null and dh.is_active and h.is_active and h.verified_at is not null
      ${b.hospitalId ? tx`and h.id::text = ${b.hospitalId}` : tx``}`;
  if (!places.length) throw new ApiError(409, "This doctor is not taking bookings here.");
  if (places.length > 1) throw new ApiError(422, "Choose the hospital for this visit.");
  const hospital = places[0];
  if (!hospital.online_booking && user.role === "patient") throw new ApiError(409, "This hospital takes appointments by phone. Please call the reception number.");
  const appt = await writeSlot(tx, doctorId, hospital.id, startsAt, (inner, end, serial) => one(inner`
    insert into appointments (patient_id, doctor_id, hospital_id, starts_at, ends_at, visit_type, serial_no, source, created_by, mode)
    values (${patientId}, ${doctorId}, ${hospital.id}, ${startsAt}, ${end}, ${visitType}, ${serial}, ${source}, ${user.id}, ${mode}) returning id, starts_at, serial_no, status, mode, hospital_id`));
  await audit(tx, user, "appointment.booked", "appointment", appt.id, { source });
  await notifyAbout(tx, appt.id, "appointment_confirmed");
  return appt;
}

export async function reschedule(tx: Tx, user: User, appt: Row, startsAt: Date): Promise<Row> {
  if (appt.status !== "confirmed") throw new ApiError(409, "Only confirmed appointments can be moved.");
  const moved = await writeSlot(tx, appt.doctor_id, appt.hospital_id, startsAt, (inner, end, serial) => one(inner`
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
  const day = clinicDay(appt.starts_at, await zoneOf(tx, appt.hospital_id));
  await tx`select pg_advisory_xact_lock(hashtextextended(${`${appt.doctor_id}:${day}`}, 0))`;
  const a = await one(tx`select status, cancelled_by, cancelled_at > now() - interval '10 minutes' as recent from appointments where id = ${appt.id} for update`);
  if (a.status !== "cancelled" || a.cancelled_by !== user.id || !a.recent) throw new ApiError(409, "This cancellation can no longer be undone.");
  if (!(await slots(tx, appt.doctor_id, appt.hospital_id, day)).some((t) => t.getTime() === appt.starts_at.getTime())) {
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

/** Marks a doctor as away, everywhere or at one hospital. Patients with a visit in that time are told, and that hospital's front desk gets a task. */
export async function addTimeOff(tx: Tx, user: User, doctorId: string, from: Date, to: Date, hospitalId: string | null = null): Promise<{ appointments_to_move: number }> {
  if (to <= from) throw new ApiError(422, "The end must be after the start.");
  if (to <= new Date()) throw new ApiError(422, "This time has already passed.");
  await tx`insert into doctor_time_off (doctor_id, hospital_id, starts_at, ends_at) values (${doctorId}, ${hospitalId}, ${from}, ${to})`;
  const clashes = await tx`select id, starts_at, hospital_id from appointments where doctor_id::text = ${doctorId} and status = 'confirmed' and starts_at < ${to} and ends_at > ${from}
    ${hospitalId ? tx`and hospital_id = ${hospitalId}` : tx``} order by starts_at`;
  for (const a of clashes) await notifyAbout(tx, a.id, "doctor_unavailable", `:${Math.floor(a.starts_at.getTime() / 1000)}`);
  if (clashes.length) {
    const { full_name } = await one(tx`select full_name from doctors where id::text = ${doctorId}`);
    for (const [hid, list] of Map.groupBy(clashes, (a) => a.hospital_id as string)) {
      const title = `Move ${list.length} appointment(s): ${full_name} is away from ${whenText(from, await zoneOf(tx, hid))}`;
      const task = await one(tx`insert into tasks (kind, title, hospital_id) values ('reschedule', ${title}, ${hid}) returning id`);
      await notifyStaff(tx, ["receptionist"], "staff_task", `task:${task.id}`, { title }, hid);
    }
  }
  await audit(tx, user, "doctor.time_off", "doctor", doctorId);
  return { appointments_to_move: clashes.length };
}
