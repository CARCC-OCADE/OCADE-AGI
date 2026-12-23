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

## Cleanup list (nothing deleted, waiting for your ticks)

Nothing uses these. Removing them loses nothing in the products:

- [ ] Old website screenshots: `production/`, 30 pictures, 3.5 MB
- [ ] Four leftover desktop drawings (`figma-agent-robot`, `portal-noise-dark`, `portal-noise-light`,
      `portal-noise-light-stage`), 0.24 MB with their picture copies
- [ ] Old bug-investigation notes: `evals/postmortem`, 0.2 MB. Two code comments mention them
- [ ] Old desktop bug-hunt experiments: `evals/desktop_bug_campaign`, 0.15 MB
- [ ] Old bot message experiments: `evals/botmode-dm-matrix`, 0.02 MB

These work. Removing one loses the feature:

- [ ] Crypto skills: `optional-skills/blockchain`, 0.2 MB. Lost: wallet and chain look-ups
- [ ] Gaming skills: `optional-skills/gaming`, 0.04 MB. Lost: game server help
- [ ] Smart home skills: `optional-skills/smart-home`, 0.02 MB. Lost: Philips Hue lamps
- [ ] Payment skills: `optional-skills/payments`, 0.03 MB. Lost: payment how-tos for the command-line agent
- [ ] Model training skills: `optional-skills/mlops`, 3.7 MB. Lost: training and fine-tuning guides
- [ ] Badges in the dashboard: `plugins/ocade-achievements`, 0.4 MB. Lost: the badges page
- [ ] Plugin directory: `plugin-catalog`, 924 entries, 4.1 MB. Lost: finding and installing community plugins
- [ ] Nix install files: `nix`, 0.5 MB. Lost: installing with Nix on Linux

Traces of the original project (Nous Research, Hermes):

- [ ] `@nous-research/ui`: the button and form library of the command-line dashboard, used in 58 files of `web/`.
      Removing it means rebuilding those screens
- [ ] `misaki`: the library that turns text into speech sounds, taken from their copy on GitHub. Can move to the original
      author's copy; voices need a test afterwards
- [ ] Two names: the docs search index is still called "hermes docs", and test samples in one plugin carry the old name

Kept on purpose: licences and credits, `web/`, `ui-tui/`, the desktop app, translations and the gateway.

## NOT TESTED ON REAL DEVICE: how to check each one

1. **iPhone web app.** Open ocade.in/app in Safari, sign in, Share, Add to Home Screen, open it from there. Send "Write
   hello.txt" to your computer. Lock the phone. Expected: full screen without address bar, a notification when it is done.
2. **Your own Android phone.** Install the app from the Connect page, follow its steps, send "Open Settings and tell me the
   Android version". Expected: the bubble with Pause and Stop stays on screen; Stop ends it at once.
3. **Android by cable.** Turn on USB debugging, open Devices, Use an Android phone by USB in Chrome, choose the phone, tap
   Allow on it. Expected: live screen; clicking and typing work; Stop ends control.
4. **Android with Advanced Protection on.** Open the app. Expected: it explains that Accessibility may be blocked and
   still opens chat.
5. **Windows Companion.** Download, compare the SHA-256, open. Expected: Windows' own warning, then the tray icon. Send a task
   that uses Word while you type in another window. Expected: your typing is never interrupted.
6. **Two monitors with different scaling.** Move Word to the second monitor and repeat step 5.
7. **An administrator window.** Open Task Manager as administrator and ask OCADE to read it. Expected: it says it cannot.
8. **Outlook trigger.** In Skills, When this, do that, choose An email arrives. Send yourself a matching email.
9. **USB trigger.** Choose A device is plugged in, with part of the drive's name. Plug it in.
10. **Mac.** Download, compare the SHA-256, open with Open Anyway. Allow Accessibility and Screen Recording when asked. Send
    "Create a file hello.txt and open it".

## How the screens follow the usability rules

| Rule | What it means here |
|---|---|
| Fitts | Main actions are at least 44 px on touch; on phones they sit at the bottom, near the thumb |
| Hick | One main button per screen; connect asks one question at a time |
| Jakob | Chat, sidebar, Ctrl+K and Settings are where other chat apps have them |
| Miller | Permissions, activity and skills are split in groups with headings and tabs |
| Doherty | Each press shows a change at once; work runs behind it |
| Proximity | A permission's reason, state and buttons are in one row |
| Tesler | The app finds the system, the device and the link itself; the person only approves |
| Von Restorff | Only Stop and Revoke are red |
| Aesthetic-Usability | Same colours, type and spacing as before; nothing was redesigned |
