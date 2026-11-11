-- Late posts and the 60-hour tag (owner, 2026-11-11).
-- 1. A tag gives 60 hours (app_config.tag_window), so "two days later, in the evening" still counts.
-- 2. Someone whose tag ran out, and who has not posted since, may post once, late: a point (20261111110000), the
--    usual tags, and the post is marked with the deadline it missed (posts.late_deadline; the feed
--    sends late_seconds). After that they wait for a tag again.
-- Migration: 20261111100000_late_posts_and_60_hour_tags.
begin;
select plan(31);

update public.app_config set tags_required = true, tag_count = 3, invite_links_enabled = true,
  feed_lock_enabled = false, quiet_start = '00:00', quiet_end = '00:00',
  max_open_invites = 20;
-- Quiet posts (3 days without a tag, 20261111110000) are tested on their own; here they never open.
update public.app_config set quiet_post_after = '30 days';

-- m missed a tag and posts late; n has posted and was never tagged (a stranger to the rule);
-- c's missed tag was cancelled; o missed one tag and has another still open; f has never posted;
-- t and v tag.
create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000001a7e' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
insert into auth.users (id, email)
select pg_temp.uid(c), 'late-' || c || '@example.invalid' from unnest(array['m','n','c','o','f','t','v']) c;
insert into public.profiles (id, username, timezone)
select pg_temp.uid(c), 'late_' || c, 'Europe/London' from unnest(array['m','n','c','o','f','t','v']) c;
insert into storage.objects (bucket_id, name)
select 'posts', pg_temp.uid(u)::text || '/' || n || '.jpg'
from unnest(array['m','n','c','o','f','t']) u, generate_series(1, 4) n;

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
-- The first post, moved five days into the past (as the table owner).
create function pg_temp.backdate(u text) returns void language plpgsql security definer as $$
begin
  -- posts keep their own created_at on an update; that trigger is stepped past here (works on
  -- the real server too, inside the rolled-back dry run).
  alter table public.posts disable trigger posts_set_post_date;
  update public.posts set created_at = now() - interval '5 days' where user_id = pg_temp.uid(u);
  alter table public.posts enable trigger posts_set_post_date;
end;
$$;
create function pg_temp.first_post(u text) returns void language plpgsql as $$
begin
  perform pg_temp.post(u, 1, 1);
  perform pg_temp.backdate(u);
end;
$$;
-- A tag on `u` from `tagger` whose deadline is `ends` from now (negative: it ran out).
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
create function pg_temp.late_rows(u text) returns int language plpgsql as $$
declare n int;
begin
  perform pg_temp.as_user(u);
  select count(*) into n from public.get_late_post();
  reset role;
  return n;
end;
$$;

-- 1. Sixty hours.
select is((select tag_window from public.app_config), interval '60 hours', 'a tag gives 60 hours');
select pg_temp.first_post('t');
reset role;
select pg_temp.tag('v', 't', interval '10 hours');
insert into public.follows (follower_id, following_id) values
  (pg_temp.uid('t'), pg_temp.uid('f')), (pg_temp.uid('f'), pg_temp.uid('t'));
select pg_temp.as_user('t');
select lives_ok($$select public.create_post(gen_random_uuid(), pg_temp.uid('t')::text || '/2.jpg',
  p_tagged_ids => array[pg_temp.uid('f')], p_invite_count => 2)$$, 't answers and tags f');
reset role;
select is((select expires_at - created_at from public.tag_challenges
           where tagger_id = pg_temp.uid('t') and tagged_id = pg_temp.uid('f')),
  interval '60 hours', 'a new tag runs out 60 hours after it starts');

-- 2. m missed a tag two days ago and has not posted since: one late post.
select pg_temp.first_post('m');
reset role;
select pg_temp.tag('v', 'm', interval '-4 days');
select pg_temp.tag('t', 'm', interval '-2 days');
select is(public.reactive_posting_open(pg_temp.uid('m')), true, 'a missed tag opens one late post');
select pg_temp.as_user('m');
select is((select count(*)::int from public.get_late_post()), 1, 'the app is told a late post is open');
select is((select missed_deadline from public.get_late_post()), now() - interval '2 days',
  'with the newest deadline missed');
select is((select tagger_username from public.get_late_post()), 'late_t', 'and whose tag that was');
reset role;
select throws_ok($$select pg_temp.post('m', 2, 0)$$, '22023', null, 'a late post still tags 3');
reset role;
select lives_ok($$select pg_temp.post('m', 2, 3)$$, 'the late post goes');
reset role;
select is(pg_temp.streak('m'), '1/1', 'the miss put the points back to 0; a late post earns a point (owner, 2026-11-11)');
select is((pg_temp.last_post('m')).earned_point, true, 'the post is marked as earning it');
select is((pg_temp.last_post('m')).late_deadline, now() - interval '2 days',
  'the post keeps the deadline it missed');
select is((public.feed_item(pg_temp.last_post('m'), pg_temp.uid('t'), false) ->> 'late_seconds')::int,
  172800, 'the feed says how late it was');
select is(public.feed_item(pg_temp.last_post('m'), pg_temp.uid('t'), true) -> 'late_seconds',
  'null'::jsonb, 'a locked post does not');
select is((select count(*)::int from public.tag_challenges
           where tagged_id = pg_temp.uid('m') and answered_at is not null), 0,
  'the missed tags stay missed');

-- 3. Then it goes back to waiting for a tag.
select is(public.reactive_posting_open(pg_temp.uid('m')), false, 'after the late post, posting is closed again');
select throws_ok($$select pg_temp.post('m', 3, 3)$$, 'P0001', 'reactive posting: not tagged',
  'a second late post is refused');
reset role;
select is(pg_temp.late_rows('m'), 0, 'and the app is told nothing is open');

-- 4. Never tagged, never missed: a stranger to this rule still waits.
select pg_temp.first_post('n');
reset role;
select is(public.reactive_posting_open(pg_temp.uid('n')), false, 'no missed tag, no late post');
select throws_ok($$select pg_temp.post('n', 2, 3)$$, 'P0001', 'reactive posting: not tagged',
  'someone with no missed tag is refused');
reset role;
select is(pg_temp.late_rows('n'), 0, 'and sees no late post');

-- 5. A tag that was cancelled (a block) is not a miss.
select pg_temp.first_post('c');
reset role;
select pg_temp.tag('t', 'c', interval '-2 days');
update public.tag_challenges set cancelled_at = now() where tagged_id = pg_temp.uid('c');
select is(public.reactive_posting_open(pg_temp.uid('c')), false, 'a cancelled tag opens nothing');

-- 6. A tag still open comes first: the post answers it on time and uses up the old miss.
select pg_temp.first_post('o');
reset role;
select pg_temp.tag('v', 'o', interval '-2 days');
select pg_temp.tag('t', 'o', interval '10 hours');
select lives_ok($$select pg_temp.post('o', 2, 3)$$, 'o answers the open tag');
reset role;
select is((pg_temp.last_post('o')).late_deadline, null, 'an answer in time is not late');
select is((pg_temp.last_post('o')).earned_point, true, 'and earns its point');
select is(public.feed_item(pg_temp.last_post('o'), pg_temp.uid('t'), false) -> 'late_seconds',
  'null'::jsonb, 'the feed says nothing about lateness');
select is(public.reactive_posting_open(pg_temp.uid('o')), false,
  'a miss from before your last post opens nothing');

-- 7. A first post is never late, even after a missed tag.
select pg_temp.tag('v', 'f', interval '-2 days');
select lives_ok($$select pg_temp.post('f', 1, 1)$$, 'f posts for the first time');
reset role;
select is((pg_temp.last_post('f')).late_deadline, null, 'a first post is not marked late');

-- 8. Who may call what.
select is(has_function_privilege('authenticated', 'public.late_post_deadline(uuid)', 'execute'), false,
  'the app cannot ask about someone else''s late post');
select is(has_function_privilege('anon', 'public.get_late_post()', 'execute'), false,
  'signed-out callers cannot read late posts');

select * from finish();
rollback;
