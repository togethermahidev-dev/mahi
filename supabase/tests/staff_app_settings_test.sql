-- App settings in the staff portal (20261212101010_staff_app_settings): any staff member reads the
-- server values staff may tune; only an admin with the authenticator code changes one, inside its
-- range, with a note, and every change is written to the audit log. a: a stranger with a fresh
-- account. s: a moderator. x: an admin.
begin;
select plan(22);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e4' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text, p_aal text default 'aal2') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', p_aal,
                             'session_id', pg_temp.uid(p))::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'sas-' || c || '@example.invalid', now() from unnest(array['a','s','x']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'sas_test_' || c from unnest(array['a','s','x']) c;
insert into public.staff_users (user_id, role) values (pg_temp.uid('s'), 'moderator'), (pg_temp.uid('x'), 'admin');
-- Staff sign in with their approved authenticator app (20261212101200_staff_session_factor);
-- the app and the sign-in take the account's id.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select u, u, 'totp', 'verified', now(), now() from unnest(array[pg_temp.uid('s'), pg_temp.uid('x')]) u;
update public.staff_users set approved_factor_id = user_id where user_id = any(array[pg_temp.uid('s'), pg_temp.uid('x')]);
insert into auth.sessions (id, user_id, factor_id) select u, u, u from unnest(array[pg_temp.uid('s'), pg_temp.uid('x')]) u;
update public.app_config set tag_window = '60 hours', invite_ttl = '7 days';

-- 1. Nobody signed out, and no stranger, reads or changes them.
select is(has_function_privilege('anon', 'public.staff_get_app_settings()', 'execute'), false,
  'anon cannot read app settings');
select is(has_function_privilege('anon', 'public.staff_set_app_setting(text, integer, text)', 'execute'), false,
  'anon cannot change app settings');
select pg_temp.as_user('a');
select throws_ok($$select * from public.staff_get_app_settings()$$, '42501', 'staff only', 'a stranger cannot read them');
select throws_ok($$select public.staff_set_app_setting('tag_window', 72, 'test')$$, '42501', 'staff only',
  'a stranger cannot change them');
select throws_ok($$update public.app_config set tag_window = '1 hour'$$, '42501', null,
  'a stranger cannot write app_config directly');

-- 2. A moderator reads them, in the setting's own unit with its range, but cannot change them.
select pg_temp.as_user('s');
select is((select value from public.staff_get_app_settings() where key = 'tag_window'), 60, 'tag window read in hours');
select is((select unit from public.staff_get_app_settings() where key = 'tag_window'), 'hours', 'with its unit');
select is((select value from public.staff_get_app_settings() where key = 'invite_ttl'), 7, 'invite lifetime read in days');
select ok((select count(*) from public.staff_get_app_settings()) >= 10, 'every tunable setting is listed');
select is((select count(*)::int from public.staff_get_app_settings() where key in ('min_version_ios', 'gate_enabled', 'storage_public_url')),
  0, 'version, gate and address settings are not listed');
select throws_ok($$select public.staff_set_app_setting('tag_window', 72, 'test')$$, '42501', 'admins only',
  'a moderator cannot change them');

-- 3. An admin who has only given their password cannot change them.
select pg_temp.as_user('x', 'aal1');
select throws_ok($$select public.staff_set_app_setting('tag_window', 72, 'test')$$, '42501', null,
  'password only: refused');

-- 4. An admin with the code changes one, inside its range, with a note.
select pg_temp.as_user('x');
select throws_ok($$select public.staff_set_app_setting('tag_window', 23, 'too short')$$, '22023', null,
  'below the range: refused');
select throws_ok($$select public.staff_set_app_setting('tag_window', 169, 'too long')$$, '22023', null,
  'above the range: refused');
select throws_ok($$select public.staff_set_app_setting('tag_window', null, 'none')$$, '22023', null,
  'no value: refused');
select throws_ok($$select public.staff_set_app_setting('min_version_ios', 1, 'gate')$$, '22023', null,
  'a setting that is not on the list: refused');
select throws_ok($$select public.staff_set_app_setting('tag_window', 72, '  ')$$, '22023', 'a reason is needed',
  'no note: refused');
select is((select tag_window from public.app_config), '60 hours'::interval, 'nothing changed so far');
select is(public.staff_set_app_setting('tag_window', 72, 'longer weekends'),
  jsonb_build_object('key', 'tag_window', 'from', 60, 'to', 72, 'unit', 'hours'), 'the change is answered');
reset role;
select is((select tag_window from public.app_config), '72 hours'::interval, 'tag window is now 72 hours');
select is((select count(*)::int from public.moderation_actions
            where action = 'set_app_setting' and target_type = 'setting' and staff_id = pg_temp.uid('x')
              and reason = 'longer weekends'
              and metadata = jsonb_build_object('key', 'tag_window', 'from', 60, 'to', 72, 'unit', 'hours')), 1,
  'one audit row with the old and new value');
select is((select count(*)::int from public.moderation_actions where action = 'set_app_setting'), 1,
  'refused changes are not logged');

select * from finish();
rollback;
