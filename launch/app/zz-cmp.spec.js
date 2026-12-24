import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'
const log = (...a) => console.log('CMP', ...a.map(x => typeof x === 'string' ? x : JSON.stringify(x)))
test.use({ viewport: { width: 1280, height: 800 }, baseURL: `http://127.0.0.1:${process.env.PORT}` })
test.setTimeout(120000)
const buttons = page => page.evaluate(() => { const vh = innerHeight, vw = innerWidth; const root = document.querySelector('#chat-view:not([hidden])') || document.querySelector('#page'); if (!root) return 0; return [...root.querySelectorAll('button,a.btn,select,[role=button],label.btn')].filter(n => { const r = n.getBoundingClientRect(); const s = getComputedStyle(n); if (!r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0') return false; if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return false; const t = document.elementFromPoint(Math.min(vw - 1, Math.max(0, r.x + r.width / 2)), Math.min(vh - 1, Math.max(0, r.y + r.height / 2))); return t && (n.contains(t) || t.contains(n)) }).length })
let weight = 0
const track = page => page.on('response', async r => { try { const h = r.headers()['content-length']; weight += h ? +h : (await r.body().catch(() => Buffer.alloc(0))).length } catch {} })

async function job(page, name, steps, fn, rightCheck) {
  const t = Date.now()
  await fn()
  const secs = ((Date.now() - t) / 1000).toFixed(1)
  const btns = await buttons(page)
  let right = 'n/a'
  if (rightCheck) { try { right = (await rightCheck()) ? 'right' : 'WRONG' } catch (e) { right = 'err ' + e.message.slice(0, 30) } }
  log(name, '| steps', steps, '| seconds', secs, '| buttons', btns, '| result', right)
}
const send = async (page, text) => { await page.fill('#prompt', text); await page.press('#prompt', 'Enter') }

test('OCADE weight + jobs', async ({ page }) => {
  track(page)
  const m = await mockBackend(page)
  const t0 = Date.now(); await page.goto('/app#/online'); await expect(page.locator('#app')).toBeVisible(); await page.waitForTimeout(1200)
  log('APP first load: weight KB', Math.round(weight / 1024), '| ready seconds', ((Date.now() - t0) / 1000).toFixed(1))

  await job(page, '1 Ask a question', 2, async () => { await send(page, 'What is a good weekly budget?'); await expect(page.locator('.msg.assistant .body')).toContainText('bold') }, async () => (await page.locator('.msg.assistant').first().textContent()).includes('one'))
  await job(page, '2 Follow-up in the same chat', 2, async () => { await send(page, 'And for a student?'); await expect(page.locator('.msg.assistant')).toHaveCount(2) })
  await job(page, '3 Search the web', 3, async () => { await page.locator('#web').click(); await send(page, 'Latest news'); await expect(page.locator('.msg.assistant .body').last()).toContainText('web') }, async () => (await page.locator('.sources').count()) > 0)
  await job(page, '4 Temporary (private) chat', 3, async () => { await page.locator('#temporary').click(); await page.waitForTimeout(200); await send(page, 'Secret plan'); await expect(page.locator('.msg.assistant')).toBeVisible() })
  await page.locator('#temporary').click()
  await job(page, '5 Attach a file and ask', 4, async () => { await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('my notes') }); await expect(page.locator('.attachment')).toBeVisible(); await send(page, 'Summarise this'); await expect(page.locator('.msg.user .files-row')).toBeVisible() })
  await job(page, '6 Make a web page', 3, async () => { await send(page, 'Make a page'); await page.getByRole('button', { name: 'Open in canvas' }).click(); await expect(page.frameLocator('.canvas-frame').locator('#hello')).toBeVisible() }, async () => await page.frameLocator('.canvas-frame').locator('#hello').isVisible())
  // Control jobs
  await page.evaluate(() => { location.hash = '#/control' }); await page.waitForTimeout(1500)
  await job(page, '7 Give the computer a task', 2, async () => { await send(page, 'Open Excel and tidy my budget'); await expect(page.locator('.task')).toBeVisible() }, async () => (m.calls.sent?.goal || '').includes('tidy'))
  await job(page, '8 Change instructions mid-task', 3, async () => { await page.getByRole('button', { name: 'Change instructions' }).click(); await page.fill('#ask-input', 'Also save a copy'); await page.click('#ask-ok'); await expect(page.locator('#notice')).toContainText(/adjust|sent/i) }, async () => !!m.calls.steer)
  await job(page, '9 Stop the task', 1, async () => { m.tasks[0].status = 'running'; await page.locator('.task').getByRole('button', { name: 'Stop' }).click(); await expect(page.locator('#notice')).toContainText('stopped') }, async () => m.tasks[0].status === 'cancelled')
  // Office jobs
  await page.evaluate(() => { location.hash = '#/business' }); await expect(page.locator('.office-home')).toBeVisible()
  await job(page, '10 Make a document', 2, async () => { await page.getByText('Blank document').click(); await expect(page.locator('[contenteditable=true]').first()).toBeVisible() })
  await page.evaluate(() => { location.hash = '#/business' }); await expect(page.locator('.office-home')).toBeVisible()
  await job(page, '11 Make a spreadsheet', 2, async () => { await page.getByText('Blank workbook').click(); await expect(page.locator('.sh-grid')).toBeVisible() })
  // Settings job
  await job(page, '12 Change language to Hindi', 4, async () => { await page.evaluate(() => { location.hash = '#/settings/language' }); await page.waitForTimeout(800); const sel = page.locator('#page select, #page [role=button]').first(); await page.evaluate(() => { const s = document.querySelector('#page'); }); await page.getByText(/हिन्दी|Hindi/).first().click().catch(() => {}); await page.waitForTimeout(800) }, async () => m.calls.translate.length > 0)
  log('TOTAL weight across all jobs KB', Math.round(weight / 1024))
})
