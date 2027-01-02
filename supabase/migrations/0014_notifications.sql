-- Event notifications for the bell. Rows are written by the database itself, so every route that
-- books, signs in or raises a case is covered, once. Run this before deploying the matching backend.
-- The texts never hold symptoms, diagnoses, medicines or report results.

create table if not exists public.app_notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  event_type text not null,
  dedupe_key text not null,
  body text not null,
  body_bn text not null,
  href text not null,
  urgent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists app_notifications_user on public.app_notifications (user_id, id desc);
alter table public.app_notifications enable row level security; -- no policies: only the backend reads it
revoke all on public.app_notifications from anon, authenticated;

-- Writes one notification for each active person in `people`, never for the person who did it.
create or replace function public.notify_users(people uuid[], actor uuid, kind text, dedupe text, en text, bn text, link text, is_urgent boolean default false)
returns void language sql set search_path = '' as $$
  insert into public.app_notifications (user_id, event_type, dedupe_key, body, body_bn, href, urgent)
  select u.id, kind, dedupe, en, bn, link, is_urgent from public.users u
  where u.id = any(people) and u.is_active and u.id is distinct from actor
  on conflict (user_id, dedupe_key) do nothing
$$;

create or replace function public.notify_from_audit() returns trigger language plpgsql set search_path = '' as $$
declare
  admins uuid[]; staff uuid[]; a record; who text; en text; bn text; link text; key text := 'audit:' || new.id;
begin
  -- Reading something is not an event. Messages have their own notifications, which only the receiver gets.
  if new.action in ('account.signed_out', 'record.viewed', 'conversation.viewed', 'conversation.replied', 'document.opened', 'licence.proof_opened',
      'report.exported', 'visit.opened', 'patient.compared', 'escalation.opened', 'identity.code_sent', 'knowledge.submitted')
    or new.action like 'message%' or new.action like 'ai\_memory.%'
    or (new.action = 'account.created' and new.meta ? 'requested') then  -- the sign-up waiting for approval is already listed
    return new;
  end if;
  select coalesce(array_agg(id), '{}') into admins from public.users where role = 'admin';

  if new.action = 'account.signed_in' then
    select coalesce(nullif(full_name, ''), email) into who from public.users where id = new.actor_id;
    perform public.notify_users(admins, new.actor_id, 'login', key, who || ' (' || new.actor_role || ') signed in', who || ' সাইন ইন করেছেন', '/app/audit');

  elsif new.action like 'appointment.%' then
    select ap.patient_id, ap.hospital_id, ap.doctor_id, p.full_name as patient, p.user_id as patient_user, d.user_id as doctor_user, d.full_name as doctor,
        to_char(ap.starts_at at time zone h.timezone, 'DD Mon, HH12:MI AM') as at
      into a from public.appointments ap join public.patients p on p.id = ap.patient_id join public.doctors d on d.id = ap.doctor_id
      join public.hospitals h on h.id = ap.hospital_id where ap.id::text = new.entity_id;
    if not found then return new; end if;
    if new.action = 'appointment.booked' then
      en := 'New appointment: ' || a.patient || ' with ' || a.doctor || ', ' || a.at;
      bn := 'নতুন অ্যাপয়েন্টমেন্ট: ' || a.patient || ', ' || a.at;
      perform public.notify_users(admins || a.doctor_user, new.actor_id, 'appointment', key, en, bn, '/app/appointments');
      if new.actor_role <> 'patient' then
        perform public.notify_users(array[a.patient_user], new.actor_id, 'appointment', key, 'Appointment booked with ' || a.doctor || ', ' || a.at, 'অ্যাপয়েন্টমেন্ট বুক হয়েছে: ' || a.at, '/app/appointments');
      end if;
    else
      who := case new.action when 'appointment.rescheduled' then 'moved' when 'appointment.restored' then 'restored' when 'appointment.cancelled' then 'cancelled'
        when 'appointment.checked_in' then 'checked in' when 'appointment.in_consultation' then 'in progress' when 'appointment.completed' then 'completed'
        when 'appointment.no_show' then 'marked as missed' else 'updated' end;
      select coalesce(array_agg(u.id), '{}') into staff from public.users u join public.hospital_members m on m.user_id = u.id
        where m.hospital_id = a.hospital_id and u.role in ('nurse', 'receptionist');
      perform public.notify_users(admins || staff || a.doctor_user, new.actor_id, 'appointment', key,
        'Appointment ' || who || ': ' || a.patient || ', ' || a.at, 'অ্যাপয়েন্টমেন্ট পরিবর্তন: ' || a.patient || ', ' || a.at, '/app/appointments');
      perform public.notify_users(array[a.patient_user], new.actor_id, 'appointment', key,
        'Your appointment was ' || who || ': ' || a.at, 'আপনার অ্যাপয়েন্টমেন্টে পরিবর্তন: ' || a.at, '/app/appointments');
    end if;

  elsif new.action like 'escalation.%' then
    select 'Case #' || ref || ' ' || case new.action when 'escalation.acknowledged' then 'taken' when 'escalation.released' then 'handed back' when 'escalation.resolved' then 'resolved' else 'updated' end,
        'কেস #' || ref || ' হালনাগাদ', '/app/escalations?case=' || ref
      into en, bn, link from public.escalations where id::text = new.entity_id;
    if en is not null then perform public.notify_users(admins, new.actor_id, 'escalation', key, en, bn, link); end if;

  else
    link := case
      when new.action like 'user.%' then '/app/users'
      when new.action ~ '^(hospital|country|area)\.' then '/app/hospitals'
      when new.action ~ '^(doctor|licence|service|clinic|ai)\.' then '/app/setup'
      when new.action like 'knowledge.%' then '/app/knowledge'
      when new.action like 'patient.%' then '/app/patients'
      else '/app/audit' end;
    en := case
      when new.action ~ '^(consultation|prescription|document|follow_up|medicine|intake|check_in)\.' then 'A patient record was updated'
      when new.action ~ '^(profile|consent|identity)\.' then 'A patient account was updated'
      when new.action = 'account.created' then 'New account created'
      when new.action like 'user.%' then 'A user account was updated'
      when new.action ~ '^(hospital|country|area)\.' then 'Hospital settings changed'
      when new.action ~ '^(doctor|licence)\.' then 'Doctor details changed'
      when new.action ~ '^(service|clinic|ai)\.' then 'Clinic settings changed'
      when new.action like 'knowledge.%' then 'Knowledge documents changed'
      when new.action like 'patient.%' then 'Patient registration changed'
      when new.action like 'task.%' then 'A task was updated'
      else 'New activity on the site' end;
    perform public.notify_users(admins, new.actor_id, 'activity', key, en, 'সাইটে নতুন কার্যক্রম', link);

    -- A doctor's availability: the front desk and nurses of the doctor's hospitals, and patients whose visit is affected.
    if new.action in ('doctor.time_off', 'doctor.time_off_cancelled', 'doctor.place_saved') and new.entity = 'doctor' then
      select coalesce(array_agg(distinct u.id), '{}') into staff from public.users u join public.hospital_members m on m.user_id = u.id
        join public.doctor_hospitals dh on dh.hospital_id = m.hospital_id and dh.doctor_id::text = new.entity_id and dh.is_active
        where u.role in ('nurse', 'receptionist');
      select full_name into who from public.doctors where id::text = new.entity_id;
      perform public.notify_users(staff, new.actor_id, 'appointment', key, 'Schedule changed: ' || who, 'ডাক্তারের সময়সূচি পরিবর্তন', '/app/appointments');
      if new.action = 'doctor.time_off' then
        perform public.notify_users(array(
          select p.user_id from public.appointments ap join public.patients p on p.id = ap.patient_id
          join lateral (select * from public.doctor_time_off x where x.doctor_id = ap.doctor_id order by x.ctid desc limit 1) x on true
          where ap.doctor_id::text = new.entity_id and ap.status = 'confirmed' and ap.starts_at < x.ends_at and ap.ends_at > x.starts_at
            and (x.hospital_id is null or x.hospital_id = ap.hospital_id)),
          new.actor_id, 'appointment', key, 'Your doctor is unavailable. Please check your appointment.', 'আপনার অ্যাপয়েন্টমেন্ট দেখে নিন', '/app/appointments');
      end if;
    end if;
  end if;
  return new;
exception when others then
  raise warning 'notification not written: %', sqlerrm; -- a notification must never stop a booking or a sign-in
  return new;
end $$;

create or replace function public.notify_new_case() returns trigger language plpgsql set search_path = '' as $$
declare people uuid[];
begin
  select coalesce(array_agg(u.id), '{}') into people from public.users u where u.role = 'admin'
    or (u.role in ('nurse', 'receptionist') and (new.hospital_id is null
        or exists (select 1 from public.hospital_members m where m.user_id = u.id and m.hospital_id = new.hospital_id)))
    or (u.role = 'doctor' and exists (select 1 from public.doctors d where d.user_id = u.id and (new.hospital_id is null
        or exists (select 1 from public.doctor_hospitals dh where dh.doctor_id = d.id and dh.hospital_id = new.hospital_id and dh.is_active)
        or exists (select 1 from public.appointments ap where ap.doctor_id = d.id and ap.patient_id = new.patient_id))));
  -- The person who wrote the message that raised the case is a patient or visitor, who is not in this list.
  perform public.notify_users(people, null, 'escalation', 'esc:' || new.id, 'New ' || new.urgency || ' case #' || new.ref, 'নতুন কেস #' || new.ref,
    '/app/escalations?case=' || new.ref, true);
  return new;
exception when others then
  raise warning 'notification not written: %', sqlerrm;
  return new;
end $$;

revoke execute on function public.notify_users(uuid[], uuid, text, text, text, text, text, boolean), public.notify_from_audit(), public.notify_new_case() from public, anon, authenticated;

drop trigger if exists notify_from_audit on public.audit_logs;
create trigger notify_from_audit after insert on public.audit_logs for each row execute function public.notify_from_audit();
drop trigger if exists notify_new_case on public.escalations;
create trigger notify_new_case after insert on public.escalations for each row execute function public.notify_new_case();
