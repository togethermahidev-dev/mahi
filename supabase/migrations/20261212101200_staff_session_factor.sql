-- Staff rights need this sign-in's second step to have used the approved authenticator app.
-- Before, someone with a staff password could set up a second app straight against the sign-in service,
-- sign in at aal2 with it, then delete it: staff_factor_ok saw no unapproved app left, and the
-- aal2 token kept full staff rights until it ran out (up to an hour).
-- staff_factor_ok (asked by is_staff for the read rules and by require_staff for every staff
-- action, on top of aal2) now also needs:
--   - the sign-in named by the token's session_id to be the caller's own, and
--   - that sign-in's second step (auth.sessions.factor_id) to be the approved app, and
--   - the approved app to still exist, verified.
-- A token without a session_id, a sign-in raised with another app, or one whose app was deleted
-- gets no staff rights. is_staff and require_staff are unchanged (20261212101000_staff_setup_codes).
-- Test: supabase/tests/staff_session_factor_test.sql
-- Undo: supabase/rollbacks/20261212101200_staff_session_factor.rollback.sql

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
         )
     and exists (
           select 1 from public.staff_users s
           join auth.mfa_factors f on f.id = s.approved_factor_id and f.user_id = s.user_id
                                  and f.status = 'verified'
           join auth.sessions ses on ses.factor_id = f.id and ses.user_id = s.user_id
           where s.user_id = p_user
             and ses.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
         );
$$;

revoke execute on function public.staff_factor_ok(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
