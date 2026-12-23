"""Creates .env with strong random secrets. Python 3 standard library only.

  python scripts/setup.py local        one-computer trial with synthetic data
  python scripts/setup.py production   production template; fill in every CHANGE_ME value
"""
import base64
import hashlib
import hmac
import json
import pathlib
import secrets
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token(role: str, secret: str, issuer: str) -> str:
    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps({"role": role, "iss": issuer, "iat": now, "exp": now + 10 * 365 * 86400}).encode())
    return f"{head}.{body}." + b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())


def main():
    mode = sys.argv[1] if len(sys.argv) == 2 else ""
    if mode not in ("local", "production"):
        raise SystemExit(__doc__)
    env = ROOT / ".env"
    if env.exists():
        raise SystemExit(".env already exists. Keep it: it holds your encryption key. Move it away first if you really want a new one.")
    values = {"DATA_ENCRYPTION_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
              "N8N_SHARED_SECRET": secrets.token_urlsafe(32), "N8N_ENCRYPTION_KEY": secrets.token_urlsafe(32)}
    if mode == "local":
        jwt, pw, url = secrets.token_urlsafe(40), secrets.token_urlsafe(24), "http://localhost:8080"
        values |= {
            "APP_ENV": "demo", "PUBLIC_URL": url, "SITE_ADDRESS": ":8080", "DEMO_PASSWORD": secrets.token_urlsafe(12),
            "LOCAL_DB_PASSWORD": pw, "DATABASE_URL": f"postgresql://postgres:{pw}@db:5432/postgres",
            "SUPABASE_URL": url, "SUPABASE_INTERNAL_URL": "http://auth:9999", "SUPABASE_JWT_SECRET": jwt,
            "SUPABASE_PUBLISHABLE_KEY": token("anon", jwt, f"{url}/auth/v1"), "SUPABASE_SECRET_KEY": token("service_role", jwt, f"{url}/auth/v1"),
            "SMTP_HOST": "mail", "SMTP_PORT": "1025", "SMTP_FROM": "clinic@demo.example.com",
            "N8N_HOST": "localhost", "N8N_PROTOCOL": "http", "N8N_EDITOR_BASE_URL": "http://localhost:5679", "N8N_SECURE_COOKIE": "false",
        }
    out = []
    for line in (ROOT / ".env.example").read_text(encoding="utf-8").splitlines():
        key = line.split("=", 1)[0].lstrip("# ") if "=" in line else ""
        if key in values:
            line = f"{key}={values.pop(key)}"
        elif mode == "local" and "CHANGE_ME" in line:
            line = f"{key}="
        out.append(line)
    out += [f"{k}={v}" for k, v in values.items()]
    env.write_text("\n".join(out) + "\n", encoding="utf-8", newline="\n")
    print(f"Wrote {env}. Keep a safe copy: without DATA_ENCRYPTION_KEY, stored records cannot be read.")
    if mode == "production":
        print("Now replace every CHANGE_ME value in it.")


if __name__ == "__main__":
    main()
