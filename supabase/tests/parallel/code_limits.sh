#!/usr/bin/env bash
# Thirty calls at once can't beat the code limits (20261213200000_code_send_limits; lesson S-026).
# pgTAP runs in one session, so it can't send calls at the same moment; this does, with separate
# connections. Run by `scripts/db.sh local` after the pgTAP files, on the throwaway local database
# only (PSQL is set there). Its rows are committed, so it runs last and deletes them at the end.
set -uo pipefail
: "${PSQL:?run by scripts/db.sh local}"

out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
n=0
failed=0
check() {
  n=$((n + 1))
  if [ "$1" = "$2" ]; then echo "ok $n - $3"; else echo "not ok $n - $3 (got $1, wanted $2)"; failed=1; fi
}
q() { $PSQL -A -t -c "$1"; }
burst() { # burst <file prefix> <sql with %i for the call number>
  local i
  for i in $(seq 1 30); do
    q "${2//%i/$i}" > "$out/$1.$i" 2>&1 &
  done
  wait
}
yes_count() { cat "$out/$1".* | grep -cx t; }
errors() { cat "$out/$1".* | grep -c ERROR; }
tidy() {
  q "delete from public.otp_codes where email like 'par-%@example.invalid';
     delete from public.auth_rate_limits where ip like 'ip:par-%' or ip like 'user:par-%';" > /dev/null
}

tidy

# One email from one network, thirty at once: one code email. (Since 20261213200900_code_requests
# the per email limits count each network on its own, so other networks never hold the person up.)
burst one "select public.issue_code('par-one@example.invalid', 'reset', repeat('a', 64), 'ip:par-one', 'send-reset-code') ? 'id'"
check "$(yes_count one)" 1 "30 parallel requests for one email send 1 code"
check "$(errors one)" 0 "and none of them fails"
check "$(q "select count(*) from public.otp_codes where email = 'par-one@example.invalid'")" 1 "one code is stored"

# The same for log-in codes (20261213200800_log_in_codes): one email, one network, one code.
burst login "select public.issue_code('par-login@example.invalid', 'login', repeat('c', 64), 'ip:par-login', 'send-otp-login') ? 'id'"
check "$(yes_count login)" 1 "30 parallel log-in requests for one email send 1 code"
check "$(errors login)" 0 "and none of them fails"

# One network address, thirty emails, all at once: five code emails (5 a minute per address).
burst net "select public.issue_code('par-net' || %i || '@example.invalid', 'signup', repeat('b', 64), 'ip:par-net', 'send-otp') ? 'id'"
check "$(yes_count net)" 5 "30 parallel requests from one address send 5 codes"
check "$(q "select count(*) from public.auth_rate_limits where ip = 'ip:par-net' and action = 'send-otp'")" 5 \
  "and the address holds exactly 5 slots"

# One address checking codes: 5 a minute.
burst slot "select public.take_rate_slot('ip:par-verify', 'verify-otp', 5, 10)"
check "$(yes_count slot)" 5 "30 parallel tries from one address get 5 slots"

# One email's tries from one address: 10 a day (20261213200900_code_requests).
burst try "select public.take_code_try('par-try@example.invalid', 'signup', 'ip:par-try')"
check "$(yes_count try)" 10 "30 parallel tries on one email from one address get 10"
burst logintry "select public.take_code_try('par-try@example.invalid', 'login', 'ip:par-try')"
check "$(yes_count logintry)" 10 "and 10 log-in tries, counted apart from the sign-up ones"

# Paid identity checks: 5 a day per account.
burst paid "select public.take_rate_slot('user:par-account', 'didit-session', null, null, 5)"
check "$(yes_count paid)" 5 "30 parallel identity-check starts for one account get 5"

tidy
echo "1..$n"
exit $failed
