-- Made-up hospitals and doctors, so that the search by country, area and hospital has something to show.
-- Run in the Supabase SQL editor after migration 0009. Real records are not changed. delete-demo.sql removes it all.
-- Every row has a fixed id starting "de300000" (doctors) or "de400000" (hospitals), and "(Demo)" in its name.
do $$ begin
  if exists (select 1 from hospitals where id = 'de400000-0000-4000-8000-000000000002') then
    raise exception 'The demo hospitals are already loaded.';
  end if;

  insert into hospitals (id, name, area_id, address, phone, closed_days, verified_at)
  select x.id::uuid, x.name, a.id, x.address, x.phone, x.closed::int[], now()
  from (values
    ('de400000-0000-4000-8000-000000000002', 'Green Valley Hospital (Demo)', 'Gulshan', 'House 1, Road 2, Gulshan, Dhaka (demo)', '+880 0000-000002 (demo)', '{4}'),
    ('de400000-0000-4000-8000-000000000003', 'Harbour Care Hospital (Demo)', 'Panchlaish', '3 Hill Road, Panchlaish, Chattogram (demo)', '+880 0000-000003 (demo)', '{4}')
  ) x(id, name, area, address, phone, closed) join areas a on a.country_code = 'BD' and a.name = x.area;

  insert into doctors (id, full_name, title, specialty_id, qualifications, bio, phone, show_phone, licence_number, licence_country, licence_checked_at)
  select ('de300000-0000-4000-8000-000000000' || x.n)::uuid, x.name || ' (Demo)', x.title, s.id, x.qualifications,
         'Made-up profile for testing. This is not a real doctor.', x.phone, x.phone <> '', 'DEMO-' || x.n, 'BD', now()
  from (values
    ('111', 'Dr. Farid Ahmed',     'Neurologist',        'Neurology',     'MBBS, MD (Neurology) (demo)', '+880 0000-000111'),
    ('112', 'Dr. Lubna Chowdhury', 'Orthopedic surgeon', 'Orthopedics',   'MBBS, MS (Ortho) (demo)',     ''),
    ('113', 'Dr. Sharmin Sultana', 'ENT specialist',     'ENT',           'MBBS, DLO (demo)',            '')
  ) x(n, name, title, specialty, qualifications, phone) join specialties s on s.name = x.specialty;

  -- The first two doctors sit at both new hospitals, on different days.
  insert into doctor_hospitals (doctor_id, hospital_id, fee, reception_phone)
  select ('de300000-0000-4000-8000-000000000' || n)::uuid, ('de400000-0000-4000-8000-00000000000' || h)::uuid, fee, '+880 0000-000' || n || ' (demo)'
  from (values ('111', 2, 1500), ('111', 3, 1200), ('112', 2, 1300), ('112', 3, 1000), ('113', 3, 800)) x(n, h, fee);

  insert into doctor_schedules (doctor_id, hospital_id, weekday, start_time, end_time)
  select ('de300000-0000-4000-8000-000000000' || n)::uuid, ('de400000-0000-4000-8000-00000000000' || h)::uuid, w, a::time, b::time
  from (values ('111', 2, '{5,0,2}', '10:00', '14:00'), ('111', 3, '{6,1,3}', '16:00', '19:00'),
               ('112', 2, '{6,1,3}', '10:00', '13:00'), ('112', 3, '{5,0,2}', '16:00', '19:00'),
               ('113', 3, '{5,6,0,1,2,3}', '10:00', '13:00')) x(n, h, days, a, b), unnest(x.days::int[]) w;

  insert into audit_logs (actor_role, action, entity) values ('system', 'demo_hospitals.loaded', 'setting');
end $$;
