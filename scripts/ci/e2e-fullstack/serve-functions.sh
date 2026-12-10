#!/usr/bin/env bash
# Starts `supabase functions serve` in the background and probes each function the journeys use.
# Boot failures are reported, not fatal here: a function that cannot boot makes its journey fail (or be
# fixme'd, for the known account-delete case) and the summary says why.
# Usage: serve-functions.sh <project-dir> <env-file> <out-dir>
set -uo pipefail

PROJECT="${1:?project dir}"
ENV_FILE="${2:?functions env file}"
OUT="${3:?out dir}"
SUPABASE_CLI="${SUPABASE_CLI:-supabase}"
API="${E2E_API_URL:-http://127.0.0.1:54321}"
ORIGIN="${E2E_SITE_ORIGIN:-http://127.0.0.1:4173}"
GITHUB_ENV="${GITHUB_ENV:-/dev/null}"
mkdir -p "$OUT"
LOG="$OUT/functions-serve.log"

# SUPABASE_CLI may be several words (npx --yes supabase@x), so it is expanded unquoted on purpose.
# shellcheck disable=SC2086
(cd "$PROJECT" && nohup $SUPABASE_CLI functions serve --no-verify-jwt --env-file "$ENV_FILE" > "$LOG" 2>&1 &)

probe() { # name, path -> prints HTTP status
  curl -s -o "$OUT/probe-$1.body" -w '%{http_code}' --max-time 20 -X OPTIONS "$API/functions/v1/$1$2" \
    -H "apikey: ${E2E_PUBLISHABLE_KEY:-}" -H "Origin: $ORIGIN" -H 'Access-Control-Request-Method: POST' 2>/dev/null || echo 000
}

{
  echo "| Function | Probe (OPTIONS) | Boot |"
  echo "| --- | --- | --- |"
} > "$OUT/functions-probe.md"

declare -A STATE
for spec in "ocade-provider-keys:" "ocade-device-pair:/start" "ocade-device-tasks:/start" "ocade-account-delete:"; do
  fn="${spec%%:*}"; path="${spec#*:}"
  code="000"
  for _ in $(seq 1 45); do
    code="$(probe "$fn" "$path")"
    case "$code" in 200|204|400|401|403|404|405) break ;; esac
    sleep 2
  done
  case "$code" in 200|204|400|401|403|404|405) state="ok" ;; *) state="broken" ;; esac
  STATE[$fn]="$state"
  echo "| $fn | HTTP $code | $state |" >> "$OUT/functions-probe.md"
  echo "$fn: HTTP $code ($state)"
  if [ "$state" = "broken" ]; then
    echo "::warning::$fn did not boot: $(head -c 300 "$OUT/probe-$fn.body" 2>/dev/null | tr '\n' ' ')"
  fi
done
echo "E2E_FN_ACCOUNT_DELETE=${STATE[ocade-account-delete]}" >> "$GITHUB_ENV"
echo "E2E_FN_PROVIDER_KEYS=${STATE[ocade-provider-keys]}" >> "$GITHUB_ENV"
if [ "${STATE[ocade-device-pair]}" != "ok" ] || [ "${STATE[ocade-device-tasks]}" != "ok" ]; then
  echo "::error::device pair/tasks functions did not boot; see $LOG"
  exit 1
fi
