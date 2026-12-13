-- New functions start closed to signed-out callers, and a standing test checks the whole schema
-- (security review 2026-12-13; lessons S-002, S-008, S-100).
-- Before: Postgres lets everyone (PUBLIC) run every new function, and the schema's defaults also
-- granted it to anon, so each migration had to remember its own revoke; a forgotten one left a
-- function open to anyone with the public app key. Two helpers were still open that way
-- (normalise_phone, contact_hash: plain calculations, no data, but on nobody's list), and anon
-- kept rights on five id sequences.
-- After:
-- * functions the migration role (postgres) makes from now on are not run by PUBLIC, in any
--   schema; signed-in callers and the server keep the default they had (so nothing that works
--   today changes); in public, anon gets nothing by default. Extensions keep PUBLIC in their
--   schema, as Postgres expects.
-- * normalise_phone and contact_hash: signed-in and server only.
-- * anon: no rights on any sequence in public, now or later (it already had none on tables).
-- * supabase/tests/standing_rights_test.sql fails on any table without row level security, any
--   anon right on a table, view or sequence, any definer function without a fixed search_path,
--   and any function anon can run that is not on its list (get_app_gate, get_invite_preview,
--   username_available).
-- Test: supabase/tests/standing_rights_test.sql
-- Undo: supabase/rollbacks/20261213200400_function_rights_default.rollback.sql

alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres grant execute on functions to authenticated, service_role;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres in schema extensions grant execute on functions to public;

revoke execute on function public.normalise_phone(text, text), public.contact_hash(text) from public, anon;
grant execute on function public.normalise_phone(text, text), public.contact_hash(text) to authenticated, service_role;

revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

notify pgrst, 'reload schema';
