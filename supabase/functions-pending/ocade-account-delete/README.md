# ocade-account-delete (pending)

Status: **implemented, not deployed**. The source is in this folder. The request step is
`supabase/migrations-pending/20261210000300_ocade_account_deletion.sql` (with `.down.sql`). The customer
site (`apps/site/src/pages/Account.tsx`) calls it. Move the folder to `supabase/functions/` after review.

## Behaviour

A confirmed request does not delete the account at once. It starts a 24 hour grace period:

1. Verifies the user JWT with `auth.getUser`. The user id comes from that check, never from the body.
2. Runs `ocade_request_account_deletion()` **as the user**. It requires a recent second factor, if the user
   has one enrolled (`ocade_require_recent_strong_auth`). It sets `profiles.deletion_requested_at` once and
   keeps that value on repeat requests. It also revokes the user's devices and device tokens.
3. Ends every session with `auth.admin.signOut(token, 'global')`.
4. Deletes provider keys with the existing `ocade_delete_provider_key` RPC.
5. Returns `202`. The auth user is removed only by the purge job, after the grace period.

Each step is idempotent. A `500` can be retried safely, and the scheduled time does not move.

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
| 403 | `{"error": "second_factor_required"}` | The user has a second factor enrolled and has not used it in this session. |
| 403 | `{"error": "reauthentication_required"}` | The last proof is older than the recent-proof window. |
| 405 | `{"error": "method_not_allowed"}` | Not POST. |
| 409 | `{"error": "profile_missing"}` | No profile row exists, so there is nothing to mark. |
| 413 | `{"error": "request_too_large"}` | Body over 4 KiB. |
| 500 | `{"error": "delete_failed"}` | A step failed. Safe to retry. |

## State machine

```
active --request--> deletion_requested --(24h elapsed, purge job)--> auth user removed
```

A repeat request on a pending account keeps the first time (`applyRequest` in `state.ts`, mirrored by the SQL
`COALESCE`). The purge is due exactly at `requested_at + 24h`.

## Purge job (stub, not scheduled)

`purge.ts` contains `purgeDueAccounts`, which deletes each due account and counts failures without stopping.
It is tested but has no entry point and no schedule. Do not schedule it until the following are done:

- Every user-owned table is checked for `ON DELETE CASCADE` to `auth.users`. That check has not been done.
  Rows without the cascade would survive the purge.
- An edge function (for example `ocade-account-purge`) builds `PurgeDeps` with the service role, with
  `listRequested` reading `profiles.deletion_requested_at` and `deleteAuthUser` calling `auth.admin.deleteUser`.

## Deviations from the earlier contract (superseded)

The earlier contract README said `200 {"deleted": true}` after the auth user was removed. The brief
replaces that with a soft delete and `202`, so the site (`Account.tsx`) now sees success while the account
still exists until the purge runs. The site copy should say that deletion is scheduled. That change is out of
scope here.

## Open risks

- **Sessions.** Access tokens already issued stay valid until they expire, even after the global sign-out.
  Functions that accept JWTs will accept them until then.
- **Profile required.** An account without a profile row cannot request deletion (`409 profile_missing`).
- **Column grants.** `profiles.deletion_requested_at` has no grant to `authenticated`, so a user cannot set
  or clear it through the API. A user could still write their own row through an existing `INSERT` grant. That
  is self-affecting only.
- **Purge not scheduled.** Until the purge job exists, requested accounts are never removed.

## Deployment

Deploy with `--no-verify-jwt`. The handler checks the JWT itself, so the gateway check adds nothing and must not
reject the request before the handler's own response.
