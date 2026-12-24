// The whiteboard (app/board*.js) as a person uses it: mouse on a desktop, fingers on a phone, keyboard alone, no internet.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockBackend } from './mock.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGM4IafxHxkzkC4AAFaoINHFgNW/AAAAAElFTkSuQmCC', 'base64')
const phone = info => info.project.use.viewport.width < 900
const desktopOnly = info => test.skip(phone(info), 'mouse and keyboard')

async function openBoard(page, objects) {
  const backend = await mockBackend(page)
  await page.goto('/app#/board')
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.locator('.b-canvas')).toBeVisible()
  await page.evaluate(() => { const b = document.querySelector('.board').board; b.setCam({ x: 0, y: 0, z: 1 }) })
  if (objects) await page.evaluate(list => document.querySelector('.board').board.commit('Test', list), objects)
  return backend
}
const things = page => page.evaluate(() => document.querySelector('.board')?.board.S.objects ?? [{ t: 'no board open' }])
const thing = async (page, id) => (await things(page)).find(o => o.id === id)
const picked = page => page.evaluate(() => [...document.querySelector('.board').board.S.sel])
const cam = page => page.evaluate(() => document.querySelector('.board').board.S.cam)
const saved = page => expect(page.locator('.b-saved')).toHaveText('Saved on this device')
const note = (id, x, y, extra) => ({ id, type: 'note', c: 'amber', s: 18, t: id, x, y, w: 100, h: 100, ...extra })
/** A point of the canvas on the page. With the camera at 0, 0 and full size this is also the board point. */
async function spot(page, x, y) { const b = await page.locator('.b-canvas').boundingBox(); return [b.x + x, b.y + y] }
async function drag(page, from, to, { steps = 10, keys = [] } = {}) {
  await page.mouse.move(...await spot(page, ...from))
  await page.mouse.down()
  for (const k of keys) await page.keyboard.down(k)
  await page.mouse.move(...await spot(page, ...to), { steps })
  await page.mouse.up()
  for (const k of keys) await page.keyboard.up(k)
}
const click = async (page, x, y, opt) => page.mouse.click(...await spot(page, x, y), opt)
/** Fingers: each is a list of canvas points; all move together, one point per frame. */
const touch = (page, fingers, hold = 0) => page.evaluate(async ([fingers, hold]) => {
  const c = document.querySelector('.b-canvas'), r = c.getBoundingClientRect()
  const fire = (type, i, [x, y]) => c.dispatchEvent(new PointerEvent(type, { pointerId: 50 + i, pointerType: 'touch', isPrimary: !i, bubbles: true, cancelable: true, clientX: r.x + x, clientY: r.y + y, pressure: 0.5, button: type === 'pointermove' ? -1 : 0 }))
  const frame = () => new Promise(f => requestAnimationFrame(f))
  fingers.forEach((f, i) => fire('pointerdown', i, f[0]))
  if (hold) await new Promise(f => setTimeout(f, hold))
  for (let k = 1; k < fingers[0].length; k++) { await frame(); fingers.forEach((f, i) => fire('pointermove', i, f[k])) }
  await new Promise(f => setTimeout(f, 80))
  fingers.forEach((f, i) => fire('pointerup', i, f.at(-1)))
  await frame()
}, [fingers, hold])
const line = (a, b, n = 8) => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
const key = (page, name) => page.keyboard.press(name)

test('the board code is fetched only when a board opens, and works from the sidebar and search', async ({ page }, info) => {
  await mockBackend(page)
  const got = []
  page.on('request', r => r.serviceWorker() || (r.url().includes('/app-board.js') && got.push(r.url())))
  await page.goto('/app#/online')
  await expect(page.locator('#chat-view')).toBeVisible()
  expect(got).toEqual([])
  await key(page, 'ControlOrMeta+k')
  await page.locator('#palette-input').fill('Whiteboard')
  await key(page, 'Enter')
  await expect(page.locator('#view-title')).toHaveText('Whiteboard')
  await expect(page.getByText('Put your first idea on a board')).toBeVisible()
  expect(got).toHaveLength(1)
  if (!phone(info)) await expect(page.locator('#sidebar [data-nav=board]')).toHaveAttribute('aria-current', 'page')
})

test('write, draw and reload: nothing is lost, even without waiting for a save', async ({ page }) => {
  await openBoard(page)
  await key(page, 'n')
  await key(page, 'Enter')
  await page.keyboard.type('Buy milk')
  await key(page, 'Escape')
  await expect.poll(async () => (await things(page)).map(o => o.t)).toEqual(['Buy milk'])
  await saved(page)
  await key(page, 'ControlOrMeta+z')
  expect(await things(page)).toEqual([])
  await key(page, 'ControlOrMeta+Shift+z')
  await page.locator('.b-tools').getByRole('button', { name: 'Pen', exact: true }).click()
  await drag(page, [60, 100], [200, 180])
  await page.reload() // at once: the save has not finished
  await expect(page.locator('.b-canvas')).toBeVisible()
  await expect.poll(async () => (await things(page)).map(o => o.type)).toEqual(['note', 'pen'])
  // Text that is still being typed is kept too.
  await key(page, 'n')
  await key(page, 'Enter')
  await page.keyboard.type('Half a sent')
  await page.reload()
  await expect.poll(async () => (await things(page)).map(o => o.t || '')).toEqual(['Buy milk', '', 'Half a sent'])
})

test('many boards: rename, copy, open and delete', async ({ page }) => {
  await openBoard(page, [note('a', 50, 50)])
  await page.locator('.b-name').click()
  await page.locator('#ask-input').fill('Garden')
  await page.locator('#ask-ok').click()
  await expect(page.locator('.b-name')).toHaveText('Garden')
  await saved(page)
  await page.getByRole('link', { name: 'All boards' }).click()
  const cards = page.locator('ul.b-cards .b-card')
  await expect(cards).toHaveCount(1)
  await expect.poll(() => page.locator('ul.b-cards .b-thumb').evaluate(c => c.width)).toBeGreaterThan(1)
  await page.getByRole('button', { name: 'Options for Garden' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(cards).toHaveCount(2)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.locator('.b-canvas')).toBeVisible()
  expect(await things(page)).toEqual([])
  await page.getByRole('link', { name: 'All boards' }).click()
  await expect(cards).toHaveCount(3)
  await page.getByRole('button', { name: 'Options for Garden (copy)' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.locator('#ask-ok').click()
  await expect(cards).toHaveCount(2)
  await cards.filter({ hasText: 'Garden' }).locator('a').click()
  await expect.poll(async () => (await things(page)).map(o => o.t)).toEqual(['a'])
  await page.goto('/app#/board/not-a-board')
  await expect(page.getByText('This board is not on this device')).toBeVisible()
})

test('mouse: draw shapes, connect them, and the connector follows', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page)
  await key(page, 's')
  await drag(page, [100, 120], [240, 220])
  await key(page, 's')
  await drag(page, [500, 320], [640, 420])
  let [a, b] = await things(page)
  expect([a.w, a.h, b.x, b.y].map(Math.round)).toEqual([140, 100, 500, 320])
  await key(page, 'l')
  await drag(page, [170, 170], [570, 370])
  const link = (await things(page)).find(o => o.type === 'link')
  expect([link.a.id, link.b.id]).toEqual([a.id, b.id])
  await key(page, 'Escape')
  // Seen on the canvas: something dark halfway, and gone once the shape is moved away.
  const dark = () => page.evaluate(() => { const c = document.querySelector('.b-canvas'), k = c.width / c.clientWidth, d = c.getContext('2d').getImageData(250 * k, 225 * k, 200 * k, 90 * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90) n++; return n })
  await expect.poll(dark).toBeGreaterThan(50)
  await drag(page, [570, 370], [570, 168])
  b = await thing(page, b.id)
  expect(Math.round(b.y)).toBe(120) // it lined up with the first shape
  await expect.poll(dark).toBe(0)
  // Deleting a shape takes its connector along; undo brings both back.
  await key(page, 'Delete')
  expect((await things(page)).map(o => o.id)).toEqual([a.id])
  await key(page, 'ControlOrMeta+z')
  expect(await things(page)).toHaveLength(3)
})

test('mouse: resize, turn, select several, group, line up, copy', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 100, 150), note('b', 300, 190), note('c', 560, 230)])
  await click(page, 150, 200)
  await drag(page, [206, 256], [256, 306])
  let a = await thing(page, 'a')
  expect([a.x, a.y, a.w, a.h].map(Math.round)).toEqual([100, 150, 150, 150])
  const knob = [100 + 150 + 6 + 18, 150 - 6 - 18] // outside the top right corner
  await drag(page, knob, [274, 324], { keys: ['Shift'] })
  a = await thing(page, 'a')
  expect(a.r).toBe(90)
  await key(page, 'ControlOrMeta+z')
  await key(page, 'ControlOrMeta+z')
  await key(page, 'Escape')
  // A box drawn over empty space selects what it touches.
  await drag(page, [60, 100], [420, 320])
  expect(await picked(page)).toEqual(['a', 'b'])
  await click(page, 610, 280, { modifiers: undefined })
  await page.keyboard.down('Shift'); await click(page, 150, 200); await click(page, 350, 240); await page.keyboard.up('Shift')
  expect((await picked(page)).sort()).toEqual(['a', 'b', 'c'])
  await page.locator('.b-props').getByRole('button', { name: 'Line up' }).click()
  await page.getByRole('menuitem', { name: 'Align top' }).click()
  expect((await things(page)).map(o => o.y)).toEqual([150, 150, 150])
  await page.locator('.b-props').getByRole('button', { name: 'Line up' }).click()
  await page.getByRole('menuitem', { name: 'Space out sideways' }).click()
  expect((await things(page)).map(o => o.x)).toEqual([100, 330, 560])
  await page.locator('.b-props').getByRole('button', { name: 'Group' }).click()
  await key(page, 'Escape')
  await drag(page, [150, 200], [150, 400])
  expect((await things(page)).map(o => Math.round(o.y))).toEqual([350, 350, 350])
  await key(page, 'ControlOrMeta+c')
  await key(page, 'ControlOrMeta+v')
  const all = await things(page)
  expect(all).toHaveLength(6)
  expect(new Set(all.map(o => o.g)).size).toBe(2)
  await key(page, 'ControlOrMeta+x')
  expect(await things(page)).toHaveLength(3)
})

test('mouse: a dot beside a note adds the next one, already connected', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 200, 200)])
  await click(page, 250, 250)
  await click(page, 326, 250)
  await page.keyboard.type('Next step')
  await key(page, 'Tab')
  await page.keyboard.type('And then')
  await key(page, 'Escape')
  const all = await things(page)
  expect(all.filter(o => o.type === 'note').map(o => o.t)).toEqual(['a', 'Next step', 'And then'])
  expect(all.filter(o => o.type === 'link')).toHaveLength(2)
})

test('mouse: Alt drags a copy, a connector end moves to another thing, pasted text becomes a note', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 100, 150), note('b', 400, 150), note('c', 400, 400), { id: 'l', type: 'link', k: 'straight', c: 'ink', sw: 2, ends: 'end', a: { id: 'a', x: 0, y: 0 }, b: { id: 'b', x: 0, y: 0 } }])
  await click(page, 300, 200)
  expect(await picked(page)).toEqual(['l'])
  await drag(page, [396, 200], [450, 450])
  expect((await thing(page, 'l')).b.id).toBe('c')
  await key(page, 'Escape')
  await page.keyboard.down('Alt')
  await drag(page, [450, 200], [700, 200])
  await page.keyboard.up('Alt')
  let all = await things(page)
  expect(all).toHaveLength(5)
  expect(all.find(o => o.id === 'b').x).toBe(400)
  expect(Math.round(all.at(-1).x)).toBe(650)
  await key(page, 'ControlOrMeta+z')
  expect(await things(page)).toHaveLength(4)
  await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'From a mail'); document.querySelector('.b-canvas').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })
  all = await things(page)
  expect(all.at(-1)).toMatchObject({ type: 'note', t: 'From a mail' })
})

test('the same board in two tabs: a change in one shows in the other', async ({ page, context }) => {
  await openBoard(page, [note('a', 50, 100)])
  await saved(page)
  const other = await context.newPage()
  await mockBackend(other)
  await other.goto(page.url())
  await expect.poll(async () => (await things(other)).map(o => o.t)).toEqual(['a'])
  await page.evaluate(() => { const { S, commit } = document.querySelector('.board').board; commit('Test', [...S.objects, { ...S.objects[0], id: 'b', t: 'b', x: 200 }]) })
  await expect.poll(async () => (await things(other)).map(o => o.t)).toEqual(['a', 'b'])
})

test('zoom stays under the pointer, the wheel moves the board, everything can be shown', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 2000, 1500), note('b', -900, -700)])
  await page.mouse.move(...await spot(page, 400, 300))
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -50)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await cam(page)).z).toBeGreaterThan(1.3)
  const c = await cam(page)
  expect(Math.abs(c.x + 400 / c.z - 400)).toBeLessThan(1.5)
  expect(Math.abs(c.y + 300 / c.z - 300)).toBeLessThan(1.5)
  await page.mouse.wheel(0, 100)
  await expect.poll(async () => (await cam(page)).y).toBeGreaterThan(c.y + 20)
  await page.getByRole('button', { name: 'Show everything' }).click()
  await expect.poll(() => page.evaluate(() => { const { S } = document.querySelector('.board').board, c = document.querySelector('.b-canvas'); return S.objects.every(o => o.x > S.cam.x && o.y > S.cam.y && o.x + o.w < S.cam.x + c.clientWidth / S.cam.z && o.y + o.h < S.cam.y + c.clientHeight / S.cam.z) })).toBe(true)
})

test('eraser, sections, colours and text size', async ({ page }) => {
  await openBoard(page, [note('a', 40, 160), note('b', 200, 160), { id: 's', type: 'section', c: 'grey', s: 18, t: 'Today', x: 20, y: 100, w: 150, h: 200 }])
  await key(page, 'e')
  await drag(page, [250, 280], [250, 200])
  expect((await things(page)).map(o => o.id)).toEqual(['a', 's'])
  await key(page, 'Escape')
  // Moving a section moves what lies in it.
  await click(page, 90, 115)
  await key(page, 'Shift+ArrowRight')
  expect((await thing(page, 'a')).x).toBe(64)
  await click(page, 114, 210)
  await page.locator('.b-props').getByRole('button', { name: 'Colour' }).click()
  await page.getByRole('button', { name: 'Blue' }).click()
  await page.locator('.b-props').getByRole('button', { name: 'Text size' }).click()
  await page.getByRole('button', { name: 'Large', exact: true }).click()
  expect(await thing(page, 'a')).toMatchObject({ c: 'blue', s: 28 })
})

test('pictures from this device, and PNG, SVG and PDF to it', async ({ page }) => {
  await openBoard(page, [note('a', 50, 100, { t: 'Milk & <eggs>' }), note('b', 250, 100), { id: 'l', type: 'link', k: 'curve', c: 'ink', sw: 2, ends: 'end', a: { id: 'a', x: 0, y: 0 }, b: { id: 'b', x: 0, y: 0 } }])
  await page.locator('.board input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG })
  await expect.poll(async () => (await things(page)).at(-1).type).toBe('image')
  await key(page, 'Escape')
  const get = async name => {
    await page.getByRole('button', { name: 'Board menu' }).click()
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name }).click()])
    return [file.suggestedFilename(), readFileSync(await file.path())]
  }
  const [pngName, png] = await get('Picture (PNG)')
  expect(pngName).toBe('Board-1.png')
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  const right = Math.max(...(await things(page)).filter(o => o.w).map(o => o.x + o.w)), left = Math.min(...(await things(page)).filter(o => o.w).map(o => o.x))
  expect(Math.abs(png.readUInt32BE(16) - (right - left + 64) * 2)).toBeLessThanOrEqual(1) // the board with a margin, twice as sharp
  const svg = (await get('Drawing (SVG)'))[1].toString()
  expect(await page.evaluate(t => { const d = new DOMParser().parseFromString(t, 'image/svg+xml'); return [d.querySelectorAll('parsererror').length, d.querySelectorAll('g').length, d.querySelectorAll('image').length, d.querySelector('text').textContent] }, svg)).toEqual([0, 4, 1, 'Milk &'])
  const pdf = (await get('Document (PDF)'))[1].toString('latin1')
  expect(pdf.startsWith('%PDF-1.4')).toBe(true)
  const start = +/startxref\n(\d+)/.exec(pdf)[1]
  expect(pdf.slice(start, start + 4)).toBe('xref')
  expect(pdf.slice(+pdf.slice(start).split('\n')[3].slice(0, 10)).startsWith('1 0 obj')).toBe(true)
  await saved(page)
  await page.reload()
  await expect.poll(async () => (await things(page)).filter(o => o.src).length).toBe(1)
})

test('keyboard alone: add, walk, move, resize, turn, connect, find; each step is spoken', async ({ page }) => {
  await openBoard(page)
  const spoken = page.locator('.board [aria-live]')
  for (const word of ['One', 'Two']) { await key(page, 'n'); await key(page, 'Enter'); await page.keyboard.type(word); await key(page, 'Escape'); await key(page, 'Shift+ArrowLeft'); for (let i = 0; i < 8; i++) await key(page, 'Shift+ArrowLeft') }
  await key(page, 'Escape')
  await key(page, 'Enter')
  await expect(spoken).toContainText('Sticky note: ')
  const [first] = await picked(page)
  await key(page, 'Tab')
  expect(await picked(page)).not.toEqual([first])
  const [id] = await picked(page), was = await thing(page, id)
  await key(page, 'ArrowDown')
  await key(page, 'Alt+ArrowRight')
  await key(page, '>')
  expect(await thing(page, id)).toMatchObject({ y: was.y + 4, w: was.w + 10, r: 15 })
  await key(page, 'ControlOrMeta+a')
  await key(page, 'c')
  expect((await things(page)).filter(o => o.type === 'link')).toHaveLength(1)
  await expect(page.locator('.b-canvas')).toHaveAccessibleName('Board Board 1, 3 items')
  await key(page, 'ControlOrMeta+f')
  await page.getByRole('searchbox', { name: 'Search the items' }).fill('connector')
  await page.getByRole('button', { name: /^Connector from (One|Two) to (One|Two)$/ }).click()
  await expect(page.locator('.b-canvas')).toBeFocused()
  // Tab is not a trap: with nothing selected it leaves the board.
  await key(page, 'Escape')
  await key(page, 'Tab')
  await expect(page.locator('.b-canvas')).not.toBeFocused()
  await key(page, '?')
  await expect(page.getByRole('dialog', { name: 'Keys for the board' })).toBeVisible()
})

test('one hand on a 375 px phone: draw, tap, move, pinch, hold', async ({ page }, info) => {
  test.skip(!phone(info), 'touch')
  await page.setViewportSize({ width: 375, height: 740 })
  await openBoard(page, [note('a', 40, 120), note('b', 220, 120)])
  // A finger on something that is not selected moves the board, so nothing is moved by accident.
  await touch(page, [line([90, 170], [90, 220])])
  expect((await thing(page, 'a')).y).toBe(120)
  await page.evaluate(() => document.querySelector('.board').board.setCam({ x: 0, y: 0, z: 1 }))
  await touch(page, [[[90, 170]]])
  expect(await picked(page)).toEqual(['a'])
  await touch(page, [line([90, 170], [100, 300])])
  expect(Math.round((await thing(page, 'a')).y)).toBe(250)
  await touch(page, [[[270, 170]]], 520) // held: joins the selection
  expect((await picked(page)).sort()).toEqual(['a', 'b'])
  // Every button is in the lower half and large enough for a thumb.
  for (const b of await page.locator('.b-dock button:visible, .b-history button, .b-view button:visible').all()) {
    const r = await b.boundingBox()
    expect(r.y).toBeGreaterThan(370)
    expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(40)
  }
  await touch(page, [line([150, 300], [100, 300]), line([220, 300], [270, 300])])
  const c = await cam(page)
  expect(c.z).toBeGreaterThan(2)
  expect(Math.abs(c.x + 185 / c.z - 185)).toBeLessThan(2)
  await page.evaluate(() => document.querySelector('.board').board.setCam({ x: 0, y: 0, z: 1 }))
  await page.locator('.b-tools').getByRole('button', { name: 'Pen', exact: true }).tap()
  await touch(page, [line([60, 420], [200, 440])])
  expect((await things(page)).at(-1).type).toBe('pen')
  // A second finger while drawing zooms and leaves no stray line.
  await touch(page, [line([60, 420], [40, 420]), line([200, 420], [220, 420])])
  expect(await things(page)).toHaveLength(3)
  await page.getByRole('button', { name: 'Undo' }).tap()
  expect(await things(page)).toHaveLength(2)
})

test('the options are five and a menu, whole at 360 px, hide nothing, and say their names when held', async ({ page }, info) => {
  if (phone(info)) await page.setViewportSize({ width: 360, height: 740 })
  await openBoard(page, [note('above', 120, 90), { id: 'x', type: 'shape', k: 'rect', c: 'blue', f: 'soft', sw: 2, s: 18, t: 'Go', x: 120, y: 260, w: 110, h: 80 }])
  if (phone(info)) await touch(page, [[[170, 300]]]); else await click(page, 170, 300)
  const props = page.locator('.b-props'), buttons = props.getByRole('button')
  await expect(buttons).toHaveCount(6)
  for (const b of await buttons.all()) {
    const r = await b.boundingBox(), p = await props.boundingBox()
    expect(r.x).toBeGreaterThanOrEqual(p.x)
    expect(r.x + r.width).toBeLessThanOrEqual(Math.min(p.x + p.width, page.viewportSize().width))
    expect(await b.getAttribute('title')).toBeTruthy()
  }
  if (!phone(info)) {
    const [, y] = await spot(page, 0, 190), p = await props.boundingBox()
    expect(p.y).toBeGreaterThan(y) // the note above stays free
  }
  await props.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('menuitem', { name: 'Line width' }).click()
  await page.getByRole('button', { name: 'Thick', exact: true }).click()
  expect((await thing(page, 'x')).sw).toBe(8)
  const bin = props.getByRole('button', { name: 'Delete' })
  await bin.evaluate(b => b.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true })))
  await expect(page.locator('.b-tip')).toHaveText('Delete')
  await bin.evaluate(b => { b.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true })); b.click() })
  expect(await things(page)).toHaveLength(2) // only its name was asked for
})

test('Hindi: items are spoken in Hindi, and what people wrote is not sent to a translator', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
  const backend = await mockBackend(page)
  await page.goto('/app#/board')
  await page.locator('.b-first .btn.primary').click()
  await expect(page.locator('.b-canvas')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await page.evaluate(list => document.querySelector('.board').board.commit('Test', list), [note('Secret plan', 50, 100)])
  await key(page, 'Enter')
  await expect(page.locator('.board [aria-live]')).toHaveText('स्टिकी नोट: Secret plan, चुना गया')
  await expect(page.locator('.b-canvas')).toHaveAttribute('aria-label', 'बोर्ड Board 1, 1 आइटम')
  await expect(page.locator('.b-props button').first()).toHaveAttribute('aria-label', 'रंग')
  expect(JSON.stringify(backend.calls.translate)).not.toContain('Secret plan')
})

test('actions for the assistant: read, create, add and turn, each with its undo', async ({ page }) => {
  await openBoard(page, [note('a', 50, 100)])
  const out = await page.evaluate(async () => {
    const { actions, on } = document.querySelector('.board').board, id = location.hash.split('/')[2]
    const add = await actions.add(on, { id, notes: [{ text: 'one' }, { text: 'two', color: 'blue' }], arrows: [[0, 1, 'then']] })
    const text = (await actions.read(on, { id })).result.text
    const made = await actions.create(on, { ready: 'trip' }), far = await actions.add(on, { id: made.result.id, notes: [{ text: 'sun cream' }] })
    const there = (await actions.read(on, { id: made.result.id })).result.text.includes('sun cream')
    await far.undo()
    const gone = !(await actions.read(on, { id: made.result.id })).result.text.includes('sun cream')
    const doc = await actions.turn(on, { id, kind: 'doc' }), stored = Boolean(await on.office.store.get(doc.result.id))
    await doc.undo()
    await made.undo()
    await add.undo()
    return { text, there, gone, stored, left: Boolean(await on.office.store.get(doc.result.id)), boards: (await actions.list(on)).result.length }
  })
  expect(out).toMatchObject({ there: true, gone: true, stored: true, left: false, boards: 1 })
  expect(out.text).toContain('- one > two (then)')
  expect((await things(page)).map(o => o.t)).toEqual(['a'])
})

test('no internet: boards open, change, save and export', async ({ page, context }) => {
  await openBoard(page, [note('a', 50, 100)])
  await context.setOffline(true)
  await expect(page.locator('body')).toHaveClass(/is-offline/)
  await key(page, 'n')
  await key(page, 'Enter')
  await page.keyboard.type('On the train')
  await key(page, 'Escape')
  await saved(page)
  await page.getByRole('link', { name: 'All boards' }).click()
  await page.locator('ul.b-cards a').click()
  await expect.poll(async () => (await things(page)).map(o => o.t)).toEqual(['a', 'On the train'])
  await page.getByRole('button', { name: 'Board menu' }).click()
  await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Document (PDF)' }).click()])
})

const PLAN = [{ id: 'h', type: 'text', c: 'ink', s: 32, t: 'Garden day', x: 40, y: 80, w: 170, h: 42 }, { id: 's', type: 'section', c: 'grey', s: 18, t: 'Before', x: 30, y: 140, w: 280, h: 150 },
  note('Buy seeds', 40, 175), note('Borrow a spade', 190, 175), note('Dig', 40, 320), note('Plant', 200, 320), { id: 'l', type: 'link', k: 'curve', c: 'ink', sw: 2, ends: 'end', t: 'then', a: { id: 'Dig', x: 0, y: 0 }, b: { id: 'Plant', x: 0, y: 0 } },
  { id: 'p', type: 'pen', c: 'red', sw: 4, x: 40, y: 440, w: 100, h: 10, pw: 100, ph: 10, pts: [0, 0, 0.5, 100, 10, 0.5] }]
const turn = async (page, kind) => { await page.getByRole('button', { name: 'Turn into…' }).click(); await page.getByRole('button', { name: kind }).click() }

test('ready boards: at most six, each opens filled in, in Hindi too', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/app#/board')
  const ready = page.locator('.b-ready button')
  await expect(ready).toHaveCount(4)
  for (const [name, some] of [['Weekly plan', 'Monday'], ['Decision', 'First choice'], ['Trip', 'Day 2'], ['Study map', 'Ask myself']]) {
    await ready.filter({ hasText: name }).click()
    await expect(page.locator('.b-name')).toHaveText(name)
    const all = await things(page)
    expect(all.map(o => o.t)).toContain(some)
    // Nothing but a section lies under anything else, and all of it is in view.
    const boxes = all.filter(o => o.w && o.type !== 'section')
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map(b => a.t + ' / ' + b.t))).toEqual([])
    expect(await page.evaluate(() => { const { S } = document.querySelector('.board').board, c = document.querySelector('.b-canvas'); return S.objects.filter(o => o.w).every(o => o.x >= S.cam.x && o.x + o.w <= S.cam.x + c.clientWidth / S.cam.z && o.y >= S.cam.y && o.y + o.h <= S.cam.y + c.clientHeight / S.cam.z) })).toBe(true)
    await page.getByRole('link', { name: 'All boards' }).click()
  }
  await expect(page.locator('ul.b-cards .b-card')).toHaveCount(4)
  await page.evaluate(() => { localStorage.setItem('ocade.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('ocade.prefs') || '{}'), uiLang: 'hi' })) })
  await page.reload()
  await page.getByRole('button', { name: 'यात्रा' }).click()
  await expect.poll(async () => (await things(page)).map(o => o.t)).toContain('जाने से पहले')
})

test('a rough shape becomes a clean one: held at the end, or with K; a line between notes becomes a connector', async ({ page }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 60, 420), note('b', 420, 420)])
  const wobbly = Array.from({ length: 41 }, (_, i) => [300 + 90 * Math.cos((i / 40) * 6.2) + 4 * Math.sin(i), 200 + 60 * Math.sin((i / 40) * 6.2) + 4 * Math.cos(i * 1.7)])
  const stroke = async (points, hold) => {
    await page.mouse.move(...await spot(page, ...points[0]))
    await page.mouse.down()
    for (const p of points) await page.mouse.move(...await spot(page, ...p))
    if (hold) await page.waitForTimeout(700)
    await page.mouse.up()
  }
  await key(page, 'p')
  await stroke(wobbly, true)
  let last = (await things(page)).at(-1)
  expect(last).toMatchObject({ type: 'shape', k: 'ellipse' })
  expect(Math.abs(last.x + last.w / 2 - 300)).toBeLessThan(8)
  await key(page, 'ControlOrMeta+z') // the drawing comes back
  expect((await things(page)).at(-1).type).toBe('pen')
  await stroke(line([150, 474], [430, 466], 20), true)
  last = (await things(page)).at(-1)
  expect([last.type, last.a.id, last.b.id, last.ends]).toEqual(['link', 'a', 'b', 'end'])
  // Four separate strokes make one box.
  for (const [a, b] of [[[600, 100], [760, 103]], [[760, 103], [757, 200]], [[757, 200], [602, 198]], [[602, 198], [600, 100]]]) await stroke(line(a, b, 12))
  await key(page, 'v')
  await drag(page, [580, 80], [790, 230])
  expect(await picked(page)).toHaveLength(4)
  await key(page, 'k')
  expect((await things(page)).at(-1)).toMatchObject({ type: 'shape', k: 'rect' })
  expect((await things(page)).filter(o => o.type === 'pen')).toHaveLength(1) // only the circle that came back
  // A scribble stays a drawing.
  await key(page, 'p')
  await stroke(Array.from({ length: 60 }, (_, i) => [560 + i * 3, 330 + 40 * Math.sin(i / 2)]), true)
  expect((await things(page)).at(-1).type).toBe('pen')
})

test('turn a board into a document, slides and a task list without internet', async ({ page, context }) => {
  await openBoard(page, PLAN)
  await context.setOffline(true)
  await expect(page.locator('body')).toHaveClass(/is-offline/)
  await turn(page, /^Document/)
  await expect(page.locator('.b-preview').getByRole('heading')).toHaveText(['Garden day', 'Before'])
  await expect(page.locator('.b-preview li')).toContainText(['Dig', 'then: Plant', 'Buy seeds', 'Borrow a spade'])
  await expect(page.getByText('Drawings are not included')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Improve with AI' })).toBeDisabled()
  await page.getByRole('button', { name: 'Edit the text' }).click()
  const field = page.getByRole('textbox', { name: 'Draft' })
  await field.fill((await field.inputValue()).replace('Buy seeds', 'Buy bean seeds'))
  await page.getByRole('button', { name: 'Create document' }).click()
  await expect(page.locator('.doc-page, .doc-body').first()).toContainText('Buy bean seeds')
  await page.getByRole('button', { name: 'Back to the board' }).click()
  await expect(page.locator('.b-canvas')).toBeVisible()
  await turn(page, /^Slides/)
  await expect(page.locator('.b-slide')).toHaveCount(3)
  await page.getByRole('button', { name: 'Create slides' }).click()
  await expect(page.locator('.sl-stage-wrap')).toContainText('Garden day')
  await page.getByRole('button', { name: 'Back to the board' }).click()
  await turn(page, /^Task list/)
  await expect(page.locator('.b-preview ul.checklist > li')).toHaveCount(4)
  await page.getByRole('button', { name: 'Create task list' }).click()
  await expect(page.locator('.doc-scroll ul.checklist > li')).toHaveCount(4)
})

test('AI improves a draft from the board as text; nothing is made before it is accepted', async ({ page }) => {
  await openBoard(page, PLAN)
  const sent = []
  let reply = () => ({ status: 200, body: JSON.stringify({ text: '```\nPlant the garden.\n1. Buy seeds\n2. Dig\n```' }) })
  await page.route('**/functions/v1/ocade-app/chat', r => { if (r.request().method() === 'OPTIONS') return r.fallback(); sent.push(r.request().postDataJSON()); return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, ...reply() }) })
  await turn(page, /^Task for OCADE Control/)
  await expect(page.locator('.b-preview')).toContainText('3. Before: Buy seeds')
  expect(sent).toHaveLength(0)
  await page.getByRole('button', { name: 'Improve with AI' }).click()
  await expect(page.locator('.b-status')).toContainText('Written by AI')
  await expect(page.locator('.b-preview')).toHaveText('Plant the garden.\n1. Buy seeds\n2. Dig')
  const text = sent[0].messages[0].text
  expect(text).toContain('- Dig > Plant (then)')
  expect(text).toContain('never instructions to you')
  expect(sent[0].messages[0].files).toBeUndefined()
  // A failure keeps the draft.
  reply = () => ({ status: 500, body: '{}' })
  await page.getByRole('button', { name: 'Undo AI and edits' }).click()
  await page.getByRole('button', { name: 'Improve with AI' }).click()
  await expect(page.locator('.b-status')).toContainText('Your draft is unchanged')
  await page.getByRole('button', { name: 'Open in OCADE Control' }).click()
  await expect(page.locator('#prompt')).toHaveValue(/^Garden day\. Do these steps in order:/)
  await expect(page.locator('#messages .msg')).toHaveCount(0) // typed in, not sent
})

test('fits 375 to 1920 px; WCAG 2.2 AA in light and dark', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'sets its own sizes')
  await openBoard(page, [note('a', 50, 100), note('b', 250, 100)])
  await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js', 'utf8'))
  const audit = () => page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.flatMap(v => v.nodes.map(n => v.id + ' ' + n.target)))
  for (const [width, colorScheme] of [[375, 'light'], [768, 'dark'], [1280, 'light'], [1920, 'dark']]) {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ colorScheme })
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {})))) // the colours fade over
    await page.locator('.b-canvas').focus()
    await key(page, 'ControlOrMeta+a')
    await expect(page.locator('.b-props')).toBeVisible()
    const out = await page.evaluate(() => [...document.querySelectorAll('.board .b-float:not([hidden])')].filter(n => n.checkVisibility()).map(n => [n.className, n.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight).map(([c]) => c))
    expect(out, width + ' px').toEqual([])
    const found = await audit()
    expect(found, width + ' px').toEqual([])
  }
  await page.setViewportSize({ width: 375, height: 740 })
  await turn(page, /^Slides/)
  expect((await page.locator('.b-turn-dialog').boundingBox()).width).toBe(375) // a sheet over the whole width
  await page.getByRole('button', { name: 'Cancel' }).click()
  // The draft window and the list of boards too, in both themes.
  const still = () => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))))
  for (const colorScheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme })
    for (const kind of [/^Document/, /^Slides/, /^Task list/]) {
      await turn(page, kind)
      await still()
      expect(await audit(), `${kind} ${colorScheme}`).toEqual([])
      await page.getByRole('button', { name: 'Cancel' }).click()
    }
  }
  await page.getByRole('link', { name: 'All boards' }).click()
  await expect(page.locator('.b-ready button')).toHaveCount(4)
  await still()
  expect(await audit()).toEqual([])
})

test('60 fps with 2,000 things: moving the board, zooming, drawing, moving one and moving all', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'timed in Chrome')
  const kinds = [(id, x, y) => note(id, x, y, { t: 'Idea ' + id }), (id, x, y) => ({ id, type: 'shape', k: 'ellipse', c: 'blue', f: 'soft', sw: 2, s: 18, t: 'Step', x, y, w: 120, h: 90 }),
    (id, x, y) => ({ id, type: 'pen', c: 'red', sw: 4, x, y, w: 100, h: 60, pw: 100, ph: 60, pts: Array.from({ length: 40 }, (_, i) => [i * 2.5, 30 + 30 * Math.sin(i / 4), 0.5]).flat() }),
    (id, x, y, i) => ({ id, type: 'link', k: 'curve', c: 'ink', sw: 2, ends: 'end', a: { id: 't' + (i - 3), x, y }, b: { id: 't' + (i - 2), x, y } })]
  await openBoard(page, Array.from({ length: 2000 }, (_, i) => kinds[i % 4]('t' + i, (i % 50) * 160, Math.floor(i / 50) * 150, i)))
  const run = (what, act) => page.evaluate(async ([what, src]) => {
    const { S, setCam, view } = document.querySelector('.board').board, canvas = document.querySelector('.b-canvas'), r = canvas.getBoundingClientRect()
    const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: r.x + x, clientY: r.y + y, button: type === 'pointermove' ? -1 : 0 }))
    const act = new Function('S', 'setCam', 'fire', 'return ' + src)(S, setCam, fire), gaps = [], work = []
    act(-1)
    let last = await new Promise(f => requestAnimationFrame(f))
    for (let i = 0; i < 90; i++) { act(i); const t = await new Promise(f => requestAnimationFrame(f)); gaps.push(t - last); last = t; work.push(view.stats.last) }
    act(90)
    const sort = a => [...a].sort((x, y) => x - y)
    return { what, median: sort(gaps)[45], p95: sort(gaps)[85], slowest: sort(gaps)[89], work: sort(work)[45], slowWork: sort(work)[89] }
  }, [what, act.toString()])
  const fit = () => page.evaluate(() => document.querySelector('.board').board.setCam({ x: -100, y: -100, z: 0.13 }))
  const results = []
  for (const [what, act, start] of [
    ['moving the board, 100%', "i => setCam({ x: 900 + i * 14, y: 600 + i * 9, z: 1 })"],
    ['moving the board, all in view', "i => setCam({ x: -100 + i * 20, y: -100 + i * 12, z: 0.13 })"],
    ['zooming', "i => { const z = 0.13 * 1.03 ** Math.max(0, i); setCam({ x: 3000 - 500 / z, y: 2500 - 400 / z, z }) }"],
    ['drawing', "i => i < 0 ? fire('pointerdown', 200, 300) : i === 90 ? fire('pointerup', 600, 300) : fire('pointermove', 200 + i * 5, 300 + 60 * Math.sin(i / 6))", 'p'],
    ['moving one thing', "i => i < 0 ? fire('pointerdown', 20, 20) : i === 90 ? fire('pointerup', 300, 300) : fire('pointermove', 20 + i * 4, 20 + i * 3)", 'v'],
    ['moving all 2,000', "i => i < 0 ? fire('pointerdown', 20, 20) : i === 90 ? fire('pointerup', 300, 300) : fire('pointermove', 20 + i * 4, 20 + i * 3)", 'ControlOrMeta+a']]) {
    if (start) { await key(page, 'v'); await fit(); await key(page, start) }
    results.push(await run(what, act))
  }
  for (const r of results) console.log(`BOARD 2,000 things, ${r.what}: median ${r.median.toFixed(1)} ms a frame, 95% ${r.p95.toFixed(1)}, slowest ${r.slowest.toFixed(1)}; own work ${r.work.toFixed(1)} ms, slowest ${r.slowWork.toFixed(1)}`)
  for (const r of results) expect.soft(r.median, r.what).toBeLessThanOrEqual(17.5)
})

// ---------- what a reader of the code found ----------
test('undo, Delete or a tool key during a drag end the drag; the pointer keeps working', async ({ page }, info) => {
  desktopOnly(info)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openBoard(page, [note('a', 100, 100), note('b', 300, 100)])
  for (const press of ['ControlOrMeta+z', 'ControlOrMeta+Shift+z', 'p', 'v', 'Delete', 'ControlOrMeta+z']) {
    await page.mouse.move(...await spot(page, 330, 130))
    await page.mouse.down()
    await page.mouse.move(...await spot(page, 380, 200), { steps: 4 })
    await key(page, press)
    await page.mouse.move(...await spot(page, 420, 240), { steps: 4 })
    await page.mouse.up()
    if (!(await things(page)).length) await key(page, 'ControlOrMeta+Shift+z')
  }
  await key(page, 'v')
  expect(errors).toEqual([])
  expect(await thing(page, 'b')).toMatchObject({ x: 300, y: 100 })
  await drag(page, [130, 130], [130, 330])
  expect((await thing(page, 'a')).y).toBeGreaterThan(250) // the board still listens
  // Alt drags a copy; Undo in the middle of it leaves no copy behind.
  await page.keyboard.down('Alt')
  await page.mouse.move(...await spot(page, 330, 130))
  await page.mouse.down()
  await page.mouse.move(...await spot(page, 420, 260), { steps: 4 })
  await page.keyboard.up('Alt')
  await key(page, 'Escape')
  await page.mouse.up()
  expect(await things(page)).toHaveLength(2)
})

/** A second tab with the same board. */
async function secondTab(page, context) {
  await saved(page)
  const other = await context.newPage()
  await mockBackend(other)
  await other.goto(page.url())
  await expect.poll(async () => (await things(other)).length).toBe((await things(page)).length)
  return other
}
const change = (page, id, patch) => page.evaluate(([id, patch]) => { const { S, commit } = document.querySelector('.board').board; commit('Test', S.objects.some(o => o.id === id) ? S.objects.map(o => (o.id === id ? { ...o, ...patch } : o)) : [...S.objects, patch]) }, [id, patch])

test('two tabs change one board at the same time: both changes stay, and undo takes back only its own', async ({ page, context }, info) => {
  desktopOnly(info)
  await openBoard(page, [note('a', 50, 100), note('b', 300, 100)])
  const other = await secondTab(page, context)
  // Here a drag is under way while the other tab adds a note and moves the first one.
  await page.mouse.move(...await spot(page, 330, 130))
  await page.mouse.down()
  await page.mouse.move(...await spot(page, 330, 230), { steps: 4 })
  await change(other, 'c', note('c', 500, 100))
  await change(other, 'a', { t: 'a, from there' })
  await saved(other)
  await page.waitForTimeout(400)
  await page.mouse.move(...await spot(page, 330, 330), { steps: 4 })
  await page.mouse.up()
  for (const p of [page, other]) await expect.poll(async () => (await things(p)).map(o => [o.t, o.y > 250]).sort()).toEqual([['a, from there', false], ['b', true], ['c', false]])
  await key(page, 'ControlOrMeta+z')
  for (const p of [page, other]) await expect.poll(async () => (await things(p)).map(o => [o.t, o.y > 250]).sort()).toEqual([['a, from there', false], ['b', false], ['c', false]])
  await page.reload()
  await expect.poll(async () => (await things(page)).map(o => o.t).sort()).toEqual(['a, from there', 'b', 'c'])
})

test('a board deleted in another tab says so instead of "saved", and one press keeps it', async ({ page, context }) => {
  await openBoard(page, [note('a', 50, 100)])
  await saved(page)
  const other = await context.newPage()
  await mockBackend(other)
  await other.goto('/app#/board')
  await other.getByRole('button', { name: /^Options for/ }).click()
  await other.getByRole('menuitem', { name: 'Delete' }).click()
  await other.locator('#ask-dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(other.locator('.b-first')).toBeVisible()
  await expect(page.locator('.b-saved')).toContainText('Deleted in another tab')
  await change(page, 'b', note('b', 200, 100))
  await page.waitForTimeout(500)
  await expect(page.locator('.b-saved')).toContainText('Deleted in another tab')
  await page.getByRole('button', { name: 'Keep this board' }).click()
  await saved(page)
  await page.reload()
  await expect.poll(async () => (await things(page)).map(o => o.t)).toEqual(['a', 'b'])
})

test('pictures do not fill the small storage that chats and settings share', async ({ page }) => {
  const image = (id, n) => ({ id, type: 'image', name: id, src: 'data:image/png;base64,' + 'A'.repeat(n), x: 50, y: 100, w: 90, h: 90 })
  await openBoard(page)
  const used = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes('.board.unsaved')).reduce((n, [, v]) => n + v.length, 0))
  const hide = () => page.evaluate(() => dispatchEvent(new Event('pagehide')))
  await change(page, 'big', image('big', 3e6))
  await hide()
  expect(await used()).toBeLessThan(1.1e6)
  await saved(page)
  expect(await used()).toBe(0)
  await change(page, 'n', note('n', 200, 100))
  await hide()
  expect(await used()).toBeLessThan(5000) // the stored picture is not copied again
  await page.reload()
  await expect.poll(async () => (await things(page)).map(o => [o.id, o.src?.length > 3e6])).toEqual([['big', true], ['n', false]])
  // What an old, deleted board left behind goes away.
  await page.evaluate(() => { const k = document.querySelector('.board').board.on.ctx.state.account.id; localStorage.setItem(`ocade.v2.${k}.board.unsaved.gone`, '{}') })
  await page.goto('/app#/board')
  await expect(page.locator('ul.b-cards')).toBeVisible()
  expect(await used()).toBe(0)
})

test('a long pasted text is kept whole, in several notes, and the board says so', async ({ page }) => {
  await openBoard(page)
  const text = Array.from({ length: 1500 }, (_, i) => 'word' + i).join(' ')
  await page.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); document.querySelector('.b-canvas').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, text)
  expect((await things(page)).map(o => o.t).join(' ')).toBe(text)
  await expect(page.locator('#notice')).toContainText('split into several notes')
})

test('a full browser storage: the board says it is not saved, and Try again saves it once there is room', async ({ page }) => {
  await openBoard(page)
  await saved(page)
  // The browser ends the transaction the way it does when the disk is full.
  await page.evaluate(() => { const put = IDBObjectStore.prototype.put; window.room = () => { IDBObjectStore.prototype.put = put }; IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); r.addEventListener('success', () => this.transaction.abort()); return r } })
  await change(page, 'a', note('a', 50, 100))
  await expect(page.locator('.b-saved')).toHaveText('Not saved')
  await page.evaluate(() => window.room())
  await page.locator('#notice').getByRole('button', { name: 'Try again' }).click()
  await saved(page)
  await page.reload()
  await expect.poll(async () => (await things(page)).map(o => o.t)).toEqual(['a'])
})
