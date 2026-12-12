-- Every new or replaced file in the posts and avatars buckets asks the server to take location
-- out of it (20261212100600_strip_media_location): one queued call to strip-media-location with the
-- bucket, the file name and the internal secret. Other buckets, and a save that doesn't change the
-- file, ask nothing. An upload never fails because of it: without the secrets, or when the call
-- can't be queued, the upload goes through. c is a stranger with a fresh account.
-- Locally the stand-ins for Vault and pg_net are swapped for recording ones inside this
-- transaction; on the live database the made-up secrets and queued calls are rolled back, so
-- nothing is ever sent.
begin;
select plan(13);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000f6' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_c() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid('c'), 'role', 'authenticated')::text, true);
$$;
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.uid('c'), 'sml-c@example.invalid', now());
insert into public.profiles (id, username) values (pg_temp.uid('c'), 'sml_test_c');
insert into storage.buckets (id, name) values ('posts', 'posts'), ('avatars', 'avatars'), ('sml-other', 'sml-other')
on conflict (id) do nothing;

-- No secrets yet (local stand-in): the upload goes through.
select lives_ok(
  $$insert into storage.objects (bucket_id, name, metadata) values ('posts', 'sml/before.jpg', '{"size": 1}')$$,
  'an upload works before the function is set up');

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    create table net.http_request_queue (
      id bigserial primary key, method text default 'POST', url text, headers jsonb, body bytea,
      timeout_milliseconds int);
    create or replace function net.http_post(
      url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 5000
    ) returns bigint language plpgsql as $f$
    declare v bigint;
    begin
      insert into net.http_request_queue (url, headers, body, timeout_milliseconds)
      values (url, headers, convert_to(body::text, 'utf8'), timeout_milliseconds) returning id into v;
      return v;
    end $f$;
    create or replace view vault.decrypted_secrets as
      select * from (values
        ('strip_media_location_url', 'https://sml.example.invalid/functions/v1/strip-media-location'),
        ('strip_media_location_secret', 'sml-test-secret')) v (name, decrypted_secret);
  else
    perform vault.create_secret('https://sml.example.invalid/functions/v1/strip-media-location',
                                'strip_media_location_url')
    where not exists (select 1 from vault.secrets where name = 'strip_media_location_url');
    perform vault.create_secret('sml-test-secret', 'strip_media_location_secret')
    where not exists (select 1 from vault.secrets where name = 'strip_media_location_secret');
  end if;
end $$;

create temp table queued_before as select coalesce(max(id), 0) as id from net.http_request_queue;
create function pg_temp.calls(p_name text) returns int language sql as $$
  select count(*)::int from net.http_request_queue q
  where q.id > (select id from queued_before) and q.url like '%/strip-media-location'
    and convert_from(q.body, 'utf8')::jsonb ->> 'name' = p_name
$$;

insert into storage.objects (bucket_id, name, metadata) values ('posts', 'sml/one.jpg', '{"size": 1}');
select is(pg_temp.calls('sml/one.jpg'), 1, 'a new post file asks for its location to be taken out');
select is(
  (select convert_from(body, 'utf8')::jsonb from net.http_request_queue
   where id > (select id from queued_before) order by id limit 1),
  '{"bucket": "posts", "name": "sml/one.jpg"}'::jsonb,
  'naming only the bucket and the file');
select is(
  (select headers ->> 'X-Internal-Secret' from net.http_request_queue
   where id > (select id from queued_before) order by id limit 1),
  (select decrypted_secret from vault.decrypted_secrets where name = 'strip_media_location_secret'),
  'with the internal secret');

insert into storage.objects (bucket_id, name, metadata) values ('sml-other', 'sml/other.jpg', '{"size": 1}');
select is(pg_temp.calls('sml/other.jpg'), 0, 'other buckets ask nothing');

-- Replacing a file asks again (an avatar can be replaced by its owner); a save that leaves the
-- file as it was doesn't, and the function saves back only a file it changed, so it can't loop.
update storage.objects set metadata = '{"size": 2}' where bucket_id = 'posts' and name = 'sml/one.jpg';
select is(pg_temp.calls('sml/one.jpg'), 2, 'a replaced file asks again');
update storage.objects set last_accessed_at = now() where bucket_id = 'posts' and name = 'sml/one.jpg';
select is(pg_temp.calls('sml/one.jpg'), 2, 'touching a file without changing it asks nothing');

-- A stranger's own avatar upload goes through the same way.
select pg_temp.as_c();
select lives_ok(
  format($$insert into storage.objects (bucket_id, name, owner, metadata) values ('avatars', '%s/me.jpg', '%s', '{"size": 1}')$$,
         pg_temp.uid('c'), pg_temp.uid('c')),
  'a stranger uploads their own avatar');
select throws_ok($$select * from vault.decrypted_secrets$$, '42501', null,
  'and can''t read the secret the upload used');
reset role;
select is(pg_temp.calls(pg_temp.uid('c') || '/me.jpg'), 1, 'their avatar asks for its location to be taken out');

select ok(not has_function_privilege('anon', 'public.strip_media_location_on_upload()', 'execute')
          and not has_function_privilege('authenticated', 'public.strip_media_location_on_upload()', 'execute'),
  'nobody can run the trigger function directly');
select is((select prosecdef and proconfig @> array['search_path=public']
           from pg_proc where oid = 'public.strip_media_location_on_upload()'::regprocedure), true,
  'it runs with a fixed search path');

-- The call can't be queued: the upload still goes through (locally only; pg_net is never broken
-- on purpose on the live database).
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    create or replace function net.http_post(
      url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 5000
    ) returns bigint language plpgsql as $f$ begin raise exception 'queue is down'; end $f$;
  end if;
end $$;
select lives_ok(
  $$insert into storage.objects (bucket_id, name, metadata) values ('posts', 'sml/down.jpg', '{"size": 1}')$$,
  'an upload works even when the call can''t be queued');

select * from finish();
rollback;
