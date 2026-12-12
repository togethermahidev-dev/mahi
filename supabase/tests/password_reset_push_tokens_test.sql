-- A password reset signs the account out everywhere AND stops pushes to its old phones
-- (20261212100100_password_reset_drops_push_tokens). a resets; b is someone else; c is a stranger
-- with a fresh account.
begin;
select plan(7);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e8' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated')::text, true);
$$;

insert into auth.users (id, email)
select pg_temp.uid(c), 'prt-' || c || '@example.invalid' from unnest(array['a','b','c']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'prt_test_' || c from unnest(array['a','b','c']) c;
insert into auth.sessions (id, user_id)
select gen_random_uuid(), pg_temp.uid(c) from unnest(array['a','b']) c;
insert into public.push_tokens (token, user_id, platform) values
  ('prt-tok-a1', pg_temp.uid('a'), 'ios'),
  ('prt-tok-a2', pg_temp.uid('a'), 'android'),
  ('prt-tok-b1', pg_temp.uid('b'), 'ios');

-- A stranger can't sign anyone out or touch tokens.
select pg_temp.as_user('c');
select throws_ok($$select public.revoke_user_sessions(pg_temp.uid('a'))$$, '42501', null,
  'a stranger cannot sign someone out');
select throws_ok($$delete from public.push_tokens where user_id = pg_temp.uid('a')$$, '42501', null,
  'a stranger cannot remove push tokens');
reset role;
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid('a')), 2,
  'so a''s phones still get pushes');

-- reset-password calls this after setting the new password.
select set_config('role', 'service_role', true);
select lives_ok($$select public.revoke_user_sessions(pg_temp.uid('a'))$$, 'the server signs a out');
reset role;
select is((select count(*)::int from auth.sessions where user_id = pg_temp.uid('a')), 0, 'every session of a is gone');
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid('a')), 0,
  'and so are a''s push tokens: the old phones get no more pushes');
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid('b')), 1,
  'other people keep theirs');

select * from finish();
rollback;
