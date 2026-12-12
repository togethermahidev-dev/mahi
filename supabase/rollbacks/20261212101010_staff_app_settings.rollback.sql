-- Undo 20261212101010_staff_app_settings: the staff portal can no longer read or change app
-- settings. Values already changed stay as they are. Audit rows for setting changes are kept: the
-- earlier target-type rule comes back without checking them.
begin;

drop function public.staff_set_app_setting(text, int, text);
drop function public.staff_get_app_settings();
drop function public.app_setting_value(text, text);
drop function public.app_setting_rules();

alter table public.moderation_actions drop constraint moderation_actions_target_type_check;
alter table public.moderation_actions add constraint moderation_actions_target_type_check
  check (target_type in ('user', 'post', 'comment', 'message', 'report', 'staff')) not valid;

delete from supabase_migrations.schema_migrations where version = '20261212101010';

notify pgrst, 'reload schema';

commit;
