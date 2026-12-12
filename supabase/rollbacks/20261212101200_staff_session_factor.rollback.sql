-- Undo 20261212101200_staff_session_factor: staff_factor_ok as 20261212101000_staff_setup_codes
-- (only "no verified app other than the approved one"; the sign-in's own app is not checked).
begin;

create or replace function public.staff_factor_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from auth.mfa_factors f
    left join public.staff_users s on s.user_id = f.user_id
    where f.user_id = p_user and f.status = 'verified'
      and f.id is distinct from s.approved_factor_id
  );
$$;

revoke execute on function public.staff_factor_ok(uuid) from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20261212101200';

notify pgrst, 'reload schema';
commit;
