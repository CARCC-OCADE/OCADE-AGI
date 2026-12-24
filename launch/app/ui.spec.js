// The shared parts of every section (ui.js): few buttons, everything reachable by mouse, touch and keyboard.
import { test, expect } from '@playwright/test'
import { mockBackend, USER, useTool } from './mock.js'

const chat = page => page.addInitScript(id => {
  const now = Date.now()
  localStorage.setItem(`ocade.v2.${id}.convos`, JSON.stringify([{ id: 'one', mode: 'online', title: 'Launch plan', created: now, updated: now, messages: [{ id: 'm', role: 'user', text: 'Hi', at: now }] }]))
}, USER.id)

test('a section shows two actions, More holds the rest and works from the keyboard', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/study')
  const bar = page.locator('.act')
  await expect(bar.getByRole('button').filter({ visible: true })).toHaveText(['Paste text', 'Research the web']) // nothing to quiz yet
  await page.locator('.prompt-box input[type=file]').setInputFiles({ name: 'leaves.txt', mimeType: 'text/plain', buffer: Buffer.from('Chlorophyll is green.') })
  await expect(bar.getByRole('button')).toHaveText(['Quiz me', 'Flashcards', ''])
  await bar.getByRole('button', { name: 'More actions' }).press('Enter')
  const items = page.getByRole('menuitem')
  await expect(items).toHaveText(['Summarise', 'Study guide', 'Paste text', 'Research the web'])
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(items.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toContainText('Type what to research first.')
  await expect(page.getByLabel('Ask your sources')).toBeFocused()
})

test('the message box of a section sends with Enter, keeps a failed question and never widens a 375 px phone', async ({ page }) => {
  await mockBackend(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/app#/study')
  const box = page.getByLabel('Ask your sources')
  await expect(page.locator('.prompt-box .send')).toBeDisabled()
  await box.fill('Why are leaves green?')
  await expect(page.locator('.prompt-box .send')).toBeEnabled()
  await box.press('Enter')
  await expect(page.locator('#notice')).toContainText('Add a source first')
  await expect(box).toHaveValue('Why are leaves green?')
  await page.locator('.prompt-box input[type=file]').setInputFiles({ name: 'leaves.txt', mimeType: 'text/plain', buffer: Buffer.from('Chlorophyll is green.') })
  await expect(page.getByRole('list', { name: 'Sources' })).toContainText('leaves.txt')
  await box.press('Enter')
  await expect(page.locator('.study-answer .answer')).toBeVisible()
  await expect(box).toHaveValue('')
  expect(await page.evaluate(() => document.querySelector('.page').scrollWidth - document.querySelector('.page').clientWidth)).toBeLessThanOrEqual(1)
})

test('a chat in the side bar opens its menu with a right click or a long press', async ({ page }, info) => {
  await mockBackend(page)
  await chat(page)
  await page.goto('/app#/online')
  const phone = info.project.name.endsWith('mobile')
  if (phone) await page.getByRole('button', { name: 'Open sidebar' }).click()
  const row = page.locator('.convo').first()
  await row.scrollIntoViewIfNeeded()
  if (phone) {
    const { x, y } = await row.boundingBox()
    await row.evaluate((n, at) => n.dispatchEvent(Object.assign(new Event('touchstart', { bubbles: true }), { touches: [{ clientX: at[0], clientY: at[1] }] })), [x + 30, y + 10])
  } else await row.click({ button: 'right' })
  await expect(page.locator('#menu')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Rename/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#menu')).toBeHidden()
})

test('the folded side bar keeps its icons and names them', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'a phone has a drawer')
  await mockBackend(page)
  await page.goto('/app#/library')
  await page.getByRole('button', { name: 'Close sidebar' }).click()
  await expect(page.locator('[data-nav=control]')).toHaveAttribute('title', 'OCADE Control')
  await expect.poll(async () => (await page.locator('.sidebar').boundingBox()).width).toBeLessThan(60)
  await expect(page.getByRole('button', { name: /sidebar$/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Workspace' }).click()
  await page.getByRole('menuitem', { name: 'Files' }).click()
  await expect(page.locator('#view-title')).toHaveText('Files')
})

test('the plus of the message box shows the rarer tools, and what is on stays in sight', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/online')
  await expect(page.locator('#web')).toBeHidden()
  await expect(page.locator('#composer').getByRole('button').filter({ visible: true })).toHaveCount((await page.locator('#mic').isVisible()) ? 5 : 4) // attach, model, plus, (voice), send
  await useTool(page, 'Search the web')
  await expect(page.locator('#web')).toBeVisible()
  await expect(page.locator('#temporary')).toBeHidden()
  // The same list by keyboard, and in the command palette.
  await page.locator('#prompt').press('ControlOrMeta+.')
  await expect(page.getByRole('menuitem', { name: 'Search the web' })).toBeFocused()
  await expect(page.getByRole('menuitem', { name: 'Search the web' })).toContainText('On.')
  await page.keyboard.press('Enter')
  await expect(page.locator('#web')).toBeHidden()
  await page.keyboard.press('ControlOrMeta+K')
  await page.locator('#palette-input').fill('temporary')
  await page.keyboard.press('Enter')
  await expect(page.locator('#temporary')).toBeVisible()
})
