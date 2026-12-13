-- Undo 20261213200000_code_send_limits: code emails and tries go back to the server functions'
-- own counts (count, then record, in separate calls), which a burst of parallel requests beats.
-- Redeploy the previous send-otp, send-reset-code, verify-otp, reset-password, complete-signup,
-- check-email and didit-session first, or they will call functions that no longer exist.
-- Try records already written stay until the daily job deletes them.
begin;

drop function if exists public.issue_code(text, text, text, text, text);
drop function if exists public.take_code_try(text, text, text);
drop function if exists public.code_out_of_tries(text, text, text);
drop function if exists public.code_try_action(text, text);
drop function if exists public.take_rate_slot(text, text, integer, integer, integer);
drop index if exists public.auth_rate_limits_action_time;

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261213200000';

commit;
