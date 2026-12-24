// Site tester's findings, second part: the numbers are those of reports/site-r1.md. (runs: webkit, firefox)
import { test, expect } from '@playwright/test'
import { deflateRawSync } from 'node:zlib'
import { mockBackend, USER } from './mock.js'
import { inspect } from './intake.js'
import { unzip } from './office-ooxml.js'
import { Calc, toCsv } from './office-book.js'
import { accountStore } from './store.js'

const open = async (page, hash) => { await mockBackend(page); await page.goto('/app' + hash); await expect(page.locator('#app')).toBeVisible() }
const saved = page => expect(page.locator('.office-saved')).toHaveText('Saved on this device')
/** Types from inside the page: Playwright's keyboard reaches only one of two tabs. */
const typeInDoc = (page, text) => page.locator('.doc-body').evaluate((n, t) => {
  n.focus(); getSelection().selectAllChildren(n); getSelection().collapseToEnd(); document.execCommand('insertText', false, t)
}, text)
const names = page => page.evaluate(() => new Promise(done => {
  const req = indexedDB.open('ocade-office', 1)
  req.onsuccess = () => { const all = req.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => { req.result.close(); done(all.result.map(f => [f.name, f.data.html].join(': '))) } }
}))
const twoDocs = async (page, context) => {
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await expect(page.locator('.doc-body')).toBeVisible()
  await typeInDoc(page, 'Base'); await saved(page)
  const other = await context.newPage()
  await open(other, new URL(page.url()).hash)
  await expect(other.locator('.doc-body')).toContainText('Base')
  return other
}

test('02 a document open in two tabs: what one tab saves arrives in the other and stays', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await typeInDoc(page, ' FROMONE')
  await expect(other.locator('.doc-body')).toContainText('Base FROMONE')
  await typeInDoc(other, ' FROMTWO')
  await expect(page.locator('.doc-body')).toContainText('Base FROMONE FROMTWO')
  await page.reload()
  await expect(page.locator('.doc-body')).toContainText('Base FROMONE FROMTWO')
  expect(await names(page)).toHaveLength(1)
})
test('02 a document changed in two tabs at the same moment: both versions are kept, and the person is told', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await Promise.all([typeInDoc(page, ' FROMONE'), typeInDoc(other, ' FROMTWO')])
  await saved(page); await saved(other)
  await expect.poll(async () => (await names(page)).sort().join('\n')).toMatch(/^Document \(copy\): .*FROM(ONE|TWO).*\nDocument: .*FROM(ONE|TWO)/)
  const all = (await names(page)).join('\n')
  expect(all).toContain('FROMONE'); expect(all).toContain('FROMTWO')
  const told = await Promise.all([page, other].map(t => t.locator('#notice').innerText()))
  expect(told.join('')).toContain('Both versions are kept')
  // Going on in the copy makes no third file.
  await typeInDoc(page, ' MORE'); await typeInDoc(other, ' MORE'); await saved(page); await saved(other)
  expect(await names(page)).toHaveLength(2)
})
test('02 a save does not draw the editor of its own tab again', async ({ page }) => {
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await page.getByRole('tab', { name: 'Insert' }).click()
  const body = await page.locator('.doc-body').elementHandle()
  await typeInDoc(page, 'One'); await saved(page)
  await typeInDoc(page, ' two'); await saved(page)
  expect(await body.evaluate(n => n.isConnected)).toBe(true)
  await expect(page.getByRole('tab', { name: 'Insert' })).toHaveAttribute('aria-selected', 'true')
})
test('02 renaming a file from the list keeps what another tab wrote in it', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await page.getByRole('button', { name: '← Office' }).click()
  await expect(page.locator('.office-recent')).toContainText('Document')
  await typeInDoc(other, ' LATER'); await saved(other)
  await page.getByRole('button', { name: 'Rename Document' }).evaluate(b => b.click())
  await page.locator('#ask-input').evaluate(n => { n.value = 'Letter' })
  await page.locator('#ask-ok').evaluate(b => b.click())
  await expect(page.locator('.office-recent')).toContainText('Letter')
  await expect(other.locator('.office-name')).toHaveValue('Letter')
  expect((await names(page)).join()).toMatch(/^Letter: .*Base LATER/)
})
test('02 code changed in two tabs at the same moment: both versions are kept, and the person is told', async ({ page, context }) => {
  const code = tab => tab.locator('.cm-content').first()
  const type = (tab, text) => code(tab).evaluate((n, t) => { n.focus(); document.execCommand('insertText', false, t) }, text)
  const projects = () => page.evaluate(() => new Promise(done => {
    const req = indexedDB.open('ocade-madee', 1)
    req.onsuccess = () => { const all = req.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { req.result.close(); done(all.result.map(p => p.name + ': ' + Object.values(p.files).join(' '))) } }
  }))
  await open(page, '#/code')
  await expect(code(page)).toBeVisible()
  await type(page, 'SHARED')
  await expect.poll(async () => (await projects()).join()).toContain('SHARED')
  const other = await context.newPage()
  await open(other, '#/code')
  await expect(code(other)).toContainText('SHARED')
  await Promise.all([type(page, 'FROMONE'), type(other, 'FROMTWO')])
  await expect.poll(async () => (await projects()).length).toBe(2)
  const all = await projects()
  expect(all.join('\n')).toContain('FROMONE'); expect(all.join('\n')).toContain('FROMTWO')
  expect(all.map(p => p.split(':')[0]).sort()).toEqual(['My first app', 'My first app (copy)'])
  expect((await Promise.all([page, other].map(t => t.locator('#notice').innerText()))).join('')).toContain('Both versions are kept')
})
test('26 a reload right after typing keeps the last words of a document', async ({ page }) => {
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await page.locator('.doc-body').click()
  await page.keyboard.type('Keep this line')
  await expect(page.locator('.office-saved')).toHaveText('Saving…')
  await page.reload()
  await expect(page.locator('.doc-body')).toContainText('Keep this line')
  await page.goto('/app#/business')
  await expect(page.locator('.office-recent .office-file')).toHaveCount(1) // brought back into the same file, not a copy
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('rescue')))).toEqual([])
})
test('26 a reload in the middle of a cell keeps the cell and the ones before it', async ({ page }) => {
  await open(page, '#/business')
  await page.getByText('Blank workbook').click()
  await expect(page.locator('.sh-keys')).toBeFocused()
  await page.keyboard.type('First'); await page.keyboard.press('Enter'); await page.keyboard.type('Second')
  await expect(page.locator('.sh-editor')).toHaveValue('Second')
  await page.reload()
  await expect(page.locator('.sh-main')).toBeVisible()
  const cells = () => page.evaluate(() => new Promise(done => {
    const req = indexedDB.open('ocade-office', 1)
    req.onsuccess = () => { const all = req.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => { req.result.close(); done(Object.values(all.result[0].data.sheets[0].cells).map(c => c.v)) } }
  }))
  expect(await cells()).toEqual(['First', 'Second'])
})
test('26 a file too large to be kept aside: the browser asks before the page is left', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test see this question')
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await page.locator('.doc-body').click()
  await page.keyboard.type('Start')
  // Nothing more fits into this browser's small storage, as with a document full of pictures.
  await page.evaluate(() => { let s = 'x'.repeat(1e6); for (let i = 0; s.length > 1; i++) try { localStorage.setItem('fill' + i, s) } catch { s = s.slice(0, s.length / 2 | 0) } })
  await page.locator('.doc-body').click()
  await page.keyboard.type(' and more')
  const asked = page.waitForEvent('dialog', { timeout: 15000 })
  const left = page.reload({ timeout: 8000 }).catch(() => {}) // the person stays: this reload never ends
  const dialog = await asked
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await saved(page)
  await left
})
test('20 Connected devices: the keyboard focus stays while the list refreshes, also when something changed', async ({ page }) => {
  const mock = await mockBackend(page)
  await page.goto('/app#/devices')
  const remove = page.getByRole('button', { name: 'Remove', exact: true }).first()
  await remove.focus()
  const list = () => page.waitForResponse(r => r.url().includes('/rest/v1/ocade_app_devices') && r.request().method() === 'GET')
  await list(); await list()
  await expect(remove).toBeFocused()
  mock.devices[0].name = 'Renamed computer'
  await expect(page.locator('#page')).toContainText('Renamed computer', { timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Remove', exact: true }).first()).toBeFocused()
})
const FN = '**/functions/v1/ocade-app/'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const refuse = (status, body) => r => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ status, json: body, headers: cors }))
const send = async (page, text) => { await page.fill('#prompt', text); await page.press('#prompt', 'Enter') }
const answered = page => expect(page.locator('.msg.assistant .actions').last()).toBeAttached()
for (const [error, says] of [['rate_limited', 'Wait a minute'], ['daily_limit', 'limit for today'], ['chat_limit', '100%']]) {
  test(`21 a refused message says why: ${error}`, async ({ page }) => {
    await open(page, '#/online')
    await page.route(FN + 'chat', refuse(429, { error }))
    await send(page, 'Hi')
    await expect(page.locator('.msg.assistant.error')).toContainText(says)
    if (error !== 'chat_limit') await expect(page.locator('.msg.assistant.error')).not.toContainText('100%')
  })
}
test('25 a full browser: typing raises no error, and the person is told', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.name + ': ' + e.message))
  await open(page, '#/online')
  await page.evaluate(() => { let s = 'x'.repeat(1e6); for (let i = 0; s.length > 1; i++) try { localStorage.setItem('fill' + i, s) } catch { s = s.slice(0, s.length / 2 | 0) } })
  await page.fill('#prompt', 'A question typed when the browser is full')
  await expect(page.locator('#notice')).toContainText('out of storage space')
  expect(errors).toEqual([])
})
test('42 a file attached in one chat waits there, and is not in another', async ({ page }) => {
  await open(page, '#/online')
  await send(page, 'Hi'); await answered(page)
  const chat = new URL(page.url()).hash
  await page.setInputFiles('#file', { name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await expect(page.locator('.attachment')).toBeVisible()
  await page.evaluate(() => { location.hash = '#/online' })
  await expect(page.locator('#messages .msg')).toHaveCount(0)
  await expect(page.locator('.attachment')).toHaveCount(0)
  await send(page, 'Another chat'); await answered(page)
  await page.evaluate(h => { location.hash = h }, chat)
  await expect(page.locator('.attachment')).toContainText('private.txt')
  await send(page, 'With the file'); await answered(page)
  await expect(page.locator('.attachment')).toHaveCount(0)
  await expect(page.locator('#messages')).toContainText('private.txt')
})
test('27 a reload with an unsent file: the browser asks first, also when the file waits in another chat', async ({ page }) => {
  let asked = 0
  page.on('dialog', d => { asked++; d.accept() })
  await open(page, '#/online')
  await page.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.locator('.attachment')).toBeVisible()
  await page.click('#prompt')
  await page.evaluate(() => { location.hash = '#/offline' })
  await expect(page.locator('.attachment')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#app')).toBeVisible()
  expect(asked).toBe(1)
  await page.mouse.click(200, 300); await page.reload()
  expect(asked).toBe(1) // nothing waits any more
})
test('28 Docs opens at a readable size', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize().width > 800 ? 1280 : 390, height: 800 })
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await page.locator('.doc-body').click()
  await page.keyboard.type('Hello world')
  const height = await page.locator('.doc-body p').first().evaluate(p => { const r = document.createRange(); r.selectNodeContents(p); return r.getBoundingClientRect().height })
  expect(height).toBeGreaterThanOrEqual(12)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
test('29 Docs counts the words of a document it opens', async ({ page }) => {
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await page.locator('.doc-body').click()
  await page.keyboard.type('One two three'); await saved(page)
  await page.reload()
  await expect(page.locator('.doc-status')).toContainText('3 words')
})
test('31 Copy pressed twice gets its own icon back', async ({ page }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = async () => {} })
  await open(page, '#/online')
  await send(page, 'Hi'); await answered(page)
  const copy = page.locator('.msg.assistant').getByRole('button', { name: 'Copy', exact: true }).last()
  const icon = await copy.innerHTML()
  await copy.evaluate(async b => { b.click(); await new Promise(r => setTimeout(r, 200)); b.click() })
  await expect.poll(() => copy.innerHTML()).not.toBe(icon)
  await expect.poll(() => copy.innerHTML()).toBe(icon)
})
test('32 Hindi: the message box and the title follow the page, a name of a chat stays, and English comes back', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('ocade.prefs') || localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
  await open(page, '#/online')
  const box = page.locator('#prompt'), title = page.locator('#view-title')
  await expect(box).toHaveAttribute('placeholder', 'OCADE को संदेश लिखें')
  await expect(title).toHaveText(/^[^a-z]+$/)
  await page.evaluate(() => { location.hash = '#/control' })
  await expect(box).toHaveAttribute('placeholder', /^[^a-z]*[\u0900-\u097f][^a-z]*$/)
  await expect(box).not.toHaveAttribute('placeholder', 'OCADE को संदेश लिखें')
  await page.evaluate(() => { location.hash = '#/settings' })
  await expect(title).toHaveText('सेटिंग्स')
  await page.evaluate(() => { location.hash = '#/online' })
  await expect(box).toHaveAttribute('placeholder', 'OCADE को संदेश लिखें')
  await send(page, 'Settings'); await answered(page)
  await expect(title).toHaveText('Settings')
})
test('33 a name that starts with an emoji shows it whole in the round picture', async ({ page }) => {
  await open(page, '#/settings/personalization')
  await page.fill('#p-name', '😀 Asha'); await page.press('#p-name', 'Tab')
  await expect(page.locator('#who')).toContainText('Asha')
  await expect(page.locator('#avatar')).toHaveText('😀')
  await page.evaluate(() => { location.hash = '#/settings/profile' })
  await expect(page.locator('#page .avatar').first()).toHaveText('😀')
})
test('35 Content: a video that cannot be opened says so', async ({ page }) => {
  await open(page, '#/create')
  await page.locator('input[aria-label="Open a video"]').setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') })
  await expect(page.locator('#notice')).toContainText('cannot be opened here')
  await expect(page.locator('.cc [role=status]')).toContainText('Open a video to start')
})
test('37 buttons that need something first say what', async ({ page }) => {
  await open(page, '#/create')
  for (const name of ['Set start', 'Set end', 'Move left', 'Move right', 'Delete clip', 'Split at playhead']) {
    await page.locator('#notice').evaluate(n => n.replaceChildren())
    await page.getByRole('button', { name }).click()
    await expect(page.locator('#notice')).toHaveText('Open a video first.')
  }
  await page.evaluate(() => { location.hash = '#/study' })
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.locator('#notice')).toHaveText('Type a question first.')
})
test('43 the first tour is short on a phone and teaches no keyboard shortcuts there', async ({ page }) => {
  const phone = page.viewportSize().width < 700
  await mockBackend(page, { fresh: true })
  await page.goto('/app'); await page.check('#terms-agree'); await page.click('#terms-accept')
  const tour = page.locator('#tour')
  await expect(tour).toBeVisible()
  const said = []
  for (;;) {
    said.push(await tour.locator('p').innerText())
    const next = tour.getByRole('button', { name: 'Next' })
    if (!(await next.count())) break
    await next.click()
  }
  if (phone) expect(said.length).toBeLessThanOrEqual(5)
  else expect(said.length).toBeGreaterThan(5)
  expect(/Ctrl/.test(said.join())).toBe(!phone)
})
test('44 Library shows saved answers without Markdown signs', async ({ page }) => {
  await open(page, '#/online')
  await send(page, 'Hi'); await answered(page)
  await page.locator('.msg.assistant').getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Save to Library' }).click()
  await page.evaluate(() => { location.hash = '#/library' })
  const row = page.locator('#page .rows a span').first()
  await expect(row).toContainText('bold')
  expect(await row.innerText()).not.toMatch(/\*\*|```|\|/)
})
test('45 a failing offline download says so and offers to try again', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test answer for the download worker')
  await open(page, '#/offline')
  await context.route('**/model*/**', r => r.fulfill({ status: 503, body: 'down' }))
  await page.locator('#offline-install').click()
  await expect(page.locator('#notice')).toContainText('does not answer', { timeout: 40000 })
  await expect(page.locator('#notice').getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.locator('#offline-install')).toBeVisible()
})
// Findings of round 3 (lab-r3.spec.js), under their numbers there.
test.describe('round 3', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size')
  const chatsOf = (page, mock) => page.route('**/rest/v1/ocade_app_chats*', r => {
    const method = r.request().method()
    if (method === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    if (method === 'DELETE') mock.chats.length = 0
    if (method === 'POST') for (const row of r.request().postDataJSON()) { const i = mock.chats.findIndex(x => x.id === row.id); i < 0 ? mock.chats.push(row) : (mock.chats[i] = row) }
    return r.fulfill({ json: method === 'GET' ? structuredClone(mock.chats) : null, status: method === 'POST' ? 201 : 200, headers: cors })
  })
  const syncOn = page => page.evaluate(id => localStorage.setItem('ocade.sync', id), USER.id)
  const inAccount = (mock, text) => expect.poll(() => JSON.stringify(mock.chats), { timeout: 15000 }).toContain(text)

  test('r3-14 Continue anywhere: messages written on two devices are both kept', async ({ page, browser }) => {
    const mock = await mockBackend(page); await chatsOf(page, mock)
    await page.goto('/app#/online'); await expect(page.locator('#app')).toBeVisible(); await syncOn(page)
    await send(page, 'Start of the plan'); await answered(page); await inAccount(mock, 'Start of the plan')
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const other = await context.newPage()
    await mockBackend(other); await chatsOf(other, mock)
    await other.goto('/app#/online'); await expect(other.locator('#app')).toBeVisible(); await syncOn(other)
    await expect(other.locator('#history')).toContainText('Start of the plan', { timeout: 15000 })
    // The first device is in a pocket and fetches nothing while the second one writes.
    const look = v => page.evaluate(x => Object.defineProperty(document, 'visibilityState', { value: x, configurable: true }), v)
    await look('hidden')
    await other.locator('#history .convo a').first().click()
    await send(other, 'Written on the second device'); await answered(other); await inAccount(mock, 'Written on the second device')
    await send(page, 'Written on the first device'); await look('visible')
    await inAccount(mock, 'Written on the first device')
    expect(JSON.stringify(mock.chats)).toContain('Written on the second device')
    for (const tab of [page, other]) for (const text of ['first', 'second']) await expect(tab.locator('#messages')).toContainText(`Written on the ${text} device`, { timeout: 15000 })
    await context.close()
  })

  test('r3-14 joining two versions of a chat: what one side removed stays removed, and the order is that of time', () => {
    const kept = new Map()
    globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) }
    const m = (id, at) => ({ id, role: 'user', text: id, at })
    const store = accountStore('a')
    store.adopt({ id: 'c', title: 'Old', updated: 5, messages: [m('one', 1), m('two', 2), m('mine', 4)] }) // 'three' was removed here
    store.join({ id: 'c', title: 'New', updated: 9, messages: [m('one', 1), m('three', 3), m('theirs', 3.5)] }, ['one', 'two', 'three']) // 'two' was removed there
    delete globalThis.localStorage
    expect(store.get('c').messages.map(x => x.id)).toEqual(['one', 'theirs', 'mine'])
    expect(store.get('c').title).toBe('New')
    expect(store.get('c').updated).toBeGreaterThan(9)
  })
  const second = async (browser, mock) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const other = await context.newPage()
    await mockBackend(other); await chatsOf(other, mock)
    await other.goto('/app#/online'); await expect(other.locator('#app')).toBeVisible(); await syncOn(other)
    return other
  }
  test('r3-16 Continue anywhere: turning it off on one device keeps the copies out of the account', async ({ page, browser }) => {
    const mock = await mockBackend(page); await chatsOf(page, mock)
    await page.goto('/app#/online'); await expect(page.locator('#app')).toBeVisible(); await syncOn(page)
    await send(page, 'Private matter'); await answered(page); await inAccount(mock, 'Private matter')
    const other = await second(browser, mock)
    await expect(other.locator('#history')).toContainText('Private matter', { timeout: 15000 })
    await page.goto('/app#/settings/privacy'); await page.locator('#pv-sync').click()
    await expect(page.locator('#notice')).toContainText('were deleted')
    expect(mock.chats).toEqual([])
    await other.reload()
    await expect(other.locator('#notice')).toContainText('turned off on another device', { timeout: 15000 })
    await expect(other.locator('#history')).toContainText('Private matter')
    await other.waitForResponse(r => r.url().includes('ocade_app_devices')) // the next round has begun
    expect(mock.chats).toEqual([])
    // It can be turned on again.
    await page.locator('#pv-sync').click()
    await inAccount(mock, 'Private matter')
    await other.context().close()
  })
  test('r3-15 Continue anywhere: a new name and the bin reach the other device', async ({ page, browser }) => {
    const mock = await mockBackend(page); await chatsOf(page, mock)
    await page.goto('/app#/online'); await expect(page.locator('#app')).toBeVisible(); await syncOn(page)
    await send(page, 'Start of the plan'); await answered(page); await inAccount(mock, 'Start of the plan')
    const other = await second(browser, mock)
    await expect(other.locator('#history')).toContainText('Start of the plan', { timeout: 15000 })
    const option = async name => { await page.locator('#top-actions').getByRole('button', { name: 'Chat options' }).click(); await page.getByRole('menuitem', { name, exact: true }).click() }
    await option('Rename'); await page.fill('#ask-input', 'Holiday plan'); await page.click('#ask-ok')
    await expect(other.locator('#history')).toContainText('Holiday plan', { timeout: 15000 })
    await option('Delete')
    await expect(other.locator('#history')).not.toContainText('Holiday plan', { timeout: 15000 })
    await page.locator('#notice').getByRole('button', { name: 'Undo' }).click()
    await expect(other.locator('#history')).toContainText('Holiday plan', { timeout: 15000 })
    await other.context().close()
  })
  const office = { id: 'pc-9', name: 'Office PC', platform: 'windows', apps: ['Notepad'], state: {} }
  const withOffice = async page => {
    const mock = await mockBackend(page)
    mock.devices.push({ ...office, last_seen: new Date().toISOString(), created_at: new Date().toISOString() })
    await page.goto('/app#/control')
    await expect(page.locator('#device')).toContainText('Office PC')
    return mock
  }
  test('r3-07 choosing a device without the picked app drops the app and says so', async ({ page }) => {
    await withOffice(page); await page.selectOption('#device', 'pc-1')
    await page.locator('#prompt').pressSequentially('@Ble')
    await page.locator('#mention-menu li', { hasText: 'Blender' }).click()
    await expect(page.locator('#scope-chips')).toContainText('Blender')
    await page.selectOption('#device', 'pc-9')
    await expect(page.locator('#scope-chips')).not.toContainText('Blender')
    await expect(page.locator('#notice')).toContainText('does not have every app')
  })
  test('r3-08 a follow-up in an old task goes to the device of that task', async ({ page }) => {
    const mock = await withOffice(page)
    await page.selectOption('#device', 'pc-1'); await send(page, 'Task for the studio')
    await expect(page.locator('.task')).toBeVisible()
    Object.assign(mock.tasks[0], { status: 'done', result: 'Ready' })
    const first = new URL(page.url()).hash
    await page.click('#new-chat'); await page.selectOption('#device', 'pc-9'); await send(page, 'Task for the office')
    await expect.poll(() => mock.tasks.length).toBe(2)
    await page.evaluate(h => { location.hash = h }, first)
    await expect(page.locator('#device')).toHaveValue('pc-1')
    await page.selectOption('#device', 'pc-9') // the person may still choose another one
    await page.waitForResponse(r => r.url().includes('ocade_app_devices'))
    await expect(page.locator('#device')).toHaveValue('pc-9')
  })
  test('r3-09 new instructions are sent whole, and too long ones are not cut', async ({ page }) => {
    await open(page, '#/control'); await send(page, 'Tidy my desk')
    const steer = page.waitForRequest('**/rpc/ocade_app_steer')
    await page.getByRole('button', { name: 'Change instructions' }).click()
    await page.fill('#ask-input', 'word '.repeat(500).trim()); await page.click('#ask-ok')
    await expect(page.locator('#notice')).toContainText('up to 2,000 characters')
    await expect(page.locator('#ask-input')).toHaveValue('word '.repeat(500).trim())
    await page.fill('#ask-input', 'word '.repeat(200).trim()); await page.click('#ask-ok')
    expect((await steer).postDataJSON().p_text).toBe('word '.repeat(200).trim())
  })
  test('r3-12 a code typed with a space is accepted', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    await page.goto('/app'); await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    const sent = page.waitForRequest(r => r.url().includes('/auth/v1/verify') && r.method() === 'POST')
    await page.fill('#code', '123 456'); await page.getByRole('button', { name: 'Verify and sign in' }).click()
    expect((await sent).postDataJSON().token).toBe('123456')
  })
  test('r3-13 when new accounts are closed, sign-in says so', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    await page.route(FN + 'register', refuse(403, { error: 'signups_closed' }))
    await page.route('**/auth/v1/otp*', refuse(422, { code: 'otp_disabled', message: 'Signups not allowed for otp' }))
    await page.goto('/app'); await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    await expect(page.locator('#notice')).toContainText('New accounts are closed')
  })
  test('r3-17 shared links that could not be loaded are not reported as none', async ({ page }) => {
    await mockBackend(page); await page.route('**/rest/v1/ocade_app_shares*', refuse(500, { message: 'down' }))
    await page.goto('/app#/settings/data')
    await expect(page.locator('#page')).toContainText('shared links could not be loaded', { timeout: 15000 })
    await expect(page.locator('#page')).not.toContainText('You have not shared any chats')
  })
  test('r3-18 text shared from another app is added to the draft', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium shares to web apps')
    await open(page, '#/online')
    await page.fill('#prompt', 'A long message I was writing')
    await page.evaluate(async () => { const c = await caches.open('share-inbox'); await c.put('/share-inbox/text', new Response(JSON.stringify({ text: 'https://example.com/news', files: [] }))); location.hash = '#/shared' })
    await expect(page.locator('#prompt')).toHaveValue('A long message I was writing\n\nhttps://example.com/news')
  })
  test('r3-21 Updated, reload keeps the text and the files of the draft', async ({ page }) => {
    const asked = []
    page.on('dialog', d => { asked.push(d.type()); d.accept() })
    await open(page, '#/online')
    await page.setInputFiles('#file', { name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
    await expect(page.locator('.attachment')).toBeVisible()
    await page.fill('#prompt', 'Read my plan')
    await release(page); await page.evaluate(() => dispatchEvent(new Event('focus')))
    await page.getByRole('button', { name: 'Updated, reload' }).click()
    await page.waitForEvent('load')
    await expect(page.locator('#prompt')).toHaveValue('Read my plan')
    await expect(page.locator('.attachment')).toContainText('plan.txt')
    expect(asked).toEqual([])
    await page.evaluate(() => { location.hash = '#/files' })
    await expect(page.getByText('No files yet')).toBeVisible() // the kept copy is gone again
  })
  test('r3-22 MADEE opens without internet once it has been used', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'needs a service worker')
    await open(page, '#/code'); await expect(page.locator('.cm-content').first()).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    await page.reload(); await expect(page.locator('.cm-content').first()).toBeVisible()
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/app-code.js')))).toBe(true)
    await context.setOffline(true); await page.reload()
    await expect(page.locator('#app')).toBeVisible()
    await page.evaluate(() => { location.hash = '#/code' })
    await expect(page.locator('.cm-content').first()).toBeVisible()
  })
  test('r3-23 names of devices, files and notes are not sent to be translated', async ({ page }) => {
    await page.addInitScript(() => localStorage.getItem('ocade.prefs') || localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'fr' })))
    const mock = await mockBackend(page)
    await page.goto('/app#/files'); await expect(page.locator('#app')).toBeVisible()
    await page.locator('#page input[type=file]').first().setInputFiles({ name: 'Divorce letter.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
    await expect(page.locator('#page')).toContainText('Divorce letter.txt')
    await page.evaluate(() => { location.hash = '#/devices' })
    await expect(page.locator('#page').getByText('Studio PC', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: /^Remove/ }).first().evaluate(b => b.click())
    await expect(page.locator('#ask-title')).toContainText('Studio PC')
    await expect.poll(() => JSON.stringify(mock.calls.translate)).toContain('It stops receiving tasks')
    const sent = JSON.stringify(mock.calls.translate)
    expect(sent).not.toContain('Studio PC'); expect(sent).not.toContain('Divorce')
  })
  const release = page => page.context().route(u => u.pathname === '/app', async r => {
    const now = await r.fetch()
    await r.fulfill({ response: now, body: (await now.text()).replace(/app\.js\?v=[\w-]+/, 'app.js?v=newer') })
  })
  const hide = page => page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  const stays = async page => { // the new release has been seen, and offers its button instead of reloading
    await expect(page.locator('#update-strip')).toBeVisible()
  }
  test('r3-19 a new release does not reload over a message being edited', async ({ page }) => {
    await open(page, '#/online'); await send(page, 'First wording'); await answered(page)
    await page.locator('.msg.user').hover(); await page.locator('.msg.user').getByRole('button', { name: 'Edit' }).click()
    await page.locator('.edit-box textarea').fill('A much better wording')
    await release(page); await hide(page); await stays(page)
    await expect(page.locator('.edit-box textarea')).toHaveValue('A much better wording')
  })
  test('r3-20 a new release does not reload over a half-filled page', async ({ page }) => {
    await open(page, '#/settings/memory')
    const box = page.locator('#page form input[type=text], #page form input:not([type])').first()
    await box.fill('My daughter starts school in June')
    await release(page); await hide(page); await stays(page)
    await expect(box).toHaveValue(/daughter starts school/)
  })
})

/** A ZIP with one part, which says that it unpacks to `says` bytes. */
function zipOf(name, bytes, says) {
  const packed = deflateRawSync(bytes), label = Buffer.from(name)
  const local = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(label.length, 26)
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(says, 24); entry.writeUInt16LE(label.length, 28)
  const at = 30 + label.length + packed.length
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + label.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([local, label, packed, entry, label, end])
}
test.describe('files that lie or never end', () => {
  test.skip(({ viewport, browserName }) => viewport.width < 800 || browserName !== 'chromium', 'no page is involved')
  test('a file is unpacked only up to the limit, whatever size it claims', async () => {
    const name = 'word/document.xml', huge = zipOf(name, Buffer.alloc(130 * 2 ** 20), 10)
    const seen = await inspect(new File([huge], 'letter.docx')).catch(e => ({ refused: e.message }))
    expect(seen.text).toContain('too large to unpack')
    await expect(unzip(new Uint8Array(huge).buffer)).rejects.toThrow('too large')
    const fine = zipOf(name, Buffer.from('<w:t>Hello</w:t>'), 0xffffffff) // and an honest small part is read, though its size is wrong
    expect(new TextDecoder().decode((await unzip(new Uint8Array(fine).buffer)).get(name))).toContain('Hello')
  })
  const sheet = formulas => new Calc({ names: {}, sheets: [{ name: 'S', cells: Object.fromEntries(formulas.map((v, i) => [`${i},0`, { v }])) }] })
  const value = formula => { const v = sheet([formula]).value('S', 0, 0); return v?.error ?? v }
  test('a formula that never ends or grows without end gives #NUM! or #VALUE!', async () => {
    const since = performance.now()
    for (const [formula, error] of [['=SEQUENCE(1E9)', '#NUM!'], ['=FACT(1E18)', '#NUM!'], ['=WRAPROWS(SEQUENCE(5),0)', '#NUM!'], ['=REPT("ab",1E9)', '#VALUE!'], ['=ROWS(REDUCE(SEQUENCE(1000),SEQUENCE(30),LAMBDA(a,b,VSTACK(a,a))))', '#NUM!'],
      ['=IFERROR(REDUCE(1,SEQUENCE(900000),LAMBDA(a,b,SUM(SEQUENCE(1000))+a)),1)', '#NUM!'], ['=REGEXTEST(REPT("a",40)&"b","^(a+)+$")', '#VALUE!'], ['=SEARCH(REPT("*a",50)&"b",REPT("a",20000))', '#NUM!'], ['=NETWORKDAYS(1,1E12)', '#NUM!']]) expect([formula, value(formula)]).toEqual([formula, error])
    expect(performance.now() - since).toBeLessThan(15000)
    // Many of them: the recalculation ends all the same, the next one is quick, and the good cells are right.
    const many = sheet(['=1+1', ...Array.from({ length: 40 }, (_, i) => `=FACT(1E18+${i}E3)`)])
    many.recalc()
    const again = performance.now()
    many.recalc()
    expect(performance.now() - again).toBeLessThan(5000)
    expect(many.value('S', 0, 0)).toBe(2)
  })
  test('a CSV holds no text that would run as a formula, and ends at the last used cell', async () => {
    const cells = { '0,0': { v: "'=HYPERLINK(1)" }, '0,1': { v: '-5' }, '0,2': { v: '@cmd' }, '1,0': { v: '="+"&"1"' }, '1,1': { v: 'a "b", c\nd' }, '2,0': { v: '=1-4' }, '1048575,16383': { v: '', s: { b: true } } }
    const book = { names: {}, sheets: [{ name: 'S', cells }] }
    expect(toCsv(new Calc(book), book.sheets[0])).toBe("'=HYPERLINK(1),-5,'@cmd\r\n'+1,\"a \"\"b\"\", c\nd\",\r\n-3,,")
    cells['3,0'] = { v: '=SEQUENCE(2)' }
    expect(toCsv(new Calc(book), book.sheets[0]).split('\r\n').slice(3)).toEqual(['1,,', '2,,'])
    cells['1048575,16383'].v = 'far away'
    expect(toCsv(new Calc(book), book.sheets[0])).toBe(null)
  })
  test('ordinary formulas keep their results', async () => {
    for (const [formula, is] of [['=SUM(SEQUENCE(1000,100))', 5000050000], ['=COUNTIF({"apple","ape","bat"},"a*e")', 2], ['=COUNTIF({"a*b","axb"},"a~*b")', 1], ['=SEARCH("b?d","xxabcd")', 4], ['=SEARCH("c*f","abcdef")', 3], ['=WORKDAY(1,10)', 13],
      ['=REGEXEXTRACT("mail asha.k@example.com now","[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")', 'asha.k@example.com'], ['=REGEXREPLACE("a1b22","[0-9]+","#")', 'a#b#']]) expect([formula, value(formula)]).toEqual([formula, is])
  })
})
