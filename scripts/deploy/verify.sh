#!/usr/bin/env bash
# Checks that each URL answers HTTP 200. Redirects are followed, so the status is the final one
# after the redirect chain (a login redirect that ends in 200 passes; one that ends in 302 fails).
# With no --url, checks the production URL. Only public URLs make sense here: ocade-account has
# workers.dev and preview URLs disabled, so there is no preview URL to pass.
#
# Usage: scripts/deploy/verify.sh [--url URL]...
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"

urls=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --url) [ "$#" -ge 2 ] || die "--url needs a value"; urls+=("$2"); shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done
[ "${#urls[@]}" -gt 0 ] || urls=("$PRODUCTION_URL")

failed=0
for url in "${urls[@]}"; do
  code="$(curl -sS -L --max-time 30 --retry 5 --retry-delay 5 --retry-connrefused \
    -o /dev/null -w '%{http_code}' "$url" || echo 000)"
  if [ "$code" = "200" ]; then
    echo "ok    200 $url"
  else
    echo "FAIL  $code $url" >&2
    failed=1
  fi
done
exit "$failed"
