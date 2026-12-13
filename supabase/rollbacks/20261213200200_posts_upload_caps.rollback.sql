-- Undo 20261213200200_posts_upload_caps: post uploads are uncapped again (own folder only, as
-- 20260310212048_create_posts_storage_bucket made them) and unused post files are no longer
-- cleared. Files already cleared stay gone.
begin;

select cron.unschedule('clear-unused-post-files');
drop function if exists public.invoke_clear_unused_post_files();
drop function if exists public.unused_post_files(integer);

drop policy if exists "posts_storage_insert" on storage.objects;
create policy "posts_storage_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'posts'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
drop function if exists public.posts_uploads_left();

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261213200200';

commit;
