-- People search runs on the server (20261213200500_people_search; lesson S-013):
-- * the typed text is matched as plain text (a % or _ is just that character), case-blind, on
--   username, display name, first and last name; never on the email
-- * empty, blank, missing or over 50 characters finds nobody; at most 50 people come back
-- * banned accounts and anyone blocked either way never come back
-- * signed-out callers can't search
begin;
select plan(16);

create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000005e' || lpad(n::text, 3, '0'))::uuid
$$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
$$;
-- How many of this test's people a search finds.
create function pg_temp.found(p_query text, p_limit int default 20) returns int language sql as $$
  select count(*)::int from public.search_people(p_query, p_limit) s
  where s.id::text like '00000000-0000-0000-0000-00000005e%'
$$;

insert into auth.users (id, email) values
  (pg_temp.uid(1), 'psme@example.invalid'),
  (pg_temp.uid(2), 'psalice.secret@example.invalid'),
  (pg_temp.uid(3), 'psbanned@example.invalid'),
  (pg_temp.uid(4), 'psblocked@example.invalid'),
  (pg_temp.uid(5), 'psblocker@example.invalid'),
  (pg_temp.uid(6), 'psunder@example.invalid');
insert into public.profiles (id, username, display_name, first_name, last_name) values
  (pg_temp.uid(1), 'psme', null, null, null),
  (pg_temp.uid(2), 'psalice', 'Alice Wonder', 'Alicia', 'Quill'),
  (pg_temp.uid(3), 'psbanned', null, null, null),
  (pg_temp.uid(4), 'psblocked', null, null, null),
  (pg_temp.uid(5), 'psblocker', null, null, null),
  (pg_temp.uid(6), 'ps_under', null, null, null);
insert into auth.users (id, email)
select pg_temp.uid(100 + i), 'psmany' || i || '@example.invalid' from generate_series(1, 60) i;
insert into public.profiles (id, username)
select pg_temp.uid(100 + i), 'psmany' || lpad(i::text, 2, '0') from generate_series(1, 60) i;
update public.profiles set is_banned = true where id = pg_temp.uid(3);
insert into public.user_blocks (blocker_id, blocked_id) values
  (pg_temp.uid(1), pg_temp.uid(4)),
  (pg_temp.uid(5), pg_temp.uid(1));

-- 1. Who may search.
select is(has_function_privilege('anon', 'public.search_people(text, integer)', 'execute'), false,
  'signed-out callers cannot search');
select ok((select prosecdef and proconfig @> array['search_path=public'] from pg_proc
           where oid = 'public.search_people(text, integer)'::regprocedure),
  'it runs as its owner with a fixed search path');
set local role anon;
select throws_ok($$select * from public.search_people('psalice')$$, '42501', null, 'a signed-out call is refused');
reset role;

-- 2. What it finds.
select pg_temp.as_user(1);
select is((select username from public.search_people('PSALICE')), 'psalice', 'usernames match whatever the capitals');
select is(pg_temp.found('wonder'), 1, 'display names match');
select is(pg_temp.found('quill'), 1, 'so do first and last names');
select is(pg_temp.found('psalice.secret'), 0, 'an email address is never matched');
select is(pg_temp.found('example.invalid'), 0, 'nor any part of one');
select is(pg_temp.found('%'), 0, 'a % is just a character: it does not match everyone');
select is((select array_agg(username) from public.search_people('_') s
           where s.id::text like '00000000-0000-0000-0000-00000005e%'), array['ps_under'],
  'an _ matches only names with an _ in them');
select is(pg_temp.found('') + pg_temp.found('   ') + pg_temp.found(null), 0, 'empty, blank or missing finds nobody');
select is(pg_temp.found(repeat('a', 51)), 0, 'over 50 characters finds nobody');
select is(pg_temp.found('psbanned'), 0, 'banned accounts never come back');
select is(pg_temp.found('psblocked') + pg_temp.found('psblocker'), 0,
  'nor anyone you blocked or who blocked you');
select is(pg_temp.found('psmany', 1000), 50, 'at most 50 come back');
reset role;

-- The person who blocked you is just as hidden from their side.
select pg_temp.as_user(5);
select is(pg_temp.found('psme'), 0, 'a block hides both people from each other');
reset role;

select * from finish();
rollback;
