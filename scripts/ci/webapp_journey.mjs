// Browser journey against a real OCADE gateway serving the Webapp: sign in with the one-use launch
// link, see the gateway connected, send a message, and find the conversation again after a reload.
// usage: node scripts/ci/webapp_journey.mjs <launch link> <screenshot dir>
// Run with apps/desktop's node_modules on NODE_PATH (@playwright/test comes from the Desktop workspace).
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(join(process.cwd(), 'apps/desktop/package.json'))
const { chromium, devices } = require('@playwright/test')

const [link, out] = process.argv.slice(2)
if (!link || !out) throw new Error('usage: node webapp_journey.mjs <launch link> <screenshot dir>')
mkdirSync(out, { recursive: true })

const PROMPT = `Journey check ${Date.now()}`
// CHROMIUM_PATH: a preinstalled Chromium when the workspace's Playwright has not downloaded its own.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(String(error)))

await page.goto(link)
// The launch link trades its ticket for a session and lands on the workspace.
await page.waitForURL((url) => !url.pathname.endsWith('/webapp/launch'), { timeout: 60_000 })
await page.getByText(/^connected$/i).first().waitFor({ timeout: 90_000 })
await page.screenshot({ path: join(out, 'connected.png') })

// A fresh OCADE home has no model provider, so first run offers provider setup; defer it.
const later = page.getByRole('button', { name: "I'll choose a provider later" })
await later.waitFor({ timeout: 30_000 }).then(() => later.click(), () => undefined)
await page.locator('.onboarding-v2').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined)

await page.getByRole('button', { name: /new chat/i }).first().click()
const composer = page.locator('[data-slot="composer-rich-input"]:visible').first()
await composer.waitFor({ timeout: 60_000 })
await composer.click()
await page.keyboard.type(PROMPT)
await page.keyboard.press('Enter')
await page.getByText(PROMPT).first().waitFor({ timeout: 60_000 })
await page.screenshot({ path: join(out, 'sent.png') })

// The gateway stored the conversation: it is listed again after a fresh load.
await page.reload()
await page.getByText(/^connected$/i).first().waitFor({ timeout: 90_000 })
await page.getByText(PROMPT).first().waitFor({ timeout: 60_000 })

// The same workspace on a phone.
const phone = await browser.newContext({ ...devices['Pixel 7'], storageState: await context.storageState() })
const mobile = await phone.newPage()
await mobile.goto(new URL(link).origin + '/')
await mobile.waitForLoadState('networkidle')
await mobile.screenshot({ path: join(out, 'mobile.png') })

await browser.close()
if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
console.log('webapp journey passed')
