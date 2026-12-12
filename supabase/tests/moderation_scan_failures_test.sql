-- A post or comment whose content check can't be queued is no longer passed through silently
-- (20261212100400_moderation_scan_failures_recorded): the failure is written where staff see it,
-- and if even that fails, the post is refused. a posts; c is a stranger with a fresh account.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e1f0a', 'msf-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000e1f0c', 'msf-c@example.invalid');
insert into public.profiles (id, username, timezone) values
  ('00000000-0000-0000-0000-0000000e1f0a', 'msf_a', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000e1f0c', 'msf_c', 'Europe/London');

-- Normal case: the check is queued, nothing is recorded as failed.
insert into public.posts (id, user_id, image_url, streak_day)
values ('00000000-0000-0000-0000-0000000e1f01', '00000000-0000-0000-0000-0000000e1f0a', 'x', 0);
select is((select count(*)::int from public.moderation_scans where target_id = '00000000-0000-0000-0000-0000000e1f01'),
  1, 'a new post is queued for its check');
select is((select count(*)::int from public.moderation_scan_failures), 0, 'and nothing is recorded as failed');

-- Force the queue to fail.
alter table public.moderation_scans add constraint msf_test_refuse check (false) not valid;
select lives_ok($$insert into public.posts (id, user_id, image_url, streak_day)
  values ('00000000-0000-0000-0000-0000000e1f02', '00000000-0000-0000-0000-0000000e1f0a', 'x', 0)$$,
  'when the check can''t be queued, the post still goes up');
select is((select count(*)::int from public.moderation_scan_failures
  where target_type = 'post' and target_id = '00000000-0000-0000-0000-0000000e1f02'
    and user_id = '00000000-0000-0000-0000-0000000e1f0a' and error like '%msf_test_refuse%'), 1,
  'but the failure is recorded, with why');

-- If even recording fails, the post is refused rather than skipping the check unseen.
alter table public.moderation_scan_failures add constraint msf_test_refuse_too check (false) not valid;
select throws_ok($$insert into public.posts (id, user_id, image_url, streak_day)
  values ('00000000-0000-0000-0000-0000000e1f03', '00000000-0000-0000-0000-0000000e1f0a', 'x', 0)$$,
  '23514', null, 'when the failure can''t be recorded either, the post is refused');
alter table public.moderation_scan_failures drop constraint msf_test_refuse_too;
alter table public.moderation_scans drop constraint msf_test_refuse;

-- A stranger sees and changes nothing.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000e1f0c","role":"authenticated"}';
select is((select count(*)::int from public.moderation_scan_failures), 0, 'a stranger reads no failures');
select throws_ok($$insert into public.moderation_scan_failures (target_type, target_id, error)
  values ('post', gen_random_uuid(), 'x')$$, '42501', null, 'a stranger cannot add one');
select throws_ok($$delete from public.moderation_scan_failures$$, '42501', null, 'or remove one');
reset role;
select is((select count(*)::int from public.moderation_scan_failures), 1, 'the record is still there');

select * from finish();
rollback;
