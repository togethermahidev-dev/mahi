-- Each code belongs to its request, and nobody on another network can stop a person getting or
-- using their own code (20261213200900_code_requests; review 2026-12-13 H1, M1):
-- * issue_code hands back a random request id, stored with the code and its network's hash
-- * per email limits (1 a minute, 5 an hour) and tries (10 a day) count only the caller's network
-- * a new code retires only open codes asked from the same network
-- * across networks nothing is refused: an "alert" for staff instead; log-in codes have no
--   overall refusal any more
-- * nobody signed in or out can read the codes or call the functions
begin;
select plan(17);

-- 1. The request id.
create temp table cr_answer as
select public.issue_code('cr-a@example.invalid', 'login', repeat('a', 64), 'ip:192.0.2.1', 'send-otp-login') as a;
select is((select a ->> 'request_id' from cr_answer),
  (select request_id::text from public.otp_codes where email = 'cr-a@example.invalid' and not used),
  'issue_code answers the request id stored with the code');
select is((select network_hash from public.otp_codes where email = 'cr-a@example.invalid'),
  encode(sha256(convert_to('ip:192.0.2.1', 'UTF8')), 'hex'), 'and the hash of the network that asked');

-- 2. A stranger's sends never stop the person's own.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash)
select 'cr-b@example.invalid', 'h', now() + interval '5 minutes', now() - interval '20 seconds', 'login',
       encode(sha256(convert_to('ip:192.0.2.66', 'UTF8')), 'hex')
from generate_series(1, 5);
select is(public.issue_code('cr-b@example.invalid', 'login', repeat('b', 64), 'ip:192.0.2.66', 'send-otp-login') ->> 'refused',
  'minute', 'the stranger''s network is still held to one code a minute');
select ok(public.issue_code('cr-b@example.invalid', 'login', repeat('c', 64), 'ip:192.0.2.2', 'send-otp-login') ? 'request_id',
  'after 5 codes for the email in minutes from another network, the person still gets a code');
select is((select count(*)::int from public.otp_codes where email = 'cr-b@example.invalid' and not used), 6,
  'and the new code retires none of the stranger''s, nor they the person''s');
select ok(public.issue_code('cr-b@example.invalid', 'signup', repeat('c', 64), 'ip:192.0.2.66', 'send-otp') ? 'id',
  'sign-up codes are still counted apart');

-- Same network: the old code is retired, five an hour.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash)
select 'cr-c@example.invalid', 'h', now() + interval '5 minutes', now() - interval '10 minutes', 'login',
       encode(sha256(convert_to('ip:192.0.2.3', 'UTF8')), 'hex')
from generate_series(1, 4);
select ok(public.issue_code('cr-c@example.invalid', 'login', repeat('d', 64), 'ip:192.0.2.3', 'send-otp-login') ? 'id',
  'the fifth code in an hour from one network goes through');
select is((select count(*)::int from public.otp_codes where email = 'cr-c@example.invalid' and not used), 1,
  'and retires that network''s older codes');
update public.otp_codes set created_at = now() - interval '2 minutes' where email = 'cr-c@example.invalid';
select is(public.issue_code('cr-c@example.invalid', 'login', repeat('d', 64), 'ip:192.0.2.3', 'send-otp-login') ->> 'refused',
  'hour', 'the sixth from that network in an hour is refused');

-- 3. A stranger's tries never stop the person's own.
insert into public.auth_rate_limits (ip, action, created_at)
select 'ip:192.0.2.' || (100 + i % 7), public.code_try_action('cr-d@example.invalid', 'login'), now() - interval '1 hour'
from generate_series(1, 140) i;
select is(public.take_code_try('cr-d@example.invalid', 'login', 'ip:192.0.2.4'), true,
  'after 140 wrong tries from 7 other networks, the person can still try');
select ok(public.issue_code('cr-d@example.invalid', 'login', repeat('e', 64), 'ip:192.0.2.4', 'send-otp-login') ? 'id',
  'and still gets a code');
insert into public.auth_rate_limits (ip, action, created_at)
select 'ip:192.0.2.5', public.code_try_action('cr-e@example.invalid', 'login'), now() - interval '1 hour'
from generate_series(1, 9);
select is(public.take_code_try('cr-e@example.invalid', 'login', 'ip:192.0.2.5'), true, 'the tenth try a day from a network goes ahead');
select is(public.take_code_try('cr-e@example.invalid', 'login', 'ip:192.0.2.5'), false, 'the eleventh is refused');

-- 4. Alerts, not refusals.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash)
select 'cr-f@example.invalid', 'h', now() - interval '1 minute', now() - interval '30 minutes', 'login', 'n' || i
from generate_series(1, 20) i;
select is(public.issue_code('cr-f@example.invalid', 'login', repeat('f', 64), 'ip:192.0.2.6', 'send-otp-login') ->> 'alert',
  'email', 'from 20 codes for one email in an hour, staff are alerted and the code still goes');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000c901', 'cr-acct@example.invalid');
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose)
select 'cr-acct@example.invalid', 'h', now() - interval '1 minute', now() - interval '30 minutes', 'login'
from generate_series(1, 500);
select is(public.issue_code('cr-g@example.invalid', 'login', repeat('a', 64), 'ip:192.0.2.7', 'send-otp-login') ->> 'alert',
  'busy', 'past 500 log-in codes emailed in an hour, a log-in code still goes, with an alert');

-- 5. Strangers.
set local role anon;
select throws_ok('select request_id from public.otp_codes', '42501', null, 'a signed-out caller cannot read request ids');
reset role;
select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-0000-0000-000000001c09', 'role', 'authenticated')::text, true);
select throws_ok($$select public.issue_code('cr-x@example.invalid', 'login', repeat('a', 64), 'ip:x', 'send-otp-login')$$,
  '42501', null, 'a signed-in stranger cannot issue a code');
reset role;

select * from finish();
rollback;
