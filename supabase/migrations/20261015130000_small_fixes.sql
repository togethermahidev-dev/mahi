-- The smaller findings of the security review (2026-10-15). Each is otherwise as live.
-- 1. Usernames: a new account's username is 3 to 30 lower-case letters, numbers, dots or
--    underscores, and not one of the names kept for Mahi itself (username_available says so
--    too); a username can't differ from another only by capitals. Names (display, first, last) lose invisible and direction-changing
--    characters, are kept to 50 characters, and a display name can't say "Mahi" on its own
--    (pushes show it). Existing rows are left as they are until they next change.
-- 2. A private account takes tags from people who aren't its followers as requests: "Everyone"
--    with Private on reads as "Approve", so a stranger's tag can't open the next post.
-- 3. Live updates: a reaction no longer travels on its own table (a removal reached every
--    listener with who and which message); the message itself carries reactions_changed_at, and
--    message updates reach only the two people in the chat. Whether a request was declined
--    (conversations.declined_at) is no longer readable by either person; the server still uses it.
-- 4. get_suggested_follows: at most 50 a page, at most 1000 deep.
-- 5. A new post's caption is 200 characters at most, the same as an edit.
-- 6. The Slack message for a deleted account breaks up any bare domain or email in the person's
--    words too, not only web addresses.
-- Test: supabase/tests/small_fixes_test.sql
-- Undo: supabase/rollbacks/20261015130000_small_fixes.rollback.sql

-- 1. Usernames and names.
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

-- Names kept for Mahi itself: the one list, read by the profile rules and username_available.
create function public.username_reserved(p_username text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select lower(btrim(coalesce(p_username, ''))) in (
    'mahi', 'mahiapp', 'mahi_app', 'mahiteam', 'mahi_team', 'mahi.team', 'teammahi', 'team_mahi',
    'mahi_official', 'mahiofficial', 'mahi_support', 'admin', 'administrator', 'support', 'staff',
    'moderator', 'official', 'help', 'security', 'system');
$$;

-- The profile rules run as the person signing up, so they may read the list (it is no secret).
revoke execute on function public.username_reserved(text) from public, anon;
grant execute on function public.username_reserved(text) to authenticated;

-- A username that's kept, or taken with other capitals, isn't available (otherwise as
-- 20261008160000 / live).
create or replace function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(lower(trim(p_username)), '') is not null
     and not public.username_reserved(p_username)
     and not exists (
       select 1 from public.profiles where lower(username) = lower(trim(p_username))
     );
$$;

create function public.clean_profile_names()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- Zero-width, soft hyphen, direction marks and overrides, word joiners, byte-order mark.
  v_invisible constant text := '[' || U&'\00AD\200B-\200F\202A-\202E\2060-\2069\FEFF' || ']';
begin
  if tg_op = 'INSERT' then
    new.username := lower(btrim(new.username));
    if new.username !~ '^[a-z0-9._]{3,30}$' then
      raise exception 'a username is 3 to 30 letters, numbers, dots or underscores'
        using errcode = '22023';
    end if;
    if public.username_reserved(new.username) then
      raise exception 'that username is taken' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' or new.display_name is distinct from old.display_name then
    new.display_name := nullif(left(btrim(regexp_replace(new.display_name, v_invisible, '', 'g')), 50), '');
    if new.display_name ~* '(^|[^[:alnum:]])mahi($|[^[:alnum:]])' then
      raise exception 'that name is kept for Mahi itself' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'INSERT' or new.first_name is distinct from old.first_name then
    new.first_name := nullif(left(btrim(regexp_replace(new.first_name, v_invisible, '', 'g')), 50), '');
  end if;
  if tg_op = 'INSERT' or new.last_name is distinct from old.last_name then
    new.last_name := nullif(left(btrim(regexp_replace(new.last_name, v_invisible, '', 'g')), 50), '');
  end if;
  return new;
end;
$$;

revoke execute on function public.clean_profile_names() from public, anon, authenticated;

create trigger clean_profile_names
  before insert or update of display_name, first_name, last_name on public.profiles
  for each row execute function public.clean_profile_names();

-- 2. Private accounts take a stranger's tag as a request.
create function public.private_tags_need_approval()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_private and new.tag_permission = 'everyone' then
    new.tag_permission := 'approve';
  end if;
  return new;
end;
$$;

revoke execute on function public.private_tags_need_approval() from public, anon, authenticated;

create trigger private_tags_need_approval
  before insert or update of is_private, tag_permission on public.profiles
  for each row execute function public.private_tags_need_approval();

update public.profiles set tag_permission = 'approve'
where is_private and tag_permission = 'everyone';

-- 3. Live updates.
alter table public.messages add column reactions_changed_at timestamptz;

create function public.mark_message_reactions_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.messages set reactions_changed_at = clock_timestamp()
  where id = coalesce(new.message_id, old.message_id);
  return null;
end;
$$;

revoke execute on function public.mark_message_reactions_changed() from public, anon, authenticated;

create trigger mark_message_reactions_changed
  after insert or update or delete on public.message_reactions
  for each row execute function public.mark_message_reactions_changed();

alter publication supabase_realtime drop table public.message_reactions;

revoke select on public.conversations from authenticated;
do $grant$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'conversations' and column_name <> 'declined_at';
  execute format('grant select (%s) on public.conversations to authenticated', v_cols);
end
$grant$;

-- 4. Suggestions: a page is at most 50, and no deeper than 1000.
create or replace function public.get_suggested_follows(
  p_current_user_id uuid,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  mutual_count bigint,
  is_private boolean,
  requested boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_follow_count int;
begin
  -- The caller's suggestions only; the parameter stays for the apps that pass it.
  p_current_user_id := auth.uid();
  if p_current_user_id is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  select count(*)::int
  into v_follow_count
  from public.follows
  where follower_id = p_current_user_id;

  if v_follow_count >= 3 then
    return query
    select
      pr.id,
      pr.username,
      pr.display_name,
      pr.avatar_url,
      count(distinct f1.following_id)::bigint as mutual_count,
      pr.is_private,
      false
    from public.follows f1
    join public.follows f2
      on f2.follower_id = f1.following_id
    join public.profiles pr
      on pr.id = f2.following_id
    where
      f1.follower_id = p_current_user_id
      and f2.following_id <> p_current_user_id
      and not pr.is_banned
      -- Only follows the caller may see count (the follows rule: both people's lists open), so a
      -- closed list never shows up as a number or a suggestion.
      and public.can_see_follow_lists(f1.following_id)
      and public.can_see_follow_lists(f2.following_id)
      and not exists (
        select 1 from public.follows af
        where af.follower_id = p_current_user_id
          and af.following_id = f2.following_id
      )
      and not exists (
        select 1 from public.follow_requests fr
        where fr.requester_id = p_current_user_id
          and fr.target_id = f2.following_id
      )
      and not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = p_current_user_id
          and ub.blocked_id = f2.following_id
      )
      and not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = f2.following_id
          and ub.blocked_id = p_current_user_id
      )
    group by pr.id, pr.username, pr.display_name, pr.avatar_url, pr.is_private
    order by mutual_count desc, pr.id asc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    offset least(greatest(coalesce(p_offset, 0), 0), 1000);

  else
    return query
    select
      pr.id,
      pr.username,
      pr.display_name,
      pr.avatar_url,
      count(fol.follower_id)::bigint as mutual_count,
      pr.is_private,
      false
    from public.profiles pr
    left join public.follows fol
      on fol.following_id = pr.id
      -- Only followers the caller may see count.
      and public.can_see_follow_lists(fol.follower_id)
      and public.can_see_follow_lists(pr.id)
    where
      pr.id <> p_current_user_id
      and not pr.is_banned
      and not exists (
        select 1 from public.follows af
        where af.follower_id = p_current_user_id
          and af.following_id = pr.id
      )
      and not exists (
        select 1 from public.follow_requests fr
        where fr.requester_id = p_current_user_id
          and fr.target_id = pr.id
      )
      and not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = p_current_user_id
          and ub.blocked_id = pr.id
      )
      and not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = pr.id
          and ub.blocked_id = p_current_user_id
      )
    group by pr.id, pr.username, pr.display_name, pr.avatar_url, pr.is_private
    order by mutual_count desc, pr.id asc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    offset least(greatest(coalesce(p_offset, 0), 0), 1000);
  end if;
end;
$$;

-- 5. A new post's caption is 200 characters at most.
create function public.limit_new_caption()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if char_length(coalesce(new.caption, '')) > 200 then
    raise exception 'a caption is 200 characters at most' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.limit_new_caption() from public, anon, authenticated;

create trigger limit_new_caption
  before insert on public.posts
  for each row execute function public.limit_new_caption();

-- 6. Slack text.
create or replace function public.account_deletion_slack_text(
  p_reason text, p_note text, p_account_age text, p_had_posted boolean
)
returns text
language sql
immutable
set search_path = public
as $$
  select 'Someone deleted their Mahi account.'
    || E'\n• Why: ' || coalesce(public.account_deletion_reason_label(p_reason), 'No reason given')
    -- Their words as plain text: Slack's three control characters escaped (no pings, no made
    -- links), and every web address, bare domain or email broken up so Slack links none of them.
    || coalesce(
         E'\n• In their words: “'
         || replace(
              regexp_replace(
                replace(
                  replace(replace(replace(p_note, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
                  '://', '[://]'),
                '([[:alnum:]])\.([[:alnum:]])', '\1[.]\2', 'g'),
              '@', '[@]')
         || '”',
         '')
    || E'\n• Had the account: ' || case p_account_age
         when 'under_a_day' then 'less than a day'
         when 'under_a_week' then 'less than a week'
         when 'under_a_month' then 'less than a month'
         else 'more than a month'
       end
    || E'\n• Posted a workout: ' || case when p_had_posted then 'yes' else 'no' end
$$;

notify pgrst, 'reload schema';
