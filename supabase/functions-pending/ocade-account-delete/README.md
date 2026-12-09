# ocade-account-delete (pending)

Status: contract only. Not deployed, not in `supabase/functions/`. The customer site
(`apps/site/`) calls it from the Account page. Move this folder to
`supabase/functions/ocade-account-delete/` when the function is implemented and reviewed.

## Request

- Method: `POST`
- URL: `<SUPABASE_URL>/functions/v1/ocade-account-delete`
- Headers, sent by `supabase.functions.invoke()` in the browser:
  - `Authorization: Bearer <user access token>` (the signed-in user's JWT, never a service key)
  - `apikey: <publishable key>`
  - `Content-Type: application/json`
- Body:

```json
{ "confirmation": "DELETE" }
```

The browser only sends this after the user types `DELETE`. The server must check it again.

## Server behaviour

1. Answer `OPTIONS` preflight with the CORS headers below and no body.
2. Reject any method other than `POST` with 405.
3. Read the bearer token and call `auth.getUser(token)` on a client that uses the publishable
   key. Do not trust `getSession()` or an unverified JWT payload. No valid user means 401.
4. Require `confirmation === "DELETE"` exactly. Otherwise 400.
5. Delete the caller's application rows (`jarvis_devices`, stored provider keys, task data)
   and then the auth user, using the service role key. The key is read from the function's
   runtime environment only (`SUPABASE_SERVICE_ROLE_KEY`) and is never put in the site or in a
   response. The user id comes from step 3, never from the request body.
6. Return 200 only after the auth user is gone. If any step fails, return 500 and leave no
   partial success claim. The client keeps the account visible and shows the error.

## Responses

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ "deleted": true }` | Account and its data removed. The client signs out locally. |
| 400 | `{ "error": "confirmation_required" }` | Body missing or `confirmation` is not `"DELETE"`. |
| 401 | `{ "error": "unauthenticated" }` | Missing, invalid or expired token. |
| 405 | `{ "error": "method_not_allowed" }` | Any method other than POST or OPTIONS. |
| 500 | `{ "error": "delete_failed" }` | A deletion step failed. Safe to retry. |

## CORS

- `Access-Control-Allow-Origin`: the exact site origin, not `*`.
- `Access-Control-Allow-Methods: POST, OPTIONS`
- `Access-Control-Allow-Headers: authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage`

The last list matches what supabase-js sends. Keep it in sync if the client version changes.

## Open items before deployment

- The list of application tables to clear in step 5 is not defined in this repository. It
  has to match the real schema.
- Confirm whether deleting the auth user cascades to those tables or whether the function must
  delete them first.
- No test for this function exists yet. Add one against a temporary project before deploying.
