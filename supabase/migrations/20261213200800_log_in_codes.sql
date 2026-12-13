-- Log-in codes: an emailed code is the way into an existing account; there are no passwords any
-- more (owner, 2026-12-13).
-- Before: otp_codes held sign-up and reset codes only, and issue_code / take_code_try
-- (20261213200000_code_send_limits) refused any other kind.
-- After: otp_codes.purpose also takes 'login', and both functions accept it with the same limits:
-- per email 1 code a minute and 5 an hour, per network address 5 a minute and 30 an hour (the
-- address limit is kept under its own action, 'send-otp-login'), 15 tries a day per email from one
-- address and 100 from all. Log-in codes are counted, retired and tried apart from sign-up and
-- reset codes.
-- The hourly caps: sign-up and reset codes keep their shared 500 an hour; log-in codes have their
-- own 500 an hour that counts only codes emailed to an account. With no passwords, a log-in code is
-- the only way in: if codes stored for emails with no account (never sent) or a burst of sign-up
-- codes counted, a stranger with a few network addresses could stop everyone logging in.
-- send-otp ({ purpose: 'login' }) stores a log-in code for every valid email, so the limits answer
-- the same whether or not an account has it (lesson S-022), and emails it only when one does.
-- login-with-code tries only the latest open log-in code and answers a one-time sign-in token.
-- The sign-up hook still accepts only a checked SIGN-UP code, so a log-in code can never make an
-- account; and nothing that signs in reads a sign-up code.
-- Server functions to deploy after this: send-otp, complete-signup, login-with-code (new). The
-- live functions keep working until then: nothing they use changes.
-- Test: supabase/tests/log_in_codes_test.sql, supabase/tests/parallel/code_limits.sh
-- Undo: supabase/rollbacks/20261213200800_log_in_codes.rollback.sql

alter table public.otp_codes drop constraint otp_codes_purpose_check;
alter table public.otp_codes
  add constraint otp_codes_purpose_check check (purpose in ('signup', 'reset', 'login'));

create or replace function public.take_code_try(p_email text, p_purpose text, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email = '' or p_purpose is null or p_purpose not in ('signup', 'reset', 'login')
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

-- Unchanged rights, said again: the server functions only.
revoke execute on function
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
from public, anon, authenticated;
grant execute on function
  public.take_code_try(text, text, text),
  public.issue_code(text, text, text, text, text)
to service_role;

notify pgrst, 'reload schema';
