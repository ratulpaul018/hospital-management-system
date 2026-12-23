"""Gives an existing account a role. Use it once, for the first administrator:
   docker compose exec api python -m app.set_role you@example.com admin
"""
import sys

from .audit import audit
from .db import tx


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    email, role = sys.argv[1:]
    with tx() as conn:
        row = conn.execute("update users set role = %s::user_role where lower(email) = lower(%s) returning id", (role, email)).fetchone()
        if not row:
            raise SystemExit("No such account. Register on the website and sign in once first.")
        audit(conn, None, "user.role_set_from_server", "user", row["id"], role=role)
    print(f"{email} is now {role}")


if __name__ == "__main__":
    main()
