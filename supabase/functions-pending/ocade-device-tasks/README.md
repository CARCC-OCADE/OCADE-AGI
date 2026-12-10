# ocade-device-tasks (pending)

Status: **implemented, not deployed**. Source is in this folder. The table is created by
`supabase/migrations-pending/20261210000200_ocade_device_tasks.sql` (with `.down.sql`). The companion's
`SupabaseTaskQueue` (`apps/companion/companion/queue.py`) is the wire-format authority, and this
implementation matches it. The local-file backend implements the same status machine.

## Purpose

Lets the website queue a task for one of the user's paired devices and STOP, Pause, Resume or Take Over
it, and lets the device pull its queued tasks, claim them, report progress and see the owner's controls.
Neither side touches the table directly. The function enforces ownership, device scope and the status
machine.

The `paused` status needs `supabase/migrations-pending/20261210000700_ocade_device_tasks_paused.sql`
(with `.down.sql`), which widens the status CHECK. Apply it with, or after, `20261210000200`.

## Table

`public.ocade_device_tasks` (new): `id`, `user_id`, `device_id` (FK `jarvis_devices`), `capability`,
`prompt`, `status`, `reason`, `created_at`, `claimed_at`, `updated_at`. RLS is enabled with no
anon or authenticated grants. The status set is `queued, claimed, running, paused, completed, failed,
denied, stopped, handed_over` (`paused` from the `000700` migration).

`public.jarvis_tasks` is **not** used, including by `POST /start`. The live table is the web app's conversation-bound run record:
`conversation_id` is NOT NULL, and it has no `capability`, `prompt`, `reason` or `claimed_at` columns. Its
status CHECK excludes `queued`, `claimed`, `denied` and `handed_over`. Reusing it would require altering its
constraints, which is not additive. A start that wrote `jarvis_tasks` would also be invisible to the
device, which polls `ocade_device_tasks`.

## Authentication

There are two credential families. A route accepts exactly one of them.

**Device routes** (`/tasks…`, `/pause-check`): every request carries `apikey: <publishable key>` and `Authorization: Bearer <device token>`. The token
comes from `ocade-device-pair`. The function hashes it with SHA-256 and looks up `ocade_device_tokens`. The
token is accepted only when it is unrevoked and its `jarvis_devices` row has `revoked_at IS NULL`. Otherwise
the response is `401 unauthenticated`. The token never appears in a query string. A device route accepts
a missing Origin (the companion sends none) and refuses any Origin other than `https://ocade.in`.

**Owner routes** (`/start`, `/control`), called by the website: `apikey: <publishable key>`,
`Authorization: Bearer <user access token>` (the signed-in user's Supabase session JWT) and
`Origin: https://ocade.in`, which the browser sends. The function verifies the JWT with `auth.getUser`.
A missing or invalid JWT is `401 authentication_required`; a device token is not accepted here, and a user
JWT is not accepted on device routes. A missing or foreign Origin is `403 origin_not_allowed`.

The site never holds a service-role key. Inside the function, the device-ownership check reads
`jarvis_devices` through a client that carries the caller's JWT, so the `jarvis_devices_own` RLS policy
decides ownership. `ocade_device_tasks` has no authenticated grant, so its reads and writes use the service
role server-side, and every one is filtered on the verified `user_id`.

Base URL: `{SUPABASE_URL}/functions/v1/ocade-device-tasks`

## Owner endpoints (for apps/site)

Every error body is `{"error": "<code>"}`. Every success body is JSON. Responses carry
`Access-Control-Allow-Origin: https://ocade.in`; `OPTIONS` preflight answers `204`.

### `POST /start`

Request body (at most 70,000 bytes):

```json
{ "device_id": "<uuid>", "capability": "chat.run", "prompt": "<text>" }
```

- `device_id`: one of the caller's devices, from `jarvis_devices`.
- `capability`: `^[a-z0-9][a-z0-9_.-]{0,63}$`. The device denies a capability outside its local allowlist
  (the companion's default allowlist is `chat.run`), and the task then reads `denied`.
- `prompt`: a string of 1 to 16,000 characters that is not only whitespace.

Success: `201 {"id": "<task uuid>", "status": "queued"}`.

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_request` | body is not JSON, or not an object |
| 400 | `invalid_device` | `device_id` is not a UUID |
| 400 | `invalid_capability` | `capability` fails the pattern |
| 400 | `invalid_prompt` | `prompt` is not a string, is blank, or is over 16,000 characters |
| 401 | `authentication_required` | missing or invalid user JWT |
| 403 | `origin_not_allowed` | missing or foreign Origin |
| 404 | `device_not_found` | the device does not exist or belongs to another user (indistinguishable) |
| 405 | `method_not_allowed` | not POST |
| 409 | `device_revoked` | the caller's device has been revoked |
| 413 | `request_too_large` | body over 70,000 bytes |
| 503 | `service_unavailable` | store failure |

### `POST /control`

Request body:

```json
{ "task_id": "<uuid>", "action": "stop" | "pause" | "resume" | "take_over" }
```

Success: `200 {"id": "<task uuid>", "status": "<new status>"}`.

| `action` | Allowed from | Writes |
|---|---|---|
| `stop` | `queued`, `claimed`, `running`, `paused` | `stopped` (terminal) |
| `pause` | `running` | `paused` |
| `resume` | `paused` | `running` |
| `take_over` | `claimed`, `running`, `paused` | `handed_over` (terminal) |

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_request` | body is not JSON, or not an object |
| 400 | `invalid_task` | `task_id` is not a UUID |
| 400 | `invalid_action` | `action` is not one of the four |
| 401 | `authentication_required` | missing or invalid user JWT |
| 403 | `origin_not_allowed` | missing or foreign Origin |
| 404 | `task_not_found` | the task does not exist or belongs to another user (indistinguishable) |
| 405 | `method_not_allowed` | not POST |
| 409 | `status_locked` | the task is `stopped` or `handed_over`; no action applies again, including a second stop |
| 409 | `invalid_transition` | the action is not allowed from the current status (resume of a running task, pause of a queued one, any action on `completed`, `failed` or `denied`), or a device update won a race |
| 413 | `request_too_large` | body over 4,096 bytes |
| 503 | `service_unavailable` | store failure |

The site should treat `409` as "refresh the task's status", not retry. The owner has no read route here:
`ocade_device_tasks` is service-role only, so a status view for the site needs a separate read path.
**Follow-up:** the site does not poll task status yet. `GET /tasks/{id}` is a device route (device token)
and is not for the site.

## Device endpoints

| Method and path | Success | Refusals |
|---|---|---|
| `GET /tasks` | `200 {"tasks": [{id, capability, prompt, created_at}]}`: this device's queued tasks, oldest first, at most 20 | 401 |
| `POST /tasks/{id}/claim` | `200 {"claimed": true}` | `409 {"claimed": false}` when the task is not queued for this device, or is unknown |
| `GET /tasks/{id}` | `200 {"id", "status"}`: how the device sees the owner's stop, pause, resume and take over | 404 `task_not_found` |
| `PATCH /tasks/{id}` body `{"status", "reason"?}` | `200 {"id", "status"}` | 400 `invalid_status`, 400 `invalid_reason`, 404 `task_not_found`, 409 `invalid_transition`, 409 `status_locked` |
| `POST /pause-check` | `200 {"paused": boolean}` | 401 |

Reportable statuses from the device: `running, completed, failed, denied, stopped, handed_over`. `claimed` is
reached only through the claim call; `paused` and a resume back to `running` come only from the owner.

### Status machine (server-enforced)

```
device:  queued  -> claimed | denied        (claim call; denied is reported)
         claimed -> running | failed | stopped | handed_over
         running -> completed | failed | stopped | handed_over
         paused  -> failed | stopped | handed_over
owner:   queued | claimed | running | paused -> stopped      (stop)
         running -> paused                                   (pause)
         paused  -> running                                  (resume)
         claimed | running | paused -> handed_over           (take_over)
```

- `stopped` and `handed_over` are sticky for both sides. Any later update returns `409 status_locked`, so a
  late device `completed` cannot overwrite an owner's stop or takeover.
- Any other move returns `409 invalid_transition`, including every move out of `completed`, `failed` or
  `denied`, and a device `completed` while `paused`.
- Every write is guarded on the current status and on the device id (device routes) or user id (owner
  routes). A lost race returns `409 invalid_transition`.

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

5. **Start writes `ocade_device_tasks`, not `jarvis_tasks`.** The owner-routes brief named `jarvis_tasks`.
   Its status CHECK has no `queued`, it requires a `conversation_id`, and the device never reads it, so a
   task started there could not run. See the Table section.
6. **`paused` is a new status** (migration `000700`). The original table had no way to record a pause.

## Deployment

Deploy with `--no-verify-jwt`. The gateway's user-JWT check must not apply to device tokens, and no
`supabase/config.toml` exists in this repository to set it. The owner routes verify the user JWT
themselves. The function needs `SUPABASE_URL`, a publishable key (for `getUser` and the RLS-scoped device
read) and a secret key, all supplied by the platform.

## Companion client expectations

- Poll `GET /tasks` on the relay interval. Retry with backoff on network errors.
- Refuse to claim a task whose `capability` is not in the local allowlist. Report `denied`.
- Treat `409 status_locked` as final. Do not retry it.
- While running a task, poll `GET /tasks/{id}`. On `paused`, hold the engine and keep polling; on `running`
  again, continue; on `stopped` or `handed_over`, end the run without reporting. The shipped companion does
  not call this route yet, so today it learns of a stop or takeover only from `status_locked`.
- The `prompt` is passed to the local engine as-is and is never logged in full.
