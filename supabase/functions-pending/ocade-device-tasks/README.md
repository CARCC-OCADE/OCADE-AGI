# ocade-device-tasks (pending contract)

Status: **pending**. Not deployed. The companion's `SupabaseTaskQueue`
(`apps/companion/companion/queue.py`) is written against this contract. The local-file
backend implements the same semantics for tests.

The full contract is `supabase/contracts/ocade-device-tasks.md`. Where this README differs, the
contract governs: the table columns are added by `supabase/migrations-pending/20261211000100_device_task_queue.sql`,
`handed_over` is stored as `taken_over`, progress is `running` to `running`, and the function is
`handler.ts` and `index.ts` in this folder.

## Purpose

Lets a paired device pull tasks that the web app queued for it, claim them, and report progress.
Tasks live in `public.jarvis_tasks`. Devices never read or write that table directly; the edge
function runs with the service role and enforces device scope and status rules.

## Table (owned by the edge function's migration, not this contract)

`public.jarvis_tasks`: `id uuid pk`, `device_id uuid not null`, `capability text not null`,
`prompt text not null`, `status text not null`, `reason text null`, `claimed_at timestamptz null`,
`created_at timestamptz`, `updated_at timestamptz`. RLS is enabled with no policies for the anon role.

## Authentication

Every request carries:

- `apikey: <project publishable key>`
- `Authorization: Bearer <device token>` (issued by `ocade-device-pair`)

The function maps the token to `device_id` by its SHA-256. A missing or unknown token returns 401.

Base URL: `{SUPABASE_URL}/functions/v1/ocade-device-tasks`

## Endpoints

### `GET /tasks`

Returns tasks for this device in `queued` status, oldest first, at most 20.

```json
{ "tasks": [ { "id": "uuid", "capability": "string", "prompt": "string", "created_at": "rfc3339" } ] }
```

### `POST /tasks/{id}/claim`

Atomically moves the task from `queued` to `claimed` for this device.

- 200 `{"claimed": true}` when this call won the claim.
- 409 `{"claimed": false}` when the task is not `queued` or belongs to another device.

### `PATCH /tasks/{id}`

Body: `{"status": "<status>", "reason": "<optional, <= 500 chars>"}`.

Allowed statuses from the device: `running`, `completed`, `failed`, `denied`, `stopped`, `handed_over`.

### `POST /progress`

Body: `{"task_id": "uuid", "seq": 1, "kind": "tool | message | status", "text": "<1 to 2000 chars>"}`.
Appends one event to `jarvis_task_events`. Idempotent on `(task_id, seq)`; a higher `seq` is required for
a new event. Only the claiming device, and only while the task is open for it. Full statuses are in the
contract.

## Status machine (server-enforced)

```
queued  -> claimed | denied
claimed -> running | failed | stopped | handed_over
running -> completed | failed | stopped | handed_over
```

`completed`, `failed` and `denied` are terminal for normal transitions; a device update from them
returns 409 `{"error": "invalid_transition"}`.

- `stopped` and `handed_over` are sticky. Once set, any further device update returns
  409 `{"error": "status_locked"}`. This stops a late `completed` from a run that was
  already taken over from overwriting `handed_over`.
- A move the machine above does not list returns 409 `{"error": "invalid_transition"}`.
- Unknown statuses return 400.

## Companion client expectations

- Poll `GET /tasks` on the relay interval. Retry with backoff on network errors.
- Refuse to claim a task whose `capability` is not in the local allowlist. Report `denied`.
- Treat a 409 `status_locked` as final. Do not retry it.
- The `prompt` is passed to the local engine as-is and is never logged in full.
