-- Reports survive an account deletion, and a banned person can't escape by deleting
-- (20261212100000_reports_survive_deletion).
-- a reports b, b reports a; b then deletes their account. d is banned. c is a stranger with a
-- fresh account.
begin;
select plan(17);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e7' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('role', 'service_role', true),
         set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
$$;

insert into auth.users (id, email)
select pg_temp.uid(c), 'rsd-' || c || '@example.invalid' from unnest(array['a','b','c','d']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'rsd_test_' || c from unnest(array['a','b','c','d']) c;

insert into public.user_reports (reporter_id, reported_user_id, reason) values
  (pg_temp.uid('a'), pg_temp.uid('b'), 'harassment'),
  (pg_temp.uid('b'), pg_temp.uid('a'), 'spam'),
  (pg_temp.uid('a'), pg_temp.uid('d'), 'scam');

update public.profiles set is_banned = true where id = pg_temp.uid('d');
insert into public.user_sanctions (user_id, kind, reason) values (pg_temp.uid('d'), 'ban', 'scams');

-- The rules themselves.
select is((select confdeltype::text from pg_constraint where conname = 'user_reports_reporter_id_fkey'),
  'n', 'deleting the reporter keeps the report (link cleared)');
select is((select confdeltype::text from pg_constraint where conname = 'user_reports_reported_user_id_fkey'),
  'n', 'deleting the reported person keeps the report (link cleared)');

-- b deletes their account.
select lives_ok($$delete from auth.users where id = pg_temp.uid('b')$$, 'an account in good standing can be deleted');
select is((select count(*)::int from public.user_reports
  where target_type = 'user' and target_id = pg_temp.uid('b')), 1, 'the report about b is still there');
select is((select snapshot->>'username' from public.user_reports
  where target_type = 'user' and target_id = pg_temp.uid('b')), 'rsd_test_b',
  'and still says who was reported');
select is((select reporter_id from public.user_reports
  where target_type = 'user' and target_id = pg_temp.uid('b')), pg_temp.uid('a'), 'and who reported it');
select is((select count(*)::int from public.user_reports
  where target_type = 'user' and target_id = pg_temp.uid('a') and reporter_id is null), 1,
  'the report b made survives, with the reporter cleared');

-- d is banned: the delete is refused, whoever runs it, and the ban stays on record.
select throws_ok($$delete from auth.users where id = pg_temp.uid('d')$$, '42501', null,
  'a banned account cannot be deleted');
select is((select count(*)::int from public.profiles where id = pg_temp.uid('d') and is_banned), 1,
  'the banned profile stays');
select is((select count(*)::int from public.user_sanctions where user_id = pg_temp.uid('d') and kind = 'ban'), 1,
  'and so does the ban');

-- What delete-account asks first.
select pg_temp.as_service();
select is(public.can_delete_account(pg_temp.uid('a')), true, 'delete-account: a may delete');
select is(public.can_delete_account(pg_temp.uid('d')), false, 'delete-account: banned d may not');
reset role;

-- A stranger with a fresh account.
select pg_temp.as_user('c');
select throws_ok($$select public.can_delete_account(pg_temp.uid('a'))$$, '42501', null,
  'a stranger cannot ask whether someone can delete');
select is((select count(*)::int from public.user_reports), 0, 'a stranger reads no reports');
select throws_ok($$delete from public.profiles where id = pg_temp.uid('d')$$, '42501', null,
  'a stranger cannot delete a profile');
reset role;
select is((select count(*)::int from public.profiles where id = pg_temp.uid('d')), 1,
  'the profile is still there');

-- Staff erase a banned account by lifting the ban first.
update public.profiles set is_banned = false where id = pg_temp.uid('d');
select lives_ok($$delete from auth.users where id = pg_temp.uid('d')$$, 'once unbanned, the account can be deleted');

select * from finish();
rollback;
