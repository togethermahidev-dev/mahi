-- Code and network-address records are deleted after 2 days (privacy review 2026-12-12; the
-- privacy policy says so). Until now neither table was ever emptied:
-- * auth_rate_limits (20260923230000_signup_codes): one row per code sent or code tried, keyed by
--   network address ('ip:…'), or by account for staff set-up tries. The longest look-back that
--   reads it is 1 hour (send limits, invite code misses, staff set-up).
-- * otp_codes (same migration; reset codes share it, purpose = 'reset', 20261001100000): each
--   emailed code's hash with the email address in plain text. The longest look-back is 24 hours
--   (wrong tries per day); a code lives 10 minutes and a checked code counts for 30 minutes.
-- Every day, rows made more than 2 days ago go from both. A code that has not expired yet is never
-- taken, however old (none can be: 2 days is far past any code's life, but the rule says so).
-- No other table keeps an email, phone number or network address for abuse checks: phone and
-- email lookups for Find friends (contact_hashes) belong to the account and go with it.
-- Test: supabase/tests/personal_data_cleanup_test.sql
-- Undo: supabase/rollbacks/20261212101600_personal_data_cleanup.rollback.sql

create function public.clear_old_personal_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.auth_rate_limits where created_at < now() - interval '2 days';
  delete from public.otp_codes
  where created_at < now() - interval '2 days' and expires_at < now();
$$;

revoke execute on function public.clear_old_personal_data() from public, anon, authenticated;

select cron.schedule('clear-old-personal-data', '41 3 * * *',
  $$select public.clear_old_personal_data()$$);
