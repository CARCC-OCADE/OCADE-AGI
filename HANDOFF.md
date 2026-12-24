# Handoff, 24 December 2026

Where every piece of work stands. Counts are the members' own unless "checked by the lead" is written. All branches are on
GitHub. Base for new work: `ocade-lab` (features, design) or `wip-nous-removal` (fixes).

| Branch | State | Next |
|---|---|---|
| `wip-nous-removal` = `claude/zen-wozniak-lkv3h0` | STABLE. The 25 site fixes and two double-answer fixes are in. Chrome, phone and desktop size: 421 passed, 0 failed | Bugs 02 and 26, Android tests on 8 to 16 |
| `ocade-lab` | LAB. Stable plus the clearer OCADE Control, the new picture model and percent-only usage. Chrome: 464 passed; the one failure was a test that did not wait, corrected, and the Control tests then passed 143 of 143 | Merge the items below, one at a time |
| `device-test/designer-reviewed` `b3155612` | MERGED into LAB on 24 December | Nothing |
| `device-test/designer` `1c6be491` | Newer than the reviewed one: one main action per task, pictures. Not run on GitHub | Bring over what the reviewed branch lacks; device picker is cut at 768 px; then Devices, Permissions, Activity, Skills |
| `device-test/sitefix`, `device-test/sitefix-reviewed` | MERGED into STABLE on 24 December | Nothing |
| `device-test/site` `1f99c590` | Report of 44 bugs with failing tests: `reports/site-r1.md`. How to test LAB: `reports/lab-r2.md` | Test LAB; round 2 has no results yet |
| `device-test/ui-system` `d008f22c` | Tokens, components, icon rail, message box, DESIGN.md. No pictures yet, last full test run not green because of a fixed port | Look at it, test, merge into LAB before other design work |
| `device-test/ux` `68446265` | Fewer steps to a first result, `journey.spec.js`, contains ui-system. `reports/useless-options.md`: the owner approved ALL of it. Not started | Do the list, then "one composer, one +" |
| `device-test/loading` `339f490c` | Skeletons, first screen drawn before any script, one helper. Last commit unfinished | Finish, test on phone size, merge into LAB |
| `device-test/ai-brain` `b54b2da0` | Shape of the shared action list (`launch/app/actions.js`) with three actions, `reports/ai-map.md` | Everything behind the chat box |
| `device-test/builder` `887e1e8d` | BROKEN, do not merge. Draft of the shared composer (`composer.js`, `voice.js`), chats half moved over. "Did I?" is removed. Last working commit: `bd6d2f3a` | Finish `app.js`: `renderAttachments`, `state.attachments`, `attach` become the box's own |
| `device-test/whiteboard` `59531efd` | BROKEN at the tip: `words` in `board.js` hides an import. Last good: `51614b32`, green in Safari's engine, two a11y failures in Chrome | Fix, then the reviewer's findings below, then merge |
| `device-test/studio` `3193299c` | READY: no lost work, correct results, green in Chrome | Merge into LAB |
| `device-test/studio` `41c246e0` | New layout; two drag tests fail on GitHub, perhaps the automatic refit | Fix, then clutter order, speed (brush 104 ms, blur 11 s at 24 megapixels, 4 undo steps), sizes and layouts |
| `device-test/office` `d19e1f6e` | READY after one check: files and formulas; one PowerPoint test fails in Safari's engine, phone size | Merge into LAB after that |
| `device-test/office` `f4a91db8` | UNFINISHED look: CSS missing, never built | First bug 02, then a warning before macros, slicers, pivot caches and chart colours are lost, 28, 29, then the look |
| `device-test/design-all` `136be9f5` | UNFINISHED: chat, menu, sign-in built, 14 tests fail; contains older ui-system, ux and Control | Take ideas and pictures over after ux and ui-system are in LAB |
| `device-test/android` | Tests for more versions, Hindi and Android 17; one bug found and fixed | Settle the red versions |
| `device-test/builder-reviewed`, `device-test/whiteboard-reviewed`, `device-test/fixer` | Not needed any more | Nothing |

`device-test/video` and `device-test/study` were never filled: both are still to be done.

## Working now

| Member | Branch | Task |
|---|---|---|
| Designer | `device-test/designer2` | ui-system, ux and loading into one, then every screen |
| Feature Maker | `device-test/composer` | One composer, one "+", then the AI behind it |
| Tester | `device-test/tester2` | LAB round 2, reports only |
| All-rounder | `device-test/fixes`, `device-test/android2` | Bugs that lose work, Android 8 to 16 |
| Power Maker | `device-test/power-office`, `-studio`, `-board` | Office, Image Studio, Whiteboard |

## Decided by the owner

- OCADE's own keys pay for pictures and take turns; each key is from its own account. A person's own key is used instead when there is one.
- Everyone is on the free plan: 28 online uses (messages and pictures) in a window of 6 hours 28 minutes, shown only in percent. Payment
  does not exist yet, so nothing is offered for sale.

## Bugs still open

From `reports/site-r1.md`: 02 for Docs (two tabs erase each other's text), 20, 21, 25, 26 for Business (last half second lost
on a reload), 27, 28, 29, 31, 32, 33, 35, 37, 42, 43, 44, 45.
Whiteboard, found by reading `b731e96b`, not reproduced: undo or Delete during a drag can make the board ignore the pointer;
changes from another tab are overwritten; a board deleted in another tab still says it is saved; unsaved pictures can fill the
browser's storage; pasted text is cut at 4,000 characters without a word.
One-time codes and password fields are recognised only in English and a little Hindi (`secrets.py`, `Secrets.java`).
OCADE Control: Pause exists on the device, not for tasks on the website. One clash to decide: with no device connected Control
hides its suggestions, while the first-use journey needs them.

## Not checked by a reviewer

Office (hostile files, 50,000 rows), the new Studio layout, design-all, sign-in, sync, sharing, service worker, connect links.
Real Gemini answers were never tested: there is no key in the test computers.
