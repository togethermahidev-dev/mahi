-- Write rights nobody uses are closed (security review, 2026-10-15). Supabase grants every table to
-- `authenticated` by default; each right below was already refused by its table's rules (no policy
-- allows it), so nothing the app does changes. Closing the right as well means a rule added by
-- mistake later can't open it. Accounts are deleted by the delete-account function (service role),
-- never by the app.
-- Test: supabase/tests/close_unused_writes_test.sql
-- Undo: supabase/rollbacks/20261015120000_close_unused_writes.rollback.sql

revoke insert, update, delete, truncate on public.app_config from authenticated;
revoke update, truncate on public.post_likes from authenticated;
revoke update, truncate on public.comment_likes from authenticated;
revoke update, truncate on public.user_blocks from authenticated;
revoke delete, truncate on public.profiles from authenticated;
