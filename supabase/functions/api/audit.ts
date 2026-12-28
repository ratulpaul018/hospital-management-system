import type { User } from "./auth.ts";
import type { Tx } from "./db.ts";

/** Records who did what. Never put clinical text in meta. */
export async function audit(tx: Tx, user: User | null, action: string, entity: string, entityId: string | number | null = null, meta: Record<string, unknown> = {}) {
  await tx`insert into audit_logs (actor_id, actor_role, action, entity, entity_id, ip, meta)
    values (${user?.id ?? null}, ${user?.role ?? "system"}, ${action}, ${entity}, ${entityId === null ? null : String(entityId)}, ${user?.ip ?? null}, ${tx.json(meta as never)})`;
}
