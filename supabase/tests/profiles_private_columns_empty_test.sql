-- The old date-of-birth and phone columns on profiles can never hold a value
-- (20261212100300_profiles_private_columns_stay_empty). Apps on phones still send both at sign-up;
-- the relay trigger moves them to profile_private. If that relay were ever missing, the write is
-- now refused instead of leaving the values readable to everyone. a signs up; c is a stranger with
-- a fresh account.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e0b0a', 'pce-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000e0b0c', 'pce-c@example.invalid');
insert into public.profiles (id, username) values ('00000000-0000-0000-0000-0000000e0b0c', 'pce_c');

select ok(exists (select 1 from pg_constraint where conname = 'profiles_private_columns_empty'
  and conrelid = 'public.profiles'::regclass and convalidated), 'the rule is on and checked for every row');

-- Sign-up the way builds 10 to 14 do it still works.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000e0b0a","role":"authenticated"}';
select lives_ok(
  $$insert into public.profiles (id, username, date_of_birth, contact_number)
    values ('00000000-0000-0000-0000-0000000e0b0a', 'pce_a', '1991-04-05', '+447700900011')$$,
  'sign-up with a date of birth and phone number still works');
select is((select contact_number from public.my_private_details()), '+447700900011',
  'and the phone number is kept privately');
select lives_ok($$select * from public.profiles where id = auth.uid()$$, 'reading a whole profile still works');

-- A stranger sees neither value on a's profile.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000e0b0c","role":"authenticated"}';
select is((select row(date_of_birth, contact_number)::text from public.profiles
  where id = '00000000-0000-0000-0000-0000000e0b0a'), '(,)', 'a stranger reads both as empty');
select is((select count(*)::int from public.profile_private
  where id = '00000000-0000-0000-0000-0000000e0b0a'), 0, 'and cannot read a''s private details');
reset role;

-- Without the relay, a value is refused rather than kept on the public profile.
alter table public.profiles disable trigger trg_profiles_move_private_details;
select throws_ok($$update public.profiles set contact_number = '+447700900012'
  where id = '00000000-0000-0000-0000-0000000e0b0a'$$, '23514', null,
  'a phone number can never be stored on the public profile');
select throws_ok($$update public.profiles set date_of_birth = '1991-04-05'
  where id = '00000000-0000-0000-0000-0000000e0b0a'$$, '23514', null,
  'nor a date of birth');
alter table public.profiles enable trigger trg_profiles_move_private_details;

select * from finish();
rollback;
