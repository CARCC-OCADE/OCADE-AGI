// Site tester, round 1. Every test here states what SHOULD happen, so each one fails until its bug is fixed.
// The bugs are described in reports/site-r1.md under the same number. (runs: webkit)
import { test, expect } from '@playwright/test'
import { mockBackend, option } from './mock.js'

const FN = '**/functions/v1/ocade-app/'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const wait = ms => new Promise(r => setTimeout(r, ms))
/** Answers with an error, but lets the browser's preflight pass. */
const fail = (status, body = {}) => r => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ status, json: body, headers: cors }))
const slow = (ms, method = 'POST') => async r => { if (r.request().method() === method) await wait(ms); await r.fallback() }
const start = async (page, hash, options) => {
  const mock = await mockBackend(page, options)
  await page.goto('/app#/' + hash)
  await expect(page.locator('#app')).toBeVisible()
  await page.waitForTimeout(700) // the first device list has arrived
  return mock
}
const secondTab = async (context, url) => {
  const page = await context.newPage()
  await page.addInitScript(() => sessionStorage.setItem('ocade.setupAsked', '1'))
  await mockBackend(page)
  await page.goto(url)
  await expect(page.locator('#app')).toBeVisible()
  await page.waitForTimeout(900)
  return page
}
const send = async (page, text) => { await page.fill('#prompt', text); await page.press('#prompt', 'Enter') }
const answered = page => expect(page.locator('.msg.assistant .actions').last()).toBeAttached()
const blip = async (page, context) => { await context.setOffline(true); await page.waitForTimeout(500); await context.setOffline(false); await page.waitForTimeout(700) }
const newDoc = async page => {
  await page.getByText('Blank document').click()
  const text = page.locator('[contenteditable=true]').first()
  await expect(text).toBeVisible()
  await page.waitForTimeout(500)
  await text.click()
}

test.describe('site r1', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size; tests that need another set it')
  test.use({ viewport: { width: 1280, height: 800 } })
  test.setTimeout(45000)

  test('01 two tabs: a chat made in the other tab is kept', async ({ page, context }) => {
    await start(page, 'online')
    const other = await secondTab(context, '/app#/online')
    await send(page, 'First tab question'); await answered(page)
    await send(other, 'Second tab question'); await answered(other)
    await page.reload()
    await expect(page.locator('#history')).toContainText('Second tab question')
    await expect(page.locator('#history')).toContainText('First tab question', { timeout: 3000 })
  })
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
  test('03 control: pressing Enter twice sends one task', async ({ page }) => {
    const mock = await start(page, 'control')
    await page.route('**/rest/v1/ocade_app_tasks*', slow(600))
    await page.fill('#prompt', 'Pay the electricity bill')
    await page.press('#prompt', 'Enter'); await page.waitForTimeout(150); await page.press('#prompt', 'Enter')
    await page.waitForTimeout(1800)
    expect(mock.tasks.map(t => t.goal)).toEqual(['Pay the electricity bill'])
  })
  test('04 control, all devices: Try again repeats the part that failed, not the other device\'s answer', async ({ page }) => {
    const mock = await start(page, 'control')
    await page.selectOption('#device', 'all')
    await send(page, 'Send my address')
    await page.click('#ask-ok') // a phone is among the devices, so OCADE asks first
    await expect(page.locator('.task')).toHaveCount(2)
    Object.assign(mock.tasks[0], { status: 'done', result: 'The address is 5 Hill Road' })
    Object.assign(mock.tasks[1], { status: 'failed', result: 'Could not write' })
    await page.getByRole('button', { name: 'Try again' }).click()
    if (await page.locator('#ask-dialog[open]').isVisible().catch(() => false)) await page.click('#ask-ok')
    await expect.poll(() => mock.calls.sent?.goal).toBeTruthy()
    expect(mock.calls.sent.goal).not.toBe('The address is 5 Hill Road')
  })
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
  test('07 Regenerate that fails keeps the old answer', async ({ page }) => {
    await start(page, 'online'); await send(page, 'Hi')
    await expect(page.locator('.msg.assistant')).toContainText('a list:')
    await page.route(FN + 'chat', fail(500))
    await page.getByRole('button', { name: 'Regenerate' }).click()
    await expect(page.locator('.msg.assistant')).toContainText('could not answer')
    await expect(page.locator('#messages')).toContainText('a list:', { timeout: 2000 })
  })
  test('08 Study: pasted notes are not cut at 120 characters', async ({ page }) => {
    await start(page, 'study')
    await page.getByRole('button', { name: 'Paste text' }).click()
    await page.locator('#ask-input').focus()
    await page.evaluate(() => document.execCommand('insertText', false, 'word '.repeat(400).trim()))
    expect((await page.inputValue('#ask-input')).length).toBeGreaterThan(1900)
  })
  test('09 Delete link does not claim success when the server failed', async ({ page }) => {
    await mockBackend(page)
    await page.route('**/rest/v1/ocade_app_shares*', r => (r.request().method() === 'DELETE' ? fail(500)(r) : r.request().method() === 'OPTIONS' ? r.fallback()
      : r.fulfill({ json: [{ id: 'abcdefghijklmnopqrstuv', title: 'My salary', created_at: new Date().toISOString() }], headers: cors })))
    await page.goto('/app#/settings/data')
    await page.getByRole('button', { name: 'Delete link' }).click()
    await expect(page.locator('#notice')).not.toBeEmpty()
    await expect(page.locator('#notice')).not.toContainText('no longer opens', { timeout: 1500 })
  })
  test('10 a message with a file, sent twice quickly, goes once', async ({ page }) => {
    const mock = await start(page, 'online')
    await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
    await expect(page.locator('.attachment')).toBeVisible()
    await page.fill('#prompt', 'Read this')
    await page.locator('#send').dblclick()
    await page.waitForTimeout(1500)
    expect(mock.calls.chat.length).toBe(1)
  })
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
  test('12 at 640 px wide (200% zoom) the Send button is on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 })
    await start(page, 'online')
    const box = await page.locator('#send').boundingBox()
    expect(box.x + box.width).toBeLessThanOrEqual(640)
  })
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
  test('14 a sign-in code during an outage is not called wrong', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    await page.route('**/auth/v1/verify*', fail(500, { message: 'down' }))
    await page.goto('/app')
    await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    await page.fill('#code', '123456'); await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page.locator('#notice')).toContainText(/code did not match|try again|wait/i, { timeout: 5000 })
    await expect(page.locator('#notice')).not.toContainText('did not match', { timeout: 1500 })
  })
  test('15 Verify shows at once that it is working', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    await page.route('**/auth/v1/verify*', async r => { await wait(2500); await fail(400, { message: 'x' })(r) })
    await page.goto('/app')
    await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    await page.fill('#code', '123456')
    const button = page.locator('#code-form .primary')
    await button.click(); await page.waitForTimeout(150)
    expect(await button.isDisabled() || (await button.innerText()) !== 'Verify and sign in').toBe(true)
  })
  test('16 a sent task shows at once that it is being sent', async ({ page }) => {
    await start(page, 'control')
    await page.route('**/rest/v1/ocade_app_tasks*', slow(3000))
    await page.fill('#prompt', 'Open Settings'); await page.waitForTimeout(400)
    const before = await page.locator('#chat-view').innerHTML()
    await page.press('#prompt', 'Enter'); await page.waitForTimeout(1000)
    expect(await page.locator('#chat-view').innerHTML()).not.toBe(before)
  })
  test('17 a task longer than 4,000 characters is refused before sending, with the reason', async ({ page }) => {
    await start(page, 'control')
    // What the database answers: goal text check (char_length(goal) between 1 and 4000).
    await page.route('**/rest/v1/ocade_app_tasks*', r => (r.request().method() === 'POST' && r.request().postDataJSON().goal.length > 4000
      ? fail(400, { code: '23514', message: 'new row for relation "ocade_app_tasks" violates check constraint "ocade_app_tasks_goal_check"' })(r) : r.fallback()))
    await send(page, 'tidy my desk '.repeat(400))
    await expect(page.locator('#notice')).not.toBeEmpty()
    await expect(page.locator('#notice')).not.toContainText('Check your connection', { timeout: 1500 })
  })
  test('18 New chat from another page: typing goes into the message box', async ({ page }) => {
    await start(page, 'files')
    await page.click('#new-chat'); await page.waitForTimeout(300)
    await page.keyboard.type('hello')
    await expect(page.locator('#prompt')).toHaveValue('hello', { timeout: 1500 })
  })
  test('19 a temporary chat is not found in Search after leaving it', async ({ page }) => {
    await start(page, 'online')
    await option(page, 'Temporary chat'); await send(page, 'Secret surprise party'); await answered(page)
    await page.evaluate(() => { location.hash = '#/files' }); await page.waitForTimeout(300)
    await page.keyboard.press('Control+k')
    await expect(page.locator('#palette-results')).toBeVisible()
    await expect(page.locator('#palette-results')).not.toContainText('Secret surprise', { timeout: 1500 })
  })
  test('20 devices: the keyboard focus stays while the list refreshes', async ({ page }) => {
    await start(page, 'devices')
    await page.getByRole('button', { name: 'Options for Studio PC' }).focus()
    await page.waitForTimeout(5500)
    await expect(page.getByRole('button', { name: 'Options for Studio PC' })).toBeFocused()
  })
  test('21 too many requests is not reported as "100% used"', async ({ page }) => {
    await start(page, 'online')
    await page.route(FN + 'chat', fail(429, { error: 'rate_limited' }))
    await send(page, 'Hi')
    await expect(page.locator('.msg.assistant.error')).toBeVisible()
    await expect(page.locator('.msg.assistant')).not.toContainText('100%', { timeout: 1500 })
  })
  test('22 Change instructions: a failed send is not "already finished"', async ({ page }) => {
    await start(page, 'control'); await send(page, 'Tidy up')
    await page.route('**/rpc/ocade_app_steer', fail(500, { message: 'down' }))
    await page.getByRole('button', { name: 'Change instructions' }).click()
    await page.fill('#ask-input', 'Use blue'); await page.click('#ask-ok')
    await expect(page.locator('#notice')).not.toBeEmpty()
    await expect(page.locator('#notice')).not.toContainText('already finished', { timeout: 1500 })
  })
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
  test('24 an address with a broken % still opens the app', async ({ page }) => {
    await mockBackend(page)
    await page.goto('/app#/online/%E0%A4%A'); await page.waitForTimeout(1200)
    await expect(page.locator('#prompt')).toBeVisible({ timeout: 2000 })
  })
  test('25 a full browser: typing in the message box raises no error', async ({ page }) => {
    const errors = []
    page.on('pageerror', e => errors.push(e.name + ': ' + e.message))
    await start(page, 'online')
    await page.evaluate(() => { let s = 'x'.repeat(1e6); for (let i = 0; s.length > 1; i++) try { localStorage.setItem('fill' + i, s) } catch { s = s.slice(0, s.length / 2 | 0) } })
    await page.fill('#prompt', 'A question typed when the browser is full'); await page.waitForTimeout(700)
    expect(errors).toEqual([])
  })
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
  test('27 an attached file survives a reload, or the browser asks first', async ({ page }) => {
    let asked = false
    page.on('dialog', d => { asked = true; d.accept() })
    await start(page, 'online')
    await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
    await expect(page.locator('.attachment')).toBeVisible()
    await page.click('#prompt'); await page.reload(); await page.waitForTimeout(900)
    expect(asked || (await page.locator('.attachment').count()) === 1).toBe(true)
  })
  test('28 Docs opens at a readable size on a laptop', async ({ page }) => {
    await start(page, 'business'); await newDoc(page)
    await page.keyboard.type('Hello world')
    const height = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.doc-page p, [contenteditable=true] p') || document.querySelector('[contenteditable=true]')); return r.getBoundingClientRect().height })
    expect(height).toBeGreaterThanOrEqual(12)
  })
  test('29 Docs counts the words of a document it opens', async ({ page }) => {
    await start(page, 'business'); await newDoc(page)
    await page.keyboard.type('One two three'); await page.waitForTimeout(1200)
    await page.reload(); await page.waitForTimeout(900)
    await expect(page.locator('.doc-status')).toContainText('3 words', { timeout: 2000 })
  })
  test('30 a removed API key that was not removed says so', async ({ page }) => {
    const mock = await mockBackend(page)
    mock.calls.byok = { id: 'key-1', enabled: true, provider: 'openai', last_four: 'abcd', model: 'm', status: 'Connected.' }
    await page.route(FN + 'byok-remove', fail(500))
    await page.goto('/app#/settings/keys')
    await page.locator('.rows').getByRole('button', { name: 'Remove' }).click()
    await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 2500 })
  })
  test('31 Copy pressed twice gets its own icon back', async ({ page }) => {
    await page.addInitScript(() => { navigator.clipboard.writeText = async () => {} })
    await start(page, 'online'); await send(page, 'Hi')
    const copy = page.locator('.msg.assistant').getByRole('button', { name: 'Copy', exact: true }).last()
    await expect(copy).toBeAttached()
    const icon = await copy.innerHTML()
    await copy.click(); await page.waitForTimeout(200); await copy.click(); await page.waitForTimeout(1800)
    expect(await copy.innerHTML()).toBe(icon)
  })
  test('32 Hindi: the message box follows the page', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
    await start(page, 'online'); await page.waitForTimeout(800)
    await page.evaluate(() => { location.hash = '#/control' }); await page.waitForTimeout(1000)
    expect(await page.getAttribute('#prompt', 'placeholder')).toMatch(/^[^a-z]*$/)
    await expect(page.locator('#prompt')).not.toHaveAttribute('placeholder', 'OCADE को संदेश लिखें', { timeout: 1000 })
  })
  test('33 a name that starts with an emoji shows a whole letter in the avatar', async ({ page }) => {
    await start(page, 'settings/personalization')
    await page.fill('#p-name', '😀 Asha'); await page.press('#p-name', 'Tab')
    await expect(page.locator('#who')).toContainText('Asha')
    expect(await page.locator('#avatar').textContent()).toBe('😀')
  })
  test('12b at 930 px wide (tablet, small window) Send is inside the message box', async ({ page }) => {
    await page.setViewportSize({ width: 930, height: 700 })
    await start(page, 'online')
    const [button, box] = [await page.locator('#send').boundingBox(), await page.locator('#composer').boundingBox()]
    expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width)
  })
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
  test('35 Content: a video that cannot be opened says so', async ({ page }) => {
    await start(page, 'create')
    const before = await page.locator('.cc [role=status]').innerText()
    await page.locator('input[aria-label="Open a video"]').setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') })
    await page.waitForTimeout(2000)
    expect((await page.locator('#notice').innerText()) || (await page.locator('.cc [role=status]').innerText()).replace(before, '')).not.toBe('')
  })
  test('37 Content: Set start without a video says what to do', async ({ page }) => {
    await start(page, 'create')
    await page.getByRole('button', { name: 'Set start' }).click()
    await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 1500 })
  })
  test('38 Delete all account memory that failed says so', async ({ page }) => {
    const mock = await mockBackend(page)
    mock.memory.push({ id: 'm1', text: 'Lives in Pune', created_at: new Date().toISOString() })
    await page.route('**/rest/v1/ocade_app_memory*', r => (r.request().method() === 'DELETE' ? fail(500)(r) : r.fallback()))
    await page.goto('/app#/settings/memory')
    await page.getByRole('button', { name: 'Delete all account memory' }).click(); await page.click('#ask-ok')
    await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 2500 })
  })
  test('39 two attached texts: both reach the model, or the person is told', async ({ page }) => {
    const mock = await start(page, 'online')
    await page.setInputFiles('#file', [{ name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('a'.repeat(70000)) }, { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('SECOND FILE') }])
    await expect(page.locator('.attachment')).toHaveCount(2)
    await send(page, 'Compare these')
    await expect.poll(() => mock.calls.chat.length).toBe(1)
    expect(mock.calls.chat[0].messages.at(-1).text.includes('SECOND FILE') || (await page.locator('#notice').innerText()) !== '').toBe(true)
  })
  test('40 choosing nine files shows the eight that were attached', async ({ page }) => {
    await start(page, 'online')
    await page.setInputFiles('#file', Array.from({ length: 9 }, (_, i) => ({ name: i + '.txt', mimeType: 'text/plain', buffer: Buffer.from('text ' + i) })))
    await expect(page.locator('#notice')).toContainText('up to 8')
    await expect(page.locator('.attachment')).toHaveCount(8, { timeout: 2000 })
  })
  test('41 Docs: Ctrl+K opens the link box only', async ({ page }) => {
    await start(page, 'business'); await newDoc(page)
    await page.keyboard.press('Control+k'); await page.waitForTimeout(400)
    expect(await page.locator('dialog[open]').evaluateAll(list => list.map(d => d.id))).toEqual(['ask-dialog'])
  })
  test('42 a file attached in one chat does not move to a new chat', async ({ page }) => {
    await start(page, 'online'); await send(page, 'Hi'); await answered(page)
    await page.setInputFiles('#file', { name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
    await expect(page.locator('.attachment')).toBeVisible()
    await page.click('#new-chat'); await page.waitForTimeout(400)
    await expect(page.locator('.attachment')).toHaveCount(0, { timeout: 1500 })
  })
  test('43 the first tour on a phone does not teach keyboard shortcuts', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 })
    await mockBackend(page, { fresh: true })
    await page.goto('/app'); await page.check('#terms-agree'); await page.click('#terms-accept')
    // The tour no longer starts by itself: it is opened from the profile menu.
    await page.click('.open-side'); await page.click('#profile'); await page.getByRole('menuitem', { name: 'Take the tour' }).click()
    await expect(page.locator('#tour .tour-card')).toBeVisible()
    await expect(page.locator('#tour')).not.toContainText('Ctrl', { timeout: 1500 })
  })
  test('44 Library shows saved answers without Markdown signs', async ({ page }) => {
    await start(page, 'online'); await send(page, 'Hi'); await answered(page)
    await page.locator('.msg.assistant').getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Save to Library' }).click()
    await page.evaluate(() => { location.hash = '#/library' })
    await expect(page.locator('#page')).toContainText('bold')
    await expect(page.locator('#page')).not.toContainText('**', { timeout: 1500 })
  })
  test('45 a failing offline download says so within a minute', async ({ page, context }) => {
    test.setTimeout(90000)
    await start(page, 'offline')
    await context.route('**/model*/**', r => r.fulfill({ status: 503, body: 'down' }))
    await page.locator('#offline-install').click()
    await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 60000 })
  })
})
