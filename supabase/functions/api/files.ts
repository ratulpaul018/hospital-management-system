/** Reading uploaded files and moving large ones to and from the database. */
import { Buffer } from "node:buffer";
import type { Context } from "hono";
import { one, type Tx } from "./db.ts";
import { ApiError } from "./errors.ts";

export const MAX_FILE = 10 * 1024 * 1024;

/** Refuses an oversized upload before reading it into memory. */
export async function readForm(c: Context): Promise<FormData> {
  if (Number(c.req.header("content-length") ?? 0) > MAX_FILE + 100_000) throw new ApiError(413, "The file is larger than 10 MB.");
  return await c.req.formData().catch(() => { throw new ApiError(422, "The form could not be read."); });
}

export async function readFile(form: FormData, name = "file"): Promise<{ name: string; data: Uint8Array<ArrayBuffer> } | null> {
  const file = form.get(name);
  if (!(file instanceof File) || !file.name) return null;
  if (file.size > MAX_FILE) throw new ApiError(413, "The file is larger than 10 MB.");
  return { name: file.name.slice(0, 150), data: new Uint8Array(await file.arrayBuffer()) };
}

const MAGIC: [number[], string][] = [
  [[0x25, 0x50, 0x44, 0x46, 0x2d], "application/pdf"],
  [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/png"],
  [[0xff, 0xd8, 0xff], "image/jpeg"],
];
/** The type comes from the content, never from the file name or the browser. */
export const fileType = (data: Uint8Array): string | undefined => MAGIC.find(([head]) => head.every((b, i) => data[i] === b))?.[1];

/* An Edge Function has 2 seconds of processor time and 256 MB of memory. The database driver's own handling of a 10 MB
 * file breaks both limits, so files travel as base64 pieces, which the runtime converts natively. */
const PIECE = 3 * 512 * 1024; // divisible by 3, so no piece carries padding except the last

/** An SQL expression holding these bytes. */
export function bytesValue(tx: Tx, data: Buffer) {
  const pieces: string[] = [];
  for (let at = 0; at < data.length; at += PIECE) pieces.push(data.toString("base64", at, at + PIECE));
  return tx`(select string_agg(decode(piece, 'base64'), ''::bytea order by n) from unnest(${pieces}::text[]) with ordinality as t (piece, n))`;
}

export async function documentBytes(tx: Tx, id: string): Promise<Uint8Array<ArrayBuffer>> {
  const { size } = await one(tx`select octet_length(content_enc) as size from documents where id = ${id}`);
  const out = new Uint8Array(size);
  for (let at = 0; at < size; at += PIECE) {
    const { piece } = await one(tx`select translate(encode(substring(content_enc from ${at + 1}::int for ${PIECE}::int), 'base64'), E'\n', '') as piece from documents where id = ${id}`);
    out.set(Buffer.from(piece, "base64"), at);
  }
  return out;
}
