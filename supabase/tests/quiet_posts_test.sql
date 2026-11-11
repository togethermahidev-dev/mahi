-- Quiet posts and points for late posts (owner, 2026-11-11).
-- 1. Nobody has tagged you and your last post was 3 days ago (app_config.quiet_post_after): you
--    may post once without a tag. It tags the usual number of people and earns a point. After
--    it, you wait for a tag again (or 3 more quiet days).
-- 2. A late post after a missed tag now earns a point too.
-- Migration: 20261111110000_quiet_posts_and_late_points.
begin;
select plan(25);

update public.app_config set tags_required = true, tag_count = 3, invite_links_enabled = true,
  feed_lock_enabled = false, quiet_start = '00:00', quiet_end = '00:00',
  max_open_invites = 20;

-- q has been quiet for 4 days; r posted 2 days ago; m missed a tag (late post); o is quiet but
-- has a tag still open; f has never posted; t tags.
create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000001b7e' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
insert into auth.users (id, email)
select pg_temp.uid(c), 'quiet-' || c || '@example.invalid' from unnest(array['q','r','m','o','f','t']) c;
insert into public.profiles (id, username, timezone)
select pg_temp.uid(c), 'quiet_' || c, 'Europe/London' from unnest(array['q','r','m','o','f','t']) c;
insert into storage.objects (bucket_id, name)
select 'posts', pg_temp.uid(u)::text || '/' || n || '.jpg'
from unnest(array['q','r','m','o','f','t']) u, generate_series(1, 4) n;

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(u), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.post(u text, n int, invites int) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(u);
  return public.create_post(gen_random_uuid(), pg_temp.uid(u)::text || '/' || n || '.jpg',
    p_invite_count => invites);
end;
$$;
-- Moves every post of `u` back by `ago` (as the table owner; the re-dating trigger is stepped past).
create function pg_temp.backdate(u text, ago interval) returns void language plpgsql security definer as $$
begin
  alter table public.posts disable trigger posts_set_post_date;
  update public.posts set created_at = now() - ago where user_id = pg_temp.uid(u);
  update public.last_posted set posted_at = now() - ago where user_id = pg_temp.uid(u);
  alter table public.posts enable trigger posts_set_post_date;
end;
$$;
create function pg_temp.first_post(u text, ago interval) returns void language plpgsql as $$
begin
  perform pg_temp.post(u, 1, 1);
  perform pg_temp.backdate(u, ago);
end;
$$;
create function pg_temp.tag(tagger text, u text, ends interval) returns void language sql as $$
  insert into public.tag_challenges (tagger_id, tagged_id, created_at, started_at, expires_at)
  values (pg_temp.uid(tagger), pg_temp.uid(u), now() + ends - interval '60 hours',
          now() + ends - interval '60 hours', now() + ends);
$$;
create function pg_temp.streak(u text) returns text language sql security definer as $$
  select streak_current || '/' || streak_highest from public.profiles where id = pg_temp.uid(u);
$$;
create function pg_temp.last_post(u text) returns public.posts language sql security definer as $$
  select * from public.posts where user_id = pg_temp.uid(u) order by created_at desc, id desc limit 1;
$$;
create function pg_temp.quiet_rows(u text) returns int language plpgsql as $$
declare n int;
begin
  perform pg_temp.as_user(u);
  select count(*) into n from public.get_quiet_post();
  reset role;
  return n;
end;
$$;

-- 1. Three days.
select is((select quiet_post_after from public.app_config), interval '3 days',
  'a quiet post opens 3 days after your last post');

-- 2. q has been quiet for 4 days: one post without a tag.
select pg_temp.first_post('q', interval '4 days');
reset role;
select is(public.reactive_posting_open(pg_temp.uid('q')), true, '3 quiet days open one post');
select is(pg_temp.quiet_rows('q'), 1, 'the app is told a quiet post is open');
select throws_ok($$select pg_temp.post('q', 2, 0)$$, '22023', null, 'a quiet post still tags 3');
reset role;
select lives_ok($$select pg_temp.post('q', 2, 3)$$, 'the quiet post goes');
reset role;
select is(pg_temp.streak('q'), '2/2', 'a quiet post earns a point');
select is((pg_temp.last_post('q')).earned_point, true, 'and is marked as earning it');
select is((pg_temp.last_post('q')).late_deadline, null, 'a quiet post is not late');

-- 3. Then it goes back to waiting.
select is(public.reactive_posting_open(pg_temp.uid('q')), false, 'after it, posting is closed again');
select throws_ok($$select pg_temp.post('q', 3, 3)$$, 'P0001', 'reactive posting: not tagged',
  'a second quiet post is refused');
reset role;
select is(pg_temp.quiet_rows('q'), 0, 'and the app is told nothing is open');

-- 3b. Deleting the quiet post does not open another.
select pg_temp.as_user('q');
select lives_ok($$select public.delete_post((pg_temp.last_post('q')).id)$$, 'q deletes the quiet post');
reset role;
select is(public.reactive_posting_open(pg_temp.uid('q')), false, 'deleting it does not reopen posting');
select is(has_table_privilege('authenticated', 'public.last_posted', 'select'), false,
  'nobody reads when others last posted');

-- 4. Under 3 days since your last post: still waiting.
select pg_temp.first_post('r', interval '2 days');
reset role;
select is(public.reactive_posting_open(pg_temp.uid('r')), false, 'two quiet days open nothing');
select is(pg_temp.quiet_rows('r'), 0, 'and the app sees nothing open');

-- 5. A late post comes before a quiet one, and now earns a point.
select pg_temp.first_post('m', interval '5 days');
reset role;
select pg_temp.tag('t', 'm', interval '-2 days');
select lives_ok($$select pg_temp.post('m', 2, 3)$$, 'm posts late');
reset role;
select is((pg_temp.last_post('m')).late_deadline, now() - interval '2 days', 'it is a late post');
select is(pg_temp.streak('m'), '1/1', 'a late post earns a point');
select is((pg_temp.last_post('m')).earned_point, true, 'and is marked as earning it');

-- 6. An open tag comes first: the quiet days don't matter.
select pg_temp.first_post('o', interval '4 days');
reset role;
select pg_temp.tag('t', 'o', interval '10 hours');
select is(pg_temp.quiet_rows('o'), 0, 'with a tag open, no quiet post is offered');

-- 7. Someone who has never posted has a first post, not a quiet one.
select is(pg_temp.quiet_rows('f'), 0, 'a first post is not a quiet post');

-- 8. Who may call what.
select is(has_function_privilege('authenticated', 'public.quiet_post_open(uuid)', 'execute'), false,
  'the app cannot ask about someone else''s quiet post');
select is(has_function_privilege('anon', 'public.get_quiet_post()', 'execute'), false,
  'signed-out callers cannot read quiet posts');
select is(has_function_privilege('authenticated', 'public.get_quiet_post()', 'execute'), true,
  'signed-in people can read their own');

select * from finish();
rollback;
