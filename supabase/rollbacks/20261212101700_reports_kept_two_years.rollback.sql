-- Undo 20261212101700_reports_kept_two_years: closed reports are kept again with no end date (the
-- privacy policy then says more than is true). Reports already deleted stay deleted. The daily
-- job and the 2-day clean-up of code and network-address records stay as 20261212101600 made them.
begin;

create or replace function public.clear_old_personal_data()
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

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261212101700';

commit;
