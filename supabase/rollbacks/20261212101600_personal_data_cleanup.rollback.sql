-- Undo 20261212101600_personal_data_cleanup: code and network-address records are kept again
-- with no end date (the privacy policy then says more than is true). Rows already deleted stay
-- deleted. Sign-up, reset and the send limits are untouched.
begin;

select cron.unschedule('clear-old-personal-data');
drop function if exists public.clear_old_personal_data();

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261212101600';

commit;
