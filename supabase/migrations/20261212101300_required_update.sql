-- Required update: next to the store-version gate, a minimum over-the-air update number per
-- platform. An update number counts the updates for one store version and starts again at 0 with
-- each native build, so the minimum applies only to apps on exactly min_update_version; a newer
-- store build is never held back by an old update number. All three start empty (no minimum), so
-- nothing changes for anyone until the owner sets them. The app decides what to do with them, the
-- same way it reads the other gate values (including gate_enabled).
-- Test: supabase/tests/required_update_test.sql
-- Undo: supabase/rollbacks/20261212101300_required_update.rollback.sql

alter table public.app_config
  add column min_update_ios int
    constraint app_config_min_update_ios_not_negative check (min_update_ios >= 0),
  add column min_update_android int
    constraint app_config_min_update_android_not_negative check (min_update_android >= 0),
  add column min_update_version text
    constraint app_config_min_update_version_semver check (min_update_version ~ '^\d+\.\d+\.\d+$');

create or replace function public.get_app_gate(p_platform text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'enabled', c.gate_enabled,
    'min_version', case p_platform when 'ios' then c.min_version_ios else c.min_version_android end,
    'min_build', case p_platform when 'ios' then c.min_build_ios else c.min_build_android end,
    'store_url', case p_platform when 'ios' then c.store_url_ios else c.store_url_android end,
    'message', c.gate_message,
    'min_update', case p_platform when 'ios' then c.min_update_ios else c.min_update_android end,
    'min_update_version', c.min_update_version)
  from public.app_config c
  where p_platform in ('ios', 'android');
$$;

revoke execute on function public.get_app_gate(text) from public;
grant execute on function public.get_app_gate(text) to anon, authenticated;
