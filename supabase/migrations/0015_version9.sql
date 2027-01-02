-- Version 9: hospital directory, patients' own medicine reminders, website messages and more reminder emails.
-- Run this before deploying the matching backend. Version 8 keeps working after this step. Nothing is deleted.

-- ---------- consents for health information, storage abroad and a guardian ----------
alter table public.consents drop constraint if exists consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in ('privacy','ai_processing','messaging','health','abroad','guardian'));

-- ---------- optional emails (digests and extra reminders) ----------
alter table public.users add column if not exists optional_emails boolean not null default true;

-- ---------- messages from the website: feedback, contact, corrections and requests about one's own data ----------
create table if not exists public.site_messages (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('feedback','contact','correction','data_request')),
  name text not null default '',
  email text not null default '',
  rating int check (rating between 1 and 5),
  about text not null default '',          -- the directory entry or page concerned
  body_enc text not null,                  -- may hold personal details, so it is encrypted
  user_id uuid references public.users(id) on delete set null,
  status text not null default 'new' check (status in ('new','done')),
  created_at timestamptz not null default now()
);
create index if not exists site_messages_status on public.site_messages (status, id desc);

-- ---------- the directory: information only, never booked online ----------
create table if not exists public.directory_hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  city text not null,
  address text not null default '',
  phone text not null,
  website text not null default '',
  source_name text not null,               -- where the entry came from
  source_url text not null default '',
  checked_on date not null default current_date,
  is_active boolean not null default true
);
-- A doctor is listed only with a recorded permission.
create table if not exists public.directory_doctors (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.directory_hospitals(id) on delete cascade,
  name text not null,
  specialty text not null,
  qualifications text not null default '',
  chamber_times text not null default '',
  phone text not null default '',          -- an appointment line, never a personal number; empty means the hospital's
  permission_by text not null check (length(permission_by) > 1),
  permission_on date not null,
  checked_on date not null default current_date,
  is_active boolean not null default true
);
create index if not exists directory_doctors_hospital on public.directory_doctors (hospital_id);

insert into public.directory_hospitals (name, city, address, phone, website, source_name, source_url, checked_on)
select v.name, v.city, v.address, v.phone, v.website, 'GOV.UK: Bangladesh list of medical facilities',
  'https://www.gov.uk/government/publications/bangladesh-list-of-medical-facilities/bangladesh-doctors-and-medical-facilities', date '2027-01-02'
from (values
  ('Square Hospitals Ltd', 'Dhaka', '18/F West Panthapath, Dhaka 1205', '10616', 'https://www.squarehospital.com'),
  ('Evercare Hospital Dhaka', 'Dhaka', 'Plot 81, Block E, Bashundhara, Dhaka 1229', '10678', 'https://www.evercarebd.com/dhaka'),
  ('Labaid', 'Dhaka', 'House 06, Road 04, Dhanmondi, Dhaka 1205', '10606', 'https://labaid.com.bd'),
  ('BIRDEM General Hospital', 'Dhaka', 'Shahbag, Dhaka', '02 41060501', 'https://birdembd.org'),
  ('Continental Hospital', 'Dhaka', 'Plot 15, Road 71, Gulshan 2, Dhaka 1212', '10666', 'https://continental.health'),
  ('Dhaka Medical College Hospital', 'Dhaka', 'Secretariat Road, Dhaka', '02 55165001', 'http://www.dmch.gov.bd'),
  ('Kurmitola Multicare Specialized Hospital', 'Dhaka', 'New Airport Road, Kurmitola, Dhaka Cantonment, Dhaka 1206', '02 55062388', 'http://kgh.dhaka.gov.bd'),
  ('Mount Adora Hospital', 'Sylhet', 'Akhalia, Sylhet-Sunamganj Road, Sylhet 3100', '09610 848484', 'https://mountadora.com'),
  ('Sylhet MAG Osmani Medical College Hospital', 'Sylhet', 'Medical Road, Kajolshah, Sylhet', '02996631213', 'https://www.somch.gov.bd'),
  ('Jalalabad Ragib-Rabeya Medical College Hospital', 'Sylhet', 'Ragib-Rabeya Medical College Road, Pathantula, Sylhet', '01779 900016', 'http://www.jrrmc.edu.bd')
) as v(name, city, address, phone, website)
on conflict (name) do nothing;

-- ---------- medicines ----------
-- Generic names for the doctor's search box. A name is only a suggestion: any name can still be typed.
create table if not exists public.medicine_names (name text primary key);
-- Names a doctor has typed before, such as a local brand, offered to that doctor only.
create table if not exists public.doctor_medicine_names (
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  name text not null,
  uses int not null default 1,
  primary key (doctor_id, name)
);

-- A patient may add medicines from a paper prescription. Such a reminder has no signed prescription; its text is encrypted here.
alter table public.medicine_reminders alter column prescription_id drop not null;
alter table public.medicine_reminders alter column item_no set default 0;
alter table public.medicine_reminders add column if not exists own_enc text;
alter table public.medicine_reminders drop constraint if exists medicine_reminders_source;
alter table public.medicine_reminders add constraint medicine_reminders_source check ((prescription_id is null) = (own_enc is not null));

create or replace function public.medicine_due(p_from timestamptz, p_until timestamptz, p_zone text)
returns table (reminder_id uuid, patient_id uuid, is_on boolean, due_at timestamptz) language sql stable set search_path = public as $$
  select r.id, r.patient_id, r.is_on, x.due_at
  from medicine_reminders r
  left join prescriptions p on p.id = r.prescription_id
  cross join generate_series((p_from at time zone p_zone)::date, (p_until at time zone p_zone)::date, interval '1 day') d
  cross join unnest(r.times) t
  cross join lateral (select (d::date + t) at time zone p_zone as due_at) x
  where (r.prescription_id is null or p.status = 'signed')
    and r.ends_at > p_from and r.starts_at < p_until
    and x.due_at >= p_from and x.due_at < p_until and x.due_at >= r.starts_at and x.due_at < r.ends_at
$$;
revoke execute on function public.medicine_due(timestamptz, timestamptz, text) from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['site_messages','directory_hospitals','directory_doctors','medicine_names','doctor_medicine_names'] loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon, authenticated', t); end if;
  end loop;
end $$;

-- ---------- new emails ----------
insert into public.notification_templates (event_type, language, subject, body, approved) values
('appointment_soon','en','Your appointment is in about two hours',E'Hello {name},\n\nYou have an appointment with {doctor} at {when}. Details: {site}/app/appointments',true),
('appointment_soon','bn','প্রায় দুই ঘণ্টা পর আপনার অ্যাপয়েন্টমেন্ট',E'প্রিয় {name},\n\n{when}-এ {doctor}-এর সাথে আপনার অ্যাপয়েন্টমেন্ট। বিস্তারিত: {site}/app/appointments',true),
('follow_up_overdue','en','Your follow-up visit is due',E'Hello {name},\n\nA follow-up with {doctor} was due on {when}. You can book it here: {site}/book',true),
('follow_up_overdue','bn','আপনার ফলো-আপ ভিজিটের সময় পার হয়েছে',E'প্রিয় {name},\n\n{when} তারিখে {doctor}-এর সাথে ফলো-আপের কথা ছিল। এখানে বুক করুন: {site}/book',true),
('course_ending','en','A medicine course ends soon',E'Hello {name},\n\nOne of your medicine reminders ends within a day. If you are not sure whether to continue, ask your doctor. Details: {site}/app/care',true),
('course_ending','bn','একটি ওষুধের কোর্স শেষ হচ্ছে',E'প্রিয় {name},\n\nআপনার একটি ওষুধের রিমাইন্ডার এক দিনের মধ্যে শেষ হবে। চালিয়ে যাবেন কি না নিশ্চিত না হলে ডাক্তারকে জিজ্ঞাসা করুন। বিস্তারিত: {site}/app/care',true),
('doctor_day','en','Your day at the clinic',E'Good morning.\n\nVisits today: {visits}\nPrescriptions saved but not signed: {drafts}\nPatient questions waiting: {questions}\n\nSign in: {site}/app\n\nYou can turn these emails off in Settings.',true),
('staff_day','en','Today at your hospital',E'Good morning.\n\nVisits today: {visits}\nOpen tasks: {tasks}\nPatient questions waiting: {questions}\n\nSign in: {site}/app\n\nYou can turn these emails off in Settings.',true),
('admin_day','en','Waiting for an administrator',E'Good morning.\n\nSign-ups waiting for approval: {signups}\nNew messages from the website: {messages}\nDatabase size: {size} MB of 500 MB\n\nSign in: {site}/app\n\nYou can turn these emails off in Settings.',true),
('storage_warning','en','The database is filling up',E'The database now holds {size} MB. The free plan allows 500 MB. Remove old uploaded reports or move to a paid plan: {site}/app',true),
('site_message','en','A new message from the website',E'Someone sent a new {kind} message through the website. Read it here: {site}/app/site',true)
on conflict (event_type, language) do nothing;

-- Common generic medicine names. Names only: no dose or advice.
insert into public.medicine_names (name) values ('Aceclofenac'),('Acetylcysteine'),('Aciclovir'),('Adapalene'),('Albendazole'),('Alendronic acid'),('Allopurinol'),('Alprazolam'),('Aluminium hydroxide + Magnesium hydroxide'),('Ambroxol'),('Amikacin'),('Amiodarone'),('Amitriptyline'),('Amlodipine'),('Amoxicillin'),('Amoxicillin + Clavulanic acid'),('Ampicillin'),('Artemether + Lumefantrine'),('Ascorbic acid (Vitamin C)'),('Aspirin'),('Atenolol'),('Atorvastatin'),('Azathioprine'),('Azelaic acid'),('Azithromycin'),('Baclofen'),('Beclometasone'),('Benzoyl peroxide'),('Betahistine'),('Betamethasone'),('Bisacodyl'),('Bisoprolol'),('Bromazepam'),('Budesonide'),('Budesonide + Formoterol'),('Calcium carbonate'),('Calcium carbonate + Vitamin D3'),('Captopril'),('Carbamazepine'),('Carbimazole'),('Carvedilol'),('Cefaclor'),('Cefadroxil'),('Cefixime'),('Cefpodoxime'),('Ceftazidime'),('Ceftriaxone'),('Cefuroxime'),('Cephradine'),('Cetirizine'),('Chloramphenicol'),('Chlorhexidine'),('Chlorphenamine'),('Cholecalciferol (Vitamin D3)'),('Cinnarizine'),('Ciprofloxacin'),('Clarithromycin'),('Clindamycin'),('Clobazam'),('Clobetasol'),('Clonazepam'),('Clonidine'),('Clopidogrel'),('Clotrimazole'),('Cloxacillin'),('Colchicine'),('Co-trimoxazole'),('Cyanocobalamin (Vitamin B12)'),('Dapagliflozin'),('Desloratadine'),('Dexamethasone'),('Dexlansoprazole'),('Dextromethorphan'),('Diazepam'),('Diclofenac'),('Digoxin'),('Diltiazem'),('Domperidone'),('Doxofylline'),('Doxycycline'),('Duloxetine'),('Empagliflozin'),('Enalapril'),('Enoxaparin'),('Erythromycin'),('Escitalopram'),('Esomeprazole'),('Etoricoxib'),('Famotidine'),('Febuxostat'),('Fenofibrate'),('Ferrous sulfate + Folic acid'),('Fexofenadine'),('Finasteride'),('Flucloxacillin'),('Fluconazole'),('Fluoxetine'),('Fluticasone'),('Folic acid'),('Furosemide'),('Fusidic acid'),('Gabapentin'),('Gentamicin'),('Glibenclamide'),('Gliclazide'),('Glimepiride'),('Glyceryl trinitrate'),('Griseofulvin'),('Haloperidol'),('Hydrochlorothiazide'),('Hydrocortisone'),('Hydroxychloroquine'),('Hydroxyzine'),('Hyoscine butylbromide'),('Ibuprofen'),('Indapamide'),('Insulin (biphasic)'),('Insulin (soluble)'),('Insulin glargine'),('Ipratropium'),('Iron polymaltose'),('Isosorbide mononitrate'),('Itraconazole'),('Ivermectin'),('Ketoconazole'),('Ketorolac'),('Ketotifen'),('Labetalol'),('Lactulose'),('Lamotrigine'),('Lansoprazole'),('Levocetirizine'),('Levofloxacin'),('Levothyroxine'),('Linagliptin'),('Linezolid'),('Lisinopril'),('Loperamide'),('Loratadine'),('Losartan'),('Losartan + Hydrochlorothiazide'),('Mebendazole'),('Mebeverine'),('Meclizine'),('Mefenamic acid'),('Meropenem'),('Metformin'),('Methotrexate'),('Methyldopa'),('Methylprednisolone'),('Metoclopramide'),('Metoprolol'),('Metronidazole'),('Miconazole'),('Mirtazapine'),('Mometasone'),('Montelukast'),('Moxifloxacin'),('Mupirocin'),('Naproxen'),('Nebivolol'),('Nifedipine'),('Nitazoxanide'),('Nitrofurantoin'),('Nystatin'),('Ofloxacin'),('Olanzapine'),('Olmesartan'),('Omeprazole'),('Ondansetron'),('Oral rehydration salts'),('Pantoprazole'),('Paracetamol'),('Paracetamol + Caffeine'),('Permethrin'),('Phenobarbital'),('Phenytoin'),('Pioglitazone'),('Povidone iodine'),('Pravastatin'),('Prazosin'),('Prednisolone'),('Pregabalin'),('Prochlorperazine'),('Promethazine'),('Propranolol'),('Rabeprazole'),('Ramipril'),('Ranolazine'),('Risperidone'),('Rivaroxaban'),('Rosuvastatin'),('Rupatadine'),('Salbutamol'),('Salmeterol + Fluticasone'),('Secnidazole'),('Sertraline'),('Sildenafil'),('Simvastatin'),('Sitagliptin'),('Sitagliptin + Metformin'),('Sodium valproate'),('Spironolactone'),('Sucralfate'),('Tamsulosin'),('Telmisartan'),('Terbinafine'),('Theophylline'),('Thiamine (Vitamin B1)'),('Tiotropium'),('Tizanidine'),('Tobramycin'),('Tolperisone'),('Torasemide'),('Tramadol'),('Tranexamic acid'),('Tretinoin'),('Trimetazidine'),('Ursodeoxycholic acid'),('Valsartan'),('Verapamil'),('Vildagliptin'),('Voglibose'),('Warfarin'),('Zinc') on conflict do nothing;
