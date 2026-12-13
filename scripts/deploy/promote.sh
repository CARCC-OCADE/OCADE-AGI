#!/usr/bin/env bash
# Sends production traffic (ocade.in/account/*) to one uploaded version. Refuses to run without
# --production. Records the version serving production before the switch, so rollback.sh can
# restore it. If the production check fails after the switch, rolls back to that version.
#
# Usage: scripts/deploy/promote.sh --production [--version-id ID]
#   default version: the one preview.sh uploaded last
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"

production=0
version=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --production) production=1; shift ;;
    --version-id) [ "$#" -ge 2 ] || die "--version-id needs a value"; version="$2"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ "$production" -eq 1 ] || die "refusing to change production traffic without --production"
if [ -z "$version" ]; then
  [ -f "$UPLOADED_FILE" ] || die "no uploaded version recorded; run preview.sh first or pass --version-id"
  version="$(cat "$UPLOADED_FILE")"
fi

previous="$(current_production_version)"
[ "$previous" != "$version" ] || die "$version already serves 100% of production"

mkdir -p "$STATE_DIR"
printf '%s\n' "$previous" > "$PREVIOUS_FILE.tmp"
mv "$PREVIOUS_FILE.tmp" "$PREVIOUS_FILE"
echo "recorded previous production version: $previous"

wrangler versions deploy "$version@100%" -y

if "$DEPLOY_DIR/verify.sh"; then
  echo "production now serves $version"
else
  echo "production check failed after switching to $version; rolling back to $previous" >&2
  "$DEPLOY_DIR/rollback.sh" --production --version-id "$previous"
  exit 1
fi
