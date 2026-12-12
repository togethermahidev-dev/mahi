-- Undo 20261212100200_round_post_location_on_server: posts store the location as sent again.
-- Rows already rounded stay rounded (the exact values were never kept).
begin;

drop trigger if exists round_post_location on public.posts;
drop function if exists public.round_post_location();

delete from supabase_migrations.schema_migrations where version = '20261212100200';

commit;
