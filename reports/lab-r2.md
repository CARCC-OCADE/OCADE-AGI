# LAB version: site tester, round 2 (stopped early, no confirmed results)

24 December 2026. `ocade-lab` at `a4442ad7` is merged into this branch. The round was stopped before any new part was tried in a browser, so **there are no confirmed round 2 bugs and no new failing tests**.

One run was made and is not valid: the round 1 tests were started against the lab, but the old local server was still running and served the version from before the merge. All of them failed there, which says nothing about the lab. Run them again with a fresh server:

`cd launch && npm run build && PORT=4190 CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test app/site-r1.spec.js --project=chromium-desktop`

## Only read in the code, not tried

Worst first. These round 1 bugs have the same code in the lab, so they are probably still there. Numbers, steps and tests are in `reports/site-r1.md` and `launch/app/site-r1.spec.js`.

| No. | Severity | Bug | Place in the lab |
|---|---|---|---|
| 09 | 1 | "Link deleted. It no longer opens." when the server failed | `pages.js`, `sharedLinks` |
| 05 | 1 | "?" typed in Docs, Slides or MADEE opens Settings | `app.js`, keyboard shortcuts |
| 06 | 1 | A short loss of internet clears what is being typed | `app.js`, `applyNetwork` |
| 07 | 1 | A failed Regenerate loses the old answer | `app.js`, `regenerate` |
| 08 | 2 | Study: pasted notes are cut at 120 characters | `page.mjs`, `ask-input` |
| 39 | 2 | Attached files are cut at 60,000 characters without a word | `app.js`, `send` |
| 18 | 2 | New chat from another page: typing goes nowhere | `app.js`, `newChat` |

The lab changes the code behind 01, 03, 04 and 16 (two tabs, double sending, Try again, feedback on Send) and the Control part of 34. Whether they are fixed is not tested here.

## Not tested

- OCADE Control in the lab, in any state.
- `device-test/whiteboard` and `device-test/studio`: built, never opened.
- Actions that moved into menus, their reach by keyboard and touch, and lost work in the new parts.
- Every other round 1 bug on the lab version.
