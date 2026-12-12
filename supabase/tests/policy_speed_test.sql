-- 20261212101400_policy_speed: row rules read the caller once per query, not once per row
-- ((select auth.uid())), user_blocks has one read rule, and three foreign keys get an index.
-- What each rule allows is unchanged: a stranger with a fresh account (b) still cannot read,
-- write or delete what belongs to a; a still can; c still sees a's block on them.
begin;
select plan(33);

insert into auth.users (id, email)
select ('00000000-0000-0000-0000-0000000fed0' || c)::uuid, 'ps-' || c || '@example.invalid'
from unnest(array['a', 'b', 'c', 'f']) c;
insert into public.profiles (id, username)
select ('00000000-0000-0000-0000-0000000fed0' || c)::uuid, 'ps_' || c
from unnest(array['a', 'b', 'c', 'f']) c;
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000fed0a', '00000000-0000-0000-0000-0000000fed0c');
update public.app_config set feed_lock_enabled = false;
insert into public.posts (id, user_id, image_url, streak_day)
values ('00000000-0000-0000-0000-0000000fed99', '00000000-0000-0000-0000-0000000fed0a', 'x', 1);
insert into public.post_comments (id, post_id, user_id, content)
values ('00000000-0000-0000-0000-0000000feda1', '00000000-0000-0000-0000-0000000fed99',
        '00000000-0000-0000-0000-0000000fed0a', 'from a');
insert into public.comment_likes (comment_id, user_id)
values ('00000000-0000-0000-0000-0000000feda1', '00000000-0000-0000-0000-0000000fed0a');
insert into public.notifications (id, user_id, actor_id, type)
values ('00000000-0000-0000-0000-0000000fedb1', '00000000-0000-0000-0000-0000000fed0a',
        '00000000-0000-0000-0000-0000000fed0f', 'follow');
insert into public.profile_private (id, contact_number)
values ('00000000-0000-0000-0000-0000000fed0a', '+440000000000')
on conflict (id) do update set contact_number = excluded.contact_number;

create function pg_temp.as_user(p_who text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', '00000000-0000-0000-0000-0000000fed0' || p_who, 'role', 'authenticated')::text, true);
$$;

-- Shape: no rule in public calls auth.uid() bare, the listed ones are still there.
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public'
     and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                        'SELECT auth\.uid\(\)', '', 'g') ~ 'auth\.uid\(\)'),
  0, 'no rule in public calls auth.uid() once per row');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public'
     and coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ '(?<!SELECT )current_setting\('),
  0, 'no rule in public calls current_setting() once per row');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public'
     and (tablename, policyname) in (
       ('user_blocks', 'Users can delete own blocks'), ('user_blocks', 'Users can insert own blocks'),
       ('profiles', 'Users can insert own profile'), ('profiles', 'Users can update own profile'),
       ('user_reports', 'Users can read own reports'),
       ('comment_likes', 'comment_likes_delete'), ('comment_likes', 'comment_likes_insert'),
       ('post_comments', 'comments_delete'), ('post_comments', 'comments_select'),
       ('conversation_reads', 'conversation_reads_select'), ('conversations', 'conversations_select'),
       ('identity_verifications', 'identity_verifications_select_own'),
       ('post_likes', 'likes_delete'), ('post_likes', 'likes_insert'), ('messages', 'messages_select'),
       ('notifications', 'notifications_select_own'), ('notifications', 'notifications_update_own'),
       ('profile_private', 'profile_private_select_own'), ('staff_users', 'staff_users_read_own'),
       ('tag_challenges', 'tag_challenges_select_own'), ('user_sanctions', 'user_sanctions_read'))
     and coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ 'SELECT auth\.uid\(\)'),
  21, 'the 21 rules kept read the caller once');
select is(
  (select string_agg(policyname || ' ' || roles::text, '; ') from pg_policies
   where schemaname = 'public' and tablename = 'user_blocks' and cmd = 'SELECT'),
  'Users can read blocks they made or that target them {public}',
  'user_blocks has one read rule, for the same roles as before');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and tablename = 'user_blocks'
     and policyname in ('Users can read own blocks', 'Blocked users can read blocks targeting them')),
  0, 'the two old read rules on user_blocks are gone');

-- Three foreign keys have an index that starts with them.
select ok(exists (
  select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where i.indrelid = 'public.follow_request_notices'::regclass and a.attname = 'target_id'),
  'follow_request_notices.target_id has an index');
select ok(exists (
  select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where i.indrelid = 'public.invites'::regclass and a.attname = 'post_id'),
  'invites.post_id has an index');
select ok(exists (
  select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where i.indrelid = 'public.message_reactions'::regclass and a.attname = 'user_id'),
  'message_reactions.user_id has an index');

-- Blocks: the stranger sees, adds and removes nothing of a's.
select pg_temp.as_user('b');
select is((select count(*)::int from public.user_blocks
           where blocker_id = '00000000-0000-0000-0000-0000000fed0a'),
  0, 'a stranger cannot read someone else''s blocks');
select throws_ok(
  $$insert into public.user_blocks (blocker_id, blocked_id)
    values ('00000000-0000-0000-0000-0000000fed0a', '00000000-0000-0000-0000-0000000fed0f')$$,
  '42501', null, 'a stranger cannot add a block in someone else''s name');
delete from public.user_blocks where blocker_id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select count(*)::int from public.user_blocks
           where blocker_id = '00000000-0000-0000-0000-0000000fed0a'),
  1, 'a stranger cannot remove someone else''s block');
select pg_temp.as_user('c');
select is((select count(*)::int from public.user_blocks
           where blocked_id = '00000000-0000-0000-0000-0000000fed0c'),
  1, 'the blocked person still sees the block on them');
reset role;
select pg_temp.as_user('a');
select is((select count(*)::int from public.user_blocks),
  1, 'the blocker sees their own block');
select lives_ok(
  $$insert into public.user_blocks (blocker_id, blocked_id)
    values ('00000000-0000-0000-0000-0000000fed0a', '00000000-0000-0000-0000-0000000fed0f')$$,
  'the owner can add a block');
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-0000000fed0f';
reset role;
select is((select count(*)::int from public.user_blocks
           where blocker_id = '00000000-0000-0000-0000-0000000fed0a'),
  1, 'and remove it again');

-- Likes on posts.
select pg_temp.as_user('a');
select lives_ok(
  $$insert into public.post_likes (post_id, user_id)
    values ('00000000-0000-0000-0000-0000000fed99', '00000000-0000-0000-0000-0000000fed0a')$$,
  'the owner can like a post they can see');
reset role;
select pg_temp.as_user('b');
select throws_ok(
  $$insert into public.post_likes (post_id, user_id)
    values ('00000000-0000-0000-0000-0000000fed99', '00000000-0000-0000-0000-0000000fed0f')$$,
  '42501', null, 'a stranger cannot like in someone else''s name');
delete from public.post_likes where user_id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select count(*)::int from public.post_likes
           where user_id = '00000000-0000-0000-0000-0000000fed0a'),
  1, 'a stranger cannot remove someone else''s like');
select pg_temp.as_user('a');
delete from public.post_likes where user_id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select count(*)::int from public.post_likes
           where user_id = '00000000-0000-0000-0000-0000000fed0a'),
  0, 'the owner can remove their like');

-- Likes on comments.
select pg_temp.as_user('b');
select throws_ok(
  $$insert into public.comment_likes (comment_id, user_id)
    values ('00000000-0000-0000-0000-0000000feda1', '00000000-0000-0000-0000-0000000fed0f')$$,
  '42501', null, 'a stranger cannot like a comment in someone else''s name');
delete from public.comment_likes where user_id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select count(*)::int from public.comment_likes
           where user_id = '00000000-0000-0000-0000-0000000fed0a'),
  1, 'a stranger cannot remove someone else''s comment like');
select pg_temp.as_user('a');
delete from public.comment_likes where user_id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select count(*)::int from public.comment_likes
           where user_id = '00000000-0000-0000-0000-0000000fed0a'),
  0, 'the owner can remove their comment like');

-- Comments.
select pg_temp.as_user('b');
delete from public.post_comments where id = '00000000-0000-0000-0000-0000000feda1';
reset role;
select is((select count(*)::int from public.post_comments
           where id = '00000000-0000-0000-0000-0000000feda1'),
  1, 'a stranger cannot delete someone else''s comment');
select pg_temp.as_user('a');
select is((select count(*)::int from public.post_comments
           where id = '00000000-0000-0000-0000-0000000feda1'),
  1, 'the owner sees their comment');

-- Notifications.
reset role;
select pg_temp.as_user('b');
select is((select count(*)::int from public.notifications
           where id = '00000000-0000-0000-0000-0000000fedb1'),
  0, 'a stranger cannot read someone else''s notifications');
update public.notifications set is_read = true where id = '00000000-0000-0000-0000-0000000fedb1';
reset role;
select is((select coalesce(is_read, false) from public.notifications
           where id = '00000000-0000-0000-0000-0000000fedb1'),
  false, 'a stranger cannot mark someone else''s notification read');
select pg_temp.as_user('a');
select is((select count(*)::int from public.notifications
           where id = '00000000-0000-0000-0000-0000000fedb1'),
  1, 'the owner reads their notification');
update public.notifications set is_read = true where id = '00000000-0000-0000-0000-0000000fedb1';
reset role;
select is((select is_read from public.notifications
           where id = '00000000-0000-0000-0000-0000000fedb1'),
  true, 'the owner marks it read');

-- Private details.
select pg_temp.as_user('b');
select is((select count(*)::int from public.profile_private
           where id = '00000000-0000-0000-0000-0000000fed0a'),
  0, 'a stranger cannot read someone else''s private details');
reset role;
select pg_temp.as_user('a');
select is((select contact_number from public.profile_private
           where id = '00000000-0000-0000-0000-0000000fed0a'),
  '+440000000000', 'the owner reads their private details');

-- Profiles.
reset role;
select pg_temp.as_user('b');
update public.profiles set display_name = 'not yours' where id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000fed0a'),
  null, 'a stranger cannot change someone else''s profile');
select pg_temp.as_user('a');
update public.profiles set display_name = 'mine' where id = '00000000-0000-0000-0000-0000000fed0a';
reset role;
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000fed0a'),
  'mine', 'the owner changes their own profile');
select pg_temp.as_user('b');
select throws_ok(
  $$insert into public.profiles (id, username)
    values ('00000000-0000-0000-0000-0000000fed0e', 'ps_not_me')$$,
  '42501', null, 'a stranger cannot make a profile for another id');
reset role;

select * from finish();
rollback;
