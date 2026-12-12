-- Staff can undo only what was actually done (20261212100500_staff_undo_only_real): showing a post,
-- restoring a comment or message, or unbanning refuses (55000) when the thing isn't hidden, removed
-- or banned, and logs nothing; a block made by the automatic content check is undone only by an
-- admin. a owns the content; c is a stranger with a fresh account; s is a moderator, x an admin.
begin;
select plan(20);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e2' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', 'aal2',
                             'session_id', pg_temp.uid(p))::text, true);
$$;
create function pg_temp.logged(p_target uuid) returns int language sql as $$
  select count(*)::int from public.moderation_actions where target_id = p_target
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'sur-' || c || '@example.invalid', now() from unnest(array['a','b','c','s','x']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'sur_test_' || c from unnest(array['a','b','c','s','x']) c;
insert into public.staff_users (user_id, role) values (pg_temp.uid('s'), 'moderator'), (pg_temp.uid('x'), 'admin');
-- Staff sign in with their approved authenticator app (20261212101200_staff_session_factor);
-- the app and the sign-in take the account's id.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select u, u, 'totp', 'verified', now(), now() from unnest(array[pg_temp.uid('s'), pg_temp.uid('x')]) u;
update public.staff_users set approved_factor_id = user_id where user_id = any(array[pg_temp.uid('s'), pg_temp.uid('x')]);
insert into auth.sessions (id, user_id, factor_id) select u, u, u from unnest(array[pg_temp.uid('s'), pg_temp.uid('x')]) u;
insert into public.posts (id, user_id, image_url, streak_day) values
  ('00000000-0000-0000-0000-0000000e2f01', pg_temp.uid('a'), 'x', 0),
  ('00000000-0000-0000-0000-0000000e2f02', pg_temp.uid('a'), 'x', 0),
  ('00000000-0000-0000-0000-0000000e2f03', pg_temp.uid('a'), 'x', 0);
insert into public.post_comments (id, post_id, user_id, content) values
  ('00000000-0000-0000-0000-0000000e2c01', '00000000-0000-0000-0000-0000000e2f01', pg_temp.uid('a'), 'one'),
  ('00000000-0000-0000-0000-0000000e2c02', '00000000-0000-0000-0000-0000000e2f01', pg_temp.uid('a'), 'two');
insert into public.conversations (id, participant_one, participant_two, status, initiated_by) values
  ('00000000-0000-0000-0000-0000000e2e01', pg_temp.uid('a'), pg_temp.uid('b'), 'active', pg_temp.uid('a'));
insert into public.messages (id, conversation_id, sender_id, content) values
  ('00000000-0000-0000-0000-0000000e2d01', '00000000-0000-0000-0000-0000000e2e01', pg_temp.uid('a'), 'hi');

-- The automatic check hid post 2 and removed comment 2 (no staff member named).
update public.posts set hidden_at = now(), hidden_reason = 'automatic check', hidden_by_check = true
where id = '00000000-0000-0000-0000-0000000e2f02';
update public.post_comments set removed_at = now(), removed_reason = 'automatic check', removed_by_check = true
where id = '00000000-0000-0000-0000-0000000e2c02';

-- Nothing to undo: refused, nothing logged.
select pg_temp.as_user('s');
select throws_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e2f01', 'r')$$, '55000', null,
  'a post that isn''t hidden can''t be shown again');
select throws_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e2c01', 'r')$$, '55000', null,
  'a comment that isn''t removed can''t be restored');
select throws_ok($$select public.staff_restore_message('00000000-0000-0000-0000-0000000e2d01', 'r')$$, '55000', null,
  'a message that isn''t removed can''t be restored');
select pg_temp.as_user('x');
select throws_ok($$select public.staff_unban_user(pg_temp.uid('a'), 'r')$$, '55000', null,
  'a person who isn''t banned can''t be unbanned');
reset role;
select is(pg_temp.logged('00000000-0000-0000-0000-0000000e2f01') + pg_temp.logged('00000000-0000-0000-0000-0000000e2c01')
        + pg_temp.logged('00000000-0000-0000-0000-0000000e2d01') + pg_temp.logged(pg_temp.uid('a')), 0,
  'and none of those is written to the log');

-- Missing things still say so.
select pg_temp.as_user('s');
select throws_ok($$select public.staff_unhide_post(gen_random_uuid(), 'r')$$, '22023', null,
  'a post that doesn''t exist still says so');
reset role;

-- An automatic-check block: a moderator can't undo it, an admin can.
select pg_temp.as_user('s');
select throws_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e2f02', 'r')$$, '42501', null,
  'a moderator can''t show a post the automatic check hid');
select throws_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e2c02', 'r')$$, '42501', null,
  'or restore a comment it removed');
select pg_temp.as_user('x');
select lives_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e2f02', 'r')$$,
  'an admin can show it again');
select lives_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e2c02', 'r')$$,
  'and restore the comment');
reset role;
select is((select hidden_at from public.posts where id = '00000000-0000-0000-0000-0000000e2f02'), null,
  'the post is shown');

-- A moderator still undoes what staff did.
select pg_temp.as_user('s');
select lives_ok($$select public.staff_hide_post('00000000-0000-0000-0000-0000000e2f03', 'r')$$, 'a moderator hides a post');
select lives_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e2f03', 'r')$$, 'and shows it again');
select lives_ok($$select public.staff_remove_message('00000000-0000-0000-0000-0000000e2d01', 'r')$$, 'removes a message');
select lives_ok($$select public.staff_restore_message('00000000-0000-0000-0000-0000000e2d01', 'r')$$, 'and restores it');
select pg_temp.as_user('x');
select lives_ok($$select public.staff_ban_user(pg_temp.uid('a'), 'r')$$, 'an admin bans a');
select lives_ok($$select public.staff_unban_user(pg_temp.uid('a'), 'r')$$, 'and unbans a');
reset role;
select is((select is_banned from public.profiles where id = pg_temp.uid('a')), false, 'a is no longer banned');

-- A stranger with a fresh account can undo nothing.
update public.posts set hidden_at = now(), hidden_reason = 'r' where id = '00000000-0000-0000-0000-0000000e2f03';
select pg_temp.as_user('c');
select throws_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e2f03', 'r')$$, '42501', null,
  'a stranger can''t show a hidden post');
reset role;
select isnt((select hidden_at from public.posts where id = '00000000-0000-0000-0000-0000000e2f03'), null,
  'it stays hidden');

select * from finish();
rollback;
