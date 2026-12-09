# Contract: ocade-device-pair

Status: pending. Not deployed. Implementation: `supabase/functions-pending/ocade-device-pair/`.
Schema: `supabase/migrations-pending/20261211000000_device_pairing.sql` (and its `.down.sql`).
Clients: the website (browser mode) and the companion's `pairing.py` (companion mode).

## Purpose

A signed-in user asks the website for a pairing code. The website shows it: six decimal digits,
valid for 10 minutes, usable once. Two things then happen, in either order:

1. The browser binds a device row to the account (browser mode). It receives the device id and name.
   It never receives a token.
2. The companion redeems the code with its device name and platform (companion mode). It receives the
   device id and a token, once. The token is the credential for `ocade-device-tasks`.

A long-lived device token never reaches the browser.

## Two halves before the function

### 1. Issue (website, signed-in user)

RPC `public.ocade_issue_device_pairing_code()`, called with the user's session through
`supabase.rpc()`. It returns the code as `text`.

- Account binding: the owner is `auth.uid()` from the caller's JWT. Nothing in a request chooses the
  account.
- With no `auth.uid()`, the call raises `insufficient_privilege`.
- Only `authenticated` has EXECUTE. `anon` and `PUBLIC` do not.
- Issuing a new code closes the account's earlier live code, so at most one code is live per account.
- The code is stored only as `sha256(code)`. The plain code exists only in the caller's response.
- Each issue also deletes any device row left unfinished by a code that has now expired (see
  Browser mode). Devices with a token are never touched.

## The function

`POST {SUPABASE_URL}/functions/v1/ocade-device-pair`

Headers:

- `apikey: <project publishable key>`. Not a secret. No user JWT is needed. The code is the
  credential, and the owner comes from the code, not from the caller.
- `Content-Type: application/json`

The mode is chosen by the body. Any other shape is a 400.

### Browser mode: body `{"code": "123456"}`

Binds a device row to the code's account. Idempotent: the same code always returns the same device.

- Response 200: `{"device": {"id": "uuid", "name": "New device"}}`. No token, no hash, no other field.
- The row is created by the bind RPC with `user_id` = the code's owner, `kind = 'agent'`, and the
  default name. Name and platform are filled in by the companion step.
- The bind does not close the code. The companion can still redeem it until it expires.

### Companion mode: body `{"code": "123456", "device_name": "...", "platform": "..."}`

Completes the pairing and returns the token. Both `device_name` and `platform` are required together.

- `code` must match `^[0-9]{6}$` exactly.
- `device_name` is trimmed and must be 1-64 characters. It is for display only and is never used for
  authorization.
- `platform` must be `linux`, `macos` or `windows`.
- Response 200: `{"device_id": "uuid", "token": "string"}`. The token is returned once.
- If the code was bound first, the bound device row is completed: its name and platform are set, and
  the token hash is attached. The device id is the same one the browser received.
- If the code was not bound, a new `jarvis_devices` row is created.

### Common rules

- Bodies over 1024 bytes are refused. Extra keys beyond the two shapes are refused.
- The same code is never valid in both modes after companion mode has run. Once redeemed, it is
  closed.

## Responses

| Status | Body | Meaning |
|---|---|---|
| 200 (browser) | `{"device": {"id": "uuid", "name": "string"}}` | Code bound. No token. |
| 200 (companion) | `{"device_id": "uuid", "token": "string"}` | Code accepted. The token is returned once. |
| 400 | `{"error": "invalid_request"}` | Malformed JSON, a body that matches neither mode, or a field outside the rules above. |
| 401 | `{"error": "invalid_code"}` | Unknown, wrong, expired, already used, or superseded. The same answer for all of them. |
| 405 | `{"error": "method_not_allowed"}` | Any method other than POST. |
| 413 | `{"error": "request_too_large"}` | Body over 1024 bytes. |
| 415 | `{"error": "content_type_required"}` | Content-Type is not `application/json`. |
| 429 | `{"error": "too_many_attempts"}` | The source has too many recent failures (see Rate limits). |
| 503 | `{"error": "service_unavailable"}` | Database failure. Safe to retry. No detail is returned. |

Every response carries `Cache-Control: no-store`. No response echoes the submitted code. No log line
contains the code, the token or the request body.

## Server behaviour

1. The function checks the method, content type and size, then validates the body and picks the mode.
2. For companion mode only, it generates a token: 32 random bytes from `crypto.getRandomValues`,
   base64url without padding.
3. It computes `code_hash = sha256(code)`, `source_hash = sha256("pair-source:" + client address)`,
   and for companion mode `token_hash = sha256(token)`. The client address is the LAST entry of
   `x-forwarded-for` (the one the trusted proxy appends), or `unknown`. Earlier entries are client-supplied
   and are ignored. The raw address is never stored.
4. It calls the RPC for its mode with the service key. Each RPC runs in one transaction.
   - `ocade_bind_device_pairing` (browser mode). If the source is over its limit, it returns
     `too_many_attempts`. It locks the live, unexpired code by hash. A miss counts as a failure and
     returns `invalid_code`. A hit creates the device row (first time only) and returns it.
   - `ocade_redeem_device_pairing` (companion mode). The same source check and locked code lookup. On a
     hit, it closes the code, then creates or completes the device row, then inserts
     `jarvis_device_tokens(device_id, token_hash)`. The row lock on the code is the single-use check:
     a second redemption waits, then finds nothing.

## The device row

The rows are written to the existing `public.jarvis_devices` table:

| Column | Value |
|---|---|
| `id` | generated uuid (the `device_id` returned to the caller) |
| `user_id` | `user_id` of the pairing code. Never taken from the request. |
| `name` | `New device` after the browser step; the trimmed `device_name` after companion mode |
| `platform` | NULL after the browser step; `platform` after companion mode |
| `kind` | `'agent'` |
| `last_seen_at` | NULL after the browser step; `now()` after companion mode |
| `enrollment_expires_at`, `public_key` | NULL. Pairing does not use the public-key enrollment flow. |

The token hash is stored in `public.jarvis_device_tokens`, not in `jarvis_devices`. The token itself
is stored nowhere. A device row with no token row cannot authenticate to `ocade-device-tasks`.

Cleanup: an unfinished browser-bound row (no token, bound to a code that has since expired) is deleted
the next time its account issues a code. Completed rows are never removed by this path.

## Rate limits and expiry

- A code is valid for 10 minutes from issue.
- One live code per account. Issuing another closes the previous one.
- The per-source counter allows 10 failed attempts per source per 10-minute window, counted across
  both modes. The 11th attempt in that window gets 429 until the window ends. A success does not reset
  the counter.
- A global counter allows 50 failed attempts across all sources per 10-minute window. Once it is full,
  every source gets 429 until the window ends. It stops a client from rotating source addresses to
  reset the per-source counter.
- Per-code lockout (5 failures per code, as the old README said) is **not** implemented. The companion
  and the browser send only the six digits, so a wrong guess cannot be attributed to a particular code.
  The per-source counter is the enforced limit in its place.
- Issue has no separate rate limit beyond replacing the account's live code.
- The database keeps no raw addresses and no plain codes. Expired codes are deleted after a day, and
  source counter rows after a day.

## Authentication and secrets

- The endpoint needs no user JWT. The code is the credential for one pairing. The token is the
  credential for everything after it.
- The service key is read from the function's runtime environment only. It is never sent to a
  client.
- Deploy with gateway JWT verification off, because the browser and the companion send only the
  publishable key. This is a deployment requirement to verify before deploy; the code cannot enforce it.
- The browser needs no token for this endpoint, and the response carries none.

## Out of scope

- Revoking a device. The web account already does this with `ocade_revoke_my_computer`, which sets
  `revoked_at`. `ocade-device-tasks` refuses revoked devices.
- Rotating a token. Pair again to get a new device row and token.
- Second-factor gating on issue. Not specified here; a product decision.
- Changes to `apps/site` or `apps/companion`. They are written against this contract and are not
  edited here.
