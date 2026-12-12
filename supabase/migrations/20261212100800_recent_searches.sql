-- Recent searches, like Instagram (owner, 2026-12-12; decision #251): opening search before typing
-- shows the people you recently opened from search, newest first. Kept on the server and read fresh
-- each time search opens; the app keeps no copy.
-- public.recent_searches holds one row per (you, them). Nobody reads or writes it directly; the four
-- functions take the caller from auth.uid():
--   add_recent_search(p_user)    puts them at the top (again, if already there); you can't add
--                                yourself; only the newest 20 are kept.
--   remove_recent_search(p_user) the cross on one row.
--   clear_recent_searches()      Clear all.
--   get_recent_searches()        the list with current names and pictures, leaving out anyone
--                                blocked either way and banned accounts. Private accounts stay in,
--                                as search shows them (profiles are readable to anyone signed in).
-- Rows go when either account is deleted (on delete cascade).
-- Test: supabase/tests/recent_searches_test.sql
-- Undo: supabase/rollbacks/20261212100800_recent_searches.rollback.sql

create table public.recent_searches (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  searched_id uuid not null references public.profiles(id) on delete cascade,
  searched_at timestamptz not null default clock_timestamp(),
  primary key (user_id, searched_id),
  constraint recent_searches_not_self check (user_id <> searched_id)
);

create index recent_searches_newest on public.recent_searches (user_id, searched_at desc);
create index recent_searches_searched on public.recent_searches (searched_id);

alter table public.recent_searches enable row level security;
revoke all on table public.recent_searches from public, anon, authenticated;

create function public.add_recent_search(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_user is null or p_user = v_uid then
    raise exception 'you cannot add yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'that person does not exist' using errcode = '22023';
  end if;

  insert into public.recent_searches (user_id, searched_id, searched_at)
  values (v_uid, p_user, clock_timestamp())
  on conflict (user_id, searched_id) do update set searched_at = excluded.searched_at;

  delete from public.recent_searches r
  where r.user_id = v_uid
    and r.searched_id not in (
      select k.searched_id from public.recent_searches k
      where k.user_id = v_uid
      order by k.searched_at desc
      limit 20
    );
end;
$$;

create function public.remove_recent_search(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.recent_searches where user_id = auth.uid() and searched_id = p_user;
$$;

create function public.clear_recent_searches()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.recent_searches where user_id = auth.uid();
$$;

create function public.get_recent_searches()
returns table (
  user_id uuid,
  username text,
  display_name text,
  first_name text,
  last_name text,
  avatar_url text,
  streak_current integer,
  searched_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.username, p.display_name, p.first_name, p.last_name, p.avatar_url,
         p.streak_current, r.searched_at
  from public.recent_searches r
  join public.profiles p on p.id = r.searched_id and not p.is_banned
  where r.user_id = auth.uid()
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = r.user_id and b.blocked_id = r.searched_id)
         or (b.blocker_id = r.searched_id and b.blocked_id = r.user_id)
    )
  order by r.searched_at desc
  limit 20;
$$;

revoke execute on function
  public.add_recent_search(uuid),
  public.remove_recent_search(uuid),
  public.clear_recent_searches(),
  public.get_recent_searches()
from public, anon;
grant execute on function
  public.add_recent_search(uuid),
  public.remove_recent_search(uuid),
  public.clear_recent_searches(),
  public.get_recent_searches()
to authenticated;
