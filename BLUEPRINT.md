# Project blueprint

## 1. What it does
A clinic website with online booking, a patient portal, workspaces for doctors, nurses, reception and administrators, an AI assistant that handles administration only, and automatic reminders. English and Bangla.

**The main rule:** the AI never diagnoses, prescribes, or explains test results. Such questions become a case for a doctor or nurse.

## 2. Architecture

```mermaid
flowchart LR
  P[Patient or staff browser] -->|HTTPS| C[Caddy]
  C --> W[Website: Next.js]
  C --> A[API: FastAPI]
  C --> N[n8n editor]
  P -->|sign-in| SA[Supabase Auth]
  A -->|checks token| SA
  A --> DB[(Supabase Postgres + pgvector)]
  A --> G[AI agents: LangGraph]
  G --> S[Safety rules]
  G --> R[RAG: LlamaIndex]
  R --> DB
  G -.optional.-> L[Claude, OpenAI or Ollama]
  K[Worker: Celery + Redis] --> DB
  K -->|notification| N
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

**Notifications:** the event is saved in the same database step as the booking. The worker hands it to n8n, n8n sends it and reports back. Failures are retried up to five times with growing pauses, then shown to the administrator.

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

Each agent has a fixed list of allowed tools (`PERMISSIONS` in `backend/app/agents.py`).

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
  consultations ||--o{ prescriptions : creates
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

Also: `services`, `identity_codes`, `notification_templates`, `outbox_events`, `ai_events`, `app_settings` and `audit_logs`. Full definition: `supabase/migrations/`.

## 7. API
All addresses start with `/api`.

| Group | Purpose |
|---|---|
| `/public` | Clinic details, doctors, free times, services |
| `/me` | Profile, consent, identity check, reminders |
| `/appointments` | List, book, move, status, review |
| `/patients`, `/documents`, `/intake` | Records, files, intake forms |
| `/clinical` | Visit notes, prescriptions, follow-ups |
| `/assistant` | AI chat |
| `/messages`, `/conversations`, `/escalations`, `/tasks` | Staff communication |
| `/knowledge` | Documents and search test |
| `/admin` | Users, doctors, services, monitoring, audit, export |
| `/automation/n8n` | Result reports from n8n. Closed to the internet |

## 8. Security

- Sign-in by Supabase Auth, with two-step sign-in. Roles are stored on the server only, never taken from the browser.
- Row-level security is on for every table with no public access, so the browser cannot read the database directly.
- Clinical text and files are encrypted (AES-256-GCM) before they reach the database.
- Names, phone numbers and emails are masked before text goes to an AI provider, and only with the patient's consent.
- Opening a record, changing a role, signing and approving are written to an audit log that cannot be edited.
- The assistant treats messages and documents as data, so instructions hidden in them are not followed.

**Known limits:** a person with full access to the server can read `.env` and therefore the data. The masking of names is automatic and not perfect. Email is not encrypted from end to end, so notifications contain no clinical details.

## 9. Testing
- 125 safety checks in English, Bangla and Banglish.
- 51 end-to-end API tests: access per role, double booking, prescriptions, emergency handling, prompt injection, knowledge approval, uploads.
- Six browser journeys: booking, chat, consultation, registration, staff invitation with two-step sign-in, password reset.
- Backup and restore, and recovery after a mail outage.

**Not tested yet:** a real Supabase cloud project, a real server and domain, a paid AI provider, a real SMS gateway, Google sign-in, voice input, and many users at the same time.

## 10. Milestones

| Step | State |
|---|---|
| Version 1: everything above | Built and tested on one computer |
| Go live with test data on your Supabase and server | Needs your accounts |
| Medical and legal sign-off, staff training | Needs your clinic |
| Pilot with a small group of patients | After sign-off |
| Version 2 ideas: WhatsApp, phone calls, reading scanned reports, payments | Not started |
