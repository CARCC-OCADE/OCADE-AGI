#!/usr/bin/env bash
# Deploy the landing Worker. Credentials are injected by the environment proxy; none are read here.
# Rollback: scripts below "rollback" delete the landing routes; ocade-web is never modified.
set -euo pipefail
A=00d35d868eb1c8ec6fd9c862f9d1bfb8; Z=8b3700c04da68b6f9198c6b4618a62d1; H=https://api.cloudflare.com/client/v4
cd "$(dirname "$0")"
case "${1:-deploy}" in
deploy)
  meta='{"main_module":"worker.mjs","compatibility_date":"2026-12-01","bindings":[{"type":"kv_namespace","name":"BUNDLE","namespace_id":"ba0195cb2ce34b30b9429e996c78afdf"},{"type":"service","name":"APP","service":"ocade-web"}]}'
  # page.html is imported as text: ship it as a text module
  curl -fsS -X PUT "$H/accounts/$A/workers/scripts/ocade-landing" \
    -F "metadata=$meta;type=application/json" \
    -F "worker.mjs=@worker.mjs;type=application/javascript+module" \
    -F "page.html=@page.html;type=text/plain" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['success'],d['errors'])"
  for p in "ocade.in/" "ocade.in/home*" "ocade.in/enter*" "ocade.in/api/investor-interest" "ocade.in/investor-leads" "ocade.in/.well-known/security.txt" "www.ocade.in/"; do
    # 409 = route already exists (idempotent redeploy)
    curl -sS -X POST "$H/zones/$Z/workers/routes" -H 'content-type: application/json' \
      -d "{\"pattern\":\"$p\",\"script\":\"ocade-landing\"}" | python3 -c "import sys,json;d=json.load(sys.stdin);print('$p',d['success'] or d['errors'][0]['code'])"
  done ;;
rollback)
  curl -fsS "$H/zones/$Z/workers/routes" | python3 -c "
import sys,json,subprocess
for r in json.load(sys.stdin)['result']:
    if r['script']=='ocade-landing':
        subprocess.run(['curl','-fsS','-X','DELETE','$H/zones/$Z/workers/routes/'+r['id']]);print('removed',r['pattern'])" ;;
esac
