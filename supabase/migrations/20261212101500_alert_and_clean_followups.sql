-- Two follow-ups from the security review of 2026-12-12.
-- 1. A missed location cleaning is recorded, not swallowed (lesson S-019).
--    strip_media_location_on_upload (20261212100600) returned quietly when the Vault secrets were
--    missing and turned any other error into a warning nobody reads, so a file could keep its
--    location unseen. Every miss (no secrets, the call can't be queued) now writes a row to
--    media_clean_failures (server only; staff can read it, like moderation_scan_failures). The
--    upload still never fails because of this: if even that write fails, it is a warning.
-- 2. One account can't crowd out the moderation channel (20261212101100_staff_alerts).
--    Reports are limited to 30 a day per account, and the moderation channel to 30 messages an
--    hour, so one fresh account could fill the hour and push real reports and automatic takedowns
--    into one "And N more" line. Now:
--    * only a reporter's first 3 reports in 24 hours are posted; the rest still save and show in
--      the staff portal;
--    * the automatic check's takedowns have their own hourly limit (lane 'takedowns' in
--      staff_alerts_sent), so report messages can't use it up. Held takedowns get their own
--      summary ("And N more takedowns"); held reports now read "And N more reports".
--    Everything else is as before: same channels, same 30 an hour per lane, same summaries.
-- Test: supabase/tests/alert_and_clean_followups_test.sql
-- Undo: supabase/rollbacks/20261212101500_alert_and_clean_followups.rollback.sql

-- 1. Missed location cleaning.
create table public.media_clean_failures (
  id bigint generated always as identity primary key,
  bucket text not null,
  object_name text not null,
  reason text not null,
  created_at timestamptz not null default now()
);
create index media_clean_failures_created on public.media_clean_failures (created_at desc);
alter table public.media_clean_failures enable row level security;
revoke all on public.media_clean_failures from anon, authenticated;
grant select on public.media_clean_failures to authenticated;
create policy media_clean_failures_staff_read on public.media_clean_failures
  for select to authenticated using (public.is_staff());

create or replace function public.strip_media_location_on_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_reason text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'strip_media_location_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'strip_media_location_secret';
    if v_url is null or v_secret is null then
      v_reason := 'not queued: the strip_media_location secrets are not set';
    else
      perform net.http_post(
        url := v_url,
        body := jsonb_build_object('bucket', new.bucket_id, 'name', new.name),
        headers := jsonb_build_object('Content-Type', 'application/json', 'X-Internal-Secret', v_secret),
        timeout_milliseconds := 60000
      );
    end if;
  exception when others then
    v_reason := left('not queued: ' || sqlstate || ': ' || sqlerrm, 500);
  end;
  if v_reason is not null then
    begin
      insert into public.media_clean_failures (bucket, object_name, reason)
      values (new.bucket_id, new.name, v_reason);
    exception when others then
      -- Never in the way of an upload.
      raise warning 'strip_media_location_on_upload: % (and not recorded: %)', v_reason, sqlerrm;
    end;
  end if;
  return null;
end;
$$;
revoke execute on function public.strip_media_location_on_upload() from public, anon, authenticated;

-- 2. Moderation alerts. A lane is a separate hourly limit inside a channel; null is the
-- channel's own.
alter table public.staff_alerts_sent
  add column lane text check (lane in ('takedowns'));
drop index public.staff_alerts_sent_channel;
create index staff_alerts_sent_channel on public.staff_alerts_sent (channel, lane, sent_at);

create function public.post_staff_alert(p_channel text, p_text text, p_lane text)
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
  -- One sender per lane at a time, so two at once can't both take the 30th place.
  perform pg_advisory_xact_lock(hashtext('staff_alert:' || p_channel || coalesce(':' || p_lane, '')));
  v_held := (select count(*) from public.staff_alerts_sent
             where channel = p_channel and lane is not distinct from p_lane
               and not held and sent_at > now() - interval '1 hour') >= 30;
  insert into public.staff_alerts_sent (channel, lane, held) values (p_channel, p_lane, v_held);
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

create or replace function public.post_staff_alert(p_channel text, p_text text)
returns void
language sql
security definer
set search_path = public
as $$
  select public.post_staff_alert(p_channel, p_text, null::text)
$$;

-- What a summary calls each lane's messages ('<channel>' or '<channel>_<lane>').
create or replace function public.staff_alert_summary_text(p_channel text, p_count int)
returns text
language sql
immutable
set search_path = public
as $$
  select 'And ' || p_count || ' more '
    || case p_channel
         when 'signups' then case when p_count = 1 then 'sign-up' else 'sign-ups' end
         when 'moderation' then case when p_count = 1 then 'report' else 'reports' end
         when 'moderation_takedowns' then case when p_count = 1 then 'takedown' else 'takedowns' end
         else case when p_count = 1 then 'deleted account' else 'deleted accounts' end
       end
    || ' since the last message.'
$$;

create or replace function public.summarise_held_staff_alerts()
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
    select channel, lane, count(*)::int as n from public.staff_alerts_sent where held group by channel, lane
  loop
    perform pg_advisory_xact_lock(hashtext('staff_alert:' || r.channel || coalesce(':' || r.lane, '')));
    if (select count(*) from public.staff_alerts_sent
        where channel = r.channel and lane is not distinct from r.lane
          and not held and sent_at > now() - interval '1 hour') >= 30 then
      continue;
    end if;
    delete from public.staff_alerts_sent where channel = r.channel and lane is not distinct from r.lane and held;
    v_url := public.staff_alert_url(r.channel);
    if v_url is null then
      continue;
    end if;
    insert into public.staff_alerts_sent (channel, lane) values (r.channel, r.lane);
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('text',
                                 public.staff_alert_summary_text(r.channel || coalesce('_' || r.lane, ''), r.n),
                                 'unfurl_links', false, 'unfurl_media', false),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 10000
    );
  end loop;
exception when others then
  raise warning 'staff alert summary not posted to Slack: %', sqlerrm;
end;
$$;

-- A reporter's first 3 reports in 24 hours are posted; the rest save quietly.
create or replace function public.notify_report()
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
  if new.reporter_id is not null
     and (select count(*) from public.user_reports
          where reporter_id = new.reporter_id and source = 'user'
            and created_at > now() - interval '24 hours') > 3 then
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

-- Takedowns on their own lane.
create or replace function public.notify_check_takedown()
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
    v_report, v_type, v_username, regexp_replace(v_why, '^Hidden by the automatic check: ', '')),
    'takedowns');
  return new;
exception when others then
  raise warning 'takedown not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

revoke execute on function
  public.post_staff_alert(text, text, text),
  public.post_staff_alert(text, text),
  public.staff_alert_summary_text(text, int),
  public.summarise_held_staff_alerts(),
  public.notify_report(),
  public.notify_check_takedown()
from public, anon, authenticated;

notify pgrst, 'reload schema';
