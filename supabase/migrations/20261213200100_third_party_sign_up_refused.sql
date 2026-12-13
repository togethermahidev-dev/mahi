-- New accounts come only from complete-signup (security review 2026-12-13; lessons S-042, S-122).
-- Before: the Before User Created rule (20261008130000_security_followups) let any Apple or Google
-- sign-in make a new account. That path never asks for a date of birth or the terms agreement,
-- which complete-signup checks (13 or older, terms_accepted_at), so a direct Apple or Google
-- sign-in could skip both. And each refusal wrote the email address to the database log.
-- After: a sign-in with Apple or Google that would make a NEW account is refused with a 403 and a
-- message. The rule runs only when an account is created, so anyone who already has an account
-- still signs in with Apple or Google exactly as before. Email sign-ups are unchanged: they need
-- complete-signup's stamp on the checked code from the last 5 minutes. Refusals are logged with
-- the sign-up method only, never the email.
-- When an Apple or Google sign-up path checks age and terms too, a later migration lets those
-- providers through again (with whatever stamp that path sets).
-- Test: supabase/tests/third_party_sign_up_refused_test.sql
-- Undo: supabase/rollbacks/20261213200100_third_party_sign_up_refused.rollback.sql

create or replace function public.hook_require_verified_signup(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_provider text := event #>> '{user,app_metadata,provider}';
  v_email    text := lower(trim(event #>> '{user,email}'));
begin
  if v_provider = 'email' then
    if exists (
      select 1 from public.otp_codes c
      where c.email = v_email
        and c.purpose = 'signup'
        and c.verified_at > now() - interval '30 minutes'
        and c.signup_claimed_at > now() - interval '5 minutes'
    ) then
      return '{}'::jsonb;
    end if;
    raise log 'hook_require_verified_signup: email sign-up outside complete-signup refused';
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'Sign up in the Mahi app.'));
  end if;

  if v_provider in ('apple', 'google') then
    raise log 'hook_require_verified_signup: new % account refused (sign up with email first)', v_provider;
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'Sign up with your email in the Mahi app first.'));
  end if;

  raise log 'hook_require_verified_signup: sign-up method % refused', coalesce(v_provider, '(none)');
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Sign-up method not allowed.'));
end;
$$;
revoke execute on function public.hook_require_verified_signup(jsonb) from public, anon, authenticated;
grant execute on function public.hook_require_verified_signup(jsonb) to supabase_auth_admin;
