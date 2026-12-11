#!/usr/bin/env bash
# Runs the Deno tests of the pending Supabase edge functions. The tests use
# Deno.test and jsr: imports, so they need the Deno runtime, not Node.
# Fails when the directory holds no tests: a silent zero-test run would hide a
# broken glob.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root/supabase/functions-pending"

# *.boot.test.ts files use node:test with a Node resolve hook; Node runs them below.
mapfile -t tests < <(find . -name '*.test.ts' -not -name '*.boot.test.ts' -not -path '*/node_modules/*' | sort)
mapfile -t boot < <(find . -name '*.boot.test.ts' -not -path '*/node_modules/*' | sort)
if [ "${#tests[@]}" -eq 0 ]; then
  echo "edge_function_tests: no *.test.ts under supabase/functions-pending" >&2
  exit 1
fi

# Type-check every function entrypoint and test. supabase/functions/ocade-intelligence* is skipped:
# it imports a contract.ts that is not in the tree yet (owner item 68).
mapfile -t entries < <(find . -name 'index.ts' -not -path '*/node_modules/*' | sort)
deno check "${entries[@]}" "${tests[@]}"
(
  cd "$root/supabase/functions"
  mapfile -t live < <(find . -mindepth 2 -name 'index.ts' -not -path './ocade-intelligence*' | sort)
  if [ "${#live[@]}" -gt 0 ]; then deno check "${live[@]}"; fi
)

deno test "${tests[@]}"
if [ "${#boot[@]}" -gt 0 ]; then
  node --test "${boot[@]}"
fi
