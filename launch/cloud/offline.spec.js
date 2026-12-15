// The whole offline journey on a real runner, in a persistent browser profile like a person's own browser:
// an interrupted setup resumes where it stopped; a site update does not download the model again; the
// browser is closed and reopened in airplane mode and ocade.in opens straight into offline chat; text and
// image chat work offline while every internet feature says "No internet connection"; a second account
// reuses the model; removal really frees the storage and setting up again downloads it once more.
import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { signInLink, redPng } from './session.mjs'

// Each matrix row has its own pair of accounts, so parallel runners never replace each other's sign-in link.
const BASE = Number(process.env.CI_ACCOUNT_BASE || 1)
const PROFILE = mkdtempSync(join(tmpdir(), 'ocade-profile-'))
const modelRequests = []

async function open(playwright, info, offline = false) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = info.project.use
  // Safari refuses on-device storage to throwaway (private-window) sessions, so this is a real profile.
  const context = await playwright[info.project.use.browserName].launchPersistentContext(PROFILE, {
    viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: 'https://ocade.in', offline
  })
  const page = context.pages()[0] || (await context.newPage())
  page.on('console', m => m.type() === 'error' && console.log('browser:', m.text()))
  page.on('pageerror', e => console.log('page error:', e.message))
  page.on('dialog', d => d.accept())
  context.on('request', r => r.url().includes('/offline/model/') && modelRequests.push(r.url()))
  return { context, page }
}

// Sending reads the image first, so wait for this turn's own reply bubble, not the previous answer.
async function answer(page, turn) {
  await expect(page.locator('#offline-thread .msg.assistant')).toHaveCount(turn, { timeout: 60000 })
  const last = page.locator('#offline-thread .msg.assistant').nth(turn - 1)
  await expect(last).not.toHaveClass(/pending/, { timeout: 10 * 60 * 1000 })
  return (await last.locator('p').textContent()).trim()
}

// A failed setup shows its reason in the notice; fail with that reason instead of waiting out the timeout.
async function untilReady(page) {
  const notice = page.locator('#notice', { hasText: 'Offline setup stopped' })
  await expect(page.locator('#offline-badge').filter({ hasText: 'Ready' }).or(notice)).toBeVisible({ timeout: 20 * 60 * 1000 })
  if (await notice.isVisible()) throw new Error(await notice.textContent())
}

const hasModelStorage = page =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    for await (const name of root.keys()) if (name === 'ocade-models') return true
    return false
  })

test('offline journey: setup, resume, update, airplane restart, chat, accounts, removal', async ({ playwright, request }, info) => {
  const manifest = JSON.parse((await (await request.get('https://ocade.in/offline/manifest')).json()).body)
  const totalChunks = manifest.files.reduce((n, f) => n + f.chunks.length, 0)

  // 1. Setup starts from the sign-in offer and is interrupted by a reload part-way through.
  let { context, page } = await open(playwright, info)
  await page.goto(await signInLink(BASE))
  await expect(page.locator('#setup-dialog')).toBeVisible({ timeout: 60000 })
  // A fast runner can fetch the whole model in seconds: slow each range so the reload really interrupts it.
  const slow = route => setTimeout(() => route.continue().catch(() => {}), 5000)
  await context.route('**/offline/model/**', slow)
  await page.locator('#setup-dialog').getByRole('button', { name: 'Set up offline mode' }).click()
  await expect.poll(() => modelRequests.length, { timeout: 5 * 60 * 1000 }).toBeGreaterThanOrEqual(8)
  await page.waitForTimeout(2000)
  await page.reload()
  await context.unroute('**/offline/model/**', slow)
  await page.locator('[data-tab=offline]').click()
  await expect(page.locator('#offline-badge')).toHaveText('Not set up')

  // 2. Setting up again continues where it stopped: fewer ranges than a whole download.
  const beforeResume = modelRequests.length
  await page.locator('#offline-install').click()
  await untilReady(page)
  const resumed = modelRequests.length - beforeResume
  console.log(info.project.name, 'ranges', totalChunks, 'resumed with', resumed, JSON.stringify(await page.evaluate(() => globalThis.__ocadeMetrics)))
  expect(resumed).toBeGreaterThan(0)
  expect(resumed).toBeLessThan(totalChunks)

  // 3. A site update (a new release's app shell, a new service worker) never downloads the model again.
  const beforeUpdate = modelRequests.length
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
    for (const k of await caches.keys()) if (k.startsWith('ocade-shell-')) await caches.delete(k)
  })
  await page.reload()
  await page.locator('[data-tab=offline]').click()
  await expect(page.locator('#offline-badge')).toHaveText(/Ready/, { timeout: 60000 })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.evaluate(() => navigator.serviceWorker.ready)
  expect(modelRequests.length).toBe(beforeUpdate)

  // 4. Close the browser completely, then reopen it in airplane mode and type ocade.in.
  await context.close()
  ;({ context, page } = await open(playwright, info, true))
  await page.goto('/')
  await expect(page.locator('#offline')).toBeVisible({ timeout: 60000 })
  await expect(page.locator('#offline-badge')).toHaveText(/Ready/)
  await expect(page.locator('#net')).toHaveText('No internet connection')
  await page.goto('/app')
  await expect(page.locator('#offline')).toBeVisible({ timeout: 60000 })

  // 5. Every internet feature says so instead of breaking or loading forever.
  const tabs = await page.locator('[data-tab]').evaluateAll(list =>
    list.filter(t => !t.hidden && document.getElementById(t.dataset.tab).hasAttribute('data-online')).map(t => t.dataset.tab))
  expect(tabs.length).toBeGreaterThan(0)
  for (const tab of tabs) {
    await page.locator(`[data-tab=${tab}]`).click()
    await expect(page.locator('#net-gate')).toBeVisible()
    await expect(page.locator('#net-gate')).toContainText('No internet connection')
  }
  await page.locator('#net-gate [data-goto=offline]').click()
  await expect(page.locator('#net-gate')).toBeHidden()

  // 6. Offline text chat keeps answering (no limit) and understands images.
  const questions = ['What is 2 + 2?', 'Name a primary colour.', 'What is the capital of France?', 'Say hello in Spanish.', 'What is 10 minus 3?']
  for (const [i, q] of questions.entries()) {
    await page.locator('#offline-prompt').fill('Answer in one short sentence. ' + q)
    await page.locator('#offline-prompt').press('Enter')
    const text = await answer(page, i + 1)
    console.log('offline answer', i + 1, text)
    expect(text.length).toBeGreaterThan(0)
  }
  await page.locator('#offline-image').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: await redPng() })
  await page.locator('#offline-prompt').fill('What colour is this image? Answer with one word.')
  await page.locator('#offline-prompt').press('Enter')
  const colour = await answer(page, questions.length + 1)
  console.log('image answer:', colour)
  expect(colour).toMatch(/red/i)
  expect(modelRequests.length).toBe(beforeUpdate)

  // 7. Back online, another account in the same browser uses the same model with no download.
  await context.setOffline(false)
  await page.locator('[data-tab=settings]').click()
  await page.locator('#sign-out').click()
  await page.goto(await signInLink(BASE + 1))
  await page.locator('[data-tab=offline]').click()
  await expect(page.locator('#offline-badge')).toHaveText(/Ready/, { timeout: 60000 })
  await expect(page.locator('#offline-thread .msg')).toHaveCount(0)
  expect(modelRequests.length).toBe(beforeUpdate)

  // 8. Removal from Settings frees the storage; setting up again downloads the whole model once more.
  await page.locator('[data-tab=settings]').click()
  await page.locator('#settings-remove').click()
  await expect(page.locator('#settings-install')).toBeVisible()
  expect(await hasModelStorage(page)).toBe(false)
  await page.locator('[data-tab=offline]').click()
  await expect(page.locator('#offline-badge')).toHaveText('Not set up')
  const beforeReinstall = modelRequests.length
  // A fresh page, as after coming back later: a phone browser cannot hold the old engine and a new download at once.
  await page.reload()
  await page.locator('[data-tab=settings]').click()
  await page.locator('#settings-install').click()
  await untilReady(page)
  expect(await hasModelStorage(page)).toBe(true)
  expect(modelRequests.length - beforeReinstall).toBeGreaterThanOrEqual(totalChunks)
  await context.close()
})
