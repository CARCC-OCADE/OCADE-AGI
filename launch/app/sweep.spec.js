import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'
test('no console errors on any page', async ({ page }) => {
  test.setTimeout(300_000)
  await mockBackend(page)
  const errors = []
  page.on('pageerror', e => errors.push('pageerror ' + page.url() + ' ' + e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push('console ' + page.url() + ' ' + m.text()) })
  for (const h of ['#/online', '#/control', '#/offline', '#/did-i', '#/trick', '#/library', '#/recipes', '#/files', '#/projects', '#/devices', '#/apps', '#/settings', '#/settings/appearance', '#/settings/language', '#/settings/keys', '#/code', '#/studio', '#/business', '#/study', '#/create', '#/admin']) {
    await page.goto('/app' + h); await page.waitForTimeout(1200)
  }
  const docs = (await page.request.get('/docs/')).ok() ? ['/docs/'] : [] // built apart from the site, so absent on a test computer
  for (const p of ['/', '/privacy', '/terms', ...docs]) { await page.goto(p); await page.waitForTimeout(800) }
  console.log(errors.join('\n'))
  // Test-only noise: the stub has no realtime socket, and /admin answers 404 to non-staff by design.
  expect(errors.filter(e => !/realtime\/v1\/websocket|#\/admin Failed to load resource/.test(e))).toEqual([])
})
