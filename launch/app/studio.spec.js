// Image Studio: a Photoshop-style raster editor (app/studio*.js) against the stubbed backend (app/mock.js).
// Pixels are read from the composited canvas, so every check is about what the person would see.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'
import { fileURLToPath } from 'node:url'

const RED_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGM4IafxHxkzkC4AAFaoINHFgNW/AAAAAElFTkSuQmCC', 'base64')

/** On a phone the options, the layers and the AI are sheets above the tools, one at a time. */
async function sheet(page, name) {
  const b = page.getByRole('group', { name: 'Panels' }).getByRole('button', { name, exact: true })
  if (await b.isVisible() && await b.getAttribute('aria-expanded') !== 'true') await b.click()
}
async function openStudio(page, mode = 'pro', size = [400, 300]) {
  const backend = await mockBackend(page)
  await page.addInitScript(m => { localStorage.setItem('ocade.studio.mode', m); localStorage.setItem('ocade.studio.panels', '["Layers","Colours","Channels","History"]') }, mode)
  await page.goto('/app#/studio')
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await page.locator('#page').evaluate(p => { p.style.scrollBehavior = 'auto' }) // a page still gliding would move under the mouse
  if (size) {
    // A small white picture keeps the pixel checks fast and exact.
    await page.evaluate(([w, h]) => {
      const S = document.querySelector('#page').studio
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h)
      Object.assign(S.doc, { width: w, height: h, active: 0, selection: null, layers: [{ ...S.doc.layers[0], canvas: c, v: 99 }] })
      S.commit('Test picture')
      S.fit()
    }, size)
  }
  await sheet(page, 'Layers')
  return backend
}
const studio = (page, fn, arg) => page.evaluate(([src, a]) => new Function('S', 'a', 'return (' + src + ')(S, a)')(document.querySelector('#page').studio, a), [fn.toString(), arg])
/** The composited colour at (x, y) in picture pixels, after the next frame. */
const pixel = (page, x, y) => page.evaluate(([x, y]) => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => {
  r([...document.querySelector('.studio-canvas').getContext('2d').getImageData(x, y, 1, 1).data])
}))), [x, y])
async function point(page, x, y) {
  await page.locator('.studio-stage').scrollIntoViewIfNeeded()
  const box = await page.locator('.studio-overlay').boundingBox()
  const [w, h] = await studio(page, S => [S.doc.width, S.doc.height])
  const spot = [box.x + (x / w) * box.width, box.y + (y / h) * box.height]
  if (page.context().browser().browserType().name() === 'chromium') return spot
  // The test mouse of Firefox and WebKit knows whole pixels only, and one rounded off the edge would miss the picture.
  const [low, high] = [[box.x, box.y].map(Math.ceil), [box.x + box.width, box.y + box.height].map(v => Math.ceil(v) - 1)]
  return spot.map((v, i) => { const inside = [x, y][i] >= 0 && [x, y][i] <= [w, h][i]; return inside ? Math.min(high[i], Math.max(low[i], Math.round(v))) : Math.round(v) })
}
async function drag(page, from, to, { steps = 8, alt = false, shift = false } = {}) {
  const [ax, ay] = await point(page, ...from)
  const [bx, by] = await point(page, ...to)
  if (alt) await page.keyboard.down('Alt')
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.move(ax, ay)
  await page.mouse.down()
  await page.mouse.move(bx, by, { steps })
  await page.mouse.up()
  if (alt) await page.keyboard.up('Alt')
  if (shift) await page.keyboard.up('Shift')
}
async function click(page, x, y, opts = {}) {
  const [cx, cy] = await point(page, x, y)
  if (opts.alt) await page.keyboard.down('Alt')
  await page.mouse.click(cx, cy)
  if (opts.alt) await page.keyboard.up('Alt')
}
/** Picks a tool as a person does: from the column, or from the menu of the place it shares with others. */
const tool = async (page, name) => {
  const bar = page.getByRole('toolbar', { name: 'Tools' })
  const own = bar.getByRole('button', { name, exact: true })
  if (await own.count()) return await own.getAttribute('aria-pressed') === 'true' ? undefined : own.click()
  const place = bar.locator('[data-tools]').filter({ has: page.locator('svg') }).and(page.locator(`[data-tools*="${name}"]`)).first()
  if (await place.getAttribute('aria-pressed') !== 'true') await place.click()
  await place.click()
  await page.locator('#menu').getByRole('menuitem', { name, exact: false }).first().click()
}
const menu = async (page, top, item) => {
  await page.getByRole('menubar', { name: 'Image Studio menu' }).getByRole('menuitem', { name: top, exact: true }).click()
  await page.locator('#menu').getByRole('menuitem', { name: item }).first().click()
}
const setFg = (page, hex) => studio(page, (S, c) => S.setColors(c, S.bg), hex)
const close = (a, b, d = 12) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= d)

test('painting tools: brush, pencil, eraser, bucket and gradient change the pixels, and undo/redo step through them', async ({ page }) => {
  await openStudio(page)
  await setFg(page, '#ff0000')
  await tool(page, 'Brush')
  await drag(page, [40, 50], [160, 50])
  expect(close(await pixel(page, 100, 50), [255, 0, 0])).toBe(true)
  expect(await pixel(page, 100, 120)).toEqual([255, 255, 255, 255])
  // Shift+B cycles to the pencil, a hard 1-to-many pixel tip.
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Shift+B')
  await expect(page.getByRole('button', { name: 'Pencil', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await setFg(page, '#0000ff')
  await studio(page, S => { S.opts('pencil').size = 5 })
  await drag(page, [40, 150], [160, 150])
  expect(await pixel(page, 100, 150)).toEqual([0, 0, 255, 255])
  // The eraser on the background leaves it transparent.
  await page.keyboard.press('e')
  await drag(page, [80, 50], [120, 50])
  expect((await pixel(page, 100, 50))[3]).toBe(0)
  // Paint bucket (G cycles gradient → bucket) floods the white area with the foreground.
  await tool(page, 'Paint Bucket')
  await setFg(page, '#00ff00')
  await click(page, 300, 250)
  expect(await pixel(page, 300, 250)).toEqual([0, 255, 0, 255])
  expect(await pixel(page, 100, 150)).toEqual([0, 0, 255, 255]) // the pencil line is a different colour: not filled
  // Gradient from black to white across the picture.
  await studio(page, S => S.setColors('#000000', '#ffffff'))
  await tool(page, 'Gradient')
  await drag(page, [0, 280], [400, 280])
  const left = await pixel(page, 20, 280)
  const right = await pixel(page, 380, 280)
  expect(left[0]).toBeLessThan(40)
  expect(right[0]).toBeGreaterThan(215)
  // History: each step is listed; undo goes back one at a time, redo forward.
  const history = page.getByRole('list', { name: 'History' })
  await expect(history.getByRole('button')).toHaveText(['Open', 'Test picture', 'Brush', 'Pencil', 'Eraser', 'Paint Bucket', 'Gradient'], { useInnerText: true })
  await page.keyboard.press('ControlOrMeta+z')
  expect(await pixel(page, 300, 250)).toEqual([0, 255, 0, 255])
  expect(await pixel(page, 20, 280)).toEqual([0, 255, 0, 255])
  await page.keyboard.press('ControlOrMeta+Shift+z')
  expect((await pixel(page, 20, 280))[0]).toBeLessThan(40)
  await history.getByRole('button', { name: 'Brush' }).click()
  expect(await pixel(page, 100, 150)).toEqual([255, 255, 255, 255])
  expect(close(await pixel(page, 100, 50), [255, 0, 0])).toBe(true)
})

// Within one picture pixel: the test mouse of Firefox and WebKit moves by whole screen pixels.
const about = n => ({ asymmetricMatch: v => Math.abs(v - n) <= 1.5, toString: () => 'about ' + n })
test('selections limit painting; marquee, ellipse, wand, lasso, inverse, feather and the move tool work', async ({ page }) => {
  await openStudio(page)
  await tool(page, 'Rectangular Marquee')
  await drag(page, [50, 50], [150, 150])
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds)).toEqual({ x: about(50), y: about(50), w: about(100), h: about(100) })
  await setFg(page, '#ff0000')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Alt+Backspace') // fill the selection with the foreground
  expect(await pixel(page, 100, 100)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 200, 100)).toEqual([255, 255, 255, 255])
  // Inverse, then fill: only outside changes.
  await page.keyboard.press('ControlOrMeta+Shift+i')
  await studio(page, S => S.setColors('#0000ff', S.bg))
  await page.keyboard.press('Alt+Backspace')
  expect(await pixel(page, 200, 100)).toEqual([0, 0, 255, 255])
  expect(await pixel(page, 100, 100)).toEqual([255, 0, 0, 255])
  await page.keyboard.press('ControlOrMeta+d')
  expect(await studio(page, S => S.doc.selection)).toBe(null)
  // The magic wand picks the red square only.
  await tool(page, 'Magic Wand')
  await click(page, 100, 100)
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds)).toEqual({ x: about(50), y: about(50), w: about(100), h: about(100) })
  // Move tool with a selection lifts the pixels and drops them 100 px to the right.
  await tool(page, 'Move')
  await drag(page, [100, 100], [200, 100])
  expect(await pixel(page, 200, 100)).toEqual([255, 0, 0, 255])
  expect((await pixel(page, 70, 100))[3]).toBe(0) // the hole left behind
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds.x)).toEqual(about(150))
  // Ellipse marquee: the corner of its box is outside the ellipse.
  await tool(page, 'Elliptical Marquee')
  await drag(page, [250, 150], [350, 250])
  expect(await studio(page, S => [S.doc.selection.mask[200 * 400 + 300], S.doc.selection.mask[152 * 400 + 252]])).toEqual([255, 0])
  // Lasso: a freehand triangle.
  await tool(page, 'Lasso')
  const [ax, ay] = await point(page, 20, 280)
  await page.mouse.move(ax, ay)
  await page.mouse.down()
  for (const [x, y] of [[60, 200], [100, 280], [20, 280]]) { const [cx, cy] = await point(page, x, y); await page.mouse.move(cx, cy, { steps: 4 }) }
  await page.mouse.up()
  expect(await studio(page, S => S.doc.selection.mask[270 * 400 + 60])).toBeGreaterThan(200)
  // Feather softens the edge.
  await menu(page, 'Select', 'Feather…')
  await page.locator('.studio-dialog').getByLabel('Pixels').fill('6')
  await page.locator('.studio-dialog').getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => studio(page, S => S.history.entries.at(-1).label)).toBe('Feather')
  const edge = await studio(page, S => S.doc.selection.mask[279 * 400 + 60])
  expect(edge).toBeGreaterThan(0)
  expect(edge).toBeLessThan(255)
})

test('retouch tools: clone stamp copies, blur and smudge soften, dodge lightens and burn darkens', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => {
    const g = S.doc.layers[0].canvas.getContext('2d')
    g.fillStyle = '#000000'; g.fillRect(0, 0, 200, 300)
    g.fillStyle = '#808080'; g.fillRect(200, 200, 200, 100)
    S.doc.layers[0].v++
    S.commit('Two halves')
  })
  // Clone: Alt-click the black half, paint on the white half.
  await tool(page, 'Clone Stamp')
  await click(page, 100, 100, { alt: true })
  await drag(page, [300, 60], [310, 60], { steps: 2 })
  expect((await pixel(page, 305, 60))[0]).toBeLessThan(30)
  // Blur across the black/white edge makes it grey.
  await tool(page, 'Blur')
  await studio(page, S => { S.opts('blur').strength = 100; S.opts('blur').size = 30 })
  await drag(page, [200, 120], [200, 150], { steps: 6 })
  const blurred = (await pixel(page, 200, 135))[0]
  expect(blurred).toBeGreaterThan(20)
  expect(blurred).toBeLessThan(235)
  // Dodge lightens the grey; burn darkens it.
  await tool(page, 'Dodge')
  await drag(page, [250, 250], [260, 250], { steps: 3 })
  expect((await pixel(page, 255, 250))[0]).toBeGreaterThan(140)
  await tool(page, 'Burn')
  await drag(page, [350, 250], [360, 250], { steps: 3 })
  expect((await pixel(page, 355, 250))[0]).toBeLessThan(115)
  // Smudge drags black into white.
  await tool(page, 'Smudge')
  await studio(page, S => { S.opts('smudge').strength = 90 })
  await drag(page, [180, 40], [240, 40], { steps: 10 })
  expect((await pixel(page, 215, 40))[0]).toBeLessThan(230)
  await tool(page, 'Sharpen')
  await drag(page, [195, 250], [205, 250], { steps: 3 })
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Sharpen')
})

test('type, shapes, crop, eyedropper, zoom and hand tools', async ({ page }) => {
  await openStudio(page)
  await tool(page, 'Type')
  await click(page, 40, 100)
  const box = page.getByRole('textbox', { name: 'Type text' })
  await box.fill('Hello')
  await box.press('ControlOrMeta+Enter')
  await expect(page.getByRole('list', { name: 'Layers' })).toContainText('Hello')
  expect(await studio(page, S => S.doc.layers.at(-1).text.text)).toBe('Hello')
  // The type options follow onto the selected text layer.
  await sheet(page, 'Tool options')
  await page.getByRole('toolbar', { name: 'Tool options' }).getByLabel('Size', { exact: true }).fill('120')
  await page.getByRole('toolbar', { name: 'Tool options' }).getByLabel('Size', { exact: true }).press('Enter')
  await page.getByRole('toolbar', { name: 'Tool options' }).getByLabel('Size', { exact: true }).blur()
  await expect.poll(() => studio(page, S => S.doc.layers.at(-1).text.size)).toBe(120)
  // Rectangle and star shapes become their own layers.
  await setFg(page, '#123456')
  await tool(page, 'Rectangle')
  await drag(page, [250, 30], [350, 90])
  expect(await pixel(page, 300, 60)).toEqual([0x12, 0x34, 0x56, 255])
  await tool(page, 'Star')
  await drag(page, [250, 150], [350, 250])
  expect(await studio(page, S => S.doc.layers.map(l => l.name).slice(-2))).toEqual(['Rectangle', 'Star'])
  // Eyedropper picks the rectangle's colour into the foreground.
  await setFg(page, '#000000')
  await tool(page, 'Eyedropper')
  await click(page, 300, 60)
  expect(await studio(page, S => S.fg)).toBe('#123456')
  // Zoom in with the zoom tool, out with Alt.
  const z = await studio(page, S => S.zoom)
  await tool(page, 'Zoom')
  await click(page, 200, 150)
  expect(await studio(page, S => S.zoom)).toBeGreaterThan(z * 1.4)
  await click(page, 200, 150, { alt: true })
  expect(Math.abs((await studio(page, S => S.zoom)) - z)).toBeLessThan(0.01)
  await page.keyboard.press('ControlOrMeta+0')
  // Crop to 200 × 100 with Enter.
  await tool(page, 'Crop')
  await drag(page, [100, 50], [300, 150])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Enter')
  await sheet(page, 'Layers')
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([200, 100])
  expect(await studio(page, S => S.doc.layers.every(l => l.canvas.width === 200 && l.canvas.height === 100))).toBe(true)
})

test('adjustments and filters preview live, cancel restores, OK applies; Ctrl+F repeats the last filter', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => { const g = S.doc.layers[0].canvas.getContext('2d'); g.fillStyle = '#806040'; g.fillRect(0, 0, 400, 300); S.doc.layers[0].v++; S.commit('Brown') })
  await menu(page, 'Adjust', 'Invert')
  expect(await pixel(page, 10, 10)).toEqual([0x7f, 0x9f, 0xbf, 255])
  await page.keyboard.press('ControlOrMeta+z')
  // Levels: moving the input white point brightens while the dialog is open; Cancel puts it back.
  await menu(page, 'Adjust', 'Levels…')
  const dlg = page.locator('.studio-dialog')
  await dlg.getByLabel('Input white', { exact: true }).fill('160')
  await expect.poll(async () => (await pixel(page, 10, 10))[0]).toBe(204) // 128 / 160 × 255
  await dlg.getByRole('button', { name: 'Cancel' }).click()
  expect(await pixel(page, 10, 10)).toEqual([0x80, 0x60, 0x40, 255])
  // Hue/Saturation with OK: -100 saturation is grey.
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+u')
  await dlg.getByLabel('Saturation', { exact: true }).fill('-100')
  await dlg.getByRole('button', { name: 'OK' }).click()
  const grey = await pixel(page, 10, 10)
  expect(Math.abs(grey[0] - grey[2])).toBeLessThan(3)
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Hue/Saturation')
  // Curves: the dialog has a curve editor; dragging the white point down darkens.
  await page.keyboard.press('ControlOrMeta+m')
  const curve = dlg.locator('.studio-curve')
  const cb = await curve.boundingBox()
  await page.mouse.move(cb.x + cb.width - 2, cb.y + 2)
  await page.mouse.down()
  await page.mouse.move(cb.x + cb.width - 2, cb.y + cb.height / 2, { steps: 4 })
  await page.mouse.up()
  await dlg.getByRole('button', { name: 'OK' }).click()
  expect((await pixel(page, 10, 10))[0]).toBeLessThan(grey[0] - 20)
  // Every adjustment and filter in the menus runs without error on a busy image.
  await studio(page, S => { const g = S.doc.layers[0].canvas.getContext('2d'); for (let x = 0; x < 400; x += 20) { g.fillStyle = x % 40 ? '#ffffff' : '#000000'; g.fillRect(x, 0, 20, 300) } S.doc.layers[0].v++; S.commit('Stripes') })
  for (const item of ['Posterize…', 'Threshold…', 'Sepia…', 'Vibrance…', 'Exposure…', 'Color Balance…', 'Brightness/Contrast…', 'Shadows/Highlights…', 'Photo Filter…']) {
    await menu(page, 'Adjust', item)
    await dlg.getByRole('button', { name: 'OK' }).click()
  }
  for (const item of ['Auto Tone', 'Black & White', 'Gradient Map (foreground → background)']) await menu(page, 'Adjust', item)
  for (const item of ['Emboss', 'Find Edges']) await menu(page, 'Filter', item)
  for (const item of ['Motion Blur…', 'Unsharp Mask…', 'Add Noise…', 'Mosaic…', 'Vignette…', 'High Pass…', 'Reduce Noise (Median)…', 'Twirl…']) {
    await menu(page, 'Filter', item)
    await dlg.getByRole('button', { name: 'OK' }).click()
  }
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Twirl')
  await page.getByRole('list', { name: 'History' }).getByRole('button', { name: 'Stripes' }).click() // back to a clean stripe edge
  expect(await pixel(page, 19, 10)).toEqual([0, 0, 0, 255])
  await menu(page, 'Filter', 'Gaussian Blur…')
  await dlg.getByLabel('Radius', { exact: true }).fill('6')
  await dlg.getByRole('button', { name: 'OK' }).click()
  const soft = (await pixel(page, 19, 10))[0]
  expect(soft).toBeGreaterThan(40)
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+f')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Gaussian Blur')
})

test('layers: new, duplicate, hide, lock, blend, opacity, masks, styles, arrange, merge and flatten', async ({ page }) => {
  await openStudio(page)
  const layers = page.getByRole('list', { name: 'Layers' })
  await page.getByRole('button', { name: 'New layer' }).click()
  await setFg(page, '#ff0000')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Alt+Backspace')
  expect(await pixel(page, 10, 10)).toEqual([255, 0, 0, 255])
  // Opacity 50% shows the white below through it.
  await page.getByLabel('Layer opacity').fill('50')
  await page.getByLabel('Layer opacity').dispatchEvent('change')
  expect(close(await pixel(page, 10, 10), [255, 128, 128], 3)).toBe(true)
  await page.getByLabel('Layer opacity').fill('100')
  await page.getByLabel('Layer opacity').dispatchEvent('change')
  // Multiply over white is the colour itself; over black it is black.
  await page.getByLabel('Blend mode').selectOption('multiply')
  expect(await pixel(page, 10, 10)).toEqual([255, 0, 0, 255])
  // Hide and show.
  await layers.getByRole('button', { name: 'Hide Layer 1' }).click()
  expect(await pixel(page, 10, 10)).toEqual([255, 255, 255, 255])
  await layers.getByRole('button', { name: 'Show Layer 1' }).click()
  // Locked layers refuse paint.
  await layers.getByRole('button', { name: 'Lock Layer 1' }).click()
  await tool(page, 'Brush')
  await setFg(page, '#00ff00')
  await drag(page, [100, 100], [200, 100])
  await expect(page.getByRole('status').filter({ hasText: 'is locked' })).toBeVisible()
  expect(await pixel(page, 150, 100)).toEqual([255, 0, 0, 255])
  await layers.getByRole('button', { name: 'Unlock Layer 1' }).click()
  // A mask from a selection hides everything outside it; painting black on the mask hides more.
  await tool(page, 'Rectangular Marquee')
  await drag(page, [0, 0], [200, 300])
  await menu(page, 'Layer', 'Add mask from selection')
  await page.keyboard.press('ControlOrMeta+d')
  expect(await pixel(page, 300, 10)).toEqual([255, 255, 255, 255])
  expect(await pixel(page, 100, 10)).toEqual([255, 0, 0, 255])
  await page.getByRole('button', { name: 'Paint on layer mask' }).click()
  await tool(page, 'Brush')
  await setFg(page, '#000000')
  await drag(page, [50, 150], [150, 150])
  expect(await pixel(page, 100, 150)).toEqual([255, 255, 255, 255])
  await page.getByRole('button', { name: 'Paint on layer mask' }).click()
  // Layer style: a stroke appears around the visible part.
  await page.getByRole('button', { name: 'Layer style' }).click()
  const dlg = page.locator('.studio-dialog')
  await dlg.getByRole('checkbox', { name: 'Stroke' }).check()
  await dlg.getByLabel('Stroke width', { exact: true }).fill('10')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(layers).toContainText('fx')
  expect(close(await pixel(page, 205, 10), [0, 0, 0], 40)).toBe(true)
  // Duplicate, arrange, merge down, flatten.
  await page.getByRole('button', { name: 'Duplicate layer' }).click()
  await expect(layers.locator('li')).toHaveCount(3)
  await expect(layers.locator('li').first()).toContainText('Layer 1 copy')
  await page.getByRole('button', { name: 'Move layer down' }).click()
  expect(await studio(page, S => S.doc.layers.map(l => l.name))).toEqual(['Background', 'Layer 1 copy', 'Layer 1'])
  await page.getByRole('button', { name: 'Merge down' }).click()
  await expect(layers.locator('li')).toHaveCount(2)
  await menu(page, 'Layer', 'Flatten image')
  await expect(layers.locator('li')).toHaveCount(1)
  expect(await pixel(page, 100, 10)).toEqual([255, 0, 0, 255])
  await page.getByRole('button', { name: 'Delete layer' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'at least one layer' })).toBeVisible()
})

test('image menu: size, canvas size, rotate and flip; files: open, place, save and reopen a project, export PNG/JPG/WebP', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => { const g = S.doc.layers[0].canvas.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 100, 100); S.doc.layers[0].v++; S.commit('Corner') })
  await menu(page, 'Image', 'Rotate 90° clockwise')
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([300, 400])
  expect(await pixel(page, 250, 50)).toEqual([255, 0, 0, 255])
  await menu(page, 'Image', 'Flip canvas horizontal')
  expect(await pixel(page, 50, 50)).toEqual([255, 0, 0, 255])
  await menu(page, 'Image', 'Image Size…')
  const dlg = page.locator('.studio-dialog')
  await dlg.getByLabel('Width').fill('150')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([150, 200])
  await menu(page, 'Image', 'Canvas Size…')
  await dlg.getByLabel('Width').fill('250')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => studio(page, S => S.doc.width)).toBe(250)
  // Place a picture as its own layer (from a file), then save the project and reopen it.
  const chooser = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Place image as layer…')
  await (await chooser).setFiles({ name: 'red.png', mimeType: 'image/png', buffer: RED_PNG })
  await expect(page.getByRole('list', { name: 'Layers' })).toContainText('red')
  const saved = page.waitForEvent('download')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+s')
  const project = await saved
  expect(project.suggestedFilename()).toBe('ocade-image.ocadeimg')
  const text = await (await project.createReadStream()).toArray().then(b => Buffer.concat(b).toString())
  await menu(page, 'Layer', 'Flatten image')
  await expect(page.getByRole('list', { name: 'Layers' }).locator('li')).toHaveCount(1)
  const opener = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Open image…')
  await (await opener).setFiles({ name: 'mine.ocadeimg', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect(page.getByRole('list', { name: 'Layers' }).locator('li')).toHaveCount(2)
  expect(await studio(page, S => [S.doc.width, S.doc.height, S.doc.layers.map(l => l.name)])).toEqual([250, 200, ['Background', 'red']])
  // Opening a picture makes a new image its size.
  const opener2 = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Open image…')
  await (await opener2).setFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: RED_PNG })
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([4, 4])
  const webp = await page.evaluate(() => document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'))
  if (!webp) { // Safari cannot write WebP: the app says so instead of saving a PNG under that name
    await menu(page, 'File', 'Export WebP')
    await expect(page.getByText('This browser cannot make a WEBP')).toBeVisible()
  }
  for (const [item, name] of [['Export PNG', 'ocade-image.png'], ['Export JPG', 'ocade-image.jpg'], ...(webp ? [['Export WebP', 'ocade-image.webp']] : [])]) {
    const file = page.waitForEvent('download')
    await menu(page, 'File', item)
    expect((await file).suggestedFilename()).toBe(name)
  }
  // The picture is kept on this device: a reload brings it back.
  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await sheet(page, 'Layers')
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height]).catch(() => null)).toEqual([4, 4])
})

test('AI creates a picture by using the tools step by step, edits it by words, and adds photo layers', async ({ page }) => {
  const backend = await openStudio(page, 'pro', null)
  await sheet(page, 'Describe')
  await page.getByLabel('Describe the image').fill('Golden hour over the hills')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Done: 9 of 10 steps/ })).toBeVisible()
  expect(await studio(page, S => [S.doc.width, S.doc.height, S.doc.layers.map(l => l.name)])).toEqual([600, 400, ['Background', 'Sun', 'Hills', 'Title', 'Photo: a red sports car']])
  expect(await studio(page, S => S.doc.layers[1].style.glow.on)).toBe(true)
  expect(close(await pixel(page, 300, 330), [6, 78, 59], 30)).toBe(false) // covered by the photo layer
  await sheet(page, 'Layers')
  await page.getByRole('button', { name: 'Hide Photo: a red sports car' }).click()
  expect(close(await pixel(page, 300, 320), [6, 78, 59], 30)).toBe(true) // the brush-painted hills
  // Edit by words: the picture is attached, the AI picks the Sun layer and shifts its hue.
  const before = await pixel(page, 300, 160)
  await sheet(page, 'Describe')
  await page.getByLabel('Describe the image').fill('make the sun green')
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Done: 2 of 2/ })).toBeVisible()
  const edit = backend.calls.studioEdit.messages[0]
  expect(edit.files[0].type).toBe('image/jpeg')
  expect(edit.text).toContain('"Sun"')
  const after = await pixel(page, 300, 160)
  expect(after[1]).toBeGreaterThan(before[1] + 40)
  // A photo layer straight from the prompt, and a clear message when photo generation is down.
  await sheet(page, 'Describe')
  await page.getByLabel('Describe the image').fill('a mountain lake')
  await page.getByRole('button', { name: 'Photo layer' }).click()
  await sheet(page, 'Layers')
  await expect(page.getByRole('list', { name: 'Layers' })).toContainText('Photo: a mountain lake')
  backend.calls.imageDown = true
  await sheet(page, 'Describe')
  await page.getByLabel('Describe the image').fill('another photo')
  await page.getByRole('button', { name: 'Photo layer' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Photo generation is not available' })).toBeVisible()
  // One history entry per AI run, so one undo removes the whole edit.
  await sheet(page, 'Layers')
  const labels = await page.getByRole('list', { name: 'History' }).getByRole('button').allInnerTexts()
  expect(labels).toContain('AI picture')
  expect(labels).toContain('AI edit')
  expect(labels).toContain('AI photo')
})

test('Simple mode: a prompt and one-click fixes for the whole picture; Pro shows the full editor', async ({ page }) => {
  await openStudio(page, 'simple')
  await expect(page.getByRole('menubar', { name: 'Image Studio menu' })).toBeHidden()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeHidden()
  await studio(page, S => {
    const g = S.doc.layers[0].canvas.getContext('2d'); g.fillStyle = '#c04020'; g.fillRect(0, 0, 400, 300); S.doc.layers[0].v++
    S.doc.layers.push({ ...S.doc.layers[0], id: 77, name: 'Extra', canvas: document.createElement('canvas') }); S.commit('Two layers')
  })
  await page.getByRole('group', { name: 'Quick fixes' }).getByRole('button', { name: 'Black & white' }).click()
  const p = await pixel(page, 10, 10)
  expect(p[0]).toBe(p[1])
  expect(p[1]).toBe(p[2])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await pixel(page, 10, 10)).toEqual([0xc0, 0x40, 0x20, 255])
  await page.getByRole('group', { name: 'Quick fixes' }).getByRole('button', { name: 'Square crop' }).click()
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([300, 300])
  await page.getByRole('group', { name: 'Quick fixes' }).getByRole('button', { name: 'Add text' }).click()
  await page.locator('#ask-input').fill('Sale')
  await page.locator('#ask-ok').click()
  await expect.poll(() => studio(page, S => S.doc.layers.find(l => l.text)?.text.text)).toBe('Sale')
  const png = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  expect((await png).suggestedFilename()).toBe('ocade-image.png')
  await page.getByRole('radio', { name: 'Pro' }).click()
  await expect(page.getByRole('menubar', { name: 'Image Studio menu' })).toBeVisible()
const bar = page.getByRole('toolbar', { name: 'Tools' })
  expect((await bar.locator('[data-tools]').evaluateAll(all => all.flatMap(b => b.dataset.tools.split('|')))).length).toBe(36) // every tool has a place
  for (const name of ['Swap colours', 'Default colours', 'Quick Mask', 'Paint on layer mask']) await expect(bar.getByRole('button', { name })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('ocade.studio.mode'))).toBe('pro')
})

test('a design from the earlier Image Studio opens as layers', async ({ page }) => {
  await mockBackend(page)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('ocade.studio', JSON.stringify({ width: 500, height: 500, background: '#000000', layers: [
      { type: 'rect', name: 'Box', x: 100, y: 100, w: 100, h: 100, fill: '#ff0000' }, { type: 'text', name: 'Title', x: 50, y: 400, text: 'Old', size: 40, fill: '#ffffff' }] }))
  })
  await page.goto('/app#/studio')
  await expect.poll(() => studio(page, S => S.doc.layers.map(l => l.name)).catch(() => [])).toEqual(['Background', 'Box', 'Title'])
  expect(await pixel(page, 150, 150)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 400, 100)).toEqual([0, 0, 0, 255])
})

test('repair tools: spot healing, content-aware fill, select subject and remove background', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => {
    const g = S.doc.layers[0].canvas.getContext('2d')
    g.fillStyle = '#3366cc'; g.fillRect(0, 0, 400, 300)
    g.fillStyle = '#000000'; g.fillRect(95, 95, 10, 10) // a speck to heal
    g.fillStyle = '#ffff00'; g.fillRect(250, 100, 60, 60) // an object to remove
    S.doc.layers[0].v++
    S.commit('Scene')
  })
  await tool(page, 'Spot Healing Brush')
  await drag(page, [98, 100], [102, 100], { steps: 2 })
  expect(close(await pixel(page, 100, 100), [0x33, 0x66, 0xcc], 20)).toBe(true)
  // Content-aware fill: select the yellow square (with a margin) and rebuild it from the blue around it.
  await tool(page, 'Rectangular Marquee')
  await drag(page, [244, 94], [316, 166])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Shift+Backspace')
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Content-Aware Fill')
  expect(close(await pixel(page, 280, 130), [0x33, 0x66, 0xcc], 20)).toBe(true)
  // Select Subject finds the object on a plain background.
  await studio(page, S => { const g = S.doc.layers[0].canvas.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(150, 100, 100, 100); S.doc.layers[0].v++; S.commit('Subject') })
  await menu(page, 'Select', 'Subject')
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds)).toEqual(expect.objectContaining({ x: expect.any(Number) }))
  const b = await studio(page, S => S.doc.selection.bounds)
  expect(Math.abs(b.x - 150)).toBeLessThan(3)
  expect(Math.abs(b.w - 100)).toBeLessThan(5)
  // Simple mode's Remove background leaves the subject on transparency.
  await page.getByRole('radio', { name: 'Simple' }).click()
  await page.getByRole('group', { name: 'Quick fixes' }).getByRole('button', { name: 'Remove background' }).click()
  expect((await pixel(page, 20, 20))[3]).toBe(0)
  expect(await pixel(page, 200, 150)).toEqual([255, 0, 0, 255])
})

const fillRect = (page, color, rect, layer = 0) => studio(page, (S, [c, [x, y, w, h], i]) => {
  const g = S.doc.layers[i].canvas.getContext('2d'); g.fillStyle = c; g.fillRect(x, y, w, h); S.doc.layers[i].v++; S.commit('Paint ' + c)
}, [color, rect, layer])
const dialog = page => page.locator('.studio-dialog')

test('layer groups and non-destructive adjustment layers survive saving and reopening', async ({ page }) => {
  await openStudio(page)
  await fillRect(page, '#ff0000', [0, 0, 400, 300])
  await page.getByRole('button', { name: 'New layer' }).click()
  await fillRect(page, '#0000ff', [100, 100, 100, 100], 1)
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+g')
  const layers = page.getByRole('list', { name: 'Layers' })
  await expect(layers).toContainText('Group 1')
  expect(await studio(page, S => S.doc.layers.map(l => [l.name, l.kind || 'pixels', l.group != null]))).toEqual([['Background', 'pixels', false], ['Layer 1', 'pixels', true], ['Group 1', 'group', false]])
  // The group's opacity applies to everything in it.
  await page.getByLabel('Layer opacity').fill('50')
  await page.getByLabel('Layer opacity').dispatchEvent('change')
  expect(close(await pixel(page, 150, 150), [128, 0, 128], 3)).toBe(true)
  // A Hue/Saturation adjustment layer greys everything below without touching those pixels.
  await menu(page, 'Layer', 'New adjustment layer…')
  await dialog(page).getByRole('button', { name: 'Next' }).click()
  await dialog(page).getByLabel('Saturation', { exact: true }).fill('-100')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await expect(layers).toContainText('Hue/Saturation')
  await expect.poll(async () => { const p = await pixel(page, 20, 20); return p[0] === p[1] && p[1] === p[2] }).toBe(true)
  expect(await studio(page, S => [...S.doc.layers[0].canvas.getContext('2d').getImageData(20, 20, 1, 1).data])).toEqual([255, 0, 0, 255])
  // Double-click it to change the setting later; hiding it brings the colour back.
  await layers.getByRole('button', { name: /^Hue\/Saturation( ◫)?$/ }).dblclick()
  await dialog(page).getByLabel('Saturation', { exact: true }).fill('0')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => pixel(page, 20, 20)).toEqual([255, 0, 0, 255])
  await layers.getByRole('button', { name: 'Hide Hue/Saturation' }).click()
  // Painting on a group or an adjustment layer explains what to do instead.
  await tool(page, 'Brush')
  await drag(page, [10, 10], [40, 10])
  await expect(page.getByRole('status').filter({ hasText: 'adjustment layer' })).toBeVisible()
  // Save, flatten, reopen: kinds, groups and settings come back.
  const saved = page.waitForEvent('download')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+s')
  const text = await (await (await saved).createReadStream()).toArray().then(b => Buffer.concat(b).toString())
  await menu(page, 'Layer', 'Flatten image')
  const opener = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Open image…')
  await (await opener).setFiles({ name: 'g.ocadeimg', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect.poll(() => studio(page, S => S.doc.layers.map(l => l.kind || 'pixels'))).toEqual(['pixels', 'pixels', 'group', 'adjust'])
  expect(await studio(page, S => S.doc.layers[1].group === S.doc.layers[2].id)).toBe(true)
  // Merge group: one pixel layer where the group was.
  await layers.getByRole('button', { name: 'Group 1', exact: true }).click()
  await menu(page, 'Layer', 'Merge group')
  expect(await studio(page, S => S.doc.layers.map(l => l.name))).toEqual(['Background', 'Group 1', 'Hue/Saturation'])
  expect(close(await pixel(page, 150, 150), [128, 0, 128], 3)).toBe(true)
})

test('free transform with handles: scale, move, rotate, skew; Escape cancels and Enter applies', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'New layer' }).click()
  await fillRect(page, '#00aa00', [50, 50, 100, 100], 1)
  await menu(page, 'Edit', 'Free Transform (handles)')
  await expect(page.getByRole('button', { name: 'Free Transform', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // Bottom-right corner from (150,150) to (200,200): proportional scale about the centre, ×2.
  await drag(page, [150, 150], [200, 200])
  expect(await pixel(page, 195, 195)).toEqual([0, 0xaa, 0, 255])
  expect(await pixel(page, 5, 5)).toEqual([0, 0xaa, 0, 255])
  await page.keyboard.press('Escape')
  expect(await pixel(page, 195, 195)).toEqual([255, 255, 255, 255])
  // Move from inside, then rotate 45° from outside the box with Shift (15° steps).
  await menu(page, 'Edit', 'Free Transform (handles)')
  await drag(page, [100, 100], [200, 150])
  expect(await pixel(page, 245, 190)).toEqual([0, 0xaa, 0, 255])
  await drag(page, [320, 150], [320, 250], { shift: true })
  expect((await pixel(page, 200 + 68, 150))[1]).toBeGreaterThan(100) // a rotated square reaches further along the axis
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Enter')
  await sheet(page, 'Layers')
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Free Transform')
  // Skew: Ctrl-drag the top edge sideways.
  await menu(page, 'Edit', 'Free Transform (handles)')
  const before = await studio(page, S => S.doc.layers[1].canvas.toDataURL())
  await page.keyboard.down('ControlOrMeta')
  const box = await studio(page, S => { const c = S.doc.layers[1].canvas.getContext('2d').getImageData(0, 0, 400, 300).data; let top = 300, l = 400, r = 0; for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) if (c[(y * 400 + x) * 4 + 3]) { top = Math.min(top, y); l = Math.min(l, x); r = Math.max(r, x) } return [top, (l + r) / 2] })
  await drag(page, [box[1], box[0]], [box[1] + 40, box[0]])
  await page.keyboard.up('ControlOrMeta')
  await page.keyboard.press('Enter')
  expect(await studio(page, S => S.doc.layers[1].canvas.toDataURL())).not.toBe(before)
})

test('liquify pushes, bloats and puckers pixels under the brush', async ({ page }) => {
  await openStudio(page)
  await fillRect(page, '#000000', [195, 0, 10, 300])
  await fillRect(page, '#000000', [90, 140, 20, 20])
  await tool(page, 'Liquify')
  // Forward warp carries the line along with the brush.
  await drag(page, [195, 60], [240, 60], { steps: 10 })
  expect((await pixel(page, 240, 60))[0]).toBeLessThan(128)
  expect((await pixel(page, 200, 60))[0]).toBe(255)
  // Bloat grows the dot.
  await studio(page, S => { S.opts('liquify').mode = 'bloat'; S.opts('liquify').size = 60 })
  expect((await pixel(page, 100, 125))[0]).toBe(255)
  await drag(page, [100, 150], [101, 150], { steps: 12 })
  expect((await pixel(page, 100, 136))[0]).toBeLessThan(128)
  // Pucker on the line makes it thinner in the middle.
  await studio(page, S => { S.opts('liquify').mode = 'pucker' })
  await drag(page, [200, 240], [201, 240], { steps: 12 })
  expect((await pixel(page, 196, 240))[0]).toBeGreaterThan(128)
})

test('rulers and guides: a guide from the ruler and from the menu, and selections snap to them', async ({ page }) => {
  await openStudio(page)
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+r')
  const vRuler = page.getByLabel('Vertical ruler: drag right to add a guide')
  await expect(vRuler).toBeVisible()
  await menu(page, 'View', 'New guide…')
  await dialog(page).getByLabel('Position (px)').fill('120')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => studio(page, S => S.doc.guides)).toEqual([{ axis: 'x', at: 120 }])
  // Drag from the top ruler down into the picture: a horizontal guide.
  await page.locator('.studio-view').evaluate(v => v.scrollIntoView({ block: 'start' }))
  await page.evaluate(() => document.querySelector('#page').scrollBy(0, -80)) // clear of the sticky header
  const h = await page.getByLabel('Horizontal ruler: drag down to add a guide').boundingBox()
  const r = await page.locator('.studio-overlay').boundingBox()
  const y = r.y + (80 / 300) * r.height
  await page.mouse.move(h.x + 60, h.y + 10)
  await page.mouse.down()
  await page.mouse.move(h.x + 60, y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => studio(page, S => S.doc.guides.length)).toBe(2)
  expect(Math.abs((await studio(page, S => S.doc.guides[1].at)) - 80)).toBeLessThan(3)
  // A marquee started 3 px from the guides snaps onto them.
  await tool(page, 'Rectangular Marquee')
  await drag(page, [117, 77], [220, 200])
  await expect.poll(() => studio(page, S => [S.doc.selection.bounds.x, Math.abs(S.doc.selection.bounds.y - S.doc.guides[1].at) < 1])).toEqual([120, true])
  await menu(page, 'View', 'Clear guides')
  expect(await studio(page, S => S.doc.guides)).toEqual([])
})

test('channels panel shows one channel, limits adjustments to it, and loads it as a selection; Quick Mask edits the selection', async ({ page }) => {
  await openStudio(page)
  await fillRect(page, '#c86432', [0, 0, 400, 300])
  const channels = page.getByRole('list', { name: 'Channels' })
  await channels.getByRole('button', { name: 'Green', exact: true }).click()
  expect(await pixel(page, 10, 10)).toEqual([0x64, 0x64, 0x64, 255])
  await menu(page, 'Adjust', 'Invert')
  await channels.getByRole('button', { name: 'RGB', exact: true }).click()
  expect(await pixel(page, 10, 10)).toEqual([0xc8, 0x9b, 0x32, 255])
  await fillRect(page, '#ff0000', [0, 0, 200, 300])
  await channels.getByRole('button', { name: 'Load Red as selection' }).click()
  expect(await studio(page, S => [S.doc.selection.mask[10], S.doc.selection.mask[300]])).toEqual([255, 0xc8])
  // Quick Mask: select a box, paint black over its left half, leave Quick Mask: only the right half stays selected.
  await tool(page, 'Rectangular Marquee')
  await drag(page, [100, 100], [300, 200])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('q')
  await expect(page.getByRole('button', { name: 'Quick Mask' })).toHaveAttribute('aria-pressed', 'true')
  await setFg(page, '#000000')
  await tool(page, 'Brush')
  await studio(page, S => { Object.assign(S.opts('brush'), { size: 120, hardness: 100 }) })
  await drag(page, [150, 150], [160, 150])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('q')
  expect(await studio(page, S => [S.doc.selection.mask[150 * 400 + 155], S.doc.selection.mask[150 * 400 + 280]])).toEqual([0, 255])
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Quick Mask')
})

test('brush presets, saved presets, pattern fill, defined patterns and the Levels histogram', async ({ page }) => {
  await openStudio(page)
  await tool(page, 'Brush')
  await sheet(page, 'Tool options')
  await page.getByLabel('Brush preset').selectOption('Soft round')
  expect(await studio(page, S => S.opts('brush'))).toEqual(expect.objectContaining({ size: 60, hardness: 0, opacity: 100 }))
  await page.getByRole('button', { name: 'Save preset' }).click()
  await page.locator('#ask-input').fill('My soft')
  await page.locator('#ask-ok').click()
  await expect(page.getByLabel('Brush preset').locator('option', { hasText: 'My soft' })).toHaveCount(1)
  // Fill with the checker pattern: 8 px squares alternate.
  await menu(page, 'Edit', 'Fill…')
  await dialog(page).getByLabel('Contents').selectOption('p')
  await dialog(page).locator('select').nth(1).selectOption('Checker')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => pixel(page, 2, 2)).toEqual([0, 0, 0, 255])
  expect(await pixel(page, 10, 2)).toEqual([255, 255, 255, 255])
  // Define a pattern from a selection, then fill with it.
  await fillRect(page, '#ff00ff', [0, 0, 400, 300])
  await fillRect(page, '#00ffff', [0, 0, 5, 10])
  // Exactly 10 by 10: on a phone's small picture a dragged corner that near the edge snaps to it.
  await studio(page, S => {
    const { width: w, height: h } = S.doc
    const path = new Path2D()
    path.rect(0, 0, 10, 10)
    S.doc.selection = { mask: Uint8Array.from({ length: w * h }, (_, i) => (i % w < 10 && i < w * 10 ? 255 : 0)), path, bounds: { x: 0, y: 0, w: 10, h: 10 } }
  })
  await menu(page, 'Edit', 'Define Pattern…')
  await page.locator('#ask-input').fill('Duo')
  await page.locator('#ask-ok').click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved the pattern' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+d')
  await menu(page, 'Edit', 'Fill…')
  await dialog(page).getByLabel('Contents').selectOption('p')
  await dialog(page).locator('select').nth(1).selectOption('Duo')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => pixel(page, 102, 102)).toEqual([0, 255, 255, 255])
  expect(await pixel(page, 107, 102)).toEqual([255, 0, 255, 255])
  await menu(page, 'Adjust', 'Levels…')
  await expect(dialog(page).getByRole('img', { name: 'Histogram of brightness' })).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
})

test('touch: one finger paints, two fingers pinch to zoom and pan', async ({ page, hasTouch, browserName }) => {
  test.skip(!hasTouch, 'touch gestures run on the phone project')
  await openStudio(page)
  await setFg(page, '#ff0000')
  await tool(page, 'Brush')
  // Chrome takes real fingers through its debugger. The other engines get the same pointer events from the page.
  const cdp = browserName === 'chromium' && await page.context().newCDPSession(page)
  const fingers = ([type, points]) => {
    const t = (globalThis.fingers ||= { down: [], on: document.elementFromPoint(...(points[0] || [0, 0])) })
    t.on.setPointerCapture = () => {} // made-up fingers cannot be captured
    const send = (name, [x, y], id) => t.on.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerId: 100 + id, pointerType: 'touch', isPrimary: !id, clientX: x, clientY: y, buttons: 1 }))
    if (type === 'touchEnd') { t.down.forEach((p, id) => send('pointerup', p, id)); return void delete globalThis.fingers }
    t.down = points
    points.forEach((p, id) => send(type === 'touchStart' ? 'pointerdown' : 'pointermove', p, id))
  }
  const touch = (type, points) => cdp ? cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) }) : page.evaluate(fingers, [type, points])
  const [ax, ay] = await point(page, 100, 100)
  const [bx] = await point(page, 200, 100)
  await touch('touchStart', [[ax, ay]])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[ax + ((bx - ax) * i) / 6, ay]])
  await touch('touchEnd', [])
  expect(close(await pixel(page, 150, 100), [255, 0, 0])).toBe(true)
  const z = await studio(page, S => S.zoom)
  const [cx, cy] = await point(page, 200, 150)
  await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - 20 - i * 15, cy], [cx + 20 + i * 15, cy]])
  await touch('touchEnd', [])
  expect(await studio(page, S => S.zoom)).toBeGreaterThan(z * 2)
  expect(await studio(page, S => S.history.entries.at(-1).label)).toBe('Brush') // the pinch painted nothing
  const scroll = await page.locator('.studio-stage').evaluate(s => s.scrollLeft)
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]])
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[cx - 40 - i * 20, cy], [cx + 40 - i * 20, cy]])
  await touch('touchEnd', [])
  expect(await page.locator('.studio-stage').evaluate(s => s.scrollLeft)).toBeGreaterThan(scroll + 40)
})

test('channels: paint only the red channel, hide a channel in the view, alpha channel and thumbnails', async ({ page }) => {
  await openStudio(page)
  await fillRect(page, '#c86432', [0, 0, 400, 300])
  const channels = page.getByRole('list', { name: 'Channels' })
  await expect(channels.locator('.studio-chan-thumb')).toHaveCount(5)
  await channels.getByRole('button', { name: 'Red', exact: true }).click()
  await setFg(page, '#000000')
  await tool(page, 'Brush')
  await studio(page, S => { Object.assign(S.opts('brush'), { size: 80, hardness: 100, opacity: 100 }) })
  await drag(page, [100, 100], [120, 100])
  const layerPx = () => studio(page, S => [...S.doc.layers[S.doc.active].canvas.getContext('2d').getImageData(110, 100, 1, 1).data])
  // Only red was painted; green and blue stayed.
  expect(await layerPx()).toEqual([0, 0x64, 0x32, 255])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await layerPx()).toEqual([0xc8, 0x64, 0x32, 255])
  await channels.getByRole('button', { name: 'RGB', exact: true }).click()
  // Hide green: the view drops it, the pixels keep it.
  await channels.getByRole('button', { name: 'Hide Green channel' }).click()
  expect(await pixel(page, 10, 10)).toEqual([0xc8, 0, 0x32, 255])
  expect(await layerPx()).toEqual([0xc8, 0x64, 0x32, 255])
  await channels.getByRole('button', { name: 'Show all colour channels' }).click()
  expect(await pixel(page, 10, 10)).toEqual([0xc8, 0x64, 0x32, 255])
  // Alpha shows the active layer's transparency: an opaque layer is white.
  await channels.getByRole('button', { name: 'Alpha', exact: true }).click()
  expect(await pixel(page, 10, 10)).toEqual([255, 255, 255, 255])
})

test('guides: the Move tool drags one guide, double-click sets its position, dragging it off the picture deletes it', async ({ page }) => {
  await openStudio(page)
  await menu(page, 'View', 'New guide…')
  await dialog(page).getByLabel('Position (px)').fill('120')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await menu(page, 'View', 'New guide…')
  await dialog(page).getByLabel('Orientation').selectOption('y')
  await dialog(page).getByLabel('Position (px)').fill('80')
  await dialog(page).getByRole('button', { name: 'OK' }).click()
  await tool(page, 'Move')
  await drag(page, [120, 200], [220, 200])
  await expect.poll(() => studio(page, S => S.doc.guides.map(g => [g.axis, Math.abs(g.at - (g.axis === 'x' ? 220 : 80)) < 3]))).toEqual([['x', true], ['y', true]])
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Move Guide')
  const [hx, hy] = await point(page, 221, 200)
  await page.mouse.move(hx, hy)
  await expect(page.locator('.studio-overlay')).toHaveCSS('cursor', 'col-resize')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await studio(page, S => S.doc.guides[0].at)).toBe(120)
  // Double-click the horizontal guide and type a position.
  const [cx, cy] = await point(page, 300, 80)
  await page.mouse.dblclick(cx, cy)
  await dialog(page).getByLabel(/Horizontal guide position/).fill('150')
  await dialog(page).getByRole('button', { name: 'Move guide' }).click()
  await expect.poll(() => studio(page, S => S.doc.guides[1].at)).toBe(150)
  // Any tool with Ctrl held grabs a guide; dropping it outside the picture deletes it.
  await tool(page, 'Brush')
  await page.keyboard.down('ControlOrMeta')
  await drag(page, [120, 50], [-30, 50]) // further out is beyond a phone's screen
  await page.keyboard.up('ControlOrMeta')
  await expect.poll(() => studio(page, S => S.doc.guides)).toEqual([{ axis: 'y', at: 150 }])
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Delete Guide')
})

test('filter gallery, extra adjustments, extended blend modes and the sponge, colour replacement, erasers, red eye and ruler tools', async ({ page }) => {
  await openStudio(page, 'pro', [60, 40])
  const dlg = page.getByRole('dialog')
  // Every new filter and adjustment is in the menus and runs.
  for (const item of ['Box Blur…', 'Radial Blur…', 'Surface Blur…', 'Smart Sharpen…', 'Pinch…', 'Spherize…', 'Ripple…', 'Wave…', 'ZigZag…', 'Polar Coordinates…',
    'Shear…', 'Offset…', 'Dust & Scratches…', 'Color Halftone…', 'Crystallize…', 'Pointillize…', 'Fibers…', 'Lens Flare…', 'Lighting Effects…', 'Extrude…',
    'Oil Paint…', 'Tiles…', 'Trace Contour…', 'Wind…', 'Poster Edges…', 'Maximum…', 'Minimum…', 'Custom…']) {
    await menu(page, 'Filter', item)
    await dlg.getByRole('button', { name: 'OK' }).click()
  }
  for (const item of ['Average', 'Despeckle', 'Facet', 'Fragment', 'Mezzotint', 'Diffuse', 'Solarize']) await menu(page, 'Filter', item)
  for (const item of ['Channel Mixer…', 'Selective Color…', 'Replace Color…', 'Color Lookup…', 'HDR Toning…', 'Match Color (to a warm tone)…']) {
    await menu(page, 'Adjust', item)
    await dlg.getByRole('button', { name: 'OK' }).click()
  }
  for (const item of ['Desaturate', 'Equalize']) await menu(page, 'Adjust', item)
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Equalize')

  // Clouds fills the layer with a smooth noise between foreground and background.
  await menu(page, 'Filter', 'Clouds')
  await dlg.getByRole('button', { name: 'OK' }).click()
  const greys = new Set()
  for (const x of [5, 20, 40, 55]) greys.add((await pixel(page, x, 20))[0])
  expect(greys.size).toBeGreaterThan(1)

  // Linear Dodge (Add) and Subtract: pixel maths on a mid-grey base under a mid-grey layer.
  const blended = {}
  for (const mode of ['linear-dodge', 'subtract', 'hard-mix', 'darker-color']) {
    await studio(page, (S, mode) => {
      const fill = hex => { const c = document.createElement('canvas'); c.width = S.doc.width; c.height = S.doc.height; const g = c.getContext('2d'); g.fillStyle = hex; g.fillRect(0, 0, c.width, c.height); return c }
      S.doc.layers = [{ ...S.doc.layers[0], id: 1, canvas: fill('#606060'), v: 1, blend: 'source-over', opacity: 1, group: null, mask: null },
        { ...S.doc.layers[0], id: 2, canvas: fill('#404040'), v: 1, blend: mode, opacity: 1, name: 'Top', group: null, mask: null }]
      S.doc.active = 1
      S.commit('Blend ' + mode)
    }, mode)
    blended[mode] = (await pixel(page, 1, 1))[0]
  }
  expect(blended).toEqual({ 'linear-dodge': 0xa0, subtract: 0x20, 'hard-mix': 0, 'darker-color': 0x40 })
  await page.getByRole('combobox', { name: 'Blend mode' }).selectOption({ label: 'Vivid Light' })

  // Sponge desaturates, Colour Replacement takes the foreground hue, Background Eraser clears similar colour,
  // Magic Eraser clears a region, Red Eye darkens red, and the Ruler measures.
  await studio(page, S => {
    const c = document.createElement('canvas'); c.width = S.doc.width; c.height = S.doc.height
    const g = c.getContext('2d'); g.fillStyle = '#e02020'; g.fillRect(0, 0, c.width, c.height)
    S.doc.layers = [{ ...S.doc.layers[0], id: 1, canvas: c, v: 5, blend: 'source-over', opacity: 1 }]; S.doc.active = 0; S.commit('Red')
  })
  await tool(page, 'Sponge')
  await drag(page, [10, 10], [14, 12])
  const sponged = await pixel(page, 12, 11)
  expect(sponged[0] - sponged[1]).toBeLessThan(0xe0 - 0x20)
  await setFg(page, '#2060e0')
  await tool(page, 'Color Replacement')
  await drag(page, [30, 10], [34, 12])
  const replaced = await pixel(page, 32, 11)
  expect(replaced[2]).toBeGreaterThan(replaced[0])
  await tool(page, 'Red Eye')
  await drag(page, [48, 30], [48, 30], { steps: 1 })
  expect((await pixel(page, 48, 30))[0]).toBeLessThan(0xe0)
  await tool(page, 'Background Eraser')
  await drag(page, [10, 30], [14, 32])
  expect((await pixel(page, 12, 31))[3]).toBeLessThan(255)
  await tool(page, 'Magic Eraser')
  await drag(page, [55, 5], [55, 5], { steps: 1 })
  expect((await pixel(page, 58, 2))[3]).toBe(0)
  await tool(page, 'Ruler')
  await drag(page, [0, 0], [30, 40])
  await expect(page.locator('.studio-status, [role=status]').filter({ hasText: /L (49|50|51)\.\d px/ }).first()).toBeVisible()
})

test('layered PSD export and open, clipping masks, selection commands, actions, trim, rotation, auto contrast and modes', async ({ page }) => {
  await openStudio(page, 'pro', [40, 30])
  const dlg = page.getByRole('dialog')
  const fill = (S, hex, rect) => { const c = document.createElement('canvas'); c.width = S.doc.width; c.height = S.doc.height; const g = c.getContext('2d'); g.fillStyle = hex; g.fillRect(...rect); return c }
  // Two layers: a red square on white, and a blue layer clipped to it.
  await studio(page, (S, src) => {
    const fill = new Function('return ' + src)()
    S.doc.layers = [{ ...S.doc.layers[0], id: 1, name: 'Paper', canvas: fill(S, '#ffffff', [0, 0, 40, 30]), v: 1, blend: 'source-over', opacity: 1, group: null, mask: null },
      { ...S.doc.layers[0], id: 2, name: 'Square', canvas: fill(S, '#ff0000', [10, 10, 10, 10]), v: 1, blend: 'source-over', opacity: 1, group: null, mask: null },
      { ...S.doc.layers[0], id: 3, name: 'Tint', canvas: fill(S, '#0000ff', [0, 0, 40, 30]), v: 1, blend: 'source-over', opacity: 1, group: null, mask: null }]
    S.doc.active = 2
    S.commit('Layers')
  }, fill.toString())
  expect(await pixel(page, 2, 2)).toEqual([0, 0, 255, 255])
  await menu(page, 'Layer', 'Create Clipping Mask')
  expect(await pixel(page, 2, 2)).toEqual([255, 255, 255, 255])
  expect(await pixel(page, 12, 12)).toEqual([0, 0, 255, 255])

  // The layered .psd keeps names, the clip flag and pixels, and opens again as layers.
  const saved = page.waitForEvent('download')
  await menu(page, 'File', 'Export layered PSD')
  const psd = await saved
  expect(psd.suggestedFilename()).toBe('ocade-image.psd')
  const bytes = Buffer.concat(await (await psd.createReadStream()).toArray())
  expect(bytes.subarray(0, 4).toString()).toBe('8BPS')
  await menu(page, 'Layer', 'Flatten image')
  const opener = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Open image…')
  await (await opener).setFiles({ name: 'layers.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: bytes })
  await expect.poll(() => studio(page, S => S.doc.layers.map(l => [l.name, !!l.clip]))).toEqual([['Paper', false], ['Square', false], ['Tint', true]])
  expect(await pixel(page, 12, 12)).toEqual([0, 0, 255, 255])
  expect(await pixel(page, 2, 2)).toEqual([255, 255, 255, 255])

  // Select: wand on the square, Similar, Border, Save and Load.
  await studio(page, S => { S.doc.active = 1 })
  await tool(page, 'Magic Wand')
  await drag(page, [12, 12], [12, 12], { steps: 1 })
  await menu(page, 'Select', 'Similar')
  const count = () => studio(page, S => S.doc.selection.mask.reduce((a, b) => a + (b > 127), 0))
  const kept = await count()
  expect(kept).toBeGreaterThan(0)
  await menu(page, 'Select', 'Save Selection…')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(dlg).toBeHidden()
  await menu(page, 'Select', 'Border…')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(dlg).toBeHidden()
  await expect.poll(count).not.toBe(kept)
  await menu(page, 'Select', 'Load Selection…')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(count).toBe(kept)
  await menu(page, 'Select', 'Deselect')

  // Actions: record Invert, play it back on another layer.
  await studio(page, S => { S.doc.active = 0 })
  await menu(page, 'Actions', 'Start recording')
  await menu(page, 'Adjust', 'Invert')
  await menu(page, 'Actions', 'Stop recording')
  expect(await pixel(page, 2, 2)).toEqual([0, 0, 0, 255])
  await menu(page, 'Actions', 'Play Action 1 (1 steps)')
  expect(await pixel(page, 2, 2)).toEqual([255, 255, 255, 255])

  // Image: grayscale mode, arbitrary rotation grows the canvas, trim shrinks it to the pixels.
  await menu(page, 'Image', 'Grayscale')
  const g = await pixel(page, 12, 12)
  expect(g[0]).toBe(g[2])
  await menu(page, 'Image', 'Arbitrary rotation…')
  await dlg.getByLabel('Angle (degrees, clockwise)').fill('45')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => studio(page, S => S.doc.width)).toBeGreaterThan(40)
  const rw = await studio(page, S => S.doc.width)
  await menu(page, 'Image', 'Trim transparent edges')
  await expect.poll(() => studio(page, S => S.doc.width)).toBeLessThanOrEqual(rw)
  await menu(page, 'Image', 'Auto Contrast')
  await menu(page, 'Image', 'Indexed Color (web palette, dithered)')
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Indexed Color')
})

test('layer styles: colour and gradient overlay, inner shadow, inner glow, bevel and fill opacity', async ({ page }) => {
  await openStudio(page, 'pro', [40, 30])
  await studio(page, S => {
    const c = document.createElement('canvas'); c.width = S.doc.width; c.height = S.doc.height
    const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(10, 5, 20, 20)
    S.doc.layers.push({ ...S.doc.layers[0], id: 9, name: 'Box', canvas: c, v: 1, style: {}, group: null, mask: null })
    S.doc.active = 1; S.commit('Box')
  })
  const set = style => studio(page, (S, st) => { S.doc.layers[1].style = st; S.doc.layers[1].v++; S.render() }, style)
  await set({ overlay: { on: true, color: '#00ff00' } })
  expect(await pixel(page, 20, 15)).toEqual([0, 255, 0, 255])
  await set({ gradient: { on: true, from: '#000000', to: '#ffffff', angle: 0 } })
  const left = (await pixel(page, 11, 15))[0], right = (await pixel(page, 28, 15))[0]
  expect(right).toBeGreaterThan(left + 60)
  await set({ fill: 0 })
  expect(await pixel(page, 20, 15)).toEqual([255, 255, 255, 255])
  await set({ inner: { on: true, color: '#000000', blur: 4, x: 3, y: 3 } })
  expect((await pixel(page, 11, 6))[0]).toBeLessThan(0x80)
  await set({ bevel: { on: true, size: 6, depth: 300, angle: 120 } })
  const lit = await pixel(page, 11, 6), dark = await pixel(page, 28, 23)
  expect(lit[0]).toBeGreaterThan(dark[0])
  await set({ innerGlow: { on: true, color: '#ffff00', blur: 10 } })
  const glow = await pixel(page, 10, 15)
  expect(glow[2]).toBeLessThan(glow[0])
  // The dialog has every style.
  await menu(page, 'Layer', 'Layer style…')
  for (const name of ['Inner shadow', 'Inner glow', 'Bevel & Emboss', 'Color overlay', 'Gradient overlay']) await expect(page.getByRole('dialog').getByText(name, { exact: true })).toBeVisible()
  await page.getByRole('dialog').getByLabel('Color overlay').check()
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Layer Style')
})

test('pen paths select, fill and stroke; perspective, distort and warp reshape a layer', async ({ page }) => {
  await openStudio(page, 'pro', [60, 40])
  const dlg = page.getByRole('dialog')
  await tool(page, 'Pen')
  for (const [x, y] of [[10, 10], [50, 10], [50, 30], [10, 30], [10, 10]]) await drag(page, [x, y], [x, y], { steps: 1 })
  expect(await studio(page, S => [S.pen.points.length, S.pen.closed])).toEqual([4, true])
  await menu(page, 'Paths', 'Make Selection from path')
  const sel = await studio(page, S => S.doc.selection.mask.reduce((a, b) => a + (b > 127), 0))
  expect(sel).toBeGreaterThan(700)
  expect(sel).toBeLessThan(900)
  await menu(page, 'Select', 'Deselect')
  await setFg(page, '#ff0000')
  await menu(page, 'Paths', 'Fill Path (foreground)')
  expect(await pixel(page, 30, 20)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 5, 5)).toEqual([255, 255, 255, 255])
  await setFg(page, '#0000ff')
  await menu(page, 'Paths', 'Stroke Path (foreground)')
  expect((await pixel(page, 30, 10))[2]).toBeGreaterThan(200)
  // Perspective narrows the top: the top-left corner becomes transparent, the bottom stays.
  await menu(page, 'Edit', 'Perspective…')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(async () => (await pixel(page, 1, 1))[3]).toBe(0)
  expect((await pixel(page, 1, 38))[3]).toBe(255)
  await menu(page, 'Edit', 'Distort (four corners)…')
  await dlg.getByLabel('Top-left X').fill('20')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Distort')
  await menu(page, 'Edit', 'Warp…')
  await dlg.getByLabel('Style').selectOption('bulge')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Warp')
})

test('Generative Fill puts the generated picture only inside the selection; Generative Expand grows the canvas and fills the new edge', async ({ page }) => {
  await openStudio(page, 'pro', [60, 40])
  await page.route('**/functions/v1/ocade-app/image', route => route.fulfill({ json: { image: 'data:image/png;base64,' + RED_PNG.toString('base64') } }))
  const dlg = page.getByRole('dialog')
  await tool(page, 'Rectangular Marquee')
  await drag(page, [10, 10], [30, 30])
  await menu(page, 'Edit', 'Generative Fill (AI)…')
  await dlg.getByLabel('What to put in the selection').fill('a red balloon')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Generative Fill')
  const red = await pixel(page, 20, 20)
  expect(red[0]).toBeGreaterThan(red[1] + 100)
  expect(await pixel(page, 40, 35)).toEqual([255, 255, 255, 255])
  await menu(page, 'Select', 'Deselect')
  await menu(page, 'Edit', 'Generative Expand (AI)…')
  await dlg.getByLabel('Pixels to add on each side').fill('10')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Generative Expand')
  expect(await studio(page, S => [S.doc.width, S.doc.height])).toEqual([80, 60])
  expect(await pixel(page, 2, 2)).toEqual(red)
  expect(await pixel(page, 50, 45)).toEqual([255, 255, 255, 255])
})

// ---------- work that must not get lost ----------
const open = async (page, file) => {
  const chooser = page.waitForEvent('filechooser')
  await menu(page, 'File', 'Open image…')
  await (await chooser).setFiles(file)
}
/** Alpha of the active layer's own pixels. */
const alphaAt = (page, spots) => studio(page, (S, spots) => spots.map(([x, y]) => S.doc.layers[S.doc.active].canvas.getContext('2d').getImageData(x, y, 1, 1).data[3]), spots)

test('nothing is lost past the edge: moving a layer out and back, and moving what was cut by the old edge', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'New layer' }).click()
  await fillRect(page, '#ff0000', [100, 100, 100, 100], 1)
  await studio(page, S => { S.snap = false }) // a phone's zoom makes 8 screen pixels wide
  await tool(page, 'Move')
  await drag(page, [150, 150], [350, 150]) // now 300..400: half of the square's right side has room, none is cut
  await drag(page, [350, 150], [395, 150]) // 345..445: 45 pixels are past the edge
  expect(await pixel(page, 350, 150)).toEqual([255, 0, 0, 255])
  await drag(page, [380, 150], [135, 150])
  expect(await pixel(page, 102, 150)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 197, 150)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 205, 150)).toEqual([255, 255, 255, 255])
  // It also survives saving: out, save, reopen, back.
  await drag(page, [150, 150], [385, 150])
  await expect(page.getByText('Saved on this device')).toBeVisible()
  await page.reload()
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await sheet(page, 'Layers')
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await expect.poll(() => studio(page, S => S.doc.layers.length).catch(() => 0)).toBe(2)
  await studio(page, S => { S.snap = false })
  await tool(page, 'Move')
  await drag(page, [380, 150], [145, 150])
  expect(await pixel(page, 197, 150)).toEqual([255, 0, 0, 255])
})

test('a feathered selection fades fills, deletes, copies and masks instead of cutting them hard', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'New layer' }).click()
  await tool(page, 'Rectangular Marquee')
  await studio(page, S => { S.opts('marquee').feather = 20 })
  await drag(page, [100, 50], [300, 250])
  await studio(page, S => { S.opts('marquee').feather = 0 })
  const soft = async () => {
    const [out, edge, inside] = await alphaAt(page, [[60, 150], [100, 150], [200, 150]])
    expect(out).toBeLessThan(12)
    expect(edge).toBeGreaterThan(80); expect(edge).toBeLessThan(180)
    expect(inside).toBeGreaterThan(250)
  }
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Alt+Backspace')
  await soft()
  await menu(page, 'Layer', 'Layer via Copy')
  expect((await alphaAt(page, [[100, 150]]))[0]).toBeLessThan(100) // half of a half
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  // Delete out of a full layer leaves the opposite.
  await studio(page, S => { const g = S.doc.layers[1].canvas.getContext('2d'); g.fillRect(0, 0, 400, 300); S.doc.layers[1].v++ })
  await page.keyboard.press('Delete')
  const [out, edge, inside] = await alphaAt(page, [[60, 150], [100, 150], [200, 150]])
  expect(out).toBeGreaterThan(243); expect(edge).toBeGreaterThan(80); expect(edge).toBeLessThan(180); expect(inside).toBeLessThan(5)
  await menu(page, 'Layer', 'Add mask from selection')
  const m = await studio(page, S => [60, 100, 200].map(x => S.doc.layers[1].mask.getContext('2d').getImageData(x, 150, 1, 1).data[3]))
  expect(m[0]).toBeLessThan(12); expect(m[1]).toBeGreaterThan(80); expect(m[1]).toBeLessThan(180); expect(m[2]).toBeGreaterThan(250)
})

test('type stays type after a cancelled filter, a crop, a new canvas size, a move and an even scale', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => { S.fg = '#ff0000'; S.snap = false })
  await tool(page, 'Type')
  await click(page, 100, 150)
  await expect(page.locator('.studio-type')).toBeFocused()
  await page.keyboard.type('Hi')
  await page.keyboard.press('Escape')
  const dlg = page.locator('.studio-dialog')
  await menu(page, 'Filter', 'Gaussian Blur…')
  await dlg.getByRole('button', { name: 'Cancel' }).click()
  const type = () => studio(page, S => { const l = S.doc.layers.find(l => l.text); return l && [Math.round(l.text.x), Math.round(l.text.y), Math.round(l.text.size)] })
  expect(await type()).toEqual([100, 150, 72])
  await menu(page, 'Image', 'Canvas Size…')
  await dlg.getByLabel('Width').fill('500')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(type).toEqual([150, 150, 72])
  await menu(page, 'Image', 'Image Size…')
  await dlg.getByLabel('Height').fill('600') // the other side follows while typing
  await expect(dlg.getByLabel('Width')).toHaveValue('1000')
  await dlg.getByRole('button', { name: 'OK' }).click()
  await expect.poll(type).toEqual([300, 300, 144])
  await tool(page, 'Move')
  await drag(page, [500, 500], [520, 510])
  await expect.poll(type).toEqual([320, 310, 144])
  // A filter that is applied turns it into pixels, and undo brings the type back.
  await menu(page, 'Adjust', 'Invert')
  expect(await type()).toBeFalsy()
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await type()).toEqual([320, 310, 144])
})

test('free transform: Apply and Cancel buttons, only the selected part, and choosing another tool keeps the change', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'New layer' }).click()
  await fillRect(page, '#00aa00', [50, 50, 100, 100], 1)
  await menu(page, 'Edit', 'Free Transform (handles)')
  await sheet(page, 'Tool options')
  const bar = page.getByRole('toolbar', { name: 'Tool options' })
  await expect(bar).not.toContainText('object')
  await drag(page, [100, 100], [200, 100])
  await bar.getByRole('button', { name: 'Cancel' }).click()
  expect(await pixel(page, 60, 100)).toEqual([0, 0xaa, 0, 255])
  await drag(page, [100, 100], [200, 100])
  await bar.getByRole('button', { name: 'Apply' }).click()
  expect(await pixel(page, 60, 100)).toEqual([255, 255, 255, 255])
  expect(await pixel(page, 240, 100)).toEqual([0, 0xaa, 0, 255])
  // Only the selected left half moves down.
  await tool(page, 'Rectangular Marquee')
  await drag(page, [140, 40], [200, 160])
  await menu(page, 'Edit', 'Free Transform (handles)')
  await drag(page, [175, 100], [175, 220])
  await tool(page, 'Brush')
  await sheet(page, 'Layers')
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Free Transform')
  expect(await pixel(page, 175, 100)).toEqual([255, 255, 255, 255])
  expect(await pixel(page, 175, 220)).toEqual([0, 0xaa, 0, 255])
  expect(await pixel(page, 225, 100)).toEqual([0, 0xaa, 0, 255])
})

test('merging keeps what is seen: clipped layers, adjustment layers and hidden groups', async ({ page }) => {
  await openStudio(page, 'pro', [40, 30])
  await studio(page, S => {
    const base = S.doc.layers[0]
    const make = (id, name, color, rect, more = {}) => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(...rect); return { ...base, id, name, canvas: c, v: 1, group: null, clip: false, ...more } }
    S.doc.layers = [make(1, 'Paper', '#ffffff', [0, 0, 40, 30]), make(2, 'Square', '#ff0000', [10, 10, 10, 10]), make(3, 'Tint', '#0000ff', [0, 0, 40, 30], { clip: true }),
      make(4, 'Inside', '#00ff00', [0, 0, 5, 5], { group: 5 }), make(5, 'Folder', '#000000', [0, 0, 0, 0], { kind: 'group', visible: false })]
    S.doc.active = 2
    S.commit('Layers')
  })
  expect(await pixel(page, 12, 12)).toEqual([0, 0, 255, 255])
  await page.getByRole('button', { name: 'Merge down' }).click()
  expect(await pixel(page, 12, 12)).toEqual([0, 0, 255, 255])
  expect(await pixel(page, 2, 2)).toEqual([255, 255, 255, 255])
  // An adjustment layer merges into the layer below, and half-transparent pixels keep their transparency.
  await studio(page, S => { const l = S.doc.layers[1]; const g = l.canvas.getContext('2d'); g.clearRect(0, 0, 40, 30); g.fillStyle = 'rgba(0,0,255,.5)'; g.fillRect(10, 10, 10, 10); l.v++
    S.doc.layers.splice(2, 0, { ...l, id: 9, name: 'Invert', kind: 'adjust', adjust: { name: 'invert', params: {} }, mask: null, clip: false }); S.doc.active = 2; S.doc.layers[0].visible = false; S.commit('Invert') })
  expect(close(await pixel(page, 12, 12), [255, 255, 0, 128], 3)).toBe(true)
  expect((await pixel(page, 12, 12))[3]).toBeLessThan(131)
  await page.getByRole('button', { name: 'Merge down', exact: true }).click()
  expect((await alphaAt(page, [[12, 12]]))[0]).toBeLessThan(131)
  await menu(page, 'Layer', 'Merge visible')
  expect(await studio(page, S => S.doc.layers.map(l => l.name).sort())).toEqual(['Folder', 'Inside', 'Merged', 'Paper'])
})

test('a .psd from another program keeps groups, hidden layers, masks and names; exported masks and groups come back', async ({ page }) => {
  await openStudio(page)
  await open(page, fileURLToPath(new URL('./fixtures/layered.psd', import.meta.url)))
  const tree = () => studio(page, S => S.doc.layers.map(l => [l.name, l.kind || 'pixels', l.visible, Math.round(l.opacity * 10), S.doc.layers.find(x => x.id === l.group)?.name || '']))
  const expected = [['Background', 'pixels', true, 10, ''], ['Masked blue', 'pixels', true, 10, ''], ['Secret green', 'pixels', true, 10, 'Hidden group'],
    ['Hidden group', 'group', false, 10, ''], ['रंग लाल', 'pixels', true, 10, 'Half group'], ['Half group', 'group', true, 5, '']]
  await expect.poll(tree).toEqual(expected)
  const looks = async () => {
    expect(await pixel(page, 20, 20)).toEqual([255, 255, 255, 255]) // the hidden group stays hidden
    expect(await pixel(page, 150, 150)).toEqual([0, 0, 255, 255])
    expect(await pixel(page, 250, 150)).toEqual([255, 255, 255, 255]) // masked away
    expect(close(await pixel(page, 380, 280), [255, 128, 128], 3)).toBe(true) // group at half opacity
  }
  await looks()
  const saved = page.waitForEvent('download')
  await menu(page, 'File', 'Export layered PSD')
  const bytes = Buffer.concat(await (await (await saved).createReadStream()).toArray())
  await menu(page, 'Layer', 'Flatten image')
  await open(page, { name: 'again.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: bytes })
  await expect.poll(tree).toEqual(expected)
  await looks()
})

test('wrong files get a clear answer, and wide pictures keep their proportions', async ({ page }) => {
  await openStudio(page)
  const say = page.getByRole('status')
  await open(page, { name: 'cut.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: Buffer.from('8BPS\0\u0001' + '\0'.repeat(30)) })
  await expect(say.filter({ hasText: 'cut.psd is damaged or cut off' })).toBeVisible()
  await open(page, { name: 'data.json', mimeType: 'application/json', buffer: Buffer.from('hello') })
  await expect(say.filter({ hasText: 'data.json is not an OCADE image project' })).toBeVisible()
  await open(page, { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('hello') })
  await expect(say.filter({ hasText: 'bad.png could not be read as a picture' })).toBeVisible()
  expect(await studio(page, S => [S.doc.width, S.doc.height])).toEqual([400, 300])
  const wide = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 10000; c.height = 50; c.getContext('2d').fillRect(0, 0, 10000, 50); return c.toDataURL().split(',')[1] }), 'base64')
  await open(page, { name: 'wide.png', mimeType: 'image/png', buffer: wide })
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([8000, 40])
})

test('a reload right after a stroke keeps it, an interrupted stroke is a step, and the picture before is under Recent pictures', async ({ page, browserName }) => {
  await openStudio(page)
  await expect(page.getByText('Saved on this device')).toBeVisible()
  await setFg(page, '#ff0000')
  await tool(page, 'Brush')
  await drag(page, [100, 100], [200, 100])
  if (browserName !== 'chromium') await expect(page.getByText('Saved on this device')).toBeVisible()
  await page.reload()
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await sheet(page, 'Layers')
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await expect.poll(() => pixel(page, 150, 100)).toEqual([255, 0, 0, 255])
  // The system takes the pointer away in the middle of a stroke.
  await tool(page, 'Brush')
  await page.locator('.studio-overlay').evaluate(o => {
    const r = o.getBoundingClientRect()
    o.setPointerCapture = () => {}
    const at = (type, x) => o.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'mouse', bubbles: true, clientX: r.x + x * r.width, clientY: r.y + r.height * 0.8 }))
    at('pointerdown', 0.1); at('pointermove', 0.3); at('pointercancel', 0.3); at('pointermove', 0.9)
  })
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Brush')
  expect(await pixel(page, 80, 240)).toEqual([0, 0, 0, 255])
  expect(await pixel(page, 340, 240)).toEqual([255, 255, 255, 255])
  await open(page, { name: 'tiny.png', mimeType: 'image/png', buffer: RED_PNG })
  await expect.poll(() => studio(page, S => S.doc.width)).toBe(4)
  await page.reload()
  await expect(page.locator('.studio-canvas')).toBeVisible()
  await sheet(page, 'Layers')
  await expect.poll(() => studio(page, S => S.doc.width).catch(() => 0)).toBe(4)
  await menu(page, 'File', 'Recent pictures…')
  const dlg = page.locator('.studio-dialog')
  await expect(dlg.getByRole('radio')).toHaveCount(1)
  await dlg.getByRole('button', { name: 'Open picture' }).click()
  await expect.poll(() => studio(page, S => S.doc.width)).toBe(400)
  expect(await pixel(page, 150, 100)).toEqual([255, 0, 0, 255])
})

test('one tool column with every tool in reach, Layers open and the rest folded, and one sheet at a time on a phone', async ({ page, hasTouch }) => {
  await mockBackend(page)
  await page.addInitScript(() => localStorage.setItem('ocade.studio.mode', 'pro'))
  await page.goto('/app#/studio')
  const bar = page.getByRole('toolbar', { name: 'Tools' })
  await expect(bar).toBeVisible()
  // Each button says its name and its key.
  for (const t of await bar.locator('[data-tools]').evaluateAll(all => all.map(b => [b.ariaLabel, b.title]))) expect(t[1]).toMatch(new RegExp('^' + t[0] + ' \\([A-Z]\\)'))
  // Pressing the chosen tool again offers the others of its place, and the place then shows the one picked.
  await bar.getByRole('button', { name: 'Brush', exact: true }).click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Pencil' }).click()
  await expect(bar.getByRole('button', { name: 'Pencil', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(bar.getByRole('button', { name: 'Brush', exact: true })).toHaveCount(0)
  const layers = page.getByRole('list', { name: 'Layers' }), options = page.getByRole('toolbar', { name: 'Tool options' }), ask = page.getByLabel('Describe the image')
  const seen = async (...want) => { for (const [i, l] of [options, layers, ask].entries()) await expect(l)[want.includes(i) ? 'toBeVisible' : 'toBeHidden']() }
  if (hasTouch) {
    const sheets = page.getByRole('group', { name: 'Panels' })
    await seen()
    await sheets.getByRole('button', { name: 'Tool options' }).click(); await seen(0)
    await sheets.getByRole('button', { name: 'Layers' }).click(); await seen(1)
    await sheets.getByRole('button', { name: 'Describe' }).click(); await seen(2)
    await sheets.getByRole('button', { name: 'Describe' }).click(); await seen()
    // The picture still fits what is left when a sheet is open.
    await sheets.getByRole('button', { name: 'Layers' }).click()
    await expect.poll(() => page.evaluate(() => { const [s, p] = ['.studio-stage', '.studio-sheet'].map(q => document.querySelector(q).getBoundingClientRect()); return p.top >= s.top && p.bottom <= s.bottom })).toBe(true)
  } else await seen(0, 1, 2)
  await expect(page.getByRole('list', { name: 'History' })).toBeHidden()
  await page.getByRole('heading', { name: 'History' }).click()
  await expect(page.getByRole('list', { name: 'History' })).toBeVisible()
  // The whole studio fits the window: nothing to scroll to reach a control.
  expect(await page.locator('#page').evaluate(p => p.scrollHeight - p.clientHeight)).toBeLessThanOrEqual(1)
})
