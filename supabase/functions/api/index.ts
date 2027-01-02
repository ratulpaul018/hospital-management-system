/** The clinic's API, running as one Supabase Edge Function at /functions/v1/api. */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { routePath } from "hono/route";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { config } from "./config.ts";
import { ApiError } from "./errors.ts";
import { dispatchSoon } from "./notify.ts";
import { admin } from "./routes/admin.ts";
import { appointments } from "./routes/appointments.ts";
import { automation } from "./routes/automation.ts";
import { care } from "./routes/care.ts";
import { clinical } from "./routes/clinical.ts";
import { comms } from "./routes/comms.ts";
import { hospitals } from "./routes/hospitals.ts";
import { knowledge } from "./routes/knowledge.ts";
import { me } from "./routes/me.ts";
import { patients } from "./routes/patients.ts";
import { publicInfo } from "./routes/public.ts";
import { site } from "./routes/site.ts";

const app = new Hono().basePath("/api");

app.use(cors({
  origin: config.siteUrls,
  allowMethods: ["GET", "POST", "PUT", "PATCH"],
  allowHeaders: ["authorization", "content-type", "x-conversation-token"],
  maxAge: 3600,
}));
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  dispatchSoon();
});

app.onError((ex, c) => {
  if (ex instanceof ApiError) return c.json({ detail: ex.message }, ex.status as ContentfulStatusCode);
  const code = String((ex as { code?: string }).code ?? "");
  if (code.startsWith("22") || code === "23503") return c.json({ detail: "One of the values is not valid." }, 422);
  // Database messages can contain patient data, so only the kind of error is logged.
  // The same short reference is shown to the person, so that a report can be matched with this line in the logs.
  const ref = crypto.randomUUID().slice(0, 8);
  console.error(ref, c.req.method, routePath(c), ex.name, code || (ex.stack ?? "").split("\n").slice(1, 4).join(" "));
  return c.json({ detail: "Something went wrong. Please try again.", ref }, 500);
});
app.notFound((c) => c.json({ detail: "Not found" }, 404));

for (const routes of [publicInfo, me, appointments, patients, clinical, care, comms, knowledge, hospitals, admin, automation, site]) app.route("/", routes);

Deno.serve(app.fetch);
