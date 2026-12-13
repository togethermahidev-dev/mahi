-- People search runs on the server (security review 2026-12-13; lesson S-013).
-- Before: the app's search (ui/src/api/profile.ts searchProfiles) put the typed text straight
-- into a filter on the profiles table: a comma or bracket could change the filter, a % or _
-- matched anything (so % listed everyone), there was no length cap, and banned accounts and
-- people who blocked you came back (the app hid only those you blocked).
-- After: search_people(text, limit) is the one way the app searches people:
-- * the text is trimmed and matched as plain text (strpos, no pattern characters at all),
--   case-blind, on username, display name, first and last name; never on an email
-- * empty, blank, missing or over 50 characters (no name is longer) finds nobody
-- * never a banned account, never anyone blocked either way
-- * at most 50 people; your own profile can come back, as before
-- * exact username first, then usernames that start with the text, then the rest
-- The profiles table stays readable as before (feeds and chats read names and photos); only the
-- search moves.
-- Test: supabase/tests/people_search_test.sql
-- Undo: supabase/rollbacks/20261213200500_people_search.rollback.sql

create function public.search_people(p_query text, p_limit integer default 20)
returns table (
  id uuid,
  username text,
  display_name text,
  first_name text,
  last_name text,
  avatar_url text,
  streak_current integer
)
language sql
stable
security definer
set search_path = public
as $$
  with q as (select lower(btrim(coalesce(p_query, ''))) as text)
  select p.id, p.username, p.display_name, p.first_name, p.last_name, p.avatar_url, p.streak_current
  from public.profiles p, q
  where auth.uid() is not null
    and q.text <> '' and char_length(q.text) <= 50
    and not p.is_banned
    and (strpos(lower(p.username), q.text) > 0
         or strpos(lower(coalesce(p.display_name, '')), q.text) > 0
         or strpos(lower(coalesce(p.first_name, '')), q.text) > 0
         or strpos(lower(coalesce(p.last_name, '')), q.text) > 0)
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
  order by lower(p.username) = q.text desc, strpos(lower(p.username), q.text) = 1 desc, p.username
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
revoke execute on function public.search_people(text, integer) from public, anon;
grant execute on function public.search_people(text, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
