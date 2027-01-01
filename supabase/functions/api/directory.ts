/** The public directory: which doctors sit where. Only checked doctors at verified hospitals appear. */
import { type Row, type Tx } from "./db.ts";
import { nextFreeWeek } from "./scheduling.ts";

export type Search = { country?: string; area?: number; hospital?: string; specialty?: number; q?: string; doctor?: string };

/** SQL condition for a place (aliases d, dh, h, c) that patients may find and book. */
export const listed = (tx: Tx) => tx`d.is_active and d.licence_checked_at is not null and dh.is_active and h.is_active and h.verified_at is not null and c.is_open`;

/** One row for each doctor and hospital. */
export const places = (tx: Tx, s: Search = {}) => tx`
  select d.id as doctor_id, h.id as hospital_id, h.name as hospital, h.address, a.id as area_id, a.name as area, a.city, c.name as country, c.code as country_code, c.currency,
    h.timezone, h.online_booking, h.closed_days, dh.fee, coalesce(nullif(dh.reception_phone, ''), h.phone) as reception_phone
  from doctor_hospitals dh join doctors d on d.id = dh.doctor_id join hospitals h on h.id = dh.hospital_id
    join areas a on a.id = h.area_id join countries c on c.code = a.country_code
  where ${listed(tx)} ${s.doctor ? tx`and d.id::text = ${s.doctor}` : tx``} ${s.country ? tx`and c.code = ${s.country}` : tx``} ${s.area ? tx`and a.id = ${s.area}` : tx``}
    ${s.hospital ? tx`and h.id::text = ${s.hospital}` : tx``}
  order by h.name`;

/** Doctors matching the filters, each with every listed place inside those filters. */
export async function doctors(tx: Tx, s: Search = {}, times = true): Promise<Row[]> {
  const at = await places(tx, s);
  if (!at.length) return [];
  const ids = [...new Set(at.map((p) => p.doctor_id as string))];
  const like = `%${s.q ?? ""}%`;
  const list = await tx`
    select d.id, d.full_name, d.full_name_bn, d.title, d.qualifications, d.bio, d.consultation_minutes, d.specialty_id, sp.name as specialty, sp.name_bn as specialty_bn,
      case when d.show_phone then nullif(d.phone, '') end as phone, d.licence_checked_at, round(avg(r.rating), 1)::float as rating, count(r.rating) as reviews
    from doctors d join specialties sp on sp.id = d.specialty_id left join reviews r on r.doctor_id = d.id
    where d.id = any(${ids}) ${s.specialty ? tx`and d.specialty_id = ${s.specialty}` : tx``}
      ${s.q ? tx`and (d.full_name ilike ${like} or d.full_name_bn ilike ${like} or sp.name ilike ${like} or sp.name_bn ilike ${like} or d.title ilike ${like}
        or d.id in (select x.doctor_id from doctor_hospitals x join hospitals y on y.id = x.hospital_id where y.name ilike ${like}))` : tx``}
    group by d.id, sp.id order by d.full_name`;
  const hours = await tx`select doctor_id, hospital_id, weekday, start_time, end_time from doctor_schedules where doctor_id = any(${ids}) order by weekday, start_time`;
  const out: Row[] = [];
  for (const d of list) {
    const mine: Row[] = [];
    for (const { doctor_id, closed_days, ...p } of at.filter((x) => x.doctor_id === d.id)) {
      mine.push({
        ...p,
        schedule: hours.filter((h) => h.doctor_id === doctor_id && h.hospital_id === p.hospital_id && !closed_days.includes(h.weekday)).map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time })),
        next_available: times ? (await nextFreeWeek(tx, d.id, p.hospital_id, p.timezone))[0] ?? null : null,
      });
    }
    const next = mine.map((p) => p.next_available).filter(Boolean).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    out.push({ ...d, next_available: next, places: mine });
  }
  return out;
}
