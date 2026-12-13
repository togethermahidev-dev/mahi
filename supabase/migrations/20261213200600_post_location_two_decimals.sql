-- A post's location is kept to 2 decimal places, about 1 km (security review 2026-12-13, lesson
-- S-012; decided on the owner's standing rule). 20261212100200_round_post_location_on_server
-- kept 3 (about 110 m): close enough to pick out a street or a building, and posts are seen by
-- followers and, for public accounts, by anyone signed in. The same trigger now keeps 2 on every
-- insert and update of public.posts, and every saved post is cut to 2 below. The app rounds to 2
-- before sending as well.
-- Test: supabase/tests/post_location_rounded_test.sql
-- Undo: supabase/rollbacks/20261213200600_post_location_two_decimals.rollback.sql

create or replace function public.round_post_location()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.latitude := round(new.latitude::numeric, 2)::double precision;
  new.longitude := round(new.longitude::numeric, 2)::double precision;
  return new;
end;
$$;
revoke execute on function public.round_post_location() from public, anon, authenticated;

update public.posts
set latitude = latitude, longitude = longitude
where latitude is distinct from round(latitude::numeric, 2)::double precision
   or longitude is distinct from round(longitude::numeric, 2)::double precision;
