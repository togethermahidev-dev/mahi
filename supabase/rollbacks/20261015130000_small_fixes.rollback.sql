-- Undo 20261015130000_small_fixes: no username or name rules (username_available as 20261007170000_username_available), a private account may take tags from
-- everyone again (accounts the migration moved to Approve stay there), reactions go back on their
-- own live table, both people may read declined_at again, get_suggested_follows and
-- account_deletion_slack_text as 20261008170000_private_accounts and 20261013100000, no caption
-- limit on a new post.
begin;

drop trigger if exists clean_profile_names on public.profiles;
drop function if exists public.clean_profile_names();
create or replace function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(lower(trim(p_username)), '') is not null
     and not exists (
       select 1 from public.profiles where username = lower(trim(p_username))
     );
$$;
drop function if exists public.username_reserved(text);
drop index if exists public.profiles_username_lower_key;
drop trigger if exists private_tags_need_approval on public.profiles;
drop function if exists public.private_tags_need_approval();

drop trigger if exists mark_message_reactions_changed on public.message_reactions;
drop function if exists public.mark_message_reactions_changed();
alter table public.messages drop column if exists reactions_changed_at;
alter publication supabase_realtime add table public.message_reactions;
grant select on public.conversations to authenticated;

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
    limit p_limit offset p_offset;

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
    limit p_limit offset p_offset;
  end if;
end;
$$;

drop trigger if exists limit_new_caption on public.posts;
drop function if exists public.limit_new_caption();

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
    -- links), and a web address broken up so Slack does not turn it into a link.
    || coalesce(
         E'\n• In their words: “'
         || regexp_replace(
              replace(
                replace(replace(replace(p_note, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
                '://', '[://]'),
              '(www)\.', '\1[.]', 'gi')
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

delete from supabase_migrations.schema_migrations where version = '20261015130000';

notify pgrst, 'reload schema';

commit;
