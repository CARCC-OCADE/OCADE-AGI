#!/usr/bin/env bash
# Uploads a new ocade-account version without sending it any traffic, then checks its preview URL.
# Production is not touched. scripts/deploy/promote.sh --production is the only step that moves
# production traffic.
#
# Usage: scripts/deploy/preview.sh
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"

[ "$#" -eq 0 ] || die "takes no arguments (usage: preview.sh)"
command -v python3 >/dev/null || die "python3 is required to read wrangler output"

if [ -f "$APP_DIR/package.json" ]; then
  (cd "$APP_DIR" && npm run build --if-present)
fi

output_dir="$(mktemp -d)"
trap 'rm -rf "$output_dir"' EXIT
export WRANGLER_OUTPUT_FILE_PATH="$output_dir/wrangler-output.ndjson"

# --keep-vars: the Worker's plain-text Supabase bindings are set in the dashboard, not in this file.
wrangler versions upload --preview-alias "$PREVIEW_ALIAS" --keep-vars

mapfile -t fields < <(version_upload_fields "$WRANGLER_OUTPUT_FILE_PATH" "$PREVIEW_ALIAS")
version="${fields[0]:-}"
preview_url="${fields[1]:-}"
[ -n "$version" ] || die "wrangler reported no version id; nothing recorded"
[ -n "$preview_url" ] || die "wrangler reported no preview URL for $version (is preview_urls enabled?)"

mkdir -p "$STATE_DIR"
printf '%s\n' "$version" > "$UPLOADED_FILE"
echo "uploaded $version (no production traffic sent)"
echo "preview URL: $preview_url"

"$DEPLOY_DIR/verify.sh" --url "$preview_url"
echo "preview verified. To send production traffic: scripts/deploy/promote.sh --production"
