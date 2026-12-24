// Tester, round 3 on the LAB version. Every test states what SHOULD happen, so each one fails until its bug is fixed.
// The bugs are described in reports/lab-r3.md under the same number. Run in Chromium, Firefox and WebKit.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const FN = '**/functions/v1/ocade-app/'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const wait = ms => new Promise(r => setTimeout(r, ms))
/** Answers with an error, but lets the browser's preflight pass. */
const fail = (status, body = {}) => r => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ status, json: body, headers: cors }))
const start = async (page, hash, options) => {
  const mock = await mockBackend(page, options)
  await page.goto('/app#/' + hash)
  await expect(page.locator('#app')).toBeVisible()
  await page.waitForTimeout(700) // the first device list has arrived
  return mock
}
const send = async (page, text) => { await page.fill('#prompt', text); await page.press('#prompt', 'Enter') }
const settle = async page => { if (await page.locator('#ask-dialog[open]').isVisible().catch(() => false)) await page.click('#ask-ok') }
/** Picks an app for the next task with the @ list. */
const pickApp = async (page, name) => {
  await page.locator('#prompt').pressSequentially('@' + name.slice(0, 3))
  await page.locator('#mention-menu li', { hasText: name }).click()
  await expect(page.locator('#scope-chips')).toContainText(name)
}
/** Another browser signed in to the same account: both see the same chats in the account. */
const otherDevice = async (browser, mock) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await mockBackend(page)
  await shareChats(page, mock)
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
  await page.waitForTimeout(700)
  return page
}
const shareChats = (page, mock) => page.route('**/rest/v1/ocade_app_chats*', r => {
  const m = r.request().method()
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
  if (m === 'POST') for (const row of r.request().postDataJSON()) { const i = mock.chats.findIndex(x => x.id === row.id); i < 0 ? mock.chats.push(row) : (mock.chats[i] = row) }
  if (m === 'DELETE') { const ids = new URL(r.request().url()).searchParams.get('id'); mock.chats.splice(0, Infinity, ...(ids ? mock.chats.filter(x => !ids.includes(x.id)) : [])) }
  return r.fulfill({ json: m === 'GET' ? structuredClone(mock.chats) : null, status: m === 'POST' ? 201 : 200, headers: cors })
})
const syncOn = page => page.evaluate(() => localStorage.setItem('ocade.sync', '00000000-0000-4000-8000-000000000001'))
const chatsHere = page => page.evaluate(() => JSON.parse(localStorage.getItem('ocade.v2.00000000-0000-4000-8000-000000000001.convos') || '[]'))
/** A question from the device with fields to fill in. */
const form = (fields, id = 'f1') => ({ id, title: 'Visa application', fields })

test.describe('lab r3', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size; tests that need another set it')
  test.use({ viewport: { width: 1280, height: 800 } })
  test.setTimeout(60000)

  // ---------- OCADE Control ----------
  test('01 the message box says Sending only while a task is being sent', async ({ page }) => {
    await start(page, 'control')
    await expect(page.locator('#status')).not.toContainText('Sending', { timeout: 2000 })
  })
  test('02 Try again keeps the limit to the chosen app', async ({ page }) => {
    const mock = await start(page, 'control')
    await pickApp(page, 'Blender'); await page.locator('#prompt').pressSequentially('render the scene'); await page.press('#prompt', 'Enter')
    await expect(page.locator('.task')).toBeVisible()
    expect(mock.calls.sent.scope).toEqual(['Blender'])
    Object.assign(mock.tasks[0], { status: 'failed', result: 'Could not render' })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(() => mock.tasks.length).toBe(2)
    expect(mock.calls.sent.scope).toEqual(['Blender'])
  })
  test('03 All my devices together keeps the limit to the chosen app, or says it cannot', async ({ page }) => {
    const mock = await start(page, 'control')
    await pickApp(page, 'Blender'); await page.selectOption('#device', 'all')
    await page.locator('#prompt').pressSequentially('render the scene'); await page.press('#prompt', 'Enter')
    await page.waitForTimeout(1200)
    if (mock.calls.group) expect(JSON.stringify(mock.calls.group)).toContain('Blender')
    else await expect(page.locator('#notice, #ask-dialog[open]').first()).not.toBeEmpty()
  })
  test('04 All my devices together asks before it works on the phone, as the setting promises', async ({ page }) => {
    const mock = await start(page, 'control')
    await page.selectOption('#device', 'all')
    await send(page, 'Send my address'); await page.waitForTimeout(1200)
    if (mock.calls.group) expect(mock.calls.group.devices).not.toContain('ph-1')
    else await expect(page.locator('#ask-dialog[open]')).toBeVisible()
  })
  test('05 answers typed for a waiting task stay when one refresh fails', async ({ page }) => {
    const mock = await start(page, 'control')
    await send(page, 'Fill the visa form')
    await expect(page.locator('#form-panel')).toBeVisible()
    await page.locator('#ff-0').fill('Asha Example')
    let down = true
    await page.route('**/rest/v1/ocade_app_tasks*', r => (down && r.request().method() === 'GET' ? fail(500)(r) : r.fallback()))
    await page.waitForTimeout(2600); down = false; await page.waitForTimeout(2600)
    expect(mock.tasks.length).toBe(1)
    await expect(page.locator('#form-panel')).toBeVisible()
    await expect(page.locator('#ff-0')).toHaveValue('Asha Example', { timeout: 1500 })
  })
  test('06 a reload keeps the limit to the chosen app together with the text', async ({ page }) => {
    await start(page, 'control')
    await pickApp(page, 'Blender'); await page.locator('#prompt').pressSequentially('render the scene'); await page.waitForTimeout(500)
    await page.reload(); await page.waitForTimeout(1200)
    await expect(page.locator('#prompt')).toHaveValue('render the scene')
    await expect(page.locator('#scope-chips')).toContainText('Blender', { timeout: 1500 })
  })
  test('07 choosing another device drops the apps of the first one', async ({ page }) => {
    const mock = await start(page, 'control')
    mock.devices.push({ id: 'pc-9', name: 'Office PC', platform: 'windows', last_seen: new Date().toISOString(), created_at: new Date().toISOString(), apps: ['Notepad'], state: {} })
    await expect(page.locator('#device')).toContainText('Office PC', { timeout: 9000 })
    await pickApp(page, 'Blender'); await page.selectOption('#device', 'pc-9')
    await expect(page.locator('#scope-chips')).not.toContainText('Blender', { timeout: 1500 })
  })
  test('08 a follow-up in an old task goes to the device of that task', async ({ page }) => {
    const mock = await start(page, 'control')
    mock.devices.push({ id: 'pc-9', name: 'Office PC', platform: 'windows', last_seen: new Date().toISOString(), created_at: new Date().toISOString(), apps: [], state: {} })
    await expect(page.locator('#device')).toContainText('Office PC', { timeout: 9000 })
    await page.selectOption('#device', 'pc-1'); await send(page, 'Task for the studio')
    await expect(page.locator('.task')).toBeVisible(); mock.tasks[0].status = 'done'; mock.tasks[0].result = 'Ready'
    const url = page.url()
    await page.click('#new-chat'); await page.selectOption('#device', 'pc-9'); await send(page, 'Task for the office')
    await expect.poll(() => mock.tasks.length).toBe(2)
    await page.goto(url); await page.waitForTimeout(500)
    await expect(page.locator('#device')).toHaveValue('pc-1', { timeout: 1500 })
  })
  test('09 long new instructions are not cut without a word', async ({ page }) => {
    await start(page, 'control'); await send(page, 'Tidy my desk')
    await page.getByRole('button', { name: 'Change instructions' }).click()
    await page.locator('#ask-input').focus()
    await page.evaluate(() => document.execCommand('insertText', false, 'word '.repeat(200).trim()))
    expect((await page.inputValue('#ask-input')).length).toBeGreaterThan(900)
  })
  test('10 a security code or a Hindi password is never remembered', async ({ page }) => {
    const mock = await start(page, 'control')
    await send(page, 'Fill the form'); await expect(page.locator('#form-panel')).toBeVisible()
    mock.tasks[0].form = form([{ name: 'a', label: 'Security code', type: 'text' }, { name: 'b', label: 'पासवर्ड', type: 'text' }], 'f2')
    await expect(page.locator('#form-panel')).toContainText('Security code', { timeout: 6000 })
    await page.locator('#ff-0').fill('739'); await page.locator('#ff-1').fill('mera raaz')
    await page.getByRole('button', { name: 'Confirm and fill' }).click()
    await page.waitForTimeout(600)
    const kept = await page.evaluate(() => localStorage.getItem('ocade.formMemory') || '')
    expect(kept).not.toContain('739'); expect(kept).not.toContain('raaz')
  })

  // ---------- sign-in, accounts ----------
  test('11 Sign out and remove data also removes documents, notes, code and remembered details', async ({ page }) => {
    await start(page, 'business')
    await page.getByText('Blank document').click()
    await page.locator('[contenteditable=true]').first().click(); await page.keyboard.type('My private diary'); await page.waitForTimeout(1300)
    await page.evaluate(() => { localStorage.setItem('ocade.formMemory', '{"full name":"Asha Example"}'); localStorage.setItem('ocade.madee.github', 'a-github-token') })
    await page.goto('/app#/study'); await page.waitForTimeout(600)
    await page.click('#profile'); await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await page.getByRole('button', { name: 'Sign out and remove data' }).click()
    await page.waitForURL(u => u.pathname === '/'); await page.waitForTimeout(500)
    const left = await page.evaluate(async () => {
      const names = (await indexedDB.databases()).map(d => d.name)
      const docs = !names.includes('ocade-office') ? [] : await new Promise(done => { const q = indexedDB.open('ocade-office'); q.onsuccess = () => { const all = q.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => done(all.result) } })
      return JSON.stringify(docs) + (localStorage.getItem('ocade.formMemory') || '') + (localStorage.getItem('ocade.madee.github') || '')
    })
    expect(left).not.toContain('private diary'); expect(left).not.toContain('Asha Example'); expect(left).not.toContain('a-github-token')
  })
  test('12 a code typed with a space is accepted', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    let asked = 0
    await page.route('**/auth/v1/verify*', r => { if (r.request().method() === 'POST') asked++; return fail(403, { message: 'expired' })(r) })
    await page.goto('/app'); await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    await page.fill('#code', '123 456'); await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect.poll(() => asked, { timeout: 2500 }).toBe(1)
  })
  test('13 when new accounts are closed, sign-in says so instead of blaming the address', async ({ page }) => {
    await mockBackend(page, { signedOut: true })
    await page.route(FN + 'register', fail(403, { error: 'signups_closed' }))
    await page.route('**/auth/v1/otp*', fail(422, { code: 'otp_disabled', message: 'Signups not allowed for otp' }))
    await page.goto('/app'); await page.fill('#email', 'person@example.com'); await page.click('#send-code')
    await expect(page.locator('#notice')).not.toBeEmpty()
    await expect(page.locator('#notice')).not.toContainText('Check the address', { timeout: 1500 })
  })

  // ---------- sync ----------
  test('14 Continue anywhere: messages written on two devices are both kept', async ({ page, browser }) => {
    const mock = await start(page, 'online'); await shareChats(page, mock); await syncOn(page)
    await send(page, 'Start of the plan'); await expect.poll(() => mock.chats.length, { timeout: 12000 }).toBe(1)
    const other = await otherDevice(browser, mock); await syncOn(other)
    await expect(other.locator('#history')).toContainText('Start of the plan', { timeout: 12000 })
    await page.waitForTimeout(4500)
    // The first device lies in a pocket: its page is hidden, so it does not fetch anything.
    const look = v => page.evaluate(x => Object.defineProperty(document, 'visibilityState', { value: x, configurable: true }), v)
    await look('hidden')
    await other.locator('#history .convo a').first().click()
    await send(other, 'Written on the second device'); await expect.poll(() => JSON.stringify(mock.chats), { timeout: 12000 }).toContain('Written on the second device')
    // The person comes back to it and writes at once.
    await send(page, 'Written on the first device'); await look('visible')
    await expect.poll(() => JSON.stringify(mock.chats), { timeout: 12000 }).toContain('Written on the first device')
    const text = JSON.stringify(mock.chats)
    await other.waitForTimeout(6000)
    const there = JSON.stringify(await chatsHere(other)); await other.context().close()
    expect(text).toContain('Written on the second device'); expect(there).toContain('Written on the second device')
  })
  test('15 Continue anywhere: a chat that was restored or renamed is so on the other device too', async ({ page, browser }) => {
    const mock = await start(page, 'online'); await shareChats(page, mock); await syncOn(page)
    await send(page, 'Start of the plan'); await expect.poll(() => mock.chats.length, { timeout: 12000 }).toBe(1)
    const other = await otherDevice(browser, mock); await syncOn(other)
    await expect(other.locator('#history')).toContainText('Start of the plan', { timeout: 12000 })
    await page.locator('#top-actions').getByRole('button', { name: 'Chat options' }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click(); await page.fill('#ask-input', 'Holiday plan'); await page.click('#ask-ok')
    await other.waitForTimeout(9500)
    const text = await other.locator('#history').textContent(); await other.context().close()
    expect(text).toContain('Holiday plan')
  })
  test('16 Continue anywhere: turning it off keeps the copies out of the account', async ({ page, browser }) => {
    const mock = await start(page, 'online'); await shareChats(page, mock); await syncOn(page)
    await send(page, 'Private matter'); await expect.poll(() => mock.chats.length, { timeout: 12000 }).toBe(1)
    const other = await otherDevice(browser, mock); await syncOn(other)
    await expect(other.locator('#history')).toContainText('Private matter', { timeout: 12000 })
    await page.goto('/app#/settings/privacy'); await page.locator('#pv-sync').click()
    await expect(page.locator('#notice')).toContainText('were deleted'); expect(mock.chats.length).toBe(0)
    await other.reload(); await other.waitForTimeout(6000); await other.context().close()
    expect(mock.chats.length).toBe(0)
  })

  // ---------- sharing ----------
  test('17 shared links that could not be loaded are not reported as none', async ({ page }) => {
    await mockBackend(page); await page.route('**/rest/v1/ocade_app_shares*', fail(500, { message: 'down' }))
    await page.goto('/app#/settings/data'); await page.waitForTimeout(1500)
    await expect(page.locator('#page')).not.toContainText('You have not shared any chats', { timeout: 1500 })
  })
  test('18 text shared from another app does not erase the draft', async ({ page }) => {
    await start(page, 'online')
    await page.fill('#prompt', 'A long message I was writing'); await page.waitForTimeout(500)
    await page.evaluate(async () => { const c = await caches.open('share-inbox'); await c.put('/share-inbox/text', new Response(JSON.stringify({ text: 'https://example.com/news', files: [] }))) })
    await page.goto('/app#/shared'); await page.waitForTimeout(900)
    await expect(page.locator('#prompt')).toHaveValue(/news/)
    await expect(page.locator('#prompt')).toHaveValue(/A long message I was writing/, { timeout: 1500 })
  })

  // ---------- app updates ----------
  /** The person looks at another tab. */
  const hide = async page => {
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
    await page.waitForTimeout(2500)
  }
  const release = async page => page.context().route(u => u.pathname === '/app', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace(/app\.js\?v=[\w-]+/, 'app.js?v=newer') }) })
  test('19 an update in the background never reloads over a message being edited', async ({ page }) => {
    await start(page, 'online'); await send(page, 'First wording')
    await expect(page.locator('.msg.assistant .actions').last()).toBeAttached()
    await page.locator('.msg.user').hover(); await page.locator('.msg.user').getByRole('button', { name: 'Edit' }).click()
    await page.locator('.edit-box textarea').fill('A much better and longer wording'); await release(page)
    await hide(page)
    await expect(page.locator('.edit-box textarea')).toHaveValue('A much better and longer wording', { timeout: 1500 })
  })
  test('20 an update in the background never reloads over a half-filled settings page', async ({ page }) => {
    await start(page, 'settings/memory'); await release(page)
    const box = page.locator('#page form input[type=text], #page form input:not([type])').first()
    await box.fill('My daughter starts school in June'); await hide(page)
    await expect(box).toHaveValue(/daughter starts school/, { timeout: 1500 })
  })
  test('21 "Updated, reload" keeps the attached files, or does not promise that the draft is kept', async ({ page }) => {
    await start(page, 'online')
    await page.setInputFiles('#file', { name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
    await expect(page.locator('.attachment')).toBeVisible(); await page.fill('#prompt', 'Read my plan'); await release(page)
    await page.evaluate(() => dispatchEvent(new Event('focus')))
    await expect(page.locator('#update-strip')).toContainText('Your draft is kept')
    await page.getByRole('button', { name: 'Updated, reload' }).click(); await page.waitForTimeout(1500)
    await expect(page.locator('#prompt')).toHaveValue('Read my plan')
    await expect(page.locator('.attachment')).toBeVisible({ timeout: 1500 })
  })
  test('22 MADEE opens without internet once it has been used, as the app promises', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'needs a service worker')
    await start(page, 'code'); await expect(page.locator('.cm-content').first()).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await expect(page.locator('.cm-content').first()).toBeVisible()
    await context.setOffline(true); await page.reload(); await page.waitForTimeout(1500)
    await page.evaluate(() => { location.hash = '#/code' })
    await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: 6000 })
  })
  test('23 Hindi: the name of a device stays as it is and is not sent to be translated', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
    const mock = await start(page, 'devices'); await page.waitForTimeout(2000)
    expect(JSON.stringify(mock.calls.translate)).not.toContain('Studio PC')
    await expect(page.locator('#page').getByText('Studio PC', { exact: true }).first()).toBeVisible({ timeout: 1500 })
  })
})

// These hold today and must stay so: the frame that shows a page written by the model cannot reach the app or the internet.
test.describe('lab r3, the canvas frame', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size')
  const show = async (page, script) => {
    await mockBackend(page, { answer: '```html\n<!doctype html><p id=r>start</p>\n```' })
    await page.goto('/app#/online'); await page.waitForTimeout(700); await send(page, 'Hi')
    await page.getByRole('button', { name: 'Open in canvas' }).click()
    const canvas = page.getByRole('complementary', { name: 'Canvas' })
    await canvas.getByRole('tab', { name: 'Code' }).click()
    await canvas.getByLabel('Canvas code').fill(`<!doctype html><p id=r>start</p><script>${script}</script>`)
    await canvas.getByRole('tab', { name: 'Preview' }).click()
    return page.frameLocator('.canvas-frame').locator('#r')
  }
  test('held: a page in the canvas cannot read the app or its storage', async ({ page }) => {
    const out = await show(page, `const seen = []; for (const f of [() => localStorage.length, () => document.cookie, () => parent.document.title, () => parent.location.href]) try { seen.push(f()) } catch { seen.push('no') } document.getElementById('r').textContent = seen.join(' ')`)
    await expect(out).toHaveText('no no no no')
  })
  test('held: a page in the canvas cannot fetch', async ({ page }) => {
    const out = await show(page, `fetch(location.origin === 'null' ? '${'http://127.0.0.1:' + (process.env.PORT || 4173)}/app' : '/app').then(() => 'reached', () => 'no').then(t => { document.getElementById('r').textContent = t })`)
    await expect(out).toHaveText('no')
  })
})
