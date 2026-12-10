#!/usr/bin/env bash
# Reads the keys of the running local stack (run from the scratch project dir) and exports them:
#   - to later workflow steps through $GITHUB_ENV (E2E_* for the helpers and seed, VITE_* for the build)
#   - to $FUNCTIONS_ENV_FILE for `supabase functions serve --env-file`
# Keys are masked in the log. The Gemini key is never written here; only the Playwright step sees it.
set -euo pipefail

SUPABASE_CLI="${SUPABASE_CLI:-supabase}"
GITHUB_ENV="${GITHUB_ENV:-/dev/null}"
FUNCTIONS_ENV_FILE="${FUNCTIONS_ENV_FILE:?functions env file}"
SITE_ORIGIN="${E2E_SITE_ORIGIN:-http://127.0.0.1:4173}"

# SUPABASE_CLI may be several words (npx --yes supabase@x), so it is expanded unquoted on purpose.
# shellcheck disable=SC2086
status="$($SUPABASE_CLI status -o env 2>/dev/null)"
get() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -n1; }

api_url="$(get API_URL)"
anon="$(get ANON_KEY)"
service="$(get SERVICE_ROLE_KEY)"
publishable="$(get PUBLISHABLE_KEY)"; publishable="${publishable:-$anon}"
admin="$(get SECRET_KEY)"; admin="${admin:-$service}"

[ -n "$api_url" ] && [ -n "$publishable" ] && [ -n "$admin" ] || { echo "::error::could not read the local stack keys"; exit 1; }
for secret in "$anon" "$service" "$publishable" "$admin"; do [ -n "$secret" ] && echo "::add-mask::$secret"; done

{
  echo "E2E_API_URL=$api_url"
  echo "E2E_PUBLISHABLE_KEY=$publishable"
  echo "E2E_ADMIN_KEY=$admin"
  echo "VITE_SUPABASE_URL=$api_url"
  echo "VITE_SUPABASE_PUBLISHABLE_KEY=$publishable"
  echo "VITE_SITE_ORIGIN=$SITE_ORIGIN"
} >> "$GITHUB_ENV"

umask 077
{
  echo "SUPABASE_URL=$api_url"
  echo "SUPABASE_ANON_KEY=$anon"
  echo "SUPABASE_SERVICE_ROLE_KEY=$service"
} > "$FUNCTIONS_ENV_FILE"
echo "Exported stack keys for $api_url"
