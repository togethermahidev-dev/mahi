-- OWNER-RUN STEP: a one-time set-up code for a staff member's authenticator app. Not a migration;
-- never run by a build or the tests. Run it by hand (psql or the SQL editor) in the Supabase project
-- the portal uses, after migration 20261212101000_staff_setup_codes is live there.
--
-- When: a new staff member (after their staff_users row is added the usual way, by migration), or
-- someone who lost their phone (first remove their old authenticator app in Supabase:
-- Authentication → the user → MFA factors).
-- 1. Replace person@example.com below (both places) with their email and run this file once.
-- 2. The last line shows their email, role and a SET-UP CODE. Give the code to that person
--    privately, in a different message from anything else about the portal. It works once, for
--    24 hours. Only its hash is stored.
-- 3. They sign in to the staff portal, set up an authenticator app on the code step and type the
--    set-up code there. Only an app set up with the code gets staff rights.
-- Running it again replaces the code (the old one stops working) and the approved app is cleared,
-- so they set up again.

create temp table setup_code as
  select upper(encode(extensions.gen_random_bytes(8), 'hex')) as code;

update public.staff_users s
   set setup_code_hash = encode(extensions.digest((select code from setup_code), 'sha256'), 'hex'),
       setup_code_expires_at = now() + interval '24 hours',
       approved_factor_id = null
  from auth.users u
 where u.id = s.user_id
   and lower(u.email) = lower('person@example.com')
   and u.email_confirmed_at is not null;

select u.email, s.role, (select code from setup_code) as set_up_code
  from public.staff_users s
  join auth.users u on u.id = s.user_id
 where lower(u.email) = lower('person@example.com');
