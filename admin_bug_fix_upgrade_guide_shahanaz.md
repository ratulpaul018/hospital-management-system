# Admin Interface Fix & Upgrade Guide (Phase 1 & 2)

- **Project:** HealthCare AI — Hospital Management System (Visionary 5)
- **Target Site:** https://healthcare-ai-clinic.vercel.app
- **Owner / Tested by:** Shahanaz (Admin Bug Track — Staff interface fixes excluded)
- **Baseline Source:** `Admin_Bug_Documentation.pdf` (27 Dec 2026) & `Admin Interface Fix & Upgrade Guide (Phase 1 & 2).pdf`
- **Date:** 28 December 2026

## Scope & Guardrails
- Work **strictly** on the Admin bug track; exclude `staff_interface_fix_upgrade_guide_phase_1_2.md` and Identity Verification work in progress.
- Keep patient clinical data (prescriptions, diagnoses, report contents) hidden from Admin.
- Keep own-account self-lockout protection in `Users` and preserve existing Supabase/HMS schema & auth/health checks.
- Do not expose secrets, API keys, passwords, or client-side role bypasses.

## Phase 1: Critical Security, Auth & Automation Fixes

| ID | Area & Bug | Severity | Required Fix | Verification |
| :--- | :--- | :--- | :--- | :--- |
| **ADM-01** | Login Role Check | Critical | Validate selected role against backend/JWT claims; reject mismatches with a clear error instead of silently opening Staff workspace; review sign-out role reset. | Staff login with Admin selected returns a clear rejection. |
| **ADM-02** | Users Page RBAC & Isolation | Critical | Separate patient accounts from staff/admin management; require explicit confirmation before role changes or disable actions; keep own-account protection. | Admin cannot casually alter or disable admins/patients without confirmation. |
| **ADM-03** | n8n Webhook & Spam | Critical | Fix n8n webhook HTTP 404/connection state; enforce idempotency keys to stop 10x/3x duplicate escalation/report alerts; guard or explain "Retry now"; add filters, pagination, and daily summary. | Test event delivers once; no 10x/3x burst duplicate alerts. |
| **ADM-04** | Notification Sync | High | Align header badge count with undelivered/unread items, show timestamps, and add a "Mark as read" action. | Badge matches panel count after marking read. |

## Phase 2: Data Integrity, Clinical Ops & UX Upgrades

| ID | Page / Issue | Severity | Required Fix | Verification |
| :--- | :--- | :--- | :--- | :--- |
| **ADM-05** | Patients Deduplication | High | Make duplicate flagging deterministic; add merge/resolve flow; add instant search feedback; review full phone/DOB exposure in list view. | Identical patients flag consistently and merge safely. |
| **ADM-06** | Clinic Setup (~15s Load) | High | Add loading indicators; clean doctor names/titles and fees; include doctors with today's appointments; add Cancel button; block Friday shift selection; add opening hours & Friday closure editor. | Immediate loading state; valid hours and doctor roster. |
| **ADM-07** | Appointments Controls | High | Add check-in, reschedule, and cancel actions; open appointment details on row click; add late/no-show states; fix serial numbering and Friday "clinic closed" state. | Admin manages visits; Friday clearly shows closed. |
| **ADM-08** | Audit Log Readability | High | Replace raw codes/JSON with plain-language labels; record login/logout and admin actions; add "no results" state, pagination, date filter, and person filter. | Searching login shows events or empty-state notice. |
| **ADM-09** | Knowledge Base | Medium | Hide `EMBEDDING_PROVIDER not configured` from admins; deduplicate search results; fix title/version overlap; add owner, approval queue, and expiry/review dates. | Unique search results; clean typography; no dev error. |
| **ADM-10** | Overview Metrics & Switch | Medium | Fix `$0/0%` and `00` formatting; add doctor count card; make KPI cards clickable; replace raw lowercase activity; move global "Turn AI off" to Settings with confirmation. | No AI kill switch on Overview; clean KPIs. |
| **ADM-11** | Settings & Localization | Medium / Low | Expand Settings (profile, clinic info, password, sessions, AI toggle); hide unconfigured Google sign-in button; finish Bangla body and subtitle translations. | Settings holds core controls; Bangla copy is consistent. |

## Audit UI & Architecture Notes
- **Sign-in:** Hide or disable "Google sign-in is not set up yet" before launch; avoid personal test emails.
- **Profile / Settings:** Warn when mobile number and emergency contact match; clearly separate Save labels for Profile vs. Consent.

## Execution Order
1. Fix n8n webhook & stop duplicate alerts (`ADM-03`)
2. Verify role selector against account role at login (`ADM-01`)
3. Make duplicate patient flagging consistent & add merge (`ADM-05`)
4. Add confirmation & separate patient accounts in Users (`ADM-02`)
5. Plain-language audit log with login/admin events (`ADM-08`)
6. Loading states on slow pages (`ADM-06`)
7. Opening hours & clean doctor list (`ADM-06`)
8. Move "Turn AI off" to Settings with confirmation (`ADM-10` / `ADM-11`)

## Backlog & Re-Test Items
- **Deferred / Missing:** Messages inbox, admin AI chat/voice assistant, revenue/fee analytics, per-doctor load, add/delete service, clinic backup/export, invite status/resend, audit export.
- **Re-test after fixes:** Sending invites, role/disable confirmation prompts, saving new doctors, archiving/approving documents, appointment actions, AI-off behavior, 2FA setup, and "Retry now" outcome.

## Copy-Ready AI Prompt

```text
You are a senior full-stack engineer, QA lead, and security reviewer working on the HealthCare AI - Hospital Management System (https://healthcare-ai-clinic.vercel.app).

Scope rule: Work strictly on the Admin bug track owned by Shahanaz (based on Admin Interface Fix & Upgrade Guide (Phase 1 & 2).pdf, source: Admin_Bug_Documentation.pdf, 27 Dec 2026). Exclude Staff interface fixes (staff_interface_fix_upgrade_guide_phase_1_2.md). Preserve existing privacy boundaries (patient clinical data hidden from Admin) and own-account self-lockout protection in Users.

Execute fixes in this exact order:
1. ADM-03 (Critical): Fix n8n webhook HTTP 404/connection state; enforce idempotency keys to stop 10x/3x duplicate escalation/report alerts; guard or explain "Retry now"; add filters, pagination, and daily summary.
2. ADM-01 (Critical): Validate selected login role against backend/JWT claims; reject mismatches with a clear error instead of silently opening Staff workspace; review sign-out role reset.
3. ADM-05 (High): Make duplicate patient flagging deterministic; add merge/resolve flow; add instant search feedback; review full phone/DOB exposure in list view.
4. ADM-02 (Critical): Separate patient accounts from staff/admin management; require explicit confirmation before role changes or disable actions; keep own-account protection.
5. ADM-08 (High): Replace raw codes/JSON in Audit log with plain-language labels; record login/logout and admin actions; add "no results" state, pagination, date filter, and person filter.
6. ADM-06 (High): Add loading indicators on Clinic setup (~15s load); clean doctor names/titles and fees; include doctors with today's appointments; add Cancel button; block Friday shift selection; add opening hours & Friday closure editor.
7. ADM-07 (High): Add check-in, reschedule, and cancel actions on Appointments; open appointment details on row click; add late/no-show states; fix serial numbering and Friday "clinic closed" state.
8. ADM-10 & ADM-11 (Medium/Low): Fix $0/0% and 00 formatting, add doctor count card, make KPI cards clickable, replace raw lowercase activity, and move global "Turn AI off" to Settings with confirmation. Expand Settings (profile, clinic info, password, sessions, AI toggle), hide unconfigured Google sign-in button, and finish Bangla body/subtitle translations.
9. ADM-04 (High) & ADM-09 (Medium): Sync notification header badge with undelivered/unread items, show timestamps, add "Mark as read". On Knowledge, hide "EMBEDDING_PROVIDER not configured" from admins, deduplicate search results, fix title/version overlap, and add owner, approval queue, and expiry/review dates.

Deliverables required:
- Concrete code/config changes per item (file paths, API/auth checks, idempotency, UI states)
- Verification steps matching each ADM item
- Short note on deferred backlog (Messages inbox, admin AI chat/voice, revenue/fee analytics, per-doctor load, add/delete service, backup/export, invite status/resend, audit export) and unverified items to re-test.

Also apply these UI & architecture fixes from the project audit (excluding Identity Verification work in progress):
- Sign-in: Hide or disable "Google sign-in is not set up yet" before launch; avoid personal test emails.
- Profile/Settings: Warn when mobile number and emergency contact match; clearly separate Save labels for Profile vs. Consent.
- Keep existing Supabase/HMS schema & auth/health checks intact, and do not expose secrets or client-side role bypasses.
```
