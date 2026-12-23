# OCADE device control: progress

Started 23 December 2026. Newest result last in each section. "NOT TESTED ON REAL DEVICE" means the logic ran on the
cloud computer only.

## Built and tested so far

| Item | State | Evidence |
|---|---|---|
| Hostile text is data (A1) | Tested here | 39 attacks, each in two permission modes, with a fully fooled model: none paid, sent, deleted or leaked (`apps/companion/tests/test_guard.py`) |
| Panic stop (A2) | Tested here on Linux | 12 parallel commands, waits and planning calls ended in under 1 s; Ctrl+Alt+Q or Pause key (`test_stop.py`) |
| Undo (A3), time machine data (B7) | Tested here | Per task and per step; newer work is left alone; what cannot be undone is said (`test_undo.py`) |
| Secrets (A4) | Tested here | Hidden before the model, logs, receipts, search index and backups (`test_guard.py`, `test_helpers.py`) |
| Lost device (A5) | Server tested | Device list, remote sign-out of browsers, 90-day expiry (`supabase/tests/server.test.mjs`) |
| Companion updates (A6) | Tested here with stand-in programs | Signed list, fingerprint check, rollback after a crash, hang or broken file. Off until the owner adds a release key |
| Resume (A7) | Tested here | Restart in the middle of a step: finished steps are not repeated; lost internet is waited out |
| Person in the same window (A8) | Logic tested | NOT TESTED ON REAL DEVICE |
| Verified results (A9) | Tested here | Missing, empty or damaged files refuse "done" (`test_undo.py`) |
| Usage and limit per task (A11) | Server tested | Counted per model call, stops at the person's limit |
| Instant channel | Server and Companion tested | Woken in under 300 ms from insert to message on the local stack |
| Saved skills, self-repair (B1, B5, B11) | Tested here | No model, no internet; a renamed button is found again by name and role |
| Ghost preview (B2) | Tested here | Only ticked steps run |
| When this, do that (B6) | Tested here | Time, new file, email and device triggers; off by default. Outlook and USB: NOT TESTED ON REAL DEVICE |
| Race mode (B8), Ask my PC (B9) | Tested here | Separate copies, first verified result kept; index stays on the computer |
| No device codes | Server tested | Sign-in connects both ways; wrong account, stranger's link, used and expired link, sign-out, remote removal |

Suites: Companion 258 passed, 2 skipped. Server 21 passed on real Postgres 16 with every `ocade_app` migration.

## Needs the owner

- Nothing is deployed. The migration `20261224090000_ocade_app_device_control.sql`, the `ocade-app` function and the
  Worker must go out together, in that order.
- `OCADE_VAPID_PUBLIC` and `OCADE_VAPID_PRIVATE` for notifications: `node launch/scripts/vapid.mjs` prints a pair.
- A release key for Companion updates: `python apps/companion/release.py keygen`.
