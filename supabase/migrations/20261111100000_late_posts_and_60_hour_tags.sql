-- Late posts and the 60-hour tag (owner, 2026-11-11, from people using Mahi).
-- 1. A tag gives 60 hours instead of 48 (app_config.tag_window): tagged at 7am on Monday, an
--    evening workout on Wednesday still counts. Tags already running keep the deadline they were
--    given; every new tag gets 60 hours.
-- 2. A late post: someone whose tag ran out, and who has not posted since, may post once more.
--    It tags the usual number of people, earns no point (the miss already put the points back to
--    0) and keeps the deadline it missed (posts.late_deadline; the feed sends late_seconds, so the
--    post can say "Posted 2 days late"). After it they wait for a tag again. Without this, people
--    who missed a tag could never post unless somebody tagged them again.
--    - late_post_deadline(user): the newest deadline missed since their last post; null if none.
--      Server only.
--    - reactive_posting_open: also open while late_post_deadline is set.
--    - get_late_post(): what the camera reads, for the signed-in person only.
--    - create_post and feed_item: otherwise as 20261009100000_first_post_tag_and_post_points.
-- Test: supabase/tests/late_posts_test.sql
-- Undo: supabase/rollbacks/20261111100000_late_posts_and_60_hour_tags.rollback.sql

-- 1. Sixty hours.
alter table public.app_config alter column tag_window set default '60 hours';
update public.app_config set tag_window = '60 hours';

-- 2. The deadline a late post missed; null for every post made in time.
alter table public.posts add column late_deadline timestamptz;

-- 3. The newest deadline this person missed since their last post. A cancelled tag is not a miss,
--    and someone who has never posted has a first post instead.
create function public.late_post_deadline(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select max(c.expires_at)
  from public.tag_challenges c
  cross join public.app_config cfg
  where c.tagged_id = p_user
    and c.answered_at is null and c.cancelled_at is null
    and c.expires_at < now() - cfg.answer_grace
    and c.expires_at > coalesce(
          (select max(po.created_at) from public.posts po where po.user_id = p_user),
          '-infinity'::timestamptz)
    and coalesce((select pr.has_posted_before from public.profiles pr where pr.id = p_user), false);
$$;
revoke all on function public.late_post_deadline(uuid) from public, anon, authenticated;

-- 4. Posting is open for a first post, an open tag, or one late post.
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
      or public.late_post_deadline(p_user) is not null;
$$;

-- 5. What the camera reads: the deadline missed and whose tag it was. No row when no late post
--    is open. Only ever about the caller.
create function public.get_late_post()
returns table (missed_deadline timestamptz, tagger_username text, server_now timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.expires_at, t.username, now()
  from public.tag_challenges c
  join public.profiles t on t.id = c.tagger_id
  where c.tagged_id = auth.uid()
    and c.answered_at is null and c.cancelled_at is null
    and c.expires_at = public.late_post_deadline(auth.uid())
  order by c.created_at, c.id
  limit 1;
$$;
revoke all on function public.get_late_post() from public, anon;
grant execute on function public.get_late_post() to authenticated;

-- 6. create_post: a late post keeps the deadline it missed.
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
  -- since your last post. It keeps the deadline it missed and earns no point.
  if not v_first_post and not v_answers then
    v_late_deadline := public.late_post_deadline(v_uid);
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

  -- Mahi points: +1 for your first ever post (Maximus, 2026-10-07), or for a post that answers
  -- at least one tag; one point either way, however many tags it answers. `has_posted_before`
  -- is still false here for a first post: the posts trigger sets it after the insert below.
  if v_first_post or v_answers then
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
    v_first_post or v_answers,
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

-- 7. feed_item: how late a post was, in seconds (null in time, and on a locked post).
create or replace function public.feed_item(p public.posts, p_viewer uuid, p_hide boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'user_id', p.user_id,
    'created_at', p.created_at,
    'post_date', p.post_date,
    'streak_day', p.streak_day,
    'locked', p_hide,
    'image_path', case when p_hide then null else p.image_path end,
    'pov_image_path', case when p_hide then null else p.pov_image_path end,
    'rear_media_type', case when p_hide then null else p.rear_media_type end,
    'front_media_type', case when p_hide then null else p.front_media_type end,
    'caption', case when p_hide then null else p.caption end,
    'latitude', case when p_hide then null else p.latitude end,
    'longitude', case when p_hide then null else p.longitude end,
    'like_count', (select count(*) from public.post_likes l where l.post_id = p.id),
    'comment_count', (select count(*) from public.post_comments c
                      where c.post_id = p.id and c.removed_at is null),
    'liked_by_me', exists (
      select 1 from public.post_likes l where l.post_id = p.id and l.user_id = p_viewer
    ),
    'tagged_users', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', tp.id, 'username', tp.username,
               'display_name', tp.display_name, 'avatar_url', tp.avatar_url
             ) order by tp.username)
      from public.post_tags pt
      join public.profiles tp on tp.id = pt.user_id
      where pt.post_id = p.id
    ), '[]'::jsonb),
    'response', (
      select jsonb_build_object(
               'tagger_username', t.username,
               'seconds', extract(epoch from c.answered_at - c.created_at)::int)
      from public.tag_challenges c
      join public.profiles t on t.id = c.tagger_id
      where c.answered_post_id = p.id
      order by c.created_at
      limit 1
    ),
    'answered', (
      select jsonb_build_object(
               'tagger_username', t.username,
               'seconds_taken',
                 greatest(0, extract(epoch from coalesce(c.answered_at, p.created_at) - c.created_at))::int,
               'seconds_to_spare',
                 greatest(0, extract(epoch from c.expires_at - coalesce(c.answered_at, p.created_at)))::int)
      from public.tag_challenges c
      join public.profiles t on t.id = c.tagger_id
      where c.answered_post_id = p.id
      order by c.created_at
      limit 1
    ),
    'answered_taggers', case when p_hide then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('user_id', t.id, 'username', t.username)
                       order by c.created_at, c.id)
      from public.tag_challenges c
      join public.profiles t on t.id = c.tagger_id
      where c.answered_post_id = p.id and not t.is_banned
    ), '[]'::jsonb) end,
    'pending_invites', case when p_hide then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('initials', public.name_initials(i.sent_to_name))
                       order by c.created_at, c.id)
      from public.tag_challenges c
      join public.invites i on i.challenge_id = c.id
      where c.post_id = p.id and c.tagged_id is null and c.cancelled_at is null
        and i.claimed_at is null and i.cancelled_at is null and i.expires_at > now()
    ), '[]'::jsonb) end,
    'late_seconds', case when p_hide or p.late_deadline is null then null
                         else greatest(0, extract(epoch from p.created_at - p.late_deadline))::int end,
    'first_post', not exists (
      select 1 from public.posts e
      where e.user_id = p.user_id
        and (e.created_at, e.id) < (p.created_at, p.id)
    ),
    'profile', (
      select jsonb_build_object(
               'id', pr.id, 'username', pr.username,
               'display_name', pr.display_name, 'avatar_url', pr.avatar_url,
               'points', pr.streak_current)
      from public.profiles pr
      where pr.id = p.user_id
    )
  );
$$;

notify pgrst, 'reload schema';
