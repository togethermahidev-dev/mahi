-- Undo 20261212100800_recent_searches: the four functions and the table (with everyone's recent
-- searches) are dropped.
begin;

drop function if exists public.get_recent_searches();
drop function if exists public.clear_recent_searches();
drop function if exists public.remove_recent_search(uuid);
drop function if exists public.add_recent_search(uuid);
drop table if exists public.recent_searches;

delete from supabase_migrations.schema_migrations where version = '20261212100800';

commit;
