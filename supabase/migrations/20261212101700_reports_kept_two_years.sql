-- Reports are deleted 2 years after they are closed (owner, 2026-12-12; the privacy policy says
-- exactly that). Until now a report was kept with no end date.
-- * Closed means actioned or dismissed (user_reports_status_check, 20261006100000_moderation);
--   open and reviewing reports are never taken, however old.
-- * The closing time is reviewed_at: both ways a report closes (close_reports, used by every staff
--   action, and staff_dismiss_report) stamp it with now(). A row closed some other way (by hand,
--   with no reviewed_at) falls back to updated_at, its last change, so no closed report is kept
--   for ever.
-- * The staff action log (moderation_actions.report_id) and warnings, suspensions and bans
--   (user_sanctions.report_id) point at reports "on delete set null": the delete never fails and
--   both keep their rows, losing only the link. No other table points at user_reports.
-- The daily job 'clear-old-personal-data' (03:41) already runs this function; it is only widened.
-- Everything it did before (code and network-address records after 2 days) is unchanged.
-- Test: supabase/tests/reports_kept_two_years_test.sql
-- Undo: supabase/rollbacks/20261212101700_reports_kept_two_years.rollback.sql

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
$$;

revoke execute on function public.clear_old_personal_data() from public, anon, authenticated;
