-- Patient care: medicine reminders, a check-in after each visit, questions to a chosen person, and phone or video visits.
-- Existing data is kept. Messages written before this version stay with the front desk and nurses.

-- ---------- medicine reminders ----------
-- One row per medicine with reminder times, written when the doctor signs. The name and dose stay encrypted in the prescription.
create table medicine_reminders (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references prescriptions(id),
  item_no int not null,                       -- position in the prescription, from 0
  patient_id uuid not null references patients(id),
  times time[] not null check (cardinality(times) between 1 and 6),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null check (ends_at > starts_at),
  is_on boolean not null default true,        -- the patient can turn it off
  unique (prescription_id, item_no)
);
create index on medicine_reminders (patient_id);
create index on medicine_reminders (ends_at);

create table medicine_doses (                 -- one row for each dose the patient marked as taken
  reminder_id uuid not null references medicine_reminders(id) on delete cascade,
  due_at timestamptz not null,
  taken_at timestamptz not null default now(),
  primary key (reminder_id, due_at)
);

-- Every dose due in a period. Only signed prescriptions count, so voiding one stops its reminders.
create function medicine_due(p_from timestamptz, p_until timestamptz, p_zone text)
returns table (reminder_id uuid, patient_id uuid, is_on boolean, due_at timestamptz) language sql stable set search_path = public as $$
  select r.id, r.patient_id, r.is_on, x.due_at
  from medicine_reminders r
  join prescriptions p on p.id = r.prescription_id and p.status = 'signed'
  cross join generate_series((p_from at time zone p_zone)::date, (p_until at time zone p_zone)::date, interval '1 day') d
  cross join unnest(r.times) t
  cross join lateral (select (d::date + t) at time zone p_zone as due_at) x
  where r.ends_at > p_from and r.starts_at < p_until
    and x.due_at >= p_from and x.due_at < p_until and x.due_at >= r.starts_at and x.due_at < r.ends_at
$$;
revoke execute on function medicine_due(timestamptz, timestamptz, text) from public, anon, authenticated;

-- ---------- check-in after a visit ----------
create table check_ins (
  appointment_id uuid primary key references appointments(id) on delete cascade,
  patient_id uuid not null references patients(id),
  answer text check (answer in ('better','same','worse')),
  note_enc text not null default '',
  asked_at timestamptz not null default now(),
  answered_at timestamptz
);
create index on check_ins (patient_id);

-- ---------- questions to a chosen person ----------
alter table messages
  add column side text not null default 'staff' check (side in ('staff','doctor','admin')),
  add column doctor_id uuid references doctors(id),
  add column answered_at timestamptz,         -- on a patient's message: when somebody replied or closed it
  add constraint message_doctor check ((side = 'doctor') = (doctor_id is not null));
update messages set answered_at = created_at where from_patient;
create index on messages (side, doctor_id, patient_id);
create index on messages (created_at) where from_patient and answered_at is null;

-- ---------- phone and video visits ----------
alter table appointments add column mode text not null default 'clinic' check (mode in ('clinic','phone','video'));

create table video_calls (                    -- kept in step with the appointment through n8n
  appointment_id uuid primary key references appointments(id) on delete cascade,
  link text,
  starts_at timestamptz,                      -- the start time the calendar has now; empty when there is no event
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text
);

do $$ declare t text; begin
  foreach t in array array['medicine_reminders','medicine_doses','check_ins','video_calls'] loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon, authenticated', t); end if;
  end loop;
end $$;

-- ---------- texts ----------
insert into notification_templates (event_type, language, subject, body, approved) values
('medicine_time','en','It is time for your medicine',E'Hello {name},\n\nIt is time for your medicine ({time}). Sign in to see which one, and to mark it as taken: {site}/app/care\n\nYou can turn reminders off on the same page.',true),
('medicine_time','bn','আপনার ওষুধের সময় হয়েছে',E'প্রিয় {name},\n\nআপনার ওষুধের সময় হয়েছে ({time})। কোন ওষুধ তা দেখতে এবং খেয়েছেন বলে চিহ্নিত করতে সাইন ইন করুন: {site}/app/care\n\nএকই পাতায় রিমাইন্ডার বন্ধ করতে পারবেন।',true),
('check_in','en','How are you after your visit?',E'Hello {name},\n\nYou visited {doctor} recently. Please tell us how you are now. It takes one minute: {site}/app/care\n\nIn an emergency do not wait for a reply. Call {emergency}.',true),
('check_in','bn','ভিজিটের পর আপনি কেমন আছেন?',E'প্রিয় {name},\n\nআপনি সম্প্রতি {doctor}-কে দেখিয়েছেন। এখন কেমন আছেন তা আমাদের জানান, এক মিনিট লাগবে: {site}/app/care\n\nজরুরি অবস্থায় উত্তরের অপেক্ষা করবেন না। {emergency} নম্বরে কল করুন।',true),
('call_soon_phone','en','Your phone appointment starts soon',E'Hello {name},\n\n{doctor} will call you at {when}. Please keep your phone near you.',true),
('call_soon_phone','bn','আপনার ফোন অ্যাপয়েন্টমেন্ট শিগগিরই শুরু হবে',E'প্রিয় {name},\n\n{when}-এ {doctor} আপনাকে কল করবেন। ফোনটি কাছে রাখুন।',true),
('call_soon_video','en','Your video appointment starts soon',E'Hello {name},\n\nYour video appointment with {doctor} starts at {when}. Sign in to join: {site}/app/appointments',true),
('call_soon_video','bn','আপনার ভিডিও অ্যাপয়েন্টমেন্ট শিগগিরই শুরু হবে',E'প্রিয় {name},\n\n{doctor}-এর সাথে আপনার ভিডিও অ্যাপয়েন্টমেন্ট {when}-এ শুরু হবে। যোগ দিতে সাইন ইন করুন: {site}/app/appointments',true),
('question_waiting','en','A patient has asked you a question',E'A patient has sent you a question. Sign in to read and answer it: {site}/app/messages',true),
('question_late','en','A patient is still waiting for your answer',E'A patient asked you a question more than 24 hours ago and has no answer yet. Sign in to answer it: {site}/app/messages',true);
