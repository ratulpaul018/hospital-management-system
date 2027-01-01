import { Hono } from "hono";
import { z } from "zod";
import { config } from "../config.ts";
import { doctors, listed } from "../directory.ts";
import { one, setting } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint, parse } from "../http.ts";
import { provider } from "../llm.ts";
import { slots } from "../scheduling.ts";

export const publicInfo = new Hono();

endpoint(publicInfo, "GET", "/public/config", { access: "public" }, async ({ tx }) => ({
  timezone: config.timezone, policy_version: config.policyVersion, clinic: await setting(tx, "clinic"), hours: await setting(tx, "hours"),
  ai_enabled: await setting(tx, "ai_enabled"), ai_provider: provider(), demo: config.appEnv === "demo", video_enabled: config.videoEnabled,
}));

endpoint(publicInfo, "GET", "/public/health", { access: "public" }, async ({ tx }) => {
  await tx`select 1`;
  return { ok: true };
});

endpoint(publicInfo, "GET", "/public/specialties", { access: "public" }, ({ tx }) => tx`select * from specialties order by id`);

endpoint(publicInfo, "GET", "/public/services", { access: "public" }, ({ tx }) =>
  tx`select id, name, name_bn, description, price_bdt from services where is_active order by name`);

const Id = z.uuid().optional(), Number_ = z.coerce.number().int().positive().optional();
const Filters = z.object({ country: z.string().length(2).optional(), area: Number_, hospital: Id, specialty: Number_, q: z.string().max(80).optional() });

/** The filter lists: open countries, and the areas and hospitals that have something to show. */
endpoint(publicInfo, "GET", "/public/places", { access: "public" }, async ({ tx }) => ({
  countries: await tx`select code, name, currency, emergency_number from countries where is_open order by name`,
  areas: await tx`select distinct a.id, a.country_code, a.city, a.name from areas a join hospitals h on h.area_id = a.id
    where h.is_active and h.verified_at is not null order by a.city, a.name`,
  hospitals: await tx`select h.id, h.name, h.area_id, a.country_code from hospitals h join areas a on a.id = h.area_id join countries c on c.code = a.country_code
    where h.is_active and h.verified_at is not null and c.is_open order by h.name`,
}));

const hospitalRows = `select h.id, h.name, h.address, h.phone, h.timezone, h.online_booking, h.closed_days, h.opens, h.closes, a.id as area_id, a.name as area, a.city, c.code as country_code, c.name as country
  from hospitals h join areas a on a.id = h.area_id join countries c on c.code = a.country_code where h.is_active and h.verified_at is not null and c.is_open`;

endpoint(publicInfo, "GET", "/public/hospitals", { access: "public" }, async ({ tx, c }) => {
  const f = await parse(Filters, c.req.query()), like = `%${f.q ?? ""}%`;
  return await tx`select x.*, (select count(*) from doctor_hospitals dh join doctors d on d.id = dh.doctor_id join hospitals h on h.id = dh.hospital_id
        join areas a on a.id = h.area_id join countries c on c.code = a.country_code where dh.hospital_id = x.id and ${listed(tx)}) as doctors
    from (${tx.unsafe(hospitalRows)}) x where x.name ilike ${like} ${f.country ? tx`and x.country_code = ${f.country}` : tx``} ${f.area ? tx`and x.area_id = ${f.area}` : tx``}
    order by x.name limit 200`;
});

endpoint(publicInfo, "GET", "/public/hospitals/:id", { access: "public" }, async ({ tx, id }) => {
  const h = await one(tx`select * from (${tx.unsafe(hospitalRows)}) x where x.id::text = ${id}`);
  if (!h) throw new ApiError(404, "Hospital not found");
  return { ...h, doctors: await doctors(tx, { hospital: h.id }) };
});

endpoint(publicInfo, "GET", "/public/doctors", { access: "public" }, async ({ tx, c }) => doctors(tx, await parse(Filters, c.req.query())));

endpoint(publicInfo, "GET", "/public/doctors/:id", { access: "public" }, async ({ tx, id }) => {
  const [d] = await doctors(tx, { doctor: id });
  if (!d) throw new ApiError(404, "Doctor not found");
  return d;
});

const Range = z.object({ start: z.iso.date(), days: z.coerce.number().int().min(1).max(42).default(1), hospital: Id });
endpoint(publicInfo, "GET", "/public/doctors/:id/slots", { access: "public" }, async ({ tx, id, c }) => {
  const { start, days, hospital } = await parse(Range, c.req.query());
  const [d] = await doctors(tx, { doctor: id, hospital }, false);
  if (!d) throw new ApiError(404, "Doctor not found");
  if (d.places.length > 1) throw new ApiError(422, "Choose the hospital first.");
  return await slots(tx, d.id, d.places[0].hospital_id, start, days);
});
