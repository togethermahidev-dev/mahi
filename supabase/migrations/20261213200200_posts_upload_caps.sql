-- Post uploads are capped per account, and post files nobody uses are cleared every day
-- (security review 2026-12-13; lesson S-035).
-- Before: the posts bucket had size and type limits (50 MB; JPEG, MOV, MP4) but no per-account
-- limit, so one account could upload without end, and every new file makes the server function
-- strip-media-location download it (up to 50 MB) to take its location out
-- (20261212100600_strip_media_location). A file uploaded for a post that then failed, or whose
-- post was deleted while the phone was offline, stayed for ever.
-- After:
-- 1. The upload rule (posts_storage_insert) also asks posts_uploads_left(): at most 30 new posts
--    files in an hour and 100 in a day per account (a post is two files; a retry with the same
--    post id replaces its files and adds none). A rule, not a trigger on storage.objects, which
--    the storage service owns.
-- 2. unused_post_files(limit): posts files older than 24 hours that no post uses, by path
--    (image_path, pov_image_path) or, for old posts, by the address in image_url / pov_image_url.
--    Server only.
-- 3. Every day at 03:53 invoke_clear_unused_post_files() asks strip-media-location (same address
--    and internal secret, no new setup) to sweep: it lists unused files 100 at a time and removes
--    them through the storage service, until none are left. Deleting the rows here would leave the
--    files behind. Without the secrets, or if the call can't be queued, the miss is written to
--    media_clean_failures (never silent).
-- Deploy strip-media-location after this (it gains the sweep).
-- Test: supabase/tests/posts_upload_caps_test.sql
-- Undo: supabase/rollbacks/20261213200200_posts_upload_caps.rollback.sql

-- 1. Upload caps.
create function public.posts_uploads_left()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (select count(*) from storage.objects o
          where o.bucket_id = 'posts' and o.name like auth.uid()::text || '/%'
            and o.created_at > now() - interval '1 hour') < 30
     and (select count(*) from storage.objects o
          where o.bucket_id = 'posts' and o.name like auth.uid()::text || '/%'
            and o.created_at > now() - interval '24 hours') < 100
$$;
revoke execute on function public.posts_uploads_left() from public, anon;
grant execute on function public.posts_uploads_left() to authenticated;

drop policy if exists "posts_storage_insert" on storage.objects;
create policy "posts_storage_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'posts'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and public.posts_uploads_left()
  );

-- 2. Unused post files.
create function public.unused_post_files(p_limit integer default 100)
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  with used as (
    select image_path as name from public.posts where image_path is not null
    union
    select pov_image_path from public.posts where pov_image_path is not null
    union
    select substring(image_url from '/posts/([^?#]+)') from public.posts where image_url like '%/posts/%'
    union
    select substring(pov_image_url from '/posts/([^?#]+)') from public.posts where pov_image_url like '%/posts/%'
  )
  select o.name
  from storage.objects o
  where o.bucket_id = 'posts'
    and o.created_at < now() - interval '24 hours'
    and not exists (select 1 from used u where u.name = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;
revoke execute on function public.unused_post_files(integer) from public, anon, authenticated;
grant execute on function public.unused_post_files(integer) to service_role;

-- 3. The daily clean-up.
create function public.invoke_clear_unused_post_files()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_reason text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'strip_media_location_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'strip_media_location_secret';
    if v_url is null or v_secret is null then
      v_reason := 'not queued: the strip_media_location secrets are not set';
    else
      perform net.http_post(
        url := v_url,
        body := jsonb_build_object('sweep', 'posts'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'X-Internal-Secret', v_secret),
        timeout_milliseconds := 150000
      );
    end if;
  exception when others then
    v_reason := left('not queued: ' || sqlstate || ': ' || sqlerrm, 500);
  end;
  if v_reason is not null then
    insert into public.media_clean_failures (bucket, object_name, reason)
    values ('posts', '(daily clean-up of unused files)', v_reason);
  end if;
end;
$$;
revoke execute on function public.invoke_clear_unused_post_files() from public, anon, authenticated, service_role;

select cron.schedule('clear-unused-post-files', '53 3 * * *',
  $$select public.invoke_clear_unused_post_files()$$);

notify pgrst, 'reload schema';
