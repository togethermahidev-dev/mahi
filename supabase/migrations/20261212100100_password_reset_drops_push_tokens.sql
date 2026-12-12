-- A password reset also stops pushes to the account's old phones (security review 2026-12-12,
-- finding S-044). revoke_user_sessions (20261008100000_security_hardening), which reset-password
-- calls after setting the new password, signed every session out but kept the push tokens, so a
-- phone someone else held kept receiving the account's notifications. It now deletes them too;
-- the person's own phone registers its token again when they sign back in. Same arguments, same
-- return, still server only.
-- Test: supabase/tests/password_reset_push_tokens_test.sql
-- Undo: supabase/rollbacks/20261212100100_password_reset_drops_push_tokens.rollback.sql

create or replace function public.revoke_user_sessions(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.refresh_tokens where user_id = p_user::text;
  delete from auth.sessions where user_id = p_user;
  delete from public.push_tokens where user_id = p_user;
$$;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;
