-- Undo 20261213200800_log_in_codes: codes are sign-up and reset codes only again, so nobody can
-- log in with an emailed code. Redeploy the previous send-otp and complete-signup and delete
-- login-with-code first, or log-in requests will be refused with an error.
-- Log-in codes and their try records are deleted (they are worth nothing without the function).
begin;

create or replace function public.take_code_try(p_email text, p_purpose text, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email = '' or p_purpose is null or p_purpose not in ('signup', 'reset')
     or nullif(btrim(coalesce(p_key, '')), '') is null then
    raise exception 'take_code_try: an email, a kind of code and a key are needed' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('code_try:' || public.code_try_action(v_email, p_purpose), 0));
  if public.code_out_of_tries(v_email, p_purpose, p_key) then
    return false;
  end if;
  insert into public.auth_rate_limits (ip, action) values (p_key, public.code_try_action(v_email, p_purpose));
  return true;
end;
$$;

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
     or p_purpose is null or p_purpose not in ('signup', 'reset')
     or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$'
     or nullif(btrim(coalesce(p_key, '')), '') is null
     or nullif(btrim(coalesce(p_action, '')), '') is null then
    raise exception 'issue_code: an email, a kind of code, a code hash, a key and an action are needed'
      using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('issue_code', 0));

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
  if (select count(*) from public.otp_codes where created_at > now() - interval '1 hour') >= 500 then
    return jsonb_build_object('refused', 'busy');
  end if;

  update public.otp_codes set used = true where email = v_email and purpose = p_purpose and not used;
  insert into public.otp_codes (email, purpose, code_hash, expires_at)
  values (v_email, p_purpose, p_code_hash, now() + interval '10 minutes')
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;

revoke execute on function
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
from public, anon, authenticated;
grant execute on function
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
to service_role;

delete from public.otp_codes where purpose = 'login';
delete from public.auth_rate_limits where action like 'code-try:login:%' or action = 'send-otp-login'
  or action = 'login-with-code';
alter table public.otp_codes drop constraint otp_codes_purpose_check;
alter table public.otp_codes
  add constraint otp_codes_purpose_check check (purpose in ('signup', 'reset'));

notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261213200800';

commit;
