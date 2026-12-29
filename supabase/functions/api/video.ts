/** Keeps Google Meet links in step with video appointments, through n8n. No patient data is sent. */
import { config } from "./config.ts";
import { sql, transaction } from "./db.ts";

const MEET = /^https:\/\/meet\.google\.com\/[a-z-]+$/;

/** Asks n8n to create, move or remove one calendar event. Safe to repeat: the event's id is made from the appointment's id. */
async function ask(action: "save" | "remove", id: string, starts: Date, ends: Date): Promise<string | null> {
  const r = await fetch(config.videoWebhookUrl, {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "Content-Type": "application/json", "X-HMS-Secret": config.n8nSecret },
    body: JSON.stringify({ action, event_id: `hms${id.replaceAll("-", "")}`, starts_at: starts.toISOString(), ends_at: ends.toISOString() }),
  }).catch(() => { throw new Error("n8n could not be reached"); }); // the original error contains the private address
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`n8n answered with error ${r.status}`);
  if (body?.ok !== true) throw new Error(String(body?.error ?? "The video steps in n8n did not finish").slice(0, 300));
  if (action === "save" && !MEET.test(body.link ?? "")) throw new Error("Google did not return a Meet link");
  return action === "save" ? body.link : null;
}

export async function syncVideoCalls(): Promise<void> {
  if (!config.videoEnabled) return;
  const due = await sql`select a.id, a.starts_at, a.ends_at, a.patient_id, a.status = 'confirmed' as wanted from appointments a left join video_calls v on v.appointment_id = a.id
    where a.mode = 'video' and a.ends_at > now() and coalesce(v.next_attempt_at, now()) <= now()
      and case when a.status = 'confirmed' then v.starts_at is distinct from a.starts_at else a.status in ('cancelled', 'no_show') and v.starts_at is not null end
    order by a.starts_at limit 5`;
  await Promise.all(due.map(async (a) => {
    let link: string | null = null, error: string | null = null;
    try {
      link = await ask(a.wanted ? "save" : "remove", a.id, a.starts_at, a.ends_at);
    } catch (ex) {
      error = (ex as Error).message;
    }
    await transaction(async (tx) => {
      if (error === null) {
        await tx`insert into video_calls (appointment_id, link, starts_at) values (${a.id}, ${link}, ${a.wanted ? a.starts_at : null})
          on conflict (appointment_id) do update set link = excluded.link, starts_at = excluded.starts_at, attempts = 0, next_attempt_at = now(), last_error = null`;
        return;
      }
      const [v] = await tx`insert into video_calls as v (appointment_id, attempts, next_attempt_at, last_error) values (${a.id}, 1, now() + interval '2 minutes', ${error})
        on conflict (appointment_id) do update set attempts = v.attempts + 1, last_error = excluded.last_error,
          next_attempt_at = now() + make_interval(mins => least(60, 2 ^ (v.attempts + 1))::int) returning attempts`;
      if (a.wanted && v.attempts === 3) { // a person can still arrange the visit another way
        await tx`insert into tasks (kind, title, patient_id, hospital_id) values ('video_link', 'No video link for an appointment yet. If it stays missing, call the patient by phone.', ${a.patient_id},
          (select hospital_id from appointments where id = ${a.id}))`;
      }
    });
  }));
}
