// Phones: nothing in the app may be wider than the screen. A bar that scrolls inside itself (ribbon, tabs) is fine.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const VIEWS = ['online', 'offline', 'control', 'did-i', 'trick', 'library', 'files', 'projects', 'recipes', 'memory', 'devices', 'apps', 'code', 'studio', 'business', 'study', 'create', 'settings',
  ...['general', 'appearance', 'personalization', 'instructions', 'accessibility', 'language', 'notifications', 'shortcuts', 'memory', 'privacy', 'data', 'security', 'account',
    'profile', 'usage', 'subscription', 'keys', 'offline', 'storage', 'devices', 'apps', 'control', 'help', 'about'].map(s => 'settings/' + s)]

/** What is too wide right now: the document, or one of the panes that hold a view. */
const tooWide = page => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.page, .scroller, .composer, .madee, .office, .dialog[open]')]
  .filter(e => e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > 361))
  .map(e => `${e.tagName}.${e.className} ${e.scrollWidth} > ${e.clientWidth}`))

test('no app view scrolls sideways on a phone', async ({ page }, info) => {
  test.skip(info.project.use.viewport.width > 900, 'phone layout')
  await page.setViewportSize({ width: 360, height: 740 })
  await mockBackend(page)
  await page.goto('/app')
  await expect(page.locator('#app')).toBeVisible()
  for (const view of VIEWS) {
    await page.goto('/app#/' + view)
    await expect(page.locator(['online', 'offline', 'control'].includes(view) ? '#chat-view, .chat-view' : '#page').first()).toBeVisible()
    if (view === 'code') await expect(page.locator('.madee .cm-editor').first()).toBeVisible({ timeout: 30000 })
    await expect.poll(() => tooWide(page), { message: view }).toEqual([])
  }
  // Long names: the page may not grow with its content, and a picked file can be reached by touch.
  await page.goto('/app#/files')
  await page.locator('#page input[type=file]').setInputFiles({ name: 'a-rather-long-file-name-'.repeat(4) + '.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await page.locator('.pick').click()
  await expect(page.locator('.selection-bar')).toBeVisible()
  await expect.poll(() => tooWide(page), { message: 'files, one selected' }).toEqual([])
  for (const [kind, ready] of [['sheet', '.sh-grid'], ['doc', '.doc-scroll'], ['deck', '.sl-stage-wrap']]) {
    await page.goto('/app#/library')
    await page.goto('/app#/business')
    await page.locator('.office-template.k-' + kind).first().click()
    await expect(page.locator(ready)).toBeVisible()
    await expect.poll(() => tooWide(page), { message: kind }).toEqual([])
  }
})
