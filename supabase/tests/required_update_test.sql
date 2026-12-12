-- Required update (20261212101300_required_update): the owner can set a minimum update number per
-- platform for apps on one store version. Empty by default, so nothing changes until a value is set.
begin;
select plan(20);

select has_column('public', 'app_config', 'min_update_ios', 'the settings hold an iOS update minimum');
select has_column('public', 'app_config', 'min_update_android', 'the settings hold an Android update minimum');
select has_column('public', 'app_config', 'min_update_version', 'the settings hold the store version it applies to');

select is(public.get_app_gate('ios') -> 'min_update', 'null'::jsonb, 'iOS: no update minimum by default');
select is(public.get_app_gate('android') -> 'min_update', 'null'::jsonb, 'Android: no update minimum by default');
select is(public.get_app_gate('ios') -> 'min_update_version', 'null'::jsonb, 'no store version by default');
select ok(public.get_app_gate('ios') ?& array['enabled', 'min_version', 'min_build', 'store_url', 'message'],
  'every earlier gate value is still returned');
select is((select count(*)::int from jsonb_object_keys(public.get_app_gate('ios'))), 7,
  'the gate returns exactly seven values');

update public.app_config set min_update_ios = 3, min_update_android = 5, min_update_version = '1.0.0';
select is(public.get_app_gate('ios') -> 'min_update', '3'::jsonb, 'iOS gets its own update minimum');
select is(public.get_app_gate('android') -> 'min_update', '5'::jsonb, 'Android gets its own update minimum');
select is(public.get_app_gate('android') ->> 'min_update_version', '1.0.0', 'the store version comes with it');
select is(public.get_app_gate('web'), null, 'an unknown platform still gets nothing');

select throws_ok($$ update public.app_config set min_update_ios = -1 $$, '23514', null,
  'iOS: an update minimum cannot be negative');
select throws_ok($$ update public.app_config set min_update_android = -1 $$, '23514', null,
  'Android: an update minimum cannot be negative');
select throws_ok($$ update public.app_config set min_update_version = '1.0' $$, '23514', null,
  'only x.y.z store versions are accepted');
select lives_ok($$ update public.app_config set min_update_ios = 0, min_update_android = null $$,
  'zero and empty are accepted');

select ok((select prosecdef from pg_proc where oid = 'public.get_app_gate(text)'::regprocedure),
  'the gate still runs as its owner');

set local role anon;
select is(public.get_app_gate('ios') ->> 'min_update', '0', 'a signed-out app can read the update minimum');
select throws_ok($$ update public.app_config set min_update_ios = 99 $$, '42501', null,
  'a signed-out caller cannot change the minimum');
reset role;

set local role authenticated;
select throws_ok($$ update public.app_config set min_update_ios = 99 $$, '42501', null,
  'a signed-in stranger cannot change the minimum');
reset role;

select * from finish();
rollback;
