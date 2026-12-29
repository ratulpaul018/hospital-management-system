-- Version 6: staff and doctor sign-ups wait for an administrator, and the administrators are a fixed list.
-- Run this before deploying the matching backend. Existing accounts keep their roles.

-- The only emails that can hold the admin role. Kept in the database, not in the code, because the code is public.
-- It starts as the administrators you have today. Only the owner of the database can change it, in the SQL editor:
--   insert into private.admin_emails values ('you@example.com');
create table private.admin_emails (email text primary key check (email = lower(email)));
insert into private.admin_emails select distinct lower(email) from public.users where role = 'admin';
revoke all on private.admin_emails from public, anon, authenticated;

-- What a person asked for when signing up. Until it is approved the account stays a patient account.
create table public.access_requests (
  user_id uuid primary key references public.users(id) on delete cascade,
  requested text not null check (requested in ('staff', 'doctor')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.users(id) on delete set null,
  check ((status = 'pending') = (decided_at is null))
);
create index on public.access_requests (created_at) where status = 'pending';
alter table public.access_requests enable row level security;
revoke all on public.access_requests from anon, authenticated;

-- The database itself refuses both shortcuts, whatever the application does.
create function private.check_role() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role = 'admin' and not exists (select 1 from private.admin_emails a where a.email = lower(new.email)) then
    raise exception 'This email is not on the list of administrators.' using errcode = 'check_violation';
  end if;
  if new.role <> 'patient' and exists (select 1 from public.access_requests r where r.user_id = new.id and r.status <> 'approved') then
    raise exception 'This sign-up has not been approved.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger check_role before insert or update of role, email on public.users for each row execute function private.check_role();

-- As before, and it also settles an open request, because the owner of the database is deciding.
create or replace function private.set_role(account_email text, new_role public.user_role) returns text language plpgsql set search_path = '' as $$
declare account uuid;
begin
  select id into account from public.users where lower(email) = lower(account_email);
  if account is null then raise exception 'No such account. Register on the website and sign in once first.'; end if;
  if new_role <> 'patient' then
    update public.access_requests set status = 'approved', decided_at = now(), decided_by = null where user_id = account and status <> 'approved';
  end if;
  update public.users set role = new_role where id = account;
  insert into public.audit_logs (actor_role, action, entity, entity_id, meta)
  values ('system', 'user.role_set_from_server', 'user', account::text, jsonb_build_object('role', new_role));
  return account_email || ' is now ' || new_role;
end $$;
revoke execute on all functions in schema private from public, anon, authenticated;

insert into public.notification_templates (event_type, language, subject, body, approved) values
('access_requested','en','A new {kind} account is waiting for approval',E'Hello,\n\nSomeone signed up on the website and asked for {kind} access. Nothing opens for them until an administrator approves it.\n\nReview it here: {site}/app/users',true),
('access_approved','en','Your {clinic} account is approved',E'Hello {name},\n\nAn administrator approved your account. Sign in here: {site}/login',true),
('access_approved','bn','{clinic}: আপনার অ্যাকাউন্ট অনুমোদিত হয়েছে',E'প্রিয় {name},\n\nঅ্যাডমিন আপনার অ্যাকাউন্ট অনুমোদন করেছেন। এখানে সাইন ইন করুন: {site}/login',true),
('access_rejected','en','Your {clinic} access request',E'Hello {name},\n\nAn administrator did not approve staff or doctor access for your account. You can still use it as a patient. If this looks wrong, please contact the clinic.',true),
('access_rejected','bn','{clinic}: আপনার অ্যাক্সেসের অনুরোধ',E'প্রিয় {name},\n\nঅ্যাডমিন আপনার অ্যাকাউন্টে স্টাফ বা ডাক্তার অ্যাক্সেস অনুমোদন করেননি। রোগী হিসেবে অ্যাকাউন্টটি ব্যবহার করতে পারবেন। ভুল মনে হলে ক্লিনিকে যোগাযোগ করুন।',true)
on conflict do nothing;
