# Project blueprint

## 1. What it does
A clinic website with online booking, a patient portal, workspaces for doctors, nurses, reception and administrators, an AI assistant that handles administration only, and automatic reminders. English and Bangla.

**The main rule:** the AI never diagnoses, prescribes, or explains test results. Such questions become a case for a doctor or nurse.

## 2. Architecture

```mermaid
flowchart LR
  P[Patient or staff browser] -->|HTTPS| W[Website: Next.js on Vercel]
  P -->|sign-in| SA[Supabase Auth]
  P -->|API calls| A[Supabase Edge Function: api]
  A -->|checks token| SA
  A --> DB[(Supabase Postgres + pgvector)]
  A --> G[AI agents]
  G --> S[Safety rules]
  G --> R[Search in approved documents]
  R --> DB
  G -.optional.-> L[Claude or OpenAI]
  C[Supabase Cron, every minute] -->|reminders, repeated alerts| A
  A -->|notification| N[n8n]
  N -->|email or SMS| M[Mail or SMS provider]
  N -->|result| A
```

This follows the project sketch: Supabase Postgres holds the data, n8n is the delivery engine with logs, RAG answers general questions, and treatment questions go to clinic staff.

## 3. Roles

| Role | Can see and do |
|---|---|
| Patient | Own appointments, messages, signed prescriptions and shared reports. Records open only after an identity check |
| Doctor | Own patients, consultations, prescriptions, clinical cases, document approval |
| Nurse | All clinical records, clinical cases, intake forms |
| Receptionist | Bookings, registration, chats and tasks. No clinical data |
| Admin | Users, clinic setup, automation, audit log, AI switch. No clinical data |
| Auditor | Audit log, automation and knowledge, read only |

**Getting a role:** anyone can sign up as a patient, a doctor or staff. Patients get in at once. A doctor or staff sign-up stays a patient account, and sees only a waiting page, until an administrator approves it in **Users**. Administrators are a fixed list in the database (`private.admin_emails`): nobody can sign up as one, and nobody can be made one in the website. The database refuses both shortcuts itself.

## 4. Main workflows

**Booking:** choose doctor, choose a free time, confirm. The database itself refuses two visits for one doctor at the same time.

**Chat message:**

```mermaid
flowchart TD
  M[Message] --> S{Safety rules}
  S -->|emergency words| E[Show 999 and open an emergency case]
  S -->|clinical question| Q[Ask one screening question]
  Q -->|clear no| U[Urgent case, 60 minutes]
  Q -->|yes or unclear| E
  S -->|nothing found| I[Find the topic]
  I --> AG[Appointment, intake, follow-up, support, administrative or receptionist agent]
  AG --> O[Output check] --> R[Reply]
  E --> D[Doctor or nurse takes and closes the case]
  U --> D
```

A language model may raise the urgency. It can never lower it. Cases that nobody takes are alerted again until level 5.

**Notifications:** the event is saved in the same database step as the booking. The backend hands it to n8n straight away, with the every-minute schedule as backup, n8n sends it and reports back. Messages that are ready together go to n8n in one call. Failures are retried up to five times with growing pauses, then shown to the administrator.

**After a visit:** when a doctor signs a prescription with reminder times, the patient gets an email at each time. It names no medicine; the name and dose show after sign-in on the page My care, where the patient can mark a dose as taken or turn a reminder off. Voiding the prescription stops its reminders. The day after a visit the patient is asked "better, the same or worse?". "Worse" opens an urgent case, and red-flag words open an emergency case.

**Questions:** a patient writes to one doctor they have booked with, to the nurses and front desk, or to the administrators. Only that side can read it. That side gets an email, and one more after 24 hours without an answer. Red-flag words open an emergency case whoever the message was for. The AI never answers these questions.

**Phone and video appointments:** for a phone appointment the doctor calls the patient. For video, the n8n workflow keeps a Google Calendar event with a Meet link in step with the appointment. The event has no patient name, and only the patient and the doctor see the link.

**Knowledge (RAG):** upload, approval by a second person, split into sections, keyword search plus optional meaning search. Answers use only approved, unexpired documents that the reader's role may see, and name the source. With no good source, the assistant says it does not know and offers a person.

## 5. AI agents

| Agent | Job |
|---|---|
| Receptionist | Greeting, menu, hand-over to a person |
| Appointment | Free times, booking, moving, cancelling |
| Intake | Sends the patient to the intake form |
| Patient support | Answers from approved documents, services and prices |
| Follow-up | Upcoming visits and follow-ups |
| Administrative | Creates a task for the front desk |
| Escalation | Emergency and clinical cases |

Each agent has a fixed list of allowed tools (`PERMISSIONS` in `supabase/functions/api/agents.ts`).

## 6. Database

```mermaid
erDiagram
  users ||--o| patients : "is"
  users ||--o| doctors : "is"
  specialties ||--o{ doctors : has
  doctors ||--o{ doctor_schedules : works
  doctors ||--o{ doctor_time_off : takes
  patients ||--o{ appointments : books
  doctors ||--o{ appointments : sees
  appointments ||--o| consultations : has
  appointments ||--o| reviews : gets
  appointments ||--o| check_ins : "asked after"
  appointments ||--o| video_calls : has
  consultations ||--o{ prescriptions : creates
  prescriptions ||--o{ medicine_reminders : sets
  medicine_reminders ||--o{ medicine_doses : "taken as"
  patients ||--o{ follow_ups : has
  patients ||--o{ documents : has
  patients ||--o{ intake_forms : fills
  patients ||--o{ messages : exchanges
  patients ||--o{ consents : gives
  patients ||--o{ conversations : starts
  conversations ||--o{ conversation_messages : contains
  conversations ||--o{ escalations : raises
  conversations ||--o{ tasks : creates
  kb_documents ||--o{ kb_chunks : "split into"
```

Also: `services`, `identity_codes`, `notification_templates`, `outbox_events`, `ai_events`, `app_settings`, `audit_logs`, `rate_limits` and `private.scheduler`. Full definition: `supabase/migrations/`.

## 7. API
All addresses start with `https://YOUR-REF.supabase.co/functions/v1/api`.

| Group | Purpose |
|---|---|
| `/public` | Clinic details, doctors, free times, services |
| `/me` | Profile, consent, identity check, reminders, My care, medicines, check-ins |
| `/appointments` | List, book, move, status, review |
| `/patients`, `/documents`, `/intake` | Records, files, intake forms |
| `/clinical` | Visit notes, prescriptions, follow-ups |
| `/assistant` | AI chat |
| `/messages`, `/conversations`, `/escalations`, `/tasks` | Staff communication |
| `/knowledge` | Documents and search test |
| `/admin` | Users, doctors, services, monitoring, audit, export |
| `/automation/n8n`, `/notifications`, `/metrics` | Result reports and counts for n8n. A shared secret is required |
| `/jobs/run` | The every-minute schedule. A secret kept in the database is required |

## 8. Security

- Sign-in by Supabase Auth, with two-step sign-in. Roles are stored on the server only, never taken from the browser.
- Row-level security is on for every table with no public access, so the browser cannot read the database directly. Only the Edge Function can.
- Supabase's secret key and the encryption key exist only inside Supabase. The website build stops if a secret key is entered by mistake.
- Only the website's own address may call the backend from a browser, and requests are limited per person, per chat and per address.
- Clinical text and files are encrypted (AES-256-GCM) before they reach the database.
- Names, phone numbers and emails are masked before text goes to an AI provider, and only with the patient's consent.
- Opening a record, changing a role, signing and approving are written to an audit log that cannot be edited.
- The assistant treats messages and documents as data, so instructions hidden in them are not followed.

**Known limits:** a person with administrator access to the Supabase project can read its settings and therefore the data. The masking of names is automatic and not perfect. Email is not encrypted from end to end, so notifications contain no clinical details.

## 9. Testing
- 126 safety checks in English, Bangla and Banglish.
- 65 end-to-end tests against a local Supabase: access per role, false tokens, double booking, prescriptions, emergency handling, prompt injection, request limits, knowledge approval, uploads up to 10 MB, identity codes and the schedule.
- 32 screens opened in a browser as each kind of user, and the version 3 patient care screens as patient, doctor and administrator.
- Compared with version 1: free times are the same in 200 random schedules, the safety rules give the same levels for 20,000 random messages, and each version can read what the other encrypted.
- The n8n workflow in a real n8n (2.50.20) together with the backend: delivery, failures and retries, a repeated call, test mode, a stopped schedule and a backend that does not answer. A test mail server stood in for Gmail.
- Its video steps in the same way: making, moving and removing a video link, and Google not answering. A stand-in took the place of Google Calendar.
- Asking the AI provider, with a stand-in.

**Not tested yet:** a real Supabase cloud project, a real Vercel deployment, a paid AI provider, importing through n8n's own page, sending through a real Gmail account, making a link in a real Google Calendar and joining the call, a real SMS gateway, Google sign-in, voice input, and many users at the same time.

## 10. Milestones

| Step | State |
|---|---|
| Version 1: everything above, on a server with Docker | Replaced |
| Version 2: backend on Supabase, website on Vercel | Built and tested on one computer |
| Go live with test data on your Supabase and Vercel | Needs your accounts |
| Version 3: automatic messages through n8n | Built and tested on one computer. Import the file in `n8n/` |
| Version 3: reminders, care after a visit, questions, phone and video | Built and tested on one computer |
| Medical and legal sign-off, staff training | Needs your clinic |
| Pilot with a small group of patients | After sign-off |
| Later ideas: WhatsApp, automatic phone calls, reading scanned reports, payments | Not started |
