-- A standing check of the whole public schema, not one table at a time (lessons S-002, S-008,
-- S-100; 20261213200400_function_rights_default). It fails the moment a migration adds:
-- * a table without row level security
-- * any right for signed-out callers (anon) on a table, view or sequence
-- * a security definer function without a fixed search_path
-- * a function signed-out callers can run that is not on the list below, or one everyone
--   (PUBLIC) can run
-- and it proves a function made from now on starts closed to signed-out callers and PUBLIC.
-- To open a function to signed-out callers on purpose, add it to the list here in the same change.
begin;
select plan(7);

select is(
  (select coalesce(array_agg(c.relname::text order by c.relname), '{}')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '{}'::text[], 'every table has row level security on');

select is(
  (select coalesce(array_agg(distinct c.relname::text order by c.relname::text), '{}')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   cross join lateral aclexplode(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) a
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
     and a.grantee in (0, 'anon'::regrole::oid)),
  '{}'::text[], 'signed-out callers have no right on any table, view or sequence');

select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')),
  '{}'::text[], 'every security definer function fixes its search_path');

select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')),
  array['get_app_gate(text)', 'get_invite_preview(text)', 'username_available(text)'],
  'signed-out callers can run only the update gate, the invite preview and the username check');

select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where n.nspname = 'public' and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  '{}'::text[], 'no function is open to everyone (PUBLIC)');

-- A function made from now on starts closed.
create function public.standing_rights_probe() returns int language sql as $$ select 1 $$;
select ok(not has_function_privilege('anon', 'public.standing_rights_probe()', 'execute')
      and not exists (select 1 from pg_proc p
                      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where p.oid = 'public.standing_rights_probe()'::regprocedure and a.grantee = 0),
  'a new function is closed to signed-out callers and to PUBLIC by default');
select ok(has_function_privilege('authenticated', 'public.standing_rights_probe()', 'execute'),
  'signed-in callers keep the default they had (each migration still revokes what it must)');

select * from finish();
rollback;
