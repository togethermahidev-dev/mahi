-- The smaller findings of the 2026-10-15 review (20261015130000_small_fixes):
-- 1. usernames have a format, Mahi's own names are kept, capitals can't make a second "joe";
--    names lose invisible characters, stop at 50, and a display name can't be "Mahi …"
-- 2. a private account takes a stranger's tag as a request
-- 3. a reaction marks its message (so the chat's live update carries it) and is no longer on its
--    own live table; neither person can read whether a request was declined
-- 4. suggestions stop at 50 a page; 5. a new post's caption stops at 200; 6. Slack text
-- Every check reads only this test's own people.
begin;
select plan(22);

update public.app_config set feed_lock_enabled = false, tags_required = false;

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000016a' || lpad((ascii(p) - 96)::text, 4, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated')::text, true);
$$;

insert into auth.users (id, email)
select pg_temp.uid(c), 'sf-' || c || '@example.invalid'
from unnest(array['a','b','n','p','q','r']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'sf_' || c from unnest(array['a','b','p','q','r']) c;

-- 1. Usernames and names, as a new account makes its profile.
select pg_temp.as_user('n');
select throws_ok(
  $$ insert into public.profiles (id, username) values (pg_temp.uid('n'), 'joe smith') $$,
  '22023', 'a username is 3 to 30 letters, numbers, dots or underscores', 'a space in a username is refused');
select throws_ok(
  $$ insert into public.profiles (id, username) values (pg_temp.uid('n'), 'jo') $$,
  '22023', 'a username is 3 to 30 letters, numbers, dots or underscores', 'two letters is too short');
select throws_ok(
  $$ insert into public.profiles (id, username) values (pg_temp.uid('n'), 'jo' || U&'\200B' || 'e') $$,
  '22023', 'a username is 3 to 30 letters, numbers, dots or underscores', 'an invisible character is refused');
select throws_ok(
  $$ insert into public.profiles (id, username) values (pg_temp.uid('n'), 'mahi_team') $$,
  '22023', 'that username is taken', 'Mahi''s own names are kept');
select is(public.username_available('Mahi_Team'), false, 'the sign-up check says a kept name is taken');
select is(public.username_available('SF_A'), false, 'and a name taken with other capitals');
select throws_ok(
  $$ insert into public.profiles (id, username, display_name) values (pg_temp.uid('n'), 'sf_new', 'Mahi Team') $$,
  '22023', 'that name is kept for Mahi itself', 'a display name can''t say Mahi');
select lives_ok(
  $$ insert into public.profiles (id, username, display_name, first_name)
     values (pg_temp.uid('n'), '  SF_New.1 ', 'Ma' || U&'\202E' || 'hinder', repeat('x', 60)) $$,
  'a username in capitals with spaces round it is taken in lower case');
reset role;
select is((select username from public.profiles where id = pg_temp.uid('n')), 'sf_new.1',
  'kept in lower case without the spaces');
select is((select display_name from public.profiles where id = pg_temp.uid('n')), 'Mahinder',
  'a name loses its direction-changing character (and Mahinder is fine)');
select is((select char_length(first_name) from public.profiles where id = pg_temp.uid('n')), 50,
  'a long name stops at 50');
select throws_ok(
  $$ insert into public.profiles (id, username) values (pg_temp.uid('r'), 'SF_A') $$,
  '23505', null, 'a username that differs only by capitals is taken');

select pg_temp.as_user('a');
select throws_ok(
  $$ update public.profiles set display_name = 'mahi' where id = pg_temp.uid('a') $$,
  '22023', 'that name is kept for Mahi itself', 'changing your name to Mahi is refused');

-- 2. Private with tags from everyone reads as approve.
reset role;
update public.profiles set is_private = true, tag_permission = 'everyone' where id = pg_temp.uid('p');
select is((select tag_permission from public.profiles where id = pg_temp.uid('p')), 'approve',
  'a private account''s "everyone" becomes approve');
select is(public.tag_mode(pg_temp.uid('q'), pg_temp.uid('p')), 'request',
  'so a stranger''s tag is a request');
update public.profiles set is_private = false, tag_permission = 'everyone' where id = pg_temp.uid('q');
select is(public.tag_mode(pg_temp.uid('p'), pg_temp.uid('q')), 'direct',
  'a public account can still take tags from everyone');

-- 3. Live updates.
insert into public.follows (follower_id, following_id) values
  (pg_temp.uid('a'), pg_temp.uid('b')), (pg_temp.uid('b'), pg_temp.uid('a'));
select pg_temp.as_user('a');
select public.start_conversation(pg_temp.uid('b'), '00000000-0000-0000-0000-0000016c0001', 'hey');
select pg_temp.as_user('b');
select public.react_to_message(
  (select id from public.messages where client_id = '00000000-0000-0000-0000-0000016c0001'), '🔥');
reset role;
select isnt((select reactions_changed_at from public.messages
             where client_id = '00000000-0000-0000-0000-0000016c0001'), null,
  'a reaction marks its message, so the chat''s live update carries it');
select ok(not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and tablename = 'message_reactions'),
  'reactions are no longer on their own live table');
select ok(not has_column_privilege('authenticated', 'public.conversations', 'declined_at', 'SELECT')
          and has_column_privilege('authenticated', 'public.conversations', 'status', 'SELECT'),
  'neither person can read whether a request was declined; the rest of the chat still reads');

-- 4. Suggestions stop at 50 a page.
select pg_temp.as_user('a');
select lives_ok($$ select count(*) from public.get_suggested_follows(null, null, 0) $$,
  'asking for every suggestion at once gives a page, not an error');

-- 5. A new post's caption stops at 200.
reset role;
select throws_ok(
  $$ insert into public.posts (user_id, image_url, image_path, streak_day, caption)
     values (pg_temp.uid('a'), 'x', pg_temp.uid('a')::text || '/c.jpg', 1, repeat('a', 201)) $$,
  '22023', 'a caption is 200 characters at most', 'a caption over 200 is refused');

-- 6. Slack: a bare domain or an email in someone's words is broken up.
select is(
  public.account_deletion_slack_text('other', 'go to evil.com or me@x.io', 'under_a_day', false)
    like '%evil[.]com or me[@]x[.]io%',
  true, 'a bare domain and an email are broken up so Slack links neither');

select * from finish();
rollback;
