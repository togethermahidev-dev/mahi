-- Post uploads are capped per account, and post files nobody uses are cleared every day
-- (20261213200200_posts_upload_caps; lesson S-035):
-- * an account may add 30 files to the posts bucket in an hour and 100 in a day (each post is
--   two); the next upload is refused; files older than a day don't count
-- * still only into your own folder; signed out can't upload
-- * unused_post_files lists posts files older than 24 hours that no post uses (by path, or by
--   address for old posts), for the daily clean-up, which removes them through the storage
--   service (deleting rows by SQL would leave the files); files a post uses, newer files and
--   other buckets are never listed, nor a deleted post's files that a report keeps as evidence
--   (S-016: staff still see what was reported)
-- * nobody signed in or out can list them or start the clean-up
begin;
select plan(22);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000ca9' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated')::text, true);
$$;
insert into auth.users (id, email) select pg_temp.uid(x), 'puc-' || x || '@example.invalid' from unnest(array['a','b','c','d']) x;
insert into public.profiles (id, username) select pg_temp.uid(x), 'puc_' || x from unnest(array['a','b','c','d']) x;
insert into storage.buckets (id, name) values ('posts', 'posts'), ('avatars', 'avatars') on conflict (id) do nothing;

-- 1. Who may call what.
select is(has_function_privilege('anon', 'public.posts_uploads_left()', 'execute'), false,
  'a signed-out caller cannot use the upload count');
select is(has_function_privilege('anon', 'public.unused_post_files(integer)', 'execute')
       or has_function_privilege('authenticated', 'public.unused_post_files(integer)', 'execute'), false,
  'the app cannot list unused files');
select is(has_function_privilege('anon', 'public.invoke_clear_unused_post_files()', 'execute')
       or has_function_privilege('authenticated', 'public.invoke_clear_unused_post_files()', 'execute')
       or has_function_privilege('service_role', 'public.invoke_clear_unused_post_files()', 'execute'), false,
  'nobody can start the clean-up but the daily job');
select is((select count(*)::int from pg_proc
           where oid in ('public.posts_uploads_left()'::regprocedure, 'public.unused_post_files(integer)'::regprocedure,
                         'public.invoke_clear_unused_post_files()'::regprocedure)
             and prosecdef and proconfig @> array['search_path=public']), 3,
  'each runs as its owner with a fixed search path');

-- 2. The hourly cap: 29 files in the last hour, then the 30th goes and the 31st is refused.
insert into storage.objects (bucket_id, name, created_at)
select 'posts', pg_temp.uid('a')::text || '/h' || i || '.jpg', now() - interval '10 minutes'
from generate_series(1, 29) i;
select pg_temp.as_user('a');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('a')::text || '/h30.jpg'), 'the 30th upload in an hour goes through');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('a')::text || '/h31.jpg'), '42501', null, 'the 31st in an hour is refused');
reset role;

-- 3. The daily cap: 99 files spread over the last day (under 30 in any hour), then 100th and 101st.
insert into storage.objects (bucket_id, name, created_at)
select 'posts', pg_temp.uid('b')::text || '/d' || i || '.jpg', now() - interval '2 hours' - (i * interval '12 minutes')
from generate_series(1, 99) i;
select pg_temp.as_user('b');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('b')::text || '/d100.jpg'), 'the 100th upload in a day goes through');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('b')::text || '/d101.jpg'), '42501', null, 'the 101st in a day is refused');
reset role;

-- 4. Older files don't count; other buckets don't count.
insert into storage.objects (bucket_id, name, created_at)
select 'posts', pg_temp.uid('c')::text || '/old' || i || '.jpg', now() - interval '25 hours'
from generate_series(1, 150) i;
insert into storage.objects (bucket_id, name, created_at)
select 'avatars', pg_temp.uid('c')::text || '/av' || i || '.jpg', now() - interval '5 minutes'
from generate_series(1, 40) i;
select pg_temp.as_user('c');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('c')::text || '/new.jpg'), 'files over a day old and other buckets don''t count');

-- 5. A stranger can't upload into someone else's folder; signed out can't upload.
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('posts', %L)$$,
  pg_temp.uid('d')::text || '/x.jpg'), '42501', null, 'still only into your own folder');
reset role;
set local role anon;
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('posts', '00000000-0000-0000-0000-0000000ca904/y.jpg')$$, '42501', null, 'signed out cannot upload');
reset role;
select pg_temp.as_user('d');
select is(public.posts_uploads_left(), true, 'a fresh account has uploads left');
reset role;

-- 6. Unused files.
insert into storage.objects (bucket_id, name, created_at) values
  ('posts', pg_temp.uid('d')::text || '/used_rear.jpg', now() - interval '2 days'),
  ('posts', pg_temp.uid('d')::text || '/used_pov.jpg', now() - interval '2 days'),
  ('posts', pg_temp.uid('d')::text || '/legacy.jpg', now() - interval '200 days'),
  ('posts', pg_temp.uid('d')::text || '/orphan1.jpg', now() - interval '2 days'),
  ('posts', pg_temp.uid('d')::text || '/orphan2.mov', now() - interval '30 hours'),
  ('posts', pg_temp.uid('d')::text || '/fresh.jpg', now() - interval '1 hour'),
  ('avatars', pg_temp.uid('d')::text || '/avatar.jpg', now() - interval '2 days');
insert into public.posts (id, user_id, image_url, image_path, pov_image_path, streak_day) values
  ('00000000-0000-0000-0000-0000000ca9f1', pg_temp.uid('d'), 'x',
   pg_temp.uid('d')::text || '/used_rear.jpg', pg_temp.uid('d')::text || '/used_pov.jpg', 1),
  ('00000000-0000-0000-0000-0000000ca9f2', pg_temp.uid('d'),
   'https://example.invalid/storage/v1/object/public/posts/' || pg_temp.uid('d')::text || '/legacy.jpg', null, null, 1);

create temp table unused as select * from public.unused_post_files(1000) as f(name);
select ok(exists (select 1 from unused where name = pg_temp.uid('d')::text || '/orphan1.jpg')
      and exists (select 1 from unused where name = pg_temp.uid('d')::text || '/orphan2.mov'),
  'post files over a day old that no post uses are listed');
select ok(not exists (select 1 from unused where name in (pg_temp.uid('d')::text || '/used_rear.jpg',
                                                          pg_temp.uid('d')::text || '/used_pov.jpg')),
  'a post''s two files are never listed');
select ok(not exists (select 1 from unused where name = pg_temp.uid('d')::text || '/legacy.jpg'),
  'nor a file an old post names only by its address');
select ok(not exists (select 1 from unused where name = pg_temp.uid('d')::text || '/fresh.jpg'),
  'nor a file under a day old (a post may still be on its way)');
select ok(not exists (select 1 from unused where name = pg_temp.uid('d')::text || '/avatar.jpg'),
  'nor anything in another bucket');
-- A reported post that is then deleted: the report keeps its two paths, so its files stay.
insert into storage.objects (bucket_id, name, created_at) values
  ('posts', pg_temp.uid('d')::text || '/reported_rear.jpg', now() - interval '2 days'),
  ('posts', pg_temp.uid('d')::text || '/reported_pov.mov', now() - interval '2 days');
insert into public.posts (id, user_id, image_url, image_path, pov_image_path, streak_day) values
  ('00000000-0000-0000-0000-0000000ca9f3', pg_temp.uid('d'), 'x',
   pg_temp.uid('d')::text || '/reported_rear.jpg', pg_temp.uid('d')::text || '/reported_pov.mov', 1);
insert into public.user_reports (reporter_id, reported_post_id, reason)
  values (pg_temp.uid('c'), '00000000-0000-0000-0000-0000000ca9f3', 'inappropriate_content');
delete from public.posts where id = '00000000-0000-0000-0000-0000000ca9f3';
select ok(not exists (select 1 from public.unused_post_files(1000) as f(name)
                      where name in (pg_temp.uid('d')::text || '/reported_rear.jpg',
                                     pg_temp.uid('d')::text || '/reported_pov.mov')),
  'a deleted post''s files that a report keeps as evidence are never listed');
select is((select count(*)::int from public.unused_post_files(1)), 1, 'it lists at most the number asked for');

select pg_temp.as_user('d');
select throws_ok($$select * from public.unused_post_files(10)$$, '42501', null,
  'a signed-in stranger cannot list unused files');
reset role;

-- 7. The daily job. Without the cleaning secrets, the miss is on record (never silent).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault') then
    delete from vault.secrets where name in ('strip_media_location_url', 'strip_media_location_secret');
  end if;
end $$;
select public.invoke_clear_unused_post_files();
select is((select count(*)::int from public.media_clean_failures
           where bucket = 'posts' and object_name = '(daily clean-up of unused files)' and reason like '%secret%'), 1,
  'a clean-up that can''t be started is recorded, with why');
select is((select count(*)::int from cron.job
           where jobname = 'clear-unused-post-files' and schedule = '53 3 * * *'
             and command = 'select public.invoke_clear_unused_post_files()'), 1,
  'the clean-up runs every day');

select * from finish();
rollback;
