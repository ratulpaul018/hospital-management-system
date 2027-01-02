-- Version 8, step 4. Joining two records of the same patient. Nothing is deleted: the second record stays, marked as merged.
alter table public.patients
  add column if not exists merged_into uuid references public.patients(id),
  add column if not exists merged_at timestamptz;
create index on public.patients (merged_into) where merged_into is not null;

-- What each merge moved, so that a mistake can be put right by hand.
create table public.patient_merges (
  id bigint generated always as identity primary key,
  kept_id uuid not null references public.patients(id),
  merged_id uuid not null unique references public.patients(id),
  merged_by uuid not null references public.users(id),
  moved jsonb not null,                  -- table name -> the ids that were moved
  created_at timestamptz not null default now()
);
create index on public.patient_merges (kept_id);
alter table public.patient_merges enable row level security;
revoke all on public.patient_merges from anon, authenticated;

-- A signed prescription still cannot change. The only exception: while the backend merges two records, the patient it belongs to,
-- and nothing else, may change to the record that is kept.
create or replace function public.guard_signed_prescription() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'signed prescriptions cannot be deleted'; end if;
    return old;
  end if;
  if current_setting('hms.merge_into', true) = new.patient_id::text and to_jsonb(new) - 'patient_id' = to_jsonb(old) - 'patient_id' then return new; end if;
  if old.status = 'void' then raise exception 'void prescriptions cannot change'; end if;
  if old.status = 'signed' and (new.status <> 'void'
     or (new.content_enc, new.signed_at, new.signed_by, new.content_sha256, new.doctor_id, new.patient_id, new.consultation_id)
        is distinct from
        (old.content_enc, old.signed_at, old.signed_by, old.content_sha256, old.doctor_id, old.patient_id, old.consultation_id)) then
    raise exception 'signed prescriptions are immutable; void it and write a new one';
  end if;
  return new;
end $$;
revoke execute on function public.guard_signed_prescription() from public, anon, authenticated;
