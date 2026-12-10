#!/usr/bin/env bash
# Applies the repo SQL to the local stack with psql, in filename order:
#   supabase/migrations/*.sql, then supabase/migrations-pending/*.sql (never *.down.sql).
# Old migrations may fail on a fresh stack (see supabase/migrations/MISSING_STATEMENTS.txt), so those
# are recorded and skipped. A failing file in migrations-pending, or a missing required table, fails.
#
# Usage: apply-migrations.sh <out-dir>   (run from the repo root)
set -uo pipefail

OUT="${1:?output dir}"
DB_URL="${E2E_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
mkdir -p "$OUT"
SUMMARY="$OUT/migrations-summary.md"
FAILED="$OUT/migrations-failing.txt"
LOGDIR="$OUT/migration-logs"
mkdir -p "$LOGDIR"
: > "$FAILED"

export LC_ALL=C
applied=0
failed_old=0
failed_pending=0
{
  echo "| Set | File | Result |"
  echo "| --- | --- | --- |"
} > "$SUMMARY"

run_set() {
  local set="$1" dir="$2" strict="$3"
  local file base log
  while IFS= read -r file; do
    base="$(basename "$file")"
    log="$LOGDIR/$set-$base.log"
    if psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$file" >"$log" 2>&1; then
      applied=$((applied + 1))
      echo "| $set | $base | applied |" >> "$SUMMARY"
    else
      echo "::warning::$set/$base failed: $(grep -m1 -E 'ERROR|FATAL' "$log" | cut -c1-300)"
      echo "$set/$base: $(grep -m1 -E 'ERROR|FATAL' "$log" | cut -c1-500)" >> "$FAILED"
      echo "| $set | $base | FAILED: $(grep -m1 -E 'ERROR|FATAL' "$log" | cut -c1-160 | tr '|' '/') |" >> "$SUMMARY"
      if [ "$strict" = "yes" ]; then failed_pending=$((failed_pending + 1)); else failed_old=$((failed_old + 1)); fi
    fi
  done < <(find "$dir" -maxdepth 1 -type f -name '*.sql' ! -name '*.down.sql' | sort)
}

psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$(dirname "$0")/baseline-stub.sql" >"$LOGDIR/baseline-stub.log" 2>&1 || { echo "::error::baseline stub failed"; cat "$LOGDIR/baseline-stub.log"; exit 1; }
run_set migrations supabase/migrations no
run_set pending supabase/migrations-pending yes

# PostgREST caches its schema; without this the new tables and RPCs answer 404.
psql "$DB_URL" -X -q -c "NOTIFY pgrst, 'reload schema'" >/dev/null 2>&1 || true

missing=()
for table in profiles jarvis_devices ocade_device_tasks ocade_device_pairings; do
  found="$(psql "$DB_URL" -X -At -c "select to_regclass('public.$table') is not null" 2>/dev/null || echo f)"
  [ "$found" = "t" ] || missing+=("$table")
done

# Objects the functions call; reported, not required, so a gap shows up in the summary.
objects="$OUT/migrations-objects.txt"
{
  for fn in ocade_account_unlimited ocade_provider_key_metadata ocade_save_provider_key ocade_delete_provider_key \
            ocade_request_account_deletion ocade_list_account_sessions ocade_device_pair_record_failure; do
    n="$(psql "$DB_URL" -X -At -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn'" 2>/dev/null || echo '?')"
    echo "function $fn: $n"
  done
  for table in ai_providers ai_models ocade_device_tokens ocade_device_pair_throttle; do
    found="$(psql "$DB_URL" -X -At -c "select to_regclass('public.$table') is not null" 2>/dev/null || echo f)"
    echo "table $table: $found"
  done
} > "$objects"

{
  echo
  echo "Applied: $applied. Failed old migrations: $failed_old (continued). Failed pending migrations: $failed_pending."
  if [ "${#missing[@]}" -gt 0 ]; then echo "Missing required tables: ${missing[*]}"; fi
} | tee -a "$SUMMARY"
cat "$objects"

if [ "$failed_pending" -gt 0 ] || [ "${#missing[@]}" -gt 0 ]; then
  echo "::error::pending migration failed or a required table is missing; see $FAILED"
  exit 1
fi
