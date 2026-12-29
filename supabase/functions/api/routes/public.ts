import { Hono } from "hono";
import { z } from "zod";
import { config } from "../config.ts";
import { one, setting, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { provider } from "../llm.ts";
import { clinicHours, nextFreeWeek, slots } from "../scheduling.ts";

export const publicInfo = new Hono();

endpoint(publicInfo, "GET", "/public/config", { access: "public" }, async ({ tx }) => ({
  timezone: config.timezone, policy_version: config.policyVersion, clinic: await setting(tx, "clinic"), hours: await clinicHours(tx),
  ai_enabled: await setting(tx, "ai_enabled"), ai_provider: provider(), demo: config.appEnv === "demo", video_enabled: config.videoEnabled,
}));

endpoint(publicInfo, "GET", "/public/health", { access: "public" }, async ({ tx }) => {
  await tx`select 1`;
  return { ok: true };
});

endpoint(publicInfo, "GET", "/public/specialties", { access: "public" }, ({ tx }) => tx`select * from specialties order by id`);

endpoint(publicInfo, "GET", "/public/services", { access: "public" }, ({ tx }) =>
  tx`select id, name, name_bn, description, price_bdt from services where is_active order by name`);

const directory = (tx: Tx, id: string | null) => tx`
  select d.id, d.full_name, d.title, d.qualifications, d.bio, d.consultation_minutes, d.fee_bdt, d.specialty_id,
    s.name as specialty, s.name_bn as specialty_bn, round(avg(r.rating), 1)::float as rating, count(r.rating) as reviews
  from doctors d join specialties s on s.id = d.specialty_id left join reviews r on r.doctor_id = d.id
  where d.is_active ${id === null ? tx`` : tx`and d.id::text = ${id}`} group by d.id, s.id order by d.full_name`;
const nextAvailable = async (tx: Tx, id: string) => (await nextFreeWeek(tx, id))[0] ?? null;

endpoint(publicInfo, "GET", "/public/doctors", { access: "public" }, async ({ tx }) => {
  const doctors = await directory(tx, null);
  const hours = await tx`select doctor_id, weekday, start_time, end_time from doctor_schedules order by weekday, start_time`;
  return await Promise.all(doctors.map(async (d) => ({ ...d, next_available: await nextAvailable(tx, d.id), schedule: hours.filter((h) => h.doctor_id === d.id) })));
});

endpoint(publicInfo, "GET", "/public/doctors/:id", { access: "public" }, async ({ tx, id }) => {
  const d = await one(directory(tx, id));
  if (!d) throw new ApiError(404, "Doctor not found");
  return {
    ...d, next_available: await nextAvailable(tx, d.id),
    schedule: await tx`select weekday, start_time, end_time from doctor_schedules where doctor_id = ${d.id} order by weekday, start_time`,
  };
});

const Range = z.object({ start: z.iso.date(), days: z.coerce.number().int().min(1).max(42).default(1) });
endpoint(publicInfo, "GET", "/public/doctors/:id/slots", { access: "public" }, async ({ tx, id, c }) => {
  const { start, days } = await parse(Range, c.req.query());
  if (!await one(tx`select 1 from doctors where id::text = ${id} and is_active`)) throw new ApiError(404, "Doctor not found");
  return await slots(tx, id, start, days);
});
