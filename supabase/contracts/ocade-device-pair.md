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
- Limit: an account may create at most 5 codes in any trailing 10-minute window, counted by creation
  time whether or not the code was later used or closed. A sixth issue in that window raises SQLSTATE
  `53400` (`configuration_limit_exceeded`) and creates nothing. Other accounts are not affected. Issues
  for one account are serialized by a transaction-scoped advisory lock, so the count cannot be raced past.
- The code is stored only as an unkeyed `sha256(code)` (see Not implemented). The plain code exists
  only in the caller's response.
- A successful issue also cleans up this account's rows only (see Cleanup under The device row). The
  cleanup runs in the same transaction, so an issue that hits the limit cleans up nothing.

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
| 429 | `{"error": "too_many_attempts"}` | The source counter or the global counter is at its limit (see Rate limits). |
| 503 | `{"error": "service_unavailable"}` | Database failure. Safe to retry. No detail is returned. |

Issue is an RPC, not this endpoint. Its limit reaches the website as SQLSTATE `53400`, not as an HTTP
status.

Every response carries `Cache-Control: no-store`. No response echoes the submitted code. No log line
contains the code, the token or the request body.

## Server behaviour

1. The function checks the method, content type and size, then validates the body and picks the mode.
2. For companion mode only, it generates a token: 32 random bytes from `crypto.getRandomValues`,
   base64url without padding.
3. It computes `code_hash = sha256(code)`, `source_hash = sha256("pair-source:" + client address)`,
   and for companion mode `token_hash = sha256(token)`. The client address is the LAST entry of
   `x-forwarded-for` (the one the trusted proxy appends), or `unknown`. Earlier entries are client-supplied
   and are ignored. Other client headers are ignored too, since a client can set them. A request without
   the header shares the `unknown` bucket, which is a stricter limit, not a looser one. The raw address is
   never stored.
4. It calls the RPC for its mode with the service key. Each RPC runs in one transaction.
   - `ocade_bind_device_pairing` (browser mode). If either failure counter is at its limit, it returns
     `too_many_attempts`. It locks the live, unexpired code by hash. A miss counts as a failure and
     returns `invalid_code`. A hit creates the device row (first time only) and returns it.
   - `ocade_redeem_device_pairing` (companion mode). The same counter check and locked code lookup. On a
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

Cleanup (per account, on a successful issue): deletes this account's device rows that have no token row
and whose bound pairing code is closed or expired. Those are browser binds the companion never completed.
Other accounts' rows are never touched. Devices with a token are never removed by this path, and
completed rows are never removed by it either.

## Rate limits and expiry

- A code is valid for 10 minutes from issue. An expired or closed code is never accepted.
- One live code per account. Issuing another closes the previous one.
- Issue limit: 5 codes per account per trailing 10 minutes (see Issue). The sixth raises SQLSTATE `53400`.

Failure counters. Two counters live in `public.jarvis_pairing_attempts`, each over a 10-minute window:

- Per source: 10 failed attempts. The key is the `source_hash` from Server behaviour step 3.
- Global: 50 failed attempts across all sources. One row, keyed by a fixed hash of a constant string,
  so it cannot collide with a source key.

Rules:

- A failed attempt is a bind or redeem request whose code is unknown, wrong, expired, closed or
  superseded. Both modes count. A success never counts and never resets a counter.
- A window is not sliding. It starts at the first failure after the previous window ended, and the
  counter restarts when the window ends.
- The counters are checked before the code lookup. While either is at its limit, every request gets
  429 `too_many_attempts`, whether or not its code is valid, and a blocked request adds no failure. The
  11th attempt from one source gets 429 until that source's window ends. While the global counter is
  full, every source gets 429 until the global window ends.
- The global cap is what stops a client from rotating addresses to get fresh per-source counters. The
  cost is that a client which fills the global counter blocks pairing for every source for up to
  10 minutes.
- Pruning: each check deletes every counter row, for all sources, whose window started more than
  10 minutes ago. Counter rows are not kept for a day.

Per-code lockout is NOT implemented. The old README's rule (5 failures per code, then the code is
burned) is not in force. The companion and the browser send only the six digits, so the server cannot
tell which code a wrong guess was aimed at. A per-code counter needs a code identifier in the request,
which is a contract change. The per-source and global counters are the enforced limits instead.

Retention:

- Codes whose `expires_at` is more than a day in the past are deleted by their account's next issue.
  The migration adds no scheduled cleanup job, so an account that never issues again keeps those rows.
- The database keeps no raw addresses and no plain codes.

## Indexes

| Index | On | Purpose |
|---|---|---|
| `jarvis_pairing_codes_live_hash` (UNIQUE, partial) | `code_hash` WHERE `closed_at IS NULL` | One live code per hash. Serves the bind and redeem lookup. |
| `jarvis_pairing_codes_user_idx` | `user_id` | Issue limit count and cleanup, per account. |
| `jarvis_pairing_codes_device_idx` | `device_id` | Cleanup join. Supports the `ON DELETE SET NULL` foreign key. |
| `jarvis_pairing_codes_expires_idx` | `expires_at` | Expiry scans. Without it each issue reads the whole table. |
| `jarvis_device_tokens` primary key and UNIQUE | `device_id`, `token_hash` | One token row per device. Token hashes are unique. |
| `jarvis_pairing_attempts` primary key | `source_hash` | One counter row per source and one for the global key. |
| `jarvis_pairing_attempts_window_idx` | `window_started_at` | Pruning of expired windows. Without it each check scans the table. |

## Not implemented

- Per-code lockout. See Rate limits: it needs a code identifier in the request, a contract change.
- HMAC of codes. Codes are stored as an unkeyed `sha256(code)`. Six digits give only one million
  candidates, so a leaked table can be reversed by enumeration. A keyed hash (HMAC with a server-held
  key) is the intended fix. It is blocked on the owner's choice between two options: move issuance
  into the edge function, which then holds the key, or keep the key in Vault and have the RPC read it.
  Neither is in the migration or the function yet.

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
