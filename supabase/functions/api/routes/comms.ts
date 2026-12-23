/** Patient-clinic messages, the AI assistant, escalations, tasks and live chat takeover. */
import { Hono } from "hono";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { emergencyNumber, menu, openCase, respond, say } from "../agents.ts";
import { audit } from "../audit.ts";
import { patientAccess, rateLimit, type User } from "../auth.ts";
import { dec, decJson, enc } from "../crypto.ts";
import { one, type Row, type Tx } from "../db.ts";
import { ApiError } from "../errors.ts";
import { type Call, endpoint, parse } from "../http.ts";
import { provider } from "../llm.ts";
import { consent, sameSecret } from "../notify.ts";
import { check } from "../safety.ts";

export const comms = new Hono();
const Text = z.object({ text: z.string().min(1).max(2000) });

// ---------- secure messages ----------
async function threadAccess(tx: Tx, user: User, patientId: string): Promise<void> {
  if (user.role === "admin" || user.role === "auditor") throw new ApiError(403, "Your role does not allow this action.");
  await patientAccess(tx, user, patientId, false);
}

endpoint(comms, "GET", "/messages", { access: ["doctor", "nurse", "receptionist"] }, ({ tx, user }) =>
  tx`select p.id as patient_id, p.full_name, max(m.created_at) as last_at, count(*) filter (where m.from_patient and m.read_at is null) as unread
    from messages m join patients p on p.id = m.patient_id
    ${user.role === "doctor" ? tx`where exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = ${user.doctor_id})` : tx``}
    group by p.id order by last_at desc limit 100`);

endpoint(comms, "GET", "/messages/:id", { access: "signed-in" }, async ({ tx, user, id }) => {
  await threadAccess(tx, user, id);
  await tx`update messages set read_at = now() where patient_id::text = ${id} and read_at is null and from_patient = ${user.role !== "patient"}`;
  const list = await tx`select m.id, m.from_patient, m.body_enc, m.created_at, u.full_name as sender, u.role
    from messages m join users u on u.id = m.sender_id where m.patient_id::text = ${id} order by m.id limit 500`;
  return await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, body: await dec(body_enc) })));
});

endpoint(comms, "POST", "/messages/:id", { access: "signed-in", body: Text, status: 201, limit: ({ user }) => rateLimit("msg", user!.id, 30, 60) }, async ({ tx, user, id, body }) => {
  await threadAccess(tx, user, id);
  if (!await one(tx`select 1 from patients where id::text = ${id}`)) throw new ApiError(404, "Patient not found");
  const m = await one(tx`insert into messages (patient_id, sender_id, from_patient, body_enc) values (${id}, ${user.id}, ${user.role === "patient"}, ${await enc(body.text)}) returning id`);
  let warning: string | null = null;
  const v = check(body.text);
  if (user.role === "patient" && v.level === "emergency") { // the same red-flag rules watch every channel
    const opened = await openCase({ tx, user, text: body.text, verdict: v, conversationId: null }, "emergency");
    warning = say(user.language, "emergency", { n: await emergencyNumber(tx), ref: opened.ref });
  }
  await audit(tx, user, "message.sent", "patient", id);
  return { id: m.id, warning };
});

// ---------- assistant ----------
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Limits per address only work when the address is known; otherwise all such visitors share a wider limit. */
const perAddress = (name: string, ip: string, limit: number, seconds: number) => rateLimit(name, ip, ip === "unknown" ? limit * 20 : limit, seconds);

async function save(tx: Tx, conversationId: string, role: string, text: string, agent: string | null = null, sources: unknown[] = [], quick: unknown[] = []): Promise<Row> {
  const m = await one(tx`insert into conversation_messages (conversation_id, role, body_enc, agent, sources, quick_replies)
    values (${conversationId}, ${role}, ${await enc(text)}, ${agent}, ${tx.json(sources as never)}, ${tx.json(quick as never)})
    returning id, role, agent, sources, quick_replies, created_at`);
  return { ...m, text };
}

const Start = z.object({ language: z.enum(["en", "bn"]).default("en"), ai_consent: z.boolean().default(false) });
endpoint(comms, "POST", "/assistant/conversations", { access: "optional", body: Start, status: 201, limit: ({ ip }) => perAddress("conv", ip, 20, 3600) }, async ({ tx, visitor, body }) => {
  const token = randomBytes(32).toString("base64url");
  const agreed = body.ai_consent && (!visitor?.patient_id || await consent(tx, visitor.patient_id, "ai_processing"));
  const c = await one(tx`insert into conversations (user_id, patient_id, token_hash, language, ai_consent)
    values (${visitor?.id ?? null}, ${visitor?.patient_id ?? null}, ${tokenHash(token)}, ${body.language}, ${agreed}) returning id`);
  const hello = await save(tx, c.id, "assistant", say(body.language, "hello"), "receptionist", [], menu(body.language));
  return { id: c.id, token, messages: [hello], language_model: agreed && provider() !== "none" };
});

/** Opens a conversation for the person who holds its token, and links it to their account once they sign in. */
async function conversation({ tx, visitor: user, id, c }: Call<unknown>): Promise<Row> {
  const conv = await one(tx`select * from conversations where id::text = ${id} for update`);
  if (!conv || !sameSecret(tokenHash(c.req.header("x-conversation-token") ?? ""), conv.token_hash)) throw new ApiError(404, "Conversation not found");
  if (conv.user_id && user?.id !== conv.user_id) throw new ApiError(403, "Sign in again to continue this conversation.");
  if (user && !conv.user_id) { // visitor signed in halfway through
    await tx`update conversations set user_id = ${user.id}, patient_id = ${user.patient_id} where id = ${conv.id}`;
    await tx`update escalations set patient_id = ${user.patient_id} where conversation_id = ${conv.id} and patient_id is null`;
  } else if (user?.patient_id && !conv.patient_id) {
    await tx`update conversations set patient_id = ${user.patient_id} where id = ${conv.id}`;
  }
  if (conv.ai_consent && user?.patient_id && !await consent(tx, user.patient_id, "ai_processing")) conv.ai_consent = false;
  return conv;
}

endpoint(comms, "POST", "/assistant/conversations/:id/messages", {
  access: "optional", body: z.object({ text: z.string().min(1).max(2000), action: z.string().max(120).default("") }),
  // The first limit belongs to the conversation, not the address, so changing address does not get around it.
  limit: async ({ ip, id }) => {
    await perAddress("chat-ip", ip, 200, 3600);
    await rateLimit("chat", id.slice(0, 36), 20, 60);
  },
}, async (call) => {
  const { tx, visitor, body } = call, conv = await conversation(call);
  await save(tx, conv.id, "user", body.text);
  const out = await respond(tx, visitor, conv, body.text, body.action);
  const m = await save(tx, conv.id, "assistant", out.reply, out.agent, out.sources, out.quick);
  return { ...m, links: out.links, escalated: out.escalated, handled_by: conv.handled_by };
});

endpoint(comms, "GET", "/assistant/conversations/:id/messages", { access: "optional" }, async (call) => {
  const conv = await conversation(call);
  const { after } = await parse(z.object({ after: z.coerce.number().int().min(0).default(0) }), call.c.req.query());
  const list = await call.tx`select id, role, agent, sources, quick_replies, body_enc, created_at from conversation_messages
    where conversation_id = ${conv.id} and id > ${after} order by id limit 200`;
  return { handled_by: conv.handled_by, messages: await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, text: await dec(body_enc) }))) };
});

// ---------- staff side of chat ----------
const CHAT_STAFF = ["receptionist" as const, "nurse" as const, "doctor" as const];

/** Reception sees only chats handed to it; clinicians also see chats with a case. */
async function staffChat(tx: Tx, user: User, id: string): Promise<Row> {
  const c = await one(tx`select id, handled_by, exists (select 1 from escalations e where e.conversation_id = conversations.id) as has_case from conversations where id::text = ${id}`);
  if (!c) throw new ApiError(404, "Conversation not found");
  if (c.handled_by !== "human" && (user.role === "receptionist" || !c.has_case)) throw new ApiError(403, "You do not have access to this conversation.");
  return c;
}

endpoint(comms, "GET", "/conversations", { access: CHAT_STAFF }, ({ tx }) =>
  tx`select c.id, c.updated_at, c.language, p.full_name from conversations c left join patients p on p.id = c.patient_id
    where c.handled_by = 'human' and c.updated_at > now() - interval '7 days' order by c.updated_at desc limit 50`);

endpoint(comms, "GET", "/conversations/:id", { access: CHAT_STAFF }, async ({ tx, user, id }) => {
  const c = await staffChat(tx, user, id);
  await audit(tx, user, "conversation.viewed", "conversation", c.id);
  const list = await tx`select id, role, agent, body_enc, created_at from conversation_messages where conversation_id = ${c.id} order by id`;
  return { handled_by: c.handled_by, messages: await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, text: await dec(body_enc) }))) };
});

endpoint(comms, "POST", "/conversations/:id/reply", { access: CHAT_STAFF, body: Text }, async ({ tx, user, id, body }) => {
  const c = await staffChat(tx, user, id);
  await tx`update conversations set handled_by = 'human', updated_at = now() where id = ${c.id}`;
  await audit(tx, user, "conversation.replied", "conversation", c.id);
  return await save(tx, c.id, "staff", body.text, user.role);
});

// ---------- escalations and tasks ----------
endpoint(comms, "GET", "/escalations", { access: ["doctor", "nurse"] }, async ({ tx, c }) => {
  const { status } = await parse(z.object({ status: z.enum(["active", "resolved"]).default("active") }), c.req.query());
  const list = await tx`select e.*, p.full_name as patient, p.phone, a.full_name as acknowledged_name from escalations e
    left join patients p on p.id = e.patient_id left join users a on a.id = e.acknowledged_by
    where (e.status = 'resolved') = ${status === "resolved"} order by (e.status = 'open') desc, (e.urgency = 'emergency') desc, e.created_at limit 100`;
  return await Promise.all(list.map(async ({ summary_enc, resolution_enc, ...e }) => ({ ...e, messages: (await decJson(summary_enc)).messages, resolution: await dec(resolution_enc) })));
});

endpoint(comms, "POST", "/escalations/:id/acknowledge", { access: ["doctor", "nurse"] }, async ({ tx, user, id }) => {
  const r = await tx`update escalations set status = 'acknowledged', acknowledged_by = ${user.id}, acknowledged_at = now() where id::text = ${id} and status = 'open'`;
  if (!r.count) throw new ApiError(409, "Someone has already taken this case.");
  await audit(tx, user, "escalation.acknowledged", "escalation", id);
  return { ok: true };
});

endpoint(comms, "POST", "/escalations/:id/resolve", { access: ["doctor", "nurse"], body: Text }, async ({ tx, user, id, body }) => {
  const r = await tx`update escalations set status = 'resolved', resolved_by = ${user.id}, resolved_at = now(), resolution_enc = ${await enc(body.text)}
    where id::text = ${id} and status = 'acknowledged'`;
  if (!r.count) throw new ApiError(409, "Acknowledge the case before resolving it.");
  await audit(tx, user, "escalation.resolved", "escalation", id);
  return { ok: true };
});

endpoint(comms, "GET", "/tasks", { access: ["receptionist", "admin", "nurse"] }, ({ tx }) =>
  tx`select t.id, t.kind, t.title, t.created_at, t.patient_id, t.conversation_id, p.full_name as patient from tasks t
    left join patients p on p.id = t.patient_id where t.status = 'open' order by t.created_at limit 100`);

endpoint(comms, "POST", "/tasks/:id/done", { access: ["receptionist", "admin", "nurse"] }, async ({ tx, user, id }) => {
  await tx`update tasks set status = 'done', done_by = ${user.id} where id::text = ${id}`;
  await audit(tx, user, "task.done", "task", id);
  return { ok: true };
});
