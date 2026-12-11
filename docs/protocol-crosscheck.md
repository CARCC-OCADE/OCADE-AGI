# Protocol cross-check: device pairing and device tasks

Scope: the companion client, the pending Supabase edge functions, and the site.

- **Companion (A):** `apps/companion/companion/pairing.py`, `relay.py`, `queue.py`, `__main__.py`
  (branch `claude/cool-carson-2yhcaz`, HEAD `baf5e195`).
- **Backend (B):** `supabase/functions-pending/ocade-device-pair/{handler,pairing}.ts`,
  `supabase/functions-pending/ocade-device-tasks/{handler,machine,store}.ts`, both READMEs, and
  `supabase/migrations-pending/20261210000{100,200}_*.sql` (now on this branch; the branch `claude/ocade-backend-pending` is not present in this repository).
  The live schema is checked against `supabase/migrations/` on `claude/cool-carson-2yhcaz`.
- **Site (C):** `apps/site/src/lib/contracts.ts`, `apps/site/src/pages/ConnectComputer.tsx`.

## Mismatches

Severity: **High** breaks pairing or the site flow. **Medium** wrong behaviour in an edge case.
**Low** documentation or validation drift.

| # | Component A | Component B | Field / route / code | What each sends or expects | Severity |
|---|---|---|---|---|---|
| 1 | Companion `__main__.py:3`, `:133`: "pair with the 6-digit code from the website". Backend README "Purpose": the code is shown on the website. | Site `ConnectComputer.tsx:83`: "Open the companion. It shows a six-digit pairing code. Enter that code below." | Flow direction (which side issues the code) | Companion and backend: the website issues the code (`POST /start`), the companion redeems it. Site: the companion issues it and the user types it into the website. The companion has no code-display code path (grep finds none). | High |
| 2 | Site `ConnectComputer.tsx:60` | Backend `handler.ts:58-66`, README "Endpoints" | Route | Site invokes `ocade-device-pair` at the function root (the companion's completion route) with the user's JWT. The website's issue route `POST /start` is never called, so the site cannot get a code issued. | High |
| 3 | Site `contracts.ts:19-21`, `ConnectComputer.tsx:59` sends `{ code }` | Companion `pairing.py:49-53` sends `{code, device_name, platform}`. Backend `pairing.ts:59-69` requires all three. | Request body fields `device_name`, `platform` | Site: `{code}` only. Backend: `device_name` and `platform` are mandatory, so every site request gets `400 invalid_request`. | High |
| 4 | Site `contracts.ts:23-25`, `ConnectComputer.tsx:69` reads `data.device.name` | Backend `handler.ts:132` returns `{device_id, token}`. Companion `pairing.py:59-69` reads `device_id` and `token`. | Response shape | Site expects `{device: {id, name}}`. Backend and companion agree on `{device_id, token}`. On a real 200, `data.device` is undefined, so the site throws on `.name`. The site also never uses the returned token. | High |
| 5 | Site `contracts.ts:41` `DEVICE_COLUMNS = "id,name,platform,status,last_seen_at"`, `ConnectComputer.tsx:30-31` | Live schema `supabase/migrations/20260926063648_ocade_jarvis_web.sql:429-447` (`jarvis_devices`) | Column `status` | Site selects `status` from `jarvis_devices`. The table has no `status` column. (The only `status` column added in that area is on `tenants`, in `20260824111612_...sql:17`.) The device list query fails with a PostgREST column error. | High |
| 6 | Backend `store.ts:55` inserts `kind: "agent"` into `jarvis_devices`. Backend `identify` reads `device:jarvis_devices(kind,revoked_at)`. | Live schema on `main` (`cool-carson`) | Column `kind` (and `enrollment_expires_at`, `jarvis_devices_pending_shape` in README deviation 1) | `kind`, `enrollment_expires_at` and their constraints were added by `supabase/migrations/20260926111541_jarvis_device_identity.sql`, which is now present on this branch (it was absent when this table was written). Until it lands, every pair insert fails. | High |
| 7 | Companion `pairing.py:62-67`, `__main__.py:135`: `device_name` checked as raw length 1-64, not trimmed | Backend `pairing.ts:65`: `name.trim()` must be 1-64 | Field `device_name` validation | A whitespace-only name passes the companion check and gets `400` (reported as "rejected (HTTP 400)"). A 65-character name with a trailing space is refused by the companion, though the backend would accept it after trimming. | Low |
| 8 | Companion `queue.py:173-180` raises `StatusLocked` only for `409` + `error == "status_locked"`. `relay.py:290-294` catches only `StatusLocked`. | Backend `handler.ts:149-153` and README "Status machine" return `409 invalid_transition` for any illegal move (also a lost race). | Error code `invalid_transition` | Companion treats `invalid_transition` as a generic `QueueError`. `step()` retries with backoff, and the state never changes, so the relay loops without progress. The README tells the client to treat `409 status_locked` as final but says nothing about this case. | Medium |
| 9 | Site `contracts.ts:3-6` comment: "ocade-device-pair ... have none" (no definitions) | Backend `supabase/functions-pending/ocade-device-pair/README.md` exists on this branch | Documentation | The site comment is stale. The README is the contract the site should be checked against, and mismatches 1-4 come from ignoring it. | Low |

Mismatch count: **9** (High 6, Medium 1, Low 2).

## Agreement

| Item | Companion | Backend | Site | Agree? |
|---|---|---|---|---|
| Pair route, bare function root | `PAIR_PATH` + `pairing.py:18`, posts to root | `routeOf` treats the root as `complete` | Calls the root | Companion and backend yes. Site hits the root but for the wrong flow (see 2). |
| Pair `code` field and format | `[0-9]{6}` checked locally (`pairing.py:19,47`) | `^[0-9]{6}$` (`pairing.ts:13`) | `normalizePairCode` strips spaces and dashes, then 6 digits | Yes |
| `device_id` and `token` in the pair 200 body | Reads both (`pairing.py:66`) | Returns both (`handler.ts:132`) | Reads `device` (see 4) | Companion and backend yes; site no |
| `platform` values | `_platform_name()` gives `windows` / `macos` / `linux` (`__main__.py:124-127`) | `PLATFORMS = linux, macos, windows` | Not sent | Yes |
| Pair error codes | Any non-200 becomes "rejected (HTTP n)", body ignored | `invalid_code`, `invalid_request`, `too_many_attempts`, `origin_not_allowed`, `request_too_large`, `method_not_allowed`, `service_unavailable` | Shows raw `invokeError` | Companion ignores codes by design. Site does not map them. Not a contract mismatch. |
| Origin rules | Sends no Origin, accepted | Companion (no Origin) and site `https://ocade.in` both accepted at the root | Sends `https://ocade.in` via browser | Yes |
| Tasks base path | `/functions/v1/ocade-device-tasks` (`queue.py:152`) | `routeOf` strips up to the function name | Not used | Yes |
| Auth on task routes | `apikey` + `Authorization: Bearer <device token>` (`queue.py:153`) | `bearerToken` + SHA-256 lookup (`handler.ts:99-100`) | Not used | Yes |
| Routes and methods | `GET /tasks`, `POST /tasks/{id}/claim`, `PATCH /tasks/{id}` (`queue.py:157,166,175`) | Same, with `EXPECTED_METHOD` (`handler.ts:84-89`) | Not used | Yes |
| `POST /pause-check` | Not called | Exposed (`handler.ts:158-161`) | Not used | One-sided, as the README acknowledges. Not counted. |
| Task status set | `queued, claimed, running, completed, failed, denied, stopped, handed_over` (`queue.py:26-33`) | Same (`machine.ts:6-13`, `ocade_device_tasks_status_check`) | Not used | Yes |
| Device-reportable statuses | `REPORTABLE_STATUSES` (`queue.py:41`) | `REPORTABLE` (`machine.ts:16`) | Not used | Yes |
| Transitions | `TRANSITIONS` (`queue.py:36-40`) | `TRANSITIONS` (`machine.ts:22-26`) | Not used | Yes |
| Sticky statuses | `STOPPED`, `HANDED_OVER` (`queue.py:35`) | `STICKY` (`machine.ts:19`) | Not used | Yes |
| `409 status_locked` | Mapped to `StatusLocked` (`queue.py:177-178`) | Returned for sticky current status (`machine.ts:37`) | Not used | Yes |
| `409 invalid_transition` | Not handled (see 8) | Returned (`handler.ts:153`) | Not used | No (mismatch 8) |
| Claim response | 200 + `claimed is True`, 409 means lost (`queue.py:165-171`) | 200 `{claimed:true}`, 409 `{claimed:false}` (`handler.ts:126`) | Not used | Yes |
| List response | `{tasks: [...]}` with `id, capability, prompt, created_at` (`queue.py:160`) | Same fields (`handler.ts:117-120`, `store.ts:32`) | Not used | Yes |
| PATCH body | `{status, reason}`, reason truncated to 500 (`queue.py:176`) | `status` required, `reason` optional string <= 500 (`handler.ts:135-141`) | Not used | Yes |
| PATCH success body | Ignored | `{id, status}` | Not used | Yes |
| Reason limit | 500 | `MAX_REASON = 500` | Not used | Yes |
| Denied before claim | `QUEUED -> DENIED` via PATCH (`relay.py:170`) | Allowed (`machine.ts:23`) | Not used | Yes |
| Errors 401 / 404 / 400 | Non-200 becomes `QueueError`, no error-code read. A 401 retries forever with no re-pair path. | `unauthenticated`, `task_not_found`, `invalid_status`, `invalid_reason` | Not used | Agree on codes. Companion does not read them. A revoked token is not recovered (noted, not counted). |
| Device table columns used by pairing | Not read | Writes `user_id, name, platform, kind, last_seen_at` (`store.ts:55`) | Reads `id,name,platform,status,last_seen_at` | Backend and site agree on `name`, `platform`, `last_seen_at`. `kind` is backend-only and missing on main (6). `status` is site-only and absent everywhere (5). |
| `ocade_device_pairings` columns | Not used | `code_salt`, `code_hash` in store and migration | Not used | Yes |
| `ocade_device_tasks` columns | Not read directly | `id, capability, prompt, status, reason, created_at, claimed_at, updated_at` | Not used | Yes |

## Notes

- Mismatches 1-4 come from one cause: the site was written against an older pairing design in which the
  companion issues the code. The backend README (deviation 5) already flags this as "must be reconciled".
- Mismatch 6 means the pending pair and tasks functions cannot be deployed until the
  `jarvis_device_identity` migration (`supabase/migrations/20260926111541_jarvis_device_identity.sql`) lands on main.
- The companion has no code path that displays a pairing code. Mismatch 1 is therefore a flow decision,
  not only a site string.
- Scope: `apps/site/src/lib/task-state.ts` and `task-transport.ts` also exist on the backend branch, but
  were outside the named site files and were not compared.

## Owner task start contract (resolved)

Decision: the function's contract wins. `POST ocade-device-tasks/start` takes
`{device_id, capability, prompt}` and returns `201 {id, status: "queued"}`. The site
(`apps/site/src/lib/task-transport.ts`, `contracts.ts`) now sends exactly that, with
`capability = "chat.run"` (the companion's default allowlist) and the computer picked on the Task page.
`mode` and `run_mode` are page-only choices and are not sent. The companion reads the queued row
unchanged (`id, capability, prompt`). Tests: `task-transport.test.ts`, `apps/site/src/pages/Task.test.tsx`,
`supabase/functions-pending/ocade-device-tasks/handler.test.ts` (`START`).
