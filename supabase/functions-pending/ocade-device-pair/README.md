# ocade-device-pair (pending)

Status: **implemented, not deployed**. Source is in this folder; the migration is
`supabase/migrations-pending/20261210000100_ocade_device_pairing.sql` (with `.down.sql`). Move both to
`supabase/functions/` and `supabase/migrations/` after review. The companion client
(`apps/companion/companion/pairing.py`) is the wire-format authority, and this implementation matches it.

## Purpose

Exchanges a one-time six-digit code, shown on the OCADE website, for a long-lived device token. The
companion stores the token locally and uses it for every `ocade-device-tasks` call.

## Endpoints

### `POST /start` (website, user JWT)

Headers: `Authorization: Bearer <user access token>`, `apikey: <publishable key>`, `Origin: https://ocade.in`.

Response `200`: `{"code": "045678", "expires_at": "rfc3339"}`. Valid for 10 minutes. The code is returned
once. A missing or foreign Origin gets `403 origin_not_allowed`. An invalid JWT gets `401`.

### `POST <function root>` (companion), alias `POST /complete`

Headers: `apikey: <publishable key>`, `Content-Type: application/json`. No user session and no Origin.

Body: `{ "code": "123456", "device_name": "1-64 chars", "platform": "linux|macos|windows" }`.
Unknown fields are ignored. No device fingerprint is accepted, because the companion never sends one and
`jarvis_devices` has no column for it.

Response `200`: `{"device_id": "uuid", "token": "string"}`. The token is returned once.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"device_id", "token"}` | Code accepted. |
| 400 | `{"error": "invalid_request"}` | Body is not JSON, or fields are not valid. |
| 401 | `{"error": "invalid_code"}` | Wrong, unknown, replayed or expired code. |
| 403 | `{"error": "origin_not_allowed"}` | Browser origin is not `https://ocade.in`. |
| 405 | `{"error": "method_not_allowed"}` | Not POST. |
| 413 | `{"error": "request_too_large"}` | Body over 4 KiB. |
| 429 | `{"error": "too_many_attempts"}` | This client has five failed completions in the last 10 minutes. |
| 503 | `{"error": "service_unavailable"}` | Store failure. Nothing partial is returned. |

## Storage

- `ocade_device_pairings`: a per-row random salt and `sha256(salt ":" code)`. The code is never stored.
  `consumed_at` is set by a guarded update (`consumed_at IS NULL AND expires_at > now`) before the device
  is created, so a code is spent once even under a race.
- `ocade_device_tokens`: `sha256(token)` only, with `revoked_at`. A token is accepted only when it is
  unrevoked and its `jarvis_devices` row has `revoked_at IS NULL`.
- `jarvis_devices`: a new row per pairing (`user_id`, `name`, `platform`, `kind = 'agent'`).
  `enrollment_expires_at` stays NULL, which the `jarvis_devices_pending_shape` constraint requires once
  `user_id` is set.
- `ocade_device_pair_throttle`: failed completions per `sha256(client address)`.
- RLS is enabled on every new table, with no policies and no anon or authenticated grants (service role only).

## Deviations from the original brief

1. **Five attempts are counted per client, not per code.** A wrong code cannot be attributed to a pairing,
   because `/complete` takes only the code. A per-pairing counter would need a pairing id the companion
   does not send. The client address is the last `X-Forwarded-For` entry, which the gateway appends. Earlier
   entries are client-supplied and are ignored. If the gateway does not set this header, every caller shares
   the `unknown` bucket.
2. **Code uniqueness.** `/start` re-draws any code that a live pairing already matches, so a completion names
   exactly one account. Two concurrent `/start` calls can still draw the same code (no lock), but the
   consumption guard keeps that from pairing a device twice.
3. **`/complete` is served at the function root.** The companion posts to the bare path, so the root is
   the completion route and `/complete` is an alias.
4. **Gateway JWT verification.** Deploy with `--no-verify-jwt`. `/start` verifies the user JWT itself with
   `auth.getUser`, and `/complete` is called with the publishable key only. There is no `supabase/config.toml`
   in this repository to set this.
5. **Website flow.** The site (`apps/site/src/pages/ConnectComputer.tsx`) still submits the code and expects
   `{device: {id, name}}`. That is the reverse of this contract. It is out of scope and must be reconciled.

## Companion client expectations

- The companion checks the six-digit format locally before any request.
- Any 4xx answer is reported as "pairing code rejected", without the code or the response body.
- The token is sent only in the `Authorization` header of later calls, never in a query string.
