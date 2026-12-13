-- Code emails and code tries are limited in the database, one caller at a time
-- (20261213200000_code_send_limits; lessons S-024, S-025, S-026):
-- * take_rate_slot: a per-address (or per-account) limit that counts and records in one step,
--   under a lock, so a burst can't all slip under it; nothing is recorded when it refuses
-- * issue_code: every check for one code email, and storing the code, in one step: per network
--   address (5 a minute, 30 an hour), per email (1 a minute, 5 an hour), tries left, and an
--   overall cap of 500 code emails an hour. The code row exists before the email is sent.
-- * take_code_try: tries count per email AND network address (10 a day since
--   20261213200900_code_requests, which dropped the ceiling across networks and counts the per
--   email limits per network, so a stranger can't lock someone out)
-- * any error is an error (the server functions answer 429), never a quiet yes
-- * nobody signed in or out can call any of them
-- The parallel version (30 calls at once) is supabase/tests/parallel/code_limits.sh.
begin;
select plan(41);

-- 1. Who may call them.
select is(has_function_privilege('anon', 'public.take_rate_slot(text, text, integer, integer, integer)', 'execute')
       or has_function_privilege('authenticated', 'public.take_rate_slot(text, text, integer, integer, integer)', 'execute'),
  false, 'the app cannot take rate slots');
select is(has_function_privilege('anon', 'public.issue_code(text, text, text, text, text)', 'execute')
       or has_function_privilege('authenticated', 'public.issue_code(text, text, text, text, text)', 'execute'),
  false, 'the app cannot issue codes');
select is(has_function_privilege('anon', 'public.take_code_try(text, text, text)', 'execute')
       or has_function_privilege('authenticated', 'public.take_code_try(text, text, text)', 'execute'),
  false, 'the app cannot take code tries');
select ok(has_function_privilege('service_role', 'public.issue_code(text, text, text, text, text)', 'execute')
      and has_function_privilege('service_role', 'public.take_code_try(text, text, text)', 'execute')
      and has_function_privilege('service_role', 'public.take_rate_slot(text, text, integer, integer, integer)', 'execute'),
  'the server functions can');
select is((select count(*)::int from pg_proc
           where oid in ('public.take_rate_slot(text, text, integer, integer, integer)'::regprocedure,
                         'public.issue_code(text, text, text, text, text)'::regprocedure,
                         'public.take_code_try(text, text, text)'::regprocedure)
             and prosecdef and proconfig @> array['search_path=public']
             and prosrc like '%pg_advisory_xact_lock%'), 3,
  'each runs as its owner, with a fixed search path, one caller at a time');

select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-0000-0000-0000c0de0001', 'role', 'authenticated')::text, true);
select throws_ok($$select public.issue_code('csl-x@example.invalid', 'reset', repeat('a', 64), 'ip:x', 'send-reset-code')$$,
  '42501', null, 'a signed-in stranger is refused');
select throws_ok($$select public.take_rate_slot('ip:x', 'check-email', 10, 30)$$,
  '42501', null, 'and cannot take a slot');
reset role;
set local role anon;
select throws_ok($$select public.take_code_try('csl-x@example.invalid', 'reset', 'ip:x')$$,
  '42501', null, 'a signed-out caller is refused');
reset role;

-- 2. take_rate_slot.
select is(public.take_rate_slot('ip:198.51.100.1', 'csl-test', 2, 10), true, 'first slot');
select is(public.take_rate_slot('ip:198.51.100.1', 'csl-test', 2, 10), true, 'second slot');
select is(public.take_rate_slot('ip:198.51.100.1', 'csl-test', 2, 10), false, 'the third in a minute is refused');
select is((select count(*)::int from public.auth_rate_limits where ip = 'ip:198.51.100.1' and action = 'csl-test'), 2,
  'a refusal records nothing');
select is(public.take_rate_slot('ip:198.51.100.2', 'csl-test', 2, 10), true, 'another address has its own slots');
insert into public.auth_rate_limits (ip, action, created_at)
select 'user:csl-day', 'csl-day', now() - interval '3 hours' from generate_series(1, 3);
select is(public.take_rate_slot('user:csl-day', 'csl-day', null, null, 3), false,
  'a day limit counts the last 24 hours');
insert into public.auth_rate_limits (ip, action, created_at) values ('user:csl-old', 'csl-day', now() - interval '25 hours');
select is(public.take_rate_slot('user:csl-old', 'csl-day', null, null, 1), true, 'older rows do not count');
select throws_ok($$select public.take_rate_slot('', 'csl-test', 1, 1)$$, '22023', null,
  'no key is an error, never a yes');

-- 3. issue_code: a good request.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash) values
  ('csl-a@example.invalid', 'old', now() + interval '5 minutes', now() - interval '5 minutes', 'reset', encode(sha256(convert_to('ip:198.51.100.10', 'UTF8')), 'hex'));
select ok(public.issue_code(' CSL-A@example.invalid ', 'reset', repeat('b', 64), 'ip:198.51.100.10', 'send-reset-code') ? 'id',
  'a code is issued');
select is((select count(*)::int from public.otp_codes
           where email = 'csl-a@example.invalid' and purpose = 'reset' and not used), 1,
  'only the new code is open (older ones from the same network are retired)');
select ok((select code_hash = repeat('b', 64) and expires_at between now() + interval '9 minutes' and now() + interval '11 minutes'
           from public.otp_codes where email = 'csl-a@example.invalid' and not used),
  'the new code keeps only its hash and lasts 10 minutes');

-- Per email: 1 a minute, 5 an hour.
select is(public.issue_code('csl-a@example.invalid', 'reset', repeat('c', 64), 'ip:198.51.100.10', 'send-reset-code') ->> 'refused',
  'minute', 'a second code for the same email within a minute is refused');
select is((select count(*)::int from public.otp_codes where email = 'csl-a@example.invalid'), 2,
  'and stores nothing');
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose, network_hash)
select 'csl-b@example.invalid', 'h', now() - interval '1 minute', now() - interval '10 minutes', 'signup', encode(sha256(convert_to('ip:198.51.100.12', 'UTF8')), 'hex')
from generate_series(1, 5);
select is(public.issue_code('csl-b@example.invalid', 'signup', repeat('d', 64), 'ip:198.51.100.12', 'send-otp') ->> 'refused',
  'hour', 'a sixth code for the same email within an hour is refused');
select ok(public.issue_code('csl-b@example.invalid', 'reset', repeat('d', 64), 'ip:198.51.100.12', 'send-reset-code') ? 'id',
  'sign-up and reset codes are counted apart');

-- Per network address: 5 a minute, and refused emails still count against it.
select ok(public.issue_code('csl-n' || i || '@example.invalid', 'signup', repeat('e', 64), 'ip:198.51.100.20', 'send-otp') ? 'id',
  'address request ' || i || ' goes through')
from generate_series(1, 4) i;
select ok(public.issue_code('csl-b@example.invalid', 'signup', repeat('e', 64), 'ip:198.51.100.20', 'send-otp') ? 'id',
  'a fifth request from the address goes through: codes asked from other networks do not count (20261213200900)');
select is(public.issue_code('csl-n6@example.invalid', 'signup', repeat('e', 64), 'ip:198.51.100.20', 'send-otp') ->> 'refused',
  'network', 'the sixth request from one address in a minute is refused, whatever the email');
select ok(public.issue_code('csl-n6@example.invalid', 'signup', repeat('e', 64), 'ip:198.51.100.21', 'send-otp') ? 'id',
  'another address is not held up');

-- 4. Tries: per email AND network address.
insert into public.auth_rate_limits (ip, action, created_at)
select 'ip:198.51.100.30', 'code-try:reset:' || encode(sha256(convert_to('csl-c@example.invalid', 'UTF8')), 'hex'),
       now() - interval '2 hours'
from generate_series(1, 9);
select is(public.take_code_try('csl-c@example.invalid', 'reset', 'ip:198.51.100.30'), true,
  'the tenth try from one address goes ahead (20261213200900)');
select is(public.take_code_try('csl-c@example.invalid', 'reset', 'ip:198.51.100.30'), false,
  'the eleventh from that address is refused for the day');
select is(public.issue_code('csl-c@example.invalid', 'reset', repeat('f', 64), 'ip:198.51.100.30', 'send-reset-code') ->> 'refused',
  'tries', 'and that address cannot ask for another code for that email');
select is(public.take_code_try('csl-c@example.invalid', 'reset', 'ip:198.51.100.31'), true,
  'the real person on another network can still try (a stranger cannot lock them out)');
select ok(public.issue_code('csl-c@example.invalid', 'reset', repeat('f', 64), 'ip:198.51.100.31', 'send-reset-code') ? 'id',
  'and can still get a code');
select is(public.take_code_try('csl-c@example.invalid', 'signup', 'ip:198.51.100.30'), true,
  'sign-up tries are counted apart from reset tries');
insert into public.auth_rate_limits (ip, action, created_at)
select 'ip:198.51.100.' || (40 + i % 10), 'code-try:signup:' || encode(sha256(convert_to('csl-d@example.invalid', 'UTF8')), 'hex'),
       now() - interval '1 hour'
from generate_series(1, 100) i;
select is(public.take_code_try('csl-d@example.invalid', 'signup', 'ip:198.51.100.99'), true,
  'after 100 tries in a day from other networks, another network can still try (20261213200900)');

-- 5. The overall cap: 500 code emails an hour.
insert into public.otp_codes (email, code_hash, expires_at, created_at, purpose)
select 'csl-many' || i || '@example.invalid', 'h', now() - interval '1 minute',
       now() - interval '30 minutes', 'signup'
from generate_series(1, 500 - (select count(*)::int from public.otp_codes where created_at > now() - interval '1 hour')) i;
select is(public.issue_code('csl-e@example.invalid', 'signup', repeat('a', 64), 'ip:198.51.100.50', 'send-otp') ->> 'refused',
  'busy', 'past 500 code emails in an hour, no more are sent');
delete from public.otp_codes where email like 'csl-many%';

-- 6. Errors are errors.
create function pg_temp.refuse_record() returns trigger language plpgsql as $$
begin
  raise exception 'record failed';
end;
$$;
create trigger csl_refuse_record before insert on public.auth_rate_limits
  for each row execute function pg_temp.refuse_record();
select throws_ok($$select public.issue_code('csl-g@example.invalid', 'signup', repeat('a', 64), 'ip:198.51.100.60', 'send-otp')$$,
  'P0001', 'record failed', 'when the address record fails, no code is issued');
select is((select count(*)::int from public.otp_codes where email = 'csl-g@example.invalid'), 0, 'and nothing is stored');
drop trigger csl_refuse_record on public.auth_rate_limits;
select throws_ok($$select public.issue_code('csl-h@example.invalid', 'other', repeat('a', 64), 'ip:198.51.100.61', 'send-otp')$$,
  '22023', null, 'an unknown kind of code is an error');

select * from finish();
rollback;
