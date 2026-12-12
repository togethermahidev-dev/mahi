-- Undo 20261212100600_strip_media_location: uploads no longer ask the server to take location out
-- of them. Files already cleaned stay cleaned.
begin;

drop trigger if exists strip_media_location_on_insert on storage.objects;
drop trigger if exists strip_media_location_on_replace on storage.objects;
drop function if exists public.strip_media_location_on_upload();

delete from supabase_migrations.schema_migrations where version = '20261212100600';

commit;
