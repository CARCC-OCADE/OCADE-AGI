# Contract: ocade-device-tasks

Status: pending. Not deployed. Implementation: `supabase/functions-pending/ocade-device-tasks/`.
Schema: `supabase/migrations-pending/20261211000100_device_task_queue.sql` (and its `.down.sql`).
Depends on: `supabase/migrations-pending/20261211000000_device_pairing.sql` (device tokens).
Client: the companion's `SupabaseTaskQueue` (`apps/companion/companion/queue.py`) is written against this.

## Purpose

A paired companion pulls the tasks the web app queued for it, claims one, and reports progress,
result and errors. Tasks live in `public.jarvis_tasks`. Devices never read or write that table; the
edge function calls five service-role RPCs, and the RPCs enforce device scope and the status machine
inside one transaction each. Progress lines are appended to `public.jarvis_task_events` through
`POST /progress`; the website reads them through RLS.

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

### `POST /progress`

Appends one progress event to a task this device holds. Body:

```json
{ "task_id": "uuid", "seq": 1, "kind": "tool | message | status", "text": "string, 1 to 2000 characters" }
```

- Append-only. Idempotent on `(task_id, seq)`: a repeat with the same `kind` and `text` answers 200 with
  `duplicate: true` and stores nothing. The same `seq` with a different event answers 409 `seq_conflict`.
- Monotonic per task: a `seq` at or below the task's highest stored `seq` is 409 `seq_out_of_order`. Gaps
  are allowed, so a dropped event does not block later ones.
- `text` is bounded by characters, not bytes. The companion sends at most 500 characters per event, the
  same cap as a result. The server refuses anything over 2000 with 400; it does not clip.
- Only the device that claimed the task can write, and only while the task is open for it (`claimed`,
  `running` or `waiting`). The RPC requires `claimed_at` to be set, which only the claim RPC does, so a row
  the web wrote straight into `running` for a device is not writable. The RPC scopes the write by device
  and owner, as every other call does.
- **Redaction is not server-side.** Results are not redacted by this function either; they are stored as
  sent. The companion removes every registered secret (device token, engine key) and caps the text before
  it is sent, for progress and results alike.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"seq": n, "duplicate": false}` | Written now. |
| 200 | `{"seq": n, "duplicate": true}` | An identical event already holds this seq. Safe to retry. |
| 400 | `{"error": "invalid_request"}` or `{"error": "invalid_kind"}` | Bad body, seq, text or kind. |
| 404 | `{"error": "not_found"}` | No such task for this device and account, or one this device never claimed (queued tasks included). |
| 409 | `{"error": "status_locked"}` | The task was cancelled or handed over. Final. Stop the run; do not retry. |
| 409 | `{"error": "invalid_transition"}` | The task was claimed by this device and has finished (`completed`, `failed` or `denied`). |
| 409 | `{"error": "seq_conflict"}` | The seq holds a different event. |
| 409 | `{"error": "seq_out_of_order"}` | The seq is at or below the task's highest seq. |
| 413 | `{"error": "request_too_large"}` | Body over 16 KiB. |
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
- **Progress.** `running` to `running` updates `reason`, a one-line note. Richer progress is the append-only
  event log of `POST /progress`, which does not move the status at all. It is refused on any task not open
  for the device, so it cannot reopen a finished or sticky task.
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

## Database changes (migration 20261211000200, progress events)

- New table `public.jarvis_task_events`: `task_id` (FK to `jarvis_tasks`, cascades on delete), `seq`
  (>= 1), `kind` (`tool`, `message`, `status`), `text` (1-2000 characters), `created_at`. Primary key
  `(task_id, seq)`.
- Append-only: a trigger refuses `UPDATE`. Delete is allowed, so deleting a task removes its events.
- RLS is on. `anon` has no grant. `authenticated` has `SELECT` only, and the policy shows a row when the
  task's `user_id` is the caller. No insert, update or delete grant to `authenticated`.
- `service_role` has `SELECT` and `INSERT`. The only writer is `ocade_device_append_task_event`, a
  service-role RPC that locks the task row and checks device, owner, open status and seq.
- The down migration refuses to run while any event exists.
- Not added: a `supabase_realtime` publication entry. The website reads progress by polling `SELECT`.

## What the web app does

The web app, not this function, creates tasks. A device task is an ordinary `jarvis_tasks` row with:

- `status = 'queued'`, `device_id` = the target device, `user_id` = the owner,
- `conversation_id` = a `jarvis` conversation of the same owner (required by the table),
- `title`, `capability`, `prompt` (required for `queued`).

The web app is the only writer of `waiting`, `blocked` and `stopped` from outside the device.

The website shows progress by reading `jarvis_task_events` for its own tasks (`SELECT`, RLS-scoped, ordered
by `seq`). It never writes that table.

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
- Progress beyond a line of text (no checkpoint, percentage or step count in the API yet).
- Rate limits on progress. A busy run sends one event per tool step; a per-task cap is not enforced yet.
- A `GET /tasks/{id}` status poll. Cancellation is observed through `status_locked` on the next report.
