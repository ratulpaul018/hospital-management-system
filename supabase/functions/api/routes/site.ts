/** Version 9: the hospital directory, and messages sent from the website. */
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import { rateLimit } from "../auth.ts";
import { dec, enc } from "../crypto.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { FAQ } from "../faq.ts";
import { endpoint, parse } from "../http.ts";
import { notifyStaff } from "../notify.ts";
import { searchDirectory } from "../hospital_directory.ts";

export const site = new Hono();
const ADMIN = ["admin" as const];

site.get("/public/faq", (c) => c.json(FAQ));

const Search = z.object({ q: z.string().max(80).optional(), city: z.string().max(60).optional(), specialty: z.string().max(80).optional() });
endpoint(site, "GET", "/public/directory", { access: "public" }, async ({ tx, c }) => {
  const filters = await parse(Search, c.req.query());
  return {
    hospitals: await searchDirectory(tx, filters),
    cities: (await tx`select distinct city from directory_hospitals where is_active order by city`).map((x) => x.city),
    specialties: (await tx`select distinct d.specialty from directory_doctors d join directory_hospitals h on h.id = d.hospital_id and h.is_active where d.is_active order by 1`).map((x) => x.specialty),
  };
});

const Message = z.object({
  kind: z.enum(["feedback", "contact", "correction", "data_request"]),
  name: z.string().trim().max(120).default(""), email: z.union([z.literal(""), z.email().max(200)]).default(""),
  rating: z.number().int().min(1).max(5).nullish(), about: z.string().max(200).default(""), text: z.string().trim().min(3).max(2000),
});
endpoint(site, "POST", "/public/messages", {
  access: "optional", body: Message, status: 201,
  limit: ({ ip }) => rateLimit("site-message", ip, ip === "unknown" ? 100 : 5, 3600),
}, async ({ tx, visitor, body: b }) => {
  if (b.kind !== "feedback" && !b.email && !visitor) throw new ApiError(422, "Give an email address so that we can reply.");
  const m = await one(tx`insert into site_messages (kind, name, email, rating, about, body_enc, user_id)
    values (${b.kind}, ${b.name || visitor?.full_name || ""}, ${b.email || visitor?.email || ""}, ${b.rating ?? null}, ${b.about}, ${await enc(b.text)}, ${visitor?.id ?? null}) returning id`);
  await notifyStaff(tx, ["admin"], "site_message", `site:${m.id}`, { kind: b.kind.replace("_", " ") });
  await audit(tx, visitor, "site_message.received", "site_message", m.id, { kind: b.kind });
  return { ok: true };
});

endpoint(site, "GET", "/admin/site-messages", { access: ADMIN }, async ({ tx }) => {
  const list = await tx`select * from site_messages order by (status = 'new') desc, id desc limit 200`;
  return await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, text: await dec(body_enc) })));
});
endpoint(site, "POST", "/admin/site-messages/:id/done", { access: ADMIN }, async ({ tx, user, id }) => {
  const r = await tx`update site_messages set status = 'done' where id::text = ${id}`;
  if (!r.count) throw new ApiError(404, "Message not found");
  await audit(tx, user, "site_message.closed", "site_message", id);
  return { ok: true };
});

// ---------- directory upkeep ----------
const url = z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(300)]);
const Hospital = z.object({
  name: z.string().trim().min(2).max(120), city: z.string().trim().min(2).max(60), address: z.string().max(300).default(""), phone: z.string().trim().min(3).max(60),
  website: url.default(""), source_name: z.string().trim().min(2).max(200), source_url: url.default(""), is_active: z.boolean().default(true),
});
const Doctor = z.object({
  hospital_id: z.uuid(), name: z.string().trim().min(2).max(120), specialty: z.string().trim().min(2).max(80), qualifications: z.string().max(300).default(""),
  chamber_times: z.string().max(200).default(""), phone: z.string().max(60).default(""), permission_by: z.string().trim().min(2, "Write who gave permission.").max(200),
  permission_on: z.iso.date(), is_active: z.boolean().default(true),
});

endpoint(site, "GET", "/admin/directory", { access: ADMIN }, async ({ tx }) => ({
  hospitals: await tx`select * from directory_hospitals order by name`,
  doctors: await tx`select * from directory_doctors order by name`,
}));

async function save(tx: Tx, table: "directory_hospitals" | "directory_doctors", values: Row, id: string): Promise<Row> {
  const row = id
    ? await one(tx`update ${tx(table)} set ${tx(values)}, checked_on = current_date where id::text = ${id} returning id`)
    : await one(tx`insert into ${tx(table)} ${tx(values)} returning id`);
  if (!row) throw new ApiError(404, "Entry not found");
  return row;
}
const taken = (ex: unknown) => { throw (ex as { code?: string }).code === "23505" ? new ApiError(409, "A hospital with this name is already listed.") : ex; };
for (const [path, table, schema] of [["hospitals", "directory_hospitals", Hospital], ["doctors", "directory_doctors", Doctor]] as const) {
  endpoint(site, "POST", `/admin/directory/${path}`, { access: ADMIN, body: schema as z.ZodType<Row>, status: 201 }, async ({ tx, user, body }) => {
    const row = await save(tx, table, body, "").catch(taken);
    await audit(tx, user, "directory.saved", table, row.id);
    return row;
  });
  endpoint(site, "PUT", `/admin/directory/${path}/:id`, { access: ADMIN, body: schema as z.ZodType<Row> }, async ({ tx, user, id, body }) => {
    const row = await save(tx, table, body, id).catch(taken);
    await audit(tx, user, "directory.saved", table, row.id);
    return row;
  });
}
