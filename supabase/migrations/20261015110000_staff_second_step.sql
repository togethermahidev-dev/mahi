-- Staff powers need the second step (security review, 2026-10-15). A staff account signed in with
-- only its password (aal1) gets no staff rights: require_staff (every staff action) and is_staff
-- (the read rules: hidden posts, removed comments, reports) both ask for aal2, which the staff
-- portal gets with an authenticator-app code. my_staff_role still answers at aal1, so the portal
-- can send a staff member on to the code step. Otherwise both functions are as
-- 20261008110000_staff_confirmed_email (is_staff) and 20261006100000_moderation (require_staff).
-- Test: supabase/tests/staff_second_step_test.sql
-- Undo: supabase/rollbacks/20261015110000_staff_second_step.rollback.sql

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and public.staff_role(auth.uid()) is not null;
$$;

create or replace function public.require_staff(p_admin_only boolean default false)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := public.staff_role(auth.uid());
begin
  if v_role is null then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'staff need the second step' using errcode = '42501';
  end if;
  if p_admin_only and v_role <> 'admin' then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

notify pgrst, 'reload schema';
