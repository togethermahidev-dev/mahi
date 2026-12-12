-- The old date-of-birth and phone columns on profiles can never hold a value (security review
-- 2026-12-12, finding S-011).
-- Since 20261006130000_private_details both values live in profile_private (only the person reads
-- them); a trigger moves anything written to profiles.date_of_birth / contact_number across and
-- empties the columns. The review asked to take the two columns out of the sign-up insert grant
-- (20261008100000). That is NOT done: every installed build (10 to 14) and today's app still send
-- both at sign-up (ui/src/components/CreateAccountSheet.tsx), and a column outside the grant
-- refuses the whole insert, so nobody could sign up. Revoking their read (or dropping the columns)
-- would likewise break the select('*') those builds run. Instead:
--   1. any value still on profiles is moved to profile_private (kept where a private value already
--      exists) and cleared;
--   2. a check makes both columns always empty, so if the relay trigger were ever dropped or
--      disabled, a write carrying a value is refused instead of leaving it readable to everyone.
-- The columns and grants can go once no installed build sends them.
-- Test: supabase/tests/profiles_private_columns_empty_test.sql
-- Undo: supabase/rollbacks/20261212100300_profiles_private_columns_stay_empty.rollback.sql

insert into public.profile_private (id, date_of_birth, contact_number)
select id, date_of_birth, contact_number from public.profiles
where date_of_birth is not null or contact_number is not null
on conflict (id) do update
  set date_of_birth  = coalesce(profile_private.date_of_birth, excluded.date_of_birth),
      contact_number = coalesce(profile_private.contact_number, excluded.contact_number),
      updated_at = now();

alter table public.profiles disable trigger trg_profiles_updated_at;
alter table public.profiles disable trigger trg_profiles_move_private_details;
update public.profiles set date_of_birth = null, contact_number = null
where date_of_birth is not null or contact_number is not null;
alter table public.profiles enable trigger trg_profiles_move_private_details;
alter table public.profiles enable trigger trg_profiles_updated_at;

alter table public.profiles
  add constraint profiles_private_columns_empty
  check (date_of_birth is null and contact_number is null);
