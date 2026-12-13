-- Undo 20261213200600_post_location_two_decimals: new and changed posts keep 3 decimal places
-- again (about 110 m). Posts already cut to 2 stay at 2: the finer value is gone.
begin;

create or replace function public.round_post_location()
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

delete from supabase_migrations.schema_migrations where version = '20261213200600';

commit;
