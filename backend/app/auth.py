"""Verifies Supabase Auth tokens and enforces roles. Roles come from our users table only."""
from dataclasses import dataclass
from functools import lru_cache

import jwt
import redis
from fastapi import Depends, Header, HTTPException, Request

from .config import settings
from .db import get_db, one, tx

STAFF = ("doctor", "receptionist", "nurse", "admin", "auditor")


@dataclass
class User:
    id: str
    email: str
    full_name: str
    role: str
    language: str
    ip: str | None = None
    patient_id: str | None = None
    doctor_id: str | None = None
    identity_verified: bool = False


@lru_cache
def _jwks() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{settings().auth_base}/.well-known/jwks.json", lifespan=600)


def decode(token: str) -> dict:
    s = settings()
    try:
        alg = jwt.get_unverified_header(token).get("alg")
        if alg == "HS256":
            if not s.supabase_jwt_secret:
                raise HTTPException(401, "HS256 tokens are not accepted by this server")
            key = s.supabase_jwt_secret
        elif alg in ("ES256", "RS256"):
            key = _jwks().get_signing_key_from_jwt(token).key
        else:
            raise HTTPException(401, "Unsupported token")
        return jwt.decode(token, key, algorithms=[alg], audience="authenticated",
                          issuer=f"{s.supabase_url.rstrip('/')}/auth/v1", leeway=10)
    except jwt.PyJWTError:
        raise HTTPException(401, "Your session has expired. Please sign in again.")


def load_user(claims: dict, ip: str | None) -> User:
    # Own transaction, so a first sign-in is saved even if the request later fails.
    with tx() as conn:
        meta = claims.get("user_metadata") or {}
        created = conn.execute(
            "insert into users (id, email, full_name) values (%s, %s, %s) on conflict do nothing returning id",
            (claims["sub"], claims.get("email", ""), str(meta.get("full_name") or "")[:120])).fetchone()
        row = one(conn, """
            select u.*, p.id as patient_id, d.id as doctor_id, p.identity_verified_at is not null as verified
            from users u left join patients p on p.user_id = u.id left join doctors d on d.user_id = u.id
            where u.id = %s""", claims["sub"])
        if not row:
            raise HTTPException(403, "This email already belongs to another account. Contact the clinic.")
        user = User(str(row["id"]), row["email"], row["full_name"], row["role"], row["language"], ip,
                    str(row["patient_id"]) if row["patient_id"] else None,
                    str(row["doctor_id"]) if row["doctor_id"] else None, row["verified"])
        if created:
            from .audit import audit
            audit(conn, user, "account.created", "user", user.id)
    if not row["is_active"]:
        raise HTTPException(403, "This account is disabled.")
    if settings().staff_mfa_required and user.role in STAFF and claims.get("aal") != "aal2":
        raise HTTPException(403, "MFA_REQUIRED")
    return user


def optional_user(request: Request, authorization: str | None = Header(None)) -> User | None:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    return load_user(decode(authorization[7:]), request.client.host if request.client else None)


def current_user(user: User | None = Depends(optional_user)) -> User:
    if not user:
        raise HTTPException(401, "Please sign in.")
    return user


def require(*roles: str):
    def check(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(403, "Your role does not allow this action.")
        return user
    return check


def require_patient(user: User = Depends(require("patient"))) -> User:
    if not user.patient_id:
        raise HTTPException(409, "PROFILE_REQUIRED")
    return user


def patient_access(conn, user: User, patient_id: str, clinical: bool) -> None:
    """Raises unless this user may see this patient. clinical=True covers notes, reports and prescriptions."""
    if user.role == "patient":
        ok = user.patient_id == str(patient_id)
        if ok and clinical and not user.identity_verified:
            raise HTTPException(403, "IDENTITY_REQUIRED")
    elif user.role == "doctor":
        ok = bool(user.doctor_id) and one(
            conn, "select 1 from appointments where patient_id = %s and doctor_id = %s limit 1",
            patient_id, user.doctor_id) is not None
    elif user.role == "nurse":
        ok = True
    elif user.role in ("receptionist", "admin"):
        ok = not clinical
    else:
        ok = False
    if not ok:
        raise HTTPException(403, "You do not have access to this patient record.")


@lru_cache
def redis_client() -> redis.Redis:
    return redis.Redis.from_url(settings().redis_url, socket_timeout=2)


def rate_limit(name: str, key: str, limit: int, seconds: int) -> None:
    k = f"rl:{name}:{key}"
    r = redis_client()
    count = r.incr(k)
    if count == 1:
        r.expire(k, seconds)
    if count > limit:
        raise HTTPException(429, "Too many requests. Please wait a moment.")


# scope="function": commit before the response is sent, so a client never sees success for a failed commit.
DB = Depends(get_db, scope="function")
