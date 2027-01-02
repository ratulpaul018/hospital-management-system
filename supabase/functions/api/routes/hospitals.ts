/** Hospitals and the doctors who sit there. An administrator manages every hospital; a manager manages their own. */
import { type Context, Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { User } from "../auth.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { addTimeOff } from "../scheduling.ts";

export const hospitals = new Hono();
const ADMIN = ["admin" as const];
const STAFF = ["admin" as const, "receptionist" as const, "nurse" as const];
export const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Enter a time such as 09:00");
const Phone = z.string().trim().max(40).regex(/^[0-9+() -]*(\(demo\))?$/, "Use digits only").default(""); // demo numbers carry the word "(demo)"

function mayManage(user: User, hospitalId: string): void {
  if (user.role !== "admin" && !(user.is_manager && user.hospital_id === hospitalId)) throw new ApiError(403, "Only this hospital's manager or an administrator can do this.");
}
async function hospital(tx: Tx, user: User, id: string): Promise<Row> {
  mayManage(user, id);
  const h = await one(tx`select h.*, a.country_code from hospitals h join areas a on a.id = h.area_id where h.id::text = ${id}`);
  if (!h) throw new ApiError(404, "Hospital not found");
  return h;
}

// ---------- countries and areas ----------
endpoint(hospitals, "GET", "/manage/places", { access: STAFF }, async ({ tx }) => ({
  countries: await tx`select * from countries order by is_open desc, name`,
  areas: await tx`select * from areas order by city, name`,
}));

endpoint(hospitals, "POST", "/admin/countries/:id", { access: ADMIN, body: z.object({ is_open: z.boolean() }) }, async ({ tx, user, id, body }) => {
  const r = await tx`update countries set is_open = ${body.is_open} where code = ${id}`;
  if (!r.count) throw new ApiError(404, "Country not found");
  await audit(tx, user, body.is_open ? "country.opened" : "country.closed", "country", id);
  return { ok: true };
});

const Area = z.object({ country_code: z.string().length(2), city: z.string().trim().min(2).max(80), name: z.string().trim().min(2).max(80) });
endpoint(hospitals, "POST", "/admin/areas", { access: ADMIN, body: Area, status: 201 }, async ({ tx, user, body: b }) => {
  if (!await one(tx`select 1 from countries where code = ${b.country_code}`)) throw new ApiError(422, "Choose a country.");
  const a = await one(tx`insert into areas (country_code, city, name) values (${b.country_code}, ${b.city}, ${b.name})
    on conflict (country_code, city, name) do update set name = excluded.name returning *`);
  await audit(tx, user, "area.saved", "area", String(a.id));
  return a;
});

// ---------- hospitals ----------
endpoint(hospitals, "GET", "/manage/hospitals", { access: STAFF }, ({ tx, user }) => {
  if (user.role !== "admin" && !user.is_manager) throw new ApiError(403, "Your role does not allow this action.");
  return tx`select h.*, a.name as area, a.city, a.country_code, c.name as country, c.currency, c.is_open,
      (select count(*) from doctor_hospitals dh where dh.hospital_id = h.id and dh.is_active) as doctors,
      (select count(*) from hospital_members m where m.hospital_id = h.id) as staff
    from hospitals h join areas a on a.id = h.area_id join countries c on c.code = a.country_code
    ${user.role === "admin" ? tx`` : tx`where h.id = ${user.hospital_id}`} order by (h.verified_at is null) desc, h.name`;
});

export const ClosedDays = z.array(z.number().int().min(0).max(6)).max(6, "A hospital must open on at least one day.").transform((d) => [...new Set(d)].sort());
/** One hospital with its numbers for today and the people who work there. Names and roles only: no email, no patient data. */
endpoint(hospitals, "GET", "/manage/hospitals/:id", { access: STAFF }, async ({ tx, user, id }) => {
  const own = await hospital(tx, user, id), today = tx`(now() at time zone h.timezone)::date`, day = tx`(x.starts_at at time zone h.timezone)::date`;
  const h = await one(tx`select h.id, h.name, h.address, h.phone, h.timezone, h.closed_days, h.opens, h.closes, h.online_booking, h.is_active, h.verified_at,
      a.name as area, a.city, c.name as country, c.currency, to_char(${today}, 'YYYY-MM-DD') as today,
      (select count(*) from doctor_hospitals dh join doctors d on d.id = dh.doctor_id where dh.hospital_id = h.id and dh.is_active and d.is_active) as doctors,
      (select count(*) from appointments x where x.hospital_id = h.id and x.status <> 'cancelled' and ${day} = ${today}) as visits_today,
      (select count(*) from appointments x where x.hospital_id = h.id and x.status = 'confirmed' and ${day} = ${today}) as waiting_today,
      (select count(*) from appointments x where x.hospital_id = h.id and x.status = 'confirmed' and ${day} > ${today} and ${day} <= ${today} + 7) as visits_week
    from hospitals h join areas a on a.id = h.area_id join countries c on c.code = a.country_code where h.id = ${own.id}`);
  const staff = await tx`select u.id, coalesce(nullif(u.full_name, ''), split_part(u.email, '@', 1)) as name, u.role, u.is_active, m.is_manager
    from hospital_members m join users u on u.id = m.user_id where m.hospital_id = ${own.id} order by m.is_manager desc, name`;
  return { ...h, staff };
});

const Day = z.object({ day: z.iso.date() });
/** The visits of one day at this hospital, for the schedule only: nothing clinical. */
endpoint(hospitals, "GET", "/manage/hospitals/:id/appointments", { access: STAFF }, async ({ tx, user, id, c }) => {
  const h = await hospital(tx, user, id), { day } = await parse(Day, c.req.query());
  return await tx`select x.id, x.patient_id, x.starts_at, x.serial_no, x.status, p.full_name as patient, d.full_name as doctor
    from appointments x join patients p on p.id = x.patient_id join doctors d on d.id = x.doctor_id
    where x.hospital_id = ${h.id} and (x.starts_at at time zone ${h.timezone})::date = ${day}::date order by x.starts_at, d.full_name limit 500`;
});

const Hospital = z.object({
  name: z.string().trim().min(2).max(120), area_id: z.number().int(), address: z.string().trim().max(300).default(""), phone: Phone,
  timezone: z.string().max(60).optional(), closed_days: ClosedDays.default([]),
  // Not sent: unchanged. Null: the clinic's usual hours.
  opens: Time.nullish(), closes: Time.nullish(),
  online_booking: z.boolean().default(true), is_active: z.boolean().default(true),
});
async function values(tx: Tx, b: z.output<typeof Hospital>) {
  const area = await one(tx`select c.timezone from areas a join countries c on c.code = a.country_code where a.id = ${b.area_id}`);
  if (!area) throw new ApiError(422, "Choose an area.");
  const timezone = b.timezone || area.timezone;
  if (!await one(tx`select 1 from pg_timezone_names where name = ${timezone}`)) throw new ApiError(422, "Choose a time zone such as Asia/Dhaka.");
  const { opens, closes, ...rest } = b;
  if (!opens !== !closes) throw new ApiError(422, "Give both an opening and a closing time, or leave both empty.");
  if (opens && closes && opens >= closes) throw new ApiError(422, "Closing time must be after opening time.");
  return { ...rest, timezone, ...(opens !== undefined && closes !== undefined && { opens, closes }) };
}
const taken = (ex: unknown) => (ex as { code?: string }).code === "23505" ? new ApiError(409, "A hospital with this name is already in this area.") : ex;

endpoint(hospitals, "POST", "/admin/hospitals", { access: ADMIN, body: Hospital, status: 201 }, async ({ tx, user, body }) => {
  const v = await values(tx, body);
  const h = await one(tx`insert into hospitals ${tx(v)} returning id`.catch((ex) => { throw taken(ex); }));
  await audit(tx, user, "hospital.created", "hospital", h.id);
  return h;
});

endpoint(hospitals, "PUT", "/manage/hospitals/:id", { access: STAFF, body: Hospital }, async ({ tx, user, id, body }) => {
  const old = await hospital(tx, user, id), v = await values(tx, body);
  // A manager who renames or moves a hospital sends it back to be verified.
  const changed = old.name !== v.name || old.area_id !== v.area_id;
  await tx`update hospitals set ${tx(v)} ${changed && user.role !== "admin" ? tx`, verified_at = null, verified_by = null` : tx``} where id = ${old.id}`.catch((ex) => { throw taken(ex); });
  await audit(tx, user, "hospital.saved", "hospital", old.id);
  return { ok: true };
});

endpoint(hospitals, "POST", "/admin/hospitals/:id/verify", { access: ADMIN, body: z.object({ verified: z.boolean() }) }, async ({ tx, user, id, body }) => {
  const h = await hospital(tx, user, id);
  if (body.verified && !await one(tx`select 1 from countries where code = ${h.country_code} and is_open`)) throw new ApiError(409, "Open this country first. Each country needs its own legal check.");
  await tx`update hospitals set verified_at = ${body.verified ? new Date() : null}, verified_by = ${body.verified ? user.id : null} where id = ${h.id}`;
  await audit(tx, user, body.verified ? "hospital.verified" : "hospital.unverified", "hospital", h.id);
  return { ok: true };
});

// ---------- the doctors of one hospital ----------
/** A manager may edit the profile of a doctor who has no login of their own and sits nowhere else. */
const editable = async (tx: Tx, user: User, doctorId: string) => user.role === "admin" || !!await one(tx`select 1 from doctors d where d.id::text = ${doctorId} and d.user_id is null
  and not exists (select 1 from doctor_hospitals x where x.doctor_id = d.id and x.hospital_id <> ${user.hospital_id}::uuid)`);

endpoint(hospitals, "GET", "/manage/hospitals/:id/doctors", { access: STAFF }, async ({ tx, user, id }) => {
  const h = await hospital(tx, user, id);
  const list = await tx`select d.id, d.full_name, d.title, d.specialty_id, s.name as specialty, d.qualifications, d.bio, d.consultation_minutes, d.phone, d.show_phone,
      d.licence_number, d.licence_country, d.licence_checked_at, d.user_id is not null as has_login, d.is_active as doctor_active, dh.fee, dh.reception_phone, dh.is_active,
      coalesce((select jsonb_agg(jsonb_build_object('weekday', x.weekday, 'start_time', x.start_time, 'end_time', x.end_time) order by x.weekday, x.start_time)
        from doctor_schedules x where x.doctor_id = d.id and x.hospital_id = dh.hospital_id), '[]') as schedule
    from doctor_hospitals dh join doctors d on d.id = dh.doctor_id join specialties s on s.id = d.specialty_id where dh.hospital_id = ${h.id} order by d.full_name`;
  return await Promise.all(list.map(async (d) => ({ ...d, editable: await editable(tx, user, d.id) })));
});

/** To add a doctor who is already on the system, by name or licence number. */
endpoint(hospitals, "GET", "/manage/doctor-search", { access: STAFF }, async ({ tx, user, c }) => {
  if (user.role !== "admin" && !user.is_manager) throw new ApiError(403, "Your role does not allow this action.");
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < 3) return [];
  return await tx`select d.id, d.full_name, s.name as specialty, d.licence_checked_at is not null as checked,
      (select string_agg(h.name, ', ') from doctor_hospitals x join hospitals h on h.id = x.hospital_id where x.doctor_id = d.id and x.is_active) as hospitals
    from doctors d join specialties s on s.id = d.specialty_id where d.is_active and (d.full_name ilike ${`%${q}%`} or lower(d.licence_number) = lower(${q})) order by d.full_name limit 20`;
});

const Place = z.object({
  fee: z.number().min(0).max(10_000_000).nullish(), reception_phone: Phone, is_active: z.boolean().default(true),
  schedule: z.array(z.object({ weekday: z.number().int().min(0).max(6), start_time: Time, end_time: Time })).max(30).default([]),
});
async function savePlace(tx: Tx, user: User, h: Row, doctorId: string, b: z.output<typeof Place>): Promise<void> {
  const short = (t: string) => t.slice(0, 5);
  if (b.schedule.some((s) => short(s.end_time) <= short(s.start_time))) throw new ApiError(422, "Each shift must end after it starts.");
  if (b.schedule.some((s) => h.closed_days.includes(s.weekday))) throw new ApiError(422, "A shift is on a day when the hospital is closed. Remove it, or change the closed days first.");
  // Nobody can sit in two places at once. Times are compared on the same clock.
  const elsewhere = await tx`select s.weekday, s.start_time, s.end_time, x.name from doctor_schedules s join hospitals x on x.id = s.hospital_id
    where s.doctor_id::text = ${doctorId} and s.hospital_id <> ${h.id} and x.timezone = ${h.timezone}`;
  const clash = b.schedule.flatMap((s) => elsewhere.filter((o) => o.weekday === s.weekday && short(s.start_time) < short(o.end_time) && short(o.start_time) < short(s.end_time)))[0];
  if (clash) throw new ApiError(422, `This doctor already sits at ${clash.name} at that time.`);
  await tx`insert into doctor_hospitals (doctor_id, hospital_id, fee, reception_phone, is_active) values (${doctorId}, ${h.id}, ${b.fee ?? null}, ${b.reception_phone}, ${b.is_active})
    on conflict (doctor_id, hospital_id) do update set fee = excluded.fee, reception_phone = excluded.reception_phone, is_active = excluded.is_active`;
  await tx`delete from doctor_schedules where doctor_id::text = ${doctorId} and hospital_id = ${h.id}`;
  if (b.schedule.length) await tx`insert into doctor_schedules ${tx(b.schedule.map((s) => ({ doctor_id: doctorId, hospital_id: h.id, ...s })))}`;
  await audit(tx, user, "doctor.place_saved", "doctor", doctorId, { hospital: h.id });
}

export const Profile = z.object({
  full_name: z.string().trim().min(3).max(120), title: z.string().trim().min(2).max(120), specialty_id: z.number().int(),
  qualifications: z.string().max(300).default(""), bio: z.string().max(2000).default(""), consultation_minutes: z.number().int().min(5).max(180).default(20),
  phone: Phone, show_phone: z.boolean().default(false), licence_number: z.string().trim().max(60).default(""), licence_country: z.string().length(2).nullish(),
});
/** Creates or updates a doctor's profile. A new licence number has to be checked again. */
export async function saveProfile(tx: Tx, b: z.output<typeof Profile> & { is_active?: boolean; user_id?: string | null }, id: string | null): Promise<Row> {
  const v = { ...b, licence_country: b.licence_country ?? null };
  if (v.licence_country && !await one(tx`select 1 from countries where code = ${v.licence_country}`)) throw new ApiError(422, "Choose the country of the licence.");
  if (!id) return await one(tx`insert into doctors ${tx(v)} returning id`);
  const old = await one(tx`select licence_number, licence_country from doctors where id::text = ${id} for update`);
  if (!old) throw new ApiError(404, "Doctor not found");
  const changed = old.licence_number !== v.licence_number || old.licence_country !== v.licence_country;
  return await one(tx`update doctors set ${tx(v)} ${changed ? tx`, licence_checked_at = null, licence_checked_by = null` : tx``} where id::text = ${id} returning id`);
}

const NewDoctor = Profile.extend(Place.shape);
endpoint(hospitals, "POST", "/manage/hospitals/:id/doctors", { access: STAFF, body: NewDoctor, status: 201 }, async ({ tx, user, id, body }) => {
  const h = await hospital(tx, user, id);
  const { fee, reception_phone, is_active, schedule, ...profile } = body;
  if (profile.licence_number && await one(tx`select 1 from doctors where lower(licence_number) = lower(${profile.licence_number}) and licence_country is not distinct from ${profile.licence_country ?? null}`)) {
    throw new ApiError(409, "A doctor with this licence number is already on the system. Search for them and add them instead.");
  }
  const d = await saveProfile(tx, profile, null);
  await savePlace(tx, user, h, d.id, { fee, reception_phone, is_active, schedule });
  await audit(tx, user, "doctor.created", "doctor", d.id, { hospital: h.id });
  return d;
});

const doctorParam = async (tx: Tx, c: Context): Promise<string> => {
  const d = await one(tx`select id from doctors where id::text = ${c.req.param("doctor") ?? ""}`);
  if (!d) throw new ApiError(404, "Doctor not found");
  return d.id;
};

endpoint(hospitals, "PUT", "/manage/hospitals/:id/doctors/:doctor", { access: STAFF, body: Place }, async ({ tx, user, id, body, c }) => {
  const h = await hospital(tx, user, id);
  await savePlace(tx, user, h, await doctorParam(tx, c), body);
  return { ok: true };
});

endpoint(hospitals, "PUT", "/manage/hospitals/:id/doctors/:doctor/profile", { access: STAFF, body: Profile }, async ({ tx, user, id, body, c }) => {
  const h = await hospital(tx, user, id), doctorId = await doctorParam(tx, c);
  if (!await one(tx`select 1 from doctor_hospitals where doctor_id = ${doctorId} and hospital_id = ${h.id}`)) throw new ApiError(404, "This doctor is not at your hospital.");
  if (!await editable(tx, user, doctorId)) throw new ApiError(403, "This doctor keeps their own profile, or sits at other hospitals too. Ask an administrator.");
  await saveProfile(tx, body, doctorId);
  await audit(tx, user, "doctor.saved", "doctor", doctorId);
  return { ok: true };
});

const Away = z.object({ starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }) });
/** Away from this hospital only. */
endpoint(hospitals, "POST", "/manage/hospitals/:id/doctors/:doctor/time-off", { access: STAFF, body: Away, status: 201 }, async ({ tx, user, id, body, c }) => {
  if (user.role !== "admin" && user.hospital_id !== id) throw new ApiError(403, "This is another hospital.");
  const doctorId = await doctorParam(tx, c);
  if (!await one(tx`select 1 from doctor_hospitals where doctor_id = ${doctorId} and hospital_id::text = ${id}`)) throw new ApiError(404, "This doctor is not at this hospital.");
  return await addTimeOff(tx, user, doctorId, new Date(body.starts_at), new Date(body.ends_at), id);
});
