#!/usr/bin/env bash
# Local-only RLS check for the Supabase migration chain and the pending migrations.
#
# Starts a throwaway Postgres 16 cluster, creates the Supabase surface stub
# (rls_pending.sql, phase run_stub), applies every up migration in
# supabase/migrations/ in filename order, then the up migrations in
# supabase/migrations-pending/, then runs the assertions (phase run_assert).
# Never connects to a Supabase project.
#
# Env overrides:
#   BASELINE_DIR  applied chain (default: supabase/migrations)
#   PENDING_DIR   pending migrations (default: supabase/migrations-pending)
#   PG_BIN        Postgres 16 bin directory (default: /usr/lib/postgresql/16/bin)
#
# Exit: 0 all checks pass; 1 a migration failed to apply; 3 a check failed
#       (psql ON_ERROR_STOP); 2 Postgres 16 is not available (nothing was run).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
baseline_dir="${BASELINE_DIR:-$repo/supabase/migrations}"
pending_dir="${PENDING_DIR:-$repo/supabase/migrations-pending}"
pg_bin="${PG_BIN:-/usr/lib/postgresql/16/bin}"

if [ ! -x "$pg_bin/initdb" ] || [ ! -x "$pg_bin/pg_ctl" ]; then
  pg_bin="$(dirname "$(command -v initdb || true)")"
fi
for tool in "$pg_bin/initdb" "$pg_bin/pg_ctl"; do
  if [ ! -x "$tool" ]; then
    echo "postgres 16 not found (looked for $tool). Nothing was run." >&2
    exit 2
  fi
done
if ! command -v psql >/dev/null 2>&1; then
  echo "psql not found. Nothing was run." >&2
  exit 2
fi

tmp="$(mktemp -d)"
mkdir "$tmp/sock"
as_root=0
[ "$(id -u)" = 0 ] && as_root=1

run_pg() {
  if [ "$as_root" = 1 ]; then
    runuser -u postgres -- "$@"
  else
    "$@"
  fi
}

cleanup() {
  run_pg "$pg_bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

# The server runs as postgres (it refuses root); this script connects over the
# socket with trust auth, so the repo files are read by the invoking user.
if [ "$as_root" = 1 ]; then
  chown postgres "$tmp" "$tmp/sock"
fi
export PGHOST="$tmp/sock" PGUSER=postgres

if ! run_pg "$pg_bin/initdb" -D "$tmp/data" -U postgres --auth=trust -E UTF8 \
     >"$tmp/initdb.log" 2>&1; then
  cat "$tmp/initdb.log" >&2
  echo "initdb failed. Nothing was run." >&2
  exit 2
fi
if ! run_pg "$pg_bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -w \
     -o "-k $tmp/sock -c listen_addresses=''" start >/dev/null; then
  cat "$tmp/server.log" >&2 || true
  echo "postgres failed to start. Nothing was run." >&2
  exit 2
fi

psql_run() {
  psql -X -q -v ON_ERROR_STOP=1 "$@"
}

major="$(psql_run -tA -c "select current_setting('server_version_num')::int / 10000")"
if [ "$major" != "16" ]; then
  echo "expected Postgres 16, server reports major $major. Nothing was run." >&2
  exit 2
fi
echo "postgres $major (local throwaway cluster)"

psql_run -v run_stub=1 -v run_assert=0 -f "$here/rls_pending.sql"

# Applies every up migration in a directory, in filename order. Skips *.down.sql.
apply_dir() {
  local label="$1" dir="$2" applied=0 file
  while IFS= read -r file; do
    if ! psql_run -f "$file" >"$tmp/apply.log" 2>&1; then
      cat "$tmp/apply.log" >&2
      echo "APPLY FAILED ($label): $file" >&2
      exit 1
    fi
    applied=$((applied + 1))
  done < <(find "$dir" -maxdepth 1 -name '*.sql' ! -name '*.down.sql' -print \
             | LC_ALL=C sort)
  echo "applied $applied up migration(s) from $label"
}

apply_dir "baseline chain" "$baseline_dir"
apply_dir "pending" "$pending_dir"

psql_run -v run_stub=0 -v run_assert=1 -f "$here/rls_pending.sql"
