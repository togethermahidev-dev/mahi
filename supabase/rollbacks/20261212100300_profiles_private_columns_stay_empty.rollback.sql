-- Undo 20261212100300_profiles_private_columns_stay_empty: the old columns on profiles may hold a
-- value again (the relay trigger still empties them). Values moved to profile_private stay there.
begin;

alter table public.profiles drop constraint if exists profiles_private_columns_empty;

delete from supabase_migrations.schema_migrations where version = '20261212100300';

commit;
