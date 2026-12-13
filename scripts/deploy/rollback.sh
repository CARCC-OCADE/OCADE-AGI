#!/usr/bin/env bash
# Makes a previous ocade-account version the 100% production deployment, then runs the production
# check. Refuses to run without --production. Default target: the version promote.sh recorded
# before its last switch. Wrangler can only roll back to one of the 100 most recent versions.
#
# Usage: scripts/deploy/rollback.sh --production [--version-id ID]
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
  [ -f "$PREVIOUS_FILE" ] || die "no previous version recorded; pass --version-id"
  version="$(cat "$PREVIOUS_FILE")"
fi

wrangler rollback "$version" --message "rollback $WORKER_NAME to $version"

"$DEPLOY_DIR/verify.sh"
echo "production now serves $version (rolled back)"
