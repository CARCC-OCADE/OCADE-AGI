// Image Studio (Beta): a Photoshop-style raster editor in the browser. Pixel layers with blend modes, opacity,
// masks and styles; Photoshop's tools and shortcuts; menus for files, editing, image, layers, selections, filters
// and view; adjustments and filters with live preview; a history to step back through. The AI works with the
// same tools: it answers a prompt with a tool script that the studio carries out step by step while the person
// watches (studio-ai.js), and every result stays ordinary, editable layers. Simple mode keeps it to a prompt and
// big one-click fixes for people who never opened an image editor. Nothing leaves the device except prompts (and,
// for "Edit picture", a small copy of the picture); exports carry no watermark.
import { keycap } from './detect.js'
import { icon, addIcons } from './icons.js'
import { STUDIO_ICONS, TOOL_ICON } from './studio-icons.js'
import { ADJUST, MASK, hex, histogram, onlyChannel, similar } from './studio-pixels.js'
import { MENU_FILTERS, MENU_ADJUST } from './studio-filters.js'
import { writePsd, readPsd } from './studio-psd.js'
import { perspective, warp, WARPS, pathShape } from './studio-warp.js'
import { BLENDS, canvas, cloneCanvas, newDoc, composite, flat, mergeDown, flatten, edit, visual, transformAll, transformLayer, selectionAlpha, combine, selectionFromMask,
  History, serialize, deserialize, loadImage, asImage, putPixels, drawText, mergeGroup, members, inside, nextId, layer, selectShape } from './studio-doc.js'
import { TOOLS, tool as toolById, toolForKey } from './studio-tools.js'
import * as ops from './studio-ops.js'
import * as keep from './studio-save.js'
import { CREATE_BRIEF, EDIT_BRIEF, script, legacy, run } from './studio-ai.js'

export { script }
addIcons(STUDIO_ICONS)
const MODE_KEY = 'ocade.studio.mode'
const PANEL_KEY = 'ocade.studio.panels' // which panels are open; Layers only until the person opens more
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '')
/** A shortcut as this computer's keyboard names it. */
const keysOf = k => (MAC ? k.replaceAll('Ctrl+', '⌘').replaceAll('Shift+', '⇧').replaceAll('Alt+', '⌥') : k)
/** The tool column: one place per shortcut, in Photoshop's order, with a line between the groups. */
const SLOTS = ['v', 'm', 'l', 'w', 'c', 'i', '-', 'j', 's', 'b', 'e', 'g', 'r', 'o', '-', 'p', 't', 'u', '-', 'h', 'z']
const OLD_KEY = 'ocade.studio' // the previous studio's vector design, carried over once
const SWATCHES = ['#000000', '#ffffff', '#7f7f7f', '#c3c3c3', '#ef4444', '#f97316', '#f59e0b', '#facc15', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4',
  '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#78350f', '#1e3a8a', '#064e3b', '#fde68a']
// Brush presets: Photoshop's starter set; people can save their own (kept in this browser).
const BRUSHES = [['Hard round', { size: 20, hardness: 100, opacity: 100 }], ['Soft round', { size: 60, hardness: 0, opacity: 100 }],
  ['Airbrush', { size: 120, hardness: 0, opacity: 15 }], ['Ink pen', { size: 4, hardness: 100, opacity: 100 }], ['Marker', { size: 30, hardness: 90, opacity: 60 }],
  ['Pastel', { size: 40, hardness: 40, opacity: 45 }]]
const BRUSH_KEY = 'ocade.studio.brushes'
const PATTERN_KEY = 'ocade.studio.patterns'
/** Built-in fill patterns, drawn as tiles. */
const PATTERNS = {
  Checker: g => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#000000'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8) },
  Stripes: g => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#111111'; g.fillRect(0, 0, 16, 6) },
  Dots: g => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#111111'; g.beginPath(); g.arc(8, 8, 4, 0, Math.PI * 2); g.fill() },
  Grid: g => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#888888'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 0, 1, 16) },
  Diagonal: g => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.strokeStyle = '#111111'; g.lineWidth = 3; g.beginPath(); g.moveTo(-4, 20); g.lineTo(20, -4); g.stroke() }
}
const alphaOf = img => Uint8Array.from({ length: img.width * img.height }, (_, p) => img.data[p * 4 + 3])
const tile = draw => { const c = canvas(16, 16); draw(c.getContext('2d')); return c }
/** Channel index in RGBA pixels; 'rgb' is the composite. */
const CHANNEL = { r: 0, g: 1, b: 2, a: 3 }
/** Tools whose strokes stay inside the one channel chosen in the Channels panel. */
const CHANNEL_TOOLS = new Set(['brush', 'pencil', 'eraser', 'bucket', 'gradient', 'clone', 'heal', 'blur', 'sharpen', 'smudge', 'dodge', 'burn'])
const SNAPS = new Set(['move', 'transform', 'marquee', 'ellipseMarquee', 'polyLasso', 'crop', 'gradient', 'rectShape', 'ellipseShape', 'lineShape', 'starShape', 'text'])
export const PRESETS = { 'Square 1080': [1080, 1080], 'Portrait 1080×1350': [1080, 1350], 'Story 1080×1920': [1080, 1920], 'HD 1920×1080': [1920, 1080],
  'A4 300 dpi': [2480, 3508], 'Small 800×600': [800, 600] }

const ADJUSTMENTS = [
  ['brightnessContrast', 'Brightness/Contrast…', '', [['brightness', 'Brightness', -150, 150, 0], ['contrast', 'Contrast', -50, 100, 0]]],
  ['levels', 'Levels…', 'Ctrl+L', [['inBlack', 'Input black', 0, 253, 0], ['inWhite', 'Input white', 2, 255, 255], ['gamma', 'Midtones', 0.1, 9.99, 1, 0.01], ['outBlack', 'Output black', 0, 255, 0], ['outWhite', 'Output white', 0, 255, 255]]],
  ['curves', 'Curves…', 'Ctrl+M', 'curve'],
  ['exposure', 'Exposure…', '', [['exposure', 'Exposure', -5, 5, 0, 0.05], ['offset', 'Offset', -0.5, 0.5, 0, 0.01], ['gamma', 'Gamma', 0.1, 9.99, 1, 0.01]]],
  ['vibrance', 'Vibrance…', '', [['vibrance', 'Vibrance', -100, 100, 0]]],
  ['hueSaturation', 'Hue/Saturation…', 'Ctrl+U', [['hue', 'Hue', -180, 180, 0], ['saturation', 'Saturation', -100, 100, 0], ['lightness', 'Lightness', -100, 100, 0]]],
  ['colorBalance', 'Color Balance…', 'Ctrl+B', [['tones', 'Tones', [['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights']], 'midtones'], ['cyanRed', 'Cyan ↔ Red', -100, 100, 0], ['magentaGreen', 'Magenta ↔ Green', -100, 100, 0], ['yellowBlue', 'Yellow ↔ Blue', -100, 100, 0]]],
  ['blackWhite', 'Black & White', 'Shift+Ctrl+U', null],
  ['sepia', 'Sepia…', '', [['amount', 'Amount', 0, 100, 100]]],
  ['invert', 'Invert', 'Ctrl+I', null],
  ['posterize', 'Posterize…', '', [['levels', 'Levels', 2, 64, 4]]],
  ['threshold', 'Threshold…', '', [['level', 'Level', 1, 255, 128]]],
  ['shadowsHighlights', 'Shadows/Highlights…', '', [['shadows', 'Shadows', 0, 100, 35], ['highlights', 'Highlights', 0, 100, 0]]],
  ['photoFilter', 'Photo Filter…', '', 'photo'],
  ['gradientMap', 'Gradient Map (foreground → background)', '', 'map'],
  ['autoTone', 'Auto Tone', 'Shift+Ctrl+L', null],
  ...MENU_ADJUST
]
const FILTERS = [
  ['gaussianBlur', 'Gaussian Blur…', [['radius', 'Radius', 0, 100, 4]]],
  ['motionBlur', 'Motion Blur…', [['angle', 'Angle', -90, 90, 0], ['distance', 'Distance', 1, 200, 12]]],
  ['sharpen', 'Unsharp Mask…', [['amount', 'Amount %', 1, 500, 100], ['radius', 'Radius', 0, 50, 1, 0.5]]],
  ['noise', 'Add Noise…', [['amount', 'Amount %', 0, 100, 20], ['mono', 'Monochromatic', true]]],
  ['pixelate', 'Mosaic…', [['size', 'Cell size', 2, 200, 12]]],
  ['emboss', 'Emboss', null],
  ['findEdges', 'Find Edges', null],
  ['vignette', 'Vignette…', [['amount', 'Amount', 0, 100, 50], ['size', 'Size', 0, 100, 50]]],
  ['highPass', 'High Pass…', [['radius', 'Radius', 1, 100, 4]]],
  ['median', 'Reduce Noise (Median)…', [['radius', 'Radius', 1, 3, 1]]],
  ['twirl', 'Twirl…', [['angle', 'Angle', -720, 720, 90]]]
]
/** [key, label, min, max, value, step] | [key, label, options, value] | [key, label, boolean] as form fields. */
const fieldsOf = list => list.map(([key, label, a, b, value, step = 1]) => Array.isArray(a) ? { key, label, type: 'select', options: a, value: b }
  : typeof a === 'boolean' ? { key, label, type: 'check', value: a } : { key, label, type: 'range', min: a, max: b, value, step })

export async function studioPage(root, ctx, query = '') {
  const { el, say, api, openMenu } = ctx
  const S = {
    doc: newDoc(1080, 1080), history: new History({ steps: 80, bytes: 400e6 }), fg: '#000000', bg: '#ffffff', tool: 'brush',
    zoom: 1, maskEdit: false, grid: false, options: {}, api, lastFilter: null, clip: null, agent: null, pointer: null,
    snap: true, showGuides: true, rulers: false, channel: 'rgb', chanOff: new Set(), chanBase: null, quick: null, ghost: null
  }
  const saved = key => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {} } catch { return {} } }
  const userPatterns = {}
  for (const [n, url] of Object.entries(saved(PATTERN_KEY))) loadImage(url).then(img => { const c = canvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); userPatterns[n] = c }).catch(() => {})
  const patterns = () => ({ ...Object.fromEntries(Object.entries(PATTERNS).map(([n, d]) => [n, tile(d)])), ...userPatterns })
  S.opts = id => (S.options[id] ??= Object.fromEntries((toolById(id)?.options || []).map(o => [o.key, o.value])))

  // ---------- elements ----------
  const view = canvas(1, 1)
  view.className = 'studio-canvas'
  view.setAttribute('aria-label', 'Image canvas')
  view.setAttribute('role', 'img')
  const over = canvas(1, 1)
  over.className = 'studio-overlay'
  over.setAttribute('aria-hidden', 'true')
  const sheet = el('div', { className: 'studio-sheet' }, view, over)
  sheet.style.visibility = 'hidden' // until it has its size
  const stage = el('div', { className: 'studio-stage', tabIndex: 0, ariaLabel: 'Picture' }, sheet)
  const status = el('p', { className: 'studio-status', role: 'status' })
  const info = el('span', { className: 'studio-info', textContent: '1080 × 1080 px' })
  const saved2 = el('span', { className: 'studio-saved' })
  const optionsBar = el('div', { className: 'studio-options', role: 'toolbar', ariaLabel: 'Tool options' })
  const toolbar = el('div', { className: 'studio-toolbar', role: 'toolbar', ariaLabel: 'Tools', ariaOrientation: 'vertical' })
  const layersList = el('ol', { className: 'studio-layers', ariaLabel: 'Layers' })
  const layerProps = el('div', { className: 'studio-layer-props' })
  const layerButtons = el('div', { className: 'studio-layer-buttons', role: 'toolbar', ariaLabel: 'Layer actions' })
  const historyList = el('ol', { className: 'studio-history', ariaLabel: 'History' })
  const channelList = el('ol', { className: 'studio-history', ariaLabel: 'Channels' })
  const colours = el('div', { className: 'studio-colours' })
  const prompt = el('textarea', { rows: 1, placeholder: 'Describe a picture to create, or a change to make: “a red sports car at sunset, glossy, low angle”', ariaLabel: 'Describe the image' })
  const dialog = el('dialog', { className: 'studio-dialog' })
  const files = el('input', { type: 'file', hidden: true })
  const g = view.getContext('2d')
  const og = over.getContext('2d')

  const say2 = text => { status.textContent = text }
  S.status = say2

  // ---------- drawing ----------
  let frame = 0
  S.render = () => { if (!frame) frame = requestAnimationFrame(paintNow) }
  const antsCache = new WeakMap()
  function ants(sel) {
    let c = antsCache.get(sel)
    if (c) return c
    const { mask } = sel
    const { width: w, height: h } = S.doc
    c = canvas(w, h)
    const cg = c.getContext('2d')
    const img = cg.createImageData(w, h)
    const { x: bx, y: by, w: bw, h: bh } = sel.bounds
    for (let y = Math.max(0, by - 1); y < Math.min(h, by + bh + 1); y++) {
      for (let x = Math.max(0, bx - 1); x < Math.min(w, bx + bw + 1); x++) {
        const p = y * w + x
        if (mask[p] <= 127) continue
        if (x && y && x < w - 1 && y < h - 1 && mask[p - 1] > 127 && mask[p + 1] > 127 && mask[p - w] > 127 && mask[p + w] > 127) continue
        const v = (x + y) % 8 < 4 ? 0 : 255
        img.data.set([v, v, v, 255], p * 4)
      }
    }
    cg.putImageData(img, 0, 0)
    antsCache.set(sel, c)
    return c
  }
  function paintNow() {
    frame = 0
    const { width: w, height: h } = S.doc
    if (view.width !== w || view.height !== h) { view.width = over.width = w; view.height = over.height = h; size() }
    g.clearRect(0, 0, w, h)
    composite(S.doc, g)
    const ch = CHANNEL[S.channel]
    if (ch === 3) {
      // The alpha channel is the active layer's transparency: opaque shows white, transparent black.
      const a = ops.active(S)?.canvas
      const img = g.createImageData(w, h)
      const d = a ? asImage(a).data : null
      for (let i = 0; i < img.data.length; i += 4) { img.data[i] = img.data[i + 1] = img.data[i + 2] = d ? d[i + 3] : 0; img.data[i + 3] = 255 }
      g.putImageData(img, 0, 0)
    } else if (ch != null) {
      // One channel on its own shows as grey, like Photoshop's Channels panel.
      const img = g.getImageData(0, 0, w, h)
      for (let i = 0; i < img.data.length; i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + ch]
      g.putImageData(img, 0, 0)
    } else if (S.chanOff.size) {
      // Hidden colour channels drop out of the view only; the pixels keep them.
      const img = g.getImageData(0, 0, w, h)
      const off = [...S.chanOff].map(c => CHANNEL[c])
      for (let i = 0; i < img.data.length; i += 4) for (const o of off) img.data[i + o] = 0
      g.putImageData(img, 0, 0)
    }
    og.clearRect(0, 0, w, h)
    if (S.grid) {
      og.save(); og.strokeStyle = 'rgba(0,120,255,.35)'; og.lineWidth = 1 / S.zoom
      const step = Math.max(10, Math.round(Math.min(w, h) / 12))
      og.beginPath()
      for (let x = step; x < w; x += step) { og.moveTo(x, 0); og.lineTo(x, h) }
      for (let y = step; y < h; y += step) { og.moveTo(0, y); og.lineTo(w, y) }
      og.stroke(); og.restore()
    }
    if (S.quick) {
      // Quick Mask: everything not selected is tinted red.
      const tint = quickTint()
      og.drawImage(tint, 0, 0)
    } else if (S.doc.selection) og.drawImage(ants(S.doc.selection), 0, 0)
    const guides = [...(S.showGuides ? S.doc.guides || [] : []), ...(S.ghost ? [S.ghost] : [])]
    if (guides.length) {
      og.save(); og.strokeStyle = '#00b7ff'; og.lineWidth = 1 / S.zoom; og.beginPath()
      for (const gd of guides) gd.axis === 'x' ? (og.moveTo(gd.at, 0), og.lineTo(gd.at, h)) : (og.moveTo(0, gd.at), og.lineTo(w, gd.at))
      og.stroke(); og.restore()
    }
    drawRulers()
    const t = current()
    t.overlay?.(S, og)
    if (S.pointer && t.hover && !S.agent) t.hover(S, og, S.pointer)
    if (S.agent) {
      // The AI's cursor: a black arrow where it is working.
      const [x, y] = S.agent
      const k = 1.2 / S.zoom
      og.save(); og.translate(x, y); og.scale(k, k)
      og.fillStyle = '#111'; og.strokeStyle = '#fff'; og.lineWidth = 1.5
      og.beginPath(); og.moveTo(0, 0); og.lineTo(0, 22); og.lineTo(6, 16); og.lineTo(11, 26); og.lineTo(15, 24); og.lineTo(10, 14); og.lineTo(18, 14); og.closePath()
      og.fill(); og.stroke(); og.restore()
    }
    info.textContent = `${w} × ${h} px · ${Math.round(S.zoom * 100)}%` + (S.pointer ? ` · ${Math.round(S.pointer[0])}, ${Math.round(S.pointer[1])}` : '')
  }
  let tintCache = null
  const quickTint = () => {
    if (tintCache?.v === S.quick.v && tintCache.mask === S.quick.mask) return tintCache.c
    const c = canvas(S.doc.width, S.doc.height)
    const cg = c.getContext('2d')
    cg.fillStyle = 'rgba(255,0,0,.5)'
    cg.fillRect(0, 0, c.width, c.height)
    cg.globalCompositeOperation = 'destination-out'
    cg.drawImage(S.quick.mask, 0, 0)
    tintCache = { v: S.quick.v, mask: S.quick.mask, c }
    return c
  }
  // Rulers along the top and left of the picture, in image pixels; drag from one to make a guide.
  const hRuler = canvas(1, 22)
  const vRuler = canvas(22, 1)
  hRuler.className = 'studio-ruler h'
  vRuler.className = 'studio-ruler v'
  hRuler.setAttribute('aria-label', 'Horizontal ruler: drag down to add a guide')
  vRuler.setAttribute('aria-label', 'Vertical ruler: drag right to add a guide')
  function drawRulers() {
    if (!S.rulers) return
    const sr = stage.getBoundingClientRect()
    const pr = sheet.getBoundingClientRect()
    const dpr = 1
    for (const [c, horizontal] of [[hRuler, true], [vRuler, false]]) {
      const len = Math.round(horizontal ? sr.width : sr.height)
      if (horizontal ? c.width !== len : c.height !== len) horizontal ? (c.width = len) : (c.height = len)
      const rg = c.getContext('2d')
      rg.setTransform(dpr, 0, 0, dpr, 0, 0)
      rg.fillStyle = getComputedStyle(stage).backgroundColor || '#eee'
      rg.fillRect(0, 0, c.width, c.height)
      rg.fillStyle = rg.strokeStyle = '#666'
      rg.font = '9px system-ui'
      const origin = horizontal ? pr.left - sr.left : pr.top - sr.top
      const step = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500].find(s => s * S.zoom >= 50) || 5000
      const first = Math.floor(-origin / S.zoom / step) * step
      rg.beginPath()
      for (let v = first; origin + v * S.zoom < len; v += step / 5) {
        const pos = Math.round(origin + v * S.zoom) + 0.5
        const major = Math.abs(v % step) < 1e-6
        horizontal ? (rg.moveTo(pos, 22), rg.lineTo(pos, major ? 8 : 16)) : (rg.moveTo(22, pos), rg.lineTo(major ? 8 : 16, pos))
        if (major) horizontal ? rg.fillText(String(v), pos + 2, 9) : (rg.save(), rg.translate(9, pos + 2), rg.rotate(Math.PI / 2), rg.fillText(String(v), 0, 0), rg.restore())
      }
      rg.stroke()
    }
  }
  const guideDrag = axis => e => {
    e.preventDefault()
    const move = m => {
      const r = over.getBoundingClientRect()
      S.ghost = { axis, at: axis === 'x' ? ((m.clientX - r.left) / r.width) * S.doc.width : ((m.clientY - r.top) / r.height) * S.doc.height }
      S.render()
    }
    const up = m => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      move(m)
      const g = S.ghost
      S.ghost = null
      if (g && g.at > 0 && g.at < (axis === 'x' ? S.doc.width : S.doc.height)) { S.doc.guides = [...(S.doc.guides || []), { axis, at: Math.round(g.at) }]; S.showGuides = true; S.commit('New Guide') }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  hRuler.onpointerdown = guideDrag('y')
  vRuler.onpointerdown = guideDrag('x')
  stage.addEventListener('scroll', () => S.render(), { passive: true })
  // A picture that fits keeps fitting when a sheet opens or the window changes, but never in the middle of a stroke.
  new ResizeObserver(() => { if (S.fitted && !down) S.fit() }).observe(stage)
  const viewWrap = el('div', { className: 'studio-view' }, el('span', { className: 'studio-ruler-corner' }), hRuler, vRuler, stage)
  viewWrap.dataset.rulers = 'false'
  const size = () => {
    sheet.style.width = S.doc.width * S.zoom + 'px'
    sheet.style.height = S.doc.height * S.zoom + 'px'
    sheet.classList.toggle('pixelated', S.zoom >= 2)
  }
  S.fit = () => {
    const w = Math.max(40, stage.clientWidth - 32)
    const h = Math.max(40, stage.clientHeight - 32)
    S.zoom = Math.max(0.02, Math.min(4, w / S.doc.width, h / S.doc.height))
    S.fitted = true
    size()
    sheet.style.visibility = ''
    S.render()
  }
  S.zoomBy = (f, e) => {
    const before = S.zoom
    S.fitted = false
    S.zoom = Math.max(0.02, Math.min(32, S.zoom * f))
    const r = stage.getBoundingClientRect()
    const cx = (e?.clientX ?? r.left + r.width / 2) - r.left
    const cy = (e?.clientY ?? r.top + r.height / 2) - r.top
    const k = S.zoom / before
    size()
    stage.scrollLeft = (stage.scrollLeft + cx) * k - cx
    stage.scrollTop = (stage.scrollTop + cy) * k - cy
    S.render()
  }
  S.pan = (dx, dy) => { stage.scrollLeft += dx; stage.scrollTop += dy }
  S.cursor = p => { S.agent = p; S.render() }
  S.refresh = () => { drawLayers(); drawHistory(); drawColours(); drawChannels(); S.render() }
  const kept = how => {
    saved2.textContent = how === 'saved' ? 'Saved on this device' : how === 'saving' ? 'Saving…' : ''
    if (how === 'failed') say2('This browser is out of space; export your picture to keep it.')
  }
  S.commit = label => {
    settle()
    if (S.chanBase) {
      // A single channel was chosen: the stroke keeps only that channel, the others come back from before it.
      const { l, img, c } = S.chanBase
      S.chanBase = null
      putPixels(l, onlyChannel(img, asImage(l.canvas), c))
    }
    S.history.push(label, S.doc)
    S.refresh()
    keepStep()
  }
  const keepStep = () => keep.touch(() => S.history.entries[S.history.at].state, kept)
  S.setColors = (fg, bg) => { S.fg = fg; S.bg = bg; drawColours(); textFollow({ color: fg }) }

  // ---------- pointer ----------
  const current = () => (S.spaceHand ? toolById('hand') : toolById(S.tool))
  /** Snaps to guides, the edges and the centre of the image, within 8 screen pixels. */
  const snap = (v, axis) => {
    const size = axis === 'x' ? S.doc.width : S.doc.height
    const near = [0, size / 2, size, ...(S.doc.guides || []).filter(g => g.axis === axis).map(g => g.at)].find(t => Math.abs(t - v) < 8 / S.zoom)
    return near ?? v
  }
  const at = e => {
    const r = over.getBoundingClientRect()
    const p = [((e.clientX - r.left) / r.width) * S.doc.width, ((e.clientY - r.top) / r.height) * S.doc.height]
    return S.snap && SNAPS.has(current().id) ? [snap(p[0], 'x'), snap(p[1], 'y')] : p
  }
  // Touch: one finger uses the tool once it moves (or taps); two fingers pinch to zoom and pan instead.
  const touches = new Map()
  let gesture = null
  let pending = null
  let down = false
  const begin = e => {
    down = true
    S.pointer = at(e)
    S.chanBase = null
    const c = CHANNEL[S.channel]
    if (c != null && CHANNEL_TOOLS.has(current().id) && !S.maskEdit && !S.quick) {
      const l = ops.active(S)
      if (l && !l.kind && l.canvas) S.chanBase = { l, img: asImage(l.canvas), c }
    }
    current().down?.(S, S.pointer, e)
  }
  /** The guide within 4 screen pixels of a pointer, when the Move tool (or Ctrl) can grab guides. */
  const guideAt = e => {
    if (!S.showGuides || !(S.tool === 'move' || e.ctrlKey || e.metaKey) || !S.doc.guides?.length) return -1
    const r = over.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * S.doc.width
    const y = ((e.clientY - r.top) / r.height) * S.doc.height
    return S.doc.guides.findIndex(gd => Math.abs((gd.axis === 'x' ? x : y) - gd.at) * S.zoom <= 4)
  }
  /** Drags one guide; letting go outside the picture deletes it. */
  function moveGuide(e, i) {
    e.preventDefault()
    // A fresh copy: history snapshots share guide objects, so the one being dragged must not be theirs.
    S.doc.guides = S.doc.guides.map(x => ({ ...x }))
    const gd = S.doc.guides[i]
    const size = gd.axis === 'x' ? S.doc.width : S.doc.height
    const was = gd.at
    const move = m => {
      const r = over.getBoundingClientRect()
      gd.at = gd.axis === 'x' ? ((m.clientX - r.left) / r.width) * S.doc.width : ((m.clientY - r.top) / r.height) * S.doc.height
      S.render()
    }
    const up = m => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      move(m)
      if (gd.at < 0 || gd.at > size) { S.doc.guides = S.doc.guides.filter(x => x !== gd); S.commit('Delete Guide') }
      else if (Math.round(gd.at) !== was) { gd.at = Math.round(gd.at); S.commit('Move Guide') }
      else { gd.at = was; S.render() }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  async function editGuide(i) {
    const gd = S.doc.guides[i]
    const v = await form('Guide position', [{ key: 'at', label: (gd.axis === 'x' ? 'Vertical' : 'Horizontal') + ' guide position (px)', type: 'number', min: 0, max: gd.axis === 'x' ? S.doc.width : S.doc.height, value: Math.round(gd.at) }], { ok: 'Move guide' })
    if (!v || !isFinite(+v.at)) return
    S.doc.guides = S.doc.guides.map((x, k) => (k === i ? { axis: x.axis, at: Math.max(0, Math.min(x.axis === 'x' ? S.doc.width : S.doc.height, +v.at)) } : x))
    S.commit('Move Guide')
  }
  over.onpointerdown = e => {
    if (e.button === 2) return
    stage.focus({ preventScroll: true })
    if (e.pointerType !== 'touch') { const gi = guideAt(e); if (gi >= 0) return moveGuide(e, gi) }
    over.setPointerCapture(e.pointerId)
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, [e.clientX, e.clientY])
      if (touches.size === 2 && !down) {
        pending = null
        const [a, b] = [...touches.values()]
        gesture = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
        return
      }
      if (touches.size === 1) pending = e
      return
    }
    begin(e)
  }
  over.onpointermove = e => {
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, [e.clientX, e.clientY])
      if (gesture && touches.size >= 2) {
        const [a, b] = [...touches.values()]
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        S.zoomBy(dist / gesture.dist, { clientX: mid[0], clientY: mid[1] })
        S.pan(gesture.mid[0] - mid[0], gesture.mid[1] - mid[1])
        gesture = { dist, mid }
        return
      }
      if (pending && Math.hypot(e.clientX - pending.clientX, e.clientY - pending.clientY) > 6) { begin(pending); pending = null }
    }
    S.pointer = at(e)
    if (!down && !S.spaceHand) { const gi = guideAt(e); over.style.cursor = gi >= 0 ? (S.doc.guides[gi].axis === 'x' ? 'col-resize' : 'row-resize') : (current().cursor === 'none' ? 'crosshair' : current().cursor) }
    if (down) current().move?.(S, S.pointer, e)
    else if (current().hover || current().id === 'polyLasso') current().move?.(S, S.pointer, e)
    S.render()
  }
  over.onpointerup = e => {
    touches.delete(e.pointerId)
    if (gesture) { if (!touches.size) gesture = null; return }
    if (pending) { begin(pending); pending = null }
    if (!down) return
    down = false
    current().up?.(S, at(e), e)
    S.chanBase = null
  }
  over.onpointercancel = e => {
    // The system took the pointer (a call, a notification, a pinch): what was drawn so far is a finished step.
    touches.delete(e.pointerId); gesture = null; pending = null
    if (down) { down = false; current().up?.(S, S.pointer || at(e), e); S.chanBase = null }
  }
  over.onpointerleave = () => { S.pointer = null; S.render() }
  over.ondblclick = e => { const gi = guideAt(e); gi >= 0 ? editGuide(gi) : current().dbl?.(S) }
  stage.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); S.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e) } }, { passive: false })

  // ---------- type ----------
  S.typeAt = (p, hit) => {
    let l = hit != null ? S.doc.layers[hit] : null
    const o = S.opts('text')
    if (!l) l = ops.text(S, { text: '', x: p[0], y: p[1], size: +o.size, weight: o.weight, font: o.font, align: o.align, color: S.fg }, 'Text')
    else S.doc.active = hit
    const t = l.text
    const box = el('textarea', { className: 'studio-type', value: t.text, ariaLabel: 'Type text', spellcheck: false })
    Object.assign(box.style, { left: (t.align === 'center' ? t.x - t.size * 3 : t.align === 'right' ? t.x - t.size * 6 : t.x) * S.zoom + 'px',
      top: (t.y - t.size) * S.zoom + 'px', fontSize: t.size * S.zoom + 'px', fontFamily: t.font, fontWeight: t.weight, color: t.color, textAlign: t.align,
      width: Math.max(120, t.size * 6 * S.zoom) + 'px' })
    sheet.append(box)
    // Focus after the pointer's own mousedown, which would otherwise move focus back to the stage.
    setTimeout(() => { box.focus(); box.onblur = finish })
    box.oninput = () => { ops.retext(S, l, { text: box.value }); S.render() }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      box.remove()
      if (!l.text.text.trim()) { S.doc.layers.splice(S.doc.layers.indexOf(l), 1); S.doc.active = Math.max(0, Math.min(S.doc.active, S.doc.layers.length - 1)); S.refresh(); return }
      l.name = l.text.text.slice(0, 24)
      S.commit(hit != null ? 'Edit Type' : 'Type')
    }
    box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finish() } }
    S.refresh()
  }
  // The type options follow onto the selected text layer, like Photoshop's character panel.
  const textFollow = change => {
    const l = ops.active(S)
    if (S.tool !== 'text' || !l?.text) return
    ops.retext(S, l, change)
    S.commit('Change Type')
  }

  // ---------- panels ----------
  const small = (name, label, run, more = {}) => el('button', { type: 'button', className: 'studio-tool small', ariaLabel: label, title: label + (more.keys ? ` (${keysOf(more.keys)})` : ''), ariaPressed: more.on, onclick: run }, icon(name, 18))
  const chosen = {} // the tool each place in the column shows
  function flyout(button, group) {
    openMenu(button, group.map(t => ({ text: t.name, icon: TOOL_ICON[t.id], keys: t.key.toUpperCase(), run: () => pick(t.id) })))
  }
  function drawTools() {
    const now = toolById(S.tool)
    chosen[now.key] = now
    const hadFocus = toolbar.contains(document.activeElement)
    toolbar.replaceChildren(el('div', { className: 'studio-swatch-pair' },
      el('input', { type: 'color', value: S.fg, ariaLabel: 'Foreground colour', title: 'Foreground colour', oninput: e => S.setColors(e.target.value, S.bg) }),
      el('input', { type: 'color', value: S.bg, ariaLabel: 'Background colour', title: 'Background colour', oninput: e => S.setColors(S.fg, e.target.value) })),
    ...SLOTS.map(key => {
      if (key === '-') return el('hr')
      const group = TOOLS.filter(t => t.key === key)
      const t = (chosen[key] ??= group[0])
      const more = group.length > 1
      let hold = 0
      const b = el('button', { type: 'button', className: 'studio-tool' + (more ? ' more' : ''), ariaLabel: t.name, title: `${t.name} (${key.toUpperCase()})` + (more ? `. Press again for ${group.filter(x => x !== t).map(x => x.name).join(', ')}` : ''),
        ariaPressed: String(t.id === S.tool), onclick: () => (more && t.id === S.tool ? flyout(b, group) : pick(t.id)) }, icon(TOOL_ICON[t.id], 18))
      b.dataset.tools = group.map(x => x.name).join('|')
      if (more) {
        b.oncontextmenu = e => { e.preventDefault(); flyout(b, group) }
        b.onpointerdown = () => { hold = setTimeout(() => { flyout(b, group); b.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation() }, { once: true, capture: true }) }, 450) }
        b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(hold)
      }
      return b
    }), el('hr'),
    small('swap', 'Swap colours', () => S.setColors(S.bg, S.fg), { keys: 'X' }),
    small('defaults', 'Default colours', () => S.setColors('#000000', '#ffffff'), { keys: 'D' }),
    small('quick', 'Quick Mask', () => toggleQuick(), { keys: 'Q', on: String(!!S.quick) }),
    small('mask', 'Paint on layer mask', () => { S.maskEdit = !S.maskEdit; if (S.maskEdit && !ops.active(S)?.mask) say2('This layer has no mask: Layer → Add Mask first.'); drawTools() }, { keys: '\\', on: String(S.maskEdit) }))
    if (hadFocus) toolbar.querySelector('[aria-pressed=true]')?.focus()
  }
  /** A free transform still open is kept, not lost, when the person goes on to something else. */
  const settle = () => toolById('transform').apply(S)
  function pick(id) {
    settle()
    current().onKey?.(S, { key: 'Escape' })
    S.tool = id
    drawTools()
    drawOptions()
    if (['transform', 'crop', 'polyLasso'].includes(id)) openSheet('options') // a phone needs their Apply button
    over.style.cursor = toolById(id).cursor === 'none' ? 'crosshair' : toolById(id).cursor
    S.render()
  }
  function drawOptions() {
    const t = toolById(S.tool)
    const o = S.opts(t.id)
    optionsBar.replaceChildren(el('strong', {}, icon(TOOL_ICON[t.id], 18), t.name), ...t.options.map(spec => {
      const set = v => {
        o[spec.key] = v
        if (t.id === 'text') textFollow({ [spec.key]: spec.key === 'size' ? +v : v })
      }
      if (spec.type === 'check') return el('label', { className: 'studio-opt' }, el('input', { type: 'checkbox', checked: !!o[spec.key], onchange: e => set(e.target.checked) }), spec.label)
      if (spec.type === 'select') return el('label', { className: 'studio-opt' }, spec.label + ' ', el('select', { onchange: e => set(e.target.value) },
        ...spec.options.map(([v, text]) => el('option', { value: v, textContent: text, selected: String(o[spec.key]) === v }))))
      const num = el('input', { type: 'number', min: spec.min, max: spec.max, step: spec.step, value: o[spec.key], ariaLabel: spec.label, className: 'studio-num' })
      const slider = el('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step, value: o[spec.key], ariaLabel: spec.label + ' slider' })
      slider.oninput = () => { num.value = slider.value; set(+slider.value) }
      num.onchange = () => { slider.value = num.value; set(+num.value) }
      return el('label', { className: 'studio-opt' }, spec.label + ' ', slider, num)
    }), o.hardness != null && o.size != null ? brushPresets(o) : '',
    ...(t.id === 'transform' ? [el('button', { type: 'button', className: 'btn small', textContent: 'Apply', onclick: () => t.apply(S) }), el('button', { type: 'button', className: 'btn small', textContent: 'Cancel', onclick: () => t.cancel(S) })] : []),
    t.id === 'crop' ? el('button', { type: 'button', className: 'btn small', textContent: 'Apply crop', onclick: () => t.apply(S) }) : '',
    t.id === 'polyLasso' ? el('button', { type: 'button', className: 'btn small', textContent: 'Close selection', onclick: () => t.finish(S) }) : '')
  }
  function brushPresets(o) {
    const all = [...BRUSHES, ...Object.entries(saved(BRUSH_KEY))]
    return el('span', { className: 'studio-opt' }, el('select', { ariaLabel: 'Brush preset', onchange: e => {
      const hit = all.find(([n]) => n === e.target.value)
      if (hit) { Object.assign(o, hit[1]); drawOptions() }
    } }, el('option', { value: '', textContent: 'Presets…' }), ...all.map(([n]) => el('option', { value: n, textContent: n }))),
    el('button', { type: 'button', className: 'btn small', textContent: 'Save preset', onclick: async () => {
      const name = await ctx.ask({ title: 'Save brush preset', input: 'Name', value: `Brush ${o.size}px`, ok: 'Save' })
      if (name) { localStorage.setItem(BRUSH_KEY, JSON.stringify({ ...saved(BRUSH_KEY), [name.slice(0, 40)]: { size: o.size, hardness: o.hardness, opacity: o.opacity } })); drawOptions() }
    } }))
  }
  const thumb = l => {
    if (l.kind) return el('span', { className: 'studio-kind', ariaHidden: 'true' }, icon(l.kind === 'group' ? 'folder' : 'adjust', 18))
    const c = canvas(40, 40)
    const k = Math.min(40 / S.doc.width, 40 / S.doc.height)
    c.getContext('2d').drawImage(l.canvas, 0, 0, S.doc.width * k, S.doc.height * k)
    return c
  }
  function drawLayers() {
    const doc = S.doc
    const depth = l => { let n = 0; for (let g = l.group; g != null && n < 8; g = doc.layers.find(x => x.id === g)?.group) n++; return n }
    layersList.replaceChildren(...doc.layers.map((l, i) => el('li', { className: i === doc.active ? 'active' : '', style: `padding-inline-start:${depth(l) * 14}px` },
      el('button', { type: 'button', className: 'studio-eye' + (l.visible ? '' : ' off'), title: l.visible ? 'Hide' : 'Show', ariaLabel: `${l.visible ? 'Hide' : 'Show'} ${l.name}`, ariaPressed: String(l.visible),
        onclick: () => { l.visible = !l.visible; S.commit(l.visible ? 'Show Layer' : 'Hide Layer') } }, icon(l.visible ? 'eye' : 'eye-off', 16)),
      thumb(l),
      el('button', { type: 'button', className: 'studio-layer-name', textContent: (l.text ? 'T ' : '') + l.name + (l.mask ? ' ◫' : '') + (Object.values(l.style || {}).some(s => s?.on) ? ' fx' : ''),
        ariaCurrent: i === doc.active ? 'true' : undefined,         // The first click redraws the list, and Firefox sends no dblclick to a redrawn button: the click count tells.
        onclick: e => { if (e.detail === 2) return l.kind === 'adjust' ? layerCmd.editAdjust(l) : rename(i); doc.active = i; S.refresh() } }),
      el('button', { type: 'button', className: 'studio-eye' + (l.locked ? '' : ' off'), title: l.locked ? 'Unlock' : 'Lock', ariaLabel: `${l.locked ? 'Unlock' : 'Lock'} ${l.name}`,
        onclick: () => { l.locked = !l.locked; S.commit(l.locked ? 'Lock Layer' : 'Unlock Layer') } }, icon(l.locked ? 'lock' : 'unlock', 16)))).reverse())
    const l = ops.active(S)
    if (!l) return layerProps.replaceChildren()
    const opacity = el('input', { type: 'range', min: 0, max: 100, value: Math.round(l.opacity * 100), ariaLabel: 'Layer opacity' })
    const percent = el('output', { textContent: opacity.value + '%' })
    opacity.oninput = () => { l.opacity = opacity.value / 100; percent.textContent = opacity.value + '%'; S.render() }
    opacity.onchange = () => S.commit('Opacity')
    layerProps.replaceChildren(
      el('label', { className: 'studio-row' }, el('span', { textContent: 'Blend' }), el('select', { ariaLabel: 'Blend mode', onchange: e => { l.blend = e.target.value; S.commit('Blend Mode') } },
        ...BLENDS.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === l.blend })))),
      el('label', { className: 'studio-row' }, el('span', { textContent: 'Opacity' }), opacity, percent))
    layerButtons.replaceChildren(...[['plus', 'New layer', () => layerCmd.new(), 'Shift+Ctrl+N'], ['copy', 'Duplicate layer', () => layerCmd.duplicate()],
      ['mask', 'Add mask', () => layerCmd.mask('reveal')], ['adjust', 'New adjustment layer', () => layerCmd.adjustLayer()], ['spark', 'fx, layer style', () => layerCmd.style()], ['raise', 'Move layer up', () => layerCmd.arrange(1), 'Ctrl+]'],
      ['lower', 'Move layer down', () => layerCmd.arrange(-1), 'Ctrl+['], ['merge', 'Merge down', () => layerCmd.mergeDown(), 'Ctrl+E'], ['trash', 'Delete layer', () => layerCmd.remove()]]
      .map(([name, label, run, keys]) => small(name, label, run, { keys })))
  }
  function drawHistory() {
    historyList.replaceChildren(...S.history.entries.map((e, i) => el('li', {}, el('button', { type: 'button', textContent: e.label, ariaCurrent: i === S.history.at ? 'true' : undefined,
      className: i > S.history.at ? 'undone' : '', onclick: () => { toolById('transform').cancel(S); S.history.go(S.doc, i); S.refresh(); keepStep() } }))))
    historyList.scrollTop = historyList.scrollHeight // only the list moves: scrolling the whole side panel here pulled the layers from under the pointer
  }
  function drawColours() {
    colours.replaceChildren(...SWATCHES.map(c => el('button', { type: 'button', className: 'studio-chip', style: `background:${c}`, ariaLabel: 'Colour ' + c, title: c + ' (Alt-click: background)',
      onclick: e => (e.altKey ? S.setColors(S.fg, c) : S.setColors(c, S.bg)) })))
    for (const input of toolbar.querySelectorAll('input[type=color]')) input.value = input.ariaLabel.startsWith('Fore') ? S.fg : S.bg
  }
  const rename = async i => {
    const name = await ctx.ask({ title: 'Rename layer', input: 'Name', value: S.doc.layers[i].name, ok: 'Rename' })
    if (name) { S.doc.layers[i].name = name.slice(0, 80); S.commit('Rename Layer') }
  }

  // ---------- dialogs ----------
  /** A form in the studio dialog; `live(values)` previews while it is open, `link(key, values)` gives the fields that follow a changed one. Resolves the values, or null. */
  function form(title, fields, { live, link, ok = 'OK' } = {}) {
    const values = Object.fromEntries(fields.map(f => [f.key, f.value]))
    let pending = 0
    const inputs = {}
    const follow = key => { for (const [k, v] of Object.entries(link?.(key, values) || {})) { values[k] = v; if (inputs[k]) inputs[k].value = v } }
    const changed = () => { if (live && !pending) pending = requestAnimationFrame(() => { pending = 0; live({ ...values }) }) }
    const rows = fields.map(f => {
      if (f.type === 'pictures') return el('fieldset', { className: 'studio-recent' }, el('legend', { textContent: f.label }), ...f.options.map(([v, t, src]) => el('label', {},
        el('input', { type: 'radio', name: f.key, value: v, checked: v === f.value, onchange: () => { values[f.key] = v } }), el('img', { src, alt: '' }), el('span', { textContent: t }))))
      if (f.type === 'curve') return curveField(values, f, changed)
      if (f.type === 'note') return el('p', { className: 'studio-note', textContent: f.label })
      if (f.type === 'histogram') {
        const c = canvas(256, 80)
        c.className = 'studio-histogram'
        c.setAttribute('role', 'img')
        c.setAttribute('aria-label', 'Histogram of brightness')
        const hg = c.getContext('2d')
        const top = [...f.bins].sort((a, b) => a - b)[250] || 1 // ignore the few tallest spikes, like Photoshop
        hg.fillStyle = '#333'
        f.bins.forEach((n, x) => { const hgt = Math.min(80, (n / top) * 76); hg.fillRect(x, 80 - hgt, 1, hgt) })
        return el('div', { className: 'studio-field' }, c)
      }
      if (f.type === 'check') return el('label', { className: 'studio-field' }, el('span', { textContent: f.label }), el('input', { type: 'checkbox', checked: !!f.value, onchange: e => { values[f.key] = e.target.checked; follow(f.key); changed() } }))
      if (f.type === 'select') return el('label', { className: 'studio-field' }, el('span', { textContent: f.label }), el('select', { onchange: e => { values[f.key] = e.target.value; changed() } },
        ...f.options.map(([v, t]) => el('option', { value: v, textContent: t, selected: String(f.value) === String(v) }))))
      if (f.type === 'color' || f.type === 'text') return el('label', { className: 'studio-field' }, el('span', { textContent: f.label }), el('input', { type: f.type, value: f.value, oninput: e => { values[f.key] = e.target.value; changed() } }))
      const num = el('input', { type: 'number', min: f.min, max: f.max, step: f.step || 1, value: f.value, ariaLabel: f.label, className: 'studio-num' })
      const slider = f.type === 'range' ? el('input', { type: 'range', min: f.min, max: f.max, step: f.step || 1, value: f.value, ariaLabel: f.label + ' slider' }) : ''
      if (slider) slider.oninput = () => { num.value = slider.value; values[f.key] = +slider.value; changed() }
      num.oninput = () => { if (slider) slider.value = num.value; values[f.key] = +num.value; follow(f.key); changed() }
      inputs[f.key] = num
      return el('label', { className: 'studio-field' }, el('span', { textContent: f.label }), slider, num)
    })
    dialog.replaceChildren(el('form', { method: 'dialog' }, el('h3', { textContent: title }), ...rows,
      el('div', { className: 'row' }, el('button', { type: 'submit', value: 'cancel', className: 'btn', textContent: 'Cancel', formNoValidate: true }),
        el('button', { type: 'submit', value: 'ok', className: 'btn primary', textContent: ok }))))
    dialog.returnValue = ''
    dialog.showModal()
    if (live) live({ ...values })
    return new Promise(resolve => { dialog.onclose = () => { cancelAnimationFrame(pending); resolve(dialog.returnValue === 'ok' ? values : null) } })
  }
  function curveField(values, f, changed) {
    const c = canvas(256, 256)
    c.className = 'studio-curve'
    c.setAttribute('aria-label', 'Curve: drag points, click to add, double-click to remove')
    values[f.key] = [[0, 0], [255, 255]]
    const pts = values[f.key]
    const cg = c.getContext('2d')
    const draw = () => {
      cg.clearRect(0, 0, 256, 256)
      cg.strokeStyle = 'rgba(128,128,128,.4)'
      for (let i = 64; i < 256; i += 64) { cg.beginPath(); cg.moveTo(i, 0); cg.lineTo(i, 256); cg.moveTo(0, i); cg.lineTo(256, i); cg.stroke() }
      const sorted = [...pts].sort((a, b) => a[0] - b[0])
      cg.strokeStyle = '#111'; cg.lineWidth = 2; cg.beginPath()
      sorted.forEach(([x, y], i) => (i ? cg.lineTo(x, 255 - y) : cg.moveTo(x, 255 - y))); cg.stroke()
      for (const [x, y] of sorted) { cg.fillStyle = '#2c67c5'; cg.fillRect(x - 4, 255 - y - 4, 8, 8) }
    }
    const pos = e => { const r = c.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.width) * 255), Math.round(255 - ((e.clientY - r.top) / r.height) * 255)] }
    let drag = null
    c.onpointerdown = e => {
      const [x, y] = pos(e)
      drag = pts.find(p => Math.abs(p[0] - x) < 10 && Math.abs(p[1] - y) < 10)
      if (!drag) { drag = [x, y]; pts.push(drag) }
      c.setPointerCapture(e.pointerId)
      draw(); changed()
    }
    c.onpointermove = e => { if (!drag) return; const [x, y] = pos(e); drag[0] = Math.max(0, Math.min(255, x)); drag[1] = Math.max(0, Math.min(255, y)); draw(); changed() }
    c.onpointerup = () => { drag = null }
    c.ondblclick = e => { const [x, y] = pos(e); const i = pts.findIndex(p => Math.abs(p[0] - x) < 10 && Math.abs(p[1] - y) < 10); if (i >= 0 && pts.length > 2) pts.splice(i, 1); draw(); changed() }
    draw()
    return el('div', { className: 'studio-field' }, c)
  }
  /** An adjustment or filter with live preview on the active layer (inside the selection). */
  async function adjust(kind, name, title, fields) {
    const l = ops.paintable(S)
    if (!l) return
    S.lastFilter = kind === 'filter' ? [name, title, fields] : S.lastFilter
    const rec = params => S.recording?.push({ kind, name, params, title: title.replace('…', '') })
    if (!fields) { ops.apply(S, kind, name); rec({}); S.commit(title.replace('…', '')); return }
    const original = l.canvas
    const base = asImage(original)
    const pc = canvas(original.width, original.height)
    const show = values => {
      const img = ops.preview(S, kind, name, values, base)
      pc.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0)
      l.canvas = pc
      l.v++
      S.render()
    }
    const bins = name === 'levels' ? [{ key: '_', type: 'histogram', bins: histogram(base, S.doc.selection?.mask) }] : []
    const list = fields === 'curve' ? [{ key: 'points', type: 'curve' }]
      : fields === 'photo' ? [{ key: 'color', label: 'Filter colour', type: 'color', value: '#ec8a00' }, { key: 'density', label: 'Density', type: 'range', min: 1, max: 100, value: 25 }]
        : fields === 'map' ? null : [...bins, ...fieldsOf(fields)]
    if (!list) { ops.apply(S, kind, name, { from: S.fg, to: S.bg }); rec({ from: S.fg, to: S.bg }); S.commit(title); return }
    const done = await form(title.replace('…', ''), list, { live: show })
    if (!done) { l.canvas = original; l.v++; S.render(); return }
    show(done)
    l.text = null
    rec(done)
    S.commit(title.replace('…', ''))
  }

  // ---------- commands ----------
  const exportAs = async (type, quality) => {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type]
    const c = flat(S.doc, type === 'image/jpeg' ? '#ffffff' : null)
    const blob = await new Promise(r => c.toBlob(r, type, quality))
    if (blob?.type !== type) return say2(`This browser cannot make a ${ext.toUpperCase()}. Export PNG or JPG instead.`) // Safari hands back a PNG
    ctx.download('ocade-image.' + ext, blob)
    say2(`Exported ${S.doc.width} × ${S.doc.height} ${ext.toUpperCase()}. No watermark.`)
  }
  const choose = (accept, multiple = false) => new Promise(resolve => {
    files.accept = accept
    files.multiple = multiple
    files.value = ''
    files.onchange = () => resolve([...files.files])
    files.click()
  })
  const imageFromFile = file => loadImage(URL.createObjectURL(file))
  /** Another picture takes this one's place. What was there is kept under File → Recent pictures. */
  async function replace(doc, label) {
    toolById('transform').cancel(S)
    const before = S.history.entries.length > 1 || S.reopened ? { ...S.doc, layers: S.doc.layers.map(l => ({ ...l })) } : null
    Object.assign(S.doc, doc)
    S.quick = null
    S.maskEdit = false
    S.fit(); S.commit(label)
    drawTools()
    say2(label === 'New' ? `New picture, ${S.doc.width} × ${S.doc.height}.` : `Opened ${label.slice(5)}.`)
    if (before) keep.archive(before, before.layers[0]?.name || 'Picture').catch(() => {})
  }
  async function openFile(file, asLayer = false) {
    if (/\.(ocadeimg|json)$/i.test(file.name)) {
      let doc
      try { doc = await deserialize(JSON.parse(await file.text())) } catch (e) { return say2(e instanceof SyntaxError ? `${file.name} is not an OCADE image project.` : e.message) }
      return replace(doc, 'Open ' + file.name)
    }
    if (/\.psd$/i.test(file.name)) {
      let psd
      try { psd = readPsd(await file.arrayBuffer()) } catch (e) { return say2(e instanceof RangeError ? `${file.name} is damaged or cut off, so it cannot be opened.` : e.message) }
      const doc = newDoc(psd.width, psd.height, 'transparent')
      const ids = new Map([[null, null]])
      for (const p of psd.layers) ids.set(p.id, nextId())
      doc.layers = psd.layers.map(p => psdLayer(psd, p, ids))
      doc.active = doc.layers.length - 1
      await replace(doc, 'Open ' + file.name)
      if (psd.notes.length) say2(`Opened. Not carried over from Photoshop: ${psd.notes.join(', ')}.`)
      return
    }
    if (!file.type.startsWith('image/')) return say2(`${file.name} is not a picture.`)
    let img
    try { img = await imageFromFile(file) } catch { return say2(/\.hei[cf]$/i.test(file.name) ? 'This browser cannot read HEIC photos. Save it as JPG on your phone first, or open it in Safari.' : `${file.name} could not be read as a picture. It may be damaged.`) }
    if (asLayer) { ops.place(S, img, file.name.replace(/\.\w+$/, '')); S.commit('Place') ; return }
    const k = Math.min(1, 8000 / img.naturalWidth, 8000 / img.naturalHeight)
    const w = Math.max(1, Math.round(img.naturalWidth * k))
    const h = Math.max(1, Math.round(img.naturalHeight * k))
    const doc = newDoc(w, h, 'transparent')
    const g2 = doc.layers[0].canvas.getContext('2d')
    g2.imageSmoothingQuality = 'high'
    g2.drawImage(img, 0, 0, w, h)
    doc.layers[0].name = file.name.replace(/\.\w+$/, '').slice(0, 60) || 'Background'
    await replace(doc, 'Open ' + file.name)
    if (k < 1) say2(`This picture was ${img.naturalWidth} × ${img.naturalHeight}. It is now ${w} × ${h}, the largest size the studio works with.`)
  }
  /** One .psd layer or group as a studio layer, its mask included. */
  function psdLayer(psd, p, ids) {
    const l = layer(psd.width, psd.height, { id: ids.get(p.id), group: ids.get(p.group) ?? null, kind: p.kind, name: p.name, opacity: p.opacity, visible: p.visible, blend: p.blend, clip: p.clip })
    const from = {}
    if (p.image) {
      const c = canvas(p.image.width, p.image.height)
      c.getContext('2d').putImageData(new ImageData(p.image.data, p.image.width, p.image.height), 0, 0)
      from.canvas = { c, x: p.left, y: p.top }
    }
    if (p.mask) {
      const img = new ImageData(psd.width, psd.height)
      for (let i = 0; i < p.mask.length; i++) img.data[i * 4 + 3] = p.mask[i]
      l.mask = canvas(psd.width, psd.height)
      l.mask.getContext('2d').putImageData(img, 0, 0)
    }
    if (from.canvas) transformLayer(l, new DOMMatrix(), psd.width, psd.height, { from })
    return l
  }
  async function recent() {
    const list = await keep.past().catch(() => [])
    if (!list.length) return say2('No earlier pictures yet. When you open another picture, this one is kept here.')
    const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    const v = await form('Recent pictures', [{ key: 'i', type: 'pictures', label: 'Kept on this device', value: '0', options: list.map((d, i) => [String(i), `${d.title} · ${d.width} × ${d.height} · ${when(d.at)}`, d.preview]) }], { ok: 'Open picture' })
    if (v) await replace(await deserialize(list[+v.i], []), 'Open ' + list[+v.i].title)
  }
  async function newImage() {
    const v = await form('New image', [{ key: 'preset', label: 'Preset', type: 'select', options: [['', 'Custom'], ...Object.keys(PRESETS).map(k => [k, k])], value: '' },
      { key: 'width', label: 'Width', type: 'number', min: 1, max: 8000, value: S.doc.width }, { key: 'height', label: 'Height', type: 'number', min: 1, max: 8000, value: S.doc.height },
      { key: 'background', label: 'Background', type: 'select', options: [['#ffffff', 'White'], ['#000000', 'Black'], ['bg', 'Background colour'], ['transparent', 'Transparent']], value: '#ffffff' }], { ok: 'Create' })
    if (!v) return
    const [w, h] = PRESETS[v.preset] || [v.width, v.height]
    await replace(newDoc(Math.max(1, Math.min(8000, w | 0)), Math.max(1, Math.min(8000, h | 0)), v.background === 'bg' ? S.bg : v.background), 'New')
  }
  const resample = (w, h) => transformAll(S.doc, w, h, new DOMMatrix([w / S.doc.width, 0, 0, h / S.doc.height, 0, 0]))
  async function imageSize() {
    const v = await form('Image size', [{ key: 'width', label: 'Width', type: 'number', min: 1, max: 8000, value: S.doc.width }, { key: 'height', label: 'Height', type: 'number', min: 1, max: 8000, value: S.doc.height },
      { key: 'keep', label: 'Keep proportions', type: 'check', value: true }], { link: (key, values) => {
      if (!values.keep || key === 'keep' && !values.width) return {}
      return key === 'height' ? { width: Math.max(1, Math.round((values.height * S.doc.width) / S.doc.height)) } : { height: Math.max(1, Math.round((values.width * S.doc.height) / S.doc.width)) }
    } })
    if (!v) return
    const w = Math.max(1, Math.min(8000, v.width | 0))
    const h = Math.max(1, Math.min(8000, v.height | 0))
    resample(w, h); S.fit(); S.commit('Image Size')
  }
  async function canvasSize() {
    const v = await form('Canvas size', [{ key: 'width', label: 'Width', type: 'number', min: 1, max: 8000, value: S.doc.width }, { key: 'height', label: 'Height', type: 'number', min: 1, max: 8000, value: S.doc.height }])
    if (!v) return
    const w = Math.max(1, Math.min(8000, v.width | 0))
    const h = Math.max(1, Math.min(8000, v.height | 0))
    transformAll(S.doc, w, h, new DOMMatrix([1, 0, 0, 1, Math.round((w - S.doc.width) / 2), Math.round((h - S.doc.height) / 2)]), { crop: w < S.doc.width || h < S.doc.height }); S.fit(); S.commit('Canvas Size')
  }
  const rotateCanvas = deg => {
    const { width: w, height: h } = S.doc
    const a = (deg * Math.PI) / 180
    const nw = Math.round(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))), nh = Math.round(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)))
    const [W, H] = [Math.min(8000, nw), Math.min(8000, nh)]
    transformAll(S.doc, W, H, new DOMMatrix().translate(W / 2, H / 2).rotate(deg).translate(-w / 2, -h / 2))
    S.fit(); S.commit(`Rotate ${deg}°`)
  }
  const flipCanvas = horizontal => {
    const { width: w, height: h } = S.doc
    transformAll(S.doc, w, h, new DOMMatrix(horizontal ? [-1, 0, 0, 1, w, 0] : [1, 0, 0, -1, 0, h]))
    S.commit(horizontal ? 'Flip Canvas Horizontal' : 'Flip Canvas Vertical')
  }
  /** Scales, rotates or flips the active layer around the centre of the image. */
  function turnLayer({ scale = 100, angle = 0, flipX = false, flipY = false }, label = 'Transform') {
    const l = ops.paintable(S)
    if (!l) return
    const { width: w, height: h } = S.doc
    transformLayer(l, new DOMMatrix().translate(w / 2, h / 2).rotate(angle).scale((flipX ? -1 : 1) * scale / 100, (flipY ? -1 : 1) * scale / 100).translate(-w / 2, -h / 2), w, h)
    S.commit(label)
  }
  const select = {
    all: () => { combine(S.doc, new Uint8Array(S.doc.width * S.doc.height).fill(255)); S.commit('Select All') },
    none: () => { if (!S.doc.selection) return; S.last = S.doc.selection; S.doc.selection = null; S.commit('Deselect') },
    again: () => { if (S.last) { S.doc.selection = S.last; S.commit('Reselect') } },
    inverse: () => { combine(S.doc, MASK.invert(S.doc.selection?.mask || new Uint8Array(S.doc.width * S.doc.height))); S.commit('Inverse') },
    layer: () => {
      const d = asImage(ops.active(S).canvas).data
      combine(S.doc, Uint8Array.from({ length: S.doc.width * S.doc.height }, (_, p) => d[p * 4 + 3])); S.commit('Select Layer Pixels')
    },
    background: () => { combine(S.doc, ops.backgroundMask(asImage(flat(S.doc)))); S.commit('Select Background') },
    subject: () => { combine(S.doc, MASK.invert(ops.backgroundMask(asImage(flat(S.doc))))); S.commit('Select Subject') },
    range: async () => {
      const v = await form('Color Range', [{ key: 'color', label: 'Colour', type: 'color', value: S.fg }, { key: 'tolerance', label: 'Fuzziness', type: 'range', min: 0, max: 255, value: 40 }])
      if (v) { combine(S.doc, ops.colourRange(asImage(flat(S.doc)), v.color, v.tolerance)); S.commit('Color Range') }
    },
    modify: async kind => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const v = await form(kind, [{ key: 'by', label: 'Pixels', type: 'number', min: 1, max: 200, value: kind === 'Feather' ? 8 : 4 }])
      if (!v) return
      const { mask } = S.doc.selection
      const next = kind === 'Feather' ? MASK.feather(mask, S.doc.width, S.doc.height, v.by) : MASK.grow(mask, S.doc.width, S.doc.height, kind === 'Expand' ? v.by : -v.by)
      const sel = selectionFromMask(next, S.doc.width, S.doc.height)
      S.doc.selection = sel
      S.commit(kind)
    }
  }
  const edits = {
    undo: () => { if (toolById('transform').t) return toolById('transform').cancel(S); if (S.history.undo(S.doc)) { S.refresh(); keepStep() } else say2('Nothing to undo.') },
    redo: () => { toolById('transform').cancel(S); if (S.history.redo(S.doc)) { S.refresh(); keepStep() } },
    copy: (cut = false) => {
      S.clip = ops.copySelection(S)
      // The picture is promised, not awaited: Safari copies only straight after the key or tap.
      const png = new Promise((done, failed) => S.clip.toBlob(b => (b ? done(b) : failed(new Error('empty')))))
      png.catch(() => {})
      navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': png })]).catch(() => {})
      if (cut && ops.clear(S)) S.commit('Cut')
      else say2('Copied.')
    },
    paste: async () => {
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find(t => t.startsWith('image/'))
          if (type) { ops.place(S, await loadImage(URL.createObjectURL(await item.getType(type))), 'Pasted'); return S.commit('Paste') }
        }
      } catch {}
      if (S.clip) { ops.addLayer(S, { name: 'Pasted' }); edit(ops.active(S)).drawImage(S.clip, 0, 0); S.commit('Paste') }
    },
    clear: () => { if (ops.clear(S)) S.commit('Clear') },
    contentFill: () => {
      if (!S.doc.selection) return say2('Select what to remove first (lasso or marquee), then Content-Aware Fill.')
      if (ops.contentFill(S)) { S.doc.selection = null; S.commit('Content-Aware Fill') }
    },
    fill: async () => {
      const pats = patterns()
      const v = await form('Fill', [{ key: 'use', label: 'Contents', type: 'select', options: [['fg', 'Foreground colour'], ['bg', 'Background colour'], ['c', 'Colour…'], ['p', 'Pattern']], value: 'fg' },
        { key: 'color', label: 'Colour', type: 'color', value: S.fg }, { key: 'pattern', label: 'Pattern', type: 'select', options: Object.keys(pats).map(k => [k, k]), value: Object.keys(pats)[0] }])
      if (v && ops.fill(S, v.use === 'fg' ? S.fg : v.use === 'bg' ? S.bg : v.use === 'p' ? { pattern: pats[v.pattern] } : v.color)) S.commit(v.use === 'p' ? 'Fill Pattern' : 'Fill')
    },
    definePattern: async () => {
      if (!S.doc.selection) return say2('Select the area to use as a pattern first.')
      const b = S.doc.selection.bounds
      if (b.w > 512 || b.h > 512) return say2('A pattern can be up to 512 × 512 pixels.')
      const name = await ctx.ask({ title: 'Define pattern', input: 'Name', value: 'Pattern ' + (Object.keys(saved(PATTERN_KEY)).length + 1), ok: 'Save' })
      if (!name) return
      const c = canvas(b.w, b.h)
      c.getContext('2d').drawImage(flat(S.doc), -b.x, -b.y)
      try { localStorage.setItem(PATTERN_KEY, JSON.stringify({ ...saved(PATTERN_KEY), [name.slice(0, 40)]: c.toDataURL() })) } catch { return say2('This browser is out of space for patterns.') }
      userPatterns[name.slice(0, 40)] = c
      say2(`Saved the pattern “${name}”. Use it from Edit → Fill.`)
    },
    stroke: async () => {
      if (!S.doc.selection) return say2('Make a selection to stroke first.')
      const v = await form('Stroke', [{ key: 'width', label: 'Width', type: 'number', min: 1, max: 200, value: 4 }, { key: 'color', label: 'Colour', type: 'color', value: S.fg }])
      const l = v && ops.paintable(S)
      if (!l) return
      const { mask } = S.doc.selection
      const outer = MASK.grow(mask, S.doc.width, S.doc.height, v.width)
      const ring = outer.map((o, p) => Math.max(0, o - mask[p]))
      const keep = S.doc.selection
      S.doc.selection = selectionFromMask(ring, S.doc.width, S.doc.height)
      if (S.doc.selection) ops.fill(S, v.color, l)
      S.doc.selection = keep
      S.commit('Stroke')
    },
    freeTransform: () => { pick('transform'); toolById('transform').begin(S) },
    transform: async () => {
      const v = await form('Transform layer', [{ key: 'scale', label: 'Scale %', type: 'range', min: 1, max: 400, value: 100 }, { key: 'angle', label: 'Rotate °', type: 'range', min: -180, max: 180, value: 0 }])
      if (v) turnLayer(v, 'Free Transform')
    }
  }
  const layerCmd = {
    // A new layer joins the selected layer's group; with a group selected it goes above the group, as in Photoshop.
    new: () => { ops.addLayer(S, { group: ops.active(S)?.group ?? null }); S.commit('New Layer') },
    group: () => {
      const l = ops.active(S)
      const header = { ...ops.addLayer(S, { kind: 'group', name: 'Group ' + (S.doc.layers.filter(x => x.kind === 'group').length + 1), group: l.group }) }
      S.doc.layers[S.doc.active] = header
      l.group = header.id
      S.commit('Group Layers')
    },
    ungroup: () => {
      const l = ops.active(S)
      const header = l.kind === 'group' ? l : S.doc.layers.find(x => x.id === l.group)
      if (!header) return say2('This layer is not in a group.')
      for (const m of members(S.doc, header.id)) m.group = header.group
      S.doc.layers.splice(S.doc.layers.indexOf(header), 1)
      S.doc.active = Math.min(S.doc.active, S.doc.layers.length - 1)
      S.commit('Ungroup Layers')
    },
    intoGroup: async () => {
      const l = ops.active(S)
      const groups = S.doc.layers.filter(x => x.kind === 'group' && x !== l && !inside(S.doc, x, l.id))
      if (!groups.length) return say2('There is no group yet: Layer → Group Layer makes one.')
      const v = await form('Move into group', [{ key: 'g', label: 'Group', type: 'select', options: [['', 'None (top level)'], ...groups.map(x => [String(x.id), x.name])], value: String(groups[0].id) }])
      if (!v) return
      l.group = v.g ? +v.g : null
      S.commit('Move Into Group')
    },
    mergeGroup: () => {
      const l = ops.active(S)
      const header = l.kind === 'group' ? l : S.doc.layers.find(x => x.id === l.group)
      if (!header) return say2('Select a group to merge.')
      mergeGroup(S.doc, header)
      S.commit('Merge Group')
    },
    adjustLayer: async () => {
      const options = ADJUSTMENTS.filter(([, , , f]) => Array.isArray(f) || f === 'curve' || f === null)
      const v = await form('New adjustment layer', [{ key: 'name', label: 'Adjustment', type: 'select', options: options.map(([n, t]) => [n, t.replace('…', '')]), value: 'hueSaturation' }], { ok: 'Next' })
      if (!v) return
      const [name, title] = ADJUSTMENTS.find(a => a[0] === v.name)
      const l = ops.active(S)
      const m = canvas(S.doc.width, S.doc.height)
      const mg = m.getContext('2d'); mg.fillStyle = '#fff'; mg.fillRect(0, 0, m.width, m.height)
      const adj = ops.addLayer(S, { kind: 'adjust', name: title.replace('…', ''), adjust: { name, params: {} }, mask: m, group: l?.group ?? null })
      if (!(await layerCmd.editAdjust(adj, true))) { S.doc.layers.splice(S.doc.layers.indexOf(adj), 1); S.doc.active = Math.max(0, S.doc.active - 1); S.render(); return }
    },
    /** Changes an adjustment layer's settings with live preview; nothing below it is touched. */
    editAdjust: async (l, fresh = false) => {
      const def = ADJUSTMENTS.find(a => a[0] === l.adjust.name)
      const fields = def[3]
      const before = l.adjust
      if (!fields) { S.commit('New ' + l.name); return true }
      const list = fields === 'curve' ? [{ key: 'points', type: 'curve' }]
        : fields === 'photo' ? [{ key: 'color', label: 'Filter colour', type: 'color', value: before.params.color || '#ec8a00' }, { key: 'density', label: 'Density', type: 'range', min: 1, max: 100, value: before.params.density ?? 25 }]
          : fieldsOf(fields).map(f => ({ ...f, value: before.params[f.key] ?? f.value }))
      const done = await form(l.name, list, { live: values => { l.adjust = { name: before.name, params: values }; S.render() } })
      if (!done) { l.adjust = before; S.render(); return false }
      l.adjust = { name: before.name, params: done }
      S.commit(fresh ? 'New ' + l.name : 'Edit ' + l.name)
      return true
    },
    viaCopy: (cut = false) => {
      const c = ops.copySelection(S)
      if (cut && !ops.clear(S)) return
      ops.addLayer(S, { name: cut ? 'Layer via Cut' : 'Layer via Copy' })
      edit(ops.active(S)).drawImage(c, 0, 0)
      S.doc.selection = null
      S.commit(cut ? 'Layer via Cut' : 'Layer via Copy')
    },
    duplicate: () => {
      const l = ops.active(S)
      if (l.kind === 'group') return say2('Duplicate the layers inside the group, or merge the group first.')
      S.doc.layers.splice(S.doc.active + 1, 0, { ...l, id: nextId(), name: l.name + ' copy', canvas: cloneCanvas(l.canvas), mask: l.mask && cloneCanvas(l.mask), style: structuredClone(l.style || {}), text: l.text && { ...l.text } })
      S.doc.active++
      S.commit('Duplicate Layer')
    },
    remove: () => {
      const l = ops.active(S)
      // Deleting a group deletes what is in it, as in Photoshop.
      const gone = l.kind === 'group' ? S.doc.layers.filter(x => x === l || inside(S.doc, x, l.id)) : [l]
      if (S.doc.layers.length - gone.length < 1) return say2('An image needs at least one layer.')
      S.doc.layers = S.doc.layers.filter(x => !gone.includes(x))
      S.doc.active = Math.min(S.doc.active, S.doc.layers.length)
      S.doc.active = Math.max(0, S.doc.active - 1)
      S.commit('Delete Layer')
    },
    arrange: by => {
      const i = S.doc.active
      const j = by === Infinity ? S.doc.layers.length - 1 : by === -Infinity ? 0 : Math.max(0, Math.min(S.doc.layers.length - 1, i + by))
      if (i === j) return
      const [l] = S.doc.layers.splice(i, 1)
      S.doc.layers.splice(j, 0, l)
      S.doc.active = j
      S.commit('Arrange')
    },
    mergeDown: () => { if (mergeDown(S.doc, S.doc.active)) S.commit('Merge Down'); else say2('Merge down needs two visible picture layers, one above the other in the same group.') },
    mergeVisible: () => { flatten(S.doc, true); S.commit('Merge Visible') },
    flatten: () => { flatten(S.doc); S.commit('Flatten Image') },
    stamp: () => { const c = flat(S.doc); ops.addLayer(S, { name: 'Stamp visible', canvas: c }); S.commit('Stamp Visible') },
    mask: kind => {
      const l = ops.active(S)
      const m = canvas(S.doc.width, S.doc.height)
      const mg = m.getContext('2d')
      mg.fillStyle = '#fff'
      if (kind === 'reveal') mg.fillRect(0, 0, m.width, m.height)
      else if (kind === 'selection') { if (!S.doc.selection) return say2('Make a selection first.'); mg.drawImage(selectionAlpha(S.doc.selection), 0, 0) }
      l.mask = m
      l.v++
      S.commit('Add Layer Mask')
    },
    unmask: apply => {
      const l = ops.active(S)
      if (!l.mask) return
      if (apply) { const gm = edit(l); gm.globalCompositeOperation = 'destination-in'; gm.drawImage(l.mask, 0, 0) }
      l.mask = null
      l.v++
      S.commit(apply ? 'Apply Layer Mask' : 'Delete Layer Mask')
    },
    rasterize: () => { const l = ops.active(S); if (l.text) { l.text = null; S.commit('Rasterize Type') } },
    style: async () => {
      const l = ops.active(S)
      const s = l.style || {}
      const before = structuredClone(s)
      const v = await form('Layer style', [
        { key: 'shadowOn', label: 'Drop shadow', type: 'check', value: !!s.shadow?.on }, { key: 'shadowColor', label: 'Shadow colour', type: 'color', value: s.shadow?.color || '#000000' },
        { key: 'shadowBlur', label: 'Shadow size', type: 'range', min: 0, max: 100, value: s.shadow?.blur ?? 16 }, { key: 'shadowX', label: 'Shadow X', type: 'range', min: -100, max: 100, value: s.shadow?.x ?? 8 },
        { key: 'shadowY', label: 'Shadow Y', type: 'range', min: -100, max: 100, value: s.shadow?.y ?? 8 }, { key: 'shadowOpacity', label: 'Shadow opacity', type: 'range', min: 0, max: 100, value: Math.round((s.shadow?.opacity ?? 0.6) * 100) },
        { key: 'strokeOn', label: 'Stroke', type: 'check', value: !!s.stroke?.on }, { key: 'strokeColor', label: 'Stroke colour', type: 'color', value: s.stroke?.color || '#000000' },
        { key: 'strokeWidth', label: 'Stroke width', type: 'range', min: 1, max: 40, value: s.stroke?.width ?? 4 },
        { key: 'glowOn', label: 'Outer glow', type: 'check', value: !!s.glow?.on }, { key: 'glowColor', label: 'Glow colour', type: 'color', value: s.glow?.color || '#ffd54f' },
        { key: 'glowBlur', label: 'Glow size', type: 'range', min: 1, max: 120, value: s.glow?.blur ?? 24 },
        { key: 'innerOn', label: 'Inner shadow', type: 'check', value: !!s.inner?.on }, { key: 'innerColor', label: 'Inner shadow colour', type: 'color', value: s.inner?.color || '#000000' },
        { key: 'innerBlur', label: 'Inner shadow size', type: 'range', min: 0, max: 60, value: s.inner?.blur ?? 10 },
        { key: 'iglowOn', label: 'Inner glow', type: 'check', value: !!s.innerGlow?.on }, { key: 'iglowColor', label: 'Inner glow colour', type: 'color', value: s.innerGlow?.color || '#fff59d' },
        { key: 'bevelOn', label: 'Bevel & Emboss', type: 'check', value: !!s.bevel?.on }, { key: 'bevelSize', label: 'Bevel size', type: 'range', min: 1, max: 40, value: s.bevel?.size ?? 6 },
        { key: 'bevelDepth', label: 'Bevel depth %', type: 'range', min: 1, max: 1000, value: s.bevel?.depth ?? 100 }, { key: 'bevelAngle', label: 'Light angle', type: 'range', min: 0, max: 360, value: s.bevel?.angle ?? 120 },
        { key: 'overlayOn', label: 'Color overlay', type: 'check', value: !!s.overlay?.on }, { key: 'overlayColor', label: 'Overlay colour', type: 'color', value: s.overlay?.color || '#ff3b30' },
        { key: 'gradOn', label: 'Gradient overlay', type: 'check', value: !!s.gradient?.on }, { key: 'gradFrom', label: 'Gradient from', type: 'color', value: s.gradient?.from || '#000000' },
        { key: 'gradTo', label: 'Gradient to', type: 'color', value: s.gradient?.to || '#ffffff' }, { key: 'gradAngle', label: 'Gradient angle', type: 'range', min: 0, max: 360, value: s.gradient?.angle ?? 90 },
        { key: 'fill', label: 'Fill opacity % (pixels only, not effects)', type: 'range', min: 0, max: 100, value: Math.round((s.fill ?? 1) * 100) }],
      { live: v => { l.style = { shadow: { on: v.shadowOn, color: v.shadowColor, blur: v.shadowBlur, x: v.shadowX, y: v.shadowY, opacity: v.shadowOpacity / 100 },
        stroke: { on: v.strokeOn, color: v.strokeColor, width: v.strokeWidth }, glow: { on: v.glowOn, color: v.glowColor, blur: v.glowBlur },
        inner: { on: v.innerOn, color: v.innerColor, blur: v.innerBlur }, innerGlow: { on: v.iglowOn, color: v.iglowColor, blur: 14 },
        bevel: { on: v.bevelOn, size: +v.bevelSize, depth: +v.bevelDepth, angle: +v.bevelAngle }, overlay: { on: v.overlayOn, color: v.overlayColor },
        gradient: { on: v.gradOn, from: v.gradFrom, to: v.gradTo, angle: +v.gradAngle }, fill: v.fill / 100 }; l.v++; S.render() } })
      if (!v) { l.style = before; l.v++; S.render(); return }
      S.commit('Layer Style')
    }
  }
  const saveProject = async () => { settle(); ctx.download('ocade-image.ocadeimg', new Blob([JSON.stringify(await serialize(S.doc))], { type: 'application/json' })); say2('Saved the project with all its layers.') }
  const shortcuts = () => form('Keyboard shortcuts', [{ key: 'x', label: TOOLS.map(t => `${t.key.toUpperCase()} ${t.name}`).join(' · ') + ' · Shift+key: next tool in the group · Space: hand · X swap colours · D default colours · [ ] brush size · Ctrl+Z undo · Shift+Ctrl+Z redo · Ctrl+A/D select all/none · Shift+Ctrl+I inverse · Ctrl+J layer via copy · Ctrl+E merge down · Ctrl+L/M/U/B levels, curves, hue/saturation, colour balance · Ctrl+I invert · Ctrl+F last filter · Ctrl+0 fit · Ctrl+1 100% · Ctrl+= / Ctrl+- zoom · Delete clear · Alt+Backspace fill', type: 'note' }], { ok: 'Close' })
  function toggleRulers() {
    S.rulers = !S.rulers
    viewWrap.dataset.rulers = String(S.rulers)
    S.render()
  }
  async function newGuide() {
    const v = await form('New guide', [{ key: 'axis', label: 'Orientation', type: 'select', options: [['x', 'Vertical'], ['y', 'Horizontal']], value: 'x' },
      { key: 'at', label: 'Position (px)', type: 'number', min: 0, max: 8000, value: Math.round(S.doc.width / 2) }])
    if (!v) return
    S.doc.guides = [...(S.doc.guides || []), { axis: v.axis, at: +v.at }]
    S.showGuides = true
    S.commit('New Guide')
  }
  /** Quick Mask (Q): the selection becomes a red overlay you paint on; Q again turns it back into a selection. */
  function toggleQuick() {
    const { width: w, height: h } = S.doc
    if (!S.quick) {
      const m = canvas(w, h)
      const mg = m.getContext('2d')
      if (S.doc.selection) {
        const img = mg.createImageData(w, h)
        S.doc.selection.mask.forEach((v, p) => { img.data[p * 4 + 3] = v })
        mg.putImageData(img, 0, 0)
      }
      S.quick = { name: 'Quick Mask', canvas: m, mask: m, v: 0, visible: true, opacity: 1 }
      say2('Quick Mask: paint with black to deselect, white or the eraser to select. Press Q to finish.')
    } else {
      const a = S.quick.mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
      S.quick = null
      combine(S.doc, Uint8Array.from({ length: w * h }, (_, p) => a[p * 4 + 3]))
      S.commit('Quick Mask')
    }
    drawTools()
    S.render()
  }
  function drawChannels() {
    const pick2 = c => { S.channel = c; drawChannels(); S.render() }
    const eye = c => {
      if (c === 'rgb') S.chanOff.clear()
      else S.chanOff.has(c) ? S.chanOff.delete(c) : S.chanOff.add(c)
      drawChannels(); S.render()
    }
    // Small previews: each channel as grey, the composite in colour, alpha from the active layer.
    const T = 28
    const small = canvas(T, T)
    small.getContext('2d').drawImage(flat(S.doc), 0, 0, T, T)
    const sd = small.getContext('2d').getImageData(0, 0, T, T).data
    const al = ops.active(S)?.canvas
    let ad = null
    if (al) { const a = canvas(T, T); a.getContext('2d').drawImage(al, 0, 0, T, T); ad = a.getContext('2d').getImageData(0, 0, T, T).data }
    const thumb = c => {
      const t = canvas(T, T)
      t.className = 'studio-chan-thumb'
      t.setAttribute('aria-hidden', 'true')
      const tg = t.getContext('2d')
      const img = tg.createImageData(T, T)
      const k = CHANNEL[c]
      for (let i = 0; i < img.data.length; i += 4) {
        if (k == null) { img.data.set(sd.subarray(i, i + 4), i); continue }
        img.data[i] = img.data[i + 1] = img.data[i + 2] = k === 3 ? (ad ? ad[i + 3] : 0) : sd[i + k]
        img.data[i + 3] = 255
      }
      tg.putImageData(img, 0, 0)
      return t
    }
    channelList.replaceChildren(...[['rgb', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue'], ['a', 'Alpha']].map(([c, name]) => el('li', {},
      c === 'a' ? el('span', { className: 'studio-eye' }) : el('button', { type: 'button', className: 'studio-eye',
        ariaLabel: c === 'rgb' ? 'Show all colour channels' : `${S.chanOff.has(c) ? 'Show' : 'Hide'} ${name} channel`, ariaPressed: String(c === 'rgb' ? !S.chanOff.size : !S.chanOff.has(c)), onclick: () => eye(c) }, icon((c === 'rgb' ? !S.chanOff.size : !S.chanOff.has(c)) ? 'eye' : 'eye-off', 16)),
      thumb(c),
      el('button', { type: 'button', className: 'studio-layer-name', textContent: name, title: c === 'rgb' ? 'Paint and adjust all channels' : `Paint and adjust only the ${name.toLowerCase()} channel`, ariaPressed: String(S.channel === c), onclick: () => pick2(c) }),
      c === 'rgb' ? '' : el('button', { type: 'button', className: 'btn small', textContent: 'Select', title: `Load the ${name.toLowerCase()} channel as a selection`, ariaLabel: `Select: load ${name} as selection`, onclick: () => {
        const d = asImage(flat(S.doc)).data
        const i = CHANNEL[c]
        if (i === 3) { const l = ops.active(S); if (!l?.canvas) return; const ad2 = asImage(l.canvas).data; combine(S.doc, Uint8Array.from({ length: S.doc.width * S.doc.height }, (_, p) => ad2[p * 4 + 3])); return S.commit('Load Alpha Channel') }
        combine(S.doc, Uint8Array.from({ length: S.doc.width * S.doc.height }, (_, p) => d[p * 4 + i]))
        S.commit(`Load ${name} Channel`)
      } }))))
  }
  // ---------- more image, select, layer and action commands ----------
  const allLayers = (name, label) => {
    for (const l of S.doc.layers) if (l.canvas && l.kind !== 'adjust' && l.kind !== 'group') putPixels(l, ADJUST[name](asImage(l.canvas), {}))
    S.commit(label)
  }
  const more = {
    exportPsd: () => {
      const parts = S.doc.layers.filter(l => l.kind !== 'adjust').map(l => ({ id: l.id, group: l.group ?? null, kind: l.kind, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, clip: l.clip,
        // Styles are drawn into the pixels: a shadow then looks the same in every program.
        image: l.kind ? null : asImage(visual({ ...l, mask: null })), mask: l.mask ? alphaOf(asImage(l.mask)) : null }))
      ctx.download('ocade-image.psd', new Blob([writePsd(S.doc.width, S.doc.height, parts, asImage(flat(S.doc)))], { type: 'image/vnd.adobe.photoshop' }))
      const left = S.doc.layers.filter(l => l.kind === 'adjust').length
      say2(left ? `Exported a layered .psd. ${left} adjustment layer${left === 1 ? ' is' : 's are'} not in it as a layer: merge ${left === 1 ? 'it' : 'them'} down first to keep the look.` : 'Exported a layered .psd.')
    },
    trim: () => {
      const d = asImage(flat(S.doc)).data, { width: w, height: h } = S.doc
      let x0 = w, y0 = h, x1 = -1, y1 = -1
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
      if (x1 < 0) return say2('The picture is empty.')
      transformAll(S.doc, x1 - x0 + 1, y1 - y0 + 1, new DOMMatrix([1, 0, 0, 1, -x0, -y0]), { crop: true }); S.fit(); S.commit('Trim')
    },
    rotateBy: async () => { const v = await form('Rotate canvas', [{ key: 'deg', label: 'Angle (degrees, clockwise)', type: 'number', min: -359, max: 359, value: 15 }]); if (v) rotateCanvas(+v.deg) },
    grow: () => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const src = asImage(ops.active(S).canvas), { mask } = S.doc.selection, { width: w } = S.doc
      const at = mask.findIndex(v => v > 127)
      const seed = similar(src, at % w, (at / w) | 0, 32, true)
      combine(S.doc, seed.map((v, p) => Math.max(v, mask[p]))); S.commit('Grow')
    },
    similar: () => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const src = asImage(ops.active(S).canvas), { mask } = S.doc.selection, { width: w } = S.doc
      const at = mask.findIndex(v => v > 127)
      const all = similar(src, at % w, (at / w) | 0, 32, false)
      combine(S.doc, all.map((v, p) => Math.max(v, mask[p]))); S.commit('Similar')
    },
    border: async () => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const v = await form('Border', [{ key: 'by', label: 'Width (pixels)', type: 'number', min: 1, max: 200, value: 6 }])
      if (!v) return
      const { mask } = S.doc.selection, { width: w, height: h } = S.doc
      const out = MASK.grow(mask, w, h, Math.ceil(v.by / 2)), inner = MASK.grow(mask, w, h, -Math.ceil(v.by / 2))
      S.doc.selection = selectionFromMask(out.map((x, p) => Math.max(0, x - inner[p])), w, h); S.commit('Border')
    },
    smooth: async () => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const v = await form('Smooth', [{ key: 'by', label: 'Sample radius', type: 'number', min: 1, max: 100, value: 4 }])
      if (!v) return
      const { width: w, height: h } = S.doc, soft = MASK.feather(S.doc.selection.mask, w, h, v.by)
      S.doc.selection = selectionFromMask(soft.map(x => (x > 127 ? 255 : 0)), w, h); S.commit('Smooth')
    },
    saveSel: async () => {
      if (!S.doc.selection) return say2('Make a selection first.')
      const v = await form('Save selection', [{ key: 'name', label: 'Name', type: 'text', value: 'Alpha ' + ((S.doc.saved?.length || 0) + 1) }])
      if (!v) return
      S.doc.saved = [...(S.doc.saved || []), { name: v.name || 'Alpha', mask: new Uint8Array(S.doc.selection.mask) }]
      S.commit('Save Selection')
    },
    loadSel: async () => {
      if (!S.doc.saved?.length) return say2('No saved selections yet.')
      const v = await form('Load selection', [{ key: 'i', label: 'Selection', type: 'select', options: S.doc.saved.map((x, i) => [String(i), x.name]), value: '0' }])
      if (!v) return
      combine(S.doc, new Uint8Array(S.doc.saved[+v.i].mask)); S.commit('Load Selection')
    },
    clip: on => { const l = ops.active(S); if (!l) return; if (on && S.doc.active === 0) return say2('A clipping mask needs a layer below it.'); l.clip = on; S.commit(on ? 'Create Clipping Mask' : 'Release Clipping Mask') },
    perspective: async kind => {
      const l = ops.paintable(S)
      if (!l) return
      const { width: w, height: h } = S.doc
      const v = await form(kind, kind === 'Perspective'
        ? [{ key: 'top', label: 'Top edge width %', type: 'range', min: 5, max: 200, value: 70 }, { key: 'bottom', label: 'Bottom edge width %', type: 'range', min: 5, max: 200, value: 100 }]
        : ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'].flatMap((n, i) => [{ key: 'x' + i, label: n + ' X', type: 'number', min: -w, max: 2 * w, value: [0, w, w, 0][i] },
          { key: 'y' + i, label: n + ' Y', type: 'number', min: -h, max: 2 * h, value: [0, 0, h, h][i] }]))
      if (!v) return
      const quad = kind === 'Perspective'
        ? [[w * (1 - v.top / 100) / 2, 0], [w * (1 + v.top / 100) / 2, 0], [w * (1 + v.bottom / 100) / 2, h], [w * (1 - v.bottom / 100) / 2, h]]
        : [0, 1, 2, 3].map(i => [+v['x' + i], +v['y' + i]])
      putPixels(l, perspective(asImage(l.canvas), quad)); S.commit(kind)
    },
    warp: async () => {
      const l = ops.paintable(S)
      if (!l) return
      const v = await form('Warp', [{ key: 'style', label: 'Style', type: 'select', options: Object.keys(WARPS).map(k => [k, k[0].toUpperCase() + k.slice(1)]), value: 'arc' },
        { key: 'bend', label: 'Bend %', type: 'range', min: -100, max: 100, value: 50 }])
      if (!v) return
      putPixels(l, warp(asImage(l.canvas), v.style, +v.bend)); S.commit('Warp')
    },
    pathSelect: () => { if (!S.pen?.points.length) return say2('Draw a path with the Pen tool (P) first.'); selectShape(S.doc, pathShape(S.pen.points, true), 'new'); S.commit('Make Selection') },
    pathFill: () => {
      const l = ops.paintable(S)
      if (!l || !S.pen?.points.length) return say2('Draw a path with the Pen tool (P) first.')
      const g = edit(l); g.fillStyle = S.fg; g.fill(pathShape(S.pen.points, true)); l.v++; S.commit('Fill Path')
    },
    pathStroke: () => {
      const l = ops.paintable(S)
      if (!l || !S.pen?.points.length) return say2('Draw a path with the Pen tool (P) first.')
      const g = edit(l); g.strokeStyle = S.fg; g.lineWidth = Math.max(1, (S.opts('brush').size || 10) / 4); g.lineCap = g.lineJoin = 'round'
      g.stroke(pathShape(S.pen.points, S.pen.closed)); l.v++; S.commit('Stroke Path')
    },
    /** Generative Fill: a picture made from the prompt, placed in the selection's box and kept only inside it. */
    genFill: async (prompt, mask, label = 'Generative Fill') => {
      const { width: W, height: H } = S.doc
      let x0 = W, y0 = H, x1 = -1, y1 = -1
      for (let p = 0; p < mask.length; p++) if (mask[p] > 127) { const x = p % W, y = (p / W) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
      if (x1 < 0) return say2('Make a selection first.')
      say2('Generating…')
      try {
        const { image } = await api('image', { prompt, width: x1 - x0 + 1, height: y1 - y0 + 1 })
        if (!image) throw Object.assign(new Error('no image'), { status: 503 })
        const img = await loadImage(image)
        const l = ops.addLayer(S, { name: label + ': ' + prompt.slice(0, 24) }), g = edit(l)
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = Math.max(bw / img.width, bh / img.height)
        g.drawImage(img, x0 + (bw - img.width * k) / 2, y0 + (bh - img.height * k) / 2, img.width * k, img.height * k)
        const m = canvas(W, H), md = new ImageData(W, H)
        for (let p = 0; p < mask.length; p++) md.data[p * 4 + 3] = mask[p]
        m.getContext('2d').putImageData(md, 0, 0)
        g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-over'
        S.commit(label)
        say2('Added a generated layer inside the selection.')
      } catch (e) {
        say2(e.status === 429 ? 'The usage limit for this window is reached.' : 'Generation is not available right now.')
      }
    },
    fillPrompt: async () => {
      if (!S.doc.selection) return say2('Select the area to fill first.')
      const v = await form('Generative Fill', [{ key: 'prompt', label: 'What to put in the selection', type: 'text', value: '' }])
      if (v?.prompt) more.genFill(v.prompt, S.doc.selection.mask)
    },
    expand: async () => {
      const v = await form('Generative Expand', [{ key: 'by', label: 'Pixels to add on each side', type: 'number', min: 1, max: 2000, value: 64 },
        { key: 'prompt', label: 'What the new area shows', type: 'text', value: 'continue the scene naturally' }])
      if (!v) return
      const by = Math.max(1, v.by | 0), { width: w, height: h } = S.doc
      transformAll(S.doc, w + by * 2, h + by * 2, new DOMMatrix([1, 0, 0, 1, by, by]), { crop: true }); S.fit()
      const W = w + by * 2, mask = new Uint8Array(W * (h + by * 2))
      for (let p = 0; p < mask.length; p++) { const x = p % W, y = (p / W) | 0; mask[p] = x < by || y < by || x >= by + w || y >= by + h ? 255 : 0 }
      S.commit('Expand Canvas')
      more.genFill(v.prompt, mask, 'Generative Expand')
    },
    record: () => { S.recording = []; say2('Recording: run adjustments and filters, then stop.') },
    stop: () => {
      if (!S.recording) return
      if (S.recording.length) S.actions = [...(S.actions || []), { name: 'Action ' + ((S.actions?.length || 0) + 1), steps: S.recording }]
      say2(`Recorded ${S.recording.length} step${S.recording.length === 1 ? '' : 's'}.`)
      S.recording = null
    },
    play: action => {
      for (const st of action.steps) ops.apply(S, st.kind, st.name, st.params)
      S.commit('Play ' + action.name)
    }
  }
  const MENUS = {
    File: () => [
      { text: 'New…', sub: 'Alt+Ctrl+N', run: newImage }, { text: 'Open image…', sub: 'Ctrl+O', run: async () => { const [f] = await choose('image/*,.ocadeimg,.json,.psd'); if (f) openFile(f) } },
      { text: 'Recent pictures…', run: recent }, { text: 'Place image as layer…', run: async () => { for (const f of await choose('image/*', true)) await openFile(f, true) } }, '-',
      { text: 'Save project (.ocadeimg)', sub: 'Ctrl+S', run: saveProject },
      { text: 'Export PNG', sub: 'Shift+Ctrl+S', run: () => exportAs('image/png') }, { text: 'Export layered PSD', run: more.exportPsd }, { text: 'Export JPG', run: () => exportAs('image/jpeg', 0.92) }, { text: 'Export WebP', run: () => exportAs('image/webp', 0.92) }],
    Edit: () => [
      { text: 'Undo ' + (S.history.canUndo() ? S.history.entries[S.history.at].label : ''), sub: 'Ctrl+Z', disabled: !S.history.canUndo(), run: edits.undo },
      { text: 'Redo', sub: 'Shift+Ctrl+Z', disabled: !S.history.canRedo(), run: edits.redo }, '-',
      { text: 'Cut', sub: 'Ctrl+X', run: () => edits.copy(true) }, { text: 'Copy', sub: 'Ctrl+C', run: () => edits.copy() }, { text: 'Paste', sub: 'Ctrl+V', run: edits.paste },
      { text: 'Clear', sub: 'Delete', run: edits.clear }, { text: 'Content-Aware Fill', sub: 'Shift+Backspace', disabled: !S.doc.selection, run: edits.contentFill }, { text: 'Generative Fill (AI)…', disabled: !S.doc.selection, run: more.fillPrompt }, { text: 'Generative Expand (AI)…', run: more.expand }, '-', { text: 'Fill…', sub: 'Shift+F5', run: edits.fill }, { text: 'Stroke…', run: edits.stroke }, '-',
      { text: 'Free Transform (handles)', sub: 'Alt+Ctrl+T', run: edits.freeTransform }, { text: 'Perspective…', run: () => more.perspective('Perspective') }, { text: 'Distort (four corners)…', run: () => more.perspective('Distort') }, { text: 'Warp…', run: more.warp }, { text: 'Transform numerically…', run: edits.transform },
      { text: 'Define Pattern…', disabled: !S.doc.selection, run: edits.definePattern }, { text: 'Rotate layer 90° clockwise', run: () => turnLayer({ angle: 90 }, 'Rotate 90°') },
      { text: 'Rotate layer 180°', run: () => turnLayer({ angle: 180 }, 'Rotate 180°') },
      { text: 'Flip layer horizontal', run: () => turnLayer({ flipX: true }, 'Flip Horizontal') }, { text: 'Flip layer vertical', run: () => turnLayer({ flipY: true }, 'Flip Vertical') }],
    Image: () => [{ text: 'Image Size…', sub: 'Alt+Ctrl+I', run: imageSize }, { text: 'Canvas Size…', sub: 'Alt+Ctrl+C', run: canvasSize },
      { text: 'Rotate 90° clockwise', run: () => rotateCanvas(90) }, { text: 'Rotate 90° counter-clockwise', run: () => rotateCanvas(-90) }, { text: 'Rotate 180°', run: () => rotateCanvas(180) },
      { text: 'Flip canvas horizontal', run: () => flipCanvas(true) }, { text: 'Flip canvas vertical', run: () => flipCanvas(false) },
      { text: 'Arbitrary rotation…', run: more.rotateBy }, { text: 'Trim transparent edges', run: more.trim },
      { text: 'Auto Contrast', sub: 'Alt+Shift+Ctrl+L', run: () => adjust('adjust', 'autoContrast', 'Auto Contrast') }, { text: 'Auto Color', sub: 'Shift+Ctrl+B', run: () => adjust('adjust', 'autoTone', 'Auto Color') },
      { label: 'Mode' }, { text: 'Grayscale', run: () => allLayers('grayscale', 'Grayscale') }, { text: 'Indexed Color (web palette, dithered)', run: () => allLayers('indexed', 'Indexed Color') },
      { text: 'Crop to selection', disabled: !S.doc.selection, run: () => { const b = S.doc.selection.bounds; transformAll(S.doc, b.w, b.h, new DOMMatrix([1, 0, 0, 1, -b.x, -b.y]), { crop: true }); S.fit(); S.commit('Crop') } }],
    Adjust: () => ADJUSTMENTS.map(([name, title, sub, fields]) => ({ text: title, sub, run: () => adjust('adjust', name, title, fields) })),
    Layer: () => [{ text: 'New layer', sub: 'Shift+Ctrl+N', run: layerCmd.new }, { text: 'New adjustment layer…', run: layerCmd.adjustLayer },
      { text: 'Group layer', sub: 'Ctrl+G', run: layerCmd.group }, { text: 'Ungroup', sub: 'Shift+Ctrl+G', run: layerCmd.ungroup },
      { text: 'Move into group…', run: layerCmd.intoGroup }, { text: 'Merge group', run: layerCmd.mergeGroup }, { text: 'Layer via Copy', sub: 'Ctrl+J', run: () => layerCmd.viaCopy() },
      { text: 'Layer via Cut', sub: 'Shift+Ctrl+J', run: () => layerCmd.viaCopy(true) }, { text: 'Duplicate layer', run: layerCmd.duplicate }, { text: 'Delete layer', run: layerCmd.remove },
      { text: 'Rename layer…', run: () => rename(S.doc.active) }, '-', { text: 'Layer style…', run: layerCmd.style },
      { text: 'Add mask: reveal all', run: () => layerCmd.mask('reveal') }, { text: 'Add mask: hide all', run: () => layerCmd.mask('hide') },
      { text: 'Add mask from selection', run: () => layerCmd.mask('selection') }, { text: 'Apply mask', run: () => layerCmd.unmask(true) }, { text: 'Delete mask', run: () => layerCmd.unmask(false) },
      { text: 'Rasterize type', run: layerCmd.rasterize }, { text: 'Create Clipping Mask', sub: 'Alt+Ctrl+G', run: () => more.clip(true) }, { text: 'Release Clipping Mask', run: () => more.clip(false) }, '-', { text: 'Bring to front', sub: 'Shift+Ctrl+]', run: () => layerCmd.arrange(Infinity) },
      { text: 'Bring forward', sub: 'Ctrl+]', run: () => layerCmd.arrange(1) }, { text: 'Send backward', sub: 'Ctrl+[', run: () => layerCmd.arrange(-1) },
      { text: 'Send to back', sub: 'Shift+Ctrl+[', run: () => layerCmd.arrange(-Infinity) }, '-', { text: 'Merge down', sub: 'Ctrl+E', run: layerCmd.mergeDown },
      { text: 'Merge visible', sub: 'Shift+Ctrl+E', run: layerCmd.mergeVisible }, { text: 'Stamp visible to a new layer', sub: 'Shift+Ctrl+Alt+E', run: layerCmd.stamp },
      { text: 'Flatten image', run: layerCmd.flatten }],
    Select: () => [{ text: 'All', sub: 'Ctrl+A', run: select.all }, { text: 'Deselect', sub: 'Ctrl+D', run: select.none }, { text: 'Reselect', sub: 'Shift+Ctrl+D', run: select.again },
      { text: 'Inverse', sub: 'Shift+Ctrl+I', run: select.inverse }, { text: 'Layer pixels', run: select.layer },
      { text: 'Subject', run: select.subject }, { text: 'Background', run: select.background }, { text: 'Color Range (foreground colour)…', run: select.range }, '-',
      { text: 'Grow', run: more.grow }, { text: 'Similar', run: more.similar }, { text: 'Border…', run: more.border }, { text: 'Smooth…', run: more.smooth },
      { text: 'Save Selection…', run: more.saveSel }, { text: 'Load Selection…', run: more.loadSel }, '-',
      { text: 'Expand…', run: () => select.modify('Expand') }, { text: 'Contract…', run: () => select.modify('Contract') }, { text: 'Feather…', sub: 'Shift+F6', run: () => select.modify('Feather') }],
    Filter: () => [{ text: 'Last filter' + (S.lastFilter ? ': ' + S.lastFilter[1].replace('…', '') : ''), sub: 'Ctrl+F', disabled: !S.lastFilter, run: () => adjust('filter', ...S.lastFilter) }, '-',
      ...FILTERS.map(([name, title, fields]) => ({ text: title, run: () => adjust('filter', name, title, fields) })),
      ...MENU_FILTERS.flatMap(([group, list]) => [{ label: group }, ...list.map(([name, title, fields]) => ({ text: title, run: () => adjust('filter', name, title, fields) }))])],
    View: () => [{ text: 'Zoom in', sub: 'Ctrl+=', run: () => S.zoomBy(1.25) }, { text: 'Zoom out', sub: 'Ctrl+-', run: () => S.zoomBy(0.8) },
      { text: 'Fit on screen', sub: 'Ctrl+0', run: S.fit }, { text: 'Actual pixels (100%)', sub: 'Ctrl+1', run: () => { S.zoom = 1; S.fitted = false; size(); S.render() } },
      { text: (S.grid ? '✓ ' : '') + 'Grid', sub: "Ctrl+'", run: () => { S.grid = !S.grid; S.render() } },
      { text: (S.rulers ? '✓ ' : '') + 'Rulers', sub: 'Ctrl+R', run: toggleRulers },
      { text: (S.showGuides ? '✓ ' : '') + 'Guides', sub: 'Ctrl+;', run: () => { S.showGuides = !S.showGuides; S.render() } },
      { text: (S.snap ? '✓ ' : '') + 'Snap', sub: 'Shift+Ctrl+;', run: () => { S.snap = !S.snap } },
      { text: 'New guide…', run: newGuide }, { text: 'Clear guides', disabled: !S.doc.guides?.length, run: () => { S.doc.guides = []; S.commit('Clear Guides') } },
      { text: (S.quick ? '✓ ' : '') + 'Quick Mask', sub: 'Q', run: toggleQuick }],
    Window: () => ['Layers', 'Channels', 'History', 'Colours'].map(name => ({ text: (panels[name].hidden ? '' : '✓ ') + name, run: () => { panels[name].hidden = !panels[name].hidden } })),
    Paths: () => [{ text: 'Make Selection from path', run: more.pathSelect }, { text: 'Fill Path (foreground)', run: more.pathFill }, { text: 'Stroke Path (foreground)', run: more.pathStroke },
      { text: 'Delete path', disabled: !S.pen, run: () => { S.pen = null; S.render() } }],
    Actions: () => [{ text: S.recording ? 'Stop recording' : 'Start recording', run: S.recording ? more.stop : more.record },
      ...(S.actions || []).map(a => ({ text: `Play ${a.name} (${a.steps.length} steps)`, run: () => more.play(a) })),
      { text: 'Clear actions', disabled: !S.actions?.length, run: () => { S.actions = [] } }],
    Help: () => [{ text: 'Keyboard shortcuts', sub: 'Ctrl+/', run: shortcuts },
      { text: 'How the AI draws', run: () => say2('The AI answers with steps that use these same tools; you watch it draw, then every layer stays editable. “Edit picture” changes what is there.') }]
  }

  // ---------- keyboard ----------
  const KEYS = {
    'ctrl+z': edits.undo, 'ctrl+shift+z': edits.redo, 'ctrl+y': edits.redo, 'ctrl+alt+n': newImage, 'ctrl+o': () => MENUS.File()[1].run(), 'ctrl+s': saveProject,
    'ctrl+shift+s': () => exportAs('image/png'), 'ctrl+a': select.all, 'ctrl+d': select.none, 'ctrl+shift+d': select.again, 'ctrl+shift+i': select.inverse,
    'ctrl+j': () => layerCmd.viaCopy(), 'ctrl+shift+j': () => layerCmd.viaCopy(true), 'ctrl+e': layerCmd.mergeDown, 'ctrl+shift+e': layerCmd.mergeVisible,
    'ctrl+shift+n': layerCmd.new, 'ctrl+]': () => layerCmd.arrange(1), 'ctrl+[': () => layerCmd.arrange(-1), 'ctrl+shift+]': () => layerCmd.arrange(Infinity), 'ctrl+shift+[': () => layerCmd.arrange(-Infinity),
    'ctrl+i': () => adjust('adjust', 'invert', 'Invert'), 'ctrl+shift+u': () => adjust('adjust', 'blackWhite', 'Black & White'), 'ctrl+shift+l': () => adjust('adjust', 'autoTone', 'Auto Tone'),
    'ctrl+l': () => adjust('adjust', ...ADJUSTMENTS[1].filter((_, i) => i !== 2)), 'ctrl+m': () => adjust('adjust', 'curves', 'Curves…', 'curve'),
    'ctrl+u': () => adjust('adjust', ...ADJUSTMENTS[5].filter((_, i) => i !== 2)), 'ctrl+b': () => adjust('adjust', ...ADJUSTMENTS[6].filter((_, i) => i !== 2)),
    'ctrl+f': () => S.lastFilter && adjust('filter', ...S.lastFilter), 'ctrl+0': S.fit, 'ctrl+1': () => { S.zoom = 1; S.fitted = false; size(); S.render() },
    'ctrl+=': () => S.zoomBy(1.25), 'ctrl++': () => S.zoomBy(1.25), 'ctrl+-': () => S.zoomBy(0.8), "ctrl+'": () => { S.grid = !S.grid; S.render() }, 'ctrl+alt+t': edits.freeTransform, 'ctrl+t': edits.freeTransform,
    'ctrl+g': layerCmd.group, 'ctrl+shift+g': layerCmd.ungroup, 'ctrl+r': () => toggleRulers(), 'ctrl+;': () => { S.showGuides = !S.showGuides; S.render() },
    'ctrl+shift+;': () => { S.snap = !S.snap; say2(S.snap ? 'Snapping on.' : 'Snapping off.') }, q: () => toggleQuick(),
    'ctrl+alt+i': imageSize, 'ctrl+alt+c': canvasSize, 'ctrl+/': shortcuts, 'ctrl+c': () => edits.copy(), 'ctrl+x': () => edits.copy(true),
    delete: edits.clear, backspace: edits.clear, 'alt+backspace': () => ops.fill(S, S.fg) && S.commit('Fill'), 'ctrl+backspace': () => ops.fill(S, S.bg) && S.commit('Fill'),
    'shift+f5': edits.fill, 'shift+backspace': edits.contentFill, 'ctrl+shift+alt+e': layerCmd.stamp, 'shift+f6': () => select.modify('Feather'),
    x: () => S.setColors(S.bg, S.fg), d: () => S.setColors('#000000', '#ffffff'), '\\': () => { S.maskEdit = !S.maskEdit; drawTools() },
    '[': () => brushSize(-1), ']': () => brushSize(1)
  }
  const brushSize = dir => {
    const o = S.opts(S.tool)
    if (o.size == null) return
    o.size = Math.max(1, Math.min(500, Math.round(o.size * (dir > 0 ? 1.2 : 1 / 1.2)) + dir))
    drawOptions(); S.render()
  }
  const onKey = e => {
    // #page outlives the studio, so the studio's own element tells whether it is still open.
    if (!shell.isConnected) return removeEventListener('keydown', onKey, true)
    if (mode !== 'pro' || dialog.open || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('#menu:not([hidden])')) return
    if (!root.contains(document.activeElement) && document.activeElement !== document.body) return
    if (current().onKey?.(S, e)) return e.preventDefault()
    if (e.key === ' ' && !S.spaceHand) { S.spaceHand = true; over.style.cursor = 'grab'; return e.preventDefault() }
    const combo = [(e.ctrlKey || e.metaKey) && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt'].filter(Boolean).concat(keycap(e).toLowerCase()).join('+')
    const plain = !(e.ctrlKey || e.metaKey || e.altKey)
    const run = KEYS[combo] || (plain && KEYS[e.key.toLowerCase()])
    if (run) { e.preventDefault(); run(); return }
    if (plain && e.key.length === 1) {
      const t = toolForKey(S.tool, e.key.toLowerCase(), e.shiftKey)
      if (t) { e.preventDefault(); pick(t.id) }
    }
  }
  addEventListener('keydown', onKey, true)
  const onKeyUp = e => { if (!shell.isConnected) return removeEventListener('keyup', onKeyUp); if (e.key === ' ' && S.spaceHand) { S.spaceHand = false; over.style.cursor = toolById(S.tool).cursor } }
  addEventListener('keyup', onKeyUp)
  const onPaste = e => {
    if (!shell.isConnected) return removeEventListener('paste', onPaste)
    if (e.target.closest('textarea, input')) return
    const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'))
    if (file) { e.preventDefault(); openFile(file, true) }
  }
  addEventListener('paste', onPaste)
  stage.ondragover = e => { e.preventDefault(); stage.classList.add('drop') }
  stage.ondragleave = () => stage.classList.remove('drop')
  stage.ondrop = async e => {
    e.preventDefault()
    stage.classList.remove('drop')
    const list = [...e.dataTransfer.files]
    for (const f of list) await openFile(f, S.history.entries.length > 1 || list.length > 1)
  }

  // ---------- AI ----------
  let aborter = null
  const thumbnail = () => {
    const c = flat(S.doc, '#ffffff')
    const k = Math.min(1, 768 / Math.max(c.width, c.height))
    const t = canvas(Math.round(c.width * k), Math.round(c.height * k))
    t.getContext('2d').drawImage(c, 0, 0, t.width, t.height)
    return t.toDataURL('image/jpeg', 0.85).split(',')[1]
  }
  async function ai(kind) {
    const text = prompt.value.trim()
    if (!text) { prompt.focus(); return say2('Describe what to make first.') }
    if (aborter) return
    aborter = new AbortController()
    stopButton.hidden = false
    say2(kind === 'edit' ? 'Planning the edit…' : kind === 'photo' ? 'Generating a photo…' : 'Planning the picture…')
    try {
      if (kind === 'photo') {
        const { image } = await api('image', { prompt: text, width: S.doc.width, height: S.doc.height }, aborter.signal)
        if (!image) throw Object.assign(new Error('no image'), { status: 503 })
        ops.place(S, await loadImage(image), 'Photo: ' + text.slice(0, 30), { cover: true })
        S.commit('AI photo')
        say2('Added the photo as a new layer. Edit it with any tool.')
      } else {
        const request = kind === 'edit'
          ? { messages: [{ role: 'user', text: `${EDIT_BRIEF}\n\nPicture: ${S.doc.width} × ${S.doc.height}. Layers (bottom to top): ${S.doc.layers.map((l, i) => `"${l.name}"${i === S.doc.active ? ' (selected)' : ''}`).join(', ')}.\n\nChange: ${text}`,
            files: [{ name: 'picture.jpg', type: 'image/jpeg', data: thumbnail() }] }], model: ctx.prefs().model }
          : { messages: [{ role: 'user', text: `${CREATE_BRIEF}\n\nPicture to make: ${text}` }], model: ctx.prefs().model }
        const { text: answer } = await api('chat', request, aborter.signal)
        const sc = script(answer)
        if (!sc?.steps.length) return say2('The AI’s answer could not be read as drawing steps. Try again or rephrase.')
        prompt.value = ''
        const done = await run(S, sc, { api, label: kind === 'edit' ? 'AI edit' : 'AI picture', fresh: kind !== 'edit', signal: aborter.signal,
          delay: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 70 })
        say2(`Done: ${done} of ${sc.steps.length} steps. ${S.doc.layers.length} layers, all editable.`)
      }
    } catch (e) {
      say2(e.name === 'AbortError' ? 'Stopped.' : e.status === 429 ? 'The usage limit for this window is reached.' : kind === 'photo' ? 'Photo generation is not available right now. Try Create, which draws with the tools.' : 'Could not reach the AI right now: ' + e.message)
    } finally {
      aborter = null
      stopButton.hidden = true
      S.cursor(null)
    }
  }
  const stopButton = el('button', { type: 'button', className: 'btn small', textContent: 'Stop', hidden: true, onclick: () => aborter?.abort() })
  prompt.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ai(S.history.entries.length > 1 && S.doc.layers.length > 1 ? 'edit' : 'create') } }

  // ---------- Simple mode: one-click fixes on the whole picture ----------
  const whole = (label, fn) => () => {
    if (S.doc.layers.filter(l => l.visible).length > 1) flatten(S.doc, true)
    S.doc.selection = null
    fn()
    S.commit(label)
  }
  const QUICK = [
    ['Auto fix', whole('Auto fix', () => ops.apply(S, 'adjust', 'autoTone'))],
    ['Brighter', whole('Brighter', () => ops.apply(S, 'adjust', 'brightnessContrast', { brightness: 30, contrast: 5 }))],
    ['Darker', whole('Darker', () => ops.apply(S, 'adjust', 'brightnessContrast', { brightness: -30 }))],
    ['More contrast', whole('More contrast', () => ops.apply(S, 'adjust', 'brightnessContrast', { contrast: 30 }))],
    ['Vivid colours', whole('Vivid colours', () => ops.apply(S, 'adjust', 'vibrance', { vibrance: 60 }))],
    ['Black & white', whole('Black & white', () => ops.apply(S, 'adjust', 'blackWhite'))],
    ['Vintage', whole('Vintage', () => { ops.apply(S, 'adjust', 'sepia', { amount: 80 }); ops.apply(S, 'filter', 'vignette', { amount: 55, size: 60 }) })],
    ['Warm', whole('Warm', () => ops.apply(S, 'adjust', 'colorBalance', { cyanRed: 18, yellowBlue: -22 }))],
    ['Cool', whole('Cool', () => ops.apply(S, 'adjust', 'colorBalance', { cyanRed: -12, yellowBlue: 22 }))],
    ['Sharpen', whole('Sharpen', () => ops.apply(S, 'filter', 'sharpen', { amount: 80, radius: 1 }))],
    ['Soft blur', whole('Soft blur', () => ops.apply(S, 'filter', 'gaussianBlur', { radius: 3 }))],
    ['Square crop', () => { const s = Math.min(S.doc.width, S.doc.height); const ox = Math.floor((S.doc.width - s) / 2); const oy = Math.floor((S.doc.height - s) / 2); transformAll(S.doc, s, s, new DOMMatrix([1, 0, 0, 1, -ox, -oy]), { crop: true }); S.fit(); S.commit('Square crop') }],
    ['Remove background', whole('Remove background', () => { combine(S.doc, ops.backgroundMask(asImage(flat(S.doc)))); ops.clear(S); S.doc.selection = null })],
    ['Rotate', () => rotateCanvas(90)],
    ['Mirror', () => flipCanvas(true)],
    ['Add text', async () => {
      const t = await ctx.ask({ title: 'Add text', input: 'Text', value: '', ok: 'Add' })
      if (!t) return
      ops.text(S, { text: t, x: S.doc.width / 2, y: S.doc.height * 0.85, size: Math.round(S.doc.width / 12), weight: 800, color: '#ffffff', align: 'center' })
      ops.active(S).style = { shadow: { on: true, color: '#000000', blur: 18, x: 0, y: 4, opacity: 0.6 } }
      S.commit('Add text')
    }]
  ]
  const quick = el('div', { className: 'studio-quick', role: 'group', ariaLabel: 'Quick fixes' }, ...QUICK.map(([label, runIt]) => el('button', { type: 'button', className: 'btn', textContent: label, onclick: runIt })))

  // ---------- layout ----------
  let mode = localStorage.getItem(MODE_KEY) || (matchMedia('(max-width: 700px)').matches ? 'simple' : 'pro')
  const menubar = el('div', { className: 'studio-menubar', role: 'menubar', ariaLabel: 'Image Studio menu' }, ...Object.keys(MENUS).map(name =>
    el('button', { type: 'button', role: 'menuitem', ariaHasPopup: 'menu', textContent: name, onclick: e => { settle(); openMenu(e.currentTarget, MENUS[name]().map(i => (i.sub ? { ...i, sub: '', keys: keysOf(i.sub) } : i))) } })))
  const modeSwitch = el('div', { className: 'studio-mode', role: 'radiogroup', ariaLabel: 'Studio mode' },
    ...[['simple', 'Simple'], ['pro', 'Pro']].map(([m, label]) => el('button', { type: 'button', role: 'radio', textContent: label, ariaChecked: String(m === mode), onclick: () => setMode(m) })))
  const openPanels = new Set(Array.isArray(saved(PANEL_KEY)) ? saved(PANEL_KEY) : ['Layers'])
  const panel = (name, ...content) => {
    const d = el('details', { className: 'studio-panel', open: openPanels.has(name) }, el('summary', {}, el('h3', { textContent: name }), icon('chevron', 16)), ...content)
    d.ontoggle = () => { openPanels[d.open ? 'add' : 'delete'](name); localStorage.setItem(PANEL_KEY, JSON.stringify([...openPanels])) }
    return d
  }
  const panels = {
    Layers: panel('Layers', layerProps, layersList, layerButtons),
    Colours: panel('Colours', colours),
    Channels: panel('Channels', channelList),
    History: panel('History', historyList)
  }
  const quickAct = (name, label, run, keys) => el('button', { type: 'button', className: 'icon-btn small', ariaLabel: label, title: label + (keys ? ` (${keysOf(keys)})` : ''), onclick: run }, icon(name, 18))
  const actions = el('div', { className: 'studio-actions' },
    quickAct('undo', 'Undo', edits.undo, 'Ctrl+Z'), quickAct('redo', 'Redo', edits.redo, 'Shift+Ctrl+Z'),
    el('button', { type: 'button', className: 'btn small', onclick: async () => { const [f] = await choose('image/*,.ocadeimg,.json,.psd'); if (f) openFile(f) } }, icon('upload', 16), 'Upload photo'),
    el('button', { type: 'button', className: 'btn small', onclick: () => exportAs('image/png') }, icon('download', 16), 'Download'))
  // On a phone the picture fills the screen; the tool's options, the layers and the AI open one at a time as a sheet.
  const sheets = el('div', { className: 'studio-sheets', role: 'group', ariaLabel: 'Panels' }, ...[['options', 'Tool options', 'options'], ['panels', 'Layers', 'layers'], ['ask', 'Describe', 'spark']].map(([id, label, pic]) =>
    el('button', { type: 'button', ariaExpanded: 'false', onclick: () => openSheet(shell.dataset.sheet === id ? '' : id) }, icon(pic, 18), label)))
  function openSheet(id) {
    shell.dataset.sheet = id
    for (const [i, b] of [...sheets.children].entries()) b.ariaExpanded = String(['options', 'panels', 'ask'][i] === id)
  }
  const shell = el('div', { className: 'studio' },
    el('div', { className: 'studio-top' }, modeSwitch, menubar, actions),
    optionsBar,
    el('div', { className: 'studio-body' }, toolbar, viewWrap, el('aside', { className: 'studio-side', ariaLabel: 'Panels' }, ...Object.values(panels))),
    quick,
    el('div', { className: 'studio-ask' }, prompt, el('div', { className: 'row' },
      el('button', { type: 'button', className: 'btn primary', textContent: 'Create', title: 'Make a new picture from the description, step by step with the tools', onclick: () => ai('create') }),
      el('button', { type: 'button', className: 'btn', textContent: 'Edit picture', title: 'Change the current picture as described', onclick: () => ai('edit') }),
      el('button', { type: 'button', className: 'btn', textContent: 'Photo layer', title: 'Generate a photo-realistic picture as a new layer', onclick: () => ai('photo') }), stopButton)),
    el('div', { className: 'studio-foot' }, status, info, saved2), sheets,
    dialog, files)
  shell.dataset.sheet = ''
  function setMode(m) {
    mode = m
    shell.dataset.mode = m
    localStorage.setItem(MODE_KEY, m)
    for (const b of modeSwitch.children) b.ariaChecked = String(b.textContent.toLowerCase() === m)
    requestAnimationFrame(S.fit)
  }
  shell.dataset.mode = mode
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close('cancel') })
  root.append(shell)

  // ---------- start: the last picture, the previous studio's design, or a blank one ----------
  let restored = null
  const lost = []
  try { restored = await keep.load() } catch {}
  if (restored) {
    try { Object.assign(S.doc, await deserialize(restored, lost)); S.reopened = true } catch {}
  } else {
    try {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null')
      if (old?.layers?.length) {
        Object.assign(S.doc, newDoc(old.width || 1080, old.height || 1080))
        await run(S, { steps: legacy(old) }, { api, label: 'Open earlier design', delay: 0 })
        localStorage.removeItem(OLD_KEY)
      }
    } catch {}
  }
  for (const l of S.doc.layers) if (l.text) drawText(l, S.doc.width, S.doc.height)
  if (!S.history.entries.length) S.history.push('Open', S.doc)
  drawTools(); drawOptions(); S.refresh()
  requestAnimationFrame(S.fit)
  const q = new URLSearchParams(query).get('q')
  if (q) { prompt.value = q; ai('create') }
  else say2(mode === 'simple' ? 'Describe a picture and press Create, upload a photo to fix, or switch to Pro for the full editor.' : 'Pick a tool on the left (B brush, M select, T type…) or describe a picture below.')
  if (lost.length) say2(`${lost.join(', ')} could not be read again and ${lost.length === 1 ? 'is' : 'are'} missing. The other layers are here.`)
  S.hex = hex
  S.ADJUST = ADJUST
  root.studio = S // for tests and the browser console: the live document
}
