// Image Studio document: a stack of pixel layers the size of the image, composited with blend modes, opacity,
// masks and layer styles; the selection; the history; and the project file.
//
// Layers are copy-on-write: an edit first gives the layer a fresh copy of its canvas (`edit`), so a history entry
// only has to keep references to the canvases it saw. Undo is then cheap and the history is bounded by memory.
import { image } from './studio-pixels.js'

export const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'],
  ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']]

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

let ids = 0
export function layer(w, h, props = {}) {
  return { id: ++ids, name: 'Layer', canvas: canvas(w, h), opacity: 1, blend: 'source-over', visible: true, locked: false,
    mask: null, style: {}, text: null, dx: 0, dy: 0, v: 0, ...props }
}

export function newDoc(width, height, background = '#ffffff') {
  const bg = layer(width, height, { name: 'Background' })
  if (background && background !== 'transparent') {
    const g = bg.canvas.getContext('2d')
    g.fillStyle = background
    g.fillRect(0, 0, width, height)
  }
  return { width, height, layers: [bg], active: 0, selection: null }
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
const rgba = (hexColor, a) => { const n = parseInt(String(hexColor || '#000000').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }

/** The layer as it appears: its pixels, cut by its mask, with its styles (shadow, glow, stroke) around it. */
export function visual(l) {
  const style = l.style || {}
  const styled = style.shadow?.on || style.glow?.on || style.stroke?.on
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
    g.drawImage(base, 0, 0)
  }
  visuals.set(l, { key, canvas: l.canvas, mask: l.mask, out })
  return out
}

/** Draws layers [from, to) onto g. */
export function composite(doc, g, from = 0, to = doc.layers.length) {
  for (let i = from; i < to; i++) {
    const l = doc.layers[i]
    if (!l.visible || !l.opacity) continue
    g.save()
    g.globalAlpha = l.opacity
    g.globalCompositeOperation = l.blend || 'source-over'
    g.drawImage(visual(l), l.dx || 0, l.dy || 0)
    g.restore()
  }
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
  doc.layers = [...keep, merged]
  doc.active = doc.layers.length - 1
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
const snapshot = doc => ({ width: doc.width, height: doc.height, active: doc.active, selection: doc.selection,
  layers: doc.layers.map(l => ({ ...l, style: structuredClone(l.style || {}), text: l.text && { ...l.text } })) })
export function restore(doc, s) {
  doc.width = s.width
  doc.height = s.height
  doc.active = s.active
  doc.selection = s.selection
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
  return { format: PROJECT, version: 1, width: doc.width, height: doc.height, active: doc.active,
    layers: doc.layers.map(l => ({ name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, style: l.style, text: l.text,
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
    layers.push(layer(width, height, { name: String(l.name || 'Layer').slice(0, 80), opacity: Math.max(0, Math.min(1, +l.opacity || 0)),
      blend: BLENDS.some(([b]) => b === l.blend) ? l.blend : 'source-over', visible: l.visible !== false, locked: !!l.locked,
      style: l.style && typeof l.style === 'object' ? l.style : {}, text: l.text && typeof l.text === 'object' ? l.text : null,
      canvas: await toCanvas(l.png), mask: l.mask ? await toCanvas(l.mask) : null }))
  }
  if (!layers.length) layers.push(layer(width, height, { name: 'Background' }))
  return { width, height, layers, active: Math.min(layers.length - 1, Math.max(0, data.active | 0)), selection: null }
}
