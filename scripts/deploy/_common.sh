#!/usr/bin/env bash
# Shared settings and helpers for the ocade-account deploy scripts. Sourced by the other scripts
# in this folder. Holds no secrets: wrangler authenticates with its own CLOUDFLARE_API_TOKEN and
# CLOUDFLARE_ACCOUNT_ID (or `wrangler login`). The only files written are version-id records under
# .state/, which is git-ignored.

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DEPLOY_DIR/../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/account-portal"
WRANGLER_CONFIG="$APP_DIR/wrangler.jsonc"
WORKER_NAME="ocade-account"
PRODUCTION_URL="https://ocade.in/account/"
STATE_DIR="$DEPLOY_DIR/.state"
UPLOADED_FILE="$STATE_DIR/uploaded-version"
PREVIOUS_FILE="$STATE_DIR/previous-version"

die() {
  echo "error: $*" >&2
  exit 1
}

# Runs wrangler against the account-portal config. Uses the app's own install when present so the
# CLI matches the lockfile; otherwise falls back to the latest 4.x.
wrangler() {
  if [ -x "$APP_DIR/node_modules/.bin/wrangler" ]; then
    (cd "$APP_DIR" && ./node_modules/.bin/wrangler --config "$WRANGLER_CONFIG" "$@")
  else
    (cd "$APP_DIR" && npx --yes wrangler@4 --config "$WRANGLER_CONFIG" "$@")
  fi
}

# Prints the one version id that serves 100% of production, read from `wrangler deployments list`.
# Fails closed: a split deployment, or output with no readable version id, is an error, not a guess.
current_production_version() {
  wrangler deployments list --name "$WORKER_NAME" --json | python3 -c '
import json, re, sys
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
data = json.load(sys.stdin)
if isinstance(data, dict):
    data = data.get("deployments", [])
if not data:
    sys.exit("no deployments found for the worker")
# wrangler prints these oldest first (sorted by created_on ascending), so the live deployment is
# the newest one, not data[0]. A missing created_on raises and fails the script closed.
live = max(data, key=lambda d: d["created_on"])
found = set()

def walk(node, under_version=False):
    if isinstance(node, dict):
        for key, value in node.items():
            walk(value, under_version or "version" in key.lower())
    elif isinstance(node, list):
        for value in node:
            walk(value, under_version)
    elif under_version and isinstance(node, str) and UUID.match(node):
        found.add(node)

walk(live)
if len(found) != 1:
    sys.exit(f"expected one version in the live deployment, found {len(found)}")
print(found.pop())
'
}

# Prints the version id reported by a wrangler ND-JSON output file (WRANGLER_OUTPUT_FILE_PATH),
# or nothing when the file reports none. Preview URLs are disabled for this Worker, so none is read.
uploaded_version_id() {
  python3 -c '
import json, sys
version = ""
with open(sys.argv[1], encoding="utf-8") as handle:
    for line in handle:
        entry = json.loads(line)
        if entry.get("type") == "version-upload":
            version = entry.get("version_id") or version
print(version)
' "$1"
}
