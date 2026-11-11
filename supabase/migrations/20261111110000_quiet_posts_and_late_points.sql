-- Quiet posts, and a point for late posts (owner, 2026-11-11: "I'm confirming it all… make it
-- they do get a point still").
-- 1. A quiet post: someone who has posted before, has no tag open and no late post open, and whose
--    last post was 3 days ago or more (app_config.quiet_post_after) may post once without a tag.
--    It tags the usual number of people and earns a point. After it they wait for a tag again (or
--    3 more quiet days). Without this, people nobody tags could never post again.
--    - last_posted: when each person last posted (a deleted post still counts). Server only.
--    - quiet_post_open(user): server only.
--    - reactive_posting_open: also open while quiet_post_open is true.
--    - get_quiet_post(): what the camera reads, for the signed-in person only.
-- 2. A late post (20261111100000) now earns a point too.
-- create_post is otherwise as 20261111100000_late_posts_and_60_hour_tags.
-- Test: supabase/tests/quiet_posts_test.sql
-- Undo: supabase/rollbacks/20261111110000_quiet_posts_and_late_points.rollback.sql

-- 1. Three days.
alter table public.app_config add column quiet_post_after interval not null default '3 days';

-- 2. When each person last posted, kept apart from posts so deleting one never reopens a quiet
--    post early. Server only: nobody reads it from the app.
create table public.last_posted (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  posted_at timestamptz not null
);
alter table public.last_posted enable row level security;
revoke all on public.last_posted from public, anon, authenticated;
insert into public.last_posted (user_id, posted_at)
select user_id, max(created_at) from public.posts group by user_id;

create or replace function public.remember_post_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set has_posted_before = true where id = new.user_id;
  insert into public.last_posted (user_id, posted_at) values (new.user_id, new.created_at)
  on conflict (user_id) do update
    set posted_at = greatest(public.last_posted.posted_at, excluded.posted_at);
  return new;
end;
$$;

-- 3. Posted before, nothing open to answer or post late for, and the last post 3 days old.
create function public.quiet_post_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select pr.has_posted_before from public.profiles pr where pr.id = p_user), false)
     and not exists (
           select 1 from public.tag_challenges c
           cross join public.app_config cfg
           where c.tagged_id = p_user
             and c.answered_at is null and c.cancelled_at is null and c.missed_at is null
             and c.expires_at >= now() - cfg.answer_grace
         )
     and public.late_post_deadline(p_user) is null
     and coalesce((select lp.posted_at from public.last_posted lp where lp.user_id = p_user),
                  '-infinity'::timestamptz)
         <= now() - (select cfg.quiet_post_after from public.app_config cfg);
$$;
revoke all on function public.quiet_post_open(uuid) from public, anon, authenticated;

-- 4. Posting is open for a first post, an open tag, one late post or one quiet post.
create or replace function public.reactive_posting_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not coalesce((select has_posted_before from public.profiles where id = p_user), false)
      or exists (
           select 1 from public.tag_challenges c
           cross join public.app_config cfg
           where c.tagged_id = p_user
             and c.answered_at is null and c.cancelled_at is null and c.missed_at is null
             and c.expires_at >= now() - cfg.answer_grace
         )
      or public.late_post_deadline(p_user) is not null
      or public.quiet_post_open(p_user);
$$;

-- 5. What the camera reads: one row when a quiet post is open (when the last post was). Only ever
--    about the caller.
create function public.get_quiet_post()
returns table (last_post_at timestamptz, server_now timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select (select lp.posted_at from public.last_posted lp where lp.user_id = auth.uid()), now()
  where public.quiet_post_open(auth.uid());
$$;
revoke all on function public.get_quiet_post() from public, anon;
grant execute on function public.get_quiet_post() to authenticated;

-- 6. create_post: late and quiet posts earn a point.
create or replace function public.create_post(
  p_client_id uuid,
  p_image_path text,
  p_pov_image_path text default null,
  p_caption text default null,
  p_tagged_ids uuid[] default '{}',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_invite_count int default 0,
  p_rear_media_type text default 'photo',
  p_front_media_type text default 'photo',
  p_slot_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_profile public.profiles;
  v_post public.posts;
  v_tags uuid[] := array(select distinct t from unnest(coalesce(p_tagged_ids, '{}')) t);
  v_slots uuid[] := array(select distinct s from unnest(coalesce(p_slot_ids, '{}')) s);
  v_invites int := greatest(coalesce(p_invite_count, 0), 0);
  v_available int;
  v_required int;
  v_max int;
  v_first_post boolean;
  v_answers boolean;
  v_late_deadline timestamptz;
  v_quiet boolean := false;
  v_point boolean;
  v_base text;
  v_has_coords boolean := p_latitude is not null and p_longitude is not null;
  v_rear_type text := coalesce(p_rear_media_type, 'photo');
  v_front_type text := coalesce(p_front_media_type, 'photo');
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_cfg from public.app_config;

  -- Every tag that ran out is marked missed now, not when the job runs: a tag of yours puts your
  -- streak back to 0 before this post counts, and your own expired tags no longer block
  -- re-tagging the same friend (their streaks reset too). It runs before this user's row is
  -- locked, so two people posting at once can never wait on each other.
  perform public.break_missed_streaks();

  -- Serialise everything this user does from here on (double taps, two devices).
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.is_banned then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- Idempotent retry: same client id → the post that was already made, same invite links.
  select * into v_post from public.posts where client_id = p_client_id and user_id = v_uid;
  if found then
    return jsonb_build_object(
      'post', to_jsonb(v_post),
      'streak', jsonb_build_object(
        'streak_current', v_profile.streak_current,
        'streak_highest', v_profile.streak_highest),
      'answered', public.answered_by_post(v_post.id),
      'invites', public.post_invites(v_post.id),
      'slots', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.get_tag_slots(v_post.id) s),
      'replayed', true
    );
  end if;

  -- Reactive posting: you post when someone has tagged you (your first post is free).
  if not public.reactive_posting_open(v_uid) then
    raise exception 'reactive posting: not tagged' using errcode = 'P0001';
  end if;

  if p_image_path is null
     or split_part(p_image_path, '/', 1) <> v_uid::text
     or not exists (select 1 from storage.objects where bucket_id = 'posts' and name = p_image_path)
     or (p_pov_image_path is not null and (
           split_part(p_pov_image_path, '/', 1) <> v_uid::text
           or not exists (select 1 from storage.objects where bucket_id = 'posts' and name = p_pov_image_path)))
  then
    raise exception 'photo not found' using errcode = '22023';
  end if;

  -- Each shot is a photo or a video, and its file says the same: a video is a .mov or .mp4, a
  -- photo is not. A front video needs a front file.
  if v_rear_type not in ('photo', 'video')
     or v_front_type not in ('photo', 'video')
     or (v_front_type = 'video' and p_pov_image_path is null)
     or ((p_image_path ~* '\.(mov|mp4)$') <> (v_rear_type = 'video'))
     or (p_pov_image_path is not null
         and (p_pov_image_path ~* '\.(mov|mp4)$') <> (v_front_type = 'video'))
  then
    raise exception 'unsupported media' using errcode = '22023';
  end if;

  -- Every slot is yours, not posted with yet, and still open (not taken back, declined or run out).
  if (select count(*) from public.tag_challenges c
      cross join public.app_config cfg
      where c.id = any(v_slots) and c.tagger_id = v_uid and c.post_id is null
        and c.expires_at is null
        and c.cancelled_at is null and c.answered_at is null and c.missed_at is null
        and not (c.requested_at is not null and c.accepted_at is null
                 and c.requested_at + cfg.invite_ttl < now())
        and not exists (select 1 from public.invites i
                        where i.challenge_id = c.id and i.claimed_at is null and i.expires_at < now())
     ) <> cardinality(v_slots) then
    raise exception 'that invite is no longer open' using errcode = '22023';
  end if;
  select count(*) into v_available from public.taggable_friends(v_uid) where not has_open_tag;
  -- Your first ever post (`has_posted_before` is set by the posts trigger after the insert below),
  -- and whether this post answers a mate's tag that is still open.
  v_first_post := not coalesce(v_profile.has_posted_before, false);
  v_answers := exists (
    select 1 from public.tag_challenges c
    where c.tagged_id = v_uid
      and c.answered_at is null and c.cancelled_at is null and c.missed_at is null
      and c.expires_at >= now() - v_cfg.answer_grace
  );
  -- A late post (2026-11-11): not a first post, no open tag to answer, and a tag of yours ran out
  -- since your last post. It keeps the deadline it missed. Otherwise a quiet post: 3 days since
  -- your last post with nothing to answer.
  if not v_first_post and not v_answers then
    v_late_deadline := public.late_post_deadline(v_uid);
    v_quiet := v_late_deadline is null and public.quiet_post_open(v_uid);
  end if;
  -- The first post tags exactly first_post_tags (2026-10-09); at 0 it may tag nobody, up to
  -- tag_count (the 2026-10-08 rule). Answers tag tag_count. Once invite links are switched on, an
  -- empty slot can always be filled by an invite, so every post carries the full count. Until then,
  -- having too few friends still excuses the difference.
  v_required := case
    when not v_cfg.tags_required then 0
    when v_first_post and v_cfg.invite_links_enabled then v_cfg.first_post_tags
    when v_first_post then least(v_cfg.first_post_tags, v_available)
    when v_cfg.invite_links_enabled then v_cfg.tag_count
    else least(v_cfg.tag_count, v_available)
  end;
  v_max := case
    when v_first_post and v_cfg.tags_required and v_cfg.first_post_tags > 0 then v_cfg.first_post_tags
    else greatest(v_cfg.tag_count, 1)
  end;
  if cardinality(v_tags) + v_invites + cardinality(v_slots) < v_required
     or cardinality(v_tags) + v_invites + cardinality(v_slots) > v_max then
    raise exception 'tag or invite % people', v_required
      using errcode = '22023',
            detail = json_build_object('required', v_required, 'max', v_max)::text;
  end if;
  -- Existing friends and people not on Mahi are equal choices. A waiting invite may fill any slot;
  -- nobody needs to unfollow a friend to make the invite option available. Someone who takes tags
  -- from everyone is tagged straight away too (Controls, 2026-10-08).
  if exists (
    select 1 from unnest(v_tags) t(id)
    where t.id not in (select f.id from public.taggable_friends(v_uid) f where not f.has_open_tag)
      and not (
        t.id <> v_uid
        and exists (select 1 from public.profiles pr
                    where pr.id = t.id and not pr.is_banned and pr.tag_permission = 'everyone')
        and not exists (
          select 1 from public.user_blocks b
          where (b.blocker_id = v_uid and b.blocked_id = t.id)
             or (b.blocker_id = t.id and b.blocked_id = v_uid))
        and not exists (
          select 1 from public.tag_challenges c
          where c.tagger_id = v_uid and c.tagged_id = t.id
            and c.answered_at is null and c.cancelled_at is null and c.missed_at is null)
      )
  ) then
    raise exception 'cannot tag that person' using errcode = '22023';
  end if;

  -- Mahi points: +1 for your first ever post (Maximus, 2026-10-07), a post that answers at least
  -- one tag, a late post or a quiet post (owner, 2026-11-11); one point however many tags it
  -- answers. `has_posted_before` is still false here for a first post: the posts trigger sets it
  -- after the insert below.
  v_point := v_first_post or v_answers or v_late_deadline is not null or v_quiet;
  if v_point then
    update public.profiles
    set streak_current = streak_current + 1,
        streak_highest = greatest(streak_highest, streak_current + 1)
    where id = v_uid
    returning * into v_profile;
  end if;

  v_base := v_cfg.storage_public_url || '/posts/';
  insert into public.posts (
    user_id, client_id, image_url, pov_image_url, image_path, pov_image_path,
    rear_media_type, front_media_type,
    caption, streak_day, latitude, longitude, earned_point, late_deadline
  )
  values (
    v_uid, p_client_id, v_base || p_image_path,
    case when p_pov_image_path is not null then v_base || p_pov_image_path end,
    p_image_path, p_pov_image_path,
    v_rear_type, v_front_type,
    nullif(btrim(p_caption), ''),
    v_profile.streak_current,
    case when v_has_coords then p_latitude end,
    case when v_has_coords then p_longitude end,
    v_point,
    v_late_deadline
  )
  returning * into v_post;
  -- (answer_tags_on_post has now answered this user's open tags)

  -- Each tag's reminders and feed-lock pushes are queued by the queue_tag_pushes trigger. In id
  -- order, so two posts tagging the same friends at once queue for them in the same order.
  insert into public.tag_challenges (post_id, tagger_id, tagged_id, expires_at, started_at)
  select v_post.id, v_uid, t, now() + v_cfg.tag_window, now() from unnest(v_tags) t order by t;

  -- Tag bubbles; notify_on_tag turns each into a notification and its deadline push.
  insert into public.post_tags (post_id, user_id) select v_post.id, unnest(v_tags);

  -- The slots go on the post. One whose person already joined or accepted starts now.
  update public.tag_challenges set post_id = v_post.id where id = any(v_slots);
  perform public.start_tag(s) from unnest(v_slots) s order by s;
  -- Slots made but not posted with are dropped (their links still make friends, without a tag).
  update public.tag_challenges
  set cancelled_at = now()
  where tagger_id = v_uid and post_id is null and expires_at is null
    and cancelled_at is null and answered_at is null and missed_at is null;

  -- Slots filled by an invite: a challenge with nobody in it yet, and a link each (older apps).
  if v_invites > 0 then
    with made as (
      insert into public.tag_challenges (post_id, tagger_id)
      select v_post.id, v_uid from generate_series(1, v_invites)
      returning id
    )
    insert into public.invites (token, code, inviter_id, challenge_id, expires_at)
    select encode(extensions.gen_random_bytes(16), 'hex'), public.new_invite_code(), v_uid, made.id,
           now() + v_cfg.invite_ttl
    from made;
  end if;

  return jsonb_build_object(
    'post', to_jsonb(v_post),
    'streak', jsonb_build_object(
      'streak_current', v_profile.streak_current,
      'streak_highest', v_profile.streak_highest),
    'answered', public.answered_by_post(v_post.id),
    'invites', public.post_invites(v_post.id),
    'slots', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.get_tag_slots(v_post.id) s),
    'replayed', false
  );
end;
$$;

notify pgrst, 'reload schema';
