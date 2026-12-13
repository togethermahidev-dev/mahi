-- A missed media cleaning record names a file as '<account id>/<file>', so it is not kept for
-- ever (20261213200300_media_failures_cleared):
-- * the daily job 'clear-old-personal-data' deletes records over 30 days old; newer ones stay
--   (staff still see recent misses)
-- * deleting an account deletes the records that name its files; other people's stay
-- * nobody signed in or out can run either; everything the daily job did before is unchanged
--   (personal_data_cleanup_test.sql, reports_kept_two_years_test.sql)
begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000fc1a1', 'mfc-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000fc1b1', 'mfc-b@example.invalid');
insert into public.profiles (id, username) values
  ('00000000-0000-0000-0000-0000000fc1a1', 'mfc_a'),
  ('00000000-0000-0000-0000-0000000fc1b1', 'mfc_b');
insert into public.media_clean_failures (bucket, object_name, reason, created_at) values
  ('posts',   'mfc-old/1.jpg',                                   'not queued: test', now() - interval '31 days'),
  ('posts',   '(daily clean-up of unused files)',               'not queued: test', now() - interval '40 days'),
  ('posts',   'mfc-new/1.jpg',                                   'not queued: test', now() - interval '29 days'),
  ('posts',   '00000000-0000-0000-0000-0000000fc1a1/a.jpg',      'not queued: test', now() - interval '1 day'),
  ('avatars', '00000000-0000-0000-0000-0000000fc1a1/avatar.jpg', 'not queued: test', now() - interval '1 day'),
  ('posts',   '00000000-0000-0000-0000-0000000fc1b1/b.jpg',      'not queued: test', now() - interval '1 day');

-- 1. The daily job.
select lives_ok($$select public.clear_old_personal_data()$$, 'the daily clean-up runs');
select is((select count(*)::int from public.media_clean_failures
           where object_name in ('mfc-old/1.jpg', '(daily clean-up of unused files)')), 0,
  'missed-cleaning records over 30 days old are deleted');
select is((select count(*)::int from public.media_clean_failures where object_name = 'mfc-new/1.jpg'), 1,
  'newer ones stay for staff');

-- 2. Account deletion.
delete from auth.users where id = '00000000-0000-0000-0000-0000000fc1a1';
select is((select count(*)::int from public.media_clean_failures
           where object_name like '00000000-0000-0000-0000-0000000fc1a1/%'), 0,
  'deleting an account deletes the records that name its files');
select is((select count(*)::int from public.media_clean_failures
           where object_name = '00000000-0000-0000-0000-0000000fc1b1/b.jpg'), 1,
  'someone else''s records stay');

-- 3. Who may run them.
select is(has_function_privilege('authenticated', 'public.clear_old_personal_data()', 'execute')
       or has_function_privilege('anon', 'public.clear_old_personal_data()', 'execute'), false,
  'nobody signed in or out can run the daily clean-up');
select is(has_function_privilege('authenticated', 'public.forget_media_clean_failures()', 'execute')
       or has_function_privilege('anon', 'public.forget_media_clean_failures()', 'execute'), false,
  'nor the account-deletion step');
select ok((select prosecdef and proconfig @> array['search_path=public'] from pg_proc
           where oid = 'public.forget_media_clean_failures()'::regprocedure),
  'which runs as its owner with a fixed search path');

select * from finish();
rollback;
