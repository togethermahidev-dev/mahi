#!/usr/bin/env bash
# Production database helper — works without Docker.
#
#   scripts/db.sh backup            schema + data dump into supabase/backups/ (gitignored)
#   scripts/db.sh test [file ...]   run pgTAP tests (default: supabase/tests/*.sql); each rolls back
#   scripts/db.sh local [tests...]  replay all migrations on a local Postgres 17 and run tests
#   scripts/db.sh try <files...>    run migrations + tests in one transaction, then roll it all back
#   scripts/db.sh check <files...>  what try checks first, without connecting
#   scripts/db.sh push [--dry-run]  push new migrations with the Supabase CLI (needs a backup under 60 min)
#
# The password is read from ~/.pgpass (chmod 600), never from this repo. The line looks like:
#   aws-1-eu-west-2.pooler.supabase.com:5432:postgres:postgres.pzepodsppqtvptzmwxzs:<password>
set -euo pipefail
cd "$(dirname "$0")/.."

# try runs every file inside ONE transaction on production. A top-level end/abort/commit/rollback
# (other than the plain begin;/commit;/rollback; lines try removes), a prepare transaction, or a
# psql backslash command (\c, \!, \i…) would end or escape it, so such a file is refused before
# connecting. Only text outside quotes counts: the end; lines inside a $$ … $$ (or $tag$ … $tag$)
# function body are fine. A file whose quote or comment is never closed is refused too.
check_top_level() {
  local f bad=0
  for f in "$@"; do
    [ -r "$f" ] || { echo "Cannot read $f" >&2; bad=1; continue; }
    awk -v file="$f" '
      function refuse(n, why) { printf "Refused: %s line %d: %s\n", file, n, why > "/dev/stderr"; bad = 1 }
      function ident(ch) { return ch ~ /[A-Za-z0-9_$]/ }
      function stmt_end(   s) {
        s = stmt
        gsub(/[[:space:]]+/, " ", s); sub(/^ /, "", s); sub(/ $/, "", s)
        if (s ~ /^(end|abort|commit)([^a-z0-9_$]|$)/ ||
            (s ~ /^rollback([^a-z0-9_$]|$)/ && s !~ /^rollback( work| transaction)? to /) ||
            s ~ /^prepare transaction([^a-z0-9_$]|$)/)
          refuse(stmt_line, "\"" s "\" would end the try transaction on production")
        stmt = ""; stmt_line = 0
      }
      function add(ch) {
        if (stmt_line == 0 && ch !~ /[[:space:]]/) stmt_line = FNR
        stmt = stmt tolower(ch)
      }
      BEGIN { st = "N"; stmt = ""; stmt_line = 0; bad = 0 }
      # The plain lines try removes (same pattern as its grep) never reach the database.
      tolower($0) ~ /^[[:space:]]*(begin|rollback|commit)[[:space:]]*;[[:space:]]*$/ { next }
      {
        line = $0; n = length(line)
        for (i = 1; i <= n; i++) {
          c = substr(line, i, 1)
          if (st == "D") {
            if (substr(line, i, length(tag)) == tag) { i += length(tag) - 1; st = "N" }
            continue
          }
          if (st == "S" || st == "E") {
            if (st == "E" && c == "\\") { i++; continue }
            if (c == "\047") { if (substr(line, i + 1, 1) == "\047") i++; else st = "N" }
            continue
          }
          if (st == "I") {
            if (c == "\"") { if (substr(line, i + 1, 1) == "\"") i++; else st = "N" }
            continue
          }
          if (st == "C") {
            if (c == "\\") refuse(FNR, "a backslash outside a quoted string")
            if (substr(line, i, 2) == "/*") { depth++; i++ }
            else if (substr(line, i, 2) == "*/") { depth--; i++; if (depth == 0) st = "N" }
            continue
          }
          # Outside any quote or comment.
          if (c == "\\") { refuse(FNR, "a psql backslash command"); continue }
          if (substr(line, i, 2) == "--") {
            if (index(substr(line, i), "\\")) refuse(FNR, "a backslash outside a quoted string")
            break
          }
          if (substr(line, i, 2) == "/*") { st = "C"; depth = 1; i++; continue }
          prev = i > 1 ? substr(line, i - 1, 1) : ""
          if (c == "\047") {
            st = (prev ~ /[eE]/ && !(i > 2 && ident(substr(line, i - 2, 1)))) ? "E" : "S"
            add(" "); continue
          }
          if (c == "\"") { st = "I"; add(" "); continue }
          if (c == "$" && !ident(prev) && match(substr(line, i), /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/)) {
            tag = substr(line, i, RLENGTH); i += RLENGTH - 1; st = "D"; add(" "); continue
          }
          if (c == ";") { stmt_end(); continue }
          add(c)
        }
        if (st == "N") add(" ")
      }
      END {
        if (st != "N") refuse(FNR, "a quote or comment is not closed by the end of the file")
        else stmt_end()
        exit bad
      }
    ' "$f" || bad=1
  done
  [ $bad -eq 0 ] || echo "Nothing was run. Remove those lines (or move them inside the function body they belong to)." >&2
  return $bad
}

HOST=aws-1-eu-west-2.pooler.supabase.com
PORT=5432
DB=postgres
DB_USER=postgres.pzepodsppqtvptzmwxzs
CONN="host=$HOST port=$PORT dbname=$DB user=$DB_USER sslmode=require"

case "${1:-}" in
  backup)
    # The dumps hold every account (the auth schema): readable by the owner only.
    umask 077
    ts=$(date -u +%Y%m%d%H%M%S)
    mkdir -p supabase/backups
    pg_dump "$CONN" --schema-only --no-owner --no-privileges --schema=public \
      -f "supabase/backups/${ts}_schema.sql"
    pg_dump "$CONN" --data-only --no-owner --no-privileges \
      --schema=public --schema=auth --schema=storage --schema=supabase_migrations \
      -f "supabase/backups/${ts}_data.sql"
    ls -l supabase/backups/"${ts}"_*
    ;;
  test)
    shift
    files=("$@")
    [ ${#files[@]} -eq 0 ] && files=(supabase/tests/*.sql)
    failed=0
    for f in "${files[@]}"; do
      out=$(psql "$CONN" -X -q -A -t -v ON_ERROR_STOP=1 -f "$f" 2>&1) || failed=1
      echo "== $f"
      echo "$out"
      echo "$out" | grep -qE '^not ok|Looks like you failed|ERROR' && failed=1
    done
    exit $failed
    ;;
  local)
    # Replay every migration on a throwaway local Postgres 17 (with Supabase stand-ins from
    # supabase/tests/local/stubs.sql), then run the pgTAP tests. Never touches Supabase.
    shift
    # Homebrew's path by default; CI (and anyone on Linux) sets PGBIN to its own.
    PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}"
    # Separate copies can run at once: give each its own LOCAL_PG_DIR and LOCAL_PG_PORT.
    DATA="${LOCAL_PG_DIR:-${TMPDIR:-/tmp}/mahi-local-pg}"
    LPORT="${LOCAL_PG_PORT:-54329}"
    [ -x "$PGBIN/postgres" ] || {
      echo "No Postgres 17 at $PGBIN." >&2
      echo "  macOS: brew install postgresql@17 pgtap" >&2
      echo "  elsewhere: set PGBIN to the bin directory of a Postgres 17 with pgTAP" >&2
      exit 1
    }
    [ -d "$DATA" ] || "$PGBIN/initdb" -D "$DATA" -A trust -U postgres >/dev/null
    "$PGBIN/pg_ctl" -D "$DATA" -o "-p $LPORT -k $DATA" -l "$DATA/log" -w start >/dev/null
    trap '"$PGBIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null' EXIT
    L="$PGBIN/psql -X -q -h $DATA -p $LPORT -U postgres -v ON_ERROR_STOP=1"
    $L -d postgres -c 'drop database if exists mahi_test' -c 'create database mahi_test' >/dev/null
    $L -d mahi_test -c 'alter database mahi_test set search_path = "$user", public, extensions' >/dev/null
    $L -d mahi_test -f supabase/tests/local/stubs.sql >/dev/null
    for f in supabase/migrations/*.sql; do
      grep -viE '^\s*create extension if not exists (pg_cron|pg_net)' "$f" \
        | $L -d mahi_test >/dev/null 2>"$DATA/err" || { echo "FAILED: $f"; cat "$DATA/err"; exit 1; }
    done
    echo "migrations: $(ls supabase/migrations/*.sql | wc -l | tr -d ' ') applied"
    # The parallel checks (supabase/tests/parallel/*.sh) open many connections at once and commit
    # their rows, so they run last, and only here, never on the live database.
    files=("$@")
    [ ${#files[@]} -eq 0 ] && files=(supabase/tests/*.sql supabase/tests/parallel/*.sh)
    failed=0
    for f in "${files[@]}"; do
      case "$f" in
        *.sh) out=$(PSQL="$L -d mahi_test" bash "$f" 2>&1) || failed=1 ;;
        *) out=$($L -d mahi_test -A -t -f "$f" 2>&1) || failed=1 ;;
      esac
      echo "== $f"
      echo "$out"
      echo "$out" | grep -qE '^not ok|Looks like you failed|ERROR' && failed=1
    done
    exit $failed
    ;;
  try)
    # Dry run on production: migrations + tests in ONE transaction that is always rolled back.
    # Each test file runs inside its own savepoint, because pgTAP allows one plan() per
    # transaction and rolling back to the savepoint clears it for the next file.
    shift
    [ $# -gt 0 ] || { echo "usage: scripts/db.sh try <migration.sql ...> <test.sql ...>" >&2; exit 1; }
    check_top_level "$@" || exit 1
    out=$(
      {
        echo 'begin;'
        n=0
        for f in "$@"; do
          case "$f" in
            */tests/*) n=$((n + 1)); echo "savepoint t$n;" ;;
          esac
          grep -viE '^\s*(begin|rollback|commit)\s*;\s*$' "$f"; echo
          case "$f" in
            */tests/*) echo "rollback to savepoint t$n;" ;;
          esac
        done
        echo 'rollback;'
      } | psql "$CONN" -X -q -A -t -v ON_ERROR_STOP=1 2>&1
    ) || { echo "$out"; exit 1; }
    echo "$out"
    echo "$out" | grep -qE '^not ok|Looks like you failed|ERROR' && exit 1
    exit 0
    ;;
  check)
    shift
    [ $# -gt 0 ] || { echo "usage: scripts/db.sh check <file.sql ...>" >&2; exit 1; }
    check_top_level "$@"
    ;;
  push)
    shift
    # The password never goes on the command line or into the environment (both show in the
    # process list): the address below has no password, and the database tool reads ~/.pgpass
    # itself, as psql and pg_dump do. That file must be private, or the tool ignores it.
    pgpass="$HOME/.pgpass"
    awk -F: -v h="$HOST" -v p="$PORT" -v u="$DB_USER" '$1==h && $2==p && $4==u {f=1; exit} END {exit !f}' \
      "$pgpass" 2>/dev/null || { echo "No password for $DB_USER in ~/.pgpass" >&2; exit 1; }
    [ "$(ls -ln "$pgpass" | cut -c5-10)" = "------" ] || { echo "~/.pgpass must be private: chmod 600 ~/.pgpass" >&2; exit 1; }
    # A real push needs a whole backup under 60 minutes old (scripts/db.sh backup), as the guard
    # asks: a schema dump and a data dump from the same run, both non-empty.
    dry=0
    for a in "$@"; do [ "$a" = --dry-run ] && dry=1; done
    if [ $dry -eq 0 ]; then
      whole=""
      for s in $(find supabase/backups -type f -name '*_schema.sql' -mmin -60 -size +0 2>/dev/null); do
        d="${s%_schema.sql}_data.sql"
        if [ -n "$(find "$d" -mmin -60 -size +0 2>/dev/null)" ]; then whole="$s"; break; fi
      done
      if [ -z "$whole" ]; then
        echo "Take a backup first (scripts/db.sh backup): no schema and data dump pair in supabase/backups/ is under 60 minutes old and non-empty." >&2
        exit 1
      fi
    fi
    # Database tool 3+: --remote=<address> (its old name --db-url goes in version 4; 3 pushes to a
    # local database when no target is given).
    supabase db push --remote="postgresql://$DB_USER@$HOST:$PORT/$DB" "$@"
    ;;
  *)
    sed -n 2,12p "$0"
    exit 1
    ;;
esac
