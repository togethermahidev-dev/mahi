-- Log-in codes (20261213200800_log_in_codes): an emailed code is the way into an existing account.
-- * otp_codes takes purpose 'login', and issue_code / take_code_try accept it
-- * a log-in code can never make an account (the sign-up hook reads sign-up codes only), and
--   log-in and sign-up codes never retire or count for each other
-- * the same limits hold for log-in codes: per email 1 a minute and 5 an hour, per network address
--   5 a minute, tries a day per email from one address (10 since 20261213200900_code_requests,
--   which also counts the per email limits per network: see code_requests_test.sql)
-- * log-in codes: past 500 an hour emailed to accounts, an alert for staff, never a refusal
--   (20261213200900); sign-up and reset codes keep their shared 500 an hour
-- * nobody signed in or out can read or write the codes, or call the code functions
-- login-with-code reads only purpose 'login' and complete-signup only 'signup'
-- (supabase/functions/_shared/signIn_test.ts).
begin;
select plan(32);

create function pg_temp.hook(p_email text) returns jsonb language sql as $$
  select public.hook_require_verified_signup(jsonb_build_object('user', jsonb_build_object(
    'email', p_email,
    'app_metadata', jsonb_build_object('provider', 'email', 'signup_via', 'complete-signup'))));
$$;

-- 1. The table takes log-in codes.
insert into public.otp_codes (email, code_hash, expires_at, purpose) values
  ('lic-a@example.invalid', 'x', now() + interval '10 minutes', 'login');
select is((select purpose from public.otp_codes where email = 'lic-a@example.invalid'), 'login',
  'a log-in code can be stored');
select throws_ok(
  $$insert into public.otp_codes (email, code_hash, expires_at, purpose)
    values ('lic-odd@example.invalid', 'x', now(), 'other')$$,
  '23514', null, 'any other kind of code is still refused');

-- 2. A log-in code never makes an account.
insert into public.otp_codes (email, code_hash, expires_at, used, verified_at, signup_claimed_at, purpose) values
  ('lic-login-only@example.invalid', 'x', now() + interval '10 minutes', true, now() - interval '1 minute', now(), 'login'),
  ('lic-signup@example.invalid', 'x', now() + interval '10 minutes', true, now() - interval '1 minute', now(), 'signup');
select is(pg_temp.hook('lic-login-only@example.invalid') #>> '{error,http_code}', '403',
  'a checked and claimed log-in code does not allow an email sign-up');
select is(pg_temp.hook('lic-signup@example.invalid'), '{}'::jsonb,
  'a checked and claimed sign-up code still does');

-- 3. issue_code for log-in codes.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose) values
  ('lic-b@example.invalid', 'open-signup', now() + interval '5 minutes', now() - interval '5 minutes', 'signup');
select ok(public.issue_code(' LIC-B@example.invalid ', 'login', repeat('a', 64), 'ip:203.0.113.1', 'send-otp-login') ? 'id',
  'a log-in code is issued');
select ok((select code_hash = repeat('a', 64) and expires_at between now() + interval '9 minutes' and now() + interval '11 minutes'
           from public.otp_codes where email = 'lic-b@example.invalid' and purpose = 'login' and not used),
  'it keeps only its hash and lasts 10 minutes');
select is((select used from public.otp_codes where email = 'lic-b@example.invalid' and code_hash = 'open-signup'), false,
  'a new log-in code leaves the open sign-up code alone');
select is(public.issue_code('lic-b@example.invalid', 'login', repeat('b', 64), 'ip:203.0.113.1', 'send-otp-login') ->> 'refused',
  'minute', 'a second log-in code for the same email within a minute from the same network is refused');
select ok(public.issue_code('lic-b@example.invalid', 'signup', repeat('c', 64), 'ip:203.0.113.2', 'send-otp') ? 'id',
  'a sign-up code for the same email still goes through (counted apart)');
select is((select count(*)::int from public.otp_codes
           where email = 'lic-b@example.invalid' and purpose = 'login' and not used), 1,
  'and a new sign-up code leaves the open log-in code alone');

insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash)
select 'lic-c@example.invalid', 'h', now() - interval '1 minute', now() - interval '10 minutes', 'login', encode(sha256(convert_to('ip:203.0.113.3', 'UTF8')), 'hex')
from generate_series(1, 5);
select is(public.issue_code('lic-c@example.invalid', 'login', repeat('d', 64), 'ip:203.0.113.3', 'send-otp-login') ->> 'refused',
  'hour', 'a sixth log-in code for the same email within an hour is refused');
select ok(public.issue_code('lic-c@example.invalid', 'reset', repeat('d', 64), 'ip:203.0.113.3', 'send-reset-code') ? 'id',
  'reset codes are counted apart from log-in codes');

-- Per network address: 5 a minute.
select ok(public.issue_code('lic-n' || i || '@example.invalid', 'login', repeat('e', 64), 'ip:203.0.113.20', 'send-otp-login') ? 'id',
  'address request ' || i || ' goes through')
from generate_series(1, 5) i;
select is(public.issue_code('lic-n6@example.invalid', 'login', repeat('e', 64), 'ip:203.0.113.20', 'send-otp-login') ->> 'refused',
  'network', 'the sixth log-in request from one address in a minute is refused');

-- 4. Tries on log-in codes: per email AND network address.
insert into public.auth_rate_limits (ip, action, created_at)
select 'ip:203.0.113.30', 'code-try:login:' || encode(sha256(convert_to('lic-d@example.invalid', 'UTF8')), 'hex'),
       now() - interval '2 hours'
from generate_series(1, 9);
select is(public.take_code_try('lic-d@example.invalid', 'login', 'ip:203.0.113.30'), true,
  'the tenth log-in try from one address goes ahead (20261213200900_code_requests)');
select is(public.take_code_try('lic-d@example.invalid', 'login', 'ip:203.0.113.30'), false,
  'the eleventh is refused for the day');
select is(public.issue_code('lic-d@example.invalid', 'login', repeat('f', 64), 'ip:203.0.113.30', 'send-otp-login') ->> 'refused',
  'tries', 'and that address cannot ask for another log-in code for that email');
select is(public.take_code_try('lic-d@example.invalid', 'signup', 'ip:203.0.113.30'), true,
  'sign-up tries are counted apart from log-in tries');
select is(public.take_code_try('lic-d@example.invalid', 'login', 'ip:203.0.113.31'), true,
  'the real person on another network can still try');

-- 5. The hourly caps. Log-in codes count only when emailed to an account.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000c501', 'lic-acct-1@example.invalid'),
  ('00000000-0000-4000-8000-00000000c502', 'lic-acct-2@example.invalid'),
  ('00000000-0000-4000-8000-00000000c503', 'lic-acct-3@example.invalid'),
  ('00000000-0000-4000-8000-00000000c504', 'lic-acct-4@example.invalid');
delete from public.otp_codes;

insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose)
select 'lic-many' || i || '@example.invalid', 'h', now() - interval '1 minute', now() - interval '30 minutes', 'signup'
from generate_series(1, 500) i;
select ok(public.issue_code('lic-acct-2@example.invalid', 'login', repeat('a', 64), 'ip:203.0.113.50', 'send-otp-login') ? 'id',
  'past 500 sign-up codes in an hour, a log-in code is still sent');
select is(public.issue_code('lic-new@example.invalid', 'signup', repeat('a', 64), 'ip:203.0.113.51', 'send-otp') ->> 'refused',
  'busy', 'past 500 sign-up and reset codes in an hour, no more sign-up codes are sent');
delete from public.otp_codes;

insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose)
select 'lic-nobody' || i || '@example.invalid', 'h', now() - interval '1 minute', now() - interval '30 minutes', 'login'
from generate_series(1, 500) i;
select ok(public.issue_code('lic-acct-3@example.invalid', 'login', repeat('a', 64), 'ip:203.0.113.52', 'send-otp-login') ? 'id',
  'log-in codes for emails with no account are never sent, so they never use up the cap');
delete from public.otp_codes;

insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose)
select 'lic-acct-1@example.invalid', 'h', now() - interval '1 minute', now() - interval '30 minutes', 'login'
from generate_series(1, 500) i;
select is(public.issue_code('lic-acct-4@example.invalid', 'login', repeat('a', 64), 'ip:203.0.113.53', 'send-otp-login') ->> 'alert',
  'busy', 'past 500 log-in codes emailed to accounts in an hour, staff are alerted and log-in codes still go (20261213200900)');
delete from public.otp_codes;

-- 6. Strangers.
set local role anon;
select throws_ok('select 1 from public.otp_codes', '42501', null, 'a signed-out caller cannot read codes');
select throws_ok($$select public.issue_code('lic-x@example.invalid', 'login', repeat('a', 64), 'ip:x', 'send-otp-login')$$,
  '42501', null, 'or issue a log-in code');
reset role;
select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-0000-0000-000000001c01', 'role', 'authenticated')::text, true);
select throws_ok($$insert into public.otp_codes (email, code_hash, expires_at, purpose)
                   values ('lic-x@example.invalid', 'x', now() + interval '10 minutes', 'login')$$,
  '42501', null, 'a signed-in stranger cannot write a code');
select throws_ok($$update public.otp_codes set attempts = 0 where purpose = 'login'$$,
  '42501', null, 'or change one');
select throws_ok($$select public.take_code_try('lic-x@example.invalid', 'login', 'ip:x')$$,
  '42501', null, 'or take a log-in try');
reset role;

select * from finish();
rollback;
