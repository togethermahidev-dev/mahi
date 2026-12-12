-- Recent searches (20261212100800_recent_searches): the people you opened from search, newest
-- first, kept on the server. Only you read or change your list, and only through the four
-- functions; you can't add yourself; adding someone again moves them to the top; 20 at most (the
-- oldest goes); anyone blocked either way or banned is left out; private accounts stay in (search
-- shows them); a deleted account leaves every list.
begin;
select plan(22);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000d8' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.many(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000d9' || lpad(n::text, 3, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
$$;
create function pg_temp.mine() returns text language sql as $$
  select coalesce(string_agg(username, ',' order by searched_at desc), '')
  from public.get_recent_searches()
$$;

-- a searches; b, c ordinary; p private; x blocked by a; y blocked a; z banned; s a stranger.
insert into auth.users (id, email)
select pg_temp.uid(c), 'rs-' || c || '@example.invalid'
from unnest(array['a','b','c','p','x','y','z','s']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'rs_' || c from unnest(array['a','b','c','p','x','y','z','s']) c;
update public.profiles set is_private = true, posts_visibility = 'followers' where id = pg_temp.uid('p');
update public.profiles set is_banned = true where id = pg_temp.uid('z');
insert into auth.users (id, email)
select pg_temp.many(n), 'rs-m' || n || '@example.invalid' from generate_series(1, 22) n;
insert into public.profiles (id, username)
select pg_temp.many(n), 'rs_m' || lpad(n::text, 2, '0') from generate_series(1, 22) n;

-- 1. The table is shut to signed-in and signed-out callers alike.
select is(has_table_privilege('authenticated', 'public.recent_searches', 'select'), false,
  'signed-in people cannot read the table directly');
select is(has_table_privilege('authenticated', 'public.recent_searches', 'insert'), false,
  'or write it directly');
select is(has_table_privilege('anon', 'public.recent_searches', 'select'), false,
  'signed-out callers cannot read it');
select is(has_function_privilege('anon', 'public.get_recent_searches()', 'execute'), false,
  'signed-out callers cannot run the functions');

-- 2. Adding, order and moving to the top.
select pg_temp.as_user('a');
select public.add_recent_search(pg_temp.uid('b'));
select public.add_recent_search(pg_temp.uid('c'));
select public.add_recent_search(pg_temp.uid('p'));
select is(pg_temp.mine(), 'rs_p,rs_c,rs_b', 'newest first; a private account stays in');
select public.add_recent_search(pg_temp.uid('b'));
select is(pg_temp.mine(), 'rs_b,rs_p,rs_c', 'adding someone again moves them to the top');
select is((select count(*)::int from public.get_recent_searches() where username = 'rs_b'), 1,
  'and never twice');
select throws_ok($$select public.add_recent_search(pg_temp.uid('a'))$$, '22023', null,
  'you cannot add yourself');
select throws_ok($$select public.add_recent_search('00000000-0000-0000-0000-0000000000ff')$$,
  '22023', null, 'or someone who does not exist');
select is((select display_name is null and first_name is null and streak_current = 0
           from public.get_recent_searches() where username = 'rs_b'), true,
  'rows carry the name, photo and points fields search shows');

-- 3. Current names and pictures.
reset role;
update public.profiles set display_name = 'Bee' where id = pg_temp.uid('b');
select pg_temp.as_user('a');
select is((select display_name from public.get_recent_searches() where user_id = pg_temp.uid('b')),
  'Bee', 'the list shows the current name, not the one at the time');
reset role;

-- 4. Blocked either way and banned people are left out.
select pg_temp.as_user('a');
select public.add_recent_search(pg_temp.uid('x'));
select public.add_recent_search(pg_temp.uid('y'));
select public.add_recent_search(pg_temp.uid('z'));
reset role;
insert into public.user_blocks (blocker_id, blocked_id) values
  (pg_temp.uid('a'), pg_temp.uid('x')),
  (pg_temp.uid('y'), pg_temp.uid('a'));
select pg_temp.as_user('a');
select is(pg_temp.mine(), 'rs_b,rs_p,rs_c',
  'someone you blocked, someone who blocked you and a banned account are left out');

-- 5. A stranger can neither read nor change someone else's list.
select pg_temp.as_user('s');
select is(pg_temp.mine(), '', 'a stranger sees only their own (empty) list');
select public.remove_recent_search(pg_temp.uid('b'));
select public.clear_recent_searches();
select throws_ok($$select count(*) from public.recent_searches$$, '42501', null,
  'a stranger cannot read the table');
select throws_ok($$delete from public.recent_searches$$, '42501', null,
  'or delete from it directly');
select throws_ok(
  $$insert into public.recent_searches (user_id, searched_id) values (pg_temp.uid('a'), pg_temp.uid('s'))$$,
  '42501', null, 'or write into someone else''s list');
select pg_temp.as_user('a');
select is(pg_temp.mine(), 'rs_b,rs_p,rs_c', 'their remove and clear left a''s list alone');

-- 6. Removing one, the cap of 20, clearing.
select public.remove_recent_search(pg_temp.uid('p'));
select is(pg_temp.mine(), 'rs_b,rs_c', 'the cross removes one');
select public.add_recent_search(pg_temp.many(n)) from generate_series(1, 22) n;
reset role;
select is((select count(*)::int from public.recent_searches where user_id = pg_temp.uid('a')), 20,
  'at most 20 are kept');
select pg_temp.as_user('a');
select is((select username from public.get_recent_searches() order by searched_at desc limit 1),
  'rs_m22', 'the newest is first and the oldest went');

-- 7. A deleted account leaves the list.
reset role;
delete from auth.users where id = pg_temp.many(22);
select is((select count(*)::int from public.recent_searches where searched_id = pg_temp.many(22)), 0,
  'a deleted account leaves every list');
select pg_temp.as_user('a');
select public.clear_recent_searches();
reset role;
select is((select count(*)::int from public.recent_searches where user_id = pg_temp.uid('a')), 0,
  'clear all empties your list');

select * from finish();
rollback;
