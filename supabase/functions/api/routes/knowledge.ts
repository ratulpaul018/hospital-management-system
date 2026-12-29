/** Knowledge management: upload, approve, version, expire, and test what the assistant can find. */
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit.ts";
import { one } from "../db.ts";
import { ApiError } from "../errors.ts";
import { fileType, readFile, readForm } from "../files.ts";
import { endpoint, parse } from "../http.ts";
import { embedModel, provider } from "../llm.ts";
import { ACCESS, indexDocument, reindex, retrieve } from "../rag.ts";

export const knowledge = new Hono();

endpoint(knowledge, "GET", "/knowledge", { access: ["admin", "nurse", "doctor", "receptionist", "auditor"] }, async ({ tx, user }) => ({
  documents: await tx`select d.id, d.group_id, d.version, d.collection, d.title, d.source_name, d.status, d.expires_at, d.created_at, d.approved_at, d.content,
      coalesce(c.full_name, '') as owner, coalesce(a.full_name, '') as approver, d.expires_at < current_date as expired, d.created_by = ${user.id} as mine,
      (select count(*) from kb_chunks k where k.document_id = d.id) as chunks,
      exists (select 1 from kb_chunks k where k.document_id = d.id and k.embedding is not null) as embedded
    from kb_documents d left join users c on c.id = d.created_by left join users a on a.id = d.approved_by
    where d.status <> 'archived' and d.collection::text = any(${ACCESS[user.role]}) order by (d.status = 'pending') desc, d.title, d.version desc`,
  embedding_model: embedModel(), ai_provider: provider(),
}));

async function readText(data: Uint8Array<ArrayBuffer>): Promise<string> {
  if (fileType(data) === "application/pdf") {
    const { extractText } = await import("unpdf");
    return await extractText(data, { mergePages: true }).then((r) => r.text, () => { throw new ApiError(422, "This PDF could not be read."); });
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new ApiError(415, "Upload a PDF, .txt or .md file.");
  }
}

const NewDocument = z.object({
  title: z.string().min(3).max(200), collection: z.enum(["clinic_info", "clinical_approved", "internal"]), content: z.string().max(200_000).default(""),
  expires_at: z.iso.date().optional(), replaces: z.string().default(""),
});
/** Documents are managed by administrators. A doctor can only be the second person who approves one. */
endpoint(knowledge, "POST", "/knowledge", { access: ["admin"], status: 201 }, async ({ tx, user, c }) => {
  const form = await readForm(c);
  const b = await parse(NewDocument, Object.fromEntries([...form].filter(([k, v]) => k !== "file" && v !== "")));
  const file = await readFile(form);
  const content = (file ? await readText(file.data) : b.content).replaceAll("\0", "").trim();
  if (content.length < 20) throw new ApiError(422, "No readable text was found. Scanned PDFs need typed text.");
  let group: string = crypto.randomUUID(), version = 1, collection: string = b.collection;
  if (b.replaces) {
    const old = await one(tx`select group_id, collection from kb_documents where id::text = ${b.replaces}`);
    if (!old) throw new ApiError(404, "The document to replace was not found");
    group = old.group_id;
    collection = old.collection;
    version = (await one(tx`select max(version) + 1 as v from kb_documents where group_id = ${group}`)).v;
  }
  const d = await one(tx`insert into kb_documents (group_id, version, collection, title, source_name, content, expires_at, created_by)
    values (${group}, ${version}, ${collection}, ${b.title}, ${file?.name ?? "typed"}, ${content}, ${b.expires_at ?? null}, ${user.id}) returning id`);
  await audit(tx, user, "knowledge.submitted", "kb_document", d.id, { version });
  return d;
});

endpoint(knowledge, "POST", "/knowledge/:id/approve", { access: ["admin", "doctor"] }, async ({ tx, user, id }) => {
  const d = await one(tx`select * from kb_documents where id::text = ${id} for update`);
  if (d?.status !== "pending") throw new ApiError(409, "This document is not waiting for approval.");
  if (d.created_by === user.id) throw new ApiError(403, "Someone other than the author must approve a document.");
  if (d.collection === "clinical_approved" && user.role !== "doctor") throw new ApiError(403, "Clinical documents must be approved by a doctor.");
  await tx`update kb_documents set status = 'archived' where group_id = ${d.group_id} and status = 'approved'`;
  await tx`update kb_documents set status = 'approved', approved_by = ${user.id}, approved_at = now() where id = ${d.id}`;
  const embedded = await indexDocument(tx, d.id, d.title, d.content);
  await audit(tx, user, "knowledge.approved", "kb_document", d.id, { embedded });
  return { embedded };
});

endpoint(knowledge, "POST", "/knowledge/:id/archive", { access: ["admin"] }, async ({ tx, user, id }) => {
  await tx`update kb_documents set status = 'archived' where id::text = ${id}`;
  await audit(tx, user, "knowledge.archived", "kb_document", id);
  return { ok: true };
});

endpoint(knowledge, "POST", "/knowledge/reindex", { access: ["admin"] }, async ({ tx, user }) => {
  const result = await reindex(tx);
  await audit(tx, user, "knowledge.reindexed", "kb_document", null, result);
  return result;
});

const Question = z.object({ text: z.string().min(2).max(500), audience: z.enum(["patient", "staff"]).default("patient") });
endpoint(knowledge, "POST", "/knowledge/test", { access: ["admin", "nurse", "doctor", "receptionist"], body: Question }, async ({ tx, user, body }) =>
  (await retrieve(tx, body.text, body.audience === "patient" ? "patient" : user.role)).map((p) => ({ text: p.text, score: Math.round(p.score * 10_000) / 10_000, ...p.source })));
