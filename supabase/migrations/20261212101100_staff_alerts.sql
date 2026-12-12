-- Staff alerts in Mahi's own Slack channels: new sign-ups, new reports and what the automatic check
-- took down, and (already built, 20261013100000) account deletions, all through one sender with
-- one limit.
-- 1. public.staff_alerts_sent: one row per message sent (or held back) per channel, with no column
--    that says who it was about. It is how the limit is counted; rows older than a day are cleared.
-- 2. public.staff_alert_url(channel): the channel's Slack incoming webhook from the Vault secret
--    '<channel>_slack_url' (signups_slack_url, moderation_slack_url, account_deletions_slack_url;
--    set by the owner). No secret, or an address that is not Slack's: null, and nothing is sent.
-- 3. public.post_staff_alert(channel, text): at most 30 messages per channel an hour; past that a
--    message is held (counted, not sent), and summarise_held_staff_alerts() (pg_cron, every 10
--    minutes) sends one "And N more …" line per channel once the hour has room. Sends through pg_net,
--    which posts after the write is saved; any failure in here is a warning, never an error, so a
--    sign-up, report, takedown or deletion always goes ahead. Previews are off.
-- 4. public.slack_plain(text): anything a person typed, made safe for Slack: &, < and > escaped (no
--    pings, no made links), every web address, bare domain and email broken up ("https[://]",
--    "joe[.]com", "a[@]b").
-- 5. Sign-ups: when a profile row is saved (the last step of sign-up, after complete-signup made the
--    account), "New sign-up: @username" goes to signups. The username only: no name, email, phone
--    or id. public.signup_alerts remembers each account (removed with it), so one account is
--    announced once even if its profile is ever saved again.
-- 6. Moderation: a new report from a person ("New report: <reason>", who and what was reported,
--    the staff portal link) and each post or comment the automatic check takes down ("The automatic
--    check took down a post by @username", the labels, the link) go to moderation. What the
--    reporter wrote is never posted. The staff portal address is the Vault secret
--    'staff_portal_url' (e.g. https://staff.example.com); without it the message says where to look.
-- 7. Account deletions now go through the same sender (same limit, same summary).
-- Test: supabase/tests/staff_alerts_test.sql
-- Undo: supabase/rollbacks/20261212101100_staff_alerts.rollback.sql

-- 1. What was sent, per channel. No column says who a message was about.
create table public.staff_alerts_sent (
  id      bigint generated always as identity primary key,
  channel text not null check (channel in ('signups', 'moderation', 'account_deletions')),
  sent_at timestamptz not null default now(),
  held    boolean not null default false
);
create index staff_alerts_sent_channel on public.staff_alerts_sent (channel, sent_at);

-- Each account announced once. Goes with the account.
create table public.signup_alerts (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.staff_alerts_sent enable row level security;
alter table public.signup_alerts enable row level security;
-- No policies and no grants: only the functions below (running as the owner) touch them.
revoke all on public.staff_alerts_sent, public.signup_alerts from public, anon, authenticated;

-- 2. Where each channel's messages go.
create function public.staff_alert_url(p_channel text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_url text;
begin
  if p_channel not in ('signups', 'moderation', 'account_deletions') then
    return null;
  end if;
  select decrypted_secret into v_url
  from vault.decrypted_secrets where name = p_channel || '_slack_url';
  if v_url is null or v_url !~ '^https://hooks\.slack\.com/' then
    return null;
  end if;
  return v_url;
end;
$$;

-- The staff portal's address, for links; null when not set or not a plain https address.
create function public.staff_portal_url()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_url text;
begin
  select rtrim(decrypted_secret, '/') into v_url
  from vault.decrypted_secrets where name = 'staff_portal_url';
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+(:[0-9]+)?$' then
    return null;
  end if;
  return v_url;
end;
$$;

-- 4. Text a person typed, made safe for Slack.
create function public.slack_plain(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select replace(
           regexp_replace(
             replace(
               replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
               '://', '[://]'),
             '([[:alnum:]])\.([[:alnum:]])', '\1[.]\2', 'g'),
           '@', '[@]')
$$;

-- 3. The one sender.
create function public.post_staff_alert(p_channel text, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_held boolean;
begin
  v_url := public.staff_alert_url(p_channel);
  if v_url is null or nullif(btrim(coalesce(p_text, '')), '') is null then
    return;
  end if;
  -- One sender per channel at a time, so two at once can't both take the 30th place.
  perform pg_advisory_xact_lock(hashtext('staff_alert:' || p_channel));
  v_held := (select count(*) from public.staff_alerts_sent
             where channel = p_channel and not held and sent_at > now() - interval '1 hour') >= 30;
  insert into public.staff_alerts_sent (channel, held) values (p_channel, v_held);
  if v_held then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('text', p_text, 'unfurl_links', false, 'unfurl_media', false),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
exception when others then
  -- Slack unreachable, not set up, or anything else: what set it off still goes ahead.
  raise warning 'staff alert not posted to Slack (%): %', p_channel, sqlerrm;
end;
$$;

-- What a summary calls each channel's messages.
create function public.staff_alert_summary_text(p_channel text, p_count int)
returns text
language sql
immutable
set search_path = public
as $$
  select 'And ' || p_count || ' more '
    || case p_channel
         when 'signups' then case when p_count = 1 then 'sign-up' else 'sign-ups' end
         when 'moderation' then case when p_count = 1 then 'report or takedown' else 'reports and takedowns' end
         else case when p_count = 1 then 'deleted account' else 'deleted accounts' end
       end
    || ' since the last message.'
$$;

-- Every 10 minutes: one summary per channel for what was held back, once the hour has room.
create function public.summarise_held_staff_alerts()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_url text;
begin
  delete from public.staff_alerts_sent where sent_at < now() - interval '1 day' and not held;
  for r in
    select channel, count(*)::int as n from public.staff_alerts_sent where held group by channel
  loop
    perform pg_advisory_xact_lock(hashtext('staff_alert:' || r.channel));
    if (select count(*) from public.staff_alerts_sent
        where channel = r.channel and not held and sent_at > now() - interval '1 hour') >= 30 then
      continue;
    end if;
    delete from public.staff_alerts_sent where channel = r.channel and held;
    v_url := public.staff_alert_url(r.channel);
    if v_url is null then
      continue;
    end if;
    insert into public.staff_alerts_sent (channel) values (r.channel);
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('text', public.staff_alert_summary_text(r.channel, r.n),
                                 'unfurl_links', false, 'unfurl_media', false),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 10000
    );
  end loop;
exception when others then
  raise warning 'staff alert summary not posted to Slack: %', sqlerrm;
end;
$$;

select cron.schedule('summarise-held-staff-alerts', '*/10 * * * *',
  $$select public.summarise_held_staff_alerts()$$);

-- 5. Sign-ups.
create function public.signup_slack_text(p_username text)
returns text
language sql
immutable
set search_path = public
as $$
  select 'New sign-up: @' || public.slack_plain(p_username)
$$;

create function public.notify_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_added int;
begin
  insert into public.signup_alerts (user_id) values (new.id) on conflict (user_id) do nothing;
  get diagnostics v_added = row_count;
  if v_added = 1 then
    perform public.post_staff_alert('signups', public.signup_slack_text(new.username));
  end if;
  return new;
exception when others then
  raise warning 'sign-up not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

create trigger trg_profiles_notify_signup
  after insert on public.profiles
  for each row execute function public.notify_signup();

-- 6. Moderation.
create function public.report_reason_words(p_reason text)
returns text
language sql
immutable
set search_path = public
as $$
  select case p_reason
    when 'spam' then 'Spam'
    when 'harassment' then 'Bullying or harassment'
    when 'hate_speech' then 'Hate speech'
    when 'sexual_content' then 'Nudity or sexual content'
    when 'violence' then 'Violence or threats'
    when 'self_harm' then 'Self-harm or suicide'
    when 'scam' then 'Scam or fraud'
    when 'impersonation' then 'Pretending to be someone else'
    when 'underage' then 'May be under 13'
    when 'inappropriate_content' then 'Inappropriate content'
    else 'Something else'
  end
$$;

-- The line that says where to look: the report's page, or the portal's Reports list.
create function public.staff_report_link(p_report_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    E'\n• Open: ' || public.staff_portal_url() || '/reports/' || p_report_id,
    E'\n• Open it in the staff portal under Reports.')
$$;

create function public.report_slack_text(
  p_report_id uuid, p_reason text, p_target_type text, p_username text
)
returns text
language sql
stable
set search_path = public
as $$
  select 'New report: ' || public.report_reason_words(p_reason)
    || E'\n• Reported: '
    || case p_target_type
         when 'post' then 'a post by '
         when 'comment' then 'a comment by '
         when 'message' then 'a message from '
         else ''
       end
    || coalesce('@' || public.slack_plain(p_username), 'an account that is gone')
    || public.staff_report_link(p_report_id)
$$;

create function public.notify_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
begin
  if new.source = 'ai' then
    return new;
  end if;
  select username into v_username from public.profiles where id = new.target_owner_id;
  v_username := coalesce(v_username, new.snapshot->>'username');
  perform public.post_staff_alert('moderation',
    public.report_slack_text(new.id, new.reason, new.target_type, v_username));
  return new;
exception when others then
  raise warning 'report not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

create trigger trg_user_reports_notify
  after insert on public.user_reports
  for each row execute function public.notify_report();

create function public.takedown_slack_text(
  p_report_id uuid, p_target_type text, p_username text, p_why text
)
returns text
language sql
stable
set search_path = public
as $$
  select 'The automatic check took down a ' || p_target_type || ' by '
    || coalesce('@' || public.slack_plain(p_username), 'an account that is gone')
    || coalesce(E'\n• Why: ' || public.slack_plain(nullif(p_why, '')), '')
    || case when p_report_id is null then E'\n• Open it in the staff portal under Reports.'
            else public.staff_report_link(p_report_id) end
$$;

-- When the automatic check's mark goes on a post or comment (20261212100700_automatic_check_marker).
create function public.notify_check_takedown()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := case when tg_table_name = 'posts' then 'post' else 'comment' end;
  v_on boolean;
  v_was boolean;
  v_why text;
  v_report uuid;
  v_username text;
begin
  if v_type = 'post' then
    v_on := new.hidden_by_check;
    v_was := old.hidden_by_check;
    v_why := new.hidden_reason;
  else
    v_on := new.removed_by_check;
    v_was := old.removed_by_check;
    v_why := new.removed_reason;
  end if;
  if not v_on or v_was then
    return new;
  end if;
  select id into v_report from public.user_reports
  where source = 'ai' and target_type = v_type and target_id = new.id
  order by created_at desc limit 1;
  select username into v_username from public.profiles where id = new.user_id;
  perform public.post_staff_alert('moderation', public.takedown_slack_text(
    v_report, v_type, v_username, regexp_replace(v_why, '^Hidden by the automatic check: ', '')));
  return new;
exception when others then
  raise warning 'takedown not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

create trigger trg_posts_notify_check_takedown
  after update of hidden_by_check on public.posts
  for each row execute function public.notify_check_takedown();
create trigger trg_post_comments_notify_check_takedown
  after update of removed_by_check on public.post_comments
  for each row execute function public.notify_check_takedown();

-- 7. Account deletions: the same message (20261015130000), through the one sender.
create or replace function public.notify_account_deletion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.post_staff_alert('account_deletions',
    public.account_deletion_slack_text(new.reason, new.note, new.account_age, new.had_posted));
  return new;
exception when others then
  raise warning 'account deletion not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

-- All of it is the server's own: nobody signed in or out may call any of it.
revoke execute on function
  public.staff_alert_url(text),
  public.staff_portal_url(),
  public.slack_plain(text),
  public.post_staff_alert(text, text),
  public.staff_alert_summary_text(text, int),
  public.summarise_held_staff_alerts(),
  public.signup_slack_text(text),
  public.notify_signup(),
  public.report_reason_words(text),
  public.staff_report_link(uuid),
  public.report_slack_text(uuid, text, text, text),
  public.notify_report(),
  public.takedown_slack_text(uuid, text, text, text),
  public.notify_check_takedown(),
  public.notify_account_deletion()
from public, anon, authenticated;

notify pgrst, 'reload schema';
