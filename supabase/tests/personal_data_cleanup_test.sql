-- Code and network-address records go after 2 days (20261212101600_personal_data_cleanup; the
-- privacy policy says so).
-- * auth_rate_limits (network address or account key per send or try): rows over 2 days old go
-- * otp_codes (each emailed sign-up or reset code, with the email address): rows made over 2 days
--   ago go, but never one that has not expired yet
-- * newer rows stay: the longest look-back that reads them is 24 hours (tries per day)
-- * a daily job runs it; nobody signed in or out can call it
-- Runs locally (the local cron stand-in records jobs in cron.job) and on the live database.
begin;
select plan(12);

-- Only this test's rows count.
insert into public.auth_rate_limits (ip, action, created_at) values
  ('ip:203.0.113.10', 'cleanup_test', now() - interval '3 days'),
  ('ip:203.0.113.11', 'cleanup_test', now() - interval '1 hour'),
  ('ip:203.0.113.12', 'cleanup_test', now() - interval '47 hours');
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose) values
  ('cleanup-old@example.invalid',     'h', now() - interval '3 days' + interval '10 minutes', now() - interval '3 days', 'signup'),
  ('cleanup-old-reset@example.invalid','h', now() - interval '3 days' + interval '10 minutes', now() - interval '3 days', 'reset'),
  ('cleanup-new@example.invalid',     'h', now() - interval '50 minutes', now() - interval '1 hour', 'signup'),
  -- Old but somehow still unexpired: never taken early.
  ('cleanup-unexpired@example.invalid','h', now() + interval '1 hour', now() - interval '3 days', 'signup');

-- 1. Who may call it.
select is(has_function_privilege('authenticated', 'public.clear_old_personal_data()', 'execute'), false,
  'a signed-in stranger cannot run the clean-up');
select is(has_function_privilege('anon', 'public.clear_old_personal_data()', 'execute'), false,
  'a signed-out caller cannot run the clean-up');
select is(has_function_privilege('public', 'public.clear_old_personal_data()', 'execute'), false,
  'nor can everyone by default');
select ok((select p.prosecdef and p.proconfig @> array['search_path=public']
           from pg_proc p where p.oid = 'public.clear_old_personal_data()'::regprocedure),
  'it runs as its owner with a fixed search path');

select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-0000-0000-0000c1ea0001', 'role', 'authenticated')::text, true);
select throws_ok($$select public.clear_old_personal_data()$$, '42501', null,
  'a signed-in call is refused');
reset role;

-- 2. What goes and what stays.
select lives_ok($$select public.clear_old_personal_data()$$, 'the clean-up runs');
select is((select count(*)::int from public.auth_rate_limits where ip = 'ip:203.0.113.10'), 0,
  'an address record 3 days old is deleted');
select is((select count(*)::int from public.auth_rate_limits where ip in ('ip:203.0.113.11', 'ip:203.0.113.12')), 2,
  'address records 1 hour and 47 hours old stay');
select is((select count(*)::int from public.otp_codes
           where email in ('cleanup-old@example.invalid', 'cleanup-old-reset@example.invalid')), 0,
  'sign-up and reset codes 3 days old are deleted, with their email addresses');
select is((select count(*)::int from public.otp_codes where email = 'cleanup-new@example.invalid'), 1,
  'a code 1 hour old stays');
select is((select count(*)::int from public.otp_codes where email = 'cleanup-unexpired@example.invalid'), 1,
  'a code that has not expired is never deleted early');

-- 3. The daily job.
select is((select count(*)::int from cron.job
           where jobname = 'clear-old-personal-data'
             and schedule = '41 3 * * *'
             and command = 'select public.clear_old_personal_data()'), 1,
  'the clean-up runs every day');

select * from finish();
rollback;
