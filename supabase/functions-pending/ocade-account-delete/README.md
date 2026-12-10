# ocade-account-delete (pending)

Status: **implemented, not deployed, purge not scheduled**. The source is in this folder. The request step is
`supabase/migrations-pending/20261210000300_ocade_account_deletion.sql` (with `.down.sql`). The customer
site (`apps/site/src/pages/Account.tsx`) calls it. Move the folder to `supabase/functions/` after review.

## Behaviour

The same function serves two callers.

**The user** requests deletion. A confirmed request does not delete the account at once. It starts a 24 hour
grace period:

1. Verifies the user JWT with `auth.getUser`. The user id comes from that check, never from the body.
2. Reads the sign-in proof time from the token's `amr` claim (the most recent sign-in or second-factor stamp,
   which a token refresh does not move). If there is no proof, or it is more than **5 minutes** old, it stops
   here with `403 reauthentication_required`. Nothing else has run.
3. Runs `ocade_request_account_deletion()` **as the user**. It requires a recent second factor, if the user
   has one enrolled (`ocade_require_recent_strong_auth`, which also has its own 10 minute proof window). It sets
   `profiles.deletion_requested_at` once and keeps that value on repeat requests. It also revokes the user's
   devices and device tokens.
4. Ends every session with `auth.admin.signOut(token, 'global')`.
5. Deletes provider keys with the existing `ocade_delete_provider_key` RPC.
6. Returns `202`. The auth user is removed only by the purge, after the grace period.

**The purge job** removes due accounts. It is a second POST to the same function, authenticated by the platform
secret key (see "Purge job"). It never runs for a user token.

Each step is idempotent. A `500` can be retried safely, and the scheduled time does not move.

The five-minute window is a constant in `state.ts` (`RECENT_AUTH_MS`), not a setting. The stricter of this check
and the SQL 10 minute window is what a request meets. The site must sign the user in again when it gets
`403 reauthentication_required`, then retry the request.

## Request

- `POST {SUPABASE_URL}/functions/v1/ocade-account-delete`
- `Authorization: Bearer <user access token>`, `apikey: <publishable key>`, `Origin: https://ocade.in`
- Body: `{ "confirmation": "DELETE" }`. The exact word is required, and the server checks it again.

## Responses

| Status | Body | Meaning |
|---|---|---|
| 202 | `{"status": "deletion_scheduled", "deletion_requested_at": "rfc3339", "purge_after": "rfc3339"}` | Recorded. `purge_after` is 24 hours after the request. |
| 400 | `{"error": "confirmation_required"}` | Body missing, or `confirmation` is not `"DELETE"`. |
| 400 | `{"error": "invalid_request"}` | Body is not JSON. |
| 401 | `{"error": "unauthenticated"}` | Missing or invalid token. |
| 403 | `{"error": "origin_not_allowed"}` | Origin is not `https://ocade.in`. |
| 403 | `{"error": "reauthentication_required"}` | The last sign-in or second-factor proof is older than 5 minutes, or missing. Nothing was changed. Sign in again, then retry. |
| 403 | `{"error": "second_factor_required"}` | The user has a second factor enrolled and has not used it in this session. |
| 405 | `{"error": "method_not_allowed"}` | Not POST. |
| 409 | `{"error": "profile_missing"}` | No profile row exists, so there is nothing to mark. |
| 413 | `{"error": "request_too_large"}` | Body over 4 KiB. |
| 500 | `{"error": "delete_failed"}` | A step failed. Safe to retry. |

The SQL gate's refusals (`reauthentication_required` from `ocade_require_recent_strong_auth`, 10 minutes) also
return 403 with the same code. Whichever check refuses first, the request changes nothing.

## State machine

```
active --request--> deletion_requested --(24h elapsed, purge)--> auth user removed
```

A repeat request on a pending account keeps the first time (`applyRequest` in `state.ts`, mirrored by the SQL
`COALESCE`). The purge is due exactly at `requested_at + 24h`.

## Purge job

The purge runs `purgeDueAccounts` (`purge.ts`) for every profile with a `deletion_requested_at` whose grace period
has elapsed. Each due account's auth user is deleted with `auth.admin.deleteUser`, and the rows that cascade from
it go with it. One failure does not stop the others, and a failed account stays due for the next run.

**The call** (it needs no user session and no Origin):

```
POST {SUPABASE_URL}/functions/v1/ocade-account-delete
apikey: <platform secret key>
```

The body is ignored. The key is compared in constant time with the platform secret key the function already has.
An empty or missing key never matches. Any other `apikey` is treated as a user call.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"status": "purge_complete", "purged": n, "failed": 0, "skipped": m}` | Every due account was deleted. `skipped` counts accounts still inside the grace period. |
| 500 | `{"error": "purge_incomplete", "purged": n, "failed": f, "skipped": m}` | At least one deletion failed. The account stays due. Alert on this. |
| 500 | `{"error": "purge_failed"}` | The list of pending accounts could not be read. Nothing was deleted. |
| 405 | `{"error": "method_not_allowed"}` | Not POST. |

**Scheduling.** The function does not need pg_cron. Any scheduler that can send that POST works, for example an
hourly job on your ops host. Hourly is fine because the grace period is 24 hours. Do not put the secret key in a
migration or in plain SQL.

If the `pg_cron` and `pg_net` extensions are both available, a schedule can make the same call. The secret goes in
Vault, not in the cron command. For example, `select cron.schedule('ocade-account-purge', '0 * * * *', $$select
net.http_post(url := '<SUPABASE_URL>/functions/v1/ocade-account-delete', headers := jsonb_build_object('apikey',
(select decrypted_secret from vault.decrypted_secrets where name = 'ocade_purge_key')), body := '{}'::jsonb)$$);`.
Create the Vault secret out of band. The function works the same either way.

**Do not schedule the purge while a blocker is open.** See "Cascade proof" below. An admin who granted an
entitlement cannot be deleted while that grant row exists. The purge fails for that account, and every run returns
`purge_incomplete` until the grant is reassigned.

## Retention

- **No data is restored after the purge.** This function has no restore or undelete path. Once the purge deletes
  an auth user, the account and every row that cascades from it are gone for good. A later sign-in creates a new,
  empty account.
- Rows that do not cascade keep their history with the account link cleared (`ON DELETE SET NULL`). The cascade
  proof lists each one.
- Database backups taken before a purge still hold the deleted data. The purge does not change them, and they
  expire under the database backup policy. This function does not restore from them.
- Repeat requests keep the first request time. This function has no cancel path, so a request is final once the
  grace period ends.

## Cascade proof

`supabase/tests-local/account_delete_cascade.test.sql` checks every public foreign key that references
`auth.users(id)`. Each one must be `ON DELETE CASCADE`, or be on the test's `purge_exceptions` list with the action
the schema has today and a reason. A key that is neither fails the test. So does an exception whose action changed
or whose key no longer exists. The test also checks that `profiles.id` cascades, and it confirms with a savepoint
that the checker reports a new no-action key.

It runs against a fresh scratch database, and it writes nothing. The build order is in the test's header:
`local-platform-stub.sql` (a local stand-in for the Supabase auth, storage and vault schemas, not Supabase), then
the migrations in filename order, skipping `.down.sql`, then the test. Add `-v strict_purge=1` to also fail while
an open blocker remains.

Last run (scratch PostgreSQL 16, rebuilt from the repo alone): 48 public foreign keys to `auth.users`. Of these, 37
cascade, 10 are `SET NULL` audit and actor links, and 1 is an open blocker (`RESTRICT`):

- **Fixed by pending migration `20261210000800_entitlement_grants_granted_by_set_null` (apply it before the purge):** `ocade_entitlement_grants.granted_by` was `ON DELETE RESTRICT`. Deleting an admin who granted an
  entitlement fails with a foreign-key violation. This was confirmed on the scratch database. Change the key to
  `SET NULL`, or reassign those grants, before scheduling the purge.

**The 48 is a lower bound, not the production inventory.** Seven migrations fail to load on the stub, and six
migrations have no SQL in the repo at all (`supabase/migrations/MISSING_STATEMENTS.txt`). Their failures are:

- `20261001091000_web_push_subscriptions` and `20261001093000_push_follows_the_session` have no SQL body, only a
  snapshot note. Any table they create, and any user key it has, is unknown.
- `20261206100231_production_actor_foreign_key_indexes` and `20261207163859_approved_usage_policy` reference
  `ocade_usage_adjustments` and `ocade_unlimited_grants`, which no file in the repo creates. Their owning migrations
  are among the six with no SQL. An actor key to `auth.users` on `ocade_usage_adjustments` is likely and unverified.
- `20260930090000`, `20260930091000` and `20260930092000` have a broken statement boundary (a `NOTIFY` with no
  terminator, a stray `COMMIT`). Statements after the break may not have run.

A run against the real production schema will probably report keys the scratch run did not see. That is the test
working, not failing. The purge must not be scheduled until `strict_purge=1` passes on a schema-only copy of
production. Use a copy, never the live project.

## Deviations from the earlier contract (superseded)

The earlier contract README said `200 {"deleted": true}` after the auth user was removed. The brief
replaces that with a soft delete and `202`, so the site (`Account.tsx`) now sees success while the account
still exists until the purge runs. The site copy should say that deletion is scheduled. That change is out of
scope here.

## Open risks

- **Sessions.** Access tokens already issued stay valid until they expire, even after the global sign-out. Deleting
  the auth user in the purge invalidates them. Until then, functions that accept JWTs will accept them.
- **Profile required.** An account without a profile row cannot request deletion (`409 profile_missing`), and the
  purge finds accounts only through profiles.
- **Column grants.** `profiles.deletion_requested_at` has no grant to `authenticated`, so a user cannot set or clear
  it through the API. A user could still write their own row through an existing `INSERT` grant. That is
  self-affecting only.
- **Purge not scheduled.** Until a scheduler sends the purge call, requested accounts are never removed.
- **Open blocker.** See the cascade proof above.
- **Recent-sign-in window and the site.** A user who signed in more than five minutes ago must sign in again before
  deleting. The site has to handle `403 reauthentication_required`. That site change is out of scope here.

## Tests

```
node --test supabase/functions-pending/ocade-account-delete/state.test.ts
node --test supabase/functions-pending/ocade-account-delete/handler.test.ts
node --test supabase/functions-pending/ocade-account-delete/credentials.test.ts
```

The three files cover the state rules and purge stub, the handler (both callers, the recent-sign-in gate and the
purge route), and the token proof-time and secret comparison.

## Deployment

Deploy with `--no-verify-jwt`. The handler checks the JWT itself, so the gateway check adds nothing and must not
reject the request before the handler's own response. The purge call sends the platform secret key as the `apikey`
header, which the gateway passes through.
