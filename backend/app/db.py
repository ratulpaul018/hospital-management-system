import atexit
from contextlib import contextmanager

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

_pool: ConnectionPool | None = None


def pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        # prepare_threshold=None keeps this compatible with Supabase's transaction pooler.
        _pool = ConnectionPool(
            settings().database_url, min_size=1, max_size=10, open=True,
            check=ConnectionPool.check_connection,
            kwargs={"row_factory": dict_row, "prepare_threshold": None},
        )
        atexit.register(_pool.close)
    return _pool


@contextmanager
def tx():
    """One transaction: commits on success, rolls back on any exception."""
    with pool().connection() as conn:
        yield conn


def get_db():
    with tx() as conn:
        yield conn


def one(conn: Connection, sql: str, *args):
    return conn.execute(sql, args or None).fetchone()


def rows(conn: Connection, sql: str, *args) -> list[dict]:
    return conn.execute(sql, args or None).fetchall()


def setting(conn: Connection, key: str):
    row = one(conn, "select value from app_settings where key = %s", key)
    return row["value"] if row else None
