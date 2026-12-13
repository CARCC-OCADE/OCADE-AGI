#!/usr/bin/env bash
# Uploads a new ocade-account version without sending it any traffic, and records its id for
# promote.sh. Preview URLs are disabled for this Worker (the account-portal README requires it),
# so an upload has no URL to check. The version is verified on production by promote.sh, which
# rolls back automatically if that check fails.
#
# Usage: scripts/deploy/preview.sh
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"

[ "$#" -eq 0 ] || die "takes no arguments (usage: preview.sh)"
command -v python3 >/dev/null || die "python3 is required to read wrangler output"

# Same gate the account-portal README gives: check, then build the Worker bundle.
pnpm --dir "$APP_DIR" check
pnpm --dir "$APP_DIR" build

output_dir="$(mktemp -d)"
trap 'rm -rf "$output_dir"' EXIT
export WRANGLER_OUTPUT_FILE_PATH="$output_dir/wrangler-output.ndjson"

# --keep-vars: the Worker's plain-text Supabase bindings are set in the dashboard, not in this file.
wrangler versions upload --keep-vars

version="$(uploaded_version_id "$WRANGLER_OUTPUT_FILE_PATH")"
[ -n "$version" ] || die "wrangler reported no version id; nothing recorded"

mkdir -p "$STATE_DIR"
printf '%s\n' "$version" > "$UPLOADED_FILE"
echo "uploaded $version (no traffic sent; preview URLs are disabled for this Worker)"
echo "next: scripts/deploy/promote.sh --production (it verifies $PRODUCTION_URL after the switch)"
