-- Follow-ups to the location cleaning and staff alerts (20261212101500_alert_and_clean_followups).
-- * a file whose location cleaning can't be queued (no secrets, or the queue fails) is written to
--   media_clean_failures, and the upload still goes through
-- * a stranger with a fresh account can't read those failures
-- * only a reporter's first 3 reports in 24 hours are posted to the moderation channel; the 4th
--   still saves
-- * the automatic check's takedowns have their own hourly limit, so 30 report messages can't
--   crowd them out
-- c is a stranger with a fresh account. The channel address is stood in for and nothing is sent;
-- everything is rolled back.
begin;
select plan(14);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000acf' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_c() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid('c'), 'role', 'authenticated')::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(x), 'acf-' || x || '@example.invalid', now()
from unnest(array['a','c','d','e','f','g','r']) x;
insert into public.profiles (id, username)
select pg_temp.uid(x), 'acf_' || x from unnest(array['a','c','d','e','f','g','r']) x;
insert into storage.buckets (id, name) values ('posts', 'posts'), ('avatars', 'avatars')
on conflict (id) do nothing;

-- 1. No secrets: the upload goes through and the miss is on record.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault') then
    delete from vault.secrets where name in ('strip_media_location_url', 'strip_media_location_secret');
  end if;
end $$;
select lives_ok(
  $$insert into storage.objects (bucket_id, name, metadata) values ('posts', 'acf/nosecret.jpg', '{"size": 1}')$$,
  'an upload with no cleaning secrets goes through');
select is((select count(*)::int from public.media_clean_failures
           where bucket = 'posts' and object_name = 'acf/nosecret.jpg' and reason like '%secret%'), 1,
  'and the missed cleaning is recorded, with why');

-- 2. The queue fails (locally only; pg_net is never broken on purpose on the live database).
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    create or replace view vault.decrypted_secrets as
      select * from (values
        ('strip_media_location_url', 'https://acf.example.invalid/functions/v1/strip-media-location'),
        ('strip_media_location_secret', 'acf-test-secret')) v (name, decrypted_secret);
    create or replace function net.http_post(
      url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 5000
    ) returns bigint language plpgsql as $f$ begin raise exception 'queue is down'; end $f$;
  end if;
end $$;
select lives_ok(
  $$insert into storage.objects (bucket_id, name, metadata) values ('avatars', 'acf/down.jpg', '{"size": 1}')$$,
  'an upload goes through when the cleaning call can''t be queued');
-- The live dry run leaves the queue working, so there is no miss to find there (2026-12-12: this
-- check failed the live dry run while the upload above had taken the no-secrets path).
select case when exists (select 1 from pg_extension where extname = 'pg_net')
  then skip('the queue is only broken on the local copy', 1)
  else is((select count(*)::int from public.media_clean_failures
           where bucket = 'avatars' and object_name = 'acf/down.jpg' and reason like '%queue is down%'), 1,
  'and that miss is recorded too')
end;

-- Back to a queue that works, for the alerts below.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    create or replace function net.http_post(
      url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 5000
    ) returns bigint language sql as $f$ select 1::bigint $f$;
  end if;
end $$;

-- 3. Nobody in the app can read the failures; it is the server's own table.
select ok(not has_table_privilege('anon', 'public.media_clean_failures', 'select')
          and not has_table_privilege('authenticated', 'public.media_clean_failures', 'insert')
          and not has_table_privilege('authenticated', 'public.media_clean_failures', 'delete'),
  'the failures table can''t be written by the app or read signed out');
select pg_temp.as_c();
select is((select count(*)::int from public.media_clean_failures), 0,
  'a stranger with a fresh account reads no failures');
reset role;

-- 4. One reporter's alerts: the first 3 in 24 hours are posted, the 4th saves but is not.
create or replace function public.staff_alert_url(p_channel text) returns text
language sql stable as $$ select 'https://hooks.slack.com/services/T0/B0/test' $$;
delete from public.staff_alerts_sent;
create function pg_temp.sent(p_channel text) returns int language sql as $$
  select count(*)::int from public.staff_alerts_sent where channel = p_channel and not held
$$;
insert into public.user_reports (reporter_id, reported_user_id, reason)
select pg_temp.uid('r'), pg_temp.uid(x), 'spam' from unnest(array['a','d','e']) x;
select is(pg_temp.sent('moderation'), 3, 'a reporter''s first 3 reports are posted');
insert into public.user_reports (reporter_id, reported_user_id, reason)
values (pg_temp.uid('r'), pg_temp.uid('f'), 'spam');
select is((select count(*)::int from public.user_reports where reporter_id = pg_temp.uid('r')), 4,
  'the 4th report saves');
select is(pg_temp.sent('moderation') + (select count(*)::int from public.staff_alerts_sent where held), 3,
  'but sends no message, not even a held one');
insert into public.user_reports (reporter_id, reported_user_id, reason)
values (pg_temp.uid('a'), pg_temp.uid('g'), 'harassment');
select is(pg_temp.sent('moderation'), 4, 'another reporter''s report is still posted');

-- 5. Report messages fill the hour; a takedown still goes out on its own limit.
insert into public.staff_alerts_sent (channel)
select 'moderation' from generate_series(1, 30 - pg_temp.sent('moderation'));
insert into public.user_reports (reporter_id, reported_user_id, reason)
values (pg_temp.uid('d'), pg_temp.uid('g'), 'spam');
select is((select count(*)::int from public.staff_alerts_sent where channel = 'moderation' and held), 1,
  'the 31st report message in the hour is held, as before');
insert into public.posts (id, user_id, image_url, streak_day)
values ('00000000-0000-0000-0000-0000000acf01', pg_temp.uid('g'), 'x', 0);
update public.posts set hidden_by_check = true where id = '00000000-0000-0000-0000-0000000acf01';
select is((select count(*)::int from public.staff_alerts_sent
           where channel = 'moderation' and lane = 'takedowns' and not held), 1,
  'a takedown is still posted after 30 report messages in the hour');
select is(public.staff_alert_summary_text('moderation_takedowns', 2),
  'And 2 more takedowns since the last message.', 'held takedowns get their own summary');

select ok(not has_function_privilege('authenticated', 'public.post_staff_alert(text, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.post_staff_alert(text, text, text)', 'execute'),
  'the sender with a lane is the server''s own too');

select * from finish();
rollback;
