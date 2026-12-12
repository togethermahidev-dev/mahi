-- Undo 20261212101000_staff_setup_codes: any verified authenticator app counts again, and the
-- set-up codes go. is_staff and require_staff as 20261015110000_staff_second_step. Audit rows that
-- name a staff member are kept: the old target-type rule comes back without checking them.
-- Run 20261212101010_staff_app_settings's undo first (it widens the same rule).
begin;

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

drop function public.staff_approve_factor(text, uuid);
drop function public.staff_approve_existing_factors();
drop function public.staff_factor_ok(uuid);
delete from public.auth_rate_limits where action = 'staff_setup';

alter table public.moderation_actions drop constraint moderation_actions_target_type_check;
alter table public.moderation_actions add constraint moderation_actions_target_type_check
  check (target_type in ('user', 'post', 'comment', 'message', 'report')) not valid;

alter table public.staff_users
  drop column approved_factor_id,
  drop column setup_code_hash,
  drop column setup_code_expires_at;
grant select on public.staff_users to authenticated;

delete from supabase_migrations.schema_migrations where version = '20261212101000';

notify pgrst, 'reload schema';

commit;
