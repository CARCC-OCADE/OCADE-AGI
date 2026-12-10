# ocade-device-tasks (pending)

Status: **implemented, not deployed**. Source is in this folder. The table is created by
`supabase/migrations-pending/20261210000200_ocade_device_tasks.sql` (with `.down.sql`). The companion's
`SupabaseTaskQueue` (`apps/companion/companion/queue.py`) is the wire-format authority, and this
implementation matches it. The local-file backend implements the same status machine.

## Purpose

Lets a paired device pull tasks the web app queued for it, claim them, and report progress. Devices never
touch a table directly. The function runs with the service role and enforces device scope and the status
machine.

## Table

`public.ocade_device_tasks` (new): `id`, `user_id`, `device_id` (FK `jarvis_devices`), `capability`,
`prompt`, `status`, `reason`, `created_at`, `claimed_at`, `updated_at`. RLS is enabled with no
anon or authenticated grants. The status set is `queued, claimed, running, completed, failed, denied,
stopped, handed_over`.

`public.jarvis_tasks` is **not** used. The live table is the web app's conversation-bound run record:
`conversation_id` is NOT NULL, and it has no `capability`, `prompt`, `reason` or `claimed_at` columns. Its
status CHECK excludes `queued`, `claimed`, `denied` and `handed_over`. Reusing it would require altering its
constraints, which is not additive.

## Authentication

Every request carries `apikey: <publishable key>` and `Authorization: Bearer <device token>`. The token
comes from `ocade-device-pair`. The function hashes it with SHA-256 and looks up `ocade_device_tokens`. The
token is accepted only when it is unrevoked and its `jarvis_devices` row has `revoked_at IS NULL`. Otherwise
the response is `401 unauthenticated`. The token never appears in a query string.

Base URL: `{SUPABASE_URL}/functions/v1/ocade-device-tasks`

## Endpoints

| Method and path | Success | Refusals |
|---|---|---|
| `GET /tasks` | `200 {"tasks": [{id, capability, prompt, created_at}]}`: this device's queued tasks, oldest first, at most 20 | 401 |
| `POST /tasks/{id}/claim` | `200 {"claimed": true}` | `409 {"claimed": false}` when the task is not queued for this device, or is unknown |
| `PATCH /tasks/{id}` body `{"status", "reason"?}` | `200 {"id", "status"}` | 400 `invalid_status`, 400 `invalid_reason`, 404 `task_not_found`, 409 `invalid_transition`, 409 `status_locked` |
| `POST /pause-check` | `200 {"paused": boolean}` | 401 |

Reportable statuses from the device: `running, completed, failed, denied, stopped, handed_over`. `claimed` is
reached only through the claim call.

### Status machine (server-enforced)

```
queued  -> claimed | denied        (claim call; denied is reported)
claimed -> running | failed | stopped | handed_over
running -> completed | failed | stopped | handed_over
```

- `stopped` and `handed_over` are sticky. Any later device update returns `409 status_locked`, so a late
  `completed` cannot overwrite a takeover.
- Any other move returns `409 invalid_transition`, including every move out of `completed`, `failed` or
  `denied`.
- Every write is guarded on the current status and the device id. A lost race returns `409 invalid_transition`.

### Pause check

`paused` is true when any of the device's control keys is paused in `ocade_service_controls`. The keys are
`jarvis_execution` (all devices) plus `jarvis_agent` for kind `agent`, `jarvis_extension` for kind `extension`.
Kind `android` has only `jarvis_execution`. Rows that are absent count as not paused.

## Deviations from the original brief

1. **Route names follow the companion client.** The brief named `GET /next` and `POST /report`. The shipped
   companion calls `GET /tasks`, `POST /tasks/{id}/claim` and `PATCH /tasks/{id}`. Implementing the brief's
   names would require a second status set that the companion cannot use.
2. **Table.** See the Table section.
3. **`/pause-check` is a POST**, as the brief specified. The companion does not call it yet, so the local kill
   switch remains the only stop that is honoured today.
4. **Kill-switch scope.** `ocade_service_controls` is global, not per owner. The brief's "owner's kill switch"
   is implemented as the device's kind key plus the global execution key.

## Deployment

Deploy with `--no-verify-jwt`. The gateway's user-JWT check must not apply to device tokens, and no
`supabase/config.toml` exists in this repository to set it.

## Companion client expectations

- Poll `GET /tasks` on the relay interval. Retry with backoff on network errors.
- Refuse to claim a task whose `capability` is not in the local allowlist. Report `denied`.
- Treat `409 status_locked` as final. Do not retry it.
- The `prompt` is passed to the local engine as-is and is never logged in full.
