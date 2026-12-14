// The whole site, click by click, on a real runner against the live https://ocade.in: public pages and
// downloads, sign-in, online chat, pairing this runner's own OCADE Companion, PC control and Remote PC tasks
// carried out on this machine, phone setup, view switching, device removal and sign-out.
import { test, expect } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { signInLink } from './session.mjs'

// The offline spec uses accounts BASE and BASE + 1 after this one; this spec signs in account BASE.
const BASE = Number(process.env.CI_ACCOUNT_BASE || 1)
const PY = process.env.COMPANION_PYTHON || 'python'
const WORKSPACE = mkdtempSync(join(tmpdir(), 'ocade-site-'))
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

async function tab(page, name) {
  await page.locator(`[data-tab=${name}]`).click()
  await expect(page.locator('#' + name)).toBeVisible()
}

async function sendTask(page, panel, goal) {
  const form = page.locator(`#${panel} .task-form`)
  await expect(form.locator('select option')).toHaveCount(1, { timeout: 60000 })
  await form.locator('textarea').fill(goal)
  await form.locator('button').click()
  await expect(page.locator('#notice')).toContainText('Task sent')
  const task = page.locator(`#${panel} [data-tasks] li.task`).first()
  await expect(task).toContainText(goal.slice(0, 40))
  await expect(task.locator('.badge')).toHaveText(/Done|Failed/, { timeout: 8 * 60 * 1000 })
  await expect(task.locator('.badge')).toHaveText('Done')
}

test('signed in: chat, pair this computer, PC control, Remote PC, phone setup, views, sign-out', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept())
  await page.goto(await signInLink(BASE))
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 })
  const setup = page.locator('#setup-dialog')
  if (await setup.isVisible({ timeout: 10000 }).catch(() => false)) await setup.getByText('Not now').click()
  await expect(setup).toBeHidden()

  // Online chat, a fresh conversation, then New chat clears it.
  await tab(page, 'chat')
  await page.locator('#new-chat').click()
  await page.locator('#prompt').fill('Reply with exactly one word: pong')
  await page.locator('#prompt').press('Enter')
  const reply = page.locator('#messages .msg.assistant:not(.pending)')
  await expect(reply).toHaveCount(1, { timeout: 120000 })
  await expect(reply.locator('p')).toContainText(/pong/i)
  await page.locator('#new-chat').click()
  await expect(page.locator('#messages .msg')).toHaveCount(0)

  // Computers: clear devices left by an earlier run, then pair this runner's Companion with a fresh code.
  await tab(page, 'computers')
  const pcs = page.locator('#computers [data-devices=pc]')
  while (await pcs.getByRole('button', { name: 'Remove' }).count()) {
    const before = await pcs.getByRole('button', { name: 'Remove' }).count()
    await pcs.getByRole('button', { name: 'Remove' }).first().click()
    await expect(pcs.getByRole('button', { name: 'Remove' })).toHaveCount(before - 1, { timeout: 20000 })
  }
  await expect(pcs).toContainText('No computer paired yet.')
  await page.locator('#computers [data-pair]').click()
  await expect(page.locator('#pair-dialog')).toBeVisible()
  const code = (await page.locator('#pair-code').textContent()).trim()
  expect(code).toMatch(/^\w{6,}$/)
  const paired = spawnSync(...companion(['pair', code]), { encoding: 'utf8', timeout: 60000 })
  expect(paired.stdout + paired.stderr).toContain('paired')
  await page.locator('#pair-dialog button').click()
  await expect(page.locator('#pair-dialog')).toBeHidden()
  await expect(pcs.locator('li strong')).toHaveCount(1, { timeout: 30000 })

  const serve = spawn(...companion(['serve']), { stdio: 'inherit' })
  try {
    await expect(pcs).toContainText('online', { timeout: 60000 })

    // PC control: the task runs on this machine and its file appears in the Companion's workspace.
    await tab(page, 'tasks')
    await sendTask(page, 'tasks', 'Write a file named site-pc.txt containing the text hello from ocade.in, then finish.')
    expect(readFileSync(join(WORKSPACE, 'site-pc.txt'), 'utf8')).toMatch(/hello from ocade\.in/i)

    // Phone view: the phone menu, Remote PC driving the same computer, and phone setup.
    await tab(page, 'settings')
    await page.locator('[name=view][value=phone]').click({ noWaitAfter: true })
    await expect(page.locator('body')).toHaveAttribute('data-device', 'phone', { timeout: 30000 })
    for (const name of ['chat', 'offline', 'remote', 'phone', 'settings'])
      await expect(page.locator(`[data-tab=${name}]`)).toBeVisible()
    for (const name of ['computers', 'tasks']) await expect(page.locator(`[data-tab=${name}]`)).toBeHidden()

    await tab(page, 'remote')
    await sendTask(page, 'remote', 'Write a file named site-remote.txt containing the text remote from my phone, then finish.')
    expect(existsSync(join(WORKSPACE, 'site-remote.txt'))).toBe(true)

    await tab(page, 'phone')
    await page.locator('#phone summary', { hasText: 'Set up a phone' }).click()
    await expect(page.locator('#phone a[href="/download/android"]')).toBeVisible()
    await page.locator('#phone [data-pair]').click()
    await expect(page.locator('#pair-code')).toHaveText(/^\w{6,}$/)
    await page.locator('#pair-dialog button').click()
    // Account 1 is shared with the Android and iPhone jobs, so it may already list their phones.
    const phones = page.locator('#phone [data-devices=phone] li strong')
    if (await phones.count()) await expect(page.locator('#phone .task-form button')).toBeEnabled()
    else {
      await expect(page.locator('#phone [data-devices=phone]')).toContainText('No phone connected yet.')
      await expect(page.locator('#phone .task-form button')).toBeDisabled()
    }

    await tab(page, 'settings')
    await page.locator('[name=view][value=auto]').click({ noWaitAfter: true })
    await expect(page.locator('[data-tab=computers]')).toBeVisible({ timeout: 30000 })
  } finally {
    serve.kill()
  }

  // Remove the computer, then sign out.
  await tab(page, 'computers')
  await pcs.getByRole('button', { name: 'Remove' }).click()
  await expect(pcs).toContainText('No computer paired yet.', { timeout: 20000 })
  await tab(page, 'settings')
  await expect(page.locator('#accounts li')).not.toHaveCount(0)
  await page.locator('#sign-out').click()
  await expect(page).toHaveURL(/ocade\.in\/$/)
})
