-- Deletes everything load-demo.sql added, and everything that was made with it while testing:
-- every booking, prescription, follow-up and question that belongs to a demo doctor or a demo patient,
-- also when a real account made it. This cannot be undone. Take a backup first if real patients already use the site.
--
-- Run in the Supabase SQL editor. Kept: real accounts, real doctors with their visits, chats and the audit log.
do $$
declare
  doc uuid[] := array(select id from doctors where id::text like 'de300000-%');
  pat uuid[] := array(select id from patients where id::text like 'de300000-%');
  visit uuid[] := array(select id from appointments where doctor_id = any(doc) or patient_id = any(pat));
  consult uuid[] := array(select id from consultations where appointment_id = any(visit) or doctor_id = any(doc) or patient_id = any(pat));
  rx uuid[] := array(select id from prescriptions where consultation_id = any(consult) or doctor_id = any(doc) or patient_id = any(pat));
  follow uuid[] := array(select id from follow_ups where doctor_id = any(doc) or patient_id = any(pat) or appointment_id = any(visit));
  chat uuid[] := array(select id from conversations where patient_id = any(pat));
  -- The extra demo hospitals. "Demo hospital" (...001) stays, because real doctors and records may be in it.
  extra uuid[] := array(select id from hospitals where id::text like 'de400000-%' and id <> 'de400000-0000-4000-8000-000000000001');
begin
  -- Notifications name the visit or follow-up in the second part of their key.
  delete from outbox_events where split_part(dedupe_key, ':', 2) = any(array(select unnest(visit || follow)::text));

  delete from medicine_reminders where prescription_id = any(rx);
  -- Signed prescriptions are normally locked. The lock is lifted only inside this one transaction.
  alter table prescriptions disable trigger prescriptions_immutable;
  delete from prescriptions where id = any(rx);
  alter table prescriptions enable trigger prescriptions_immutable;
  delete from consultations where id = any(consult);
  delete from follow_ups where id = any(follow);
  delete from messages where doctor_id = any(doc) or patient_id = any(pat);
  delete from documents where patient_id = any(pat);
  delete from intake_forms where patient_id = any(pat);
  update intake_forms set appointment_id = null where appointment_id = any(visit); -- a real person's form is kept
  delete from tasks where patient_id = any(pat) or conversation_id = any(chat);
  delete from escalations where patient_id = any(pat) or conversation_id = any(chat);
  delete from conversations where id = any(chat);
  delete from appointments where id = any(visit); -- with their reviews, check-ins and video calls
  update patients set possible_duplicate_of = null where possible_duplicate_of = any(pat);
  delete from patient_merges where kept_id = any(pat) or merged_id = any(pat);
  update patients set merged_into = null, merged_at = null where merged_into = any(pat);
  delete from patients where id = any(pat);
  delete from doctors where id = any(doc);        -- with their schedules and time off
  -- What real people left at a demo hospital stays, without the hospital.
  update escalations set hospital_id = null where hospital_id = any(extra);
  update messages set hospital_id = 'de400000-0000-4000-8000-000000000001' where hospital_id = any(extra);
  update tasks set hospital_id = null where hospital_id = any(extra);
  update documents set hospital_id = null where hospital_id = any(extra);
  update intake_forms set hospital_id = null where hospital_id = any(extra);
  delete from appointments where hospital_id = any(extra) and doctor_id = any(doc);
  delete from hospitals h where h.id = any(extra) and not exists (select 1 from appointments a where a.hospital_id = h.id);
  delete from services where id between 900001 and 900099;
  delete from kb_documents where group_id::text like 'de300000-%'; -- also newer versions of a demo document

  update app_settings set updated_at = now(), value = value
    || case when value->>'address' = 'House 12, Road 5, Dhanmondi, Dhaka (demo)' then '{"address": ""}'::jsonb else '{}' end
    || case when value->>'phone' = '+880 0000-000000 (demo)' then '{"phone": ""}'::jsonb else '{}' end
  where key = 'clinic';

  insert into audit_logs (actor_role, action, entity, meta)
  values ('system', 'demo_data.deleted', 'setting', jsonb_build_object('doctors', cardinality(doc), 'patients', cardinality(pat), 'visits', cardinality(visit)));
end $$;

select (select count(*) from doctors) as doctors_left, (select count(*) from services) as services_left,
       (select count(*) from patients) as patients_left, (select count(*) from appointments) as visits_left;
