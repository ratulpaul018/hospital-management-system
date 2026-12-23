-- HealthCare AI: core schema. Runs on Supabase Postgres or the bundled local Postgres.
create schema if not exists extensions;
create extension if not exists vector     with schema extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_trgm    with schema extensions;
set search_path = public, extensions;

create type user_role as enum ('patient','doctor','receptionist','nurse','admin','auditor');
create type appt_status as enum ('confirmed','checked_in','in_consultation','completed','cancelled','no_show');
create type kb_collection as enum ('clinic_info','clinical_approved','internal');
create type kb_status as enum ('draft','pending','approved','archived');
create type outbox_status as enum ('pending','dispatched','delivered','failed','dead','skipped');

-- id equals the Supabase Auth user id. The role lives here, never in user-editable metadata.
create table users (
  id uuid primary key,
  email text not null unique,
  full_name text not null default '',
  role user_role not null default 'patient',
  language text not null default 'en' check (language in ('en','bn')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table specialties (
  id int generated always as identity primary key,
  name text not null unique,
  name_bn text not null
);

create table doctors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id),
  full_name text not null,
  title text not null,
  specialty_id int not null references specialties(id),
  qualifications text not null default '',
  bio text not null default '',
  consultation_minutes int not null default 20 check (consultation_minutes between 5 and 180),
  fee_bdt numeric(10,2) check (fee_bdt >= 0),
  is_active boolean not null default true
);

create table doctor_schedules (
  id bigint generated always as identity primary key,
  doctor_id uuid not null references doctors(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6), -- 0 = Monday
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);

create table doctor_time_off (
  id bigint generated always as identity primary key,
  doctor_id uuid not null references doctors(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (ends_at > starts_at)
);

create table services (
  id int generated always as identity primary key,
  name text not null unique,
  name_bn text not null default '',
  description text not null default '',
  price_bdt numeric(10,2) check (price_bdt >= 0),
  is_active boolean not null default true
);

create table patients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id),
  full_name text not null,
  date_of_birth date,
  sex text check (sex in ('female','male','other')),
  phone text,
  email text,
  address text,
  blood_group text,
  emergency_contact text,
  identity_verified_at timestamptz,
  identity_method text,
  possible_duplicate_of uuid references patients(id),
  created_at timestamptz not null default now()
);
create index on patients (phone);
create index on patients (lower(full_name), date_of_birth);

create table consents (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients(id) on delete cascade,
  kind text not null check (kind in ('privacy','ai_processing','messaging')),
  granted boolean not null,
  policy_version text not null,
  created_at timestamptz not null default now()
);
create index on consents (patient_id, kind, id desc);

create table identity_codes (
  user_id uuid primary key references users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id),
  doctor_id uuid not null references doctors(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  visit_type text not null default 'Consultation' check (visit_type in ('Consultation','Follow-up','Review')),
  status appt_status not null default 'confirmed',
  serial_no int not null,
  source text not null default 'web' check (source in ('web','assistant','front_desk')),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- The database itself makes double booking impossible, whatever the application does.
  constraint no_doctor_overlap exclude using gist
    (doctor_id with =, tstzrange(starts_at, ends_at) with &&) where (status not in ('cancelled','no_show')),
  constraint no_patient_overlap exclude using gist
    (patient_id with =, tstzrange(starts_at, ends_at) with &&) where (status not in ('cancelled','no_show'))
);
create index on appointments (starts_at);
create index on appointments (patient_id, starts_at);

create table reviews (
  appointment_id uuid primary key references appointments(id) on delete cascade,
  doctor_id uuid not null references doctors(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  created_at timestamptz not null default now()
);

-- Columns ending in _enc hold AES-256-GCM ciphertext written by the API.
create table consultations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references appointments(id),
  patient_id uuid not null references patients(id),
  doctor_id uuid not null references doctors(id),
  notes_enc text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table prescriptions (
  id uuid primary key default gen_random_uuid(),
  consultation_id uuid not null references consultations(id),
  patient_id uuid not null references patients(id),
  doctor_id uuid not null references doctors(id),
  status text not null default 'draft' check (status in ('draft','signed','void')),
  content_enc text not null,
  signed_at timestamptz,
  signed_by uuid references users(id),
  content_sha256 text,
  created_at timestamptz not null default now(),
  check (status = 'draft' or (signed_at is not null and signed_by is not null))
);
create index on prescriptions (patient_id);

create function guard_signed_prescription() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'signed prescriptions cannot be deleted'; end if;
    return old;
  end if;
  if old.status = 'void' then raise exception 'void prescriptions cannot change'; end if;
  if old.status = 'signed' and (new.status <> 'void'
     or (new.content_enc, new.signed_at, new.signed_by, new.content_sha256, new.doctor_id, new.patient_id, new.consultation_id)
        is distinct from
        (old.content_enc, old.signed_at, old.signed_by, old.content_sha256, old.doctor_id, old.patient_id, old.consultation_id)) then
    raise exception 'signed prescriptions are immutable; void it and write a new one';
  end if;
  return new;
end $$;
create trigger prescriptions_immutable before update or delete on prescriptions
  for each row execute function guard_signed_prescription();

create table follow_ups (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id),
  doctor_id uuid not null references doctors(id),
  appointment_id uuid references appointments(id),
  due_date date not null,
  note_enc text not null default '',
  status text not null default 'pending' check (status in ('pending','done','cancelled')),
  created_at timestamptz not null default now()
);
create index on follow_ups (status, due_date);

create table documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id),
  kind text not null check (kind in ('lab_report','imaging','referral','other')),
  title text not null,
  filename text not null,
  mime text not null,
  size_bytes int not null,
  content_enc bytea not null,
  shared_with_patient boolean not null default false,
  viewed_at timestamptz,
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index on documents (patient_id, created_at desc);

create table intake_forms (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id),
  appointment_id uuid references appointments(id),
  status text not null default 'submitted' check (status in ('submitted','reviewed')),
  answers_enc text not null,
  needs_attention boolean not null default false,
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table messages (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients(id),
  sender_id uuid not null references users(id),
  from_patient boolean not null,
  body_enc text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on messages (patient_id, id);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id),
  patient_id uuid references patients(id),
  token_hash text not null,
  language text not null default 'en',
  ai_consent boolean not null default false,
  handled_by text not null default 'ai' check (handled_by in ('ai','human')),
  state jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table conversation_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','staff')),
  body_enc text not null,
  agent text,
  sources jsonb not null default '[]',
  quick_replies jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index on conversation_messages (conversation_id, id);

create table escalations (
  id uuid primary key default gen_random_uuid(),
  ref int generated always as identity unique,
  conversation_id uuid references conversations(id),
  patient_id uuid references patients(id),
  urgency text not null check (urgency in ('emergency','urgent')),
  status text not null default 'open' check (status in ('open','acknowledged','resolved')),
  detected_by text not null,
  matched text[] not null default '{}',
  summary_enc text not null,
  sla_due_at timestamptz not null,
  level int not null default 1,
  acknowledged_by uuid references users(id),
  acknowledged_at timestamptz,
  resolved_by uuid references users(id),
  resolved_at timestamptz,
  resolution_enc text,
  created_at timestamptz not null default now()
);
create index on escalations (status, sla_due_at);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text not null,
  patient_id uuid references patients(id),
  conversation_id uuid references conversations(id),
  assigned_role user_role not null default 'receptionist',
  status text not null default 'open' check (status in ('open','done')),
  done_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table kb_documents (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid(), -- all versions of one document
  version int not null default 1,
  collection kb_collection not null,
  title text not null,
  source_name text not null default '',
  content text not null,
  status kb_status not null default 'pending',
  expires_at date,
  created_by uuid references users(id),
  approved_by uuid references users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (group_id, version)
);
create unique index one_approved_version on kb_documents (group_id) where status = 'approved';

create table kb_chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references kb_documents(id) on delete cascade,
  idx int not null,
  content text not null,
  embed_model text,
  embedding vector(768),
  tsv tsvector generated always as (to_tsvector('simple', content)) stored
);
create index on kb_chunks using gin (tsv);
create index on kb_chunks using hnsw (embedding vector_cosine_ops);
create index on kb_chunks (document_id);

create table notification_templates (
  event_type text not null,
  language text not null check (language in ('en','bn')),
  subject text not null,
  body text not null,
  approved boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (event_type, language)
);

-- Transactional outbox: an event is written in the same transaction as the change that caused it.
create table outbox_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  channel text not null default 'email' check (channel in ('email','sms')),
  recipient text not null,
  subject text not null,
  body text not null,
  dedupe_key text not null unique,
  status outbox_status not null default 'pending',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  dispatched_at timestamptz,
  delivered_at timestamptz
);
create index on outbox_events (status, next_attempt_at);

create table app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table ai_events (
  id bigint generated always as identity primary key,
  conversation_id uuid references conversations(id) on delete set null,
  agent text not null,
  intent text,
  provider text not null,
  grounded boolean,
  escalated boolean not null default false,
  injection_suspected boolean not null default false,
  latency_ms int not null,
  created_at timestamptz not null default now()
);

create table audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text not null,
  action text not null,
  entity text not null,
  entity_id text,
  ip text,
  meta jsonb not null default '{}'
);
create index on audit_logs (at desc);
create function audit_append_only() returns trigger language plpgsql as $$
begin raise exception 'audit_logs is append-only'; end $$;
create trigger audit_no_change before update or delete on audit_logs for each row execute function audit_append_only();
create trigger audit_no_truncate before truncate on audit_logs for each statement execute function audit_append_only();

-- Row Level Security: enabled with no policies, so the browser-side publishable key can read nothing.
-- All access goes through the API, which checks role and ownership on every request.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on tables from anon, authenticated';
  end if;
end $$;
