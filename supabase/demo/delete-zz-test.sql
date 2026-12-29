-- Deletes the test patients named "ZZ TEST Staff Walkin 20261227" with their test appointments.
-- Run in the Supabase SQL editor. Take a backup first. It cannot be undone.
-- It stops without changing anything if one of these records has clinical notes, a prescription or a report.

-- 1. Look first. These are the rows that will go.
select p.id, p.full_name, p.phone, p.created_at, a.id as appointment_id, a.starts_at, a.status
from patients p left join appointments a on a.patient_id = p.id
where p.full_name = 'ZZ TEST Staff Walkin 20261227';

-- 2. Then run this block.
do $$
declare
  pat uuid[] := array(select id from patients where full_name = 'ZZ TEST Staff Walkin 20261227' and user_id is null);
  visit uuid[] := array(select id from appointments where patient_id = any(pat));
  chat uuid[] := array(select id from conversations where patient_id = any(pat));
begin
  if exists (select 1 from consultations where patient_id = any(pat)) or exists (select 1 from prescriptions where patient_id = any(pat))
     or exists (select 1 from documents where patient_id = any(pat)) or exists (select 1 from follow_ups where patient_id = any(pat)) then
    raise exception 'A test record has clinical data. Nothing was deleted; check it by hand.';
  end if;
  delete from outbox_events where split_part(dedupe_key, ':', 2) = any(array(select unnest(visit || pat)::text));
  delete from messages where patient_id = any(pat);
  delete from intake_forms where patient_id = any(pat);
  delete from tasks where patient_id = any(pat) or conversation_id = any(chat);
  delete from escalations where patient_id = any(pat) or conversation_id = any(chat);
  delete from conversations where id = any(chat);
  delete from appointments where id = any(visit);
  update patients set possible_duplicate_of = null where possible_duplicate_of = any(pat);
  delete from patients where id = any(pat);
  insert into audit_logs (actor_role, action, entity, meta)
  values ('system', 'test_data.deleted', 'patient', jsonb_build_object('patients', cardinality(pat), 'visits', cardinality(visit)));
end $$;
