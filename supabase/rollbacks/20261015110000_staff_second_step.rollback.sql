-- Undo 20261015110000_staff_second_step: staff rights no longer ask for the second step. is_staff as
-- 20261008110000_staff_confirmed_email, require_staff as 20261006100000_moderation.
begin;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.staff_role(auth.uid()) is not null;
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
  if p_admin_only and v_role <> 'admin' then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

delete from supabase_migrations.schema_migrations where version = '20261015110000';

notify pgrst, 'reload schema';

commit;
