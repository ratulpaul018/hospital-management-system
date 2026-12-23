/** Small layer over Hono: sign-in, roles, validation and one database transaction per request. */
import { type Context, Hono } from "hono";
import { z } from "zod";
import { type User, userFrom } from "./auth.ts";
import { transaction, type Tx } from "./db.ts";
import { ApiError } from "./errors.ts";
import { requireN8n } from "./notify.ts";

export type Role = "patient" | "doctor" | "receptionist" | "nurse" | "admin" | "auditor";
type Access = "public" | "optional" | "signed-in" | "n8n" | Role[];

export type Call<B> = { tx: Tx; user: User; visitor: User | null; body: B; id: string; c: Context; ip: string };
type Options<S extends z.ZodType> = {
  access: Access;
  body?: S;
  status?: 200 | 201;
  /** Runs before the transaction opens, so the count is kept even when the request fails. */
  limit?: (call: { ip: string; user: User | null; id: string }) => Promise<void>;
};

/** The visitor's address. Cloudflare, in front of every Supabase project, overwrites cf-connecting-ip, so a caller cannot
 * choose it. The leftmost x-forwarded-for value can be faked and is therefore never used. */
export function clientIp(c: Context): string {
  return c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
}

export async function parse<S extends z.ZodType>(schema: S, value: unknown): Promise<z.output<S>> {
  const r = await schema.safeParseAsync(value);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new ApiError(422, `${String(issue.path.at(-1) ?? "request")}: ${issue.message}`);
}

/** Registers one endpoint. Whatever the handler returns is sent as JSON, after the transaction has committed. */
export function endpoint<S extends z.ZodType = z.ZodUndefined>(
  app: Hono, method: "GET" | "POST" | "PUT" | "PATCH", path: string, options: Options<S>,
  handler: (call: Call<z.output<S>>) => Promise<unknown>,
) {
  app.on(method, path, async (c) => {
    const ip = clientIp(c), id = c.req.param("id") ?? "";
    const user = options.access === "public" || options.access === "n8n" ? null : await userFrom(c.req.header("authorization"), ip);
    if (options.access === "n8n") requireN8n(c.req.header("x-hms-secret"));
    if (!user && (options.access === "signed-in" || Array.isArray(options.access))) throw new ApiError(401, "Please sign in.");
    if (user && Array.isArray(options.access) && !options.access.includes(user.role)) throw new ApiError(403, "Your role does not allow this action.");
    const body = options.body ? await parse(options.body, await c.req.json().catch(() => undefined)) : undefined;
    await options.limit?.({ ip, user, id });
    const out = await transaction((tx) => handler({ tx, user: user as User, visitor: user, body: body as z.output<S>, id, c, ip }));
    return out instanceof Response ? out : c.json(out as object, options.status ?? 200);
  });
}
