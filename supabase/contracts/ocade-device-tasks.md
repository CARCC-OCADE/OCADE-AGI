# Contract: ocade-device-tasks

Status: pending. Not deployed. Implementation: `supabase/functions-pending/ocade-device-tasks/`.
Schema: `supabase/migrations-pending/20261211000100_device_task_queue.sql` (and its `.down.sql`).
Depends on: `supabase/migrations-pending/20261211000000_device_pairing.sql` (device tokens).
Client: the companion's `SupabaseTaskQueue` (`apps/companion/companion/queue.py`) is written against this.

## Purpose

A paired companion pulls the tasks the web app queued for it, claims one, and reports progress,
result and errors. Tasks live in `public.jarvis_tasks`. Devices never read or write that table; the
edge function calls four service-role RPCs, and the RPCs enforce device scope and the status machine
inside one transaction each.

## Authentication

Every request carries:

- `apikey: <project publishable key>`. Not a secret.
- `Authorization: Bearer <device token>`. The token comes from `ocade-device-pair`.

The function accepts only a token of 43 base64url characters, hashes it with SHA-256 and calls
`ocade_device_authenticate(token_hash)`. That RPC refuses:

- an unknown token,
- a revoked device (`jarvis_devices.revoked_at` set, for example by `ocade_revoke_my_computer`),
- a device with no account.

Each refusal is `401 {"error": "unauthenticated"}`, and the database is not called for a malformed
token. Every later RPC is scoped to both the device id and the owner's account id from that answer, so a
task of another device or another account is never reachable. `last_seen_at` is written at most once a
minute.

Base URL: `{SUPABASE_URL}/functions/v1/ocade-device-tasks`

## Endpoints

### `GET /tasks`

Lists this device's tasks in `queued` status, oldest first, at most 20.

```json
{ "tasks": [ { "id": "uuid", "capability": "string", "prompt": "string", "created_at": "rfc3339" } ] }
```

- Only `capability`, `prompt` and `created_at` leave the database, besides `id`.
- The companion checks `capability` against its local allowlist before it claims. A task it refuses
  is reported as `denied` (see the machine below).

### `POST /tasks/{id}/claim`

Moves the task from `queued` to `claimed`, atomically, for this device and account.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"claimed": true}` | This call won the claim. |
| 409 | `{"claimed": false}` | The task is not queued for this device. It was claimed elsewhere, cancelled, or does not exist here. |
| 409 | `{"claimed": false, "error": "device_busy"}` | This device already holds another open task (`claimed`, `running`, `waiting` or `taken_over`). |

The claim sets `claimed_at`. The device may hold only one open task at a time, enforced by a unique
index.

### `PATCH /tasks/{id}`

Reports progress, a result, or an error. Body:

```json
{ "status": "running | completed | failed | denied | stopped | handed_over", "reason": "optional, <= 500 chars", "result": "optional, <= 8000 chars" }
```

- `reason` carries a progress note, or the error text on `failed`.
- `result` carries the outcome on `completed`. It is stored as sent.
- Any other key is refused with 400. Bodies over 16 KiB are refused with 413.
- A status outside the list above is `400 {"error": "invalid_status"}`. In particular `claimed`,
  `queued`, `waiting` and `blocked` are never device statuses.

Responses:

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"status": "<the status sent>"}` | Accepted. |
| 400 | `{"error": "invalid_request"}` or `{"error": "invalid_status"}` | Bad body or status. |
| 404 | `{"error": "not_found"}` | No such task for this device and account. |
| 409 | `{"error": "status_locked"}` | The task was cancelled or handed over. Final. Do not retry. |
| 409 | `{"error": "invalid_transition"}` | The move is not in the machine below. |
| 415 | `{"error": "content_type_required"}` | Content-Type is not JSON. |

Every response carries `Cache-Control: no-store`. No response, and no log line, contains the token, the
prompt or the result.

## Status machine (enforced in the RPC, inside one locked transaction)

Stored statuses are the `jarvis_tasks` values. The device sends wire names. The only renaming is
`handed_over` (wire) to `taken_over` (stored), because `taken_over` already exists in the table and is
already in the open-task index.

| From (stored) | Device may move to |
|---|---|
| `queued` | `denied` |
| `claimed` | `running`, `failed`, `stopped`, `taken_over` (wire `handed_over`) |
| `running` | `running` (progress), `completed`, `failed`, `stopped`, `taken_over` |
| `waiting` | `running`, `completed`, `failed`, `stopped`, `taken_over` |
| `stopped`, `taken_over` | nothing. Any device report is `status_locked`. |
| `completed`, `failed`, `denied` | nothing. Any device report is `invalid_transition`. |

Rules that follow from the table:

- **Cancellation.** The web app cancels by setting `stopped`. A claimed or running task cancelled that
  way is refused on the device's next report with `status_locked`. A queued task cancelled that way is
  no longer listed and cannot be claimed, so the claim gets 409.
- **Handover.** The device reports `handed_over`, stored as `taken_over`. It becomes sticky. A late
  `completed` from the same run gets `status_locked`, so it cannot overwrite the handover.
- **Waiting.** `waiting` is a state the web app sets when the task is paused for the user. The device
  does not set it. A paused task can be resumed (`running`) or finished by the device.
- **Progress.** `running` to `running` updates `reason`. It is the only way to report progress, and it is
  an addition to the README's machine, made because the task needs progress reports.
- **Terminal.** `completed`, `failed` and `denied` accept no further device report.

## Database changes (migration 20261211000100)

- `jarvis_tasks.status` now also accepts `queued`, `claimed` and `denied`. Existing values are unchanged.
- New columns: `capability` (1-64 chars), `prompt` (1-16000 chars), `reason` (<= 500 chars),
  `claimed_at`.
- A row in `queued`, `claimed` or `denied` must have `capability` and `prompt`.
- `jarvis_tasks_one_open_per_device` now includes `claimed`. A device holds at most one open task.
- `jarvis_task_frame_is_temporary` also sets `finished_at` for `denied`.
- `ocade_device_authenticate`, `ocade_device_list_tasks`, `ocade_device_claim_task` and
  `ocade_device_report_task` are service-role only.
- `device_id` stays nullable. Deleting a device sets it to NULL on its tasks; it does not fail.

## What the web app does

The web app, not this function, creates tasks. A device task is an ordinary `jarvis_tasks` row with:

- `status = 'queued'`, `device_id` = the target device, `user_id` = the owner,
- `conversation_id` = a `jarvis` conversation of the same owner (required by the table),
- `title`, `capability`, `prompt` (required for `queued`).

The web app is the only writer of `waiting`, `blocked` and `stopped` from outside the device.

## Errors and retries

- Network errors and 503: retry with backoff. Retries are not free of consequence:
  - A claim that already succeeded answers a retry with 409 `claimed: false`. The companion keeps the
    task it last saw answered 200 and does not treat that 409 as a loss.
  - A report that already succeeded answers a repeat of a terminal status with 409
    `invalid_transition`. The companion treats that as recorded only when its earlier report returned 200.
- 409 `status_locked`: final. Stop the task and do not retry.
- 401: the token is revoked or unknown. Stop polling and ask the user to pair again.

## Deployment notes

- Deploy with gateway JWT verification off. The companion sends only the publishable key and the device
  token, which is not a Supabase JWT. The function enforces its own authentication. This must be checked
  before deployment; the code cannot enforce it.
- The service key is read from the function's runtime environment only and is never returned.

## Out of scope

- Queuing tasks (the web app's job, above).
- Progress beyond a text note (no checkpoint or step count in the API yet).
- A `GET /tasks/{id}` status poll. Cancellation is observed through `status_locked` on the next report.
