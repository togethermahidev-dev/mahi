-- Staff alerts in Slack (20261212101100_staff_alerts): new sign-ups, new reports, what the automatic
-- check took down and account deletions, all through one sender.
-- * no channel address set: nothing is sent, and the write goes ahead
-- * a sign-up is announced once per account, by username only
-- * a report says the reason, who was reported and where to look, never what the reporter wrote
-- * the automatic check's takedown is announced; a flag that takes nothing down is not
-- * at most 30 messages per channel an hour, then one "And N more" line once there is room
-- * a sender that fails never stops the sign-up
-- * nobody signed in or out can call any of it or read what was sent
-- The channel addresses are stood in for inside this test (rolled back), so nothing reaches Slack.
begin;
select plan(29);

create function pg_temp.uid(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000005a1e' || lpad((ascii(p) - 96)::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', pg_temp.uid(p), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.sent(p_channel text) returns int language sql as $$
  select count(*)::int from public.staff_alerts_sent where channel = p_channel and not held
$$;
create function pg_temp.held(p_channel text) returns int language sql as $$
  select count(*)::int from public.staff_alerts_sent where channel = p_channel and held
$$;

-- Only this test's rows count.
delete from public.staff_alerts_sent;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uid(c), 'sa-' || c || '@example.invalid', now()
from unnest(array['a','b','c','d','e','f','s']) c;

-- 1. No address set (the Vault has none here): nothing is sent, the sign-up goes ahead.
select lives_ok($$insert into public.profiles (id, username) values (pg_temp.uid('a'), 'sa_alpha')$$,
  'a sign-up with no channel address goes ahead');
select is(pg_temp.sent('signups') + pg_temp.held('signups'), 0, 'and nothing is sent');

-- The channel addresses and the staff portal, stood in for.
create or replace function public.staff_alert_url(p_channel text) returns text
language sql stable as $$ select 'https://hooks.slack.com/services/T0/B0/test' $$;
create or replace function public.staff_portal_url() returns text
language sql stable as $$ select 'https://staff.example.invalid' $$;

-- 2. Sign-ups.
insert into public.profiles (id, username) values (pg_temp.uid('b'), 'sa.bravo');
select is(pg_temp.sent('signups'), 1, 'a new sign-up is posted');
select is(public.signup_slack_text('sa.bravo'), 'New sign-up: @sa[.]bravo',
  'by username only, a dot broken up so it is not a link');
delete from public.profiles where id = pg_temp.uid('b');
insert into public.profiles (id, username) values (pg_temp.uid('b'), 'sa.bravo');
select is(pg_temp.sent('signups'), 1, 'the same account saved again is not announced again');
select is(pg_temp.sent('account_deletions'), 1, 'the profile going was posted as a deletion, through the same sender');

-- 3. Reports. a reports c's profile; b reports a post by c.
insert into public.profiles (id, username) values (pg_temp.uid('c'), 'sa_charlie'), (pg_temp.uid('s'), 'sa_stranger');
insert into public.posts (id, user_id, image_url, streak_day) values
  ('00000000-0000-0000-0000-0000005a1f01', pg_temp.uid('c'), 'x', 0),
  ('00000000-0000-0000-0000-0000005a1f02', pg_temp.uid('c'), 'x', 0);
insert into public.user_reports (id, reporter_id, reported_user_id, reason, description) values
  ('00000000-0000-0000-0000-0000005a1d01', pg_temp.uid('a'), pg_temp.uid('c'), 'harassment',
   'secret words from sa-a@example.invalid');
select is(pg_temp.sent('moderation'), 1, 'a new report is posted');
select is(public.report_slack_text('00000000-0000-0000-0000-0000005a1d01', 'harassment', 'user', 'sa_charlie'),
  E'New report: Bullying or harassment\n• Reported: @sa_charlie\n• Open: https://staff.example.invalid/reports/00000000-0000-0000-0000-0000005a1d01',
  'with the reason, who was reported and the report''s staff page');
select is(public.report_slack_text('00000000-0000-0000-0000-0000005a1d02', 'spam', 'post', null),
  E'New report: Spam\n• Reported: a post by an account that is gone\n• Open: https://staff.example.invalid/reports/00000000-0000-0000-0000-0000005a1d02',
  'a post by an account that has gone still reads plainly');
insert into public.user_reports (reporter_id, reported_post_id, reason) values
  (pg_temp.uid('b'), '00000000-0000-0000-0000-0000005a1f01', 'spam');
select is(pg_temp.sent('moderation'), 2, 'a report of a post is posted too');

-- 4. The automatic check: a block takes the post down and is posted; a flag takes nothing down.
update public.app_config set ai_auto_hide = true;
select public.complete_moderation_scan(id, 'done', 'flag', array['harassment'], '{"harassment": 0.6}'::jsonb,
                                       'test', null, 'harassment')
from public.moderation_scans where target_id = '00000000-0000-0000-0000-0000005a1f02';
select is(pg_temp.sent('moderation'), 2, 'a flag that takes nothing down is not posted');
select public.complete_moderation_scan(id, 'done', 'block', array['violence'], '{"violence": 0.99}'::jsonb,
                                       'test', null, 'violence')
from public.moderation_scans where target_id = '00000000-0000-0000-0000-0000005a1f01';
select is(pg_temp.sent('moderation'), 3, 'a post the automatic check takes down is posted');
select matches(public.takedown_slack_text('00000000-0000-0000-0000-0000005a1d03', 'post', 'sa_charlie', 'violence'),
  E'^The automatic check took down a post by @sa_charlie\n• Why: violence\n• Open: https://staff\\.example\\.invalid/reports/',
  'saying whose post, why, and where to look');
-- The same post marked again changes nothing.
update public.posts set hidden_by_check = true where id = '00000000-0000-0000-0000-0000005a1f01';
select is(pg_temp.sent('moderation'), 3, 'a post already taken down is not posted twice');

-- 5. Without the staff portal's address the message says where to look.
create or replace function public.staff_portal_url() returns text
language sql stable as $$ select null::text $$;
select is(public.staff_report_link('00000000-0000-0000-0000-0000005a1d01'),
  E'\n• Open it in the staff portal under Reports.', 'no portal address: where to look, no link');

-- 6. Text a person typed can't ping, link or point anywhere.
select is(public.slack_plain('<!channel> & see https://evil.example/x or mail me@evil.example'),
  '&lt;!channel&gt; &amp; see https[://]evil[.]example/x or mail me[@]evil[.]example',
  'pings, links, bare domains and emails are made plain');

-- 7. At most 30 an hour per channel, then one summary once there is room.
insert into public.staff_alerts_sent (channel)
select 'signups' from generate_series(1, 30 - pg_temp.sent('signups'));
select is(pg_temp.sent('signups'), 30, 'the hour is full');
insert into public.profiles (id, username) values (pg_temp.uid('d'), 'sa_delta'), (pg_temp.uid('e'), 'sa_echo');
select is(pg_temp.sent('signups'), 30, 'the 31st and 32nd sign-ups are not sent');
select is(pg_temp.held('signups'), 2, 'they are held and counted');
select public.summarise_held_staff_alerts();
select is(pg_temp.held('signups'), 2, 'no summary while the hour is still full');
update public.staff_alerts_sent set sent_at = now() - interval '2 hours' where channel = 'signups' and not held;
select public.summarise_held_staff_alerts();
select is(pg_temp.held('signups') || '/' || pg_temp.sent('signups'), '0/31',
  'once there is room, one summary is sent for what was held');
select is(public.staff_alert_summary_text('signups', 2), 'And 2 more sign-ups since the last message.',
  'and it says how many');
update public.staff_alerts_sent set sent_at = now() - interval '2 days' where channel = 'signups';
select public.summarise_held_staff_alerts();
select is(pg_temp.sent('signups'), 0, 'rows older than a day are cleared');

-- 8. A sender that breaks never stops the sign-up.
create or replace function public.staff_alert_url(p_channel text) returns text
language plpgsql stable as $$ begin raise exception 'vault is down'; end $$;
select lives_ok($$insert into public.profiles (id, username) values (pg_temp.uid('f'), 'sa_foxtrot')$$,
  'a failing sender never stops a sign-up');

-- 9. Nobody signed in or out may call any of it or read what was sent.
select ok(not has_function_privilege('authenticated', 'public.post_staff_alert(text, text)', 'execute')
          and not has_function_privilege('anon', 'public.post_staff_alert(text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.summarise_held_staff_alerts()', 'execute')
          and not has_function_privilege('authenticated', 'public.staff_alert_url(text)', 'execute')
          and not has_function_privilege('authenticated', 'public.staff_portal_url()', 'execute')
          and not has_function_privilege('authenticated', 'public.notify_signup()', 'execute')
          and not has_function_privilege('authenticated', 'public.notify_report()', 'execute')
          and not has_function_privilege('authenticated', 'public.notify_check_takedown()', 'execute'),
  'the sender, the summary, the addresses and the triggers are the server''s own');
select ok(not has_table_privilege('authenticated', 'public.staff_alerts_sent', 'select')
          and not has_table_privilege('authenticated', 'public.signup_alerts', 'select')
          and not has_table_privilege('anon', 'public.staff_alerts_sent', 'select')
          and not has_table_privilege('authenticated', 'public.staff_alerts_sent', 'insert'),
  'what was sent is not readable or writable by the app');
select pg_temp.as_user('s');
select throws_ok($$select public.post_staff_alert('moderation', 'fake alert')$$, '42501', null,
  'a stranger with a fresh account can''t post an alert');
select throws_ok($$select public.summarise_held_staff_alerts()$$, '42501', null,
  'or set off a summary');
select throws_ok($$select count(*) from public.staff_alerts_sent$$, '42501', null,
  'or read what was sent');
reset role;

select * from finish();
rollback;
