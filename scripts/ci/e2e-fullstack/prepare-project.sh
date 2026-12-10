#!/usr/bin/env bash
# Builds the scratch Supabase project the full-stack e2e runs against. Nothing here touches the repo
# tree: the repo has no supabase/config.toml, and the function copies are patched in the scratch dir only.
#
# Usage: prepare-project.sh <scratch-dir>   (run from the repo root)
set -euo pipefail

SB_DIR="${1:?scratch dir}"
SITE_ORIGIN="${E2E_SITE_ORIGIN:-http://127.0.0.1:4173}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
SUPABASE_CLI="${SUPABASE_CLI:-supabase}"

mkdir -p "$SB_DIR"
cd "$SB_DIR"
rm -rf supabase
$SUPABASE_CLI init --force >/dev/null
python3 "$HERE/patch-config.py" supabase/config.toml "$SITE_ORIGIN"

# The sign-in code and the reset link are read back from the local mail server. The markers are plain
# text so a regex cannot match a port number or a timestamp by accident.
mkdir -p supabase/templates
cat > supabase/templates/e2e-otp.html <<'HTML'
<html><body>
<p>E2E-CODE: {{ .Token }}</p>
<p>E2E-LINK: <a href="{{ .ConfirmationURL }}">{{ .ConfirmationURL }}</a></p>
</body></html>
HTML

# Edge functions: deployed ones, then the pending ones (they share _shared and deno.json).
mkdir -p supabase/functions
cp -a "$REPO"/supabase/functions/. supabase/functions/
cp -a "$REPO"/supabase/functions-pending/. supabase/functions/
rm -f supabase/functions/deno.lock
# ocade-intelligence* import ./contract.ts, which is not in the repo; the journeys
# do not use them and they abort `supabase start`.
rm -rf supabase/functions/ocade-intelligence supabase/functions/ocade-intelligence-verification
find supabase/functions -name '*.test.ts' -delete
find supabase/functions -name '*.node-harness.ts' -delete
find supabase/functions -name 'npm-stub.*' -delete

# The allowed browser Origin is a literal in the function source (no env var controls it):
#   _shared/http.ts            SITE_ORIGIN
#   ocade-provider-keys*/handler.ts  Origin check and CORS header (two occurrences each)
# The preview is served from SITE_ORIGIN, so the literal is rewritten in this scratch copy only.
# The counts are asserted: if upstream moves the literal, this fails loudly instead of silently
# leaving every browser route on a 403.
PROD_ORIGIN="https://ocade.in"
before="$(grep -rF --include='*.ts' -c "\"$PROD_ORIGIN\"" supabase/functions | awk -F: '{s+=$2} END {print s+0}')"
before_sq="$(grep -rF --include='*.ts' -c "'$PROD_ORIGIN'" supabase/functions | awk -F: '{s+=$2} END {print s+0}')"
echo "origin literals before: double-quoted=$before single-quoted=$before_sq"
if [ "$before" -lt 1 ] || [ "$before_sq" -lt 2 ]; then
  echo "::error::expected the site origin literal in _shared/http.ts and ocade-provider-keys handlers; the source moved"
  exit 1
fi
grep -rlF --include='*.ts' "$PROD_ORIGIN" supabase/functions | while read -r file; do
  sed -i "s#${PROD_ORIGIN}#${SITE_ORIGIN}#g" "$file"
done
if grep -rqF --include='*.ts' "$PROD_ORIGIN" supabase/functions; then
  echo "::error::production origin literal still present in the scratch functions"
  exit 1
fi
echo "Allowed browser origin in scratch functions: $SITE_ORIGIN"
echo "Functions in scratch project:"
find supabase/functions -mindepth 2 -maxdepth 2 -name index.ts | sort
