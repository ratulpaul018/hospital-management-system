-- Replaces the demo phone number with the clinic's real one. Run in the Supabase SQL editor.
-- Change the number on the next line first. The block stops if you do not.
do $$
declare
  real_number text := 'PUT-THE-REAL-NUMBER-HERE';
begin
  if real_number !~ '^[+0-9][0-9 -]{6,}$' then raise exception 'Set real_number first.'; end if;
  update app_settings set value = value || jsonb_build_object('phone', real_number), updated_at = now()
    where key = 'clinic' and value->>'phone' = '+880 0000-000000 (demo)';
  update kb_documents set content = replace(replace(content, '+880 0000-000000 (demo number)', real_number), '+৮৮০ ০০০০-০০০০০০ (ডেমো নম্বর)', real_number);
  update kb_chunks set content = replace(replace(content, '+880 0000-000000 (demo number)', real_number), '+৮৮০ ০০০০-০০০০০০ (ডেমো নম্বর)', real_number);
end $$;
