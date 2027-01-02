/** Endpoints called by machines: n8n (shared secret) and Supabase Cron. */
import { Hono } from "hono";
import { z } from "zod";
import { config } from "../config.ts";
import { one, setting, sql, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { endpoint } from "../http.ts";
import { runJobs } from "../jobs.ts";
import { recordResult, sameSecret } from "../notify.ts";

export const automation = new Hono();

/** Supabase Cron calls this every minute with the secret that migration 0003 generated inside the database. */
automation.post("/jobs/run", async (c) => {
  const row = await one(sql`select secret from private.scheduler`);
  if (!sameSecret(c.req.header("x-scheduler-secret"), row?.secret ?? "")) throw new ApiError(401, "Bad secret");
  const result = await runJobs();
  return c.json(result, Object.values(result).includes("failed") ? 500 : 200);
});

const Result = z.object({ event_id: z.string(), status: z.enum(["delivered", "failed"]), error: z.string().max(5000).nullish() });
endpoint(automation, "POST", "/automation/n8n/callback", { access: "n8n", body: Result }, async ({ tx, body: b }) =>
  ({ recorded: await recordResult(tx, b.event_id, b.status === "delivered", b.error ?? null) }));

/** Counts only. No patient data leaves through these endpoints. */
async function summary(tx: Tx) {
  const today = tx`(now() at time zone ${config.timezone})::date`, visitDay = tx`(starts_at at time zone ${config.timezone})::date`;
  const counts = await one(tx`select (select count(*) from appointments where ${visitDay} = ${today} and status <> 'cancelled') as visits_today,
    (select count(*) from appointments where ${visitDay} = ${today} - 1 and status = 'completed') as completed_yesterday,
    (select count(*) from escalations where status = 'open') as open_cases,
    (select count(*) from escalations where status = 'open' and (level > 1 or sla_due_at < now())) as overdue_cases,
    coalesce((select last_run > now() - interval '5 minutes' from private.scheduler), false) as scheduler_running,
    (select count(*) from tasks where status = 'open') as open_tasks,
    (select count(*) from outbox_events where status = 'dead') as undelivered,
    (select count(*) from outbox_events where status = 'dead' and created_at > now() - interval '1 day') as undelivered_today,
    (select count(*) from kb_documents where status = 'approved' and expires_at < current_date + 14) as documents_expiring,
    (select count(*) from site_messages where status = 'new') as website_messages,
    (select count(*) from access_requests where status = 'pending') as signups_waiting,
    (pg_database_size(current_database()) / 1048576)::int as database_mb`);
  const admins = await tx`select email from users where role = 'admin' and is_active`;
  return { ...counts, admin_emails: admins.map((x) => x.email).join(","), clinic: (await setting(tx, "clinic"))?.name ?? "Clinic" };
}
endpoint(automation, "GET", "/automation/n8n/summary", { access: "n8n" }, ({ tx }) => summary(tx));

// ---------- the same calls, at the addresses the n8n Cloud workflows use ----------
endpoint(automation, "POST", "/notifications/callback", { access: "n8n", body: z.object({ notification_id: z.string(), status: z.enum(["delivered", "failed"]) }) }, async ({ tx, body: b }) =>
  ({ recorded: await recordResult(tx, b.notification_id, b.status === "delivered", null) }));

endpoint(automation, "GET", "/notifications/undelivered-summary", { access: "n8n" }, async ({ tx }) => {
  const s = await summary(tx);
  return { count: s.undelivered_today, admin_emails: s.admin_emails };
});

endpoint(automation, "GET", "/metrics/daily-summary", { access: "n8n" }, async ({ tx }) => {
  const s = await summary(tx);
  return { appointments_total: s.visits_today, completed_visits: s.completed_yesterday, escalations: s.open_cases, undelivered: s.undelivered, admin_emails: s.admin_emails };
});
