// The whole site, click by click, on a real runner against the live https://ocade.in: public pages and
// downloads, sign-in, online chat, connecting this runner's own OCADE Companion, OCADE Control tasks carried out
// on this machine from the computer and the phone layout, phone setup, device removal and sign-out.
import { test, expect } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onboard, signInLink } from './session.mjs'

// The offline spec uses accounts BASE and BASE + 1 after this one; this spec signs in account BASE.
const BASE = Number(process.env.CI_ACCOUNT_BASE || 1)
const PY = process.env.COMPANION_PYTHON || 'python'
const WORKSPACE = mkdtempSync(join(tmpdir(), 'ocade-site-'))
// `connect` goes on as the tray app; this test starts `serve` itself instead.
const NO_TRAY = 'import sys; from ocade_companion import __main__ as m; m.tray = lambda *a: 0; sys.exit(m.main())'
const companion = args => [PY, ['-m', 'ocade_companion', '--workspace', WORKSPACE, ...args]]

test('public pages and downloads', async ({ page, request }) => {
  const home = await page.goto('/')
  expect(home.status()).toBe(200)
  await page.locator('a[href="/privacy"]').first().click()
  await expect(page).toHaveURL(/\/privacy$/)
  for (const path of ['/docs/', '/manifest.webmanifest', '/sw.js', '/offline/manifest'])
    expect((await request.get(path)).status(), path).toBe(200)
  for (const os of ['windows', 'macos', 'android']) {
    const reply = await request.get('/download/' + os, { maxRedirects: 0 })
    expect(reply.status(), os).toBeGreaterThanOrEqual(300)
    expect(reply.headers().location, os).toContain('github.com')
  }
  await page.goto('/app')
  await expect(page.locator('#login')).toBeVisible()
  await expect(page.locator('#google')).toBeVisible()
  await expect(page.locator('#email')).toBeVisible()
})

// A sign-in link is honoured only in the browser that asked for it within the hour (app.js start()); this
// runner is the one that asked, through ci-session, so it marks the request the way the email form does.
async function signIn(page, account) {
  const link = await signInLink(account)
  await page.goto('/app')
  await page.evaluate(() => localStorage.setItem('ocade.pendingOtp', String(Date.now())))
  await page.goto(link)
  await onboard(page)
}

// The sidebar link for a view; on a narrow screen the sidebar is a drawer behind 'Open sidebar'.
async function go(page, name) {
  const open = page.getByRole('button', { name: 'Open sidebar' })
  if (await open.isVisible()) await open.click()
  await page.locator(`[data-nav=${name}]`).click()
  await expect(page).toHaveURL(new RegExp(`#/${name}`))
}

// OCADE Control: choose the device, describe the task, press Enter, and wait for the task card to finish.
async function sendTask(page, deviceName, goal) {
  await go(page, 'control')
  const option = page.locator('#device option', { hasText: deviceName })
  await expect(option).toHaveCount(1, { timeout: 60000 })
  await page.locator('#device').selectOption(await option.getAttribute('value'))
  await page.locator('#prompt').fill(goal)
  await page.locator('#prompt').press('Enter')
  await expect(page.locator('#messages .msg.user').last()).toContainText(goal.slice(0, 40))
  const task = page.locator('#messages .task').last()
  await expect(task).toHaveAttribute('data-status', /done|failed|cancelled/, { timeout: 8 * 60 * 1000 })
  await expect(task).toHaveAttribute('data-status', 'done')
}

async function removeAll(page, scope) {
  // Wait for the list itself: before the devices load, both buttons are absent and the loop would end early.
  await expect(scope).toContainText(/Remove|No computer connected|No phone connected/, { timeout: 30000 })
  // Earlier runs leave many disconnected runners: clear them in one go first.
  const bulk = page.getByRole('button', { name: /^Remove \d+ disconnected$/ })
  if (await bulk.count()) {
    await bulk.click()
    await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
    await expect(bulk).toHaveCount(0, { timeout: 30000 })
  }
  const remove = scope.getByRole('button', { name: 'Remove' })
  while (await remove.count()) {
    const before = await remove.count()
    await remove.first().click()
    await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
    await expect(remove).toHaveCount(before - 1, { timeout: 20000 })
  }
}

test('signed in: chat, connect this computer, OCADE Control, phone layout and setup, sign-out', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept())
  await signIn(page, BASE)
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 })
  const setup = page.locator('#setup-dialog')
  if (await setup.isVisible({ timeout: 10000 }).catch(() => false)) await setup.getByRole('button', { name: 'Not now' }).click()
  await expect(setup).toBeHidden()

  // Online chat, a fresh conversation, then New chat clears it.
  await go(page, 'online')
  await page.locator('#new-chat').click()
  await page.locator('#prompt').fill('Reply with exactly one word: pong')
  await page.locator('#prompt').press('Enter')
  const reply = page.locator('#messages .msg.assistant')
  await expect(reply).toHaveCount(1, { timeout: 120000 })
  await expect(reply.locator('.live-line')).toHaveCount(0, { timeout: 120000 })
  await expect(reply).not.toHaveClass(/error/)
  await expect(reply.locator('.body')).toContainText(/pong/i)
  await page.locator('#new-chat').click()
  await expect(page.locator('#messages .msg')).toHaveCount(0)

  // Devices: clear computers left by an earlier run, then connect this runner's Companion with the link this signed-in page gives it.
  await go(page, 'devices')
  const pcs = page.locator('[data-devices=pc]')
  await removeAll(page, pcs)
  await expect(pcs).toContainText('No computer connected', { timeout: 30000 })
  await page.getByRole('button', { name: 'Connect a device' }).click()
  const open = page.locator('#open-companion')
  await expect(open).toHaveAttribute('href', /^ocade:\/\/connect\?c=/, { timeout: 15000 })
  const joined = spawnSync(PY, ['-c', NO_TRAY, 'connect', await open.getAttribute('href')], { encoding: 'utf8', timeout: 60000 })
  expect(joined.stdout + joined.stderr).toContain('connected')
  // The dialog closes by itself once the new computer shows up.
  await expect(page.locator('#connect-dialog')).toBeHidden({ timeout: 20000 })
  await expect(pcs.getByRole('button', { name: 'Remove' })).toHaveCount(1, { timeout: 30000 })
  const pcName = (await pcs.locator('.rows .grow > span').first().textContent()).trim()

  const serve = spawn(...companion(['serve']), { stdio: 'inherit' })
  try {
    // Case-sensitive: "Not connected" does not match.
    await expect(pcs).toContainText('Connected', { timeout: 60000 })

    // OCADE Control: the task runs on this machine and its file appears in the Companion's workspace.
    await sendTask(page, pcName, 'Write a file named site-pc.txt containing the text hello from ocade.in, then finish.')
    expect(readFileSync(join(WORKSPACE, 'site-pc.txt'), 'utf8')).toMatch(/hello from ocade\.in/i)

    // Phone layout: the same OCADE Control drives the same computer, and a phone can be set up.
    await page.goto('/app#/settings/general')
    await page.locator('#g-view').selectOption('phone')
    await expect(page.locator('body')).toHaveAttribute('data-device', 'phone', { timeout: 30000 })
    await expect(page.locator('#app')).toBeVisible({ timeout: 60000 })
    for (const name of ['online', 'offline', 'control', 'devices', 'settings']) await expect(page.locator(`[data-nav=${name}]`)).toHaveCount(1)

    await sendTask(page, pcName, 'Write a file named site-remote.txt containing the text remote from my phone, then finish.')
    expect(existsSync(join(WORKSPACE, 'site-remote.txt'))).toBe(true)

    await go(page, 'devices')
    await expect(page.locator('#page a[href="/download/android"]')).toBeVisible()
    await page.getByRole('button', { name: 'Connect a device' }).click()
    await page.locator('[data-action=other-device]').click()
    await expect(page.locator('#connect-dialog')).toContainText('Signing in is the connection')
    await page.keyboard.press('Escape')
    // Account 1 is shared with the Android and iPhone jobs, so it may already list their phones.
    const phones = page.locator('[data-devices=phone]')
    const phoneNames = await phones.locator('.rows .grow > span').allTextContents()
    if (phoneNames.length) {
      await go(page, 'control')
      await expect(page.locator('#device option', { hasText: phoneNames[0].trim() })).toHaveCount(1)
    } else await expect(phones).toContainText('No phone connected')

    await page.goto('/app#/settings/general')
    await page.locator('#g-view').selectOption('auto')
    await expect(page.locator('body')).toHaveAttribute('data-device', 'pc', { timeout: 30000 })
    await expect(page.locator('[data-nav=control]')).toBeVisible({ timeout: 30000 })
  } finally {
    serve.kill()
  }

  // Remove the computer, check the account list, then sign out.
  await go(page, 'devices')
  await removeAll(page, pcs)
  await expect(pcs).toContainText('No computer connected', { timeout: 20000 })
  await page.goto('/app#/settings/account')
  await expect(page.locator('#page').getByText('In use')).toBeVisible()
  await page.locator('#profile').click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Sign out and remove data' }).click()
  await expect(page).toHaveURL(/ocade\.in\/$/)
})
