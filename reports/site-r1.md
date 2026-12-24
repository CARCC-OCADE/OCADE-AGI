# Website and app: bugs found by the site tester, round 1

For the fixer. 24 December 2026, tested on `wip-nous-removal` at `a5d96cf4` with the stand-in server (`launch/app/mock.js`).

Every bug below has a test in `launch/app/site-r1.spec.js` on this branch that says what should happen, and so fails until the bug is fixed. Each failed at least twice in Chromium. Unless a bug says otherwise, it is not tied to one size.

Browsers: Chromium locally; Firefox and WebKit on GitHub's computers (runs `51541784170` and `51541797367`) with the 44 tests that existed then. Firefox: all fail as in Chromium except 28, where the line is just tall enough. WebKit: all fail except 12 and 12b, where Send fits. Tests 39 to 45 ran in Chromium only.

Run one: `cd launch && npm run build && CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test app/site-r1.spec.js --project=chromium-desktop -g "03 "`

| No. | Severity | Bug | Likely place |
|---|---|---|---|
| 01 | 1 | Chats are deleted when two tabs are open | `launch/app/store.js:42` |
| 03 | 1 | Pressing Enter twice sends a Control task twice | `launch/app/app.js:957` |
| 04 | 1 | Try again sends the other device's answer as the task | `launch/app/app.js:1164` |
| 09 | 1 | "Link deleted. It no longer opens." although it still does | `launch/app/pages.js:813` |
| 02 | 1 | Two tabs with the same document: the last one erases the other's text | `launch/app/office-home.js:28` |
| 05 | 1 | Typing "?" in a document or in code throws the person out | `launch/app/app.js:1620` |
| 06 | 1 | A short loss of internet clears what is being typed | `launch/app/app.js:229` |
| 07 | 1 | Regenerate throws the good answer away when it fails | `launch/app/app.js:720` |
| 08 | 2 | Study: pasted notes are cut at 120 characters | `launch/app/page.mjs:152` |
| 12 | 2 | The Send button is outside the screen or the box | `launch/app/app.css:226` |
| 34 | 2 | A server error is shown as "No computer connected" | `launch/app/app.js:1185` |
| 11 | 2 | A file that cannot be stored: nothing happens | `launch/app/app.js:849` |
| 10 | 2 | A message with a file is sent twice on a double click | `launch/app/app.js:832` |
| 13 | 2 | Sign-in blames the person when the server or connection failed | `launch/app/app.js:286` |
| 14 | 2 | A right code is called wrong during an outage | `launch/app/app.js:304` |
| 17 | 2 | A long task cannot be sent and the reason is wrong | `launch/app/app.js:977` |
| 18 | 2 | New chat from another page: typing goes nowhere | `launch/app/app.js:423` |
| 19 | 2 | A temporary chat is still found in Search | `launch/app/app.js:1590` |
| 28 | 2 | Docs opens with text too small to read | `launch/app/app.css:1222` |
| 23 | 2 | A chat that gets no answer waits for ever | `launch/app/app.js:900` |
| 24 | 2 | A damaged link opens an empty app | `launch/app/app.js:321` |
| 26 | 2 | The last half second of work is lost on a reload | `launch/app/business.js:14` |
| 39 | 2 | Only the first 60,000 characters of the attached files are read | `launch/app/app.js:852` |
| 40 | 2 | Choosing nine files attaches eight without showing them | `launch/app/app.js:1417` |
| 16 | 3 | A sent task shows nothing until the server answers | `launch/app/app.js:957` |
| 15 | 3 | Verify and sign in shows nothing while it works | `launch/app/app.js:304` |
| 20 | 3 | The keyboard focus is lost every four seconds | `launch/app/pages.js:379` |
| 22 | 3 | "The task has already finished" when the message was not sent | `launch/app/app.js:1093` |
| 30 | 3 | Remove API key fails silently | `launch/app/pages.js:921` |
| 38 | 3 | Delete all account memory fails silently | `launch/app/pages.js:322` |
| 25 | 3 | A full browser raises an error at each pause in typing | `launch/app/store.js:131` |
| 27 | 3 | An attached file is gone after a reload | `launch/app/app.js:1429` |
| 32 | 3 | Hindi: the message box goes back to English | `launch/app/i18n.js:134` |
| 35 | 3 | A video that cannot be opened: no message | `launch/app/create.js:66` |
| 37 | 3 | Set start, Set end, Move and Delete clip do nothing without a video | `launch/app/create.js:102` |
| 42 | 3 | An attached file moves to another chat | `launch/app/app.js:526` |
| 41 | 3 | Ctrl+K in Docs opens two dialogs | `launch/app/app.js:1623` |
| 45 | 3 | Offline download stays at 0% while the server is down | `launch/app/dl-worker.js:47` |
| 21 | 4 | Every 429 from chat is called "100% used" | `launch/app/app.js:933` |
| 29 | 4 | Docs shows 0 words for a full document | `launch/app/office-doc.js:877` |
| 31 | 4 | Copy keeps its tick after two quick presses | `launch/app/app.js:195` |
| 33 | 4 | A name that starts with an emoji shows a broken letter | `launch/app/app.js:1835` |
| 43 | 4 | The first tour teaches keyboard shortcuts on a phone | `launch/app/onboard.js:48` |
| 44 | 4 | Library shows Markdown signs | `launch/app/pages.js:54` |

Severity: 1 loses work or is unsafe, 2 blocks a task, 3 annoying, 4 cosmetic.

The snippets use the small helpers at the top of the spec file (`start`, `send`, `fail`, `slow`, `blip`, `secondTab`, `newDoc`).

## 01. Chats are deleted when two tabs are open

- **Severity 1** (loses work or is unsafe). **Page:** Chat (and memory). **Size:** all.
- **Steps:** Open the app in two tabs. Ask something in tab 1, then something in tab 2. Reload tab 1.
- **What happened:** The chat from tab 1 is gone for good, without a word. Saved memories behave the same way (store.js `setMemory` re-reads, but the page keeps its old list: pages.js memoryPanel).
- **What should happen:** Both chats stay. Read the stored list and merge by id before each write, and listen for `storage`.
- **Likely place:** launch/app/store.js:42 (whole list is written from memory); no `storage` listener anywhere

```js
test('01 two tabs: a chat made in the other tab is kept', async ({ page, context }) => {
  await start(page, 'online')
  const other = await secondTab(context, '/app#/online')
  await send(page, 'First tab question'); await answered(page)
  await send(other, 'Second tab question'); await answered(other)
  await page.reload()
  await expect(page.locator('#history')).toContainText('Second tab question')
  await expect(page.locator('#history')).toContainText('First tab question', { timeout: 3000 })
})
```

## 03. Pressing Enter twice sends a Control task twice

- **Severity 1** (loses work or is unsafe). **Page:** OCADE Control. **Size:** all.
- **Steps:** Choose a computer, type a task, press Enter twice on a normal or slow connection.
- **What happened:** Two identical tasks run on the computer. For "pay", "send" or "delete" tasks this is unsafe, and it costs two tasks of the allowance.
- **What should happen:** One task. Lock sending until the server has answered.
- **Likely place:** launch/app/app.js:957 `sendTask` (nothing blocks a second send while the insert is waiting)

```js
test('03 control: pressing Enter twice sends one task', async ({ page }) => {
  const mock = await start(page, 'control')
  await page.route('**/rest/v1/ocade_app_tasks*', slow(600))
  await page.fill('#prompt', 'Pay the electricity bill')
  await page.press('#prompt', 'Enter'); await page.waitForTimeout(150); await page.press('#prompt', 'Enter')
  await page.waitForTimeout(1800)
  expect(mock.tasks.map(t => t.goal)).toEqual(['Pay the electricity bill'])
})
```

## 04. Try again sends the other device's answer as the task

- **Severity 1** (loses work or is unsafe). **Page:** OCADE Control, All my devices together. **Size:** all.
- **Steps:** Send a task to all devices. Part 1 finishes, part 2 fails. Select Try again.
- **What happened:** The device is told to do the text of the other device's result, for example "The address is 5 Hill Road".
- **What should happen:** It repeats its own part (`m.part`).
- **Likely place:** launch/app/app.js:1164 `retryTask` (takes the message just before, which for part 2 is part 1's result)

```js
test('04 control, all devices: Try again repeats the part that failed, not the other device\'s answer', async ({ page }) => {
  const mock = await start(page, 'control')
  await page.selectOption('#device', 'all')
  await send(page, 'Send my address')
  await expect(page.locator('.task')).toHaveCount(2)
  Object.assign(mock.tasks[0], { status: 'done', result: 'The address is 5 Hill Road' })
  Object.assign(mock.tasks[1], { status: 'failed', result: 'Could not write' })
  await page.getByRole('button', { name: 'Try again' }).click()
  if (await page.locator('#ask-dialog[open]').isVisible().catch(() => false)) await page.click('#ask-ok')
  await expect.poll(() => mock.calls.sent?.goal).toBeTruthy()
  expect(mock.calls.sent.goal).not.toBe('The address is 5 Hill Road')
})
```

## 09. "Link deleted. It no longer opens." although it still does

- **Severity 1** (loses work or is unsafe). **Page:** Settings, Data controls, Shared links. **Size:** all.
- **Steps:** Have a shared chat link. Select Delete link while the server answers 500.
- **What happened:** The app says the link no longer opens. The chat is still public.
- **What should happen:** Say that it could not be deleted.
- **Likely place:** launch/app/pages.js:813 (the error of the delete is ignored)

```js
test('09 Delete link does not claim success when the server failed', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/rest/v1/ocade_app_shares*', r => (r.request().method() === 'DELETE' ? fail(500)(r) : r.request().method() === 'OPTIONS' ? r.fallback()
    : r.fulfill({ json: [{ id: 'abcdefghijklmnopqrstuv', title: 'My salary', created_at: new Date().toISOString() }], headers: cors })))
  await page.goto('/app#/settings/data')
  await page.getByRole('button', { name: 'Delete link' }).click()
  await expect(page.locator('#notice')).not.toBeEmpty()
  await expect(page.locator('#notice')).not.toContainText('no longer opens', { timeout: 1500 })
})
```

## 02. Two tabs with the same document: the last one erases the other's text

- **Severity 1** (loses work or is unsafe). **Page:** Docs; seen in MADEE and Study as well. **Size:** all.
- **Steps:** Open one document in two tabs. Type in tab 1, then in tab 2.
- **What happened:** Everything typed in tab 1 is erased. No warning.
- **What should happen:** Warn that the file is open elsewhere, or keep both versions.
- **Likely place:** launch/app/office-home.js:28 `put`; madee.js:68; study.js:21

```js
test('02 two tabs: a document keeps what the other tab wrote, or says there is a conflict', async ({ page, context }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.type('Base'); await page.waitForTimeout(1200)
  const other = await secondTab(context, page.url())
  await page.keyboard.type(' FROMONE'); await page.waitForTimeout(1200)
  await other.locator('[contenteditable=true]').first().click()
  await other.keyboard.press('End'); await other.keyboard.type(' FROMTWO'); await other.waitForTimeout(1200)
  await page.reload()
  await expect(page.locator('#page')).toContainText('FROMTWO')
  await expect(page.locator('#page')).toContainText('FROMONE', { timeout: 3000 })
})
```

## 05. Typing "?" in a document or in code throws the person out

- **Severity 1** (loses work or is unsafe). **Page:** Docs, Slides, MADEE. **Size:** all with a keyboard.
- **Steps:** Open a document and type "Are you well?".
- **What happened:** The page jumps to Settings, Keyboard shortcuts. The rest of the sentence is lost.
- **What should happen:** "?" is typed. Also test `document.activeElement.isContentEditable`.
- **Likely place:** launch/app/app.js:1620 (`typing` knows only INPUT, TEXTAREA and SELECT, not contenteditable)

```js
test('05 Docs: typing a question mark stays in the document', async ({ page }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.type('Are you well? Yes')
  await page.waitForTimeout(300)
  expect(page.url()).not.toContain('shortcuts')
})
test('05b MADEE: typing a question mark stays in the code', async ({ page }) => {
  await start(page, 'code')
  await page.locator('.cm-content').first().click()
  await page.keyboard.type('a ? b : c')
  await page.waitForTimeout(300)
  expect(page.url()).not.toContain('shortcuts')
})
```

## 06. A short loss of internet clears what is being typed

- **Severity 1** (loses work or is unsafe). **Page:** Study, Content, Sheets, MADEE agent box, Edit message in chat. **Size:** all.
- **Steps:** Type a study question, or open a video and cut it, or type in a cell without Enter. Lose the connection for half a second.
- **What happened:** The page is rebuilt: the question, the subtitles, the whole video edit, the cell being typed and an open Edit message box are gone. Docs, code and pictures survive because they save themselves.
- **What should happen:** Only the online and offline marks change. Do not rebuild the page.
- **Likely place:** launch/app/app.js:229 `applyNetwork` calls `route()`, which builds the page again

```js
test('06 a short loss of internet keeps a half-typed study question', async ({ page, context }) => {
  await start(page, 'study')
  await page.getByRole('textbox', { name: 'Ask your sources' }).fill('What is a chloroplast?')
  await blip(page, context)
  await expect(page.getByRole('textbox', { name: 'Ask your sources' })).toHaveValue('What is a chloroplast?', { timeout: 2000 })
})
test('06b a short loss of internet keeps the subtitles in Content', async ({ page, context }) => {
  await start(page, 'create')
  await page.getByText('Subtitles', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Subtitles' }).fill('1\n00:00:00,000 --> 00:00:01,000\nHello')
  await blip(page, context)
  await expect(page.getByRole('textbox', { name: 'Subtitles', includeHidden: true })).toHaveValue(/Hello/, { timeout: 2000 })
})
test('06c a short loss of internet keeps the spreadsheet cell being typed', async ({ page, context }) => {
  await start(page, 'business')
  await page.getByText('Blank workbook').click(); await page.waitForTimeout(800)
  await page.keyboard.type('typed text')
  await blip(page, context); await page.waitForTimeout(600)
  const cells = await page.evaluate(() => new Promise(done => { const q = indexedDB.open('ocade-office'); q.onsuccess = () => { const all = q.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => done(JSON.stringify(all.result.map(f => f.data.sheets[0].cells))) } }))
  const shown = await page.locator('#page').evaluate(n => [...n.querySelectorAll('textarea,input,[contenteditable]')].map(x => x.value ?? x.textContent).join('|'))
  expect(cells + shown).toContain('typed text')
})
```

## 07. Regenerate throws the good answer away when it fails

- **Severity 1** (loses work or is unsafe). **Page:** Online chat. **Size:** all.
- **Steps:** Get an answer, select Regenerate, and let the server fail.
- **What happened:** The old answer is replaced by an error and is gone after a reload too.
- **What should happen:** Keep the old answer until a new one has arrived.
- **Likely place:** launch/app/app.js:720 `regenerate`

```js
test('07 Regenerate that fails keeps the old answer', async ({ page }) => {
  await start(page, 'online'); await send(page, 'Hi')
  await expect(page.locator('.msg.assistant')).toContainText('a list:')
  await page.route(FN + 'chat', fail(500))
  await page.getByRole('button', { name: 'Regenerate' }).click()
  await expect(page.locator('.msg.assistant')).toContainText('could not answer')
  await expect(page.locator('#messages')).toContainText('a list:', { timeout: 2000 })
})
```

## 08. Study: pasted notes are cut at 120 characters

- **Severity 2** (blocks a task). **Page:** Study, Paste text. **Size:** all.
- **Steps:** Study, Paste text, paste a page of notes.
- **What happened:** Only the first 120 characters are kept, on one line, without a word. Change instructions of a running task is cut as well.
- **What should happen:** A large text field that keeps up to the 400,000 characters study.js allows.
- **Likely place:** launch/app/page.mjs:152 (`maxlength="120"` on the shared question box) used by study.js:71

```js
test('08 Study: pasted notes are not cut at 120 characters', async ({ page }) => {
  await start(page, 'study')
  await page.getByRole('button', { name: 'Paste text' }).click()
  await page.locator('#ask-input').focus()
  await page.evaluate(() => document.execCommand('insertText', false, 'word '.repeat(400).trim()))
  expect((await page.inputValue('#ask-input')).length).toBeGreaterThan(1900)
})
```

## 12. The Send button is outside the screen or the box

- **Severity 2** (blocks a task). **Page:** Chat. **Size:** 561 to 690 px (200% zoom on a laptop, small phones on their side) and 901 to 964 px (tablet, small window).
- **Steps:** Set the window to 640 px, or zoom a 1280 px laptop to 200%.
- **What happened:** At 640 px Send ends at 685 px: it cannot be seen or pressed. At 930 px it sticks out of the box. See `site-r1/send-off-screen.jpg`.
- **What should happen:** Send is always inside the box: let the row wrap or hide labels below 970 px.
- **Likely place:** launch/app/app.css:226 `.composer-bar` (never wraps between those widths)

```js
test('12 at 640 px wide (200% zoom) the Send button is on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 400 })
  await start(page, 'online')
  const box = await page.locator('#send').boundingBox()
  expect(box.x + box.width).toBeLessThanOrEqual(640)
})
test('12b at 930 px wide (tablet, small window) Send is inside the message box', async ({ page }) => {
  await page.setViewportSize({ width: 930, height: 700 })
  await start(page, 'online')
  const [button, box] = [await page.locator('#send').boundingBox(), await page.locator('#composer').boundingBox()]
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width)
})
```

## 34. A server error is shown as "No computer connected"

- **Severity 2** (blocks a task). **Page:** Connected devices, Skills, Control. **Size:** all.
- **Steps:** Open Connected devices, Skills or Control while the device list answers 500.
- **What happened:** Devices and Control say that nothing is connected and ask to pair again. Skills shows grey bars for ever. See `site-r1/skills-never-loads.jpg`.
- **What should happen:** "This did not load" with Try again, as Permissions already does.
- **Likely place:** launch/app/app.js:1185 `loadDevices` (returns silently on an error, so `devicesKnown` never resolves)

```js
test('34 devices that could not be loaded are not reported as "none connected"', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/rest/v1/ocade_app_devices*', fail(500, { message: 'down' }))
  await page.goto('/app#/devices'); await page.waitForTimeout(1500)
  await expect(page.locator('#page')).not.toContainText('No computer connected', { timeout: 1500 })
})
test('34b Skills: when devices cannot be loaded, the page says so', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/rest/v1/ocade_app_devices*', fail(500, { message: 'down' }))
  await page.goto('/app#/skills'); await page.waitForTimeout(12000)
  await expect(page.locator('#page .skeleton')).toHaveCount(0, { timeout: 1500 })
})
```

## 11. A file that cannot be stored: nothing happens

- **Severity 2** (blocks a task). **Page:** Chat attachments, Files upload. **Size:** all, when storage is full or blocked.
- **Steps:** Fill the browser storage. Attach a file and send, or upload in Files.
- **What happened:** Nothing is sent, nothing is said. The error is only in the console.
- **What should happen:** Say that the browser is out of space, and keep the message.
- **Likely place:** launch/app/app.js:849, launch/app/pages.js:131 (no error handling)

```js
test('11 a file that cannot be stored says so', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...a) { if (this.name === 'files') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a) }
  })
  await start(page, 'online')
  await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.locator('.attachment')).toBeVisible()
  await send(page, 'Read this')
  await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 2500 })
})
```

## 10. A message with a file is sent twice on a double click

- **Severity 2** (blocks a task). **Page:** Chat. **Size:** all.
- **Steps:** Attach a file, type, double-click Send.
- **What happened:** Two identical messages and two model calls.
- **What should happen:** One message.
- **Likely place:** launch/app/app.js:832 `send` (waits for the file to be stored before it marks the chat as busy)

```js
test('10 a message with a file, sent twice quickly, goes once', async ({ page }) => {
  const mock = await start(page, 'online')
  await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.locator('.attachment')).toBeVisible()
  await page.fill('#prompt', 'Read this')
  await page.locator('#send').dblclick()
  await page.waitForTimeout(1500)
  expect(mock.calls.chat.length).toBe(1)
})
```

## 13. Sign-in blames the person when the server or connection failed

- **Severity 2** (blocks a task). **Page:** Sign-in, password. **Size:** all.
- **Steps:** Sign in with the right password while the server is down or the connection drops.
- **What happened:** "That email and password did not match", and the typed password is cleared.
- **What should happen:** "OCADE could not be reached. Try again." Keep the password in the field.
- **Likely place:** launch/app/app.js:286

```js
for (const [name, status] of [['a server error', 500], ['no connection', 0]]) {
    test(`13 password sign-in: ${name} is not called a wrong password`, async ({ page }) => {
      await mockBackend(page, { signedOut: true })
      await page.route('**/auth/v1/token*', status ? fail(status, { message: 'down' }) : r => r.abort())
      await page.goto('/app')
      await page.fill('#email', 'person@example.com'); await page.click('#use-password')
      await page.fill('#password', 'my long password'); await page.click('#send-code')
      await expect(page.locator('#notice')).not.toBeEmpty()
      await expect(page.locator('#notice')).not.toContainText('did not match', { timeout: 1500 })
    })
  }
```

## 14. A right code is called wrong during an outage

- **Severity 2** (blocks a task). **Page:** Sign-in, email code. **Size:** all.
- **Steps:** Enter the code while the server answers 500 or 429, or there is no connection.
- **What happened:** "That code did not match or has expired. Request a new one." New codes do not help, and lead to the limit.
- **What should happen:** Separate texts for wrong code, too many tries and no connection.
- **Likely place:** launch/app/app.js:304 to 308 (429 has the same text)

```js
test('14 a sign-in code during an outage is not called wrong', async ({ page }) => {
  await mockBackend(page, { signedOut: true })
  await page.route('**/auth/v1/verify*', fail(500, { message: 'down' }))
  await page.goto('/app')
  await page.fill('#email', 'person@example.com'); await page.click('#send-code')
  await page.fill('#code', '123456'); await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page.locator('#notice')).toContainText(/code did not match|try again|wait/i, { timeout: 5000 })
  await expect(page.locator('#notice')).not.toContainText('did not match', { timeout: 1500 })
})
```

## 17. A long task cannot be sent and the reason is wrong

- **Severity 2** (blocks a task). **Page:** OCADE Control. **Size:** all.
- **Steps:** Write a task of more than 4,000 characters. The box takes 20,000.
- **What happened:** "The task could not be sent. Check your connection and try again."
- **What should happen:** Say that a task can have up to 4,000 characters, before sending.
- **Likely place:** launch/app/app.js:977; limit in supabase/migrations/20261214120000_ocade_app_devices.sql:27

```js
test('17 a task longer than 4,000 characters is refused before sending, with the reason', async ({ page }) => {
  await start(page, 'control')
  // What the database answers: goal text check (char_length(goal) between 1 and 4000).
  await page.route('**/rest/v1/ocade_app_tasks*', r => (r.request().method() === 'POST' && r.request().postDataJSON().goal.length > 4000
    ? fail(400, { code: '23514', message: 'new row for relation "ocade_app_tasks" violates check constraint "ocade_app_tasks_goal_check"' })(r) : r.fallback()))
  await send(page, 'tidy my desk '.repeat(400))
  await expect(page.locator('#notice')).not.toBeEmpty()
  await expect(page.locator('#notice')).not.toContainText('Check your connection', { timeout: 1500 })
})
```

## 18. New chat from another page: typing goes nowhere

- **Severity 2** (blocks a task). **Page:** Everywhere except chat. **Size:** keyboard.
- **Steps:** On Files, select New chat or press Ctrl+Shift+O, then type.
- **What happened:** Nothing appears. The focus is still on the button.
- **What should happen:** The message box has the focus.
- **Likely place:** launch/app/app.js:423 `newChat` (focuses the box while it is still hidden)

```js
test('18 New chat from another page: typing goes into the message box', async ({ page }) => {
  await start(page, 'files')
  await page.click('#new-chat'); await page.waitForTimeout(300)
  await page.keyboard.type('hello')
  await expect(page.locator('#prompt')).toHaveValue('hello', { timeout: 1500 })
})
```

## 19. A temporary chat is still found in Search

- **Severity 2** (blocks a task). **Page:** Search (Ctrl+K). **Size:** all.
- **Steps:** Turn on Temporary, chat, go to another page, press Ctrl+K.
- **What happened:** The chat is listed with its title and opens again, although the app says "It is gone when you leave it".
- **What should happen:** It is not listed.
- **Likely place:** launch/app/app.js:1590 (no `!c.temporary`)

```js
test('19 a temporary chat is not found in Search after leaving it', async ({ page }) => {
  await start(page, 'online')
  await page.click('#temporary'); await send(page, 'Secret surprise party'); await answered(page)
  await page.evaluate(() => { location.hash = '#/files' }); await page.waitForTimeout(300)
  await page.keyboard.press('Control+k')
  await expect(page.locator('#palette-results')).toBeVisible()
  await expect(page.locator('#palette-results')).not.toContainText('Secret surprise', { timeout: 1500 })
})
```

## 28. Docs opens with text too small to read

- **Severity 2** (blocks a task). **Page:** Docs. **Size:** phone (41%) and laptop up to about 1500 px (61% at 1280).
- **Steps:** Open a blank document on a 1280 px laptop and type.
- **What happened:** The text is about 9 px high, beside an empty strip of 260 px. See `site-r1/docs-tiny-text.jpg`.
- **What should happen:** Give the hidden panel no room, and do not open below a readable zoom.
- **Likely place:** launch/app/app.css:1222 (260 px stay reserved for the hidden comments panel), office-doc.js:878

```js
test('28 Docs opens at a readable size on a laptop', async ({ page }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.type('Hello world')
  const height = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.doc-page p, [contenteditable=true] p') || document.querySelector('[contenteditable=true]')); return r.getBoundingClientRect().height })
  expect(height).toBeGreaterThanOrEqual(12)
})
```

## 23. A chat that gets no answer waits for ever

- **Severity 2** (blocks a task). **Page:** Online chat. **Size:** slow or broken connections.
- **Steps:** Send a message while the server accepts it and never answers.
- **What happened:** "Thinking" stays, also after ten minutes.
- **What should happen:** After about two minutes: say that it takes too long and offer Retry.
- **Likely place:** launch/app/app.js:900 (no time limit)

```js
test('23 a chat that never answers says so within three minutes', async ({ page }) => {
  await page.clock.install()
  await page.route('https://nothing.invalid/', r => r.abort())
  await mockBackend(page)
  await page.route(FN + 'chat', r => (r.request().method() === 'OPTIONS' ? r.fallback() : undefined))
  await page.goto('/app#/online'); await expect(page.locator('#app')).toBeVisible()
  await send(page, 'Hi'); await expect(page.locator('.msg.assistant')).toContainText('Thinking')
  await page.clock.runFor(180000)
  await expect(page.locator('.msg.assistant .live-line')).toHaveCount(0, { timeout: 2000 })
})
```

## 24. A damaged link opens an empty app

- **Severity 2** (blocks a task). **Page:** Any /app#/ address. **Size:** all.
- **Steps:** Open `/app#/online/%E0%A4%A`, as a link cut by another app.
- **What happened:** Only the sidebar; the page is empty.
- **What should happen:** Open online chat.
- **Likely place:** launch/app/app.js:321 (`decodeURIComponent` throws)

```js
test('24 an address with a broken % still opens the app', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/online/%E0%A4%A'); await page.waitForTimeout(1200)
  await expect(page.locator('#prompt')).toBeVisible({ timeout: 2000 })
})
```

## 26. The last half second of work is lost on a reload

- **Severity 2** (blocks a task). **Page:** Docs, Sheets, MADEE. **Size:** all.
- **Steps:** Type, and reload within half a second (Docs 500 ms, Sheets 400 ms, MADEE 600 ms).
- **What happened:** The last words are missing. The page said "Saved on this device" the whole time.
- **What should happen:** Save sooner and say "Saving…" until it is stored, or ask before leaving.
- **Likely place:** launch/app/business.js:14 (the save at `pagehide` starts too late for IndexedDB), madee.js:70

```js
test('26 a reload right after typing keeps the document text', async ({ page }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.type('Keep this line'); await page.waitForTimeout(200)
  await page.reload(); await page.waitForTimeout(900)
  await expect(page.locator('#page')).toContainText('Keep this line', { timeout: 2000 })
})
test('26b a reload right after typing keeps the code', async ({ page }) => {
  await start(page, 'code')
  await page.locator('.cm-content').first().click(); await page.keyboard.type('KEEPME'); await page.waitForTimeout(250)
  await page.reload(); await page.waitForTimeout(900)
  await expect(page.locator('.cm-content').first()).toContainText('KEEPME', { timeout: 2000 })
})
```

## 39. Only the first 60,000 characters of the attached files are read

- **Severity 2** (blocks a task). **Page:** Chat attachments. **Size:** all.
- **Steps:** Attach a text of 70,000 characters and a second small text. Ask to compare them.
- **What happened:** The end of the first file and the whole second file are left out. Nobody is told, so the answer looks complete.
- **What should happen:** Share the room between the files, and say which part was not read.
- **Likely place:** launch/app/app.js:852 (`slice(0, 60000)` over all files together)

```js
test('39 two attached texts: both reach the model, or the person is told', async ({ page }) => {
  const mock = await start(page, 'online')
  await page.setInputFiles('#file', [{ name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('a'.repeat(70000)) }, { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('SECOND FILE') }])
  await expect(page.locator('.attachment')).toHaveCount(2)
  await send(page, 'Compare these')
  await expect.poll(() => mock.calls.chat.length).toBe(1)
  expect(mock.calls.chat[0].messages.at(-1).text.includes('SECOND FILE') || (await page.locator('#notice').innerText()) !== '').toBe(true)
})
```

## 40. Choosing nine files attaches eight without showing them

- **Severity 2** (blocks a task). **Page:** Chat attachments. **Size:** all.
- **Steps:** Choose nine files at once.
- **What happened:** "Attach up to 8 files at a time." and no files on the screen, but eight are attached and go with the next message.
- **What should happen:** Show the eight files.
- **Likely place:** launch/app/app.js:1417 (returns before the list is drawn)

```js
test('40 choosing nine files shows the eight that were attached', async ({ page }) => {
  await start(page, 'online')
  await page.setInputFiles('#file', Array.from({ length: 9 }, (_, i) => ({ name: i + '.txt', mimeType: 'text/plain', buffer: Buffer.from('text ' + i) })))
  await expect(page.locator('#notice')).toContainText('up to 8')
  await expect(page.locator('.attachment')).toHaveCount(8, { timeout: 2000 })
})
```

## 16. A sent task shows nothing until the server answers

- **Severity 3** (annoying). **Page:** OCADE Control. **Size:** slow connections.
- **Steps:** Send a task on a slow connection.
- **What happened:** Nothing changes on the screen for as long as it takes; people press again (see 03).
- **What should happen:** Show "Sending" within 100 ms.
- **Likely place:** launch/app/app.js:957

```js
test('16 a sent task shows at once that it is being sent', async ({ page }) => {
  await start(page, 'control')
  await page.route('**/rest/v1/ocade_app_tasks*', slow(3000))
  await page.fill('#prompt', 'Open Settings'); await page.waitForTimeout(400)
  const before = await page.locator('#chat-view').innerHTML()
  await page.press('#prompt', 'Enter'); await page.waitForTimeout(1000)
  expect(await page.locator('#chat-view').innerHTML()).not.toBe(before)
})
```

## 15. Verify and sign in shows nothing while it works

- **Severity 3** (annoying). **Page:** Sign-in. **Size:** slow connections.
- **Steps:** Enter the code, select Verify.
- **What happened:** No sign of work, and a second press sends the code twice.
- **What should happen:** Disable the button and show "Checking…".
- **Likely place:** launch/app/app.js:304

```js
test('15 Verify shows at once that it is working', async ({ page }) => {
  await mockBackend(page, { signedOut: true })
  await page.route('**/auth/v1/verify*', async r => { await wait(2500); await fail(400, { message: 'x' })(r) })
  await page.goto('/app')
  await page.fill('#email', 'person@example.com'); await page.click('#send-code')
  await page.fill('#code', '123456')
  const button = page.locator('#code-form button')
  await button.click(); await page.waitForTimeout(150)
  expect(await button.isDisabled() || (await button.innerText()) !== 'Verify and sign in').toBe(true)
})
```

## 20. The keyboard focus is lost every four seconds

- **Severity 3** (annoying). **Page:** Connected devices. **Size:** keyboard.
- **Steps:** Move with Tab to Remove and wait five seconds.
- **What happened:** The focus jumps to the top of the page, so the page cannot be used by keyboard.
- **What should happen:** Redraw only when something changed, and keep the focus.
- **Likely place:** launch/app/pages.js:379 (the whole page is drawn again at each refresh)

```js
test('20 devices: the keyboard focus stays while the list refreshes', async ({ page }) => {
  await start(page, 'devices')
  await page.getByRole('button', { name: 'Remove', exact: true }).first().focus()
  await page.waitForTimeout(5500)
  expect(await page.evaluate(() => document.activeElement.tagName)).toBe('BUTTON')
})
```

## 22. "The task has already finished" when the message was not sent

- **Severity 3** (annoying). **Page:** Change instructions. **Size:** all.
- **Steps:** Change instructions while the server answers 500.
- **What happened:** It says that the task has finished. It is still running with the old instructions.
- **What should happen:** "Could not be sent. Try again."
- **Likely place:** launch/app/app.js:1093

```js
test('22 Change instructions: a failed send is not "already finished"', async ({ page }) => {
  await start(page, 'control'); await send(page, 'Tidy up')
  await page.route('**/rpc/ocade_app_steer', fail(500, { message: 'down' }))
  await page.getByRole('button', { name: 'Change instructions' }).click()
  await page.fill('#ask-input', 'Use blue'); await page.click('#ask-ok')
  await expect(page.locator('#notice')).not.toBeEmpty()
  await expect(page.locator('#notice')).not.toContainText('already finished', { timeout: 1500 })
})
```

## 30. Remove API key fails silently

- **Severity 3** (annoying). **Page:** Settings, API keys. **Size:** all.
- **Steps:** Select Remove while the server answers 500.
- **What happened:** Nothing happens. The on and off switch beside it has the same problem.
- **What should happen:** Say that the key is still there.
- **Likely place:** launch/app/pages.js:921

```js
test('30 a removed API key that was not removed says so', async ({ page }) => {
  const mock = await mockBackend(page)
  mock.calls.byok = { id: 'key-1', enabled: true, provider: 'openai', last_four: 'abcd', model: 'm', status: 'Connected.' }
  await page.route(FN + 'byok-remove', fail(500))
  await page.goto('/app#/settings/keys')
  await page.locator('.rows').getByRole('button', { name: 'Remove' }).click()
  await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 2500 })
})
```

## 38. Delete all account memory fails silently

- **Severity 3** (annoying). **Page:** Settings, Memory. **Size:** all.
- **Steps:** Confirm Delete all while the server answers 500.
- **What happened:** The list is drawn again with the notes still in it and no explanation.
- **What should happen:** Say that they could not be deleted.
- **Likely place:** launch/app/pages.js:322

```js
test('38 Delete all account memory that failed says so', async ({ page }) => {
  const mock = await mockBackend(page)
  mock.memory.push({ id: 'm1', text: 'Lives in Pune', created_at: new Date().toISOString() })
  await page.route('**/rest/v1/ocade_app_memory*', r => (r.request().method() === 'DELETE' ? fail(500)(r) : r.fallback()))
  await page.goto('/app#/settings/memory')
  await page.getByRole('button', { name: 'Delete all account memory' }).click(); await page.click('#ask-ok')
  await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 2500 })
})
```

## 25. A full browser raises an error at each pause in typing

- **Severity 3** (annoying). **Page:** Chat. **Size:** full storage.
- **Steps:** Fill the storage and type.
- **What happened:** The draft is not saved and nobody is told; an error is in the console.
- **What should happen:** Use the same protected `write`, which tells the person.
- **Likely place:** launch/app/store.js:131 `setDraft` (not protected, unlike `write`)

```js
test('25 a full browser: typing in the message box raises no error', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.name + ': ' + e.message))
  await start(page, 'online')
  await page.evaluate(() => { let s = 'x'.repeat(1e6); for (let i = 0; s.length > 1; i++) try { localStorage.setItem('fill' + i, s) } catch { s = s.slice(0, s.length / 2 | 0) } })
  await page.fill('#prompt', 'A question typed when the browser is full'); await page.waitForTimeout(700)
  expect(errors).toEqual([])
})
```

## 27. An attached file is gone after a reload

- **Severity 3** (annoying). **Page:** Chat. **Size:** all.
- **Steps:** Attach a file, reload before sending.
- **What happened:** The text is back, the file is not, without a word.
- **What should happen:** Keep it, or let the browser ask first.
- **Likely place:** launch/app/app.js:1429

```js
test('27 an attached file survives a reload, or the browser asks first', async ({ page }) => {
  let asked = false
  page.on('dialog', d => { asked = true; d.accept() })
  await start(page, 'online')
  await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.locator('.attachment')).toBeVisible()
  await page.click('#prompt'); await page.reload(); await page.waitForTimeout(900)
  expect(asked || (await page.locator('.attachment').count()) === 1).toBe(true)
})
```

## 32. Hindi: the message box goes back to English

- **Severity 3** (annoying). **Page:** Chat, Control. **Size:** all.
- **Steps:** Choose Hindi, open Online chat, then OCADE Control.
- **What happened:** "Describe a task for your device" in English, on every change of page. The titles Online chat, OCADE Control and Settings stay English too (`#view-title` is left out in i18n.js).
- **What should happen:** Hindi everywhere.
- **Likely place:** launch/app/i18n.js:134 (changes of `placeholder` are not watched), app.js:536

```js
test('32 Hindi: the message box follows the page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
  await start(page, 'online'); await page.waitForTimeout(800)
  await page.evaluate(() => { location.hash = '#/control' }); await page.waitForTimeout(1000)
  expect(await page.getAttribute('#prompt', 'placeholder')).toMatch(/^[^a-z]*$/)
  await expect(page.locator('#prompt')).not.toHaveAttribute('placeholder', 'OCADE को संदेश लिखें', { timeout: 1000 })
})
```

## 35. A video that cannot be opened: no message

- **Severity 3** (annoying). **Page:** Content. **Size:** all.
- **Steps:** Open video, choose a damaged or unsupported file.
- **What happened:** "Open a video to start" stays, as if nothing was chosen.
- **What should happen:** Say that this video cannot be opened here.
- **Likely place:** launch/app/create.js:66 (no `onerror`)

```js
test('35 Content: a video that cannot be opened says so', async ({ page }) => {
  await start(page, 'create')
  const before = await page.locator('.cc [role=status]').innerText()
  await page.locator('input[aria-label="Open a video"]').setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') })
  await page.waitForTimeout(2000)
  expect((await page.locator('#notice').innerText()) || (await page.locator('.cc [role=status]').innerText()).replace(before, '')).not.toBe('')
})
```

## 37. Set start, Set end, Move and Delete clip do nothing without a video

- **Severity 3** (annoying). **Page:** Content. **Size:** all.
- **Steps:** Open Content, select Set start.
- **What happened:** Nothing. Only Split and Export answer.
- **What should happen:** Disable them until a video is open. Ask in Study and Search files in Ask my PC are silent on an empty box as well.
- **Likely place:** launch/app/create.js:102

```js
test('37 Content: Set start without a video says what to do', async ({ page }) => {
  await start(page, 'create')
  await page.getByRole('button', { name: 'Set start' }).click()
  await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 1500 })
})
```

## 42. An attached file moves to another chat

- **Severity 3** (annoying). **Page:** Chat. **Size:** all.
- **Steps:** Attach a file in one chat, then select New chat.
- **What happened:** The file is now in the new chat and would be sent there.
- **What should happen:** It stays with the chat it was attached in, as the text does.
- **Likely place:** launch/app/app.js:526 `openConversation` (text is kept for each chat, attachments are not)

```js
test('42 a file attached in one chat does not move to a new chat', async ({ page }) => {
  await start(page, 'online'); await send(page, 'Hi'); await answered(page)
  await page.setInputFiles('#file', { name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await expect(page.locator('.attachment')).toBeVisible()
  await page.click('#new-chat'); await page.waitForTimeout(400)
  await expect(page.locator('.attachment')).toHaveCount(0, { timeout: 1500 })
})
```

## 41. Ctrl+K in Docs opens two dialogs

- **Severity 3** (annoying). **Page:** Docs. **Size:** keyboard.
- **Steps:** In a document press Ctrl+K.
- **What happened:** Search opens and the link box opens on top of it.
- **What should happen:** Only the link box.
- **Likely place:** launch/app/app.js:1623 and office-doc.js:689

```js
test('41 Docs: Ctrl+K opens the link box only', async ({ page }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.press('Control+k'); await page.waitForTimeout(400)
  expect(await page.locator('dialog[open]').evaluateAll(list => list.map(d => d.id))).toEqual(['ask-dialog'])
})
```

## 45. Offline download stays at 0% while the server is down

- **Severity 3** (annoying). **Page:** Offline chat. **Size:** all.
- **Steps:** Select Download offline model while the server answers 503.
- **What happened:** "0%" for more than 70 seconds and 144 requests, with no message.
- **What should happen:** After a few failed tries, say that the download cannot continue now and offer to try again.
- **Likely place:** launch/app/dl-worker.js:47 (up to 6 rounds of 5 tries for each part before it gives up)

```js
test('45 a failing offline download says so within a minute', async ({ page, context }) => {
  test.setTimeout(90000)
  await start(page, 'offline')
  await context.route('**/model*/**', r => r.fulfill({ status: 503, body: 'down' }))
  await page.locator('#offline-install').click()
  await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 60000 })
})
```

## 21. Every 429 from chat is called "100% used"

- **Severity 4** (cosmetic). **Page:** Online chat. **Size:** all.
- **Steps:** The server answers 429 with something other than `chat_limit`, for example `daily_limit` (supabase/functions/ocade-app/index.ts:247).
- **What happened:** The person is told that the window is used up, while the meter beside it says 25%.
- **What should happen:** A text that fits the reason.
- **Likely place:** launch/app/app.js:933

```js
test('21 too many requests is not reported as "100% used"', async ({ page }) => {
  await start(page, 'online')
  await page.route(FN + 'chat', fail(429, { error: 'rate_limited' }))
  await send(page, 'Hi')
  await expect(page.locator('.msg.assistant.error')).toBeVisible()
  await expect(page.locator('.msg.assistant')).not.toContainText('100%', { timeout: 1500 })
})
```

## 29. Docs shows 0 words for a full document

- **Severity 4** (cosmetic). **Page:** Docs. **Size:** all.
- **Steps:** Open a saved document.
- **What happened:** "0 words 0 characters" until the next key.
- **What should happen:** The real count.
- **Likely place:** launch/app/office-doc.js:877 (counted before the page is on the screen)

```js
test('29 Docs counts the words of a document it opens', async ({ page }) => {
  await start(page, 'business'); await newDoc(page)
  await page.keyboard.type('One two three'); await page.waitForTimeout(1200)
  await page.reload(); await page.waitForTimeout(900)
  await expect(page.locator('.doc-status')).toContainText('3 words', { timeout: 2000 })
})
```

## 31. Copy keeps its tick after two quick presses

- **Severity 4** (cosmetic). **Page:** Chat. **Size:** all.
- **Steps:** Select Copy twice within a second.
- **What happened:** The button shows a tick for ever.
- **What should happen:** The copy icon comes back.
- **Likely place:** launch/app/app.js:195 (`old` is the tick on the second press)

```js
test('31 Copy pressed twice gets its own icon back', async ({ page }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = async () => {} })
  await start(page, 'online'); await send(page, 'Hi')
  const copy = page.locator('.msg.assistant').getByRole('button', { name: 'Copy', exact: true }).last()
  await expect(copy).toBeAttached()
  const icon = await copy.innerHTML()
  await copy.click(); await page.waitForTimeout(200); await copy.click(); await page.waitForTimeout(1800)
  expect(await copy.innerHTML()).toBe(icon)
})
```

## 33. A name that starts with an emoji shows a broken letter

- **Severity 4** (cosmetic). **Page:** Profile, sidebar. **Size:** all.
- **Steps:** Settings, Personalization, name "😀 Asha".
- **What happened:** The avatar shows �.
- **What should happen:** The emoji: use `[...name][0]`.
- **Likely place:** launch/app/app.js:1835, pages.js `profile`

```js
test('33 a name that starts with an emoji shows a whole letter in the avatar', async ({ page }) => {
  await start(page, 'settings/personalization')
  await page.fill('#p-name', '😀 Asha'); await page.press('#p-name', 'Tab')
  await expect(page.locator('#who')).toContainText('Asha')
  expect(await page.locator('#avatar').textContent()).toBe('😀')
})
```

## 43. The first tour teaches keyboard shortcuts on a phone

- **Severity 4** (cosmetic). **Page:** First sign-in. **Size:** phone.
- **Steps:** Sign in for the first time on a phone.
- **What happened:** "Shortcut: Ctrl+Shift+O." The tour has ten steps.
- **What should happen:** No shortcuts on touch screens, and a shorter tour.
- **Likely place:** launch/app/onboard.js:48

```js
test('43 the first tour on a phone does not teach keyboard shortcuts', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await mockBackend(page, { fresh: true })
  await page.goto('/app'); await page.check('#terms-agree'); await page.click('#terms-accept')
  await expect(page.locator('#tour')).toBeVisible()
  await expect(page.locator('#tour')).not.toContainText('Ctrl', { timeout: 1500 })
})
```

## 44. Library shows Markdown signs

- **Severity 4** (cosmetic). **Page:** Library. **Size:** all.
- **Steps:** Save an answer with bold text, a list or a table.
- **What happened:** "Here is **bold**, a list: - one | a | b |".
- **What should happen:** Plain text.
- **Likely place:** launch/app/pages.js:54

```js
test('44 Library shows saved answers without Markdown signs', async ({ page }) => {
  await start(page, 'online'); await send(page, 'Hi'); await answered(page)
  await page.locator('.msg.assistant').getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Save to Library' }).click()
  await page.evaluate(() => { location.hash = '#/library' })
  await expect(page.locator('#page')).toContainText('bold')
  await expect(page.locator('#page')).not.toContainText('**', { timeout: 1500 })
})
```

## Checked and found in order

- All pages at 375, 768, 1280 and 1920 px, light and dark: no sideways scrolling and no error in the console (the only one was the live connection, which the stand-in server does not have).
- Landing page, legal pages and waitlist: links, anchors, 429, 500, no connection, and a server that never answers.
- Emoji, right-to-left text, pasted HTML and very long words in chat; long project names; 200% zoom on the other pages.
- Denied microphone, notifications, camera, location and clipboard: each gives a clear message.
- Damaged Office files, wrong file types, a 26 MB attachment, a table of 60,000 rows (opens in 2.3 s, a key then takes about 1 s).
- Back and Forward between chats, theme after a reload, a draft and a typed task through a loss of internet, first sign-in.
- Buttons: every visible button on 25 pages was pressed; the ones that did nothing are in the list above. Another 736 buttons in Docs, Sheets, Slides, MADEE and Image Studio were pressed once each on an empty or sample file: no script error, no dead button. Their results were not checked one by one.

## Not tested

- Real servers, real sign-in (Google, email code), real devices, the desktop app, and offline chat with the real model.
- Real iPhone, iPad and Android phones. Only screen sizes were imitated.
- "Android phone by USB" and the install dialog, as asked.
- The owner dashboard and the video export: the existing tests cover those.
- `/docs/` pages: they are not part of the local build.
