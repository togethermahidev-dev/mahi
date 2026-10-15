-- Undo 20261015120000_close_unused_writes: the unused write rights come back (the tables' rules
-- still refuse them).
begin;

grant insert, update, delete, truncate on public.app_config to authenticated;
grant update, truncate on public.post_likes to authenticated;
grant update, truncate on public.comment_likes to authenticated;
grant update, truncate on public.user_blocks to authenticated;
grant delete, truncate on public.profiles to authenticated;

delete from supabase_migrations.schema_migrations where version = '20261015120000';

commit;
