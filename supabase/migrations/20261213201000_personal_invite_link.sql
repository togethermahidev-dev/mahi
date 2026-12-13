-- One personal invite link that works for a whole group chat (owner, 2026-12-13: the setup's share
-- screen and the Mahi card hand out one link, and it stopped working after the first person).
-- Before: every link was single-use; the second friend from the same chat was told "That invite
-- has already been used."
-- After:
-- * get_personal_invite(): your own reusable link (invites.reusable), made once and handed back
--   each time. It has no tag behind it and never runs out by time; it takes up to
--   app_config.personal_invite_max_claims people (50), then the next call makes a fresh one.
-- * claim_invite: a reusable link records each person in invite_claims instead of claimed_by.
--   The same rules as a general invite: new accounts only, never your own, never across a block,
--   a banned inviter's link is dead, and from a private account the claimer's follow is a request
--   (the follow, privacy and invite rules); otherwise both follow each other. The same
--   person claiming again gets the same answer. Past the cap: 'that invite has been used by too
--   many people'.
-- * get_invite_preview: a reusable link stays open until it is full or cancelled.
-- * It never counts towards max_open_invites, is never listed in "Your invites", and is never
--   discarded as unsent.
-- Test: supabase/tests/personal_invite_link_test.sql
-- Undo: supabase/rollbacks/20261213201000_personal_invite_link.rollback.sql

-- 1. Settings and the link's kind.
alter table public.app_config
  add column personal_invite_max_claims int not null default 50
    constraint app_config_personal_invite_max_claims_positive check (personal_invite_max_claims > 0);
alter table public.invites add column reusable boolean not null default false;
create index invites_reusable_idx on public.invites (inviter_id) where reusable;

-- 2. Who joined from a reusable link.
create table public.invite_claims (
  token text not null references public.invites(token) on delete cascade,
  claimed_by uuid not null references public.profiles(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (token, claimed_by)
);
create index invite_claims_claimed_by_idx on public.invite_claims (claimed_by);
alter table public.invite_claims enable row level security;
revoke all on public.invite_claims from anon, authenticated;

-- 3. Your personal link: the open one, else a new one.
create function public.get_personal_invite()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_inv public.invites;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_cfg from public.app_config;
  -- Serialise with this user's other calls, so two screens opening at once share one link.
  perform 1 from public.profiles where id = v_uid and not is_banned for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not v_cfg.invite_links_enabled then
    raise exception 'invite links are off' using errcode = '22023';
  end if;

  select i.* into v_inv from public.invites i
  where i.inviter_id = v_uid and i.reusable and i.cancelled_at is null
    and (select count(*) from public.invite_claims c where c.token = i.token)
        < v_cfg.personal_invite_max_claims
  order by i.created_at desc
  limit 1;
  if not found then
    insert into public.invites (token, code, inviter_id, challenge_id, expires_at, reusable)
    values (encode(extensions.gen_random_bytes(16), 'hex'), public.new_invite_code(), v_uid,
            null, 'infinity', true)
    returning * into v_inv;
  end if;

  return jsonb_build_object(
    'token', v_inv.token,
    'code', v_inv.code,
    'url', v_cfg.invite_base_url || v_inv.token);
end;
$$;
revoke execute on function public.get_personal_invite() from public, anon, authenticated;
grant execute on function public.get_personal_invite() to authenticated;

-- 4. Joining (20261008180000_prebuild_hardening's body, plus the reusable branch).
create or replace function public.claim_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_inv public.invites;
  v_c public.tag_challenges;
  v_me public.profiles;
  v_inviter public.profiles;
  v_follow text;
  v_key text;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_cfg from public.app_config;
  select * into v_me from public.profiles where id = v_uid;
  if not found or v_me.is_banned then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_key := public.invite_code_limit(p_token);
  -- Locked: claims on one link go one at a time, so the cap and single use both hold.
  select * into v_inv from public.invites
  where token = p_token or lower(code) = lower(btrim(coalesce(p_token, '')))
  for update;
  if not found then
    -- An unknown code answers null, not an error: an error would roll the counted miss back.
    if v_key is not null then
      insert into public.auth_rate_limits (ip, action) values (v_key, 'invite_code_miss');
      return null;
    end if;
    raise exception 'that invite is not valid' using errcode = '22023';
  end if;

  -- The same person claiming again gets the same answer, not a second tag.
  if v_inv.claimed_by = v_uid
     or (v_inv.reusable and exists (select 1 from public.invite_claims c
                                    where c.token = v_inv.token and c.claimed_by = v_uid)) then
    return public.invite_result(v_inv) || jsonb_build_object('claimed', true, 'follow_status', case
      when exists (select 1 from public.follows f
                   where f.follower_id = v_uid and f.following_id = v_inv.inviter_id) then 'following'
      when exists (select 1 from public.follow_requests r
                   where r.requester_id = v_uid and r.target_id = v_inv.inviter_id) then 'requested'
      else 'none' end);
  end if;
  if v_inv.claimed_at is not null then
    raise exception 'that invite has been used' using errcode = '22023';
  end if;
  if v_inv.reusable and (select count(*) from public.invite_claims c where c.token = v_inv.token)
                        >= v_cfg.personal_invite_max_claims then
    raise exception 'that invite has been used by too many people' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() or v_inv.cancelled_at is not null then
    raise exception 'that invite has expired' using errcode = '22023';
  end if;
  if v_inv.inviter_id = v_uid then
    raise exception 'that invite is your own' using errcode = '22023';
  end if;
  -- An invite is for someone new; an older account can't farm tags or follows with one.
  if v_me.created_at < now() - interval '24 hours' then
    raise exception 'invites are for new accounts' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = v_uid and b.blocked_id = v_inv.inviter_id)
       or (b.blocker_id = v_inv.inviter_id and b.blocked_id = v_uid)
  ) then
    raise exception 'that invite is not valid' using errcode = '22023';
  end if;

  -- Shared lock: the inviter going public or private waits for this claim.
  select * into v_inviter from public.profiles where id = v_inv.inviter_id and not is_banned for share;
  if not found then
    raise exception 'that invite is not valid' using errcode = '22023';
  end if;

  if v_inv.reusable then
    insert into public.invite_claims (token, claimed_by) values (v_inv.token, v_uid);
  else
    -- The row is locked, so two people racing the same link: one wins here, the other saw
    -- claimed_at above or waits and then sees it.
    update public.invites set claimed_by = v_uid, claimed_at = now()
    where token = v_inv.token
    returning * into v_inv;
  end if;

  if v_inv.challenge_id is null and v_inv.post_id is null and v_inviter.is_private
     and not exists (select 1 from public.follows f
                     where f.follower_id = v_uid and f.following_id = v_inv.inviter_id) then
    insert into public.follows (follower_id, following_id)
    values (v_inv.inviter_id, v_uid)
    on conflict do nothing;
    insert into public.follow_requests (requester_id, target_id)
    values (v_uid, v_inv.inviter_id)
    on conflict on constraint follow_requests_pair do nothing;
    v_follow := 'requested';
  else
    -- Friends both ways, so they can tag each other from here on.
    insert into public.follows (follower_id, following_id)
    values (v_uid, v_inv.inviter_id), (v_inv.inviter_id, v_uid)
    on conflict do nothing;
    delete from public.follow_requests r
    where (r.requester_id = v_uid and r.target_id = v_inv.inviter_id)
       or (r.requester_id = v_inv.inviter_id and r.target_id = v_uid);
    perform public.clear_follow_request_notice(v_uid, v_inv.inviter_id);
    perform public.clear_follow_request_notice(v_inv.inviter_id, v_uid);
    v_follow := 'following';
  end if;

  -- The slot gets its person. A slot taken back or dropped stays that way: friends, no tag.
  update public.tag_challenges
  set tagged_id = v_uid
  where id = v_inv.challenge_id
    and tagged_id is null and cancelled_at is null and answered_at is null
  returning * into v_c;
  if found then
    perform public.start_tag(v_c.id);
  end if;

  insert into public.notifications (user_id, actor_id, type, post_id, challenge_id, follow_request)
  values (v_inv.inviter_id, v_uid, 'invite_joined', v_c.post_id, v_c.id, v_follow = 'requested');

  return public.invite_result(v_inv) || jsonb_build_object('claimed', true, 'follow_status', v_follow);
end;
$$;

-- 5. The invite page: a reusable link stays open until it is full or cancelled.
create or replace function public.get_invite_preview(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_key text := public.invite_code_limit(p_token);
  v_preview jsonb;
begin
  select jsonb_build_object(
    'username', p.username,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'open', i.claimed_at is null and i.expires_at > now() and i.cancelled_at is null
            and (not i.reusable
                 or (select count(*) from public.invite_claims ic where ic.token = i.token)
                    < cfg.personal_invite_max_claims),
    'tag', c.id is not null and c.cancelled_at is null,
    'follow_request', i.challenge_id is null and i.post_id is null and p.is_private)
  into v_preview
  from public.invites i
  cross join public.app_config cfg
  join public.profiles p on p.id = i.inviter_id and not p.is_banned
  left join public.tag_challenges c on c.id = i.challenge_id
  where i.token = p_token or lower(i.code) = lower(btrim(coalesce(p_token, '')));
  if v_preview is null and v_key is not null then
    insert into public.auth_rate_limits (ip, action) values (v_key, 'invite_code_miss');
  end if;
  return v_preview;
end;
$$;

-- 6. Open invites (20261007210000_my_invites' body): a reusable link never counts.
create or replace function public.open_invite_count(p_user uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select (select count(*) from public.tag_challenges
          where tagger_id = p_user and expires_at is null
            and cancelled_at is null and answered_at is null and missed_at is null)::int
       + (select count(*) from public.invites i
          where i.inviter_id = p_user and not i.reusable
            and i.claimed_at is null and i.cancelled_at is null and i.expires_at > now()
            and (i.challenge_id is null
                 or (i.send_count > 1 and not exists (
                       select 1 from public.tag_challenges c
                       where c.id = i.challenge_id and c.expires_at is null
                         and c.cancelled_at is null and c.answered_at is null
                         and c.missed_at is null))))::int;
$$;

-- 7. "Your invites" (20261007290000_invite_sent_to's body): the personal link is not listed.
create or replace function public.invite_rows(p_user uuid, p_token text default null)
returns table (
  token text, code text, url text, kind text, status text,
  created_at timestamptz, expires_at timestamptz, last_sent_at timestamptz, send_count int,
  joined jsonb, can_resend boolean, resend_at timestamptz, server_now timestamptz,
  sent_via text, sent_to_name text, sent_to_phone text, post_id uuid, post_created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select i.token, i.code, cfg.invite_base_url || i.token,
         case when i.challenge_id is null then 'mate' else 'tag' end,
         s.status,
         i.created_at, i.expires_at, i.last_sent_at, i.send_count,
         case when i.claimed_at is not null and p.id is not null then
           jsonb_build_object('id', p.id, 'username', p.username,
                              'display_name', p.display_name, 'avatar_url', p.avatar_url) end,
         s.status in ('waiting', 'expired') and i.send_count <= cfg.max_resends
           and i.last_sent_at + cfg.resend_after <= now(),
         case when s.status in ('waiting', 'expired') and i.send_count <= cfg.max_resends
              then i.last_sent_at + cfg.resend_after end,
         now(),
         i.sent_via, i.sent_to_name, i.sent_to_phone,
         po.id, po.created_at
  from public.invites i
  cross join public.app_config cfg
  cross join lateral (
    select case when i.claimed_at is not null then 'joined'
                when i.cancelled_at is not null then 'cancelled'
                when i.expires_at <= now() then 'expired'
                else 'waiting' end as status
  ) s
  left join public.profiles p on p.id = i.claimed_by
  left join public.tag_challenges c on c.id = i.challenge_id
  left join public.posts po on po.id = coalesce(i.post_id, c.post_id)
  where i.inviter_id = p_user and not i.reusable
    and (case when p_token is null
              then greatest(i.created_at, i.last_sent_at) >= now() - interval '30 days'
              else i.token = p_token end)
  order by i.created_at desc, i.token;
$$;

-- 8. Taking back an unsent link (20261007295000_discard_unsent_invite's body): never the personal one.
create or replace function public.discard_unsent_invite(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.invites
  where token = p_token
    and inviter_id = v_uid
    and challenge_id is null
    and sent_via is null
    and claimed_at is null
    and cancelled_at is null
    and not reusable;
  return found;
end;
$$;

notify pgrst, 'reload schema';

