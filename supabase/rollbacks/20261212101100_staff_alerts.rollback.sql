-- Undo 20261212101100_staff_alerts: no sign-up, report or takedown messages; account deletions are
-- posted straight from their own trigger again, with no limit (as 20261013100000). Removing a
-- channel's Vault secret alone also stops its messages.
begin;

select cron.unschedule('summarise-held-staff-alerts');

drop trigger if exists trg_profiles_notify_signup on public.profiles;
drop trigger if exists trg_user_reports_notify on public.user_reports;
drop trigger if exists trg_posts_notify_check_takedown on public.posts;
drop trigger if exists trg_post_comments_notify_check_takedown on public.post_comments;

create or replace function public.notify_account_deletion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets where name = 'account_deletions_slack_url';
  if v_url is null or v_url !~ '^https://hooks\.slack\.com/' then
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'text',
      public.account_deletion_slack_text(new.reason, new.note, new.account_age, new.had_posted),
      'unfurl_links', false,
      'unfurl_media', false),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  raise warning 'account deletion not posted to Slack: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.notify_account_deletion() from public, anon, authenticated;

drop function if exists public.notify_check_takedown();
drop function if exists public.takedown_slack_text(uuid, text, text, text);
drop function if exists public.notify_report();
drop function if exists public.report_slack_text(uuid, text, text, text);
drop function if exists public.staff_report_link(uuid);
drop function if exists public.report_reason_words(text);
drop function if exists public.notify_signup();
drop function if exists public.signup_slack_text(text);
drop function if exists public.summarise_held_staff_alerts();
drop function if exists public.staff_alert_summary_text(text, int);
drop function if exists public.post_staff_alert(text, text);
drop function if exists public.slack_plain(text);
drop function if exists public.staff_portal_url();
drop function if exists public.staff_alert_url(text);
drop table if exists public.signup_alerts;
drop table if exists public.staff_alerts_sent;

delete from supabase_migrations.schema_migrations where version = '20261212101100';

commit;
