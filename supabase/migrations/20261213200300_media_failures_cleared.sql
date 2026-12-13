-- Missed media cleaning records are not kept for ever (security review 2026-12-13).
-- media_clean_failures (20261212101500_alert_and_clean_followups) names each file as
-- '<account id>/<file>', and nothing ever deleted a row, so it kept who uploaded what with no end
-- date, even after the account was deleted.
-- After:
-- * the daily job 'clear-old-personal-data' (03:41) also deletes records over 30 days old; staff
--   still see a month of misses. Everything it did before is unchanged.
-- * deleting an account deletes the records that name its files (its files go with it too).
-- Test: supabase/tests/media_failures_cleared_test.sql
-- Undo: supabase/rollbacks/20261213200300_media_failures_cleared.rollback.sql

create or replace function public.clear_old_personal_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.auth_rate_limits where created_at < now() - interval '2 days';
  delete from public.otp_codes
  where created_at < now() - interval '2 days' and expires_at < now();
  delete from public.user_reports
  where status in ('actioned', 'dismissed')
    and coalesce(reviewed_at, updated_at) < now() - interval '2 years';
  delete from public.media_clean_failures where created_at < now() - interval '30 days';
$$;
revoke execute on function public.clear_old_personal_data() from public, anon, authenticated;

create function public.forget_media_clean_failures()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.media_clean_failures where split_part(object_name, '/', 1) = old.id::text;
  return old;
end;
$$;
revoke execute on function public.forget_media_clean_failures() from public, anon, authenticated;

create trigger forget_media_clean_failures
  after delete on public.profiles
  for each row execute function public.forget_media_clean_failures();
