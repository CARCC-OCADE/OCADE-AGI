// The card of a finished picture, video, document, sheet or deck (made.js), and the same card while it is being made.
// The chat does not make these yet, so the real file is put into the open app with a small stand-in for its context.
import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { mockBackend } from './mock.js'

let code
test.beforeAll(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('./made.js', import.meta.url))], bundle: true, write: false, format: 'iife', globalName: 'made', target: 'es2022' })
  code = out.outputFiles[0].text + ';globalThis.made = made'
})
const PICTURE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#7aa2d6"/><circle cx="470" cy="130" r="60" fill="#ffd36b"/><path d="M0 480 220 220l140 150 90-90 190 200z" fill="#35577d"/></svg>')

async function open(page) {
  await mockBackend(page)
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
  await page.evaluate(code)
  await page.evaluate(() => {
    const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
    const menu = document.querySelector('#menu')
    globalThis.log = []
    globalThis.ctx = { el, say: text => log.push('say ' + text),
      iconButton: (name, label, onclick, extra) => el('button', { type: 'button', className: 'icon-btn', ariaLabel: label, textContent: '…', onclick, ...extra }),
      openMenu: (anchor, items) => { menu.replaceChildren(...items.map(i => { const b = el('button', { type: 'button', textContent: i.text, onclick: () => { menu.hidden = true; i.run() } }); b.role = 'menuitem'; return b })); menu.style.cssText = 'left:8px;top:8px'; menu.hidden = false; menu.firstChild.focus() } }
    globalThis.put = (...nodes) => { document.querySelector('#empty').replaceChildren(); document.querySelector('#messages').replaceChildren(...nodes.map(n => { const m = el('article', { className: 'msg assistant' }, el('div', { className: 'body' }, n)); return m })) }
  })
}
const card = page => page.locator('.made')

test('a finished picture: large, one main button, and the rest in one menu by button and right-click', async ({ page }) => {
  await open(page)
  await page.evaluate(src => put(made.resultCard(ctx, { kind: 'picture', title: 'Mountains at noon', note: 'Picture, 640 by 480', preview: src, ratio: 4 / 3,
    open: () => log.push('open'), download: () => new Promise(done => { log.push('download'); globalThis.finish = done }),
    actions: [{ text: 'Change it', run: () => log.push('change') }, { text: 'Delete', danger: true, run: () => log.push('delete') }] })), PICTURE)
  await expect(card(page).getByRole('img', { name: 'Mountains at noon' })).toBeVisible()
  await expect(card(page).locator('.btn')).toHaveText(['Download'])
  const save = card(page).getByRole('button', { name: 'Download' })
  await save.click()
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(save).toBeDisabled() // a second press does not download twice
  await page.evaluate(() => finish())
  await expect(save).toBeEnabled()
  await card(page).getByRole('button', { name: 'Open Mountains at noon' }).click()
  await card(page).getByRole('button', { name: 'More for Mountains at noon' }).press('Enter')
  await expect(page.getByRole('menuitem')).toHaveText(['Open', 'Change it', 'Delete'])
  await page.getByRole('menuitem', { name: 'Change it' }).press('Enter')
  await card(page).getByText('Picture, 640 by 480').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  expect(await page.evaluate(() => log)).toEqual(['download', 'open', 'change', 'delete'])
})

test('while it is made: what and how far, Stop once, and the finished card takes the same place', async ({ page }) => {
  await open(page)
  await page.evaluate(() => { globalThis.node = made.resultWait(ctx, { kind: 'picture', title: 'Mountains at noon', ratio: 4 / 3, stop: () => log.push('stop') }); put(node) })
  await expect(card(page)).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => node.step('Drawing the picture'))
  await expect(card(page).getByRole('status')).toHaveText('Drawing the picture')
  await expect(card(page).getByRole('progressbar')).not.toHaveAttribute('aria-valuenow', /./) // nobody knows how far, so nothing is claimed
  await page.evaluate(() => node.step('Making it sharper', 0.6))
  await expect(card(page).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60')
  await page.evaluate(() => Promise.all(document.querySelector('.msg').getAnimations().map(a => a.finished))) // the message has arrived
  const before = await card(page).boundingBox()
  await page.evaluate(src => node.replaceWith(made.resultCard(ctx, { kind: 'picture', title: 'Mountains at noon', note: 'Picture', preview: src, ratio: 4 / 3, download: async () => {} })), PICTURE)
  await expect(card(page).getByRole('img')).toBeVisible()
  const after = await card(page).boundingBox()
  expect(Math.abs(before.height - after.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(1)
  // Stop answers at once, and a step that still arrives does not take it back.
  await page.evaluate(() => { globalThis.node = made.resultWait(ctx, { kind: 'video', title: 'Short clip', stop: () => log.push('stop') }); put(node) })
  await card(page).getByRole('button', { name: 'Stop' }).click()
  await expect(card(page).getByRole('status')).toHaveText('Stopping')
  await expect(card(page).getByRole('button', { name: 'Stop' })).toBeDisabled()
  await page.evaluate(() => node.step('Still going', 0.9))
  await expect(card(page).getByRole('status')).toHaveText('Stopping')
  expect(await page.evaluate(() => log)).toEqual(['stop'])
})

test('a failure says so with another try; a preview that does not load leaves the download', async ({ page }) => {
  await open(page)
  await page.evaluate(() => { globalThis.node = made.resultWait(ctx, { kind: 'doc', title: 'Letter', stop: () => {} }); put(node); node.fail('No connection. The letter was not made.', () => log.push('again')) })
  await expect(card(page).getByRole('status')).toHaveText('No connection. The letter was not made.')
  await expect(card(page).getByRole('progressbar')).toHaveCount(0)
  await card(page).getByRole('button', { name: 'Try again' }).click()
  expect(await page.evaluate(() => log)).toEqual(['again'])
  await page.evaluate(() => put(made.resultCard(ctx, { kind: 'picture', title: 'Gone', preview: 'data:image/png;base64,broken', download: async () => { throw new Error('The file is gone.') } })))
  await expect(card(page)).toContainText('No preview')
  await card(page).getByRole('button', { name: 'Download' }).click()
  await expect.poll(() => page.evaluate(() => log.at(-1))).toBe('say The file is gone.')
})

test('a preview that can be worked in is never covered, and typing keeps the browser\'s own menu', async ({ page }) => {
  await open(page)
  await page.evaluate(() => {
    const cell = ctx.el('td', { textContent: '900', tabIndex: 0, onclick: () => log.push('cell') })
    const text = ctx.el('div', { className: 'made-page', contentEditable: 'true', ariaLabel: 'Text', textContent: 'Dear Sir' })
    text.role = 'textbox'
    globalThis.node = made.resultCard(ctx, { kind: 'sheet', title: 'Budget', download: async () => {}, actions: [{ text: 'Open large', run: () => log.push('large') }] })
    put(node, made.resultCard(ctx, { kind: 'doc', title: 'Letter', preview: text, download: async () => {}, actions: [{ text: 'Open large', run: () => {} }] }))
    globalThis.sheet = ctx.el('div', { className: 'made-sheet' }, ctx.el('div', { className: 'made-scroll' }, ctx.el('table', {}, ctx.el('tbody', {}, ctx.el('tr', {}, cell)))))
  })
  await expect(card(page).first()).toHaveAttribute('aria-busy', 'true')
  await expect(card(page).first().getByRole('status', { name: 'Loading' })).toBeVisible()
  await page.evaluate(() => node.show(sheet))
  await expect(card(page).first()).not.toHaveAttribute('aria-busy', 'true')
  await page.getByRole('cell', { name: '900' }).click()
  expect(await page.evaluate(() => log)).toEqual(['cell'])
  await page.getByRole('textbox', { name: 'Text' }).click({ button: 'right' })
  await expect(page.locator('#menu')).toBeHidden()
  await page.evaluate(() => node.gone('This file is on the device where it was made, or it was deleted.'))
  await expect(card(page).first()).toContainText('it was deleted')
  await expect(card(page).first().getByRole('button')).toHaveCount(0) // nothing to press where there is no file
})

test('text of a result is data: nothing in a title or a note becomes part of the page', async ({ page }) => {
  await open(page)
  await page.evaluate(() => put(made.resultCard(ctx, { kind: 'sheet', title: '<img src=x onerror="log.push(1)">', note: '<b>x</b>', preview: null, download: async () => {} })))
  await expect(card(page)).toContainText('<img src=x')
  await expect(card(page).locator('img, i:not(.made-bar i), script, b')).toHaveCount(0)
  expect(await page.evaluate(() => log)).toEqual([])
})

for (const width of [375, 768, 1280, 1920]) for (const colorScheme of ['light', 'dark']) test(`every kind fits at ${width} px, ${colorScheme}`, async ({ page }, info) => {
  test.skip(info.project.name.endsWith('mobile') !== width < 900, 'phones and tablets by touch, computers by mouse')
  await page.emulateMedia({ colorScheme })
  await page.setViewportSize({ width, height: 900 })
  await open(page)
  await page.evaluate(src => {
    const base = { download: async () => {}, open: () => {}, actions: [{ text: 'Change it', run: () => {} }] }
    const { el } = ctx
    const text = el('div', { className: 'made-page' }, el('h1', { textContent: 'Notice to the landlord' }), el('p', { textContent: 'Dear Sir or Madam, the heating in the flat has not worked since Monday. '.repeat(9) }))
    const rows = [['Month', 'Rent', 'Food', 'Travel', 'Saved'], ...['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August'].map((m, i) => [m, 900, 310 + i * 7, 80 + i, 210 - i * 5])]
    const sheet = el('div', { className: 'made-sheet' }, el('div', { className: 'made-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}), ...[...'ABCDE'].map(c => el('th', { textContent: c })))),
      el('tbody', {}, ...rows.map((r, i) => el('tr', {}, el('th', { textContent: i + 1 }), ...r.map(v => el('td', { textContent: v, className: typeof v === 'number' ? 'n' : '' }))))))),
    el('div', { className: 'made-tabs', role: 'tablist' }, ...['2027', 'Notes'].map((t, i) => { const b = el('button', { type: 'button', textContent: t, ariaSelected: String(!i) }); b.role = 'tab'; return b })))
    const slide = el('div', { className: 'made-deck' }, el('div', { className: 'made-stage' }, el('h1', { textContent: 'Plan for 2027', style: 'color:#111;padding:12% 8%' })), el('div', { className: 'row' }, el('span', { className: 'muted', textContent: '1 of 8' })))
    const wait = made.resultWait(ctx, { kind: 'deck', title: 'Plan for 2027', stop: () => {} })
    put(made.resultCard(ctx, { ...base, kind: 'picture', title: 'Mountains at noon, with a title that is much longer than the card is wide on any phone', note: 'Picture, 640 by 480', preview: src, ratio: 4 / 3 }),
      made.resultCard(ctx, { ...base, kind: 'sheet', title: 'Budget 2027', note: 'Spreadsheet, 3 sheets', preview: sheet }),
      made.resultCard(ctx, { ...base, kind: 'doc', title: 'Notice to the landlord', note: 'Document, 1 page', preview: text }),
      made.resultCard(ctx, { ...base, kind: 'deck', title: 'Plan for 2027', note: 'Slides, 8', preview: slide }), wait)
    wait.step('Writing slide 3 of 8', 0.35)
  }, PICTURE)
  await expect(card(page)).toHaveCount(5)
  const wrong = await page.evaluate(() => [...document.querySelectorAll('.made')].flatMap(c => {
    const box = c.getBoundingClientRect()
    return [...c.querySelectorAll('.btn, .icon-btn, .made-words')].filter(b => { const r = b.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1 || r.width < 30 || (matchMedia('(pointer: coarse)').matches && b.matches('button') && r.height < 44) }).map(b => c.dataset.kind + ' ' + b.className)
  }))
  expect(wrong).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  if (process.env.SHOTS) {
    await page.setViewportSize({ width, height: 3000 })
    await page.locator('#messages').screenshot({ path: `${process.env.SHOTS}/made-${width}-${colorScheme}.jpg`, type: 'jpeg', quality: 80 })
  }
})
