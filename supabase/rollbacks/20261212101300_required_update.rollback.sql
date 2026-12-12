-- Undo 20261212101300_required_update: get_app_gate as 20260923231000_version_gate, and the three
-- required-update columns go (any values the owner set are lost).
begin;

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
    'message', c.gate_message)
  from public.app_config c
  where p_platform in ('ios', 'android');
$$;

revoke execute on function public.get_app_gate(text) from public;
grant execute on function public.get_app_gate(text) to anon, authenticated;

alter table public.app_config
  drop column min_update_ios,
  drop column min_update_android,
  drop column min_update_version;

commit;
