-- Undo 20261213200900_code_requests: back to one open code per email and the limits across every
-- network (20261213200800_log_in_codes). Deploy the earlier send-otp, verify-otp, complete-signup
-- and login-with-code first: the new ones read request_id.
begin;
drop function public.code_network_hash(text);
drop index if exists public.otp_codes_email_network;
drop index if exists public.otp_codes_request_id;
alter table public.otp_codes drop column request_id, drop column network_hash;

create or replace function public.code_out_of_tries(p_email text, p_purpose text, p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (select count(*) from public.auth_rate_limits
          where ip = p_key and action = public.code_try_action(p_email, p_purpose)
            and created_at > now() - interval '24 hours') >= 15
      or (select count(*) from public.auth_rate_limits
          where action = public.code_try_action(p_email, p_purpose)
            and created_at > now() - interval '24 hours') >= 100
$$;
revoke execute on function public.code_out_of_tries(text, text, text) from public, anon, authenticated, service_role;

create or replace function public.issue_code(
  p_email text,
  p_purpose text,
  p_code_hash text,
  p_key text,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if v_email = '' or length(v_email) > 254
     or p_purpose is null or p_purpose not in ('signup', 'reset', 'login')
     or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$'
     or nullif(btrim(coalesce(p_key, '')), '') is null
     or nullif(btrim(coalesce(p_action, '')), '') is null then
    raise exception 'issue_code: an email, a kind of code, a code hash, a key and an action are needed'
      using errcode = '22023';
  end if;
  -- One code email at a time, everywhere: the per-email and overall counts below then always
  -- include the codes stored just before.
  perform pg_advisory_xact_lock(hashtextextended('issue_code', 0));

  -- The address's slot is taken first and kept even when a check below refuses, so asking for
  -- codes for many emails from one address is limited too.
  if not public.take_rate_slot(p_key, p_action, 5, 30) then
    return jsonb_build_object('refused', 'network');
  end if;
  if public.code_out_of_tries(v_email, p_purpose, p_key) then
    return jsonb_build_object('refused', 'tries');
  end if;
  if (select count(*) from public.otp_codes
      where email = v_email and purpose = p_purpose and created_at > now() - interval '1 minute') >= 1 then
    return jsonb_build_object('refused', 'minute');
  end if;
  if (select count(*) from public.otp_codes
      where email = v_email and purpose = p_purpose and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('refused', 'hour');
  end if;
  if p_purpose = 'login' then
    if (select count(*) from public.otp_codes c
        where c.purpose = 'login' and c.created_at > now() - interval '1 hour'
          and exists (select 1 from auth.users u where lower(u.email) = c.email)) >= 500 then
      return jsonb_build_object('refused', 'busy');
    end if;
  elsif (select count(*) from public.otp_codes
         where purpose in ('signup', 'reset') and created_at > now() - interval '1 hour') >= 500 then
    return jsonb_build_object('refused', 'busy');
  end if;

  update public.otp_codes set used = true where email = v_email and purpose = p_purpose and not used;
  insert into public.otp_codes (email, purpose, code_hash, expires_at)
  values (v_email, p_purpose, p_code_hash, now() + interval '10 minutes')
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke execute on function public.issue_code(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.issue_code(text, text, text, text, text) to service_role;
delete from supabase_migrations.schema_migrations where version = '20261213200900';
notify pgrst, 'reload schema';
commit;
