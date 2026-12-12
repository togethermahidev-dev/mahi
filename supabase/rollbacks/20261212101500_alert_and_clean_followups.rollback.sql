-- Undo 20261212101500_alert_and_clean_followups: a missed location cleaning is a warning again
-- (as 20261212100600) and nothing is recorded; every report is posted again, and takedowns share
-- the moderation channel's one hourly limit with reports (as 20261212101100). Removes the
-- recorded failures.
begin;

create or replace function public.strip_media_location_on_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'strip_media_location_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'strip_media_location_secret';
    if v_url is null or v_secret is null then
      return null;
    end if;
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('bucket', new.bucket_id, 'name', new.name),
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Internal-Secret', v_secret),
      timeout_milliseconds := 60000
    );
  exception when others then
    raise warning 'strip_media_location_on_upload: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke execute on function public.strip_media_location_on_upload() from public, anon, authenticated;

drop table if exists public.media_clean_failures;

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
    v_report, v_type, v_username, regexp_replace(v_why, '^Hidden by the automatic check: ', '')));
  return new;
exception when others then
  raise warning 'takedown not posted to Slack: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.post_staff_alert(p_channel text, p_text text)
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
drop function if exists public.post_staff_alert(text, text, text);

create or replace function public.staff_alert_summary_text(p_channel text, p_count int)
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

drop index if exists public.staff_alerts_sent_channel;
alter table public.staff_alerts_sent drop column if exists lane;
create index staff_alerts_sent_channel on public.staff_alerts_sent (channel, sent_at);

revoke execute on function
  public.post_staff_alert(text, text),
  public.staff_alert_summary_text(text, int),
  public.summarise_held_staff_alerts(),
  public.notify_report(),
  public.notify_check_takedown()
from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20261212101500';

notify pgrst, 'reload schema';

commit;
