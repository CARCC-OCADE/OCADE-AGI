#!/usr/bin/env bash
# Seeds what the journeys need: a managed model row (when the model-registry tables exist) and a probe
# user through the auth admin API, which also proves the profiles trigger runs.
# Needs E2E_API_URL and E2E_ADMIN_KEY (from export-env.sh).
set -uo pipefail

DB_URL="${E2E_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

if [ "$(psql "$DB_URL" -X -At -c "select to_regclass('public.ai_models') is not null")" = "t" ]; then
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL' || echo "::warning::managed model seed failed"
insert into public.ai_providers (slug, wire_format, base_url, key_secret_name, enabled, priority)
values ('google', 'google_gemini', 'https://generativelanguage.googleapis.com/v1beta', 'GEMINI_API_KEY', true, 10)
on conflict (slug) do nothing;
insert into public.ai_models (provider_id, model_id, status, priority, usage_unlimited, enabled)
select id, 'gemini-3.5-flash-lite', 'active', 10, true, true from public.ai_providers where slug = 'google'
on conflict (provider_id, model_id) do nothing;
SQL
  psql "$DB_URL" -X -At -c "select 'managed models seeded: ' || count(*) from public.ai_models where status = 'active'"
else
  echo "::warning::public.ai_models is absent; no managed model row seeded"
fi

email="e2e-seed-$(date +%s)@example.test"
auth_header=()
case "$E2E_ADMIN_KEY" in sb_secret_*) ;; *) auth_header=(-H "Authorization: Bearer $E2E_ADMIN_KEY") ;; esac
status="$(curl -sS -o /tmp/e2e-seed-user.json -w '%{http_code}' -X POST "$E2E_API_URL/auth/v1/admin/users" \
  -H "apikey: $E2E_ADMIN_KEY" "${auth_header[@]}" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"email_confirm\":true,\"app_metadata\":{\"production_verification\":true}}")"
echo "admin create user: HTTP $status"
[ "$status" = "200" ] || { echo "::error::auth admin API refused the seed user (HTTP $status)"; exit 1; }
uid="$(python3 -c "import json;print(json.load(open('/tmp/e2e-seed-user.json'))['id'])")"
rm -f /tmp/e2e-seed-user.json
echo "profile row for seed user: $(psql "$DB_URL" -X -At -c "select count(*) from public.profiles where id = '$uid'")"
