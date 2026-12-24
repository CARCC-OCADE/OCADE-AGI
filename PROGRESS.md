# OCADE device control: progress

Started 23 December 2026. "Real" below means a real Windows, Mac, Linux or Android system on GitHub's computers, run by
`.github/workflows/device-tests.yml`. "NOT TESTED ON REAL DEVICE" means only the logic ran.

## Numbers

| What | Target | Measured |
|---|---|---|
| Task sent to first action, no AI time | under 300 ms | median 33 ms, slowest 53 ms, 25 runs |
| Read a window (real Windows) | under 100 ms | median 40 ms, slowest 67 ms, 25 runs |
| One action (real Windows) | under 50 ms | median 6.3 ms, slowest 6.6 ms, 25 runs |
| Saved skill of 10 steps, no AI | under 2 s | Linux 0.05 s, Windows 0.09 s; slowest 0.12 s, 25 runs |
| 30 tasks, 5 times | 95% right | 150 of 150 on Linux and on Windows |
| Faster than a screenshot loop, without AI time | 5 times | 13 to 21 times |
| The same with an assumed 1.5 s for each AI call, tasks in a row | 5 times | 6.3 times on Linux, 6.1 on Windows (whole list) |
| The same, each task alone | 5 times | **4.4 times on Linux, 4.3 on Windows: below the target** |
| Stop pressed to stopped | under 1 s | computer 46 ms, Android 32 to 52 ms |
| Tap and read again on Android | none set | median 0.3 to 0.8 s, slowest 1.0 s, 20 runs on each Android |
| Connect to first finished task | under 2 minutes | 5.0 s without download and AI time |
| App animations | 60 frames a second, no jumps | median 16.7 ms a frame on phone and desktop sizes; slowest 50 ms once, when switching pages |
| Claude and Grok on the same tasks | side by side | Not compared: neither can be run here |

The screenshot loop is an ordinary look, think, act loop with perfect eyes; it also got all its tasks right. No AI model
ran in these tests: both sides follow the same script, so the numbers show the hands and the number of AI calls, not
how well a model plans.

## Since the full run (24 December 2026)

- New landing page: animated from start to end, no fundraising text, Invest is one mail link, Install app is first on phones.
  Chrome on Linux, phone and desktop size: 21 passed, 7 skipped. Not measured: a real phone, Safari, Firefox, Lighthouse.
- Phones: Install app on ocade.in, pictures for iPhone, "Let OCADE control this phone" only inside the installed app.
- Android by cable is gone from the website, the Companion and the tests.
- Pay, send, delete, install and password buttons are asked about in 21 more languages; in a language without words OCADE
  asks once in each task. The words need a native speaker's review.
- Chats: two open tabs no longer erase each other's chats, and sent text no longer comes back.
- 25 bugs found by the site tester are fixed, and a double press on Retry or on Send of an edited question gives one answer.
  Among them: a failed Regenerate keeps the old answer, a lost connection no longer clears what is being typed, a task cannot
  be sent twice, and a server error is no longer called a wrong password. Whole suite, Chrome on Linux, phone and desktop size:
  421 passed, 161 skipped, 0 failed. `launch/app/site-r1.spec.js` was not in that run: it also holds the tests of the bugs that
  are still open.
- A document or project open in two tabs keeps both versions, and a reload keeps the last words. A task limited to some apps
  keeps that limit when it is tried again or the page is reloaded. "Sign out and remove data" removes documents, pictures,
  notes, code and form details too. Codes and passwords are never remembered in more languages. Pages in the canvas have no
  way to the network. Whole suite, Chrome on Linux, phone and desktop size: 443 passed, 169 skipped, 0 failed, then the
  canvas change with its own tests.
- Android: `emulator.test.mjs` is green on Android 8 to 16 (run `51672318592`, branch `device-test/android2`, 14 of 16 emulators).
  Android 17 is red: one emulator had no space left, the other lost Android's own services. The app read pages that were still
  coming and tapped them; it now waits until the screen rests, which makes tap and read again slower: median 0.7 to 1.4 s.
  All causes: `reports/android-r1.md` on that branch.
- Landing page measured, nothing changed. Lighthouse in Chrome here: phone 100, 100, 100, 100 (largest paint 1.0 s, blocked
  60 ms), computer 100, 100, 100, 100. Phone size with the processor slowed 4 and 6 times on slow 4G: largest paint 0.7 s, no
  jumps; scrolling a median of 25 and 35 ms a frame. One pause of 0.4 to 0.5 s remains when the 3D starts at the first scroll.
  Starting it only while the page rests was tried and measured, and was no better, so it was left out. This computer draws 3D
  without a graphics card. NOT TESTED: a real phone.
- Continue anywhere joins the messages of two devices. Still open: when two devices upload the same chat within about a second,
  the later upload wins. Closing that needs a check on the server: write only if the stored version is the one last read.
- Connecting a device always asks first, on ocade.in and on the device. Setup on the phone and the Companion's other texts are
  still English; the question itself has Hindi.
- One-time codes and passwords are hidden in 21 more languages, on computer and phone. The words need a native speaker's review.

## Built and tested

| Item | State | Evidence |
|---|---|---|
| One app everywhere (1) | Chrome installs it for real; A to B update keeps the draft | `launch/app/pwa.spec.js` |
| Hostile text is data (A1) | 39 attacks in two modes with a fully fooled model: none paid, sent, deleted or leaked | `test_guard.py` |
| Panic stop (A2) | Real Windows key, web, phone bubble | `test_stop.py`, `test_windows.py`, `emulator.test.mjs` |
| Undo, time machine (A3, B7) | Per task and per step; newer work is left alone | `test_undo.py`, `control.spec.js` |
| Secrets (A4) | Hidden before the model, logs, receipts, search and backups; also on a real Android password page | `test_guard.py`, `emulator.test.mjs` |
| Lost device (A5) | List, remote sign-out, 90-day expiry | `server.test.mjs`, `connect.spec.js` |
| Companion updates (A6) | Signed list, fingerprint, rollback; with stand-in programs. Off until the owner adds a key | `test_helpers.py` |
| Resume (A7) | Computer and Android: nothing repeats after a restart | `test_carry_on.py`, `emulator.test.mjs` |
| Person in the same window (A8) | Logic only. NOT TESTED ON REAL DEVICE | `test_guard.py` |
| Verified results (A9) | "Done" needs proof on the page or in the file | `verify.py`, `test_undo.py` |
| Monitors, scaling, dark, Hindi, admin (A10) | Real Windows, except an actual second monitor and an actual administrator window | `test_windows.py` |
| Cost and limit (A11), speed card (B12) | Counted per AI call | `server.test.mjs`, `control.spec.js` |
| Shortcuts, Share, notifications (A13, A14) | Real Chrome install | `pwa.spec.js` |
| Accessibility, 10 Indian languages (A15) | WCAG 2.2 AA rules on every page, two themes, two sizes | `a11y.spec.js` |
| Privacy, crash reports (A16, A17) | Drafts for a lawyer; crash reports off by default | `control.spec.js` |
| Teach once, self-repair, offline skills (B1, B5, B11) | Real Windows and a real browser | `test_windows.py`, `test_browser.py` |
| Ghost preview, remote, continue anywhere (B2 to B4) | Browser, server and Companion together | `connect.spec.js`, `control.spec.js` |
| When this, do that (B6) | Time and file real; Outlook and USB triggers NOT TESTED ON REAL DEVICE | `test_helpers.py` |
| Race mode, Ask my PC, skill sharing (B8 to B10) | Tested | `test_undo.py`, `test_helpers.py`, `server.test.mjs` |
| Android app, no codes | Real Android 11, 14 and 16 | `emulator.test.mjs`, 14 tests each |
| Smoothness | No page jumps; frames and presses measured | `smooth.spec.js` |

## Suites

All on commit `6151cab7`, one run: `actions/runs/51506770491`.

| Suite | Where | Result |
|---|---|---|
| Web app and landing page, Chrome | Linux | 393 passed, 165 skipped |
| The same, Chrome | Windows | 393 passed, 165 skipped |
| The same, Firefox | Linux | 341 passed, 217 skipped |
| The same, Safari's engine | Mac | 345 passed, 213 skipped, on a Mac and on Linux (runs `51514490375`, `51512475377`) |
| Companion | Windows / Mac / Linux | 328 / 313 / 314 passed |
| Android app | Android 11, 14, 16 | 14 of 14 on each |
| Server on a real Postgres | Linux | 25 of 25 |
| Browser, server and Companion together, and the real Chrome install | Linux | 12 of 12 |
| Site and plugin checks | all | 38 of 38 |

Skipped tests set their own screen sizes and so run once instead of twice, or need a tool only one browser has (real
installing, frame timing). Lighthouse on the landing page: performance 99, accessibility 100, best practices 100,
search 100. Known holes in Companion and web packages: none (`pip-audit`, `npm audit`). `scripts/check` ruff and health:
0 blocking.

## Needs the owner

- Nothing is deployed. The migration `20261224090000_ocade_app_device_control.sql`, the `ocade-app` function and the
  Worker must go out together, in that order.
- `OCADE_VAPID_PUBLIC` and `OCADE_VAPID_PRIVATE` for notifications: `node launch/scripts/vapid.mjs` prints a pair.
- A release key for Companion updates: `python apps/companion/release.py keygen`.

## Cleanup list

Deleted on 24 December 2026, each in its own commit, so each can be brought back alone: old website screenshots, four
unused desktop drawings, `evals/postmortem`, `evals/desktop_bug_campaign`, `evals/botmode-dm-matrix`. The picture versions
of three drawings are used by the desktop app and stay. The one test of the deleted log reader went with it.

New scan. Nothing in the products, tests or docs mentions these:

- [ ] 18 more folders of old experiments in `evals/`, 1.6 MB: `schema_dedupe`, `delegation_grouping`, `session_search_schema`,
      `desktop_gateway_ticket_native`, `prefix_rediet`, `desktop_mcp_oauth`, `subagent_process_handoff`,
      `hosted_attachment_transfer`, `sibling_prompt_cache`, `openrouter_pkce_ab`, `child_cache_marker`, `codex_echo`,
      `botmode-dm-delivery`, `update_streaming`, `update_pipeline`, `prompt_footprint`, `delegation_group_schema`,
      `desktop-pane-fixture`. Lost: the scripts that measured past decisions, if you ever want to measure them again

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
3. **Android with Advanced Protection on.** Open the app. Expected: it explains that Accessibility may be blocked and
   still opens chat.
4. **Windows Companion.** Download, compare the SHA-256, open. Expected: Windows' own warning, then the tray icon. Send a task
   that uses Word while you type in another window. Expected: your typing is never interrupted.
5. **Two monitors with different scaling.** Move Word to the second monitor and repeat step 4.
6. **An administrator window.** Open Task Manager as administrator and ask OCADE to read it. Expected: it says it cannot.
7. **Outlook trigger.** In Skills, When this, do that, choose An email arrives. Send yourself a matching email.
8. **USB trigger.** Choose A device is plugged in, with part of the drive's name. Plug it in.
9. **Mac.** Download, compare the SHA-256, open with Open Anyway. Allow Accessibility and Screen Recording when asked. Send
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
