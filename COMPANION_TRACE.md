# OCADE Companion: path trace

Traced at `0d92d2db` (PR #16 head; review branch `claude/eloquent-rubin-11ersh`). Status is from code and
cloud CI evidence only. "Working" means exercised by a real test on the stated host, not that code exists.

| # | Handoff | Status | Files | Tests / evidence |
|---|---|---|---|---|
| 1 | Website **Connect this computer** button | partial | `apps/account-portal/shell.ts` (`#connect-computer`, only on the account page) | `tests-js/account-portal.test.ts` (string/DOM). The deployed customer app that owns the main site is not in this repo. |
| 2 | Native installer from the trusted release channel | missing | none for the Companion. `apps/bootstrap-installer/` installs OCADE core, not the tray helper. | Page text says no verified installer exists; no download link may be invented. |
| 3 | Registered `ocade-companion://connect` link | working in unit tests, not shown on a clean OS | `apps/desktop/electron/companion/main.ts` (`isConnectLink` exact match, `setAsDefaultProtocolClient`, `second-instance`) | `main.test.ts` |
| 4 | Tray helper (no full window) | partial | `companion/main.ts`, `electron/tray-host.ts`, `minimize-to-tray.ts` | `tray-host.test.ts`; no real graphical tray proof on any OS |
| 5 | Device identity in OS-protected storage | working on 6 hosts | `companion/identity.ts` (P-256, Electron `safeStorage`, restrictive file ACL) | Run `47962439793`: native keychain passed on ubuntu x64/arm64, windows-2025, windows-11-arm, macos-15, macos-15-intel. The handoff's "Windows ARM times out" is stale. |
| 6 | Pairing and device list/revoke | partial | client `companion/client.ts` (`/api/jarvis/enroll`, `/api/jarvis/device`); server table `jarvis_devices`; `supabase/migrations/20261207191706_my_computers.sql`; portal list/revoke in `apps/account-portal/` | Client unit tests. The `/api/jarvis/*` server source is in the deployed Worker, which is **not in this repo**, so account-side confirmation, expiry and one-time use cannot be reviewed here. |
| 7 | Task service hands an approved request to the helper | missing | server returns `commands`; `client.ts` throws on any non-empty list | No per-task approval, scope, nonce or epoch exists in the client. |
| 8 | Helper calls the existing local engine | missing | engine exists: `tools/computer_use/`, `tools/computer_use_tool.py`, `agent/` | No bridge. `client.ts` always posts `results: []` and `capabilities: {}`. |
| 9 | Independent postcondition check and receipt | missing | none | n/a |
| 10 | Result and output back to the website | missing | none | n/a |
| 11 | Pause / Stop / Disconnect | partial | `client.ts` `control()`, `disconnect()`; tray menu in `main.ts` | Client unit tests only; nothing to stop yet because nothing executes. |

## Refusal re-verified

Still true: `companion/client.ts` `poll()` throws `Remote actions are not enabled in this Companion build.` when
`commands.length > 0`, and the tray text says the build executes no remote actions. It stays until the narrow,
permission-checked bridge in #7-#10 exists with its own tests. It is not replaced by unrestricted execution.

## Blockers for #6-#10

1. Server `/api/jarvis/*` source is absent (the handoff places recovered Worker modules under `/workspace`, not present here).
   A task service needs either that source or a new, reviewed service in this repo.
2. The Companion has no signed installer; none can be claimed without signing material.
3. No real Windows 10/11 or macOS desktop is available, only GitHub-hosted runners.
