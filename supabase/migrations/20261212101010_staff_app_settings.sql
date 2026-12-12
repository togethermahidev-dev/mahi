-- App settings in the staff portal: the server values staff may tune (public.app_config), read by
-- any staff member and changed only by an admin with the authenticator code. Each change is
-- range-checked, needs a note, and is written to the audit log with the old and new value.
-- Version numbers, the update gate, switches and addresses are not on the list: those stay with
-- the owner.
-- 1. app_setting_rules: the list, in one place. Each setting's unit (minutes, hours, days or a
--    plain count) and its range. Internal.
-- 2. staff_get_app_settings: every setting on the list, its value in its unit, and its range.
-- 3. staff_set_app_setting: change one; answers the old and new value.
-- The audit log takes a new target type, 'setting'; target_id is a fixed id per setting.
-- Test: supabase/tests/staff_app_settings_test.sql
-- Undo: supabase/rollbacks/20261212101010_staff_app_settings.rollback.sql

alter table public.moderation_actions drop constraint moderation_actions_target_type_check;
alter table public.moderation_actions add constraint moderation_actions_target_type_check
  check (target_type in ('user', 'post', 'comment', 'message', 'report', 'staff', 'setting'));

-- 1. The list. A new tunable setting is one more row here.
create function public.app_setting_rules()
returns table (key text, unit text, min_value int, max_value int)
language sql
immutable
set search_path = public
as $$
  values
    ('tag_window', 'hours', 24, 168),
    ('answer_grace', 'minutes', 0, 60),
    ('invite_ttl', 'days', 1, 7),
    ('quiet_post_after', 'days', 1, 14),
    ('unlock_window', 'hours', 1, 72),
    ('feed_lock_warning_lead', 'minutes', 5, 360),
    ('nudge_days', 'count', 1, 30),
    ('resend_after', 'hours', 1, 168),
    ('max_resends', 'count', 0, 10),
    ('max_open_invites', 'count', 1, 50),
    ('push_stale_after', 'minutes', 5, 1440),
    ('contact_match_calls_per_hour', 'count', 1, 100)
$$;

-- A setting's current value in its unit. Internal.
create function public.app_setting_value(p_key text, p_unit text)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v int;
begin
  if p_unit = 'count' then
    execute format('select %I from public.app_config', p_key) into v;
  else
    execute format('select floor(extract(epoch from %I) / $1)::int from public.app_config', p_key)
      into v using case p_unit when 'minutes' then 60 when 'hours' then 3600 else 86400 end;
  end if;
  return v;
end;
$$;

-- 2. Any staff member (with the authenticator code) reads them.
create function public.staff_get_app_settings()
returns table (key text, value int, unit text, min_value int, max_value int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_staff();
  return query
    select r.key, public.app_setting_value(r.key, r.unit), r.unit, r.min_value, r.max_value
    from public.app_setting_rules() r;
end;
$$;

-- 3. An admin changes one, inside its range, with a note for the audit log.
create function public.staff_set_app_setting(p_key text, p_value int, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rule record;
  v_from int;
begin
  perform public.require_staff(true);
  select * into v_rule from public.app_setting_rules() r where r.key = p_key;
  if not found then
    raise exception 'that setting can''t be changed here' using errcode = '22023';
  end if;
  if p_value is null or p_value < v_rule.min_value or p_value > v_rule.max_value then
    raise exception '% must be % to %', replace(p_key, '_', ' '), v_rule.min_value,
      v_rule.max_value || case when v_rule.unit = 'count' then '' else ' ' || v_rule.unit end
      using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  v_from := public.app_setting_value(p_key, v_rule.unit);
  if v_rule.unit = 'count' then
    execute format('update public.app_config set %I = $1', p_key) using p_value;
  else
    execute format('update public.app_config set %I = make_interval(mins => $1)', p_key)
      using p_value * case v_rule.unit when 'minutes' then 1 when 'hours' then 60 else 1440 end;
  end if;
  perform public.log_moderation_action('set_app_setting', 'setting', md5('app_config.' || p_key)::uuid, null,
    btrim(p_reason), jsonb_build_object('key', p_key, 'from', v_from, 'to', p_value, 'unit', v_rule.unit));
  return jsonb_build_object('key', p_key, 'from', v_from, 'to', p_value, 'unit', v_rule.unit);
end;
$$;

revoke execute on function
  public.app_setting_rules(),
  public.app_setting_value(text, text),
  public.staff_get_app_settings(),
  public.staff_set_app_setting(text, int, text)
from public, anon, authenticated;
grant execute on function
  public.staff_get_app_settings(),
  public.staff_set_app_setting(text, int, text)
to authenticated;

notify pgrst, 'reload schema';
