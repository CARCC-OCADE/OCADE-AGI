# ocade-device-pair (pending contract)

Status: **pending**. Not deployed. The companion client (`apps/companion/companion/pairing.py`)
is written against this contract. The full contract, including the issue RPC and the rate-limit
change, is `supabase/contracts/ocade-device-pair.md`, and it governs where this file differs.
Implementation: `index.ts` and `handler.ts` in this folder, schema in
`supabase/migrations-pending/20261211000000_device_pairing.sql`.

## Purpose

Exchanges a one-time 6-digit pairing code, shown on the OCADE website, for a long-lived device
token. The companion stores the token locally (OS keyring, or a 0600 file under the OCADE home)
and uses it for every `ocade-device-tasks` call.

## Endpoint

`POST {SUPABASE_URL}/functions/v1/ocade-device-pair`

Headers:

- `apikey: <project publishable key>`. This is not a secret. No user session is required.
- `Content-Type: application/json`

Body:

```json
{ "code": "123456", "device_name": "string, 1-64 chars", "platform": "linux|macos|windows" }
```

## Responses

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"device_id": "uuid", "token": "string"}` | Code accepted. The token is returned once; only its SHA-256 is stored server-side. |
| 401 | `{"error": "invalid_code"}` | Wrong, unknown, already used or expired code. The client must not retry the same code. |
| 429 | `{"error": "too_many_attempts"}` | Per-code attempt lockout. |
| 400 | `{"error": "invalid_request"}` | Malformed body (code not exactly 6 digits, bad device fields). |

## Server rules (to implement)

- Codes are 6 decimal digits, single-use, and expire 10 minutes after issue.
- At most 5 failed attempts per code. After that the code is burned.
- `device_name` and `platform` are stored for display only and are never trusted for authorization.
- Responses never echo the submitted code.
- The token is never written to logs or to any URL.

## Companion client expectations

- A 6-digit format check happens locally before any request, so a malformed code never leaves the machine.
- Any 4xx answer is reported as "pairing code rejected", without the code or the response body.
- The token is sent only in the `Authorization` header of later calls, never in a query string.
