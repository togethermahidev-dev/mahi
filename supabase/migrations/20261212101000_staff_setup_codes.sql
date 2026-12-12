-- A staff authenticator app counts only once the owner's one-time set-up code approved it.
-- Before this, anyone who learned a staff member's password could set up their own authenticator
-- app (in the portal, or straight against Supabase Auth) and get full staff rights at aal2.
-- 1. staff_users keeps the approved app, and a set-up code (only its hash, good for 24 hours, used
--    once) that the owner makes with staff/setup-code.sql. Staff read only the safe columns of
--    their own row: never the hash.
-- 2. staff_factor_ok: the caller has no verified authenticator app other than the approved one.
--    is_staff (the read rules) and require_staff (every staff action) both ask for it, on top of
--    aal2. A second app set up past the portal takes the rights away until the owner fixes it.
-- 3. staff_approve_factor: the portal calls it right after the new app's first code. True: the
--    code matched, the app is approved, the code is used up, one audit row. False: the code is
--    wrong, used up or expired (the try still counts). Five tries an hour; the sixth is refused
--    (54000) even with the right code.
-- 4. Existing staff keep working: anyone who already has exactly one verified authenticator app
--    has it approved here (staff_approve_existing_factors). Someone with two or more needs the
--    owner: remove the extra app in Supabase, then a set-up code.
-- The audit log takes a new target type, 'staff'. Otherwise is_staff and require_staff are as
-- 20261015110000_staff_second_step. Every function assumes a stranger with a fresh account calls it.
-- Test: supabase/tests/staff_setup_codes_test.sql
-- Undo: supabase/rollbacks/20261212101000_staff_setup_codes.rollback.sql

-- 1. The approved app and the set-up code.
alter table public.staff_users
  add column approved_factor_id uuid,
  add column setup_code_hash text,
  add column setup_code_expires_at timestamptz;
revoke select on public.staff_users from anon, authenticated;
grant select (user_id, role, created_at, approved_factor_id) on public.staff_users to authenticated;

alter table public.moderation_actions drop constraint moderation_actions_target_type_check;
alter table public.moderation_actions add constraint moderation_actions_target_type_check
  check (target_type in ('user', 'post', 'comment', 'message', 'report', 'staff'));

-- 2. No verified authenticator app other than the approved one. Internal.
create function public.staff_factor_ok(p_user uuid)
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

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and public.staff_role(auth.uid()) is not null
     and public.staff_factor_ok(auth.uid());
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
  if not public.staff_factor_ok(auth.uid()) then
    raise exception 'staff need an approved authenticator app' using errcode = '42501';
  end if;
  if p_admin_only and v_role <> 'admin' then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- 3. The portal approves a newly set-up app with the owner's set-up code.
create function public.staff_approve_factor(p_setup_code text, p_factor_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_staff public.staff_users%rowtype;
  v_key text;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into v_staff from public.staff_users where user_id = v_uid and public.staff_role(v_uid) is not null
    for update;
  if not found then
    raise exception 'staff only' using errcode = '42501';
  end if;
  -- Five tries an hour, wrong ones included (a wrong code answers false, so the row stays).
  v_key := 'staff:' || v_uid;
  if (select count(*) from public.auth_rate_limits
       where ip = v_key and action = 'staff_setup' and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many tries' using errcode = '54000';
  end if;
  insert into public.auth_rate_limits (ip, action) values (v_key, 'staff_setup');
  if v_staff.setup_code_hash is null or v_staff.setup_code_expires_at is null
     or v_staff.setup_code_expires_at < now()
     or encode(extensions.digest(upper(btrim(coalesce(p_setup_code, ''))), 'sha256'), 'hex') <> v_staff.setup_code_hash then
    return false;
  end if;
  if not exists (select 1 from auth.mfa_factors f
                  where f.id = p_factor_id and f.user_id = v_uid and f.status = 'verified'
                    and f.factor_type = 'totp') then
    raise exception 'finish setting up the authenticator app first' using errcode = '22023';
  end if;
  update public.staff_users
     set approved_factor_id = p_factor_id, setup_code_hash = null, setup_code_expires_at = null
   where user_id = v_uid;
  perform public.log_moderation_action('approve_staff_factor', 'staff', v_uid, null, null,
                                       jsonb_build_object('factor_id', p_factor_id));
  return true;
end;
$$;

-- 4. Existing staff: their one verified authenticator app is approved. Internal; run once here.
create function public.staff_approve_existing_factors()
returns void
language sql
security definer
set search_path = public
as $$
  update public.staff_users s
     set approved_factor_id = (select f.id from auth.mfa_factors f
                                where f.user_id = s.user_id and f.status = 'verified' and f.factor_type = 'totp')
   where s.approved_factor_id is null
     and (select count(*) from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified') = 1
     and exists (select 1 from auth.mfa_factors f
                  where f.user_id = s.user_id and f.status = 'verified' and f.factor_type = 'totp');
$$;
select public.staff_approve_existing_factors();

revoke execute on function
  public.staff_factor_ok(uuid),
  public.staff_approve_factor(text, uuid),
  public.staff_approve_existing_factors()
from public, anon, authenticated;
grant execute on function public.staff_approve_factor(text, uuid) to authenticated;

notify pgrst, 'reload schema';
