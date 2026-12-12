-- Staff powers need the second step (20261015110000_staff_second_step): a staff account signed in
-- with only its password (aal1) gets no staff rights, in the staff actions (require_staff) or in the
-- read rules (is_staff); after the authenticator code (aal2) it does. my_staff_role still answers
-- at aal1, so the portal can send a staff member on to the code step.
begin;
select plan(8);

-- x: confirmed admin. z: someone who isn't staff, with the second step done.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000f7a1', 'staff-two@example.invalid', now()),
  ('00000000-0000-0000-0000-00000000f7a2', 'not-staff-two@example.invalid', now());
insert into public.profiles (id, username) values
  ('00000000-0000-0000-0000-00000000f7a1', 'staff_two'),
  ('00000000-0000-0000-0000-00000000f7a2', 'not_staff_two');
insert into public.staff_users (user_id, role) values
  ('00000000-0000-0000-0000-00000000f7a1', 'admin');
-- Staff sign in with their approved authenticator app (20261212101200_staff_session_factor);
-- the app and the sign-in take the account's id.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select u, u, 'totp', 'verified', now(), now() from unnest(array['00000000-0000-0000-0000-00000000f7a1'::uuid]) u;
update public.staff_users set approved_factor_id = user_id where user_id = any(array['00000000-0000-0000-0000-00000000f7a1'::uuid]);
insert into auth.sessions (id, user_id, factor_id) select u, u, u from unnest(array['00000000-0000-0000-0000-00000000f7a1'::uuid]) u;

create function pg_temp.as_user(p_id uuid, p_aal text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal,
                             'session_id', p_id)::text, true);
$$;
-- require_staff is internal (staff actions call it as their owner), so it runs as the owner with
-- the caller's claims.
create function pg_temp.claims(p_id uuid, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'aal', p_aal, 'session_id', p_id)::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f7a1', 'aal1');
select is(public.is_staff(), false, 'password only: not staff in the read rules');
select is(public.my_staff_role(), 'admin', 'password only: the portal still sees the role');
select throws_ok($$select public.staff_get_queue()$$, '42501', null,
  'password only: a staff action is refused');
reset role;
select pg_temp.claims('00000000-0000-0000-0000-00000000f7a1', 'aal1');
select throws_ok('select public.require_staff()', '42501', 'staff need the second step',
  'password only: require_staff says why');

select pg_temp.as_user('00000000-0000-0000-0000-00000000f7a1', 'aal2');
select is(public.is_staff(), true, 'with the code: staff');
select lives_ok($$select public.staff_get_queue()$$, 'with the code: a staff action goes through');
reset role;
select pg_temp.claims('00000000-0000-0000-0000-00000000f7a1', 'aal2');
select is(public.require_staff(true), '00000000-0000-0000-0000-00000000f7a1'::uuid,
  'with the code: admin actions allowed');

select pg_temp.claims('00000000-0000-0000-0000-00000000f7a2', 'aal2');
select throws_ok('select public.require_staff()', '42501', 'staff only',
  'the second step makes nobody staff');

select * from finish();
rollback;
