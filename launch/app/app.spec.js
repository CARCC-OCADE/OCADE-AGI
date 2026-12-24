// The web app against a stubbed Supabase (app/mock.js): chat, history management, OCADE Control, settings, files.
import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockBackend, option, USER } from './mock.js'

const open = async (page, hash = '') => {
  await page.goto('/app' + hash)
  await expect(page.locator('#app')).toBeVisible()
}
const sendChat = async (page, text) => {
  await page.fill('#prompt', text)
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .msg.assistant .body table').last()).toBeVisible()
}
const wide = ({ viewport }) => viewport.width > 900

test('online chat renders answers and keeps per-message controls', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Show me some formatting please')
  await expect(page.locator('#view-title')).toHaveText('Show me some formatting please')
  await expect(page.locator('#messages .codeblock pre')).toHaveText('console.log(1)')
  await expect(page.locator('#history .convo')).toHaveCount(1)
  // Rating toggles, regenerate replaces the answer, delete has an undo.
  const answer = page.locator('#messages .msg.assistant').last()
  await answer.hover()
  await answer.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Good response' }).click()
  await answer.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Remove good rating' })).toBeVisible()
  await page.keyboard.press('Escape')
  await answer.getByRole('button', { name: 'Regenerate' }).click()
  await expect.poll(() => backend.calls.chat.length).toBe(2)
  await expect(page.locator('#messages .msg')).toHaveCount(2)
  // Edit the question: the reply below is replaced.
  await page.locator('#messages .msg.user').hover()
  await page.locator('#messages .msg.user').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('textbox', { name: 'Edit message' }).fill('Edited question')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => backend.calls.chat.at(-1)?.messages.at(-1).text).toBe('Edited question')
  await expect(page.locator('#messages .msg')).toHaveCount(2)
})

test('memory and custom instructions reach the online model', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/settings/instructions')
  await page.getByLabel('What should OCADE know about you?').fill('I run a bakery.')
  await page.getByLabel('What should OCADE know about you?').blur()
  await page.goto('/app#/memory')
  await page.getByRole('textbox', { name: 'New memory' }).fill('Prefers metric units')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('Prefers metric units')).toBeVisible()
  await page.goto('/app#/online')
  await sendChat(page, 'Hello')
  const first = backend.calls.chat[0].messages[0].text
  expect(first).toContain('I run a bakery.')
  expect(first).toContain('Prefers metric units')
  // Clearing memory needs a confirmation.
  await page.goto('/app#/memory')
  await page.getByRole('button', { name: 'Clear all memories' }).click()
  await page.getByRole('button', { name: 'Clear all', exact: true }).click()
  await expect(page.getByText('No memories yet')).toBeVisible()
})

test('chats can be renamed, pinned, archived, deleted and restored; histories are kept per mode', async ({ page }, info) => {
  await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'First chat')
  const row = page.locator('#history .convo').first()
  if (!wide(info.project.use)) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await row.getByRole('button', { name: /Options for/ }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByLabel('Name').fill('Renamed chat')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#history')).toContainText('Renamed chat')
  if (!wide(info.project.use)) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.locator('#history .convo').first().getByRole('button', { name: /Options for/ }).click()
  await page.getByRole('menuitem', { name: 'Pin' }).click()
  await expect(page.locator('#history .group-label').first()).toHaveText('Pinned')
  // Offline and OCADE Control keep their own lists.
  await page.goto('/app#/offline')
  await expect(page.locator('#history .convo')).toHaveCount(0)
  await page.goto('/app#/online')
  await expect(page.locator('#history .convo')).toHaveCount(1)
  // Delete, then restore from Data controls.
  if (!wide(info.project.use)) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.locator('#history .convo').first().getByRole('button', { name: /Options for/ }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.locator('#history .convo')).toHaveCount(0)
  await page.goto('/app#/settings/data')
  await page.getByRole('button', { name: 'Restore' }).click()
  await page.goto('/app#/online')
  await expect(page.locator('#history .convo')).toHaveCount(1)
  // Ctrl+K finds it.
  await page.keyboard.press('ControlOrMeta+k')
  await page.fill('#palette-input', 'renamed')
  await expect(page.locator('#palette-results [role=option]').first()).toContainText('Renamed chat')
  await page.keyboard.press('Enter')
  await expect(page.locator('#view-title')).toHaveText('Renamed chat')
})

test('drafts survive a reload and text attachments are sent with the message', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await page.fill('#prompt', 'Unfinished thought')
  await page.reload()
  await expect(page.locator('#prompt')).toHaveValue('Unfinished thought')
  await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('secret sauce recipe') })
  await expect(page.locator('#attachments .attachment')).toContainText('notes.txt')
  await page.locator('#prompt').press('Enter')
  await expect.poll(() => backend.calls.chat.at(-1)?.messages.at(-1).text ?? '').toContain('secret sauce recipe')
  await expect(page.locator('#messages .file-chip')).toContainText('notes.txt')
  await page.goto('/app#/files')
  await expect(page.locator('.page')).toContainText('notes.txt')
})

test('text typed just before another chat opens is kept for the chat it was typed in', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await page.evaluate(() => {
    const box = document.querySelector('#prompt')
    box.value = 'unfinished thought'
    box.dispatchEvent(new InputEvent('input', { bubbles: true }))
    location.hash = '#/control' // before the pause that saves a draft
  })
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.evaluate(() => { location.hash = '#/online' })
  await expect(page.locator('#prompt')).toHaveValue('unfinished thought')
})

test('OCADE Control sends a task, shows live progress and stops it', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/control')
  await expect(page.locator('#device')).toContainText('Studio PC')
  await page.fill('#prompt', 'Make a budget spreadsheet')
  await page.keyboard.press('Enter')
  const card = page.locator('#messages .task')
  // One live line says what OCADE is doing; there is no step list or progress box while it works.
  await expect(card.locator('.live-line')).toHaveText('Opening Excel')
  await expect(card.locator('ol, .meter')).toHaveCount(0)
  await card.getByRole('button', { name: 'Stop' }).click()
  await expect(card).toContainText('Stopped', { timeout: 10000 })
  await expect(card.locator('.live-line')).toHaveCount(0)
  expect(backend.tasks[0].status).toBe('cancelled')
  await expect(page.locator('#history .convo')).toHaveCount(1)
})

test('a Swarm task shows one coloured lane per agent', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/control')
  await option(page, 'Swarm')
  await page.fill('#prompt', 'Research and write a report')
  await page.keyboard.press('Enter')
  const lanes = page.locator('#messages .task .swarm li')
  await expect(lanes).toHaveCount(4)
  await expect(lanes.nth(0)).toContainText('Supervisor')
  await expect(lanes.nth(2)).toContainText('Worker 1Writing notes.txt')
  await expect(lanes.nth(3)).toHaveClass('fail')
})

test('a Swarm task shows plain agent lanes, no stage box and no Take over', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/control')
  await option(page, 'Swarm')
  await page.fill('#prompt', 'Edit the launch video')
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .task .swarm li')).toHaveCount(4)
  await expect(page.locator('.swarm-stage')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Take over' })).toHaveCount(0)
  await expect(page.locator('#messages .task').getByRole('button', { name: 'Stop' })).toBeVisible()
})

test('a temporary chat is not saved and leaves memory alone', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await option(page, 'Temporary chat')
  await expect(page.locator('#empty h2')).toHaveText('Temporary chat')
  await expect(page.getByRole('button', { name: 'Temporary chat' })).toHaveAttribute('aria-pressed', 'true')
  await sendChat(page, 'Show me some formatting please')
  expect(backend.calls.chat.at(-1).memory).toBe(false)
  await expect(page.locator('#history .convo')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#history .convo')).toHaveCount(0)
  // Turning it off brings back saved chats with memory.
  await page.goto('/app#/online')
  await expect(page.getByRole('button', { name: 'Temporary chat' })).toBeHidden()
  await sendChat(page, 'Show me some formatting please')
  await expect(page.locator('#history .convo')).toHaveCount(1)
  expect(backend.calls.chat.at(-1).memory).toBe(true)
})

test('an HTML answer opens in a sandboxed canvas that can be edited live', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await page.fill('#prompt', 'Make a page that says hello')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Open in canvas' }).click()
  const canvas = page.getByRole('complementary', { name: 'Canvas' })
  await expect(canvas).toBeVisible()
  const frame = page.frameLocator('.canvas-frame')
  await expect(frame.locator('#hello')).toHaveText('Hello from the canvas')
  // The page runs with no origin: it cannot read or write the app's storage.
  await expect(frame.locator('body')).toHaveAttribute('data-storage', 'blocked')
  await canvas.getByRole('tab', { name: 'Code' }).click()
  await canvas.getByLabel('Canvas code').fill('<!doctype html><h1 id=hello>Edited live</h1>')
  await canvas.getByRole('tab', { name: 'Preview' }).click()
  await expect(frame.locator('#hello')).toHaveText('Edited live')
  await canvas.getByRole('button', { name: 'Close canvas' }).click()
  await expect(canvas).toHaveCount(0)
})

test('web search answers cite their sources', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await option(page, 'Search the web')
  await expect(page.getByRole('button', { name: 'Search the web' })).toHaveAttribute('aria-pressed', 'true')
  await page.fill('#prompt', 'What happened today?')
  await page.keyboard.press('Enter')
  const sources = page.getByRole('list', { name: 'Sources' })
  await expect(sources.getByRole('link', { name: 'Example News' })).toHaveAttribute('href', 'https://example.com/news')
  expect(backend.calls.chat.at(-1).search).toBe(true)
})

test('after Connect a device hands off to the Companion, Escape closes it and links still work', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/devices')
  await page.locator('#page').getByRole('button', { name: 'Connect a device' }).click()
  await expect(page.locator('#connect-dialog')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open OCADE Companion' })).toHaveAttribute('href', /^ocade:/)
  await expect(page.locator('#connect-dialog')).not.toContainText(/code/i)
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await expect(page.locator('#connect-dialog')).toBeHidden()
  await page.locator('[data-nav=control]').evaluate(a => a.click())
  await expect(page).toHaveURL(/#\/control/, { timeout: 3000 })
})

test('on a phone, tapping the page you are on closes the menu', async ({ page }, info) => {
  test.skip(wide(info.project.use), 'the menu is a drawer only on narrow screens')
  await mockBackend(page)
  await open(page, '#/online')
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.locator('[data-nav=online]').click()
  await expect(page.locator('#app')).not.toHaveClass(/drawer/)
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.locator('[data-nav=files]').click()
  await expect(page).toHaveURL(/#\/files/)
})

test('while agents work, a bar on every page shows how many and how far, and it minimises', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/control')
  await option(page, 'Swarm')
  await page.fill('#prompt', 'Fill the staff sheet: names, phones, salaries')
  await page.keyboard.press('Enter')
  // On the chat that shows the task in full, the bar is only a pill, so it covers nothing.
  await expect(page.getByRole('button', { name: '4 agents working' })).toBeVisible()
  const bar = page.getByRole('region', { name: 'OCADE is controlling your devices' })
  await expect(bar).toHaveCount(0)
  // The person goes on with something else: the bar follows them, with progress.
  await page.evaluate(() => { location.hash = '#/library' })
  await expect(bar).toContainText('4 agents working')
  await expect(bar).toContainText('0 of 2 parts done')
  backend.tasks[0].log.push({ action: 'plan', note: 'Worker 1 · Done', ok: true },
    { action: 'office', note: 'Worker 3 · Filling C4 in staff', ok: true })
  await expect(bar).toContainText('1 of 2 parts done')
  await expect(bar.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
  await bar.getByRole('button', { name: 'Minimise the agents bar' }).click()
  const pill = page.getByRole('button', { name: /agents working/ })
  await expect(pill).toBeVisible()
  await pill.click()
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Open task' }).click()
  await expect(page).toHaveURL(/#\/control\//)
  backend.tasks[0].status = 'done'
  await expect(bar).toHaveCount(0)
  await expect(page.locator('#messages .task-state')).toHaveText('Done')
  await page.locator('#messages .msg').last().getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Save as a job' })).toBeVisible()
})

test('voice conversation listens, answers aloud and listens again, hands-free', async ({ page }) => {
  // The browser's speech services, stood in for: the first turn hears a question, the second hears nothing.
  await page.addInitScript(() => {
    let turn = 0
    window.__spoken = []
    window.__voice = window.speechSynthesis // held, or WebKit makes a new one without the stand-ins
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        const heard = turn++ === 0 ? 'Show me some formatting please' : ''
        setTimeout(() => { if (heard) this.onresult({ results: [[{ transcript: heard }]] }); this.onend() }, 50)
      }
      abort() {}
      stop() {}
    }
    window.speechSynthesis.speak = u => { window.__spoken.push(u.text); setTimeout(() => u.onend(), 20) }
  })
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await option(page, 'Voice conversation')
  await expect(page.locator('#messages .msg.user')).toContainText('Show me some formatting please')
  await expect(page.locator('#messages .msg.assistant .body table')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(1)
  await expect(page.locator('#notice')).toContainText('Voice conversation ended.')
  await expect(page.getByRole('button', { name: 'Voice conversation' })).toBeHidden()
  expect(backend.calls.chat).toHaveLength(1)
})

test('appearance settings apply at once and persist', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/settings/appearance')
  await page.getByLabel('Theme').selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('radio', { name: 'Teal' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toBe('#0d9488')
  const caret = () => page.evaluate(() => getComputedStyle(document.querySelector('input, textarea')).caretColor)
  expect(await caret()).toBe('rgb(44, 103, 197)')
  await page.getByLabel('Cursor colour in dark mode').selectOption('white')
  expect(await caret()).toBe('rgb(255, 255, 255)')
  await page.getByLabel('Theme').selectOption('light')
  expect(await caret()).toBe('rgb(13, 13, 13)')
})

test('each account sees only its own history', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Mine only')
  await page.evaluate(user => {
    const other = { ...user, id: '00000000-0000-4000-8000-000000000002', email: 'other@example.com' }
    const key = 'sb-sazhgaisyhkdbrooycdv-auth-token'
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), user: other }))
  }, USER)
  await page.reload()
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#history .convo')).toHaveCount(0)
})

test('every page renders without errors', async ({ page }) => {
  await mockBackend(page)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await open(page)
  for (const hash of ['#/offline', '#/library', '#/files', '#/projects', '#/memory', '#/devices', '#/apps',
    ...['general', 'appearance', 'personalization', 'instructions', 'accessibility', 'language', 'notifications', 'shortcuts', 'memory', 'privacy', 'data',
      'security', 'account', 'profile', 'usage', 'subscription', 'offline', 'storage', 'devices', 'apps', 'control', 'help', 'about'].map(s => '#/settings/' + s)]) {
    await page.goto('/app' + hash)
    await expect(page.locator(hash.startsWith('#/offline') ? '#offline-setup' : '#page')).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('Connect a device needs no code: an installed Companion joins and the dialog closes', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/devices')
  await page.locator('#page').getByRole('button', { name: 'Connect a device' }).click()
  await expect(page.locator('#connect-dialog')).toBeVisible()
  // One press opens the installed Companion with a one-time claim; it joins and the dialog closes.
  await expect(page.getByRole('link', { name: 'Open OCADE Companion' })).toHaveAttribute('href', 'ocade://connect?c=claim-abcdefghijklmnopqrstuvwxyz')
  await expect(page.locator('#connect-dialog')).toBeHidden({ timeout: 10000 })
  await expect(page.locator('#notice')).toContainText('New Laptop is connected')
  expect(backend.calls.offer).toBe(1)
})

test('a Companion\'s connect page is approved by the signed-in browser', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/connect/claim-abcdefghijklmnopqrstuvwxyz')
  await expect(page.locator('#notice')).toContainText('Office Mac is connected')
  expect(backend.calls.approve).toEqual({ claim: 'claim-abcdefghijklmnopqrstuvwxyz' })
  await expect(page).toHaveURL(/#\/control$/)
})

test('the model picker chooses the model online chat uses, and remembers it', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await option(page, 'Choose a model')
  await page.getByRole('menuitem', { name: /OCADE Pro/ }).click()
  await expect(page.locator('#model-name')).toHaveText('OCADE Pro')
  await sendChat(page, 'Hard question')
  expect(backend.calls.chat.at(-1).model).toBe('ocade-pro')
  await page.reload()
  await expect(page.locator('#model-name')).toHaveText('OCADE Pro')
  await page.goto('/app#/control')
  await expect(page.locator('#model')).toBeHidden()
})

test('account memory is saved to the account and the account can be deleted everywhere', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/memory')
  await page.getByRole('textbox', { name: 'New account memory' }).fill('Lives in Pune')
  await page.getByRole('button', { name: 'Remember' }).click()
  await expect(page.getByText('Lives in Pune')).toBeVisible()
  expect(backend.memory[0]).toMatchObject({ text: 'Lives in Pune' })
  await page.goto('/app#/online')
  await sendChat(page, 'Hi')
  expect(backend.calls.chat.at(-1).memory).toBe(true)
  await page.goto('/app#/settings/account')
  await page.locator('#page').getByRole('button', { name: 'Delete account' }).click()
  await page.locator('#ask-input').fill('tester@example.com')
  await page.locator('#ask-dialog').getByRole('button', { name: 'Delete account' }).click()
  await expect(page).toHaveURL(/\/\?deleted=1$/)
  expect(backend.calls.deleted).toEqual({ confirm: 'tester@example.com' })
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('00000000-0000-4000-8000-000000000001')))).toEqual([])
})

test('a plugin signs in on its own page, comes back connected and can be removed', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/apps')
  await page.getByRole('searchbox', { name: 'Search plugins' }).fill('issues')
  await expect(page.locator('.plugin-list')).not.toContainText('Canva')
  await page.getByRole('button', { name: 'Connect Linear' }).click()
  // The mock service answers its sign-in page with the redirect real ones send.
  await expect(page.locator('#notice')).toContainText('Linear connected')
  expect(backend.calls.connect).toMatchObject({ url: 'https://mcp.linear.app/mcp', signIn: true })
  expect(backend.calls.finish).toEqual([{ code: 'good-code', state: 'st-1' }])
  await expect(page).toHaveURL(/#\/apps$/)
  await expect(page.getByRole('checkbox', { name: 'Use Linear' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Ask before it changes anything' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Connect Linear' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove Linear' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('checkbox', { name: 'Use Linear' })).toHaveCount(0)
})

test('a service without a sign-in page falls back to a key; OCADE Toolkit needs neither', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/apps')
  await page.getByRole('button', { name: 'Connect OCADE Toolkit' }).click()
  await expect(page.locator('#notice')).toContainText('OCADE Toolkit is ready')
  await page.getByRole('button', { name: 'Connect GitHub' }).click()
  await page.getByLabel('Access key').fill('ghp_test')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('#notice')).toContainText('GitHub connected')
  expect(backend.connectors.map(c => c.name)).toEqual(['OCADE Toolkit', 'GitHub'])
})

test('a plugin file opens as a filled form, and a wrong file says why', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/apps')
  const file = page.locator('#page input[type=file]')
  await file.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.locator('#notice')).toContainText('"version": 1')
  await file.setInputFiles('plugins/example/ocade-plugin.json')
  await expect(page.getByLabel('Name')).toHaveValue('Shop orders')
  await expect(page.getByLabel('How OCADE should use it (optional)')).toHaveValue(/find_order/)
})

test('chat stops and asks before a plugin changes something', async ({ page }) => {
  const backend = await mockBackend(page)
  for (const [choice, answer, allow] of [['Allow', 'Filed as OCA-12.', true], ["Don't allow", 'I did not file it.', false]]) {
    await page.goto('about:blank') // a fresh start, so each choice gets its own chat
    await open(page, '#/online')
    await page.fill('#prompt', 'File a bug')
    await page.keyboard.press('Enter')
    const card = page.getByRole('group', { name: 'Permission needed' })
    await expect(card).toContainText('Linear wants to: Create issue')
    await expect(card).toContainText('Login fails')
    await card.getByRole('button', { name: choice, exact: true }).click()
    await expect(page.locator('#messages .msg.assistant .body').last()).toHaveText(answer)
    expect(backend.calls.chat.at(-1)).toMatchObject({ resume: 'sealed', allow })
  }
})

test('top bar frosts once a view scrolls', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/apps')
  const bar = page.locator('.topbar')
  await expect(bar).not.toHaveClass(/scrolled/)
  await page.locator('.page').evaluate(view => view.scrollBy(0, 200))
  await expect(bar).toHaveClass(/scrolled/)
  await page.locator('.page').evaluate(view => view.scrollTo(0, 0))
  await expect(bar).not.toHaveClass(/scrolled/)
})

test('Saved jobs match what is described, run with Swarm on, are saved and shared', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/recipes')
  await expect(page.locator('#view-title')).toHaveText('Saved jobs')
  await page.getByLabel('Find a job').fill('edit my youtube video into a reel')
  const first = page.locator('.recipe').first()
  await expect(first).toContainText('Cut a highlight reel')
  await expect(first).toContainText('Best match')
  await first.getByRole('button', { name: /^Options for/ }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Copy share link']) // a ready-made job cannot be removed
  await page.keyboard.press('Escape')
  await page.getByLabel('Find a job').fill('')
  await page.getByLabel('Name').fill('Weekly sales summary')
  await page.getByLabel('Task', { exact: true }).fill('Summarise sales.xlsx into a one-page report')
  await page.getByRole('button', { name: 'Save job' }).click()
  await expect(page.locator('.recipe').first()).toContainText('Weekly sales summary')
  await page.locator('.recipe').first().getByRole('button', { name: 'Run Weekly sales summary' }).click()
  await expect(page).toHaveURL(/#\/control$/)
  await expect(page.locator('#prompt')).toHaveValue('Summarise sales.xlsx into a one-page report')
  await expect(page.getByRole('button', { name: 'Swarm' })).toHaveAttribute('aria-pressed', 'true')
})

test('a shared recipe link offers to add the recipe', async ({ page }) => {
  await mockBackend(page)
  const data = Buffer.from(JSON.stringify({ title: 'Friend recipe', goal: 'Do the friendly thing', tags: '' })).toString('base64')
  await open(page, '#/recipes/' + encodeURIComponent(data))
  await expect(page.locator('.shared-recipe')).toContainText('Shared with you: Friend recipe')
  await page.getByRole('button', { name: 'Add to my jobs' }).click()
  await expect(page).toHaveURL(/#\/recipes$/)
  await expect(page.locator('.recipe').first()).toContainText('Friend recipe')
})

// ---------- control plane: usage windows, magic pen, safe attachments, onboarding, owner dashboard ----------
test('usage shows as a percentage of the window and the magic pen rewrites a rough prompt', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  if (wide({ viewport: page.viewportSize() })) {
    await expect(page.locator('#meter')).toContainText('Free plan')
    await expect(page.locator('#meter .meter-row').first()).toContainText('25%') // 7 of 28
  }
  await page.fill('#prompt', 'email landlord heating broke fix pls')
  await option(page, 'Enhance prompt')
  await expect(page.locator('#prompt')).toHaveValue(/clear, friendly email to my landlord/)
  expect(backend.calls.enhance[0]).toEqual({ text: 'email landlord heating broke fix pls', mode: 'online' })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('#prompt')).toHaveValue('email landlord heating broke fix pls')
})

test('attachments are checked by their bytes: PDFs go to the model, Word is read as text, risky files are disarmed, not refused', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  const docx = await page.evaluate(async () => {
    // A minimal .docx: one stored (uncompressed) entry, word/document.xml.
    const xml = new TextEncoder().encode('<w:document><w:body><w:p><w:r><w:t>Quarterly plan</w:t></w:r></w:p><w:p><w:r><w:t>Grow 20%</w:t></w:r></w:p></w:body></w:document>')
    const name = new TextEncoder().encode('word/document.xml')
    const crc = 0
    const local = new Uint8Array(30 + name.length + xml.length)
    const dv = new DataView(local.buffer)
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(8, 0, true); dv.setUint32(14, crc, true)
    dv.setUint32(18, xml.length, true); dv.setUint32(22, xml.length, true); dv.setUint16(26, name.length, true)
    local.set(name, 30); local.set(xml, 30 + name.length)
    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 0, true); cv.setUint32(20, xml.length, true); cv.setUint32(24, xml.length, true)
    cv.setUint16(28, name.length, true); cv.setUint32(42, 0, true); central.set(name, 46)
    const end = new Uint8Array(22)
    const ev = new DataView(end.buffer)
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true); ev.setUint32(12, central.length, true); ev.setUint32(16, local.length, true)
    return [...local, ...central, ...end]
  })
  await page.setInputFiles('#file', [
    { name: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF') },
    { name: 'plan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(docx) },
    { name: 'setup.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ\x90\x00 this is a program') },
    { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> /Names << /J#61vaScript 2 0 R >> >> endobj\n%%EOF') }
  ])
  await expect(page.locator('#attachments .attachment')).toHaveCount(4)
  await page.fill('#prompt', 'Summarise these')
  await page.keyboard.press('Enter')
  await expect.poll(() => backend.calls.chat.length).toBe(1)
  const last = backend.calls.chat[0].messages.at(-1)
  expect(last.files[0]).toEqual({ name: 'report.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF').toString('base64') })
  const cleaned = Buffer.from(last.files[1].data, 'base64').toString('latin1')
  expect(cleaned).toBe('%PDF-1.7\n1 0 obj << /XpenAction << /S /XavaScript /XS (app.alert(1)) >> /Names << /X#61vaScript 2 0 R >> >> endobj\n%%EOF')
  expect(last.files).toHaveLength(2) // the program is never sent as data
  expect(last.text).toContain('Quarterly plan\nGrow 20%')
  expect(last.text).toContain('setup.pdf: a program or script. OCADE kept the file but did not open or run it.')
})

test('a first sign-in accepts the terms and can ask at once; the tour opens from the profile menu', async ({ page }) => {
  const backend = await mockBackend(page, { fresh: true })
  await page.goto('/app#/online')
  const terms = page.locator('#terms-dialog')
  await expect(terms).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(terms).toBeVisible() // the terms must be answered
  await expect(page.getByRole('button', { name: 'Accept and continue' })).toBeDisabled()
  await page.locator('#terms-agree').check()
  await page.getByRole('button', { name: 'Accept and continue' }).click()
  await expect.poll(() => backend.calls.terms).toBe(1)
  const card = page.locator('.tour-card')
  await expect(page.locator('#prompt')).toBeEnabled()
  await expect(card).toHaveCount(0)
  if (!wide({ viewport: page.viewportSize() })) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.locator('#profile').click()
  await page.getByRole('menuitem', { name: 'Take the tour' }).click()
  await expect(card).toBeVisible()
  await expect(card).toContainText('1 of')
  await card.getByRole('button', { name: 'Next' }).click()
  await expect(card).toContainText('2 of')
  await card.getByRole('button', { name: 'Skip tour' }).click()
  await expect(card).toHaveCount(0)
  await expect.poll(() => backend.calls.tour).toBe(1)
})

test('the owner dashboard is reachable only for staff and changes features live', async ({ page }) => {
  const backend = await mockBackend(page, { staff: true })
  await open(page, '#/admin')
  await expect(page.getByRole('heading', { name: 'OCADE control room' })).toBeVisible()
  if (wide({ viewport: page.viewportSize() })) {
    await expect(page.locator('#sidebar').getByRole('link', { name: 'Owner dashboard' })).toHaveAttribute('aria-current', 'page')
    await page.locator('#sidebar').getByRole('link', { name: 'Staff', exact: true }).click()
    await expect(page).toHaveURL(/#\/admin\/roles/)
    await expect(page.locator('#sidebar').getByRole('link', { name: 'Staff', exact: true })).toHaveAttribute('aria-current', 'page')
    await page.locator('#sidebar').getByRole('link', { name: 'Owner dashboard' }).click()
  }
  await expect(page.locator('.stat').first()).toContainText('19')
  await page.getByRole('link', { name: 'Users' }).click()
  await expect(page.getByText('asha@example.com')).toBeVisible()
  await page.getByLabel('Sort users').selectOption('email')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const csv = await (await download).createReadStream().then(s => new Promise(r => { let t = ''; s.on('data', d => (t += d)); s.on('end', () => r(t)) }))
  expect(csv.split('\n')[0]).toBe('email,id,plan,plan_until,role,banned,used_chat,used_task,extra_chat,extra_tasks,created_at,last_sign_in_at')
  expect(csv).toContain('asha@example.com')
  await expect(page.getByText(/^Updated /)).toBeVisible()
  await page.getByRole('link', { name: 'Features' }).click()
  await page.getByRole('checkbox', { name: 'Offline chat' }).uncheck()
  await expect.poll(() => backend.calls.admin.find(a => a.action === 'flags-set')?.flags).toEqual({ offline_chat: false })
  await page.getByRole('link', { name: 'Models and keys' }).click()
  await expect(page.getByText('From Supabase secrets: GEMINI_API_KEY_PRIMARY')).toBeVisible()
})

test('a person without a role never sees the dashboard', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/admin')
  await expect(page.getByText('This page is not available for your account.')).toBeVisible()
  await expect(page.locator('[data-staff]')).toHaveCount(3)
  for (const n of await page.locator('[data-staff]').all()) await expect(n).toBeHidden()
})

test('turned-off features disappear everywhere', async ({ page }) => {
  await mockBackend(page, { flags: { offline_chat: false, enhance: false } })
  await open(page, '#/offline')
  await expect(page).toHaveURL(/#\/online/)
  await expect(page.locator('[data-nav=offline]')).toBeHidden()
  await page.locator('#plus').click()
  await page.getByRole('menuitem', { name: 'Options for this chat' }).click()
  await expect(page.locator('#menu')).toContainText('Search the web')
  await expect(page.locator('#menu')).not.toContainText('Offline chat')
  await expect(page.locator('#menu')).not.toContainText('Enhance prompt')
})

test('share link, own API key and the form-fill panel', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await page.fill('#prompt', 'Hello there')
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .msg.assistant .body table')).toBeVisible()
  await page.getByRole('button', { name: 'Share link' }).click()
  await page.getByRole('button', { name: 'Create link' }).click()
  await expect(page.locator('#notice')).toContainText('/s/abcdefghijklmnopqrstuv')
  expect(backend.calls.share[0].messages.map(m => m.role)).toEqual(['user', 'assistant'])
  // Bring your own key: test lists models, save stores it.
  await page.goto('/app#/settings/keys')
  await page.getByLabel('API key').fill('sk-test-abcd')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect(page.getByText('Connected. 2 models available.')).toBeVisible()
  await expect(page.locator('#byok-model option')).toHaveCount(2)
  await page.getByLabel('Label').fill('Work')
  await page.getByLabel('Expires on (optional)').fill('2099-01-31')
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByText('Work · openai ····abcd')).toBeVisible()
  await expect(page.getByText(/expires /)).toBeVisible()
  // A Control task that meets a form asks for the details in the glass side panel.
  await page.goto('/app#/control')
  await page.fill('#prompt', 'Fill the visa form on the embassy site')
  await page.keyboard.press('Enter')
  const panel = page.locator('#form-panel')
  await expect(panel).toBeVisible()
  // It floats over the page, and can be dragged by its header.
  const before = await panel.boundingBox()
  if (before.x > 200) { // on a phone it is a sheet along the bottom
    await page.mouse.move(before.x + 40, before.y + 20)
    await page.mouse.down()
    await page.mouse.move(before.x - 160, before.y - 60, { steps: 4 })
    await page.mouse.up()
    expect((await panel.boundingBox()).x).toBeLessThan(before.x - 100)
  }
  await panel.getByLabel('Full name *').fill('Asha Rao')
  await panel.getByLabel('Country').selectOption('Japan')
  await panel.getByRole('button', { name: 'Confirm and fill' }).click()
  await expect.poll(() => backend.calls.answers[0]?.p_answers).toEqual({ full_name: 'Asha Rao', country: 'Japan', dob: '' })
  await expect(panel).toBeHidden()
})

test('chats can be selected all at once and deleted together', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  for (const text of ['First chat', 'Second chat']) {
    await page.goto('/app#/online')
    await page.fill('#prompt', text)
    await page.keyboard.press('Enter')
    await expect(page.locator('#messages .msg.assistant .body table')).toBeVisible()
  }
  await page.goto('/app#/settings/data')
  await page.getByRole('button', { name: 'Select all' }).click()
  await expect(page.getByText('2 selected')).toBeVisible()
  await page.locator('.section', { hasText: 'Manage chats' }).getByRole('button', { name: 'Delete' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('heading', { name: 'Manage chats (0)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recently deleted (2)' })).toBeVisible()
})

test('a running task can be steered without stopping it', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/control')
  await page.fill('#prompt', 'Build a car model in Blender')
  await expect(page.locator('#send')).toBeEnabled() // the paired devices have loaded
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Change instructions' }).click()
  await page.getByLabel('What should change?').fill('Make the car red')
  await page.locator('#ask-dialog').getByRole('button', { name: 'Send' }).click()
  await expect.poll(() => backend.calls.steer).toEqual({ p_task: 'task-1', p_text: 'Make the car red' })
})

test('glass gradient themes switch live and persist', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/settings/appearance')
  await page.getByLabel('Glass').selectOption('sky')
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'sky')
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toContain('gradient')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).backdropFilter)).toContain('blur')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'sky')
  for (const theme of ['ice', 'pearl', 'ocean', 'lilac', 'mint', 'peach', 'sunrise']) {
    await page.getByLabel('Glass').selectOption(theme)
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toContain('gradient')
  }
  await page.getByLabel('Glass').selectOption('off')
  await expect(page.locator('html')).not.toHaveAttribute('data-glass', /./)
})

test('a long paste becomes a text file attachment; a short one stays in the box', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  const paste = text => page.locator('#prompt').evaluate((n, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    // Firefox empties the data of a made-up paste, so it is put back.
    n.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }))
  }, text)
  await paste('short note')
  await expect(page.locator('#attachments .attachment')).toHaveCount(0)
  await paste('line of a long log\n'.repeat(400))
  await expect(page.locator('#attachments .attachment')).toHaveCount(1)
  await expect(page.locator('#attachments')).toContainText('Pasted text.txt')
  await page.fill('#prompt', 'What failed?')
  await page.keyboard.press('Enter')
  await expect.poll(() => backend.calls.chat.length).toBe(1)
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('[Attached file: Pasted text.txt]')
})

test('the chosen tone travels with online chats', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/settings/personalization')
  await page.getByLabel('Tone').selectOption('debate')
  await page.goto('/app#/online')
  await sendChat(page, 'Cats are better than dogs')
  expect(backend.calls.chat[0].messages[0].text).toContain('sharp debater')
})

test('slash commands: the list filters, Tab completes, /plan and /tone run, /compact summarises', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await page.locator('#prompt').pressSequentially('/pl')
  await expect(page.getByRole('listbox', { name: 'Commands' })).toBeVisible()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(page.locator('#prompt')).toHaveValue('/plan ')
  await page.locator('#prompt').pressSequentially('a trip to Goa')
  await page.keyboard.press('Enter')
  await expect.poll(() => backend.calls.chat.length).toBe(1)
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('numbered plan')
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('a trip to Goa')
  await expect(page.locator('#messages .msg.assistant .body table').last()).toBeVisible()
  await page.fill('#prompt', '/tone strict')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toContainText('Tone: strict.')
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.fill('#prompt', '/tone nonsense')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toContainText('Tones: friendly')
  await sendChat(page, 'second question')
  await expect(page.locator('#messages .msg.assistant .body table')).toHaveCount(2)
  await expect(page.locator('#send')).not.toHaveClass(/stop/)
  await expect(page.locator('#context')).toBeHidden() // only a nearly full chat says so
  await page.fill('#prompt', '/compact')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toContainText('Chat compacted')
  await sendChat(page, 'third question')
  await expect.poll(() => backend.calls.chat.at(-1).messages.at(-1).text).toContain('third question') // asked, not only shown
  const sent = backend.calls.chat.at(-1).messages
  expect(sent[0].text).toContain('Summary of our earlier conversation')
  expect(sent).toHaveLength(1)
})

test('a password can be set in Settings and used to sign in; a wrong one is refused', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/settings/security')
  await page.getByRole('button', { name: 'Set password' }).click()
  await page.getByLabel('New password').fill('short')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.locator('#notice')).toContainText('at least 10 characters')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByLabel('New password')).toHaveAttribute('type', 'password')
  await page.getByLabel('New password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.locator('#notice')).toContainText('Password saved')
  expect(backend.calls.password).toEqual(['correct horse battery'])
})

test('signing in with a password', async ({ page }) => {
  await mockBackend(page, { signedOut: true })
  await page.goto('/app')
  await page.getByRole('button', { name: 'Use a password instead' }).click()
  await page.fill('#email', 'tester@example.com')
  await page.fill('#password', 'wrong password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.locator('#notice')).toContainText('did not match')
  await page.fill('#password', 'correct horse battery')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.locator('#app')).toBeVisible()
})

test('disconnected devices can be cleared in one click', async ({ page }) => {
  const backend = await mockBackend(page)
  backend.devices.push({ id: 'old-1', name: 'Old laptop', platform: 'Linux', last_seen: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' })
  const deletes = []
  page.on('request', r => { if (r.method() === 'DELETE' && r.url().includes('ocade_app_devices')) deletes.push(decodeURIComponent(r.url())) })
  await open(page, '#/devices')
  await page.getByRole('button', { name: 'Remove 2 disconnected' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
  await expect.poll(() => deletes.join()).toContain('id=in.(ph-1,old-1)')
})

test('Hindi works fully without the network or an AI provider: the text ships with the app', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/functions/v1/ocade-app/translate', route => route.fulfill({ status: 503, json: { error: 'unavailable' } }))
  await open(page, '#/settings/language')
  await page.getByLabel('Interface language').selectOption('hi')
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.locator('#new-chat')).toContainText('नई चैट')
  await page.goto('/app#/code')
  await expect(page.locator('.mbar')).toContainText('फ़ाइल')
  await expect(page.locator('.mbar')).toContainText('सहायता')
})

test('the interface language changes the whole app, right to left for Arabic, and leaves chats alone', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Hello there')
  await page.goto('/app#/settings/language')
  await page.getByLabel('Interface language').selectOption('ar')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await expect(page.locator('#new-chat')).toContainText('ت New chat')
  expect(backend.calls.translate[0].lang).toBe('Arabic')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('#new-chat')).toContainText('ت New chat')
  await page.goto('/app#/online')
  await expect(page.locator('#history')).toContainText('Hello there')
  await expect(page.locator('#history')).not.toContainText('ت ')
  await page.fill('#prompt', '/lang english')
  await page.keyboard.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.locator('#new-chat')).toHaveText(/^New chat/)
})

test('@ picks the apps a Control task may use, and the permission mode travels with it', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/control')
  await option(page, 'How freely OCADE acts')
  await page.getByRole('menuitem', { name: /Ask first/ }).click()
  await expect(page.locator('#perm')).toContainText('Ask first')
  await page.locator('#prompt').pressSequentially('Total the budget @exc')
  await expect(page.getByRole('listbox', { name: 'Apps OCADE may use' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('.scope-chip')).toHaveText('@Microsoft Excel - budget.xlsx')
  await expect(page.locator('#prompt')).toHaveValue('Total the budget ')
  await page.locator('#prompt').pressSequentially('@chrome')
  await page.keyboard.press('Tab')
  await expect(page.locator('.scope-chip')).toHaveCount(2)
  await page.locator('.scope-chip').last().click() // removes Chrome again
  await expect(page.locator('.scope-chip')).toHaveCount(1)
  await page.locator('#prompt').press('Enter')
  await expect.poll(() => backend.tasks.length).toBe(1)
  expect(backend.tasks[0].permission).toBe('ask')
  expect(backend.tasks[0].scope).toEqual(['Microsoft Excel - budget.xlsx'])
  await expect(page.locator('.scope-chip')).toHaveCount(0)
})

test('an answer downloads as Markdown or Word, and a chat continues as a Control task', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Plan a budget sheet')
  const answer = page.locator('#messages .msg.assistant').last()
  await answer.hover()
  await answer.getByRole('button', { name: 'More actions' }).click()
  const md = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download as Markdown' }).click()
  expect((await md).suggestedFilename()).toBe('Plan-a-budget-sheet.md')
  await answer.hover()
  await answer.getByRole('button', { name: 'More actions' }).click()
  const word = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download as Word' }).click()
  const file = await word
  expect(file.suggestedFilename()).toBe('Plan-a-budget-sheet.docx')
  const bytes = await new Promise(r => file.createReadStream().then(s => { const parts = []; s.on('data', d => parts.push(d)); s.on('end', () => r(Buffer.concat(parts))) }))
  expect(bytes.subarray(0, 2).toString()).toBe('PK')
  expect(bytes.toString('latin1')).toContain('word/document.xml')
  await answer.hover()
  await answer.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Do this on my computer' }).click()
  await expect(page).toHaveURL(/#\/control/)
  await expect(page.locator('#prompt')).toHaveValue(/^Do this on my computer: Plan a budget sheet/)
})


test('Study: sources answer with citations, flashcards turn over, notes are kept', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/study')
  await page.locator('#page .composer input[type=file]').setInputFiles({ name: 'plants.txt', mimeType: 'text/plain', buffer: Buffer.from('Photosynthesis happens in chloroplasts and makes glucose and oxygen.') })
  await expect(page.getByRole('list', { name: 'Sources' })).toContainText('S1 · plants.txt')
  expect(backend.calls.chat).toHaveLength(0)
  await page.getByLabel('Ask your sources').fill('Where does photosynthesis happen?')
  await page.locator('#page .composer .send').click()
  await expect(page.locator('.study-answer')).toContainText('Chloroplasts hold chlorophyll [S1]')
  expect(backend.calls.chat[0].messages[0].text).toContain('[S1] plants.txt')
  await page.getByRole('button', { name: 'Save to notes' }).click()
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('Chloroplasts')
  await page.getByRole('button', { name: 'Flashcards' }).click()
  const card = page.getByRole('button', { name: 'Flashcard: press to turn' })
  await expect(card).toHaveText('What do plants make in photosynthesis?')
  await card.click()
  await expect(card).toHaveText('Glucose and oxygen [S1]')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(card).toHaveText('Where does it happen?')
  await page.reload()
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('Chloroplasts')
})

test('Content: a video opens locally, the AI editor cuts it, clips split and subtitles re-time', async ({ page, browserName }) => {
  const backend = await mockBackend(page)
  await open(page, '#/create')
  await page.getByLabel('Open a video').setInputFiles(fileURLToPath(new URL('./fixtures/clip.webm', import.meta.url)))
  const clips = page.getByRole('listbox', { name: 'Timeline clips' }).getByRole('option')
  await expect(clips).toHaveCount(1)
  await page.locator('.cc summary').click()
  await page.getByLabel('Subtitles', { exact: true }).fill('1\n00:00:00,100 --> 00:00:00,900\nHello there\n\n2\n00:00:01,600 --> 00:00:02,200\nThe joke\n')
  await page.getByLabel('Subtitles', { exact: true }).blur()
  await page.getByLabel('Edit instructions').fill('A short reel')
  await page.getByRole('button', { name: 'AI edit' }).click()
  await expect(clips).toHaveCount(2) // the third moment lies past the end and is dropped
  await expect(clips.first()).toContainText('Hook')
  expect(backend.calls.chat[0].messages[0].text).toContain('0.1-0.9: Hello there')
  const srt = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export subtitles' }).click()
  const file = await srt
  const text = await new Promise(r => file.createReadStream().then(s => { let t = ''; s.on('data', d => (t += d)); s.on('end', () => r(t)) }))
  expect(text).toContain('00:00:00,000 --> 00:00:00,700\nHello there')
  await clips.nth(1).click()
  await page.getByRole('button', { name: 'Delete clip' }).click()
  await expect(clips).toHaveCount(1)
  // WebKit's Linux build cannot play and record at once; Safari on a Mac can. There the app has to say so.
  const exportButton = page.getByRole('button', { name: 'Export video' })
  if (browserName === 'webkit' && process.platform === 'linux') {
    await exportButton.click()
    return expect(page.locator('#notice')).toContainText(/nothing was exported|cannot record/, { timeout: 30000 })
  }
  const exported = page.waitForEvent('download', { timeout: 20000 })
  await exportButton.click()
  expect((await exported).suggestedFilename()).toMatch(/^clip-edit\.(webm|mp4)$/)
})

test('voice barge-in: talking over OCADE stops its voice and starts the next turn', async ({ page }) => {
  await page.addInitScript(() => {
    let turn = 0
    window.__cancelled = 0
    window.__voice = window.speechSynthesis // held, or WebKit makes a new one without the stand-ins
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        const heard = ['Show me some formatting please', 'Wait, what about tables', ''][turn++] ?? ''
        setTimeout(() => { if (heard) this.onresult({ results: [[{ transcript: heard }]] }); this.onend() }, 80)
      }
      abort() {}
      stop() {}
    }
    let speaking = false
    Object.defineProperty(window.speechSynthesis, 'speaking', { get: () => speaking })
    window.speechSynthesis.speak = () => { speaking = true } // a long answer that never finishes by itself
    window.speechSynthesis.cancel = () => { speaking = false; window.__cancelled++ }
  })
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await option(page, 'Voice conversation')
  await expect.poll(() => backend.calls.chat.length).toBe(2)
  expect(backend.calls.chat[1].messages.at(-1).text).toBe('Wait, what about tables')
  expect(await page.evaluate(() => window.__cancelled)).toBeGreaterThan(0)
})

test('accessibility: every answer can be read aloud at a chosen speed', async ({ page }) => {
  await page.addInitScript(() => { window.__said = []; window.__voice = window.speechSynthesis; window.speechSynthesis.speak = u => window.__said.push([u.text, u.rate]) })
  await mockBackend(page)
  await open(page, '#/settings/accessibility')
  await page.getByLabel('Read every answer aloud').check()
  await page.getByLabel('Speaking speed').selectOption('1.25')
  await page.goto('/app#/online')
  await sendChat(page, 'Hello')
  await expect.poll(() => page.evaluate(() => window.__said.length)).toBe(1)
  expect(await page.evaluate(() => window.__said[0][1])).toBe(1.25)
})

test('every studio is one Ctrl+K away and its old address still opens it', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  for (const [name, hash] of [['Code', '#/code'], ['Image Studio', '#/studio'], ['Business', '#/business'], ['Study', '#/study'], ['Content', '#/create']]) {
    await page.keyboard.press('ControlOrMeta+K')
    await page.locator('#palette-input').fill(name)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(hash.replace('/', '\\/') + '$'))
    await expect(page.locator('#view-title')).toHaveText(name)
  }
})
test('usage is a percentage of the free plan, and there is nothing to buy', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/settings/usage')
  await expect(page.getByRole('progressbar', { name: 'Online chat and pictures used' })).toHaveAttribute('aria-valuenow', '25') // 7 of 28
  await expect(page.locator('#page')).not.toContainText('28 messages')
  await page.goto('/app#/settings/subscription')
  await expect(page.locator('#page .plan-card')).toHaveCount(1)
  await expect(page.locator('#page')).toContainText('Your plan')
  await expect(page.locator('#page')).not.toContainText(/Upgrade|\bPro\b|Contact us|\$/)
})
