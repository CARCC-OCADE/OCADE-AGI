#!/usr/bin/env bash
# Collects docker and Supabase logs for upload. Never fails the job.
# Usage: collect-logs.sh <out-dir>
set -uo pipefail
OUT="${1:?out dir}"
mkdir -p "$OUT/docker"
docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Image}}' > "$OUT/docker/ps.txt" 2>&1 || true
for name in $(docker ps -a --format '{{.Names}}' 2>/dev/null | grep -E '^supabase_|edge' || true); do
  docker logs --tail 2000 "$name" > "$OUT/docker/$name.log" 2>&1 || true
done
exit 0
