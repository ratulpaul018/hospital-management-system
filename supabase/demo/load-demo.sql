-- Loads made-up doctors, services, clinic information, patients and visits, so the live site can be tested.
-- Remove all of it with delete-demo.sql before real patients use the site.
--
-- Run in the Supabase SQL editor. Real records are not changed.
-- Every demo row has a fixed id that starts with "de300000" (services: 900001 and up), and "(Demo)" in its name.
-- Demo patients have no email or phone, so nothing is ever sent to them.
do $$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  source text := 'Demo data';
begin
  if exists (select 1 from doctors where id::text like 'de300000-%') then
    raise exception 'The demo data is already loaded. Run delete-demo.sql first to load it again.';
  end if;

  -- ---------- doctors: Saturday to Thursday, 9:00-13:00 and 14:00-17:00 ----------
  insert into doctors (id, full_name, title, specialty_id, qualifications, bio, fee_bdt, licence_number, licence_country, licence_checked_at)
  select ('de300000-0000-4000-8000-0000000001' || x.n)::uuid, x.name || ' (Demo)', x.title, s.id, x.qualifications,
         'Made-up profile for testing. This is not a real doctor.', x.fee, 'DEMO-' || x.n, 'BD', now()
  from (values
    ('01', 'Dr. Ayesha Rahman', 'Dermatologist',     'Dermatology',      'MBBS, DDV (demo)',             1200),
    ('02', 'Dr. Tanvir Hasan',  'General Physician', 'General medicine', 'MBBS, FCPS (Medicine) (demo)',  800),
    ('03', 'Dr. Sohel Mahmud',  'Cardiologist',      'Cardiology',       'MBBS, MD (Cardiology) (demo)', 1500),
    ('04', 'Dr. Nusrat Jahan',  'Gynecologist',      'Gynecology',       'MBBS, FCPS (Gynae) (demo)',    1200),
    ('05', 'Dr. Imran Kabir',   'Pediatrician',      'Pediatrics',       'MBBS, DCH (demo)',              900)
  ) x(n, name, title, specialty, qualifications, fee) join specialties s on s.name = x.specialty;

  insert into doctor_hospitals (doctor_id, hospital_id, fee)
  select d.id, 'de400000-0000-4000-8000-000000000001', d.fee_bdt from doctors d where d.id::text like 'de300000-%';

  insert into doctor_schedules (doctor_id, hospital_id, weekday, start_time, end_time)
  select d.id, 'de400000-0000-4000-8000-000000000001', w, t.a::time, t.b::time
  from doctors d, unnest(array[0, 1, 2, 3, 5, 6]) w, (values ('09:00', '13:00'), ('14:00', '17:00')) t(a, b)
  where d.id::text like 'de300000-%';

  -- ---------- services ----------
  insert into services (id, name, name_bn, description, price_bdt) overriding system value values
    (900001, 'Skin consultation (Demo)', 'চর্মরোগ পরামর্শ (ডেমো)', source, 1200),
    (900002, 'Acne care session (Demo)', 'ব্রণ কেয়ার সেশন (ডেমো)', source, 2500),
    (900003, 'Mole check (Demo)', 'তিল পরীক্ষা (ডেমো)', source, 1500),
    (900004, 'ECG (Demo)', 'ইসিজি (ডেমো)', source, 600),
    (900005, 'Blood sugar test (Demo)', 'রক্তের সুগার পরীক্ষা (ডেমো)', source, 200),
    (900006, 'Complete blood count, CBC (Demo)', 'সিবিসি রক্ত পরীক্ষা (ডেমো)', source, 500),
    (900007, 'Child health check-up (Demo)', 'শিশু স্বাস্থ্য পরীক্ষা (ডেমো)', source, 900),
    (900008, 'Laser hair reduction, per session (Demo)', 'লেজার হেয়ার রিডাকশন, প্রতি সেশন (ডেমো)', source, null);

  -- ---------- what the assistant may quote ----------
  -- Each text must stay below 900 characters: it is stored as one search section, as the API does for short texts.
  insert into kb_documents (id, group_id, collection, title, source_name, content, status, approved_at)
  select ('de300000-0000-4000-8000-0000000002' || x.n)::uuid, ('de300000-0000-4000-8000-0000000002' || x.n)::uuid,
         x.collection::kb_collection, x.title, source, x.content, 'approved', now()
  from (values
    ('01', 'clinic_info', 'Opening hours and location',
'The clinic is open Saturday to Thursday from 9:00 AM to 8:00 PM. Doctors see patients from 9:00 AM to 1:00 PM and from 2:00 PM to 5:00 PM.
The clinic is closed on Friday and on government holidays.
The clinic is located at House 12, Road 5, Dhanmondi, Dhaka (demo address).
The phone number of the front desk is +880 0000-000000 (demo number).
Free car parking is available in the basement of the building.'),
    ('02', 'clinic_info', 'খোলার সময় ও ঠিকানা',
'ক্লিনিক শনিবার থেকে বৃহস্পতিবার সকাল ৯টা থেকে রাত ৮টা পর্যন্ত খোলা থাকে।
শুক্রবার ও সরকারি ছুটির দিনে ক্লিনিক বন্ধ থাকে।
ক্লিনিকের ঠিকানা: বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা (ডেমো ঠিকানা)।
ফ্রন্ট ডেস্কের ফোন নম্বর: +৮৮০ ০০০০-০০০০০০ (ডেমো নম্বর)।
ভবনের বেসমেন্টে গাড়ি পার্কিং আছে।'),
    ('03', 'clinic_info', 'Preparing for your visit',
'Please arrive 15 minutes before your appointment time.
Bring these documents: your national ID or birth certificate, previous prescriptions and recent test reports.
For a skin consultation, please come without makeup or cream on the area to be examined.
Children under 18 must come with a parent or guardian.'),
    ('04', 'clinic_info', 'ভিজিটের প্রস্তুতি',
'অ্যাপয়েন্টমেন্টের ১৫ মিনিট আগে আসুন।
জাতীয় পরিচয়পত্র বা জন্মসনদ, আগের প্রেসক্রিপশন ও সাম্প্রতিক টেস্ট রিপোর্ট সাথে আনতে হবে।
১৮ বছরের কম বয়সীদের সাথে অভিভাবক থাকতে হবে।'),
    ('05', 'clinic_info', 'Cancellation, payment and refunds',
'You can cancel or move an appointment free of charge up to 2 hours before the visit.
The clinic accepts cash, cards, bKash and Nagad as payment methods. You pay at the front desk on the day of the visit.
Refunds for unused prepaid sessions are processed within 7 working days.
The clinic does not bill insurance companies directly. The front desk gives you a receipt for your insurance claim.'),
    ('06', 'clinic_info', 'বাতিল ও পেমেন্ট',
'ভিজিটের ২ ঘণ্টা আগে পর্যন্ত বিনা খরচে অ্যাপয়েন্টমেন্ট বাতিল বা পরিবর্তন করা যায়।
ক্লিনিকে নগদ টাকা, কার্ড, বিকাশ ও নগদ অ্যাপে পেমেন্ট করা যায়।
পেমেন্ট ভিজিটের দিন ফ্রন্ট ডেস্কে করতে হয়।'),
    ('07', 'clinic_info', 'Departments and services',
'The clinic offers these services: dermatology (skin), general medicine, cardiology (heart), gynecology (women''s health) and pediatrics (children).
The clinic also offers an ECG, blood tests, skin care sessions and child health check-ups.
The clinic does not have an emergency department, an ambulance or beds for overnight stays.'),
    ('08', 'clinic_info', 'বিভাগ ও সেবা',
'ক্লিনিকে এই সেবা পাওয়া যায়: চর্মরোগ, মেডিসিন, হৃদরোগ, স্ত্রীরোগ ও শিশুরোগ বিভাগ।
ইসিজি, রক্ত পরীক্ষা, ত্বকের যত্নের সেশন এবং শিশু স্বাস্থ্য পরীক্ষাও করা হয়।
ক্লিনিকে জরুরি বিভাগ, অ্যাম্বুলেন্স বা ভর্তি থাকার ব্যবস্থা নেই।'),
    ('09', 'clinic_info', 'Reports and records',
'Laboratory reports are usually ready within 2 working days.
You can collect your report at the front desk, or open and download it on the Reports page after you sign in.
To receive a printed copy, bring a photo ID to the front desk.'),
    ('10', 'internal', 'Front desk handbook',
'Verify identity with a photo ID before marking a patient as verified. Never read out clinical information over the phone.
When a doctor takes leave, add time off in Clinic setup first, then call every patient whose appointment must be moved.')
  ) x(n, collection, title, content);

  insert into kb_chunks (document_id, idx, content)
  select id, 0, title || E'\n' || content from kb_documents where id::text like 'de300000-%';

  -- ---------- clinic contact details, only while they are empty ----------
  update app_settings set updated_at = now(), value = value
    || case when coalesce(value->>'address', '') = '' then '{"address": "House 12, Road 5, Dhanmondi, Dhaka (demo)"}'::jsonb else '{}' end
    || case when coalesce(value->>'phone', '') = '' then '{"phone": "+880 0000-000000 (demo)"}'::jsonb else '{}' end
  where key = 'clinic';

  -- ---------- patients, past visits and a few coming visits ----------
  insert into patients (id, full_name, date_of_birth, sex) values
    ('de300000-0000-4000-8000-000000000301', 'Sara Khan (Demo)', '1994-03-12', 'female'),
    ('de300000-0000-4000-8000-000000000302', 'Mohammad Ahmed (Demo)', '1981-07-02', 'male'),
    ('de300000-0000-4000-8000-000000000303', 'Fatima Akter (Demo)', '1990-11-23', 'female'),
    ('de300000-0000-4000-8000-000000000304', 'Rafi Hasan (Demo)', '2001-01-15', 'male');

  -- One visit every second day for five months back, and one on each of the next open days. Closed on Friday.
  insert into appointments (hospital_id, patient_id, doctor_id, starts_at, ends_at, visit_type, status, serial_no, source, created_at)
  select 'de400000-0000-4000-8000-000000000001', ('de300000-0000-4000-8000-00000000030' || 1 + abs(n) % 4)::uuid, ('de300000-0000-4000-8000-00000000010' || 1 + abs(n) % 5)::uuid,
         starts_at, starts_at + interval '20 minutes', (array['Consultation', 'Consultation', 'Follow-up'])[1 + abs(n) % 3],
         (case when n > 0 then 'confirmed' when n % 22 = 0 then 'no_show' else 'completed' end)::appt_status, 1, 'front_desk',
         least(now(), starts_at - interval '2 days')
  from generate_series(-150, 5) n, lateral (select (today + n + time '09:00' + make_interval(hours => abs(n) % 4)) at time zone 'Asia/Dhaka' as starts_at) t
  where extract(isodow from today + n) <> 5 and (n > 0 or (n < 0 and n % 2 = 0));

  insert into audit_logs (actor_role, action, entity) values ('system', 'demo_data.loaded', 'setting');
end $$;

select (select count(*) from doctors where id::text like 'de300000-%') as doctors,
       (select count(*) from services where id between 900001 and 900099) as services,
       (select count(*) from kb_documents where id::text like 'de300000-%') as documents,
       (select count(*) from patients where id::text like 'de300000-%') as patients,
       (select count(*) from appointments where doctor_id::text like 'de300000-%') as visits;
