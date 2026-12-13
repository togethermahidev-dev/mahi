-- Each emailed code belongs to the request that asked for it, and nobody on another network can
-- stop a person getting or using their own code (security review 2026-12-13, findings H1 and M1).
-- Before (20261213200000_code_send_limits, 20261213200800_log_in_codes): a stranger with no
-- account could lock anyone out of logging in for a day. About 100 wrong tries on someone's email
-- from 7 addresses filled the email's 100-a-day ceiling across every network, and then no code was
-- sent or checked from anywhere; or one address asked for 5 log-in codes in 5 minutes and the
-- email's 5-an-hour limit refused everyone for the hour. A new code also retired every open code
-- for the email, so a stranger could keep cancelling the person's code. And 500 log-in codes an
-- hour overall let ~100 real emails asked for from 17 addresses stop every log-in.
-- After:
-- 1. otp_codes.request_id: a random id the server makes with every code and hands back from
--    send-otp. Checking a code needs it (login-with-code always; verify-otp and complete-signup
--    when the app sends it), and a code is tried only against its own request: five tries a code.
--    A stranger never learns the person's request id, so they can neither guess at nor use up the
--    person's code. otp_codes.network_hash: a hash of the network the code was asked from.
-- 2. Every refusal counts only the caller's own network: per address 5 a minute and 30 an hour;
--    per email from this network 1 code a minute and 5 an hour; tries per email from this network
--    10 a day (was 15, with a 100-a-day ceiling across all networks, now gone). A new code retires
--    only the open codes asked from the same network.
-- 3. Across networks nothing is refused; issue_code answers an "alert" for staff (the server
--    function's problem report): "email" from 20 codes for one email in an hour, "busy" past 500
--    log-in codes emailed to accounts in an hour. Log-in codes have no overall refusal any more.
--    Sign-up and reset codes keep their 500-an-hour refusal (a sign-up code is emailed to any
--    address, so that cap bounds the mail a stranger can make us send).
-- Guessing: one try is one in a million (each try meets exactly one code). 10 tries a day per email
-- per network is 1 in 100,000 a day per network; passing 1 in 10,000 a day on one account takes
-- more than 10 networks aimed at it, and staff hear of it from the alerts. (docs/security.md)
-- Server functions to deploy after this: send-otp, verify-otp, complete-signup, login-with-code.
-- Until then the live ones keep working (the new columns fill themselves; old answers gain a key).
-- Test: supabase/tests/code_requests_test.sql
-- Undo: supabase/rollbacks/20261213200900_code_requests.rollback.sql

alter table public.otp_codes
  add column request_id uuid not null default gen_random_uuid(),
  add column network_hash text;
create unique index otp_codes_request_id on public.otp_codes (request_id);
create index otp_codes_email_network on public.otp_codes (email, purpose, network_hash, created_at desc);

-- The hash kept for a network address; the server functions make the same one (otp.ts networkHash).
create function public.code_network_hash(p_key text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')
$$;

-- Out of tries: this address has used its 10 on the email today. Other networks never count.
create or replace function public.code_out_of_tries(p_email text, p_purpose text, p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (select count(*) from public.auth_rate_limits
          where ip = p_key and action = public.code_try_action(p_email, p_purpose)
            and created_at > now() - interval '24 hours') >= 10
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
  v_net text := public.code_network_hash(p_key);
  v_id uuid;
  v_request uuid;
  v_alert text;
begin
  if v_email = '' or length(v_email) > 254
     or p_purpose is null or p_purpose not in ('signup', 'reset', 'login')
     or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$'
     or nullif(btrim(coalesce(p_key, '')), '') is null
     or nullif(btrim(coalesce(p_action, '')), '') is null then
    raise exception 'issue_code: an email, a kind of code, a code hash, a key and an action are needed'
      using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('issue_code', 0));

  -- The address's slot is taken first and kept even when a check below refuses.
  if not public.take_rate_slot(p_key, p_action, 5, 30) then
    return jsonb_build_object('refused', 'network');
  end if;
  if public.code_out_of_tries(v_email, p_purpose, p_key) then
    return jsonb_build_object('refused', 'tries');
  end if;
  if (select count(*) from public.otp_codes
      where email = v_email and purpose = p_purpose and network_hash = v_net
        and created_at > now() - interval '1 minute') >= 1 then
    return jsonb_build_object('refused', 'minute');
  end if;
  if (select count(*) from public.otp_codes
      where email = v_email and purpose = p_purpose and network_hash = v_net
        and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('refused', 'hour');
  end if;
  if p_purpose <> 'login' and (select count(*) from public.otp_codes
      where purpose in ('signup', 'reset') and created_at > now() - interval '1 hour') >= 500 then
    return jsonb_build_object('refused', 'busy');
  end if;

  -- Alerts only: never a refusal.
  if (select count(*) from public.otp_codes
      where email = v_email and purpose = p_purpose and created_at > now() - interval '1 hour') >= 20 then
    v_alert := 'email';
  elsif p_purpose = 'login' and (select count(*) from public.otp_codes c
      where c.purpose = 'login' and c.created_at > now() - interval '1 hour'
        and exists (select 1 from auth.users u where lower(u.email) = c.email)) >= 500 then
    v_alert := 'busy';
  end if;

  update public.otp_codes set used = true
  where email = v_email and purpose = p_purpose and not used and network_hash = v_net;
  insert into public.otp_codes (email, purpose, code_hash, expires_at, network_hash)
  values (v_email, p_purpose, p_code_hash, now() + interval '10 minutes', v_net)
  returning id, request_id into v_id, v_request;
  return jsonb_strip_nulls(jsonb_build_object('id', v_id, 'request_id', v_request, 'alert', v_alert));
end;
$$;

revoke execute on function public.issue_code(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.issue_code(text, text, text, text, text) to service_role;
revoke execute on function public.code_out_of_tries(text, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.code_network_hash(text) from public, anon, authenticated;
grant execute on function public.code_network_hash(text) to service_role;

notify pgrst, 'reload schema';
