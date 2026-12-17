// Business: OCADE Office (Sheets, Docs, Slides) and the audit desk and PDF tools, against the stubbed backend.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const errors = page => { const list = []; page.on('pageerror', e => list.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon|WebSocket/.test(m.text())) list.push(m.text()) }); return list }
const openOffice = async page => { await page.goto('/app#/business'); await expect(page.locator('.office-home')).toBeVisible() }

test('smoke: each Office editor opens without errors', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Monthly budget' }).click()
  await expect(page.locator('.sh-grid')).toBeVisible()
  await page.screenshot({ path: '/tmp/claude-0/s/175368777840/scratchpad/office/sheet.png' })
  await page.getByRole('button', { name: '← Office' }).click()
  await page.getByRole('button', { name: 'Report' }).click()
  await expect(page.locator('.doc-page'), errs.join('\n')).toBeVisible()
  await page.screenshot({ path: '/tmp/claude-0/s/175368777840/scratchpad/office/doc.png' })
  await page.getByRole('button', { name: '← Office' }).click()
  await page.getByRole('button', { name: 'Pitch deck' }).click()
  await expect(page.locator('.sl-stage')).toBeVisible()
  await page.screenshot({ path: '/tmp/claude-0/s/175368777840/scratchpad/office/deck.png' })
  expect(errs).toEqual([])
})
