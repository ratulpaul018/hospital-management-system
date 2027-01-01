-- Version 8, step 2. Messages between clinic accounts, and a choice for everyone of who may message them.
-- Patients keep their own threads in public.messages: a patient writes to a doctor they visit, a hospital's staff or the administrators.
-- This table is only for doctors, staff and administrators, so a message between two patients cannot exist in either table.
alter table public.users add column if not exists message_privacy text not null default 'everyone'
  check (message_privacy in ('everyone', 'care_team', 'admin_only'));

create table public.direct_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.users(id) on delete cascade,
  recipient_id uuid not null references public.users(id) on delete cascade,
  body_enc text not null,                -- encrypted by the backend, like every other message
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), id);
create index on public.direct_messages (recipient_id) where read_at is null;
create index on public.direct_messages (sender_id);
alter table public.direct_messages enable row level security; -- no policies: only the backend reads it
revoke all on public.direct_messages from anon, authenticated;

create function public.check_direct_message() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.users u where u.id in (new.sender_id, new.recipient_id) and u.role in ('doctor', 'receptionist', 'nurse', 'admin')) <> 2 then
    raise exception 'direct messages are only for clinic accounts';
  end if;
  return new;
end $$;
revoke execute on function public.check_direct_message() from public, anon, authenticated;
create trigger check_direct_message before insert on public.direct_messages for each row execute function public.check_direct_message();
