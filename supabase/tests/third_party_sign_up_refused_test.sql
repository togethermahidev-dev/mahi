-- New accounts come only from complete-signup, which checks the date of birth and the terms
-- (20261213200100_third_party_sign_up_refused; lessons S-042, S-122):
-- * an Apple or Google sign-in that would make a NEW account is refused by the Before User
--   Created rule (it runs only when an account is made, so existing accounts still sign in)
-- * an email sign-up with complete-signup's fresh stamp still passes; without it, refused
-- * a refusal is logged without the email address
-- * nobody signed in or out can run the rule
begin;
select plan(9);

create function pg_temp.hook(p_provider text, p_email text) returns jsonb language sql as $$
  select public.hook_require_verified_signup(jsonb_build_object('user', jsonb_build_object(
    'email', p_email, 'app_metadata', jsonb_build_object('provider', p_provider))));
$$;

insert into public.otp_codes (email, code_hash, expires_at, used, verified_at, signup_claimed_at) values
  ('tps-claimed@example.invalid', 'x', now() + interval '10 minutes', true, now() - interval '2 minutes', now() - interval '1 minute'),
  ('tps-checked@example.invalid', 'x', now() + interval '10 minutes', true, now() - interval '2 minutes', null);

select is(pg_temp.hook('apple', 'tps-apple@example.invalid') #>> '{error,http_code}', '403',
  'a new account from Apple sign-in is refused (no age or terms check on that path)');
select is(pg_temp.hook('google', 'tps-google@example.invalid') #>> '{error,http_code}', '403',
  'a new account from Google sign-in is refused');
select is(pg_temp.hook('apple', 'tps-claimed@example.invalid') #>> '{error,http_code}', '403',
  'even for an email with a checked code (the stamp is for email sign-ups only)');
select is(pg_temp.hook('email', 'tps-claimed@example.invalid'), '{}'::jsonb,
  'an email sign-up with complete-signup''s fresh stamp still passes');
select is(pg_temp.hook('email', 'tps-checked@example.invalid') #>> '{error,http_code}', '403',
  'an email sign-up without the stamp is refused');
select is(pg_temp.hook(null, 'tps-none@example.invalid') #>> '{error,http_code}', '403',
  'no sign-up method is refused');

select ok((select prosrc not like '%v_email;%' and prosrc not like '%, v_email%'
           from pg_proc where oid = 'public.hook_require_verified_signup(jsonb)'::regprocedure),
  'refusals are logged without the email address');

select ok(not has_function_privilege('anon', 'public.hook_require_verified_signup(jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.hook_require_verified_signup(jsonb)', 'execute'),
  'the app cannot run the rule');
select ok(has_function_privilege('supabase_auth_admin', 'public.hook_require_verified_signup(jsonb)', 'execute'),
  'Supabase Auth still can');

select * from finish();
rollback;
