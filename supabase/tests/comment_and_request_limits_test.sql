-- Comments and message requests can't be used to spam someone (20261015100000, security review
-- 2026-10-15):
-- 1. comments go through add_comment only: your own, on a post you can see, 1 to 500 characters,
--    a retry with the same client id makes no second comment, 10 a minute and 200 a day each
-- 2. one comment notice per commenter per post every 10 minutes
-- 3. 20 new message requests a day each; chats with friends and requests already open don't count
-- 4. a request waits for an answer even after it's unsent or declined, so it can't push again
-- Every check reads only this test's own people.
begin;
select plan(21);

update public.app_config set feed_lock_enabled = false, tags_required = false;

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000015a' || lpad((ascii(p) - 96)::text, 4, '0'))::uuid
$$;
create function pg_temp.many(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000015b' || lpad(n::text, 4, '0'))::uuid
$$;
create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '{}', true);
$$;
create function pg_temp.post(p text) returns uuid language sql immutable as $$
  select ('33333333-0000-0000-0000-0000015a' || lpad((ascii(p) - 96)::text, 4, '0'))::uuid
$$;
create function pg_temp.convo(p_x uuid, p_y uuid) returns uuid language sql as $$
  select id from public.conversations
  where participant_one = least(p_x, p_y) and participant_two = greatest(p_x, p_y)
$$;
-- New functions are closed to signed-out callers (20261213200400_function_rights_default), so the
-- helpers this test calls while signed out are opened to anon here (only inside this test).
grant execute on function pg_temp.uid(text), pg_temp.as_user(uuid), pg_temp.post(text) to anon;

-- o owns a public post, p a private one. s is a stranger, b is banned. r sends requests to the
-- 21 people m1..m21; f is r's friend. a, d and e are for the unsend and decline checks.
insert into auth.users (id, email)
select pg_temp.uid(c), 'cl-' || c || '@example.invalid'
from unnest(array['o','p','s','b','r','f','a','d','e']) c
union all
select pg_temp.many(n), 'cl-m' || n || '@example.invalid' from generate_series(1, 21) n;
insert into public.profiles (id, username, is_banned)
select pg_temp.uid(c), 'cl_' || c, c = 'b'
from unnest(array['o','p','s','b','r','f','a','d','e']) c
union all
select pg_temp.many(n), 'cl_m' || n, false from generate_series(1, 21) n;
update public.profiles set posts_visibility = 'everyone' where id = pg_temp.uid('o');
update public.profiles set is_private = true, posts_visibility = 'followers'
where id = pg_temp.uid('p');
insert into public.follows (follower_id, following_id) values
  (pg_temp.uid('r'), pg_temp.uid('f')), (pg_temp.uid('f'), pg_temp.uid('r'));
insert into public.posts (id, user_id, image_url, image_path, streak_day)
select pg_temp.post(c), pg_temp.uid(c), 'x', pg_temp.uid(c)::text || '/p.jpg', 1
from unnest(array['o','p']) c;

-- 1. Comments.
select pg_temp.as_user(pg_temp.uid('s'));
select is(
  public.add_comment(pg_temp.post('o'), '00000000-0000-0000-0000-0000015c0001', '  Nice one  ')
    -> 'profiles' ->> 'username',
  'cl_s', 'a stranger comments on a public post and gets the comment back with who wrote it');
select is(
  (public.add_comment(pg_temp.post('o'), '00000000-0000-0000-0000-0000015c0001', 'Nice one') ->> 'id')::uuid,
  (select id from public.post_comments where user_id = pg_temp.uid('s')),
  'a retry with the same client id hands back the same comment');
select is((select count(*)::int from public.post_comments where user_id = pg_temp.uid('s')), 1,
  'and makes no second comment');
select is((select content from public.post_comments where user_id = pg_temp.uid('s')), 'Nice one',
  'the words are kept without the spaces round them');
select throws_ok(
  $$ insert into public.post_comments (post_id, user_id, content)
     values (pg_temp.post('o'), pg_temp.uid('s'), 'direct') $$,
  '42501', null, 'writing a comment straight into the table is refused');
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), '   ') $$,
  '22023', 'a comment is 1 to 500 characters', 'an empty comment is refused');
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), repeat('a', 501)) $$,
  '22023', 'a comment is 1 to 500 characters', 'a comment over 500 characters is refused');
select throws_ok(
  $$ select public.add_comment(pg_temp.post('p'), gen_random_uuid(), 'hi') $$,
  '42501', null, 'a comment on a post you can''t see is refused');
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), null, 'hi') $$,
  '22023', 'a comment needs a client id', 'a comment needs a client id');

select pg_temp.as_user(pg_temp.uid('b'));
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), 'hi') $$,
  '42501', null, 'a banned account can''t comment');

select set_config('role', 'anon', true), set_config('request.jwt.claims', '{}', true);
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), 'hi') $$,
  '42501', null, 'signed out, add_comment can''t be called');

-- 10 a minute: s has 1, 9 more go through, the 11th is refused.
select pg_temp.as_user(pg_temp.uid('s'));
select is(
  (select count(*)::int from generate_series(1, 9) g,
     lateral public.add_comment(pg_temp.post('o'), gen_random_uuid(), 'more ' || g) c),
  9, 'ten comments in a minute go through');
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), 'one too many') $$,
  '22023', 'too many comments, try again in a minute', 'the eleventh in a minute is refused');

-- 2. One comment notice per commenter per post every 10 minutes.
select pg_temp.as_owner();
select is(
  (select count(*)::int from public.notifications
   where user_id = pg_temp.uid('o') and actor_id = pg_temp.uid('s') and type = 'comment'),
  1, 'ten comments in a row give the post''s owner one notice');

-- 200 a day: 200 comments from earlier today, then one more is refused.
insert into public.post_comments (post_id, user_id, content, created_at)
select pg_temp.post('o'), pg_temp.uid('e'), 'earlier', now() - interval '2 hours'
from generate_series(1, 200);
select pg_temp.as_user(pg_temp.uid('e'));
select throws_ok(
  $$ select public.add_comment(pg_temp.post('o'), gen_random_uuid(), 'hi') $$,
  '22023', 'too many comments today', 'the 201st comment in a day is refused');

-- 3. 20 new message requests a day.
select pg_temp.as_user(pg_temp.uid('r'));
select is(
  (select count(*)::int from generate_series(1, 20) n,
     lateral public.start_conversation(pg_temp.many(n), gen_random_uuid(), 'hey') c),
  20, 'twenty message requests in a day go through');
select throws_ok(
  $$ select public.start_conversation(pg_temp.many(21), gen_random_uuid(), 'hey') $$,
  '22023', 'too many message requests today', 'the 21st new request in a day is refused');
select throws_ok(
  $$ select public.share_post(pg_temp.post('o'), array[pg_temp.many(21)], gen_random_uuid()) $$,
  '22023', 'too many message requests today', 'sharing a post opens no new request past the limit');
select lives_ok(
  $$ select public.start_conversation(pg_temp.uid('f'), gen_random_uuid(), 'hey friend') $$,
  'a chat with a friend still goes through');

-- 4. A request waits for an answer: unsent, or declined, it can't be sent again.
select pg_temp.as_user(pg_temp.uid('a'));
select public.start_conversation(pg_temp.uid('d'), '00000000-0000-0000-0000-0000015c0002', 'hi');
select public.unsend_message(
  (select id from public.messages where client_id = '00000000-0000-0000-0000-0000015c0002'));
select throws_ok(
  $$ select public.send_message(pg_temp.convo(pg_temp.uid('a'), pg_temp.uid('d')), gen_random_uuid(), 'hi again') $$,
  '42501', 'waiting for them to accept', 'an unsent request can''t be sent again');

select public.start_conversation(pg_temp.uid('e'), '00000000-0000-0000-0000-0000015c0003', 'hi');
select pg_temp.as_user(pg_temp.uid('e'));
select public.decline_message_request(pg_temp.convo(pg_temp.uid('a'), pg_temp.uid('e')));
select pg_temp.as_user(pg_temp.uid('a'));
select public.unsend_message(
  (select id from public.messages where client_id = '00000000-0000-0000-0000-0000015c0003'));
select throws_ok(
  $$ select public.send_message(pg_temp.convo(pg_temp.uid('a'), pg_temp.uid('e')), gen_random_uuid(), 'hi again') $$,
  '42501', 'waiting for them to accept',
  'a declined request can''t be sent again, and it still reads as waiting');

select * from finish();
rollback;
