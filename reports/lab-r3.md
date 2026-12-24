# LAB version: tester, round 3

24 December 2026. OCADE Control, sign-in, sync, sharing and updates on `lead-lab` at `6fb38db8`; Office files on `d19e1f6e`. Stand-in server (`launch/app/mock.js`), Chromium, 1280 x 800 unless a line says otherwise.

23 bugs with a failing test: severity 1: 10, severity 2: 5, severity 3: 8, severity 4: 0. Each failed at least twice. The tests are in `launch/app/lab-r3.spec.js` under the same number. Security findings go to the Lead directly and are not in this file.

Severity: 1 loses work or is unsafe, 2 blocks a task, 3 annoying, 4 cosmetic. "Place" was read in the code; the fix was not tried.

Run one: `cd launch && npm run build && PORT=4301 CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test app/lab-r3.spec.js --project=chromium-desktop --trace off -g " 02 "`

| No. | Severity | Page | Bug |
|---|---|---|---|
| 02 | 1 | Control | Try again drops the limit to one app |
| 03 | 1 | Control | All my devices together drops the limit to one app |
| 04 | 1 | Control | All my devices together starts on the phone without asking |
| 05 | 1 | Control | One failed refresh wipes the form being filled in |
| 06 | 1 | Control | A reload keeps the text but not the limit to one app |
| 10 | 1 | Control | A security code and a Hindi password are remembered |
| 11 | 1 | Sign-out | Sign out and remove data leaves documents and details |
| 14 | 1 | Sync | Writing on a second device deletes newer messages |
| 19 | 1 | Updates | An update reloads over a message being edited |
| 20 | 1 | Updates | An update reloads over a half-filled form |
| 08 | 2 | Control | A follow-up goes to the wrong device |
| 09 | 2 | Control | New instructions are cut at 300 characters |
| 16 | 2 | Sync | Turning sync off does not keep the copies out |
| 17 | 2 | Sharing | Shared links that did not load are shown as none |
| 18 | 2 | Sharing | Text shared from another app erases the draft |
| 01 | 3 | Control | The message box says “Sending…” all the time |
| 07 | 3 | Control | Another device keeps the first one's apps |
| 12 | 3 | Sign-in | A code typed as “123 456” is refused |
| 13 | 3 | Sign-in | Closed sign-ups are blamed on the address |
| 15 | 3 | Sync | A new name does not reach the other device |
| 21 | 3 | Updates | “Your draft is kept” loses the attached files |
| 22 | 3 | Updates | MADEE does not open without internet |
| 23 | 3 | Hindi | The name of a device is sent to be translated |

## 01. The message box says “Sending…” all the time

- **Severity 3**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Open Control and do nothing.
- **What happened:** “Sending…” stands beside Send, also offline and near the usage limit, whose texts it hides.
- **What should happen:** It shows only while a task is being sent.
- **Place:** app.js:1490 tests the function `sending`, which is always true; it should be `state.sending`

## 02. Try again drops the limit to one app

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Pick @Blender, send, let the task fail, press Try again.
- **What happened:** The task goes out again with the whole computer allowed. The task keeps other choices (Swarm, two ways at once) only as they are set now.
- **What should happen:** The same limit as the first time.
- **Place:** app.js:1339 `retryTask`

## 03. All my devices together drops the limit to one app

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Pick @Blender, choose All my devices together, send.
- **What happened:** The request has no limit in it, and nothing is said.
- **What should happen:** Keep the limit, or say that it is not possible.
- **Place:** app.js:1138 `sendToAll`

## 04. All my devices together starts on the phone without asking

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Leave the setting that confirms phone tasks on; send to all devices.
- **What happened:** The phone gets the task at once.
- **What should happen:** The same question as for one phone.
- **Place:** app.js:1138 `sendToAll`

## 05. One failed refresh wipes the form being filled in

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Type in the form a task opened; one refresh of the task list fails.
- **What happened:** The form closes and comes back empty.
- **What should happen:** What was typed stays.
- **Place:** app.js:1391 `loadTasks` hands an empty list to `renderFormPanel` on an error

## 06. A reload keeps the text but not the limit to one app

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Pick @Blender, type a task, reload, send.
- **What happened:** The text is back, the limit is gone.
- **What should happen:** Both come back.
- **Place:** mention.js:89, the choice is never saved

## 07. Another device keeps the first one's apps

- **Severity 3**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Pick @Blender, then choose another computer.
- **What happened:** The limit still names an app that computer may not have.
- **What should happen:** It goes when the device changes.
- **Place:** app.js `$('#device').onchange`

## 08. A follow-up goes to the wrong device

- **Severity 2**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Send a task to PC 1, another to PC 2, open the first task again.
- **What happened:** PC 2 is chosen; the next message runs there.
- **What should happen:** The device of that task is chosen.
- **Place:** app.js:1353 takes the last choice before the chat's own device

## 09. New instructions are cut at 300 characters

- **Severity 2**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Change instructions, paste 1,000 characters.
- **What happened:** 300 are left, without a word.
- **What should happen:** A longer field, or a message.
- **Place:** app.js:134

## 10. A security code and a Hindi password are remembered

- **Severity 1**, Control, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Fill a form with the fields “Security code” and “पासवर्ड”.
- **What happened:** Both are kept in the browser, although the text says never passwords or card numbers.
- **What should happen:** Neither is kept.
- **Place:** formpanel.js:65 and :187 know a few English words only

## 11. Sign out and remove data leaves documents and details

- **Severity 1**, Sign-out, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Write a document, fill a form once, connect GitHub in MADEE; choose Sign out and remove data.
- **What happened:** The document, the form details and the GitHub token are still in the browser for the next person.
- **What should happen:** All of it goes.
- **Place:** store.js:193 `wipe` (also used by Delete account, Forget and Remove all data)

## 12. A code typed as “123 456” is refused

- **Severity 3**, Sign-in, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Type or paste the code with a space.
- **What happened:** The browser refuses the form; nothing is sent, although the app would remove the space.
- **What should happen:** It is accepted.
- **Place:** page.mjs:28 `pattern`

## 13. Closed sign-ups are blamed on the address

- **Severity 3**, Sign-in, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** A new person asks for a code while new accounts are off.
- **What happened:** “Check the address and try again.”
- **What should happen:** Say that new accounts are closed.
- **Place:** app.js, answer of `register` is ignored; text at app.js:314

## 14. Writing on a second device deletes newer messages

- **Severity 1**, Sync, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Continue anywhere on two devices. Hide the first, write on the second, come back to the first and write at once.
- **What happened:** The second device's message is gone from the account and from both devices.
- **What should happen:** Both messages stay.
- **Place:** sync.js:55, the newer chat replaces the whole older one

## 15. A new name does not reach the other device

- **Severity 3**, Sync, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Rename a synced chat.
- **What happened:** The other device keeps the old name. By reading, pin, project, archive and restore behave the same: NOT TESTED.
- **What should happen:** It follows.
- **Place:** store.js:139 does not mark these as changes

## 16. Turning sync off does not keep the copies out

- **Severity 2**, Sync, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Turn Continue anywhere off on one device; reload another where it is on.
- **What happened:** “The copies in your account were deleted”, but the other device uploads them again.
- **What should happen:** Say that it must be turned off on each device, or turn it off for the account.
- **Place:** sync.js:80

## 17. Shared links that did not load are shown as none

- **Severity 2**, Sharing, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Settings, Data controls, while the server answers 500.
- **What happened:** “You have not shared any chats.”
- **What should happen:** Say that it did not load.
- **Place:** pages.js:813

## 18. Text shared from another app erases the draft

- **Severity 2**, Sharing, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Leave a draft in a new chat, share a page to OCADE.
- **What happened:** The draft is replaced and gone.
- **What should happen:** The shared text is added.
- **Place:** app.js:1174 `takeShare`

## 19. An update reloads over a message being edited

- **Severity 1**, Updates, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Edit a sent message, look at another tab while a new version comes out.
- **What happened:** The page reloads; the edited text is gone.
- **What should happen:** No reload.
- **Place:** app.js:1945 `busy`

## 20. An update reloads over a half-filled form

- **Severity 1**, Updates, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** The same with text in Settings, Memory.
- **What happened:** The text is gone.
- **What should happen:** No reload.
- **Place:** app.js:1945 `busy`

## 21. “Your draft is kept” loses the attached files

- **Severity 3**, Updates, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Attach a file, type, press Updated, reload.
- **What happened:** The text is back, the file is not.
- **What should happen:** Keep the file or say so.
- **Place:** release.js:22

## 22. MADEE does not open without internet

- **Severity 3**, Updates, 1280 px. The code does not depend on the size; other sizes NOT TESTED.
- **Steps:** Use MADEE, go offline, reload, open it again.
- **What happened:** The editor does not appear.
- **What should happen:** It opens, or says that it needs the internet.
- **Place:** sw.js:7 does not keep `/app-code.js`

## 23. The name of a device is sent to be translated

- **Severity 3**, Connected devices, 1280 px; also seen at 375 px.
- **Steps:** Choose Hindi, open Connected devices.
- **What happened:** "Studio PC", a name the person gave, goes to the translation service and its translation is shown.
- **What should happen:** Names stay as they are and stay in the browser.
- **Place:** the list in `launch/app/pages.js`; messages are already left out, names are not. On Permissions, names of apps are translated as well.

![Control at rest says Sending](lab-r3/control-sending-1280.jpg)

## Office files, seen on `d19e1f6e`, no test in the spec

Each was run twice unless a line says once. Files that can freeze the app are described to the Lead only.

- **Severity 2.** A workbook or presentation whose main part is broken opens as an empty file without a word (`nosheet.xlsx`, `broken.pptx`). Broken Word files, cut files and empty files are refused with a clear text, which is right.
- **Severity 2.** Download as CSV: a cell with a line break becomes two rows, a tab becomes two columns, and quotes are doubled twice (`office-sheet.js:1114`).
- **Severity 4.** A workbook with a broken list of links says "Cannot read properties of null (reading 'split')".
- Held: scripts, event handlers, `javascript:` links, frames and forms in HTML and Word files were removed or never ran; a remote picture was blocked by the page's policy before any request left; file, sheet and cell names with HTML in them were shown as text; macros were never run (a file with macros opens without saying that they are dropped).
- 50,000 rows by 10 columns: opened in 5.7 and 6.6 s; scrolling 16.7 ms a frame (median); one edit took 560 to 576 ms to show, goal 100 ms.
- 5,000 paragraphs in Docs, once: opened in 3 s, one key took up to 2.1 s.

## Sizes, light and dark

23 pages opened at 375 (light, dark), 768, 1280 (light, dark), 1920 and 640 x 400 (a 1280 laptop at 200% zoom): no page scrolled sideways and no page raised an error. Judged by measuring, not by looking at each picture.

Buttons in sight without the side bar and top bar, light theme (goal: one main, at most two others):

| Page | 375 | 1280 |
|---|---|---|
| Online chat | 13 | 14 |
| Control | 10 | 11 |
| Files | 6 | 6 |
| Connected devices | 4 | 5 |
| Permissions | 8 | 15 |
| Settings, Data | 8 | 9 |

Suggestions and choices in the message box count as buttons. At 375 px, 10 buttons in chat and 7 in Control are under 44 px in one direction, for example Send at 40 x 40 and the suggestions at 42 high.

## Measured

Chromium, 1440 x 900, stand-in server on the same computer.

| What | Goal | Measured |
|---|---|---|
| Press to first change, 10 controls, 5 times each | under 100 ms | 4 to 26 ms |
| Frames while a task runs, 240 frames, once | 60 a second | median 16.7 ms, worst 20 ms |
| App ready to type, once | none set | 0.3 s |
| First answer, stand-in waits 0.3 s, once | none set | 0.7 s |

- Keyboard only: a task was sent and stopped, with a visible focus on each step on the way. Other pages NOT TESTED.
- Hindi at 375 px: Control, devices, privacy, permissions and chat do not scroll sideways. Quality of the words NOT TESTED.
- Answers 3 s late: Control says "Finding your devices…". Enter pressed before the devices are known sends nothing, while bug 01 shows "Sending…".
- Notifications denied: Settings says that they are blocked.
- The canvas frame could not read the app or fetch anything: two tests named "held" keep it so.

## NOT TESTED

- Real answers: there is no Gemini key. Real devices, real sign-in mails, Google sign-in, the real server and database.
- Safari's engine and Firefox: runs `51672871265` and `51672942586` on GitHub had not started when this was written.
- Microphone, camera and location denied: no result.
- Image Studio and Content: left out on the Lead's word, because they will be removed. A few tries were made on Studio before that and are not reported.

## Round 3b: the new LAB candidate (device-test/lead-lab2, 930ed1ca)

The owner's fixes are merged in. Chromium, stand-in server. My round-3 tests now stand: **fixed here** — 01, 02, 03, 04, 05, 06, 10, 11 (02 was never open; my earlier "02 open" was my own branch, merged with lead-safe alone, which kept the old retryTask). Still open and handed on by the Lead: 07, 08, 09, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23.

The canvas is hardened (lead-safe): five break-out attempts in `launch/app/safe-canvas.spec.js` all hold — peer connections are undefined, frames the page adds or writes are removed, the page has no origin and cannot read the app, fetch is refused. Dialogs and a 3 GB allocation are unchanged.

- **Sizes, light and dark:** 11 pages at 375 (light, dark), 768, 1280 (dark), 1920 and 640 x 400 (200% zoom). No page scrolled sideways; no page raised an error.
- **Loading:** first paint 92 ms, with the boot mark and one skeleton; app ready 183 ms.
- **Reduced motion:** no infinite animation runs; the live status line is calm.
- **Keyboard:** 25 stops tabbing through Control, each with a visible focus ring.

Buttons in sight, without the side bar and top bar (goal: one main, at most two others):

| Page | 375 | 768 | 1280 | 1920 |
|---|---|---|---|---|
| Online chat | 10 | 11 | 11 | 11 |
| Control | 8 | 9 | 9 | 9 |
| Connected devices | 5 | 5 | 5 | 5 |
| Permissions | 8 | 15 | 15 | 17 |

Fewer than round 1 (chat was 13 to 14, Control 10 to 11), still over the goal. Permissions grows with the window.

Touch targets under 44 px at 375 px (the "finished" rule asks for 44), severity 3:
- Chat: Send 36 x 36; Online and Offline 56 x 36 and 57 x 36; the model button 79 x 40.
- Control: Send 36 x 36; Auto 40 high; the device list 40 high.

## NOT TESTED on the new LAB

- Safari's engine and Firefox (queued on GitHub for the canvas tests).
- Real AI, real devices, the real server; slow internet; the quality of the Hindi words.
