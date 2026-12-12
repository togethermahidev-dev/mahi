-- Staff rights need this sign-in's second step to have used the approved authenticator app
-- (20261212101200_staff_session_factor). Before, someone with a staff password could set up a
-- second app straight against the sign-in service, sign in at aal2 with it, delete it, and keep staff
-- rights until the sign-in ran out. a: a stranger with a fresh account, an app and an aal2 sign-in.
-- s: a moderator whose app 1 is approved. x: an admin whose app is approved.
begin;
select plan(19);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e5' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.factor(p text, n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000e5f' || lpad((ascii(p) - 96)::text, 2, '0') || n::text)::uuid
$$;
create function pg_temp.session(p text, n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000e5e' || lpad((ascii(p) - 96)::text, 2, '0') || n::text)::uuid
$$;
-- Signed in as p, in sign-in n (null: a token with no session_id).
create function pg_temp.as_user(p text, n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', 'aal2',
                             'session_id', pg_temp.session(p, n))::text, true);
$$;
-- require_staff is internal (staff actions call it as their owner): run it as the owner with the
-- caller's claims.
create function pg_temp.claims(p text, n int) returns void language sql as $$
  select set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'aal', 'aal2', 'session_id', pg_temp.session(p, n))::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'ssf-' || c || '@example.invalid', now() from unnest(array['a','s','x']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'ssf_test_' || c from unnest(array['a','s','x']) c;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
  (pg_temp.factor('a', 1), pg_temp.uid('a'), 'totp', 'verified', now(), now()),
  (pg_temp.factor('s', 1), pg_temp.uid('s'), 'totp', 'verified', now(), now()),
  (pg_temp.factor('x', 1), pg_temp.uid('x'), 'totp', 'verified', now(), now());
insert into public.staff_users (user_id, role, approved_factor_id) values
  (pg_temp.uid('s'), 'moderator', pg_temp.factor('s', 1)),
  (pg_temp.uid('x'), 'admin', pg_temp.factor('x', 1));
-- Sign-in 1 of each used their own app 1.
insert into auth.sessions (id, user_id, factor_id) values
  (pg_temp.session('a', 1), pg_temp.uid('a'), pg_temp.factor('a', 1)),
  (pg_temp.session('s', 1), pg_temp.uid('s'), pg_temp.factor('s', 1)),
  (pg_temp.session('x', 1), pg_temp.uid('x'), pg_temp.factor('x', 1));

-- 1. The check stays internal.
select is(has_function_privilege('authenticated', 'public.staff_factor_ok(uuid)', 'execute'), false,
  'the app cannot call the factor check');

-- 2. Staff signed in with the approved app keep working.
select pg_temp.as_user('s', 1);
select is(public.is_staff(), true, 'approved app in this sign-in: staff in the read rules');
select lives_ok($$select public.staff_get_queue()$$, 'approved app in this sign-in: a staff action goes through');
reset role;
select pg_temp.claims('x', 1);
select is(public.require_staff(true), pg_temp.uid('x'), 'approved app in this sign-in: admin actions allowed');

-- 3. A stranger with a fresh account, an app and an aal2 sign-in gets nothing.
select pg_temp.as_user('a', 1);
select is(public.is_staff(), false, 'a stranger is not staff');
select throws_ok($$select public.staff_get_queue()$$, '42501', null, 'a stranger''s staff action is refused');
reset role;
select pg_temp.claims('a', 1);
select throws_ok('select public.require_staff()', '42501', 'staff only', 'a stranger: require_staff refuses');

-- 4. A token with no sign-in behind it, or someone else's sign-in, is refused.
select pg_temp.as_user('s', 9);
select is(public.is_staff(), false, 'a sign-in that does not exist: not staff');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.uid('s'), 'aal', 'aal2')::text, true);
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'no sign-in named in the token: refused');
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.uid('s'), 'aal', 'aal2', 'session_id', pg_temp.session('x', 1))::text, true);
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'someone else''s sign-in: refused');

-- 5. Same person, sign-in 2 raised with a second app set up straight against the sign-in service.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
  (pg_temp.factor('s', 2), pg_temp.uid('s'), 'totp', 'verified', now(), now());
insert into auth.sessions (id, user_id, factor_id) values
  (pg_temp.session('s', 2), pg_temp.uid('s'), pg_temp.factor('s', 2));
select pg_temp.as_user('s', 2);
select is(public.is_staff(), false, 'second app in this sign-in: not staff');
reset role;
-- Then the second app is deleted; the sign-in (aal2 in its token for up to an hour) is still there.
delete from auth.mfa_factors where id = pg_temp.factor('s', 2);
select pg_temp.as_user('s', 2);
select is(public.is_staff(), false, 'second app deleted, its sign-in still open: not staff');
select throws_ok($$select public.staff_get_queue()$$, '42501', null,
  'second app deleted, its sign-in still open: a staff action is refused');
reset role;
select pg_temp.claims('s', 2);
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'second app deleted, its sign-in still open: require_staff refuses');
-- The sign-in service may also clear the deleted app from the sign-in.
update auth.sessions set factor_id = null where id = pg_temp.session('s', 2);
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'a sign-in with no app recorded: refused');
-- The approved sign-in still works.
select pg_temp.claims('s', 1);
select is(public.require_staff(), pg_temp.uid('s'), 'the approved sign-in still works');

-- 6. The approved app deleted: its sign-in no longer counts.
delete from auth.mfa_factors where id = pg_temp.factor('s', 1);
select throws_ok('select public.require_staff()', '42501', 'staff need an approved authenticator app',
  'approved app deleted: require_staff refuses');
select pg_temp.as_user('s', 1);
select is(public.is_staff(), false, 'approved app deleted: not staff');
select throws_ok($$select public.staff_get_queue()$$, '42501', null, 'approved app deleted: a staff action is refused');
reset role;

select * from finish();
rollback;
