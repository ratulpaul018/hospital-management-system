/** Verifies Supabase Auth tokens and enforces roles. Roles come from our users table only. */
import { createRemoteJWKSet, decodeJwt, decodeProtectedHeader, errors, type JWTPayload, jwtVerify } from "jose";
import { audit } from "./audit.ts";
import { config } from "./config.ts";
import { one, transaction, type Tx, sql } from "./db.ts";
import { ApiError } from "./errors.ts";
import type { Role } from "./http.ts";
import { notifyStaff } from "./notify.ts";
import { atHospital } from "./scope.ts";

export type Privacy = "everyone" | "care_team" | "admin_only";
export type User = {
  id: string; email: string; full_name: string; role: Role; language: "en" | "bn"; ip: string;
  patient_id: string | null; doctor_id: string | null; identity_verified: boolean;
  /** For front desk and nurse accounts: the hospital they work for. A manager may edit it. */
  hospital_id: string | null; hospital: string | null; is_manager: boolean;
  /** Who may write to this person. */
  message_privacy: Privacy;
  /** Asked for when signing up. It gives no rights: only the role does. */
  access_request: { requested: "staff" | "doctor"; status: "pending" | "approved" | "rejected" } | null;
};

const EXPIRED = "Your session has expired. Please sign in again.";
const jwks = createRemoteJWKSet(new URL(`${config.authUrl}/.well-known/jwks.json`));

async function verify(token: string): Promise<JWTPayload> {
  try {
    if (decodeProtectedHeader(token).alg === "HS256") {
      // Older projects sign with a shared secret this function does not hold, so Supabase Auth checks the token.
      const r = await fetch(`${config.authUrl}/user`, { headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      if (r.status >= 500) throw new ApiError(502, "Supabase Auth could not be reached.");
      const claims = decodeJwt(token);
      if (!r.ok || claims.sub !== (await r.json()).id || claims.aud !== "authenticated" || claims.iss !== config.authIssuer) throw new ApiError(401, EXPIRED);
      return claims;
    }
    const { payload } = await jwtVerify(token, jwks, { algorithms: ["ES256", "RS256"], audience: "authenticated", issuer: config.authIssuer, clockTolerance: 10, requiredClaims: ["sub", "exp"] });
    return payload;
  } catch (ex) {
    if (ex instanceof ApiError) throw ex;
    if (ex instanceof errors.JWKSTimeout || (ex instanceof TypeError && /fetch|connect/i.test(ex.message))) throw new ApiError(502, "Supabase Auth could not be reached.");
    throw new ApiError(401, EXPIRED);
  }
}

const account = (id: string) => one(sql`
  select u.*, p.id as patient_id, d.id as doctor_id, m.hospital_id, h.name as hospital, coalesce(m.is_manager, false) as is_manager, p.identity_verified_at is not null as verified,
    case when r.user_id is not null then jsonb_build_object('requested', r.requested, 'status', r.status) end as access_request
  from users u left join patients p on p.user_id = u.id left join doctors d on d.user_id = u.id
    left join hospital_members m on m.user_id = u.id and u.role in ('receptionist', 'nurse') left join hospitals h on h.id = m.hospital_id
    left join access_requests r on r.user_id = u.id where u.id = ${id}`);

export async function userFrom(header: string | undefined, ip: string): Promise<User | null> {
  if (!header?.startsWith("Bearer ")) return null;
  const claims = await verify(header.slice(7));
  const id = claims.sub!;
  let row = await account(id);
  const toUser = (): User => ({
    id: row.id, email: row.email, full_name: row.full_name, role: row.role, language: row.language, ip,
    patient_id: row.patient_id, doctor_id: row.doctor_id, identity_verified: row.verified, access_request: row.access_request,
    hospital_id: row.hospital_id, hospital: row.hospital, is_manager: row.is_manager, message_privacy: row.message_privacy,
  });
  if (!row) { // first sign-in: every new account starts as a patient, whatever it asked for
    const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
    // The person can edit user_metadata, so it only ever opens a request that an administrator decides.
    const wanted = meta.requested_role === "doctor" || meta.requested_role === "staff" ? meta.requested_role : null;
    const created = await transaction(async (tx) => {
      const made = await one(tx`insert into users (id, email, full_name)
        values (${id}, ${String(claims.email ?? "")}, ${String(meta.full_name ?? "").slice(0, 120)}) on conflict do nothing returning id`);
      if (made && wanted) {
        await tx`insert into access_requests (user_id, requested) values (${id}, ${wanted})`;
        await notifyStaff(tx, ["admin"], "access_requested", `access:${id}`, { kind: wanted });
      }
      return made;
    });
    row = await account(id);
    if (!row) throw new ApiError(403, "This email already belongs to another account. Contact the clinic.");
    if (created) await transaction((tx) => audit(tx, toUser(), "account.created", "user", id, wanted ? { requested: wanted } : {}));
  }
  if (!row.is_active) throw new ApiError(403, "This account is disabled.");
  if (config.staffMfaRequired && row.role !== "patient" && claims.aal !== "aal2") throw new ApiError(403, "MFA_REQUIRED");
  return toUser();
}

/** The patient behind this account, or a request to fill in the profile first. */
export function ownPatient(user: User): string {
  if (!user.patient_id) throw new ApiError(409, "PROFILE_REQUIRED");
  return user.patient_id;
}

/** Throws unless this user may see this patient. clinical = notes, reports and prescriptions. */
export async function patientAccess(tx: Tx, user: User, patientId: string, clinical: boolean): Promise<void> {
  let ok = false;
  if (await one(tx`select 1 from patients where id::text = ${patientId} and merged_into is not null`)) throw new ApiError(409, "This record was merged into another one. Open the record that was kept.");
  if (user.role === "patient") {
    ok = user.patient_id === patientId;
    if (ok && clinical && !user.identity_verified) throw new ApiError(403, "IDENTITY_REQUIRED");
  } else if (user.role === "doctor") {
    ok = !!user.doctor_id && !!await one(tx`select 1 from appointments where patient_id::text = ${patientId} and doctor_id = ${user.doctor_id} limit 1`);
  } else if (user.role === "nurse" || user.role === "receptionist") {
    ok = (user.role === "nurse" || !clinical) && !!await one(tx`select 1 from patients p where p.id::text = ${patientId} and ${atHospital(tx, tx`p.id`, user.hospital_id)}`);
  } else if (user.role === "admin") ok = !clinical;
  if (!ok) throw new ApiError(403, "You do not have access to this patient record.");
}

/** Counts in its own transaction, so a request that fails afterwards still counts. */
export async function rateLimit(name: string, key: string, limit: number, seconds: number): Promise<void> {
  const row = await one(sql`
    insert into rate_limits as r (key, hits, resets_at) values (${`${name}:${key}`}, 1, now() + make_interval(secs => ${seconds}))
    on conflict (key) do update set
      hits = case when r.resets_at <= now() then 1 else r.hits + 1 end,
      resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
    returning hits`);
  if (row.hits > limit) throw new ApiError(429, "Too many requests. Please wait a moment.");
}
