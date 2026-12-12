-- What the automatic check took down carries its own mark (20261212100700_automatic_check_marker):
-- only an admin can bring it back, and something a staff member took down stays undoable by any
-- moderator even after that staff member's account is gone (before, their empty name made it look
-- like the automatic check's). a owns the content; c is a stranger with a fresh account; s is a
-- moderator, g a moderator whose account is later deleted, x an admin.
begin;
select plan(16);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000e7' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated', 'aal', 'aal2',
                             'session_id', pg_temp.uid(p))::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'acm-' || c || '@example.invalid', now() from unnest(array['a','b','c','g','s','x']) c;
insert into public.profiles (id, username)
select pg_temp.uid(c), 'acm_test_' || c from unnest(array['a','b','c','g','s','x']) c;
insert into public.staff_users (user_id, role)
values (pg_temp.uid('g'), 'moderator'), (pg_temp.uid('s'), 'moderator'), (pg_temp.uid('x'), 'admin');
-- Staff sign in with their approved authenticator app (20261212101200_staff_session_factor);
-- the app and the sign-in take the account's id.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select u, u, 'totp', 'verified', now(), now() from unnest(array[pg_temp.uid('g'), pg_temp.uid('s'), pg_temp.uid('x')]) u;
update public.staff_users set approved_factor_id = user_id where user_id = any(array[pg_temp.uid('g'), pg_temp.uid('s'), pg_temp.uid('x')]);
insert into auth.sessions (id, user_id, factor_id) select u, u, u from unnest(array[pg_temp.uid('g'), pg_temp.uid('s'), pg_temp.uid('x')]) u;
update public.app_config set ai_auto_hide = true;
insert into public.posts (id, user_id, image_url, streak_day) values
  ('00000000-0000-0000-0000-0000000e7f01', pg_temp.uid('a'), 'x', 0),
  ('00000000-0000-0000-0000-0000000e7f02', pg_temp.uid('a'), 'x', 0);
insert into public.post_comments (id, post_id, user_id, content) values
  ('00000000-0000-0000-0000-0000000e7c01', '00000000-0000-0000-0000-0000000e7f01', pg_temp.uid('a'), 'one'),
  ('00000000-0000-0000-0000-0000000e7c02', '00000000-0000-0000-0000-0000000e7f01', pg_temp.uid('a'), 'two');
insert into public.conversations (id, participant_one, participant_two, status, initiated_by) values
  ('00000000-0000-0000-0000-0000000e7e01', pg_temp.uid('a'), pg_temp.uid('b'), 'active', pg_temp.uid('a'));
insert into public.messages (id, conversation_id, sender_id, content) values
  ('00000000-0000-0000-0000-0000000e7d01', '00000000-0000-0000-0000-0000000e7e01', pg_temp.uid('a'), 'hi');

-- The automatic check blocks post 1 and comment 1.
select public.complete_moderation_scan(id, 'done', 'block', array['violence'], '{"violence": 0.99}'::jsonb,
                                       'test', null, 'violence')
from public.moderation_scans
where target_id in ('00000000-0000-0000-0000-0000000e7f01', '00000000-0000-0000-0000-0000000e7c01');
select is((select hidden_at is not null and hidden_by_check from public.posts
           where id = '00000000-0000-0000-0000-0000000e7f01'), true,
  'a post the automatic check hides is marked as the check''s');
select is((select removed_at is not null and removed_by_check from public.post_comments
           where id = '00000000-0000-0000-0000-0000000e7c01'), true,
  'and so is a comment it removes');

-- A moderator hiding it again changes nothing: still the check's, still admin-only.
select pg_temp.as_user('s');
select lives_ok($$select public.staff_hide_post('00000000-0000-0000-0000-0000000e7f01', 'r')$$,
  'a moderator hides the already-hidden post');
select throws_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e7f01', 'r')$$, '42501', null,
  'and still can''t show it again');
select throws_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e7c01', 'r')$$, '42501', null,
  'or restore the comment the check removed');
-- A stranger can do none of it.
select pg_temp.as_user('c');
select throws_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e7f01', 'r')$$, '42501', null,
  'a stranger can''t show it');
-- The owner can't take the mark off.
select pg_temp.as_user('a');
select throws_ok($$update public.posts set hidden_by_check = false where id = '00000000-0000-0000-0000-0000000e7f01'$$,
  '42501', null, 'the owner can''t clear the mark');
select pg_temp.as_user('x');
select lives_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e7f01', 'r')$$, 'an admin shows it');
select lives_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e7c01', 'r')$$,
  'and restores the comment');
reset role;
select is((select row(hidden_at, hidden_by_check)::text from public.posts
           where id = '00000000-0000-0000-0000-0000000e7f01'), row(null::timestamptz, false)::text,
  'shown again, the mark is gone');
select is((select removed_by_check from public.post_comments where id = '00000000-0000-0000-0000-0000000e7c01'),
  false, 'from the comment too');

-- g, a moderator, takes down post 2, comment 2 and the message; then g's account is deleted.
select pg_temp.as_user('g');
select public.staff_hide_post('00000000-0000-0000-0000-0000000e7f02', 'r');
select public.staff_remove_comment('00000000-0000-0000-0000-0000000e7c02', 'r');
select public.staff_remove_message('00000000-0000-0000-0000-0000000e7d01', 'r');
reset role;
delete from public.staff_users where user_id = pg_temp.uid('g');
delete from auth.users where id = pg_temp.uid('g');
select is((select hidden_by is null and not hidden_by_check from public.posts
           where id = '00000000-0000-0000-0000-0000000e7f02'), true,
  'the post no longer names who hid it, and is not marked as the check''s');

select pg_temp.as_user('s');
select lives_ok($$select public.staff_unhide_post('00000000-0000-0000-0000-0000000e7f02', 'r')$$,
  'another moderator can still show it again');
select lives_ok($$select public.staff_restore_comment('00000000-0000-0000-0000-0000000e7c02', 'r')$$,
  'restore the comment');
select lives_ok($$select public.staff_restore_message('00000000-0000-0000-0000-0000000e7d01', 'r')$$,
  'and the message');
reset role;

select is((select count(*)::int from information_schema.column_privileges
           where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type = 'UPDATE'
             and column_name in ('hidden_by_check', 'removed_by_check')), 0,
  'nobody signed in can write the mark');

select * from finish();
rollback;
