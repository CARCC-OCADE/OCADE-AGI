// Image Studio document: a stack of pixel layers the size of the image, composited with blend modes, opacity,
// masks and layer styles; the selection; the history; and the project file.
//
// Layers are copy-on-write: an edit first gives the layer a fresh copy of its canvas (`edit`), so a history entry
// only has to keep references to the canvases it saw. Undo is then cheap and the history is bounded by memory.
import { image, ADJUST } from './studio-pixels.js'

export const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'],
  ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
  ['dissolve', 'Dissolve'], ['linear-burn', 'Linear Burn'], ['darker-color', 'Darker Color'], ['linear-dodge', 'Linear Dodge (Add)'], ['lighter-color', 'Lighter Color'],
  ['vivid-light', 'Vivid Light'], ['linear-light', 'Linear Light'], ['pin-light', 'Pin Light'], ['hard-mix', 'Hard Mix'], ['subtract', 'Subtract'], ['divide', 'Divide']]

// Blend modes the 2D canvas lacks, per channel on 0..1 values (b = below, s = this layer). Dissolve and the
// two "color" modes work on whole pixels, so they are handled in pixelBlend.
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b
const burn = (b, s) => (s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s))
const dodge = (b, s) => (s >= 1 ? 1 : Math.min(1, b / (1 - s)))
export const PIXEL_BLENDS = {
  'linear-burn': (b, s) => Math.max(0, b + s - 1),
  'linear-dodge': (b, s) => Math.min(1, b + s),
  'vivid-light': (b, s) => (s <= 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1)),
  'linear-light': (b, s) => Math.min(1, Math.max(0, b + 2 * s - 1)),
  'pin-light': (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
  'hard-mix': (b, s) => (b + s >= 1 ? 1 : 0),
  subtract: (b, s) => Math.max(0, b - s),
  divide: (b, s) => (s <= 0 ? 1 : Math.min(1, b / s)),
  'darker-color': null, 'lighter-color': null, dissolve: null
}
/** Draws pic onto g with a blend the canvas cannot do, as straight-alpha pixel math. */
function pixelBlend(g, pic, mode, opacity, dx, dy) {
  const { width: w, height: h } = g.canvas
  const top = canvas(w, h)
  top.getContext('2d').drawImage(pic, dx, dy)
  const s = top.getContext('2d').getImageData(0, 0, w, h).data
  const base = g.getImageData(0, 0, w, h), b = base.data, fn = PIXEL_BLENDS[mode]
  let seed = 12345
  for (let i = 0; i < b.length; i += 4) {
    let a = (s[i + 3] / 255) * opacity
    if (!a) continue
    if (mode === 'dissolve') { seed = (seed * 1664525 + 1013904223) >>> 0; if (seed / 4294967296 >= a) continue; a = 1 }
    let mix
    if (mode === 'darker-color' || mode === 'lighter-color') {
      const sl = lum(s[i], s[i + 1], s[i + 2]), bl = lum(b[i], b[i + 1], b[i + 2])
      mix = (mode === 'darker-color' ? sl < bl : sl > bl) ? [s[i], s[i + 1], s[i + 2]] : [b[i], b[i + 1], b[i + 2]]
    } else if (fn) mix = [0, 1, 2].map(c => fn(b[i + c] / 255, s[i + c] / 255) * 255)
    else mix = [s[i], s[i + 1], s[i + 2]]
    const ba = b[i + 3] / 255
    // Where nothing is below, the layer shows as it is (as in a desktop editor).
    for (let c = 0; c < 3; c++) { const m = mix[c] * ba + s[i + c] * (1 - ba); b[i + c] = b[i + c] * (1 - a) + m * a }
    b[i + 3] = Math.min(255, (ba + a * (1 - ba)) * 255)
  }
  g.putImageData(base, 0, 0)
}

export function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
export const ctx2d = c => c.getContext('2d', { willReadFrequently: true })
export function cloneCanvas(src) {
  const c = canvas(src.width, src.height)
  c.getContext('2d').drawImage(src, 0, 0)
  return c
}

// Layer kinds: pixels (kind undefined), 'group' (a folder: its members carry `group: <its id>` and are composited
// together, then drawn with the group's opacity and blend mode where the group sits) and 'adjust' (an adjustment
// layer: it changes what is below it without touching those pixels, and can be edited or removed any time).
let ids = 0
export function layer(w, h, props = {}) {
  const l = { id: ++ids, name: 'Layer', canvas: canvas(w, h), opacity: 1, blend: 'source-over', visible: true, locked: false,
    mask: null, style: {}, text: null, dx: 0, dy: 0, v: 0, group: null, ...props }
  ids = Math.max(ids, +l.id || 0)
  return l
}
export const nextId = () => ++ids
/** The layers in a group, in stack order (and those in groups inside it). */
export const members = (doc, id) => doc.layers.filter(l => l.group === id)
export function inside(doc, l, id) {
  for (let g = l.group; g != null; g = doc.layers.find(x => x.id === g)?.group) if (g === id) return true
  return false
}

export function newDoc(width, height, background = '#ffffff') {
  const bg = layer(width, height, { name: 'Background' })
  if (background && background !== 'transparent') {
    const g = bg.canvas.getContext('2d')
    g.fillStyle = background
    g.fillRect(0, 0, width, height)
  }
  return { width, height, layers: [bg], active: 0, selection: null, guides: [] }
}

/** Gives the layer its own copy of its pixels (copy-on-write) and returns a context to draw on. */
export function edit(l, target = 'canvas') {
  l[target] = cloneCanvas(l[target])
  l.v++
  return ctx2d(l[target])
}
export const pixels = (l, target = 'canvas') => ctx2d(l[target]).getImageData(0, 0, l[target].width, l[target].height)
export function putPixels(l, img, target = 'canvas') {
  const g = edit(l, target)
  g.putImageData(new ImageData(img.data, img.width, img.height), 0, 0)
}

// ---------- text layers ----------
export function drawText(l, w, h) {
  const t = l.text
  const g = ctx2d(l.canvas = canvas(w, h))
  l.v++
  g.font = `${t.italic ? 'italic ' : ''}${t.weight || 400} ${t.size || 48}px ${t.font || 'system-ui'}, sans-serif`
  g.textAlign = t.align || 'left'
  g.textBaseline = 'alphabetic'
  g.fillStyle = t.color || '#000000'
  String(t.text ?? '').split('\n').forEach((line, i) => g.fillText(line, t.x, t.y + i * (t.size || 48) * 1.2))
}

// ---------- compositing ----------
const visuals = new WeakMap()
function tinted(src, color) {
  const c = cloneCanvas(src)
  const g = c.getContext('2d')
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, c.width, c.height)
  return c
}
/** Bevel and emboss: the layer's softened alpha is a height map lit from one angle; highlights screen, shadows multiply. */
function bevel(g, base, { size = 6, depth = 100, angle = 120 } = {}) {
  const { width: w, height: h } = base
  const a = base.getContext('2d').getImageData(0, 0, w, h).data
  const soft = canvas(w, h), sg = soft.getContext('2d')
  sg.filter = `blur(${Math.max(1, size / 2)}px)`
  sg.drawImage(base, 0, 0)
  const hgt = sg.getImageData(0, 0, w, h).data
  const lx = Math.cos((angle * Math.PI) / 180), ly = -Math.sin((angle * Math.PI) / 180), k = depth / 100
  const out = new ImageData(w, h), d = out.data
  const H = (x, y) => hgt[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 3] / 255
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    if (!a[i + 3]) continue
    const shade = ((H(x - 1, y) - H(x + 1, y)) * lx + (H(x, y - 1) - H(x, y + 1)) * ly) * size * k
    const v = Math.max(-1, Math.min(1, shade))
    d[i] = d[i + 1] = d[i + 2] = v > 0 ? 255 : 0
    d[i + 3] = Math.abs(v) * 200 * (a[i + 3] / 255)
  }
  const t = canvas(w, h)
  t.getContext('2d').putImageData(out, 0, 0)
  g.drawImage(t, 0, 0)
}
const rgba = (hexColor, a) => { const n = parseInt(String(hexColor || '#000000').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }

/** The layer as it appears: its pixels, cut by its mask, with its styles (shadow, glow, stroke) around it. */
export function visual(l) {
  const style = l.style || {}
  const styled = style.shadow?.on || style.glow?.on || style.stroke?.on || style.inner?.on || style.innerGlow?.on || style.overlay?.on || style.gradient?.on || style.bevel?.on || (style.fill ?? 1) < 1
  if (!l.mask && !styled) return l.canvas
  const key = `${l.v}|${JSON.stringify(style)}`
  const hit = visuals.get(l)
  if (hit && hit.key === key && hit.canvas === l.canvas && hit.mask === l.mask) return hit.out
  let base = l.canvas
  if (l.mask) {
    base = cloneCanvas(l.canvas)
    const g = base.getContext('2d')
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(l.mask, 0, 0)
  }
  let out = base
  if (styled) {
    out = canvas(base.width, base.height)
    const g = out.getContext('2d')
    const far = base.width + base.height + 100
    const shade = (s, ox, oy) => {
      g.save()
      g.shadowColor = rgba(s.color, s.opacity ?? 0.6)
      g.shadowBlur = s.blur ?? 12
      g.shadowOffsetX = far + ox
      g.shadowOffsetY = oy
      g.drawImage(base, -far, 0)
      g.restore()
    }
    if (style.shadow?.on) shade(style.shadow, style.shadow.x ?? 8, style.shadow.y ?? 8)
    if (style.glow?.on) { shade({ ...style.glow, opacity: style.glow.opacity ?? 0.9 }, 0, 0); shade({ ...style.glow, opacity: style.glow.opacity ?? 0.9 }, 0, 0) }
    if (style.stroke?.on) {
      const t = tinted(base, style.stroke.color || '#000000')
      const r = Math.max(1, Math.min(60, style.stroke.width ?? 4))
      for (let a = 0; a < 24; a++) for (let s = 1; s <= r; s += Math.max(1, r / 4)) g.drawImage(t, Math.cos((a / 24) * Math.PI * 2) * s, Math.sin((a / 24) * Math.PI * 2) * s)
    }
    g.save(); g.globalAlpha = style.fill ?? 1; g.drawImage(base, 0, 0); g.restore()
    const inside = (paint, alpha = 1) => { // paint(tg) draws effect pixels; they are kept only inside the layer's pixels
      const t = canvas(base.width, base.height), tg = t.getContext('2d')
      tg.save(); paint(tg); tg.restore() // the shadow settings must not apply to the clip below
      tg.globalCompositeOperation = 'destination-in'
      tg.drawImage(base, 0, 0)
      g.save(); g.globalAlpha = alpha; g.drawImage(t, 0, 0); g.restore()
    }
    const hole = () => { const h = canvas(base.width, base.height), hg = h.getContext('2d'); hg.fillRect(0, 0, h.width, h.height); hg.globalCompositeOperation = 'destination-out'; hg.drawImage(base, 0, 0); return h }
    const innerShade = (s, ox, oy) => inside(tg => {
      tg.shadowColor = rgba(s.color, s.opacity ?? 0.7); tg.shadowBlur = s.blur ?? 10; tg.shadowOffsetX = far + ox; tg.shadowOffsetY = oy
      tg.drawImage(hole(), -far, 0)
    })
    if (style.inner?.on) innerShade(style.inner, style.inner.x ?? 5, style.inner.y ?? 5)
    if (style.innerGlow?.on) innerShade({ ...style.innerGlow, opacity: 0.9 }, 0, 0)
    if (style.overlay?.on) inside(tg => { tg.fillStyle = style.overlay.color || '#ff0000'; tg.fillRect(0, 0, base.width, base.height) }, style.overlay.opacity ?? 1)
    if (style.gradient?.on) inside(tg => {
      const a = ((style.gradient.angle ?? 90) * Math.PI) / 180, cx = base.width / 2, cy = base.height / 2, r = Math.hypot(cx, cy)
      const gr = tg.createLinearGradient(cx - Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(a) * r, cy - Math.sin(a) * r)
      gr.addColorStop(0, style.gradient.from || '#000000'); gr.addColorStop(1, style.gradient.to || '#ffffff')
      tg.fillStyle = gr; tg.fillRect(0, 0, base.width, base.height)
    }, style.gradient.opacity ?? 1)
    if (style.bevel?.on) bevel(g, base, style.bevel)
  }
  visuals.set(l, { key, canvas: l.canvas, mask: l.mask, out })
  return out
}

const buffers = new WeakMap()
const adjusted = new WeakMap()
const cids = new WeakMap()
let cid = 0
const idOf = c => (c ? cids.get(c) ?? (cids.set(c, ++cid), cid) : 0)
/** What an adjustment layer sees below it: when this key is unchanged its cached result is reused. */
const below = (doc, i) => doc.layers.slice(0, i).map(x => `${x.id}.${x.v}.${x.visible}.${x.opacity}.${x.blend}.${x.group}.${idOf(x.canvas)}.${idOf(x.mask)}.${x.dx}.${x.dy}.${JSON.stringify(x.adjust || 0)}.${JSON.stringify(x.style || 0)}`).join('|')

/** Draws the layers of `parent` (null: the top level) onto g, in stack order; groups and adjustments included. */
export function composite(doc, g, from = 0, to = doc.layers.length, parent = null) {
  for (let i = from; i < to; i++) {
    const l = doc.layers[i]
    if ((l.group ?? null) !== parent || !l.visible || !l.opacity) continue
    if (l.kind === 'adjust') { adjustLayer(doc, g, l, i); continue }
    let pic = visual(l)
    if (l.kind === 'group') {
      pic = buffers.get(l) || canvas(1, 1)
      if (pic.width !== g.canvas.width || pic.height !== g.canvas.height) { pic.width = g.canvas.width; pic.height = g.canvas.height }
      buffers.set(l, pic)
      const bg = pic.getContext('2d', { willReadFrequently: true })
      bg.clearRect(0, 0, pic.width, pic.height)
      composite(doc, bg, 0, doc.layers.length, l.id)
      if (l.mask) { bg.save(); bg.globalCompositeOperation = 'destination-in'; bg.drawImage(l.mask, 0, 0); bg.restore() }
    }
    if (l.clip) {
      // A clipping mask shows only where the nearest unclipped layer below has pixels.
      let b = i - 1
      while (b >= 0 && (doc.layers[b].clip || (doc.layers[b].group ?? null) !== parent)) b--
      const base = doc.layers[b]
      if (!base?.visible || !base.canvas) continue
      const t = canvas(g.canvas.width, g.canvas.height), tg = t.getContext('2d')
      tg.drawImage(pic, l.dx || 0, l.dy || 0)
      tg.globalCompositeOperation = 'destination-in'
      tg.drawImage(visual(base), base.dx || 0, base.dy || 0)
      pic = t
      if (l.dx || l.dy) { const sh = canvas(t.width, t.height); sh.getContext('2d').drawImage(t, -(l.dx || 0), -(l.dy || 0)); pic = sh }
    }
    if (l.blend in PIXEL_BLENDS) { pixelBlend(g, pic, l.blend, l.opacity, l.dx || 0, l.dy || 0); continue }
    g.save()
    g.globalAlpha = l.opacity
    g.globalCompositeOperation = l.blend || 'source-over'
    g.drawImage(pic, l.dx || 0, l.dy || 0)
    g.restore()
  }
}
function adjustLayer(doc, g, l, i) {
  const fn = ADJUST[l.adjust?.name]
  if (!fn) return
  const { width: w, height: h } = g.canvas
  const key = `${w}x${h}|${below(doc, i)}|${JSON.stringify(l.adjust)}|${idOf(l.mask)}|${l.v}`
  let hit = adjusted.get(l)
  if (!hit || hit.key !== key) {
    const src = g.getImageData(0, 0, w, h)
    const out = fn(image(w, h, src.data), l.adjust.params || {})
    const c = hit?.out?.width === w && hit.out.height === h ? hit.out : canvas(w, h)
    const cg = c.getContext('2d')
    cg.putImageData(new ImageData(out.data, w, h), 0, 0)
    if (l.mask) { cg.save(); cg.globalCompositeOperation = 'destination-in'; cg.drawImage(l.mask, 0, 0); cg.restore() }
    hit = { key, out: c }
    adjusted.set(l, hit)
  }
  g.save()
  g.globalAlpha = l.opacity
  g.drawImage(hit.out, 0, 0)
  g.restore()
}
export function flat(doc, background) {
  const c = canvas(doc.width, doc.height)
  const g = c.getContext('2d')
  if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height) }
  composite(doc, g)
  return c
}

// ---------- layer operations ----------
export function mergeDown(doc, i) {
  if (i <= 0) return false
  const top = doc.layers[i]
  const below = doc.layers[i - 1]
  if (top.kind || below.kind || top.group !== below.group) return false
  const merged = canvas(doc.width, doc.height)
  const g = merged.getContext('2d')
  composite({ layers: [{ ...below, blend: 'source-over' }] }, g)
  composite({ layers: [top] }, g)
  doc.layers.splice(i - 1, 2, { ...below, canvas: merged, mask: null, style: {}, text: null, v: below.v + 1, dx: 0, dy: 0, opacity: 1, blend: 'source-over' })
  doc.active = i - 1
  return true
}
export function flatten(doc, onlyVisible = false) {
  const keep = onlyVisible ? doc.layers.filter(l => !l.visible) : []
  const merged = layer(doc.width, doc.height, { name: onlyVisible ? 'Merged' : 'Background', canvas: flat(doc) })
  doc.layers = [...keep.filter(l => !l.kind).map(l => ({ ...l, group: null })), merged]
  doc.active = doc.layers.length - 1
}
/** A group becomes one pixel layer where the group was. */
export function mergeGroup(doc, header) {
  const pic = canvas(doc.width, doc.height)
  composite(doc, pic.getContext('2d'), 0, doc.layers.length, header.id)
  const merged = layer(doc.width, doc.height, { name: header.name, canvas: pic, opacity: header.opacity, blend: header.blend, group: header.group, mask: header.mask })
  const at = doc.layers.indexOf(header)
  doc.layers = doc.layers.map(l => (l === header ? merged : l)).filter(l => !inside(doc, l, header.id))
  doc.active = Math.max(0, doc.layers.indexOf(merged))
  return at >= 0
}

/** Moves a layer's pixels by (dx, dy) for good. */
export function bake(l) {
  if (!l.dx && !l.dy) return
  const src = l.canvas
  const g = edit(l)
  g.clearRect(0, 0, src.width, src.height)
  g.drawImage(src, l.dx, l.dy)
  if (l.mask) {
    const m = l.mask
    const gm = edit(l, 'mask')
    gm.clearRect(0, 0, m.width, m.height)
    gm.drawImage(m, l.dx, l.dy)
  }
  if (l.text) { l.text = { ...l.text, x: l.text.x + l.dx, y: l.text.y + l.dy } }
  l.dx = l.dy = 0
}
/** Redraws every layer through `fn(oldCanvas, newCanvas, g)` at a new size: crop, resize, rotate, flip. */
export function transformAll(doc, w, h, fn) {
  for (const l of doc.layers) {
    for (const key of ['canvas', 'mask']) {
      if (!l[key]) continue
      const c = canvas(w, h)
      fn(l[key], c, c.getContext('2d'))
      l[key] = c
    }
    l.text = null // a transformed text layer becomes pixels
    l.v++
  }
  doc.width = w
  doc.height = h
  doc.selection = null
}

// ---------- selection ----------
/** A selection from a 0..255 mask: keeps the mask, a Path2D for clipping, the bounds and the outline segments. */
export function selectionFromMask(mask, w, h) {
  const path = new Path2D()
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    let run = -1
    for (let x = 0; x <= w; x++) {
      const on = x < w && mask[y * w + x] > 127
      if (on && run < 0) run = x
      if (!on && run >= 0) {
        path.rect(run, y, x - run, 1)
        x0 = Math.min(x0, run); x1 = Math.max(x1, x - 1); y0 = Math.min(y0, y); y1 = y
        run = -1
      }
    }
  }
  if (x1 < 0) return null
  return { mask, path, bounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } }
}
/** Rasterizes a shape (Path2D) into a selection. mode: 'new' | 'add' | 'subtract' | 'intersect' */
export function selectShape(doc, shape, mode = 'new') {
  const c = canvas(doc.width, doc.height)
  const g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#000'
  g.fill(shape)
  const a = g.getImageData(0, 0, c.width, c.height).data
  const next = new Uint8Array(doc.width * doc.height)
  for (let p = 0; p < next.length; p++) next[p] = a[p * 4 + 3]
  return combine(doc, next, mode)
}
export function combine(doc, next, mode = 'new') {
  const prev = doc.selection?.mask
  if (prev && mode !== 'new') {
    for (let p = 0; p < next.length; p++) {
      next[p] = mode === 'add' ? Math.max(prev[p], next[p]) : mode === 'subtract' ? Math.max(0, prev[p] - next[p]) : Math.min(prev[p], next[p])
    }
  }
  doc.selection = selectionFromMask(next, doc.width, doc.height)
  return doc.selection
}
/** Pixels of `src` as an ImageData-like object (for the pure pixel functions). */
export const asImage = c => { const d = ctx2d(c).getImageData(0, 0, c.width, c.height); return image(d.width, d.height, d.data) }

// ---------- history ----------
const snapshot = doc => ({ width: doc.width, height: doc.height, active: doc.active, selection: doc.selection, guides: [...(doc.guides || [])],
  layers: doc.layers.map(l => ({ ...l, style: structuredClone(l.style || {}), text: l.text && { ...l.text } })) })
export function restore(doc, s) {
  doc.width = s.width
  doc.height = s.height
  doc.active = s.active
  doc.selection = s.selection
  doc.guides = [...(s.guides || [])]
  doc.layers = s.layers.map(l => ({ ...l, style: structuredClone(l.style || {}), text: l.text && { ...l.text } }))
}
/** Undo and redo, bounded by count and by the memory the kept canvases take. */
export class History {
  constructor({ steps = 80, bytes = 600e6 } = {}) {
    this.limit = { steps, bytes }
    this.entries = []
    this.at = -1
  }
  push(label, doc) {
    this.entries.splice(this.at + 1)
    this.entries.push({ label, state: snapshot(doc) })
    this.at = this.entries.length - 1
    while (this.entries.length > this.limit.steps || (this.entries.length > 2 && this.bytes() > this.limit.bytes)) { this.entries.shift(); this.at-- }
  }
  bytes() {
    const seen = new Set()
    let n = 0
    for (const e of this.entries) for (const l of e.state.layers) for (const c of [l.canvas, l.mask]) if (c && !seen.has(c)) { seen.add(c); n += c.width * c.height * 4 }
    return n
  }
  canUndo() { return this.at > 0 }
  canRedo() { return this.at < this.entries.length - 1 }
  go(doc, index) {
    if (index < 0 || index >= this.entries.length) return false
    this.at = index
    restore(doc, this.entries[index].state)
    return true
  }
  undo(doc) { return this.go(doc, this.at - 1) }
  redo(doc) { return this.go(doc, this.at + 1) }
}

// ---------- project file ----------
const PROJECT = 'ocade-image'
export function serialize(doc) {
  return { format: PROJECT, version: 2, width: doc.width, height: doc.height, active: doc.active, guides: doc.guides || [],
    layers: doc.layers.map(l => ({ id: l.id, kind: l.kind, group: l.group, adjust: l.adjust, name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, clip: !!l.clip, style: l.style, text: l.text,
      png: l.canvas.toDataURL('image/png'), mask: l.mask ? l.mask.toDataURL('image/png') : null })) }
}
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('This image could not be read.'))
    img.src = src
  })
}
export async function deserialize(data) {
  if (data?.format !== PROJECT || !Array.isArray(data.layers)) throw new Error('This is not an OCADE image project.')
  const width = Math.min(8000, Math.max(1, data.width | 0))
  const height = Math.min(8000, Math.max(1, data.height | 0))
  const toCanvas = async src => {
    const c = canvas(width, height)
    if (typeof src === 'string' && src.startsWith('data:image/')) c.getContext('2d').drawImage(await loadImage(src), 0, 0)
    return c
  }
  const layers = []
  for (const l of data.layers.slice(0, 200)) {
    layers.push(layer(width, height, { id: Number.isSafeInteger(l.id) ? l.id : undefined, kind: ['group', 'adjust'].includes(l.kind) ? l.kind : undefined,
      group: Number.isSafeInteger(l.group) ? l.group : null, adjust: l.adjust && ADJUST[l.adjust.name] ? { name: l.adjust.name, params: l.adjust.params || {} } : undefined,
      name: String(l.name || 'Layer').slice(0, 80), opacity: Math.max(0, Math.min(1, +l.opacity || 0)),
      blend: BLENDS.some(([b]) => b === l.blend) ? l.blend : 'source-over', visible: l.visible !== false, locked: !!l.locked, clip: !!l.clip,
      style: l.style && typeof l.style === 'object' ? l.style : {}, text: l.text && typeof l.text === 'object' ? l.text : null,
      canvas: await toCanvas(l.png), mask: l.mask ? await toCanvas(l.mask) : null }))
  }
  if (!layers.length) layers.push(layer(width, height, { name: 'Background' }))
  for (const l of layers) if (l.id === undefined) l.id = ++ids
  const guides = Array.isArray(data.guides) ? data.guides.filter(g => ['x', 'y'].includes(g?.axis) && isFinite(g.at)).slice(0, 100).map(g => ({ axis: g.axis, at: +g.at })) : []
  return { width, height, layers, active: Math.min(layers.length - 1, Math.max(0, data.active | 0)), selection: null, guides }
}
