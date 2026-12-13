-- A post's location is kept on the server to 2 decimal places (about 1 km), whatever the phone
-- sends (20261212100200_round_post_location_on_server made it 3, about 110 m;
-- 20261213200600_post_location_two_decimals made it 2, for every post already saved too).
-- a posts; c is a stranger with a fresh account.
begin;
select plan(7);

update public.app_config set tags_required = false, quiet_start = '00:00', quiet_end = '00:00';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e9a01', 'plr-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000e9a03', 'plr-c@example.invalid');
insert into public.profiles (id, username, timezone) values
  ('00000000-0000-0000-0000-0000000e9a01', 'plr_a', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000e9a03', 'plr_c', 'Europe/London');
insert into storage.objects (bucket_id, name) values ('posts', '00000000-0000-0000-0000-0000000e9a01/1.jpg');

create function pg_temp.as_user(u int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           '{"sub":"00000000-0000-0000-0000-0000000e9a0' || u || '","role":"authenticated"}', true);
$$;

-- An exact fix arrives (an old build, or a call made without the app).
select pg_temp.as_user(1);
select lives_ok($$select public.create_post('77777777-0000-0000-0000-000000000011'::uuid,
  '00000000-0000-0000-0000-0000000e9a01/1.jpg', null, null, '{}'::uuid[],
  51.5007292, -0.1246254)$$, 'a post with an exact location is accepted');
reset role;
select is((select latitude from public.posts where client_id = '77777777-0000-0000-0000-000000000011'),
  51.5::double precision, 'its latitude is kept only to about 1 km');
select is((select longitude from public.posts where client_id = '77777777-0000-0000-0000-000000000011'),
  -0.12::double precision, 'and so is its longitude');

-- Even a write made on the server itself is rounded.
update public.posts set latitude = 40.7484405, longitude = -73.9856644
where client_id = '77777777-0000-0000-0000-000000000011';
select is((select array[latitude, longitude] from public.posts
  where client_id = '77777777-0000-0000-0000-000000000011'),
  array[40.75, -73.99]::double precision[], 'any later change is rounded too');

select is((select count(*)::int from public.posts
           where latitude is distinct from round(latitude::numeric, 2)::double precision
              or longitude is distinct from round(longitude::numeric, 2)::double precision), 0,
  'no saved post keeps a finer location');

-- A stranger can't write a location onto anyone's post, or make a post directly.
select pg_temp.as_user(3);
select throws_ok($$update public.posts set latitude = 1.2345678
  where client_id = '77777777-0000-0000-0000-000000000011'$$, '42501', null,
  'a stranger cannot change a post''s location');
select throws_ok($$insert into public.posts (user_id, image_url, streak_day, latitude, longitude)
  values ('00000000-0000-0000-0000-0000000e9a03', 'x', 0, 1.2345678, 2.3456789)$$, '42501', null,
  'a stranger cannot write a post past create_post');
reset role;

select * from finish();
rollback;
