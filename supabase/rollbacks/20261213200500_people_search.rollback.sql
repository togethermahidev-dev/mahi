-- Undo 20261213200500_people_search: the server search goes. Ship an app update that searches
-- the old way first, or people search stops working.
begin;

drop function if exists public.search_people(text, integer);

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261213200500';

commit;
