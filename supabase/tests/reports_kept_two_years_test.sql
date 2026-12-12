-- Reports are deleted 2 years after they are closed (20261212101700_reports_kept_two_years; the
-- privacy policy says so). The daily clean-up (clear_old_personal_data) now also takes them.
-- * a closed report (actioned or dismissed) whose closing time is over 2 years ago goes
-- * a report closed less than 2 years ago stays
-- * an open or reviewing report stays, however old
-- * the staff action log and any warning, suspension or ban made from a deleted report stay,
--   with the link to the report cleared
-- * what the clean-up already did (code and network-address records) still happens
-- * nobody signed in or out can call it
-- a reports b..g. Runs locally and on the live database.
begin;
select plan(17);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000a2' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;

insert into auth.users (id, email)
select pg_temp.uid(c), 'rk2y-' || c || '@example.invalid' from unnest(array['a','b','c','d','e','f','g']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'rk2y_test_' || c from unnest(array['a','b','c','d','e','f','g']) c;

insert into public.user_reports (reporter_id, reported_user_id, reason, description) values
  (pg_temp.uid('a'), pg_temp.uid('b'), 'spam',       'rk2y dismissed 2 years 1 day ago'),
  (pg_temp.uid('a'), pg_temp.uid('c'), 'harassment', 'rk2y actioned 2 years 1 day ago'),
  (pg_temp.uid('a'), pg_temp.uid('d'), 'scam',       'rk2y actioned 1 year 364 days ago'),
  (pg_temp.uid('a'), pg_temp.uid('e'), 'spam',       'rk2y open 3 years'),
  (pg_temp.uid('a'), pg_temp.uid('f'), 'spam',       'rk2y reviewing 3 years'),
  (pg_temp.uid('a'), pg_temp.uid('g'), 'spam',       'rk2y dismissed 3 years ago, no review time');

update public.user_reports
set status = case when description like '%dismissed%' then 'dismissed' else 'actioned' end,
    reviewed_at = now() - interval '2 years 1 day',
    updated_at = now() - interval '2 years 1 day'
where description in ('rk2y dismissed 2 years 1 day ago', 'rk2y actioned 2 years 1 day ago');
update public.user_reports
set status = 'actioned', reviewed_at = now() - interval '1 year 364 days',
    updated_at = now() - interval '1 year 364 days'
where description = 'rk2y actioned 1 year 364 days ago';
update public.user_reports
set created_at = now() - interval '3 years', updated_at = now() - interval '3 years'
where description = 'rk2y open 3 years';
update public.user_reports
set status = 'reviewing', created_at = now() - interval '3 years',
    reviewed_at = now() - interval '3 years', updated_at = now() - interval '3 years'
where description = 'rk2y reviewing 3 years';
-- Closed by hand without a review time: the last change counts as the closing time.
update public.user_reports
set status = 'dismissed', reviewed_at = null, updated_at = now() - interval '3 years'
where description = 'rk2y dismissed 3 years ago, no review time';

-- The staff action and the ban made from the old actioned report.
insert into public.moderation_actions (action, target_type, target_id, report_id, reason)
select 'ban_user', 'user', pg_temp.uid('c'), id, 'rk2y harassment'
from public.user_reports where description = 'rk2y actioned 2 years 1 day ago';
insert into public.user_sanctions (user_id, kind, reason, report_id)
select pg_temp.uid('c'), 'ban', 'rk2y harassment', id
from public.user_reports where description = 'rk2y actioned 2 years 1 day ago';

-- What the clean-up already did.
insert into public.auth_rate_limits (ip, action, created_at) values
  ('ip:203.0.113.20', 'rk2y_test', now() - interval '3 days');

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
         json_build_object('sub', pg_temp.uid('a'), 'role', 'authenticated')::text, true);
select throws_ok($$select public.clear_old_personal_data()$$, '42501', null,
  'a signed-in call is refused');
reset role;
select is((select count(*)::int from public.user_reports where description like 'rk2y %'), 6,
  'and deletes nothing');

-- 2. What goes and what stays.
select lives_ok($$select public.clear_old_personal_data()$$, 'the clean-up runs');
select is((select count(*)::int from public.user_reports
           where description = 'rk2y dismissed 2 years 1 day ago'), 0,
  'a report dismissed 2 years and 1 day ago is deleted');
select is((select count(*)::int from public.user_reports
           where description = 'rk2y actioned 2 years 1 day ago'), 0,
  'a report actioned 2 years and 1 day ago is deleted');
select is((select count(*)::int from public.user_reports
           where description = 'rk2y dismissed 3 years ago, no review time'), 0,
  'a report closed 3 years ago without a review time is deleted');
select is((select count(*)::int from public.user_reports
           where description = 'rk2y actioned 1 year 364 days ago'), 1,
  'a report closed 1 year and 364 days ago stays');
select is((select count(*)::int from public.user_reports where description = 'rk2y open 3 years'), 1,
  'an open report 3 years old stays');
select is((select count(*)::int from public.user_reports where description = 'rk2y reviewing 3 years'), 1,
  'a report being reviewed for 3 years stays');
select is((select count(*)::int from public.moderation_actions
           where reason = 'rk2y harassment' and report_id is null), 1,
  'the staff action made from a deleted report stays, without the link');
select is((select count(*)::int from public.user_sanctions
           where reason = 'rk2y harassment' and report_id is null and kind = 'ban'), 1,
  'so does the ban made from it');
select is((select count(*)::int from public.auth_rate_limits where ip = 'ip:203.0.113.20'), 0,
  'address records over 2 days old still go');

-- 3. The daily job.
select is((select count(*)::int from cron.job
           where jobname = 'clear-old-personal-data'
             and schedule = '41 3 * * *'
             and command = 'select public.clear_old_personal_data()'), 1,
  'the clean-up still runs every day');

select * from finish();
rollback;
