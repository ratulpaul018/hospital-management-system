"""Applies migrations/*.sql in order, once each. Usage: python -m app.migrate"""
import hashlib
import pathlib

import psycopg

from .config import settings

DIR = pathlib.Path(__file__).resolve().parent.parent / "migrations"


def main():
    with psycopg.connect(settings().database_url, prepare_threshold=None) as conn:
        conn.execute("select pg_advisory_xact_lock(724001)")
        conn.execute("""create table if not exists app_migrations
            (name text primary key, sha256 text not null, applied_at timestamptz default now())""")
        conn.execute("alter table app_migrations enable row level security")
        done = dict(conn.execute("select name, sha256 from app_migrations").fetchall())
        for f in sorted(DIR.glob("*.sql")):
            sql = f.read_text(encoding="utf-8").replace("\r\n", "\n")
            digest = hashlib.sha256(sql.encode()).hexdigest()
            if f.name in done:
                if done[f.name] != digest:
                    raise SystemExit(f"{f.name} changed after it was applied. Add a new migration instead.")
                continue
            conn.execute(sql)
            conn.execute("insert into app_migrations (name, sha256) values (%s, %s)", (f.name, digest))
            print("applied", f.name)
    print("database is up to date")


if __name__ == "__main__":
    main()
