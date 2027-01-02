/** Who belongs to which hospital. Staff see their own hospital only; a staff account with no hospital sees nothing. */
import type { User } from "./auth.ts";
import { one, type Tx } from "./db.ts";
import { ApiError } from "./errors.ts";

/** SQL condition: this patient has visited, booked or been registered at the hospital, also under a record that was merged into this one. `patient` is a column or a value. */
export const atHospital = (tx: Tx, patient: ReturnType<Tx> | string, hospitalId: string | null) => tx`(
  exists (select 1 from appointments ha where ha.patient_id = ${patient} and ha.hospital_id = ${hospitalId}::uuid)
  or exists (select 1 from patients hp where (hp.id = ${patient} or hp.merged_into = ${patient}) and hp.registered_hospital_id = ${hospitalId}::uuid))`;

export function myHospital(user: User): string {
  if (!user.hospital_id) throw new ApiError(403, "Your account is not assigned to a hospital yet. Ask an administrator.");
  return user.hospital_id;
}

/** The hospital looking after this patient now: the next visit, else the latest one, else where they were registered. */
export async function patientHospital(tx: Tx, patientId: string | null): Promise<string | null> {
  if (!patientId) return null;
  const visit = await one(tx`select hospital_id from appointments where patient_id::text = ${patientId} and status <> 'cancelled'
    order by (starts_at > now()) desc, abs(extract(epoch from starts_at - now())) limit 1`);
  return visit?.hospital_id ?? (await one(tx`select registered_hospital_id as hospital_id from patients where id::text = ${patientId}`))?.hospital_id ?? null;
}

/** Which clinical cases (table alias e) a person may see and handle. A case with no hospital, such as a visitor's
 * emergency, is open to every doctor and nurse, so that nobody who needs help waits for a hospital to be found. */
export const caseScope = (tx: Tx, user: User) => user.role === "nurse" ? tx`(e.hospital_id is null or e.hospital_id = ${user.hospital_id}::uuid)`
  : user.role === "doctor" ? tx`(e.hospital_id is null
      or exists (select 1 from doctor_hospitals dh where dh.doctor_id = ${user.doctor_id}::uuid and dh.hospital_id = e.hospital_id and dh.is_active)
      or exists (select 1 from appointments ha where ha.patient_id = e.patient_id and ha.doctor_id = ${user.doctor_id}::uuid))`
  : tx`false`;

/** Which live chats (table alias c) a person may see: by the hospitals the patient goes to. Visitors' chats are open to all staff. */
export const chatScope = (tx: Tx, user: User) => tx`(
  (not exists (select 1 from appointments ha where ha.patient_id = c.patient_id)
    and not exists (select 1 from patients hp where hp.id = c.patient_id and hp.registered_hospital_id is not null))
  or ${user.role === "doctor" ? tx`exists (select 1 from appointments ha where ha.patient_id = c.patient_id and ha.doctor_id = ${user.doctor_id}::uuid)`
    : atHospital(tx, tx`c.patient_id`, user.hospital_id)})`;

/** The hospitals an account works at: as front desk or nurse, or as a doctor who sits there. */
const worksAt = (tx: Tx, userId: ReturnType<Tx> | string) => tx`(select hm.hospital_id from hospital_members hm where hm.user_id = ${userId}
  union select dh.hospital_id from doctor_hospitals dh join doctors wd on wd.id = dh.doctor_id where wd.user_id = ${userId} and dh.is_active)`;

/** SQL condition: the person in table alias u lets this sender write to them. Whether the two roles may write to each other
 * at all is decided before this. "Care team and clinic staff" means doctors, nurses and front desk, not administrators or patients. */
export const accepts = (tx: Tx, sender: User) => sender.role === "admin" ? tx`u.message_privacy in ('everyone', 'admin_only')`
  : sender.role === "patient" ? tx`u.message_privacy = 'everyone'`
  : tx`(u.message_privacy = 'everyone' or (u.message_privacy = 'care_team' and (u.role in ('patient', 'admin')
      or exists (select 1 from ${worksAt(tx, tx`u.id`)} a join ${worksAt(tx, sender.id)} b using (hospital_id)))))`;
