-- Version 8, step 1. Run this before deploying the matching backend. Nothing is deleted.
-- 1. A doctor who signs up says which hospital they work at; an administrator sees it and links them on approval.
-- 2. A hospital can have its own opening and closing time. Empty means the clinic's usual hours (app_settings, key "hours").
alter table public.access_requests add column if not exists hospital_id uuid references public.hospitals(id) on delete set null;

alter table public.hospitals
  add column if not exists opens time,
  add column if not exists closes time;
alter table public.hospitals drop constraint if exists hospitals_hours_check;
alter table public.hospitals add constraint hospitals_hours_check check ((opens is null) = (closes is null) and (opens is null or opens < closes));

insert into public.app_settings (key, value) values ('hours', '{"closed_days":[4],"open":"09:00","close":"20:00"}') on conflict (key) do nothing;
