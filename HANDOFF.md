# Handoff, 24 December 2026

Where every piece of work stands. Counts are the members' own unless "checked by the lead" is written. All branches are on
GitHub. Base for new work: `ocade-lab` (features, design) or `wip-nous-removal` (fixes).

| Branch | State | Next |
|---|---|---|
| `wip-nous-removal` = `claude/zen-wozniak-lkv3h0` | STABLE. Site fixes, two tabs, reload, app limits, private data, closed canvas. Chrome, phone and desktop size: 443 passed, 0 failed | `device-test/fixes` when its whole suite is green, then `device-test/android2` |
| `ocade-lab` | LAB. STABLE plus the new design system, first-use journey, loading shapes, OCADE Control, Office and Image Studio repairs, new picture model. Chrome: 534 passed, 0 failed, and Image Studio on its own | The one message box, the whiteboard, the maker |
| `device-test/designer-reviewed` `b3155612` | MERGED into LAB on 24 December | Nothing |
| `device-test/designer` `1c6be491` | Newer than the reviewed one: one main action per task, pictures. Not run on GitHub | Bring over what the reviewed branch lacks; device picker is cut at 768 px; then Devices, Permissions, Activity, Skills |
| `device-test/sitefix`, `device-test/sitefix-reviewed` | MERGED into STABLE on 24 December | Nothing |
| `device-test/site` `1f99c590` | Report of 44 bugs with failing tests: `reports/site-r1.md`. How to test LAB: `reports/lab-r2.md` | Test LAB; round 2 has no results yet |
| `device-test/ui-system`, `device-test/ux`, `device-test/loading` | MERGED into LAB through `device-test/designer2` and `designer3` | The clutter list is in progress |
| `device-test/designer3` `a68a14c9` | MERGED into LAB | Next: Settings in eight places, menu without studios, the result card |
| `device-test/composer` `bc4d3273` | One message box, one "+"; pictures, documents, sheets and slides from the chat | Being merged with LAB by its member |
| `device-test/ai-brain` `b54b2da0` | Shape of the shared action list (`launch/app/actions.js`) with three actions, `reports/ai-map.md` | Everything behind the chat box |
| `device-test/make` `c55da920` | First piece: a scene written as code becomes an MP4 with sound or a PNG, in the closed canvas | Shelf of open-source libraries, checks, editing own videos |
| `device-test/power-board` `cfcbdfa4` | READY: repaired whiteboard, five lost-work bugs fixed. 47 passed | Being merged with LAB by its member |
| `device-test/power-studio`, `device-test/power-office` | MERGED into LAB | Both screens go once the chat makes the same things |
| `device-test/studio` `41c246e0` | New layout; two drag tests fail on GitHub, perhaps the automatic refit | Fix, then clutter order, speed (brush 104 ms, blur 11 s at 24 megapixels, 4 undo steps), sizes and layouts |
| `device-test/office` `d19e1f6e` | READY after one check: files and formulas; one PowerPoint test fails in Safari's engine, phone size | Merge into LAB after that |
| `device-test/office` `f4a91db8` | UNFINISHED look: CSS missing, never built | First bug 02, then a warning before macros, slicers, pivot caches and chart colours are lost, 28, 29, then the look |
| `device-test/design-all` `136be9f5` | UNFINISHED: chat, menu, sign-in built, 14 tests fail; contains older ui-system, ux and Control | Take ideas and pictures over after ux and ui-system are in LAB |
| `device-test/android` | Tests for more versions, Hindi and Android 17; one bug found and fixed | Settle the red versions |
| `device-test/builder-reviewed`, `device-test/whiteboard-reviewed`, `device-test/fixer` | Not needed any more | Nothing |

`device-test/video` and `device-test/study` were never filled: both are still to be done.

## Paused by the owner on 24 December 2026, 22:35 UTC

All work is stopped. The website shows only the landing page: branch `device-test/landing-only` (`d36ec3bd`), built with
`LANDING_ONLY=1`. Nobody gets into the app until the owner says so. To open it again, build STABLE without `LANDING_ONLY`.

| Branch | State when stopped | First step when work goes on |
|---|---|---|
| `device-test/fixes` `cb50eeee` | Bugs of all three test rounds; no full run on this tip | Run the whole suite, merge into STABLE |
| `device-test/designer3` `c6f206a9` | Menu, Settings in eight places, Saved jobs, `reports/old-and-new-places.md`; two tests red | `app.spec.js` 635 and 859 |
| `device-test/composer` `28b81f65` | One message box, making things from the chat; five new failures | `control.spec.js` 457, `pwa.spec.js` 95 |
| `device-test/composer` `eae901ab` | UNFINISHED: the three studios removed | Adapt the tests that open them |
| `device-test/make` `64a02f65` | Pictures and videos from code work, 36 passed | Libraries out of the worker file, `share` and the guide for the composer |
| `device-test/power-board` `a1a2a83a` | BROKEN after merging the new design; last good `cfcbdfa4` | Why the page of boards does not appear |
| `device-test/android2` `efd5a7ca` | UNFINISHED, compiled only; `af7a6fe1` is the last one meant for a run | Run it on GitHub |
| `device-test/tester2` `49000220` | Reports: `lab-r3.md`, `landing-r1.md`, `compare.md` (unfinished) | The comparison |

## Decided by the owner

- OCADE's own keys pay for pictures and take turns; each key is from its own account. A person's own key is used instead when there is one.
- Everyone is on the free plan: 28 online uses (messages and pictures) in a window of 6 hours 28 minutes, shown only in percent. Payment
  does not exist yet, so nothing is offered for sale.

- Image Studio, Business and Content are removed in LAB and replaced by code: the person asks in the one chat box, the model
  writes code or data, OCADE runs it in the closed canvas and shows only the finished picture, video, document, sheet or slides.
  MADEE stays. Work people saved before must stay reachable in Files. `/image`, `/video`, `/doc`, `/sheet` and `/slides` start it.
- Open-source libraries may be used when their licence allows commercial use. Not used: Remotion (paid for companies), the
  guides and styles of Lemo Opuscar (non-commercial), GSAP inside the maker (its terms forbid tools of this kind).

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
