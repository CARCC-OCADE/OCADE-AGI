# Managed model registry

Status: pending. The migration is in `supabase/migrations-pending/` and the companion function in
`supabase/functions-pending/`. Nothing here is applied to a Supabase project. Read section 6 before
relying on any of it.

The registry decides which models the companion proxy serves, which provider key each request
uses, and how much of the managed allowance a user has left. Changing any of that is a data change:
you insert or update rows, and set Edge secrets. You do not edit code.

## 1. The pieces

| Object | What it holds |
|---|---|
| `ai_providers` | One row per upstream API: wire format, base URL, the env prefix of its company keys, priority. |
| `ai_models` | One row per model id a provider serves: status, priority, the per-user cap, the window. |
| `ai_provider_keys` | Customer (BYOK) keys, one live row per user and provider. The key value is in Vault, never in this table. |
| `ai_usage_windows` | The allowance ledger: used hundredths per user, model and window. Written only by the permit RPCs. |
| `ai_customer_provider_keys` | A view of customer key metadata (last four, status). It never shows the Vault id. |

Company (managed) keys are not in the database. They are Edge Function secrets named
`<key_secret_name>_PRIMARY`, `_SECONDARY` and `_TERTIARY`. Only the set ones are used, in that order.

Every table and function is revoked from `anon`, `authenticated` and `PUBLIC`. Only `service_role`
(the Edge Function and your SQL session with the service key) can read or write them.

## 2. Adding a provider

Run as service role (SQL editor with the service role, or an admin session). No code change.

```sql
insert into public.ai_providers (slug, wire_format, base_url, key_secret_name, priority)
values ('example-gemini', 'google_gemini', 'https://generativelanguage.googleapis.com',
        'EXAMPLE_GEMINI_KEY', 20);
```

| Column | Rule |
|---|---|
| `slug` | Lowercase, starts with a letter, 2 to 40 characters. Unique. |
| `wire_format` | `openai_compatible`, `google_gemini` or `anthropic_messages`. This selects the request and answer adapter. A new wire format is a code change. |
| `base_url` | `https://` host, optional port and path. The function appends the endpoint path (`/chat/completions`, `/v1beta/models/{model}:generateContent`, `/v1/messages`). For `openai_compatible` include `/v1` when the provider needs it. |
| `key_secret_name` | Uppercase env prefix, 3 to 61 characters. It must not start with `SUPABASE_`. |
| `priority` | Higher routes first. Breaks ties between models. |
| `enabled` | Set `false` to stop routing to the provider without deleting it. |

Then set the company keys as Edge secrets. Never put a key in SQL, in a migration, or in a commit.

```sh
supabase secrets set EXAMPLE_GEMINI_KEY_PRIMARY=<the key> EXAMPLE_GEMINI_KEY_SECONDARY=<the key>
```

## 3. Adding a model

```sql
insert into public.ai_models
  (provider_id, model_id, status, priority, usage_limit_hundredths, usage_window_seconds)
select p.id, 'example-model-1', 'active', 10, 5000, 86400
  from public.ai_providers p where p.slug = 'example-gemini';
```

| Column | Rule |
|---|---|
| `model_id` | The upstream model name. Also the id clients see in `GET /v1/models`. Unique per provider. |
| `status` | Only `active` rows are routed or listed. `pending`, `disabled` and `failed` are kept but not routed. |
| `priority` | Higher first. Models are tried in priority order, then provider priority. |
| `usage_limit_hundredths` | The per-user cap for one window, in hundredths of a use. One request is 100, so 5000 is 50 requests. |
| `usage_unlimited` | `true` means no cap. It is the only way to have no cap. |
| `usage_window_seconds` | Window length, 3600 (one hour) to 2592000 (30 days). Default 86400 (one day). Windows align to 2000-01-01 00:00 UTC. |
| `enabled` | `false` stops routing without changing status. |

**Default: a new model has no cap and no unlimited flag, so the insert is refused.** The check
`usage_limit_hundredths is not null or usage_unlimited` makes the owner choose. A model cannot have
both a limit and the unlimited flag. Those rules are the fail-closed default.

To change a limit, update the row. The next request uses the new value, because the grant RPC reads
it from the table each time.

## 4. Customer keys (BYOK)

A customer's key for one provider is stored in Vault and read only by the companion, server side.

To save a key (service role only; the customer-facing path that calls this is not built in this
change):

```sql
select public.ocade_save_registry_provider_key(
  '<user uuid>', '<provider uuid>', '<the key>');
```

The key must be 20 to 256 characters of letters, digits, `_` or `-`. Saving again replaces the live
key and deletes the old Vault secret. Revoking deletes the Vault secret:

```sql
select public.ocade_revoke_registry_provider_key('<user uuid>', '<provider uuid>');
```

Routing for one request, per provider in priority order:

1. **The user has a customer key for this provider** (`pending` or `active`). That key alone serves the
   request. No managed key is ever spent on it, on this provider or on another.
   - Served (200): the answer is returned. Not charged to the managed allowance.
   - Refused (401 or 403, or a Gemini `API_KEY_INVALID`): the key is marked `invalid` and the request
     answers `401 BYOK_KEY_REJECTED`.
   - Quota (429): `429 BYOK_PROVIDER_QUOTA`. Outage (5xx), transport failure or an unusable answer (a 200
     whose body is not a chat answer): `503 BYOK_PROVIDER_UNAVAILABLE`. None of these marks the key.
   - A 200 that the provider blocked: `422 blocked_by_provider`. Any other status the key is not refused for
     (for example 400 or 404): `502 upstream_rejected`. Neither marks the key, and neither calls a managed key.
2. **The user has an `invalid` key for this provider.** The request answers `401 BYOK_KEY_REJECTED` with
   no provider call. It does not fall back to managed. The user must save a new key (see section 4).
3. **No customer key for this provider** (or the user revoked it). The provider's managed slots serve the
   request, metered by the allowance (section 5).

Each outcome in 1 and 2 ends the request. A provider with no customer key for the user is the only
place a managed key is used. A customer key is never sent to a provider other than the one it was saved
for. A failed key read, or a failed write that marks a key invalid, returns 503 before any further
upstream call.

To recover from `BYOK_KEY_REJECTED`, save a new key for the provider. Saving replaces the `invalid` row
and makes it `pending` again. The customer-facing path that does this is not built in this change.

## 5. The allowance

Per request, per model, per user and window:

- Before the first managed attempt of a model, the function calls `ocade_registry_grant_permit`. It
  checks and charges in one statement: the ledger row goes up by 100 only while it stays within the
  cap. If it would go over, the model is skipped.
- A 200 answer keeps the charge. Any other outcome, including a malformed or blocked answer and an
  exception, refunds it through `ocade_registry_refund_permit`.
- An account flagged unlimited in `ocade_account_unlimited` is still charged, but is not refused.
- When the allowance blocks every managed candidate, the response is `402 allowance_exhausted`. A
  customer-key attempt always ends the request, so it is never reached and never charged.

Error codes a client sees from the companion:

| HTTP | `code` | Meaning |
|---|---|---|
| 401 | `authentication_required` | No valid token. |
| 403 | `device_revoked` | Device not enrolled for this user. |
| 401 | `BYOK_KEY_REJECTED` | The user's own key was refused, or is marked invalid. No OCADE key was used. |
| 429 | `BYOK_PROVIDER_QUOTA` | The provider's quota for the user's own key is used up. No OCADE key was used. |
| 503 | `BYOK_PROVIDER_UNAVAILABLE` | The provider for the user's own key is down or unreachable. No OCADE key was used. |
| 402 | `allowance_exhausted` | The user's cap for this model and window is used up. |
| 429 | `provider_quota` | The provider's quota is used up. |
| 503 | `provider_unavailable` | No candidate answered. |
| 503 | `service_unavailable` | A registry, key or usage read failed. Nothing was spent. |

## 6. Unverified, and risks

Verified:

- The SQL. The pending migration applies cleanly to a local PostgreSQL 16.15 stub (`auth.users`,
  `vault` and roles stubbed; not Supabase). `migrations-pending/verify/` holds the checks:
  BYOK 32 of 32, allowance 21 of 21, down 2 of 2 (no Vault secret is left behind), and a down-then-up
  cycle that leaves no objects.
- The handler, with a Node harness (`companion.node-harness.ts`): 36 of 36.
- `index.ts` under Node shims (`index.node-harness.ts`): 5 of 5.

How to re-run the checks (local only; never point these at a project):

```sh
node --test supabase/functions-pending/ocade-companion-model/companion.node-harness.ts
node --test supabase/functions-pending/ocade-companion-model/index.node-harness.ts
# SQL, on a scratch PostgreSQL 16 database:
psql -d scratch -f supabase/migrations-pending/verify/local_stub.sql
psql -d scratch -f supabase/migrations-pending/20261210000000_model_registry.sql
psql -d scratch -f supabase/migrations-pending/verify/20261210000000_model_registry.byok.verify.sql
psql -d scratch -f supabase/migrations-pending/verify/20261210000000_model_registry.allowance.verify.sql
psql -d scratch -f supabase/migrations-pending/verify/20261210000000_model_registry.down.verify.sql
psql -d scratch -f supabase/migrations-pending/20261210000000_model_registry.down.sql
```

Not verified:

- **Deno.** Not installed here. `adapters.test.ts` (Deno) and the real `index.ts` under Deno did not
  run.
- **PostgREST.** The embedded filter `ai_providers!inner(...)`, the `on conflict ... where` path through
  RPC, the array shape of `returns table` results, and the 204 for void RPCs are all unverified.
- **Supabase Vault.** The stub uses the same `create_secret` argument order and `decrypted_secrets`
  name as the deployed `ocade_save_provider_key`. Not checked against the real extension.
- **Real providers.** No request reached Gemini, OpenAI or Anthropic. The wire adapters are tested only
  by `adapters.test.ts`, which did not run.
- **Default privileges.** Revokes are verified on the stub. A real project's default privileges could
  differ; re-check `has_function_privilege` after applying.
- **Concurrency.** The grant statement is atomic by construction. No concurrent test ran.

Risks and decisions to review:

- **Isolation, as built.** A customer key never falls back to a managed key. The pending companion in
  3e51c76a had the same rule. A user whose own key is down gets an error, not a managed answer.
- **Overcharge on crash.** A crash between grant and refund leaves one use charged.
- **Separate ledgers.** `ai_usage_windows` is separate from `ocade_commercial_usage`. Existing
  usage dashboards and the `ocade_read_commercial_usage` view do not see registry use.
- **Legacy Gemini keys: copy before deploy.** The companion no longer reads `ocade_provider_credentials`. A
  user whose Gemini key is only in that table has no row here, so until the copy runs this companion serves
  their requests with managed keys. That breaks the isolation rule for them. The draft
  `supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql` does the copy: it looks up the
  Gemini provider row (owner item 14 in `docs/user-actions.md`), re-creates each key in Vault, and skips
  users who already have a registry row. It is not applied to any project yet. Apply it, or decide to drop
  those keys, before this companion is deployed.
- **Model listing.** `GET /v1/models` lists every active model, even if no managed key or customer key
  is set for its provider.
- **Invalid keys block until re-saved.** A refused key is marked `invalid` once, and every later request
  for that provider answers `401 BYOK_KEY_REJECTED` until the user saves a new key. Nothing re-tests
  the old key. A key the provider refuses for a temporary reason (for example a 403 from a billing
  hold) also becomes `invalid` and needs a re-save.
- **A customer key's outage is not masked.** A user with a key for a provider gets 503 when that
  provider is down, even when a managed key for the same provider would answer. This is intended.
- **Down migration.** Drops the ledger, its data and every customer key row. It deletes each customer
  key's Vault secret first, through the cleanup trigger. Run only before any real use.
- **Not applied.** Nothing is in production. Apply only after review, with a migration to the real
  project and a re-run of the verify SQL there.
