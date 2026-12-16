// The web app against a stubbed Supabase (app/mock.js): chat, history management, OCADE Control, settings, files.
import { test, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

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
  await answer.getByRole('button', { name: 'Good response' }).click()
  await expect(answer.getByRole('button', { name: 'Remove good rating' })).toHaveAttribute('aria-pressed', 'true')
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
  await page.keyboard.press('Control+k')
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
  await page.getByRole('button', { name: 'Swarm' }).click()
  await page.fill('#prompt', 'Research and write a report')
  await page.keyboard.press('Enter')
  const lanes = page.locator('#messages .task .swarm li')
  await expect(lanes).toHaveCount(4)
  await expect(lanes.nth(0)).toContainText('Supervisor')
  await expect(lanes.nth(2)).toContainText('Worker 1Writing notes.txt')
  await expect(lanes.nth(3)).toHaveClass('fail')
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
  await page.locator('#model').click()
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

test('a connector is added from its preset and can be removed', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/apps')
  const github = page.locator('#page .rows > div', { hasText: 'GitHub' })
  await github.getByRole('button', { name: 'Add' }).click()
  await page.getByLabel('Access token').fill('ghp_test')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.locator('#notice')).toContainText('GitHub connected with 3 tools')
  expect(backend.connectors[0]).toMatchObject({ name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/' })
  await expect(page.getByRole('checkbox', { name: 'Use GitHub' })).toBeChecked()
  await page.locator('#page').getByRole('button', { name: 'Remove' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('checkbox', { name: 'Use GitHub' })).toHaveCount(0)
})

test('top bar frosts once a view scrolls', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/settings')
  const bar = page.locator('.topbar')
  await expect(bar).not.toHaveClass(/scrolled/)
  await page.locator('.page').evaluate(view => view.scrollBy(0, 200))
  await expect(bar).toHaveClass(/scrolled/)
  await page.locator('.page').evaluate(view => view.scrollTo(0, 0))
  await expect(bar).not.toHaveClass(/scrolled/)
})

test('Recipes match a described job, run with Swarm on, save, rate and share', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/recipes')
  await expect(page.locator('#view-title')).toHaveText('Recipes')
  await page.getByLabel('Find a recipe').fill('edit my youtube video into a reel')
  const first = page.locator('.recipe').first()
  await expect(first).toContainText('Cut a highlight reel')
  await expect(first).toContainText('Best match')
  await first.getByRole('button', { name: '4 of 5' }).click()
  await expect(page.locator('.recipe').first().getByRole('button', { name: '4 of 5' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Find a recipe').fill('')
  await page.getByLabel('Name').fill('Weekly sales summary')
  await page.getByLabel('Task').fill('Summarise sales.xlsx into a one-page report')
  await page.getByRole('button', { name: 'Save recipe' }).click()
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
  await page.getByRole('button', { name: 'Add to my recipes' }).click()
  await expect(page).toHaveURL(/#\/recipes$/)
  await expect(page.locator('.recipe').first()).toContainText('Friend recipe')
})
