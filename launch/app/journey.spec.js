// Whole journeys, walked the way a person does: only what is on the screen is pressed, and every press is counted, so a step
// that creeps in fails here. Desktop runs at 1280 px and the phone at 390 px.
import { test as base, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

const WEEK = 7 * 864e5
const phone = page => page.viewportSize().width <= 900

/** A person: presses are counted, and typing is not. */
const test = base.extend({
  person: async ({ page }, use, info) => {
    let taps = 0
    await use({
      tap: async target => { await target.click(); taps++ },
      menu: async () => { if (phone(page)) { await page.getByRole('button', { name: 'Open sidebar' }).click(); taps++ } },
      done: (name, most) => {
        console.log(`JOURNEY ${name}, ${phone(page) ? 'phone' : 'desktop'}: ${taps} taps`)
        expect(taps, name).toBeLessThanOrEqual(most)
      }
    })
  }
})
test.beforeEach(async ({ page }, info) => {
  if (info.project.use.viewport.width > 900) await page.setViewportSize({ width: 1280, height: 800 })
})

const open = async (page, hash = '') => {
  await page.goto('/app' + hash)
  await expect(page.locator('#app')).toBeVisible()
}
/** Chats from last week, as this browser kept them. */
const past = (page, titles, mode = 'online', at = Date.now() - WEEK) => page.addInitScript(([id, titles, mode, at]) => {
  if (localStorage.getItem(`ocade.v2.${id}.convos`)) return
  localStorage.setItem(`ocade.v2.${id}.convos`, JSON.stringify(titles.map((title, i) => ({ id: 'c' + i, mode, title, created: at - i * 6e4, updated: at - i * 6e4,
    messages: [{ id: 'q' + i, role: 'user', text: title, at }, { id: 'a' + i, role: 'assistant', text: 'Answer to ' + title, at }] }))))
}, [USER.id, titles, mode, at])
const windows = page => page.addInitScript(() => {
  Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })
  Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'Windows' }) })
})
/** Whether the middle of an element is on the screen and not covered. */
const inSight = locator => locator.evaluate(n => {
  const r = n.getBoundingClientRect()
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return Boolean(top && (n.contains(top) || top.contains(n)))
})

test('someone new: sign in, accept the terms, and one tap gives a first answer', async ({ page, person }) => {
  const backend = await mockBackend(page, { signedOut: true, fresh: true })
  await page.goto('/app')
  await expect(page.locator('#login')).toContainText('New here? The same buttons create your free account.')
  await person.tap(page.getByRole('button', { name: 'Use a password instead' }))
  await page.getByLabel('Email address').fill(USER.email)
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery')
  await person.tap(page.getByRole('button', { name: 'Sign in', exact: true }))
  await person.tap(page.getByRole('checkbox', { name: /I agree/ }))
  await person.tap(page.getByRole('button', { name: 'Accept and continue' }))
  // Nothing stands between the terms and the first question: no tour, no offer, no browser question.
  await expect(page.locator('dialog[open], .tour-card')).toHaveCount(0)
  await person.tap(page.getByRole('button', { name: 'Plan a week of meals on a budget' }))
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  expect(backend.calls.chat).toHaveLength(1)
  person.done('new visitor to first answer', 5)
})

test('an email code: one question at a time, with a way back', async ({ page }) => {
  await mockBackend(page, { signedOut: true })
  await page.goto('/app')
  await page.getByLabel('Email address').fill('asha@example.com')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await expect(page.locator('#login')).toContainText('We sent a code to asha@example.com')
  await expect(page.getByLabel('6-digit code')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeHidden()
  await page.getByRole('button', { name: 'Send again or change the address' }).click()
  await expect(page.getByLabel('Email address')).toHaveValue('asha@example.com')
  await expect(page.getByLabel('Email address')).toBeFocused()
})

test('a first file: choose it, and the question is ready to send', async ({ page, person }) => {
  const backend = await mockBackend(page)
  await open(page)
  const chooser = page.waitForEvent('filechooser')
  await person.tap(page.getByRole('button', { name: 'Summarise a file or photo' }))
  await (await chooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('The meeting moved to Monday.') })
  await expect(page.locator('#attachments')).toContainText('notes.txt')
  await expect(page.locator('#prompt')).toHaveValue('Summarise this in a few clear points.')
  await person.tap(page.getByRole('button', { name: 'Send (Enter)' }))
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('The meeting moved to Monday.')
  person.done('first file to its summary', 2)
  // An ordinary attachment brings no question of its own.
  await page.evaluate(() => { location.hash = '#/online' })
  const again = page.waitForEvent('filechooser')
  await page.locator('#attach').click()
  await (await again).setFiles({ name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await expect(page.locator('#attachments')).toContainText('other.txt')
  await expect(page.locator('#prompt')).toHaveValue('')
})

test('a suggestion never throws away what is being typed', async ({ page }) => {
  await mockBackend(page)
  await open(page)
  await page.fill('#prompt', 'half a thought')
  await page.getByRole('button', { name: 'Write a polite follow-up email' }).click()
  await expect(page.locator('.msg.user')).toContainText('Write a polite follow-up email')
  await expect(page.locator('#prompt')).toHaveValue('half a thought')
})

test('a first task on a Windows computer: the task is kept while the computer is connected', async ({ page, person }) => {
  const backend = await mockBackend(page)
  backend.devices.splice(0)
  await windows(page)
  await page.route('**/download/checksums.json', r => r.fulfill({ json: { 'OCADE-Companion-Windows.exe': 'a'.repeat(64) } }))
  await page.route('**/download/windows', r => r.fulfill({ status: 200, headers: { 'content-disposition': 'attachment; filename="OCADE-Companion-Windows.exe"' }, body: 'x' }))
  await page.route('**/functions/v1/ocade-app/link-offer', r => r.fulfill({ json: { claim: 'c'.repeat(40) }, headers: { 'access-control-allow-origin': '*' } }))
  await open(page)
  await person.menu()
  await person.tap(page.locator('#sidebar').getByRole('link', { name: 'OCADE Control' }))
  await expect(page.locator('#empty').getByRole('button', { name: 'Connect a device' })).toBeVisible()
  await page.fill('#prompt', 'Take a screenshot of my screen')
  await person.tap(page.getByRole('button', { name: 'Send (Enter)' }))
  // A computer that never had the Companion is offered the download, not a link that nothing answers.
  const dialog = page.locator('#connect-dialog')
  await expect(dialog.getByRole('button', { name: 'Already on this computer' })).toBeVisible()
  await person.tap(dialog.getByRole('button', { name: 'Download Companion' }))
  await expect(dialog).toContainText('Waiting for the device')
  backend.devices.push({ id: 'pc-9', name: 'Office PC', platform: 'Windows', last_seen: new Date().toISOString(), created_at: new Date().toISOString() })
  await expect(dialog).toBeHidden({ timeout: 8000 })
  await expect(page.locator('#notice')).toContainText('Office PC is connected')
  await expect(page.locator('#prompt')).toHaveValue('Take a screenshot of my screen')
  await person.tap(page.getByRole('button', { name: 'Send (Enter)' }))
  await expect(page.locator('.task[data-status=running]')).toBeVisible()
  expect(backend.calls.sent).toMatchObject({ goal: 'Take a screenshot of my screen', device_id: 'pc-9' })
  person.done('first task on a new computer', phone(page) ? 5 : 4)
})

test('coming back after a week: the last chat is one tap away and the menu shows the others', async ({ page, person }) => {
  await mockBackend(page)
  await past(page, ['Letter to my landlord', 'Trip to Goa', 'Science homework', 'Birthday ideas', 'Fix the printer', 'Old notes'])
  await open(page)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await person.tap(page.getByRole('link', { name: 'Continue Letter to my landlord' }))
  await expect(page.locator('.msg.assistant')).toContainText('Answer to Letter to my landlord')
  person.done('back to the last chat', 1)
  // An older one: it is in sight as soon as the menu is, without scrolling.
  if (phone(page)) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await expect.poll(() => inSight(page.locator('#history .convo').nth(2))).toBe(true)
  await page.locator('#history .convo a', { hasText: 'Science homework' }).click()
  await expect(page.locator('#view-title')).toHaveText('Science homework')
})

test('the menu holds the places people use; what belongs to OCADE Control is one press away in its top bar', async ({ page, person }) => {
  await mockBackend(page)
  await past(page, ['One chat'])
  await open(page)
  const side = page.locator('#sidebar')
  const show = async () => { if (phone(page)) await page.getByRole('button', { name: 'Open sidebar' }).click() }
  await show()
  await expect(side.getByRole('navigation').getByRole('link').filter({ visible: true })).toHaveText(['Chat', 'OCADE Control', 'Files', 'Projects', 'Saved jobs', 'Study', 'Code'])
  await expect(page.locator('#manage')).toBeHidden() // in a chat it has nothing to do
  await side.getByRole('link', { name: 'OCADE Control' }).click()
  await person.tap(page.getByRole('button', { name: 'Manage' }))
  await expect(page.getByRole('menuitem')).toHaveText(['Connected devices', 'Activity', 'Permissions', 'Apps and connectors'])
  await person.tap(page.getByRole('menuitem', { name: 'Permissions' }))
  await expect(page.locator('#view-title')).toHaveText('Permissions')
  // The menu shows where this page belongs, and the same button leads to its neighbours, by keyboard too.
  await expect(page.locator('[data-nav=control]')).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Manage' }).press('Enter')
  await page.getByRole('menuitem', { name: 'Activity' }).press('Enter')
  await expect(page).toHaveURL(/#\/activity$/)
  person.done('from OCADE Control to its permissions', 2)
})

test('an answer that fails: the question stays, and Try again is beside the message', async ({ page, person }) => {
  await mockBackend(page)
  let down = true
  await page.route('**/functions/v1/ocade-app/chat', r => (down ? r.fulfill({ status: 500, json: { error: 'x' }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback()))
  await open(page)
  await page.fill('#prompt', 'What is a cafe?')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg.assistant.error')).toContainText('could not answer')
  down = false
  await person.tap(page.locator('.msg.assistant').getByRole('button', { name: 'Try again' }))
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  await expect(page.locator('.msg.user')).toHaveCount(1)
  person.done('recover from a failed answer', 1)
})

test('the limit is reached: offline chat takes the same question', async ({ page, person }) => {
  await mockBackend(page)
  await page.route('**/functions/v1/ocade-app/chat', r => r.fulfill({ status: 429, json: { error: 'chat_limit' }, headers: { 'access-control-allow-origin': '*' } }))
  await open(page)
  await page.fill('#prompt', 'What is a cafe?')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg.assistant.error')).toContainText('It resets at')
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0) // it would fail again
  await person.tap(page.getByRole('button', { name: 'Ask in offline chat' }))
  await expect(page).toHaveURL(/#\/offline$/)
  await expect(page.locator('#prompt')).toHaveValue('What is a cafe?')
  await expect(page.locator('#offline-setup')).toContainText('about 250 MB')
  person.done('from the limit to offline chat', 1)
})

test('the connection drops while typing: nothing is lost and nothing leads nowhere', async ({ page, context }) => {
  await mockBackend(page)
  await open(page)
  await page.fill('#prompt', 'A long question I am still writing')
  await context.setOffline(true)
  await expect(page.locator('#net-gate')).toContainText('What you type is kept')
  await expect(page.locator('#net-gate').getByRole('link')).toBeHidden() // offline chat is not downloaded, so it is not offered
  await expect(page.locator('#prompt')).toHaveValue('A long question I am still writing')
  await context.setOffline(false)
  await expect(page.locator('#net-gate')).toBeHidden()
  // Switching to offline chat takes the text along; back again too.
  await page.getByRole('radio', { name: 'Offline' }).click()
  await expect(page).toHaveURL(/#\/offline$/)
  await expect(page.locator('#prompt')).toHaveValue('A long question I am still writing')
  await page.getByRole('radio', { name: 'Online' }).click()
  await expect(page.locator('#prompt')).toHaveValue('A long question I am still writing')
})

test('a parent on an iPhone is led to their computer', async ({ browser, page: _ }, info) => {
  base.skip(!info.project.name.endsWith('-mobile'), 'phone only')
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' })
  const page = await context.newPage()
  const backend = await mockBackend(page)
  backend.devices.splice(0)
  await page.addInitScript(() => { navigator.share = async data => { globalThis.shared = data } })
  await open(page, '#/control')
  await page.locator('#empty').getByRole('button', { name: 'Connect a device' }).click()
  await page.getByRole('button', { name: 'Connect my computer' }).click()
  await expect(page.locator('#connect-other h3').first()).toHaveText('Computer')
  await page.getByRole('button', { name: 'Send the link to my computer' }).click()
  await expect.poll(() => page.evaluate(() => globalThis.shared?.url)).toMatch(/\/app$/)
  await context.close()
})

test('search finds a tool by the name people know', async ({ page }) => {
  await mockBackend(page)
  await open(page)
  for (const [word, name] of [['excel', 'Business'], ['photo', 'Image Studio'], ['homework', 'Study'], ['pair', 'Connect a device']]) {
    await page.keyboard.press('ControlOrMeta+K')
    await page.locator('#palette-input').fill(word)
    await expect(page.locator('#palette-results [aria-selected=true]')).toContainText(name)
    await page.keyboard.press('Escape')
  }
})

// The owner's rule for a place that moved: its old address still leads to what it held (reports/old-and-new-places.md).
for (const [old, now, holds] of [
  ['#/offline', /#\/offline$/, page => page.locator('#offline-setup')],
  ['#/library', /#\/library$/, page => page.getByLabel('Search saved answers')],
  ['#/recipes', /#\/recipes$/, page => page.getByLabel('Find a job')],
  ['#/skills', /#\/skills$/, page => page.getByRole('button', { name: 'Start recording' })],
  ['#/skills/automations', /#\/skills\/automations$/, page => page.getByRole('tab', { name: 'When this, do that', selected: true })],
  ['#/skills/files', /#\/skills\/files$/, page => page.getByRole('heading', { name: 'Private index' })],
  ['#/activity', /#\/activity$/, page => page.getByText('Task finished')],
  ['#/permissions', /#\/permissions$/, page => page.getByLabel('App or site')],
  ['#/devices', /#\/devices$/, page => page.locator('[data-devices=pc]').getByText('Studio PC')],
  ['#/apps', /#\/apps$/, page => page.getByText('OCADE Companion for Windows')],
  ['#/memory', /#\/memory$/, page => page.getByRole('textbox', { name: 'New memory' })],
  ['#/settings/profile', /#\/settings\/personalization$/, page => page.getByLabel('What should OCADE call you?')],
  ['#/settings/instructions', /#\/settings\/personalization$/, page => page.getByLabel('How should OCADE respond?')],
  ['#/settings/security', /#\/settings\/account$/, page => page.getByRole('button', { name: 'Set password' })],
  ['#/settings/storage', /#\/settings\/offline$/, page => page.getByText('Browser storage used by ocade.in')],
  ['#/settings/devices', /#\/devices$/, page => page.locator('[data-devices=pc]').getByText('Studio PC')],
  ['#/settings/apps', /#\/apps$/, page => page.getByText('OCADE Companion for Windows')],
  ['#/settings/shortcuts', /#\/settings\/shortcuts$/, page => page.getByText('Search chats and commands')],
  ['#/study', /#\/study$/, page => page.locator('.study-sources, .study')],
  ['#/code', /#\/code$/, page => page.locator('.madee')]
]) test(`old address ${old} still leads to what it held`, async ({ page }) => {
  await mockBackend(page)
  await open(page, old)
  await expect(page).toHaveURL(now)
  await expect(page.locator('#app').locator(holds(page)).first()).toBeVisible({ timeout: 15000 })
})
