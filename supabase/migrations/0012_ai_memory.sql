-- Version 8, step 3. What the AI assistant remembers about one signed-in person, across visits.
-- There is no free-text column on purpose: a diagnosis, a symptom or a medicine cannot be stored here, only choices from fixed lists.
create table public.user_ai_memory (
  user_id uuid primary key references public.users(id) on delete cascade,
  language text check (language in ('en', 'bn')),
  hospital_id uuid references public.hospitals(id) on delete set null,
  area_id int references public.areas(id) on delete set null,
  contact text check (contact in ('phone', 'message', 'email')),
  updated_at timestamptz not null default now()
);
alter table public.user_ai_memory enable row level security; -- no policies: only the backend reads it, always by the signed-in user's id
revoke all on public.user_ai_memory from anon, authenticated;
