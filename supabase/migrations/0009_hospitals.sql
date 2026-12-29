-- Version 7: many hospitals. Countries, areas, hospitals, doctors who sit at several hospitals, hospital staff and managers,
-- and a licence check before anything appears in public search. Run this before deploying the matching backend.
-- Existing records are kept and moved into "Demo hospital".

create table public.countries (
  code char(2) primary key,
  name text not null,
  currency char(3) not null,
  emergency_number text not null,
  timezone text not null,                -- suggested for a new hospital; each hospital keeps its own
  is_open boolean not null default false -- hospitals can be verified, and so found by patients, only in an open country
);
insert into public.countries values
  ('BD','Bangladesh','BDT','999','Asia/Dhaka',true), ('IN','India','INR','112','Asia/Kolkata',false),
  ('AE','United Arab Emirates','AED','998','Asia/Dubai',false), ('MY','Malaysia','MYR','999','Asia/Kuala_Lumpur',false),
  ('GB','United Kingdom','GBP','999','Europe/London',false), ('US','United States','USD','911','America/New_York',false),
  ('CA','Canada','CAD','911','America/Toronto',false), ('AU','Australia','AUD','000','Australia/Sydney',false);

create table public.areas (
  id int generated always as identity primary key,
  country_code char(2) not null references public.countries(code),
  city text not null,
  name text not null,
  unique (country_code, city, name)
);
insert into public.areas (country_code, city, name) select 'BD', c, a from (values
  ('Dhaka','Dhanmondi'), ('Dhaka','Gulshan'), ('Dhaka','Banani'), ('Dhaka','Uttara'), ('Dhaka','Mirpur'), ('Dhaka','Motijheel'),
  ('Chattogram','Agrabad'), ('Chattogram','Panchlaish'), ('Sylhet','Zindabazar'), ('Rajshahi','Shaheb Bazar'), ('Khulna','Sonadanga')) x(c, a);

create table public.hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  area_id int not null references public.areas(id),
  address text not null default '',
  phone text not null default '',        -- the front desk
  timezone text not null default 'Asia/Dhaka',
  closed_days int[] not null default '{}', -- 0 = Monday
  online_booking boolean not null default true,
  is_active boolean not null default true,
  verified_at timestamptz,               -- set by an administrator
  verified_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (name, area_id)
);

-- The hospital a front-desk or nurse account works for. A manager may also edit that hospital and its doctors.
create table public.hospital_members (
  user_id uuid primary key references public.users(id) on delete cascade,
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  is_manager boolean not null default false
);
create index on public.hospital_members (hospital_id);

alter table public.doctors
  add column phone text not null default '',
  add column show_phone boolean not null default false, -- the doctor's own number is public only if the doctor agrees
  add column licence_number text not null default '',
  add column licence_country char(2) references public.countries(code),
  add column licence_checked_at timestamptz,
  add column licence_checked_by uuid references public.users(id) on delete set null;

-- Where a doctor sits. The fee is in the currency of the hospital's country. doctors.fee_bdt is no longer read.
create table public.doctor_hospitals (
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  fee numeric(10,2) check (fee >= 0),
  reception_phone text not null default '', -- for this doctor's appointments; empty means the hospital's number
  is_active boolean not null default true,
  primary key (doctor_id, hospital_id)
);
create index on public.doctor_hospitals (hospital_id);

-- What a doctor sends with a sign-up, for the administrator to check.
alter table public.access_requests
  add column specialty_id int references public.specialties(id),
  add column licence_number text not null default '',
  add column licence_country char(2) references public.countries(code),
  add column proof_enc bytea,
  add column proof_name text,
  add column proof_mime text;

insert into public.specialties (name, name_bn) values
  ('Neurology','নিউরোলজি'), ('Orthopedics','অর্থোপেডিক্স'), ('ENT','নাক, কান ও গলা'), ('Ophthalmology','চক্ষু'),
  ('Psychiatry','মনোরোগ'), ('Dentistry','দন্ত চিকিৎসা'), ('Urology','ইউরোলজি'), ('Gastroenterology','পরিপাকতন্ত্র'),
  ('Endocrinology and diabetes','হরমোন ও ডায়াবেটিস'), ('Nephrology','কিডনি'), ('Pulmonology','বক্ষব্যাধি'), ('Oncology','ক্যান্সার'),
  ('Surgery','সার্জারি')
on conflict (name) do nothing;

-- ---------- which hospital each record belongs to ----------
alter table public.doctor_schedules add column hospital_id uuid;
alter table public.doctor_time_off add column hospital_id uuid references public.hospitals(id) on delete cascade; -- empty: away everywhere
alter table public.appointments add column hospital_id uuid references public.hospitals(id);
alter table public.patients add column registered_hospital_id uuid references public.hospitals(id) on delete set null;
alter table public.documents add column hospital_id uuid references public.hospitals(id);
alter table public.intake_forms add column hospital_id uuid references public.hospitals(id);
alter table public.messages add column hospital_id uuid references public.hospitals(id);
alter table public.escalations add column hospital_id uuid references public.hospitals(id); -- empty: the administrators handle it
alter table public.tasks add column hospital_id uuid references public.hospitals(id);

-- Today's single clinic becomes "Demo hospital". Its fixed id is used by the demo data scripts.
insert into public.hospitals (id, name, area_id, address, phone, closed_days, verified_at)
select 'de400000-0000-4000-8000-000000000001', 'Demo hospital',
  (select id from public.areas where country_code = 'BD' and name = 'Dhanmondi'),
  coalesce((select value->>'address' from public.app_settings where key = 'clinic'), ''),
  coalesce((select value->>'phone' from public.app_settings where key = 'clinic'), ''),
  coalesce((select array(select jsonb_array_elements_text(value->'closed_days')::int) from public.app_settings where key = 'hours'), '{}'),
  now();

insert into public.doctor_hospitals (doctor_id, hospital_id, fee)
  select id, 'de400000-0000-4000-8000-000000000001', fee_bdt from public.doctors;
-- Made-up demo doctors count as checked. Any other doctor stays out of public search until an administrator checks the licence.
update public.doctors set licence_checked_at = now(), licence_country = 'BD', licence_number = 'DEMO' where full_name like '%(Demo)%';
update public.doctor_schedules set hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.appointments set hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.patients set registered_hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.documents set hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.intake_forms set hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.messages set hospital_id = 'de400000-0000-4000-8000-000000000001' where side = 'staff';
update public.escalations set hospital_id = 'de400000-0000-4000-8000-000000000001';
update public.tasks set hospital_id = 'de400000-0000-4000-8000-000000000001';
insert into public.hospital_members (user_id, hospital_id)
  select id, 'de400000-0000-4000-8000-000000000001' from public.users where role in ('receptionist', 'nurse');

alter table public.doctor_schedules
  alter column hospital_id set not null,
  add foreign key (doctor_id, hospital_id) references public.doctor_hospitals (doctor_id, hospital_id) on delete cascade;
alter table public.appointments alter column hospital_id set not null;
create index on public.appointments (hospital_id, starts_at);

-- Free times for one doctor at one hospital, on that hospital's own clock.
drop function public.free_slots(uuid, date, int, text);
create function public.free_slots(p_doctor uuid, p_hospital uuid, p_start date, p_days int)
returns setof timestamptz language sql stable set search_path = public as $$
  with h as (select timezone as zone, closed_days from hospitals where id = p_hospital and is_active),
  today as (select (now() at time zone h.zone)::date as d, h.zone, h.closed_days from h),
  days as (
    select first + i as day, zone, closed_days
    from today, lateral (select greatest(p_start, d) as first) f, generate_series(0, least(p_days, d + 61 - first) - 1) i
  ),
  options as (
    select distinct t at time zone days.zone as starts_at, make_interval(mins => doc.consultation_minutes) as length
    from doctors doc
    join doctor_hospitals dh on dh.doctor_id = doc.id and dh.hospital_id = p_hospital and dh.is_active
    join doctor_schedules s on s.doctor_id = doc.id and s.hospital_id = p_hospital
    join days on extract(isodow from days.day) - 1 = s.weekday and not s.weekday = any(days.closed_days)
    cross join generate_series(days.day + s.start_time, days.day + s.end_time - make_interval(mins => doc.consultation_minutes),
                               make_interval(mins => doc.consultation_minutes)) t
    where doc.id = p_doctor and doc.is_active
  )
  select o.starts_at from options o
  where o.starts_at >= now() + interval '30 minutes'
    and not exists (select 1 from appointments a where a.doctor_id = p_doctor and a.status not in ('cancelled', 'no_show')
                    and a.starts_at < o.starts_at + o.length and a.ends_at > o.starts_at)
    and not exists (select 1 from doctor_time_off x where x.doctor_id = p_doctor and (x.hospital_id is null or x.hospital_id = p_hospital)
                    and x.starts_at < o.starts_at + o.length and x.ends_at > o.starts_at)
  order by o.starts_at
$$;
revoke execute on function public.free_slots(uuid, uuid, date, int) from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['countries','areas','hospitals','hospital_members','doctor_hospitals'] loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon, authenticated', t); end if;
  end loop;
end $$;
