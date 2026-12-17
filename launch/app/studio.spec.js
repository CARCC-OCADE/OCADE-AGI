// Image Studio: a Photoshop-style raster editor (app/studio*.js) against the stubbed backend (app/mock.js).
// Pixels are read from the composited canvas, so every check is about what the person would see.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const RED_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGM4IafxHxkzkC4AAFaoINHFgNW/AAAAAElFTkSuQmCC', 'base64')

async function openStudio(page, mode = 'pro', size = [400, 300]) {
  const backend = await mockBackend(page)
  await page.addInitScript(m => localStorage.setItem('ocade.studio.mode', m), mode)
  await page.goto('/app#/studio')
  await expect(page.locator('.studio-canvas')).toBeVisible()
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
  return [box.x + (x / w) * box.width, box.y + (y / h) * box.height]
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
const tool = (page, name) => page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true }).click()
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
  await page.keyboard.press('Control+z')
  expect(await pixel(page, 300, 250)).toEqual([0, 255, 0, 255])
  expect(await pixel(page, 20, 280)).toEqual([0, 255, 0, 255])
  await page.keyboard.press('Control+Shift+z')
  expect((await pixel(page, 20, 280))[0]).toBeLessThan(40)
  await history.getByRole('button', { name: 'Brush' }).click()
  expect(await pixel(page, 100, 150)).toEqual([255, 255, 255, 255])
  expect(close(await pixel(page, 100, 50), [255, 0, 0])).toBe(true)
})

test('selections limit painting; marquee, ellipse, wand, lasso, inverse, feather and the move tool work', async ({ page }) => {
  await openStudio(page)
  await tool(page, 'Rectangular Marquee')
  await drag(page, [50, 50], [150, 150])
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds)).toEqual({ x: 50, y: 50, w: 100, h: 100 })
  await setFg(page, '#ff0000')
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Alt+Backspace') // fill the selection with the foreground
  expect(await pixel(page, 100, 100)).toEqual([255, 0, 0, 255])
  expect(await pixel(page, 200, 100)).toEqual([255, 255, 255, 255])
  // Inverse, then fill: only outside changes.
  await page.keyboard.press('Control+Shift+i')
  await studio(page, S => S.setColors('#0000ff', S.bg))
  await page.keyboard.press('Alt+Backspace')
  expect(await pixel(page, 200, 100)).toEqual([0, 0, 255, 255])
  expect(await pixel(page, 100, 100)).toEqual([255, 0, 0, 255])
  await page.keyboard.press('Control+d')
  expect(await studio(page, S => S.doc.selection)).toBe(null)
  // The magic wand picks the red square only.
  await tool(page, 'Magic Wand')
  await click(page, 100, 100)
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds)).toEqual({ x: 50, y: 50, w: 100, h: 100 })
  // Move tool with a selection lifts the pixels and drops them 100 px to the right.
  await tool(page, 'Move')
  await drag(page, [100, 100], [200, 100])
  expect(await pixel(page, 200, 100)).toEqual([255, 0, 0, 255])
  expect((await pixel(page, 70, 100))[3]).toBe(0) // the hole left behind
  await expect.poll(() => studio(page, S => S.doc.selection?.bounds.x)).toBe(150)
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
  await box.press('Control+Enter')
  await expect(page.getByRole('list', { name: 'Layers' })).toContainText('Hello')
  expect(await studio(page, S => S.doc.layers.at(-1).text.text)).toBe('Hello')
  // The type options follow onto the selected text layer.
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
  await page.keyboard.press('Control+0')
  // Crop to 200 × 100 with Enter.
  await tool(page, 'Crop')
  await drag(page, [100, 50], [300, 150])
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height])).toEqual([200, 100])
  expect(await studio(page, S => S.doc.layers.every(l => l.canvas.width === 200 && l.canvas.height === 100))).toBe(true)
})

test('adjustments and filters preview live, cancel restores, OK applies; Ctrl+F repeats the last filter', async ({ page }) => {
  await openStudio(page)
  await studio(page, S => { const g = S.doc.layers[0].canvas.getContext('2d'); g.fillStyle = '#806040'; g.fillRect(0, 0, 400, 300); S.doc.layers[0].v++; S.commit('Brown') })
  await menu(page, 'Adjust', 'Invert')
  expect(await pixel(page, 10, 10)).toEqual([0x7f, 0x9f, 0xbf, 255])
  await page.keyboard.press('Control+z')
  // Levels: moving the input white point brightens while the dialog is open; Cancel puts it back.
  await menu(page, 'Adjust', 'Levels…')
  const dlg = page.locator('.studio-dialog')
  await dlg.getByLabel('Input white', { exact: true }).fill('160')
  await expect.poll(async () => (await pixel(page, 10, 10))[0]).toBe(204) // 128 / 160 × 255
  await dlg.getByRole('button', { name: 'Cancel' }).click()
  expect(await pixel(page, 10, 10)).toEqual([0x80, 0x60, 0x40, 255])
  // Hue/Saturation with OK: -100 saturation is grey.
  await page.locator('.studio-stage').focus()
  await page.keyboard.press('Control+u')
  await dlg.getByLabel('Saturation', { exact: true }).fill('-100')
  await dlg.getByRole('button', { name: 'OK' }).click()
  const grey = await pixel(page, 10, 10)
  expect(Math.abs(grey[0] - grey[2])).toBeLessThan(3)
  await expect(page.getByRole('list', { name: 'History' }).getByRole('button').last()).toHaveText('Hue/Saturation')
  // Curves: the dialog has a curve editor; dragging the white point down darkens.
  await page.keyboard.press('Control+m')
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
  await page.keyboard.press('Control+f')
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
  await page.keyboard.press('Control+d')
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
  await page.keyboard.press('Control+s')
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
  for (const [item, name] of [['Export PNG', 'ocade-image.png'], ['Export JPG', 'ocade-image.jpg'], ['Export WebP', 'ocade-image.webp']]) {
    const file = page.waitForEvent('download')
    await menu(page, 'File', item)
    expect((await file).suggestedFilename()).toBe(name)
  }
  // The picture is kept on this device: a reload brings it back.
  await page.waitForTimeout(900)
  await page.reload()
  await expect.poll(() => studio(page, S => [S.doc.width, S.doc.height]).catch(() => null)).toEqual([4, 4])
})

test('AI creates a picture by using the tools step by step, edits it by words, and adds photo layers', async ({ page }) => {
  const backend = await openStudio(page, 'pro', null)
  await page.getByLabel('Describe the image').fill('Golden hour over the hills')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Done: 9 of 10 steps/ })).toBeVisible()
  expect(await studio(page, S => [S.doc.width, S.doc.height, S.doc.layers.map(l => l.name)])).toEqual([600, 400, ['Background', 'Sun', 'Hills', 'Title', 'Photo: a red sports car']])
  expect(await studio(page, S => S.doc.layers[1].style.glow.on)).toBe(true)
  expect(close(await pixel(page, 300, 330), [6, 78, 59], 30)).toBe(false) // covered by the photo layer
  await page.getByRole('button', { name: 'Hide Photo: a red sports car' }).click()
  expect(close(await pixel(page, 300, 320), [6, 78, 59], 30)).toBe(true) // the brush-painted hills
  // Edit by words: the picture is attached, the AI picks the Sun layer and shifts its hue.
  const before = await pixel(page, 300, 160)
  await page.getByLabel('Describe the image').fill('make the sun green')
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Done: 2 of 2/ })).toBeVisible()
  const edit = backend.calls.studioEdit.messages[0]
  expect(edit.files[0].type).toBe('image/jpeg')
  expect(edit.text).toContain('"Sun"')
  const after = await pixel(page, 300, 160)
  expect(after[1]).toBeGreaterThan(before[1] + 40)
  // A photo layer straight from the prompt, and a clear message when photo generation is down.
  await page.getByLabel('Describe the image').fill('a mountain lake')
  await page.getByRole('button', { name: 'Photo layer' }).click()
  await expect(page.getByRole('list', { name: 'Layers' })).toContainText('Photo: a mountain lake')
  backend.calls.imageDown = true
  await page.getByLabel('Describe the image').fill('another photo')
  await page.getByRole('button', { name: 'Photo layer' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Photo generation is not available' })).toBeVisible()
  // One history entry per AI run, so one undo removes the whole edit.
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
  await expect(page.getByRole('toolbar', { name: 'Tools' }).getByRole('button')).toHaveCount(30) // 26 tools + swap, default colours, mask painting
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
