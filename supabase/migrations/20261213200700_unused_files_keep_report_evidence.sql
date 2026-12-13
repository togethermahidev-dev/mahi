-- The nightly clean-up of unused post files keeps what a report still holds as evidence (lesson
-- S-016). A report copies the reported post's two file paths (user_reports.snapshot,
-- 20261006100000_moderation), and the report outlives the post (reported_post_id is set null when
-- the post goes). Without this, a reported post deleted by its author lost its photo or video a
-- day later, before staff could look. Those files now stay as long as the report does (closed
-- reports are deleted two years after closing).
-- Test: supabase/tests/posts_upload_caps_test.sql
-- Undo: supabase/rollbacks/20261213200700_unused_files_keep_report_evidence.rollback.sql

create or replace function public.unused_post_files(p_limit integer default 100)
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
    union
    select snapshot ->> 'image_path' from public.user_reports where snapshot ->> 'image_path' is not null
    union
    select snapshot ->> 'pov_image_path' from public.user_reports where snapshot ->> 'pov_image_path' is not null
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
