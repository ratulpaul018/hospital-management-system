import type { Row } from "./app";

/** What the clinic calls each account role. */
export const ROLE: Record<string, string> = { patient: "Patient", doctor: "Doctor", receptionist: "Front desk", nurse: "Nurse", admin: "Administrator", auditor: "Auditor (read only)", system: "System" };
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Audit log codes in plain words. */
export const ACTION: Record<string, string> = {
  "account.created": "Account created", "account.signed_in": "Signed in", "account.signed_out": "Signed out",
  "appointment.booked": "Appointment booked", "appointment.rescheduled": "Appointment moved", "appointment.restored": "Cancelled appointment restored", "appointment.checked_in": "Patient checked in",
  "appointment.in_consultation": "Consultation started", "appointment.completed": "Visit completed", "appointment.cancelled": "Appointment cancelled", "appointment.no_show": "Marked as no-show",
  "appointment.undo_checked_in": "Check-in undone", "appointment.undo_no_show": "No-show undone", "check_in.answered": "Patient answered the after-visit question",
  "clinic.changed": "Clinic details changed", "clinic.hours_changed": "Opening hours changed", "consent.changed": "Patient changed a consent", "consultation.saved": "Consultation notes saved",
  "conversation.closed": "Live chat closed", "conversation.replied": "Replied in live chat", "conversation.viewed": "Live chat opened",
  "doctor.saved": "Doctor saved", "doctor.profile_saved": "Doctor changed own profile", "doctor.time_off": "Doctor leave added", "doctor.time_off_cancelled": "Doctor leave removed",
  "document.opened": "Report opened", "document.shared": "Report shared with the patient", "document.uploaded": "Report uploaded",
  "escalation.opened": "Clinical case opened", "escalation.acknowledged": "Clinical case taken", "escalation.released": "Clinical case handed back", "escalation.resolved": "Clinical case resolved",
  "follow_up.created": "Follow-up scheduled", "follow_up.done": "Follow-up done", "identity.code_sent": "Identity code sent", "identity.failed": "Wrong identity code", "identity.verified": "Identity confirmed by code", "identity.verified_in_person": "Photo ID checked",
  "intake.submitted": "Intake form sent", "intake.reviewed": "Intake form reviewed", "knowledge.submitted": "Document added", "knowledge.approved": "Document approved", "knowledge.archived": "Document archived", "knowledge.reindexed": "Search index rebuilt",
  "medicine.reminder_changed": "Medicine reminder changed", "message.sent": "Message sent", "ai_memory.saved": "Assistant memory saved", "ai_memory.cleared": "Assistant memory cleared", "patient.merged": "Duplicate patient records merged", "patient.compared": "Possible duplicate records compared", "message.direct_sent": "Message sent to a colleague", "messaging.privacy_changed": "Messaging privacy changed", "message.closed": "Message marked as answered", "notification.retried": "Notification retried", "patient.created": "Patient registered",
  "prescription.drafted": "Prescription draft saved", "prescription.signed": "Prescription signed", "prescription.voided": "Prescription voided", "profile.saved": "Patient profile saved", "record.viewed": "Patient record opened",
  "report.exported": "Appointments report downloaded", "service.saved": "Service saved", "task.created": "Task created", "task.done": "Task done", "user.changed": "User changed", "user.invited": "User invited", "user.access_approved": "Sign-up approved", "user.access_rejected": "Sign-up rejected", "visit.opened": "Visit opened",
  "ai.enabled": "AI assistant turned on", "ai.disabled": "AI assistant turned off",
};
export const actionText = (a: string) => ACTION[a] ?? (a.charAt(0).toUpperCase() + a.slice(1)).replace(/[._]/g, " ");
export const ITEM: Record<string, string> = { user: "User", session: "Sign-in", appointment: "Appointment", patient: "Patient", setting: "Setting", consultation: "Consultation", conversation: "Live chat", doctor: "Doctor", document: "Report", escalation: "Clinical case", follow_up: "Follow-up", intake_form: "Intake form", kb_document: "Knowledge document", medicine_reminder: "Medicine reminder", outbox_event: "Notification", prescription: "Prescription", report: "Report", service: "Service", task: "Task" };

export function ageOf(birth?: string | null): number | null {
  if (!birth) return null;
  const now = new Date(), b = new Date(`${birth}T00:00:00Z`);
  return now.getUTCFullYear() - b.getUTCFullYear() - (now.getUTCMonth() * 31 + now.getUTCDate() < b.getUTCMonth() * 31 + b.getUTCDate() ? 1 : 0);
}
