from psycopg.types.json import Jsonb


def audit(conn, user, action: str, entity: str, entity_id=None, **meta):
    """Record who did what. Never put clinical text in meta."""
    conn.execute(
        "insert into audit_logs (actor_id, actor_role, action, entity, entity_id, ip, meta) values (%s,%s,%s,%s,%s,%s,%s)",
        (user.id if user else None, user.role if user else "system", action, entity,
         str(entity_id) if entity_id is not None else None, user.ip if user else None, Jsonb(meta)),
    )
