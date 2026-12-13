-- Code emails and code tries are limited in the database, one caller at a time (security review
-- 2026-12-13; lessons S-024, S-025, S-026).
-- Before: the server functions counted, then recorded, in separate calls (_shared/otp.ts
-- withinIpLimit, emailLimitMessage, then storeNewCode). Thirty requests fired at once all counted
-- the same "nothing yet" and all went through, so one burst sent about thirty emails to one inbox;
-- a failed record was let through; and an unreadable per-email count read as 0. A stranger who
-- made 15 wrong tries on someone's email locked that person out of sign-up or reset for a day.
-- After:
-- 1. take_rate_slot(key, action, per minute, per hour, per day): counts and records in one step,
--    under a lock per key and action, so callers queue and each one sees the one before. Nothing
--    is recorded when it refuses. Used for every per-address limit (verify, reset, complete-signup,
--    check-email) and for paid identity-check sessions (per account, a day).
-- 2. issue_code(email, kind, code hash, address, action): every check for one code email and the
--    stored code, in one step, one caller at a time:
--      per network address  5 a minute, 30 an hour (a request refused below still counts here)
--      tries left           this address's tries on this email, and the email's ceiling (3.)
--      per email            1 a minute, 5 an hour, per kind of code
--      overall              500 code emails an hour across every email and kind
--    It retires the email's open codes of that kind and stores the new code's hash before the
--    email is sent, and answers {"id": …} or {"refused": "network" | "tries" | "minute" | "hour" |
--    "busy"}. Any error is raised, and the server functions answer 429 (never a quiet yes).
-- 3. take_code_try(email, kind, address): a try counts before the code is checked. An address may
--    make 15 tries a day on one email; every network together 100 a day. So a stranger can lock
--    only their own network out, and the absolute guesses a day on one email stay bounded.
-- Tries are kept in auth_rate_limits keyed by address, with the email only as a hash in the
-- action ('code-try:<kind>:<sha256 of the email>'); the daily job deletes them after 2 days.
-- Server functions to deploy after this: send-otp, send-reset-code, verify-otp, reset-password,
-- complete-signup, check-email, didit-session (they call these; the old ones keep working until
-- then, since nothing they use is removed).
-- Test: supabase/tests/code_send_limits_test.sql, supabase/tests/parallel/code_limits.sh
-- Undo: supabase/rollbacks/20261213200000_code_send_limits.rollback.sql

-- Tries across every network for one email.
create index auth_rate_limits_action_time on public.auth_rate_limits (action, created_at desc);

create function public.take_rate_slot(
  p_key text,
  p_action text,
  p_per_minute integer default null,
  p_per_hour integer default null,
  p_per_day integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(btrim(coalesce(p_key, '')), '') is null or nullif(btrim(coalesce(p_action, '')), '') is null then
    raise exception 'take_rate_slot: a key and an action are needed' using errcode = '22023';
  end if;
  -- Callers for one key and action queue here; each count below then sees the slots taken
  -- before it (a fresh snapshot per statement).
  perform pg_advisory_xact_lock(hashtextextended('rate_slot:' || p_action || ':' || p_key, 0));
  if (p_per_minute is not null and (
        select count(*) from public.auth_rate_limits
        where ip = p_key and action = p_action and created_at > now() - interval '1 minute') >= p_per_minute)
     or (p_per_hour is not null and (
        select count(*) from public.auth_rate_limits
        where ip = p_key and action = p_action and created_at > now() - interval '1 hour') >= p_per_hour)
     or (p_per_day is not null and (
        select count(*) from public.auth_rate_limits
        where ip = p_key and action = p_action and created_at > now() - interval '24 hours') >= p_per_day) then
    return false;
  end if;
  insert into public.auth_rate_limits (ip, action) values (p_key, p_action);
  return true;
end;
$$;

-- The try record's action for one email and kind of code. The email is kept only as a hash.
create function public.code_try_action(p_email text, p_purpose text)
returns text
language sql
stable
set search_path = public
as $$
  select 'code-try:' || p_purpose || ':' || encode(sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex')
$$;

-- True when this address has used its 15 tries on the email today, or every network together
-- has used the email's 100.
create function public.code_out_of_tries(p_email text, p_purpose text, p_key text)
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

create function public.take_code_try(p_email text, p_purpose text, p_key text)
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

create function public.issue_code(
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
  public.take_rate_slot(text, text, integer, integer, integer),
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
from public, anon, authenticated;
grant execute on function
  public.take_rate_slot(text, text, integer, integer, integer),
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
to service_role;
revoke execute on function
  public.code_try_action(text, text),
  public.code_out_of_tries(text, text, text)
from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
