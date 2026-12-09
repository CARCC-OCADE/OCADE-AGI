#!/usr/bin/env bash
# Runs the Deno tests of the pending Supabase edge functions. The tests use
# Deno.test and jsr: imports, so they need the Deno runtime, not Node.
# Fails when the directory holds no tests: a silent zero-test run would hide a
# broken glob.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root/supabase/functions-pending"

mapfile -t tests < <(find . -name '*.test.ts' -not -path '*/node_modules/*' | sort)
if [ "${#tests[@]}" -eq 0 ]; then
  echo "edge_function_tests: no *.test.ts under supabase/functions-pending" >&2
  exit 1
fi

deno test "${tests[@]}"
