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
import { consent, notifyClinicians, notifySide, sameSecret } from "../notify.ts";
import { check } from "../safety.ts";
import { whenText } from "../scheduling.ts";
import { accepts, atHospital, caseScope, chatScope, myHospital, patientHospital } from "../scope.ts";

export const comms = new Hono();
const Text = z.object({ text: z.string().min(1).max(2000) });

// ---------- secure messages ----------
/** A patient has one thread with each side: the front desk and nurses, one doctor, or the administrators. Nobody else can open it. */
type Side = { side: "staff" | "doctor" | "admin"; doctor_id: string | null; hospital_id: string | null };
/** "staff" is the front desk and nurses of one hospital, so it also says which hospital. */
const Choice = z.object({ side: z.enum(["staff", "doctor", "admin"]).default("staff"), doctor_id: z.uuid().nullish(), hospital_id: z.uuid().nullish() });

async function thread(tx: Tx, user: User, patientId: string, choice: unknown): Promise<Side> {
  if (user.role === "auditor") throw new ApiError(403, "Your role does not allow this action.");
  await patientAccess(tx, user, patientId, false);
  if (user.role === "doctor") return { side: "doctor", doctor_id: user.doctor_id, hospital_id: null };
  if (user.role === "admin") return { side: "admin", doctor_id: null, hospital_id: null };
  if (user.role !== "patient") return { side: "staff", doctor_id: null, hospital_id: myHospital(user) };
  const { side, doctor_id, hospital_id } = await parse(Choice, choice);
  if (side === "admin") return { side, doctor_id: null, hospital_id: null };
  if (side === "staff") { // a patient writes to a hospital they go to
    const hospital = hospital_id ?? await patientHospital(tx, patientId);
    if (!hospital || !await one(tx`select 1 from patients p where p.id::text = ${patientId} and ${atHospital(tx, tx`p.id`, hospital)}`)) {
      throw new ApiError(403, "You can ask a hospital after you have booked with it.");
    }
    return { side, doctor_id: null, hospital_id: hospital };
  }
  if (!doctor_id || !await one(tx`select 1 from appointments where patient_id::text = ${patientId} and doctor_id = ${doctor_id} limit 1`)) throw new ApiError(403, "You can ask a doctor after you have booked with them.");
  return { side, doctor_id, hospital_id: null };
}
const BLOCKED = "This person has chosen not to receive messages from your role.";
const inThread = (tx: Tx, patientId: string, s: Side) => tx`m.patient_id::text = ${patientId} and m.side = ${s.side} and m.doctor_id is not distinct from ${s.doctor_id}::uuid and m.hospital_id is not distinct from ${s.hospital_id}::uuid`;

endpoint(comms, "GET", "/messages", { access: ["doctor", "nurse", "receptionist", "admin"] }, ({ tx, user }) =>
  tx`select p.id as patient_id, p.full_name, p.phone, max(m.created_at) as last_at, count(*) filter (where m.from_patient and m.read_at is null) as unread,
      count(*) filter (where m.from_patient and m.answered_at is null) as waiting
    from messages m join patients p on p.id = m.patient_id
    where ${user.role === "doctor" ? tx`m.side = 'doctor' and m.doctor_id = ${user.doctor_id}` : user.role === "admin" ? tx`m.side = 'admin'` : tx`m.side = 'staff' and m.hospital_id = ${user.hospital_id}::uuid`}
    group by p.id order by last_at desc limit 100`);

/** The people this patient can ask. A side without an active account cannot answer, so it is marked as not available. */
endpoint(comms, "GET", "/me/contacts", { access: ["patient"] }, async ({ tx, user }) => {
  if (!user.patient_id) return [];
  return await tx`select c.*, coalesce(x.unread, 0) as unread, x.last_at from (
      select 'doctor' as side, d.id as doctor_id, null::uuid as hospital_id, d.full_name as name, (u.is_active and u.role = 'doctor' and ${accepts(tx, user)}) is true as available, 0 as place
        from doctors d left join users u on u.id = d.user_id where exists (select 1 from appointments a where a.doctor_id = d.id and a.patient_id = ${user.patient_id})
      union all select 'staff', null, h.id, h.name, exists (select 1 from users u join hospital_members m on m.user_id = u.id where m.hospital_id = h.id and u.is_active and u.role in ('nurse', 'receptionist')), 1
        from hospitals h where ${atHospital(tx, user.patient_id, tx`h.id` as never)}
      union all select 'admin', null, null, null, exists (select 1 from users where is_active and role = 'admin'), 2) c
    left join lateral (select count(*) filter (where not m.from_patient and m.read_at is null) as unread, max(m.created_at) as last_at from messages m
      where m.patient_id = ${user.patient_id} and m.side = c.side and m.doctor_id is not distinct from c.doctor_id and m.hospital_id is not distinct from c.hospital_id) x on true
    where c.available or x.last_at is not null order by c.place, c.name`;
});

// ---------- messages between clinic accounts ----------
/** Doctors, front desk, nurses and administrators write to each other here. Patients have no way in: their questions go to the
 * threads above, so one patient can never find or write to another. */
const CLINIC = ["doctor" as const, "nurse" as const, "receptionist" as const, "admin" as const];
const GROUP = { doctor: ["doctor"], staff: ["nurse", "receptionist"], admin: ["admin"] };
const between = (tx: Tx, user: User, other: string) => tx`least(m.sender_id, m.recipient_id) = least(${user.id}::uuid, ${other}::uuid) and greatest(m.sender_id, m.recipient_id) = greatest(${user.id}::uuid, ${other}::uuid)`;
const workplace = (tx: Tx) => tx`coalesce((select h.name from hospital_members hm join hospitals h on h.id = hm.hospital_id where hm.user_id = u.id),
  (select string_agg(h.name, ', ' order by h.name) from doctors d join doctor_hospitals dh on dh.doctor_id = d.id and dh.is_active join hospitals h on h.id = dh.hospital_id where d.user_id = u.id), '')`;
/** The name on the doctor's profile, or the one on the account. */
const personName = (tx: Tx) => tx`coalesce((select d.full_name from doctors d where d.user_id = u.id), nullif(u.full_name, ''), split_part(u.email, '@', 1))`;

const Find = z.object({ role: z.enum(["doctor", "staff", "admin", "patient"]), q: z.string().trim().max(80).default("") });
/** New message, step two: the people with the chosen role who accept messages from this person. */
endpoint(comms, "GET", "/messages/receivers", { access: CLINIC }, async ({ tx, user, c }) => {
  const { role, q } = await parse(Find, c.req.query()), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  if (role === "patient") {
    return await tx`select p.id, p.full_name as name, ${user.role === "admin" ? tx`case when p.phone <> '' then '••• ' || right(p.phone, 4) end` : tx`p.phone`} as detail, 'patient' as role
      from patients p left join users u on u.id = p.user_id where p.merged_into is null and (p.full_name ilike ${like} or p.phone like ${like}) and (u.id is null or ${accepts(tx, user)})
        ${user.role === "doctor" ? tx`and exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = ${user.doctor_id})` : user.role === "admin" ? tx`` : tx`and ${atHospital(tx, tx`p.id`, user.hospital_id)}`}
      order by p.full_name limit 100`;
  }
  return await tx`select * from (select u.id, ${personName(tx)} as name, ${workplace(tx)} as detail, u.role from users u
    where u.role::text = any(${GROUP[role]}) and u.is_active and u.id <> ${user.id} and ${accepts(tx, user)}) x where x.name ilike ${like} or x.detail ilike ${like} order by x.name limit 100`;
});

endpoint(comms, "GET", "/direct", { access: CLINIC }, ({ tx, user }) =>
  tx`select u.id, ${personName(tx)} as name, u.role, ${workplace(tx)} as detail, x.last_at, x.unread from (
      select case when sender_id = ${user.id} then recipient_id else sender_id end as other, max(created_at) as last_at, count(*) filter (where recipient_id = ${user.id} and read_at is null) as unread
      from direct_messages where sender_id = ${user.id} or recipient_id = ${user.id} group by 1) x join users u on u.id = x.other order by x.last_at desc limit 100`);

async function colleague(tx: Tx, user: User, id: string): Promise<Row> {
  const u = id === user.id ? null : await one(tx`select u.id, u.is_active, ${accepts(tx, user)} as accepts, ${personName(tx)} as name, u.role, ${workplace(tx)} as detail from users u where u.id::text = ${id} and u.role::text = any(${CLINIC})`);
  if (!u) throw new ApiError(404, "This person cannot be found.");
  // Someone who wrote last is waiting for an answer, so an answer is always allowed.
  const last = await one(tx`select m.sender_id from direct_messages m where ${between(tx, user, u.id)} order by m.id desc limit 1`);
  return { ...u, can_send: u.is_active && (u.accepts || last?.sender_id === u.id) };
}

endpoint(comms, "GET", "/direct/:id", { access: CLINIC }, async ({ tx, user, id }) => {
  const u = await colleague(tx, user, id);
  await tx`update direct_messages set read_at = now() where sender_id = ${u.id} and recipient_id = ${user.id} and read_at is null`;
  const list = await tx`select * from (select m.id, m.sender_id = ${user.id} as mine, m.body_enc, m.created_at from direct_messages m where ${between(tx, user, u.id)} order by m.id desc limit 500) x order by id`;
  return { name: u.name, role: u.role, detail: u.detail, can_send: u.can_send, messages: await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, body: await dec(body_enc) }))) };
});

endpoint(comms, "POST", "/direct/:id", { access: CLINIC, body: Text, status: 201, limit: ({ user }) => rateLimit("msg", user!.id, 30, 60) }, async ({ tx, user, id, body }) => {
  const u = await colleague(tx, user, id);
  if (!u.is_active) throw new ApiError(409, "This account is not active.");
  if (!u.can_send) throw new ApiError(403, BLOCKED);
  const m = await one(tx`insert into direct_messages (sender_id, recipient_id, body_enc) values (${user.id}, ${u.id}, ${await enc(body.text)}) returning id`);
  await audit(tx, user, "message.direct_sent", "user", u.id);
  return { id: m.id };
});

// ---------- one patient thread ----------
endpoint(comms, "GET", "/messages/:id", { access: "signed-in" }, async ({ tx, user, id, c }) => {
  const s = await thread(tx, user, id, c.req.query());
  await tx`update messages m set read_at = now() where ${inThread(tx, id, s)} and m.read_at is null and m.from_patient = ${user.role !== "patient"}`;
  const list = await tx`select m.id, m.from_patient, m.body_enc, m.created_at, m.answered_at, u.full_name as sender, u.role
    from messages m join users u on u.id = m.sender_id where ${inThread(tx, id, s)} order by m.id limit 500`;
  return await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, body: await dec(body_enc) })));
});

endpoint(comms, "POST", "/messages/:id", { access: "signed-in", body: Text.extend(Choice.shape), status: 201, limit: ({ user }) => rateLimit("msg", user!.id, 30, 60) }, async ({ tx, user, id, body }) => {
  const s = await thread(tx, user, id, body), asking = user.role === "patient";
  if (!await one(tx`select 1 from patients where id::text = ${id}`)) throw new ApiError(404, "Patient not found");
  if (asking && s.side === "doctor" && await one(tx`select 1 from doctors d join users u on u.id = d.user_id where d.id = ${s.doctor_id} and not ${accepts(tx, user)}`)) {
    // The doctor does not take messages from patients, but an emergency is never turned away.
    const v = check(body.text);
    if (v.level !== "emergency") throw new ApiError(403, BLOCKED);
    const opened = await openCase({ tx, user, text: body.text, verdict: v, conversationId: null, hospitalId: null }, "emergency");
    return { id: null, warning: say(user.language, "emergency", { n: await emergencyNumber(tx), ref: opened.ref }) };
  }
  // A patient who has asked something can always be answered.
  if (!asking && await one(tx`select 1 from patients p join users u on u.id = p.user_id where p.id::text = ${id} and not ${accepts(tx, user)}
      and not exists (select 1 from messages m where ${inThread(tx, id, s)} and m.from_patient and m.answered_at is null)`)) throw new ApiError(403, BLOCKED);
  const m = await one(tx`insert into messages (patient_id, sender_id, from_patient, body_enc, side, doctor_id, hospital_id)
    values (${id}, ${user.id}, ${asking}, ${await enc(body.text)}, ${s.side}, ${s.doctor_id}, ${s.hospital_id}) returning id`);
  let warning: string | null = null;
  if (asking) {
    const v = check(body.text);
    if (v.level === "emergency") { // the same red-flag rules watch every channel, whoever the question is for
      const opened = await openCase({ tx, user, text: body.text, verdict: v, conversationId: null, hospitalId: s.hospital_id }, "emergency");
      warning = say(user.language, "emergency", { n: await emergencyNumber(tx), ref: opened.ref });
    }
    const { first } = await one(tx`select min(m.id) as first from messages m where ${inThread(tx, id, s)} and m.from_patient and m.answered_at is null`);
    // One email for each run of unanswered questions: the key holds the oldest one.
    if (!await notifySide(tx, s, "question_waiting", `question:${first}`) && !warning) throw new ApiError(409, "Nobody can answer here at the moment. Please choose someone else.");
  } else await tx`update messages m set answered_at = now() where ${inThread(tx, id, s)} and m.from_patient and m.answered_at is null`;
  await audit(tx, user, "message.sent", "patient", id, { side: s.side });
  return { id: m.id, warning };
});

/** For a message that needs no reply, such as "thank you". */
endpoint(comms, "POST", "/messages/:id/answered", { access: ["doctor", "nurse", "receptionist", "admin"] }, async ({ tx, user, id }) => {
  const s = await thread(tx, user, id, {});
  await tx`update messages m set answered_at = now() where ${inThread(tx, id, s)} and m.from_patient and m.answered_at is null`;
  await audit(tx, user, "message.closed", "patient", id);
  return { ok: true };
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
  // The language this person chose for the assistant, whichever device they use now.
  const language: "en" | "bn" = (visitor && (await one(tx`select language from user_ai_memory where user_id = ${visitor.id}`))?.language) || body.language;
  const c = await one(tx`insert into conversations (user_id, patient_id, token_hash, language, ai_consent)
    values (${visitor?.id ?? null}, ${visitor?.patient_id ?? null}, ${tokenHash(token)}, ${language}, ${agreed}) returning id`);
  const hello = await save(tx, c.id, "assistant", say(language, "hello"), "receptionist", [], menu(language));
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
  const c = await one(tx`select c.id, c.handled_by, c.language, c.patient_id, p.full_name, p.phone,
    exists (select 1 from escalations e where e.conversation_id = c.id) as has_case
    from conversations c left join patients p on p.id = c.patient_id where c.id::text = ${id} and ${chatScope(tx, user)}`);
  if (!c) throw new ApiError(404, "Conversation not found");
  if (c.handled_by !== "human" && (user.role === "receptionist" || !c.has_case)) throw new ApiError(403, "You do not have access to this conversation.");
  return c;
}

endpoint(comms, "GET", "/conversations", { access: CHAT_STAFF }, ({ tx, user }) =>
  tx`select c.id, c.updated_at, c.language, c.patient_id, p.full_name, p.phone from conversations c left join patients p on p.id = c.patient_id
    where c.handled_by = 'human' and c.updated_at > now() - interval '7 days' and ${chatScope(tx, user)} order by c.updated_at desc limit 50`);

endpoint(comms, "GET", "/conversations/:id", { access: CHAT_STAFF }, async ({ tx, user, id }) => {
  const c = await staffChat(tx, user, id);
  await audit(tx, user, "conversation.viewed", "conversation", c.id);
  const list = await tx`select id, role, agent, body_enc, created_at from conversation_messages where conversation_id = ${c.id} order by id`;
  return { handled_by: c.handled_by, patient_id: c.patient_id, full_name: c.full_name, phone: c.phone, messages: await Promise.all(list.map(async ({ body_enc, ...m }) => ({ ...m, text: await dec(body_enc) }))) };
});

endpoint(comms, "POST", "/conversations/:id/reply", { access: CHAT_STAFF, body: Text }, async ({ tx, user, id, body }) => {
  const c = await staffChat(tx, user, id);
  await tx`update conversations set handled_by = 'human', updated_at = now() where id = ${c.id}`;
  await audit(tx, user, "conversation.replied", "conversation", c.id);
  return await save(tx, c.id, "staff", body.text, user.role);
});

/** Ends the hand-over: the chat leaves the live list and the assistant answers again. The transcript is kept. */
endpoint(comms, "POST", "/conversations/:id/close", { access: CHAT_STAFF }, async ({ tx, user, id }) => {
  const c = await staffChat(tx, user, id);
  if (c.handled_by !== "human") throw new ApiError(409, "This chat is already closed.");
  await save(tx, c.id, "staff", c.language === "bn" ? "ক্লিনিক এই চ্যাট বন্ধ করেছে। দরকার হলে আবার কারও সাথে কথা বলতে চাইতে পারেন।" : "The clinic has closed this chat. You can ask for a person again if you need to.", user.role);
  await tx`update conversations set handled_by = 'ai', updated_at = now() where id = ${c.id}`;
  await tx`update tasks set status = 'done', done_by = ${user.id} where conversation_id = ${c.id} and kind = 'handoff' and status = 'open'`;
  await audit(tx, user, "conversation.closed", "conversation", c.id);
  return { ok: true };
});

// ---------- escalations and tasks ----------
const CLINICIANS = ["doctor" as const, "nurse" as const];
/** For administrators and the front desk: that a case exists and where it stands. No patient, message or clinical detail. */
endpoint(comms, "GET", "/escalations/summary", { access: ["admin", "receptionist"] }, async ({ tx, user, c }) => {
  const { status } = await parse(z.object({ status: z.enum(["active", "resolved"]).default("active") }), c.req.query());
  return await tx`select e.id, e.ref, e.urgency, e.status, e.created_at, h.name as hospital from escalations e left join hospitals h on h.id = e.hospital_id
    where (e.status = 'resolved') = ${status === "resolved"} ${user.role === "admin" ? tx`` : tx`and (e.hospital_id is null or e.hospital_id = ${user.hospital_id}::uuid)`}
    order by e.created_at desc limit 100`;
});

endpoint(comms, "GET", "/escalations", { access: CLINICIANS }, async ({ tx, user, c }) => {
  const { status } = await parse(z.object({ status: z.enum(["active", "resolved"]).default("active") }), c.req.query());
  const list = await tx`select e.*, e.acknowledged_by = ${user.id} as mine, p.full_name as patient, p.phone, a.full_name as acknowledged_name from escalations e
    left join patients p on p.id = e.patient_id left join users a on a.id = e.acknowledged_by
    where (e.status = 'resolved') = ${status === "resolved"} and ${caseScope(tx, user)} order by (e.status = 'open') desc, (e.urgency = 'emergency') desc, e.created_at limit 100`;
  return await Promise.all(list.map(async ({ summary_enc, resolution_enc, ...e }) => ({ ...e, messages: (await decJson(summary_enc)).messages, resolution: await dec(resolution_enc) })));
});

endpoint(comms, "POST", "/escalations/:id/acknowledge", { access: CLINICIANS }, async ({ tx, user, id }) => {
  const r = await tx`update escalations e set status = 'acknowledged', acknowledged_by = ${user.id}, acknowledged_at = now() where id::text = ${id} and status = 'open' and ${caseScope(tx, user)}`;
  if (!r.count) throw new ApiError(409, "Someone has already taken this case.");
  await audit(tx, user, "escalation.acknowledged", "escalation", id);
  return { ok: true };
});

/** Gives a case back, so that another clinician can take it. The response time starts again and everyone is alerted again. */
endpoint(comms, "POST", "/escalations/:id/release", { access: CLINICIANS }, async ({ tx, user, id }) => {
  const e = await one(tx`update escalations set status = 'open', acknowledged_by = null, acknowledged_at = null, level = 1,
      sla_due_at = now() + case urgency when 'emergency' then interval '5 minutes' else interval '30 minutes' end
    where id::text = ${id} and status = 'acknowledged' and acknowledged_by = ${user.id} returning id, ref, urgency, sla_due_at, hospital_id`);
  if (!e) throw new ApiError(409, "Only the person who took this case can hand it back.");
  await notifyClinicians(tx, e.hospital_id, `esc:${e.id}:released:${e.sla_due_at.getTime()}`, { ref: e.ref, urgency: e.urgency, when: whenText(e.sla_due_at) });
  await audit(tx, user, "escalation.released", "escalation", id);
  return { ok: true };
});

endpoint(comms, "POST", "/escalations/:id/resolve", { access: CLINICIANS, body: Text }, async ({ tx, user, id, body }) => {
  const r = await tx`update escalations set status = 'resolved', resolved_by = ${user.id}, resolved_at = now(), resolution_enc = ${await enc(body.text)}
    where id::text = ${id} and status = 'acknowledged'`;
  if (!r.count) throw new ApiError(409, "Acknowledge the case before resolving it.");
  await audit(tx, user, "escalation.resolved", "escalation", id);
  return { ok: true };
});

endpoint(comms, "GET", "/tasks", { access: ["receptionist", "admin", "nurse"] }, ({ tx, user }) =>
  tx`select t.id, t.kind, t.title, t.created_at, t.patient_id, t.conversation_id, p.full_name as patient from tasks t
    left join patients p on p.id = t.patient_id where t.status = 'open' ${user.role === "admin" ? tx`` : tx`and (t.hospital_id is null or t.hospital_id = ${user.hospital_id}::uuid)`} order by t.created_at limit 100`);

endpoint(comms, "POST", "/tasks/:id/done", { access: ["receptionist", "admin", "nurse"] }, async ({ tx, user, id }) => {
  await tx`update tasks set status = 'done', done_by = ${user.id} where id::text = ${id} ${user.role === "admin" ? tx`` : tx`and (hospital_id is null or hospital_id = ${user.hospital_id}::uuid)`}`;
  await audit(tx, user, "task.done", "task", id);
  return { ok: true };
});
