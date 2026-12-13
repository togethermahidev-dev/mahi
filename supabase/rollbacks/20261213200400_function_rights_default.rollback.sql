-- Undo 20261213200400_function_rights_default: new functions are open to everyone (PUBLIC) and
-- to anon again unless each migration revokes them, normalise_phone and contact_hash are open to
-- signed-out callers, and anon gets its sequence rights back. Delete
-- supabase/tests/standing_rights_test.sql with it, or it fails.
begin;

alter default privileges for role postgres in schema extensions revoke execute on functions from public;
alter default privileges for role postgres in schema public grant execute on functions to anon;
alter default privileges for role postgres revoke execute on functions from authenticated, service_role;
alter default privileges for role postgres grant execute on functions to public;

grant execute on function public.normalise_phone(text, text), public.contact_hash(text) to public;

alter default privileges for role postgres in schema public grant all on sequences to anon;
grant usage, select, update on all sequences in schema public to anon;

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261213200400';

commit;
