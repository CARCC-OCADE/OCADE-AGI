// Limits, private data and typed answers that must survive: bugs 02 to 06, 10 and 11 of the tester's third round.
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
/** A question from the device with fields to fill in. */
const form = (fields, id = 'f1') => ({ id, title: 'Visa application', fields })

test.describe('safe and private', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size: the logic is the same')
  test('Try again keeps the limit to the chosen app', async ({ page }) => {
    const mock = await start(page, 'control')
    await pickApp(page, 'Blender'); await page.locator('#prompt').pressSequentially('render the scene'); await page.press('#prompt', 'Enter')
    await expect(page.locator('.task')).toBeVisible()
    expect(mock.calls.sent.scope).toEqual(['Blender'])
    Object.assign(mock.tasks[0], { status: 'failed', result: 'Could not render' })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(() => mock.tasks.length).toBe(2)
    expect(mock.calls.sent.scope).toEqual(['Blender'])
  })
  test('All my devices together keeps the limit to the chosen app, or says it cannot', async ({ page }) => {
    const mock = await start(page, 'control')
    await pickApp(page, 'Blender'); await page.selectOption('#device', 'all')
    await page.locator('#prompt').pressSequentially('render the scene'); await page.press('#prompt', 'Enter')
    await page.waitForTimeout(1200)
    if (mock.calls.group) expect(JSON.stringify(mock.calls.group)).toContain('Blender')
    else await expect(page.locator('#notice, #ask-dialog[open]').first()).not.toBeEmpty()
  })
  test('All my devices together asks before it works on the phone, as the setting promises', async ({ page }) => {
    const mock = await start(page, 'control')
    await page.selectOption('#device', 'all')
    await send(page, 'Send my address'); await page.waitForTimeout(1200)
    if (mock.calls.group) expect(mock.calls.group.devices).not.toContain('ph-1')
    else await expect(page.locator('#ask-dialog[open]')).toBeVisible()
  })
  test('answers typed for a waiting task stay when one refresh fails', async ({ page }) => {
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
  test('a reload keeps the limit to the chosen app together with the text', async ({ page }) => {
    await start(page, 'control')
    await pickApp(page, 'Blender'); await page.locator('#prompt').pressSequentially('render the scene'); await page.waitForTimeout(500)
    await page.reload(); await page.waitForTimeout(1200)
    await expect(page.locator('#prompt')).toHaveValue('render the scene')
    await expect(page.locator('#scope-chips')).toContainText('Blender', { timeout: 1500 })
  })
  test('a security code or a Hindi password is never remembered', async ({ page }) => {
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
  test('Sign out and remove data also removes documents, notes, code and remembered details', async ({ page }) => {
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
  test('Sign out and remove data while a document is open leaves nothing of it', async ({ page }) => {
    await start(page, 'business')
    await page.getByText('Blank document').click()
    await page.locator('[contenteditable=true]').first().click(); await page.keyboard.type('Written a moment ago')
    await page.click('#profile'); await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await page.getByRole('button', { name: 'Sign out and remove data' }).click()
    await page.waitForURL(u => u.pathname === '/')
    const left = await page.evaluate(() => new Promise(done => { const q = indexedDB.open('ocade-office'); q.onsuccess = () => { const all = q.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => done(JSON.stringify(all.result)) } }))
    expect(left).toBe('[]')
  })
})

test('a page in the canvas has no way to the network, also not through a frame of its own', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
  const seen = await page.evaluate(html => new Promise(done => {
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-scripts')
    f.onload = () => { f.onload = null; f.contentWindow.postMessage({ html }, '*') }
    addEventListener('message', e => { if (e.source === f.contentWindow) done(e.data) })
    f.src = '/canvas'
    document.body.append(f)
  }), `<body><div id="host"></div><iframe srcdoc="x"></iframe><script>
    const frame = () => Object.assign(document.createElement('iframe'), { srcdoc: 'x' })
    const root = document.getElementById('host').attachShadow({ mode: 'open' })
    document.body.append(frame()); root.append(frame())
    setTimeout(() => parent.postMessage({ peers: typeof RTCPeerConnection, frames: document.querySelectorAll('iframe').length + root.querySelectorAll('iframe').length, count: length }, '*'), 200)
  </script>`)
  expect(seen).toEqual({ peers: 'undefined', frames: 0, count: 0 })
})
