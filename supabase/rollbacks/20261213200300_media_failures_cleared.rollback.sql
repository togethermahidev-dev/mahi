-- Undo 20261213200300_media_failures_cleared: missed media cleaning records are kept with no end
-- date again, also after the account is deleted. Records already deleted stay deleted.
begin;

drop trigger if exists forget_media_clean_failures on public.profiles;
drop function if exists public.forget_media_clean_failures();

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

delete from supabase_migrations.schema_migrations where version = '20261213200300';

commit;
