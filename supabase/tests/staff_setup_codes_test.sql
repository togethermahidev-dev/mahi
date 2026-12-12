-- A staff authenticator app counts only once the owner's one-time set-up code approved it
-- (20261212101000_staff_setup_codes). a: a stranger with a fresh account and a verified app.
-- m: a moderator with no set-up code. s: a moderator given a set-up code. x: an admin whose app was
-- set up before the codes (approved by the migration's own step, so existing staff keep working).
begin;
select plan(25);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e3' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.factor(p text, n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000e3f' || lpad((ascii(p) - 96)::text, 2, '0') || n::text)::uuid
$$;
create function pg_temp.as_user(p text, p_aal text default 'aal2') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', p_aal,
                             'session_id', pg_temp.uid(p))::text, true);
$$;
-- require_staff is internal (staff actions call it as their owner): run it as the owner with the
-- caller's claims.
create function pg_temp.claims(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(p), 'aal', 'aal2',
                                                 'session_id', pg_temp.uid(p))::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'ssc-' || c || '@example.invalid', now() from unnest(array['a','m','s','x']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'ssc_test_' || c from unnest(array['a','m','s','x']) c;
insert into public.staff_users (user_id, role) values
  (pg_temp.uid('m'), 'moderator'), (pg_temp.uid('s'), 'moderator'), (pg_temp.uid('x'), 'admin');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
  (pg_temp.factor('a', 1), pg_temp.uid('a'), 'totp', 'verified', now(), now()),
  (pg_temp.factor('m', 1), pg_temp.uid('m'), 'totp', 'verified', now(), now()),
  (pg_temp.factor('s', 1), pg_temp.uid('s'), 'totp', 'verified', now(), now()),
  (pg_temp.factor('s', 2), pg_temp.uid('s'), 'totp', 'unverified', now(), now()),
  (pg_temp.factor('x', 1), pg_temp.uid('x'), 'totp', 'verified', now(), now());
-- Each signed in with their app 1 (20261212101200_staff_session_factor); the sign-in takes the
-- account's id.
insert into auth.sessions (id, user_id, factor_id)
select pg_temp.uid(c), pg_temp.uid(c), pg_temp.factor(c, 1) from unnest(array['a','m','s','x']) c;
-- The owner's script gives s a set-up code.
update public.staff_users
   set setup_code_hash = encode(extensions.digest('C0DE1234C0DE1234', 'sha256'), 'hex'),
       setup_code_expires_at = now() + interval '24 hours'
 where user_id = pg_temp.uid('s');

-- 1. Existing staff with one authenticator app keep working: the migration's step approves it.
select public.staff_approve_existing_factors();
select is((select approved_factor_id from public.staff_users where user_id = pg_temp.uid('x')),
  pg_temp.factor('x', 1), 'an app set up before the codes is approved');
select pg_temp.claims('x');
select is(public.require_staff(true), pg_temp.uid('x'), 'existing admin: staff actions still work');
-- (m and s also had one verified app; the step is undone for them so the rest tests a new member.)
update public.staff_users set approved_factor_id = null where user_id in (pg_temp.uid('m'), pg_temp.uid('s'));

-- 2. Nobody but a signed-in staff member may call it.
select is(has_function_privilege('anon', 'public.staff_approve_factor(text, uuid)', 'execute'), false,
  'anon cannot call staff_approve_factor');
select is(has_function_privilege('authenticated', 'public.staff_approve_existing_factors()', 'execute'), false,
  'the approve-existing step is not callable from the app');
select pg_temp.as_user('a');
select throws_ok($$select public.staff_approve_factor('C0DE1234C0DE1234', pg_temp.factor('a', 1))$$,
  '42501', 'staff only', 'a stranger is refused');
select is(public.is_staff(), false, 'a stranger with an app is not staff');

-- 3. A staff member whose app has no set-up code behind it gets no staff rights.
select pg_temp.as_user('m');
select is(public.staff_approve_factor('', pg_temp.factor('m', 1)), false, 'no set-up code: refused');
select is(public.staff_approve_factor('C0DE1234C0DE1234', pg_temp.factor('m', 1)), false,
  'someone else''s set-up code: refused');
select is(public.is_staff(), false, 'unapproved app: not staff in the read rules');
select throws_ok($$select public.staff_get_queue()$$, '42501', null, 'unapproved app: a staff action is refused');
reset role;
select pg_temp.claims('m');
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'unapproved app: require_staff says why');
select is((select approved_factor_id from public.staff_users where user_id = pg_temp.uid('m')), null,
  'nothing was approved');

-- 4. The right code, the wrong app: only a verified app of their own.
select pg_temp.as_user('s');
select is(public.staff_approve_factor('wrong-code', pg_temp.factor('s', 1)), false, 'a wrong code: refused');
select throws_ok($$select public.staff_approve_factor('C0DE1234C0DE1234', pg_temp.factor('s', 2))$$,
  '22023', null, 'a half-finished app is refused');
select throws_ok($$select public.staff_approve_factor('C0DE1234C0DE1234', pg_temp.factor('a', 1))$$,
  '22023', null, 'someone else''s app is refused');

-- 5. The right code (any case, spaces round it) approves the app once, and is logged.
select is(public.staff_approve_factor(' c0de1234c0de1234 ', pg_temp.factor('s', 1)), true, 'the right code approves the app');
select is(public.is_staff(), true, 'approved app: staff');
select lives_ok($$select public.staff_get_queue()$$, 'approved app: a staff action goes through');
select is(public.staff_approve_factor('C0DE1234C0DE1234', pg_temp.factor('s', 1)), false, 'the code works only once');
reset role;
select is((select count(*)::int from public.moderation_actions
            where action = 'approve_staff_factor' and target_type = 'staff' and target_id = pg_temp.uid('s')), 1,
  'one audit row names the approval');

-- 6. A second verified app, set up past the portal, takes the staff rights away again.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
  (pg_temp.factor('s', 3), pg_temp.uid('s'), 'totp', 'verified', now(), now());
select pg_temp.claims('s');
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'a second, unapproved app: refused');
delete from auth.mfa_factors where id = pg_temp.factor('s', 3);

-- 7. An expired code is refused; five tries an hour, then the right code is refused too.
update public.staff_users
   set setup_code_hash = encode(extensions.digest('EXPIRED0EXPIRED0', 'sha256'), 'hex'),
       setup_code_expires_at = now() - interval '1 minute'
 where user_id = pg_temp.uid('m');
select pg_temp.as_user('m');
select is(public.staff_approve_factor('EXPIRED0EXPIRED0', pg_temp.factor('m', 1)), false, 'an expired code: refused');
reset role;
update public.staff_users
   set setup_code_expires_at = now() + interval '1 hour'
 where user_id = pg_temp.uid('m');
select pg_temp.as_user('m');
select is(public.staff_approve_factor('nope-4', pg_temp.factor('m', 1)), false, 'a fourth, wrong try');
select is(public.staff_approve_factor('nope-5', pg_temp.factor('m', 1)), false, 'a fifth, wrong try');
select throws_ok($$select public.staff_approve_factor('EXPIRED0EXPIRED0', pg_temp.factor('m', 1))$$,
  '54000', null, 'the sixth try in an hour is refused, even with the right code');

select * from finish();
rollback;
