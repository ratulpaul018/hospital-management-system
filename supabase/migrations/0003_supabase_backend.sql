-- Moves the backend onto Supabase: request limits, free-time calculation and the every-minute schedule.
-- Replaces Redis (limits) and Celery (schedule). Existing data is not changed.

-- Request limits. Only the Edge Function reads or writes this.
create table rate_limits (
  key text primary key,
  hits int not null,
  resets_at timestamptz not null
);
create index on rate_limits (resets_at);
alter table rate_limits enable row level security;
revoke all on rate_limits from anon, authenticated;

-- Free times for one doctor. The single source of every availability answer.
create function free_slots(p_doctor uuid, p_start date, p_days int, p_zone text)
returns setof timestamptz language sql stable set search_path = public as $$
  with today as (select (now() at time zone p_zone)::date as d),
  days as (
    select first + i as day
    from today, lateral (select greatest(p_start, d) as first) f, generate_series(0, least(p_days, d + 61 - first) - 1) i
  ),
  options as (
    select distinct t at time zone p_zone as starts_at, make_interval(mins => doc.consultation_minutes) as length
    from doctors doc
    join doctor_schedules s on s.doctor_id = doc.id
    join days on extract(isodow from days.day) - 1 = s.weekday
    cross join generate_series(days.day + s.start_time, days.day + s.end_time - make_interval(mins => doc.consultation_minutes),
                               make_interval(mins => doc.consultation_minutes)) t
    where doc.id = p_doctor and doc.is_active
  )
  select o.starts_at from options o
  where o.starts_at >= now() + interval '30 minutes'
    and not exists (select 1 from appointments a where a.doctor_id = p_doctor and a.status not in ('cancelled', 'no_show')
                    and a.starts_at < o.starts_at + o.length and a.ends_at > o.starts_at)
    and not exists (select 1 from doctor_time_off x where x.doctor_id = p_doctor
                    and x.starts_at < o.starts_at + o.length and x.ends_at > o.starts_at)
  order by o.starts_at
$$;
revoke execute on function free_slots(uuid, date, int, text) from public, anon, authenticated;

-- Everything below lives outside "public", so Supabase's web API cannot reach it at all.
create schema private;
revoke all on schema private from public, anon, authenticated;

create table private.scheduler (
  only_row boolean primary key default true check (only_row),
  project_url text,                         -- set once with private.connect_scheduler()
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_run timestamptz
);
insert into private.scheduler default values;

-- Reminders, repeated alerts for cases nobody has taken, and hand-over of notifications to n8n.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function private.run_scheduler() returns void language sql set search_path = '' as $$
  select net.http_post(
    url := s.project_url || '/functions/v1/api/jobs/run',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-scheduler-secret', s.secret),
    timeout_milliseconds := 60000)
  from private.scheduler s where s.project_url is not null
$$;
select cron.schedule('hms-every-minute', '* * * * *', 'select private.run_scheduler()');
-- pg_cron keeps a line for every run; a week is enough.
select cron.schedule('hms-clean-cron-log', '15 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- Run in the SQL editor:  select private.connect_scheduler('https://YOUR-PROJECT.supabase.co');
create function private.connect_scheduler(url text) returns text language plpgsql set search_path = '' as $$
begin
  if url !~ '^https?://[^/]+/?$' then raise exception 'Use only the project address, such as https://abcd.supabase.co'; end if;
  update private.scheduler set project_url = rtrim(url, '/');
  return 'Connected. The Automation page shows the schedule as running within two minutes.';
end $$;

-- Gives an existing account a role. Needed once, for the first administrator.
-- Run in the SQL editor:  select private.set_role('you@example.com', 'admin');
create function private.set_role(account_email text, new_role public.user_role) returns text language plpgsql set search_path = '' as $$
declare account uuid;
begin
  update public.users set role = new_role where lower(email) = lower(account_email) returning id into account;
  if account is null then raise exception 'No such account. Register on the website and sign in once first.'; end if;
  insert into public.audit_logs (actor_role, action, entity, entity_id, meta)
  values ('system', 'user.role_set_from_server', 'user', account::text, jsonb_build_object('role', new_role));
  return account_email || ' is now ' || new_role;
end $$;
revoke execute on all functions in schema private from public, anon, authenticated;
