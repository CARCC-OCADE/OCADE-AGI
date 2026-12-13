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
PREVIEW_ALIAS="preview"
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

walk(data[0])
if len(found) != 1:
    sys.exit(f"expected one version in the live deployment, found {len(found)}")
print(found.pop())
'
}

# Reads a wrangler ND-JSON output file (WRANGLER_OUTPUT_FILE_PATH) and prints two lines: the
# uploaded version id, and the preview URL for the alias (or the first workers.dev URL if no alias
# match). Prints empty lines for anything the file does not report.
version_upload_fields() {
  python3 -c '
import json, sys
path, alias = sys.argv[1], sys.argv[2]
version, urls = "", []

def strings(node):
    if isinstance(node, dict):
        for value in node.values():
            yield from strings(value)
    elif isinstance(node, list):
        for value in node:
            yield from strings(value)
    elif isinstance(node, str):
        yield node

with open(path, encoding="utf-8") as handle:
    for line in handle:
        entry = json.loads(line)
        if entry.get("type") != "version-upload":
            continue
        version = entry.get("version_id") or version
        urls += [s for s in strings(entry) if s.startswith("https://") and "workers.dev" in s]

preferred = [u for u in urls if u.startswith(f"https://{alias}-")]
print(version)
print((preferred or urls or [""])[0])
' "$1" "$2"
}
