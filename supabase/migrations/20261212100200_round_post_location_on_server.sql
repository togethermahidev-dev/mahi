-- A post's location is rounded on the server (security review 2026-12-12, finding S-012). The app
-- rounds to 3 decimal places (about 110 m, ui/src/lib/location.ts roundCoord) before sending, but
-- create_post stored whatever arrived, so an old build or a call made without the app could store
-- an exact fix that others then read. A trigger now rounds latitude and longitude to the same 3
-- decimal places on every insert and update of public.posts, so create_post (whichever version is
-- live) and any later writer store only the coarse point. Existing rows with finer values are
-- rounded once below.
-- Why a trigger and not another copy of create_post: it covers every writer with a few lines, and
-- doesn't overwrite create_post's body, which other changes redefine.
-- Test: supabase/tests/post_location_rounded_test.sql
-- Undo: supabase/rollbacks/20261212100200_round_post_location_on_server.rollback.sql

create function public.round_post_location()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.latitude := round(new.latitude::numeric, 3)::double precision;
  new.longitude := round(new.longitude::numeric, 3)::double precision;
  return new;
end;
$$;
revoke execute on function public.round_post_location() from public, anon, authenticated;

create trigger round_post_location
  before insert or update of latitude, longitude on public.posts
  for each row execute function public.round_post_location();

update public.posts
set latitude = latitude, longitude = longitude
where latitude is distinct from round(latitude::numeric, 3)::double precision
   or longitude is distinct from round(longitude::numeric, 3)::double precision;
