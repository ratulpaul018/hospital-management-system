-- QA fixes of 28 December 2026. Run this before deploying the matching backend. Existing data is not changed.

-- Why and by whom a visit was cancelled, so that the same person can undo it for a short while.
alter table appointments add column if not exists cancel_reason text;
alter table appointments add column if not exists cancelled_at timestamptz;
alter table appointments add column if not exists cancelled_by uuid references users(id);

-- Which in-app notifications a person has read. The notifications themselves are worked out on each request.
create table if not exists notification_reads (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  read_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table notification_reads enable row level security;
revoke all on notification_reads from anon, authenticated;

-- Doctor names in Bangla. The clinic fills these in; the English name is shown while one is empty.
alter table doctors add column if not exists full_name_bn text;
