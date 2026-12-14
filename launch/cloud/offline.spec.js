// The real offline promise, on a real runner: set up once, go offline, reload ocade.in, chat with text
// and an image; a second account in the same browser reuses the model without downloading it again.
import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { signInLink, redPng } from './session.mjs'

// Each matrix row has its own pair of accounts, so parallel runners never replace each other's sign-in link.
const BASE = Number(process.env.CI_ACCOUNT_BASE || 1)
const NEEDS_INTERNET = ['chat', 'computers', 'tasks']

// Sending reads the image first, so wait for this turn's own reply bubble, not the previous answer.
async function answer(page, turn) {
  await expect(page.locator('#offline-thread .msg.assistant')).toHaveCount(turn, { timeout: 60000 })
  const last = page.locator('#offline-thread .msg.assistant').nth(turn - 1)
  await expect(last).not.toHaveClass(/pending/, { timeout: 10 * 60 * 1000 })
  return (await last.locator('p').textContent()).trim()
}

// A persistent profile, like a person's own browser: Safari refuses on-device storage to throwaway
// (private-window) sessions, which is what a default test context is.
test('offline mode: set up once, works in airplane mode, shared across accounts', async ({ playwright }, info) => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = info.project.use
  const context = await playwright[info.project.use.browserName].launchPersistentContext(mkdtempSync(join(tmpdir(), 'ocade-profile-')), {
    viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: 'https://ocade.in'
  })
  const page = context.pages()[0] || (await context.newPage())
  const modelRequests = []
  page.on('console', m => m.type() === 'error' && console.log('browser:', m.text()))
  page.on('pageerror', e => console.log('page error:', e.message))
  page.on('request', r => r.url().includes('/offline/model/') && modelRequests.push(r.url()))

  await page.goto(await signInLink(BASE))
  const dialog = page.locator('#setup-dialog')
  await expect(dialog).toBeVisible({ timeout: 60000 })
  const started = Date.now()
  await dialog.getByRole('button', { name: 'Set up offline mode' }).click()
  // A failed setup shows its reason in the notice; fail with that reason instead of waiting out the timeout.
  const notice = page.locator('#notice', { hasText: 'Offline setup stopped' })
  await expect(page.locator('#offline-badge').filter({ hasText: 'Ready' }).or(notice)).toBeVisible({ timeout: 20 * 60 * 1000 })
  if (await notice.isVisible()) throw new Error(await notice.textContent())
  const metrics = await page.evaluate(() => globalThis.__ocadeMetrics)
  console.log(info.project.name, 'setup seconds', ((Date.now() - started) / 1000).toFixed(1), JSON.stringify(metrics))
  expect(modelRequests.length).toBeGreaterThan(0)

  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#offline')).toBeVisible({ timeout: 60000 })
  for (const tab of NEEDS_INTERNET) {
    await page.locator(`[data-tab=${tab}]`).click()
    await expect(page.locator('#net-gate')).toBeVisible()
  }
  await page.locator('#net-gate [data-goto=offline]').click()
  await expect(page.locator('#net-gate')).toBeHidden()

  await page.locator('#offline-prompt').fill('Reply with one short sentence: what is 2 + 2?')
  await page.locator('#offline-prompt').press('Enter')
  const text = await answer(page, 1)
  console.log('text answer:', text)
  expect(text.length).toBeGreaterThan(0)

  await page.locator('#offline-image').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: await redPng() })
  await page.locator('#offline-prompt').fill('What colour is this image? Answer with one word.')
  await page.locator('#offline-prompt').press('Enter')
  const colour = await answer(page, 2)
  console.log('image answer:', colour)
  expect(colour).toMatch(/red/i)

  await context.setOffline(false)
  await page.locator('[data-tab=settings]').click()
  await page.locator('#sign-out').click()
  const before = modelRequests.length
  await page.goto(await signInLink(BASE + 1))
  await page.locator('[data-tab=offline]').click()
  await expect(page.locator('#offline-badge')).toHaveText(/Ready/, { timeout: 60000 })
  await expect(page.locator('#offline-thread .msg')).toHaveCount(0)
  expect(modelRequests.length).toBe(before)
  await context.close()
})
