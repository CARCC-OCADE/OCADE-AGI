// Image Studio document: a stack of pixel layers the size of the image, composited with blend modes, opacity,
// masks and layer styles; the selection; the history; and the project file.
//
// Layers are copy-on-write: an edit first gives the layer a fresh copy of its canvas (`edit`), so a history entry
// only has to keep references to the canvases it saw. Undo is then cheap and the history is bounded by memory.
import { image, gaussian, ADJUST } from './studio-pixels.js'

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
  return { width, height, layers: [bg], active: 0, selection: null, guides: [], saved: [] }
}

/** Gives the layer its own copy of its pixels (copy-on-write) and returns a context to draw on. Edited type is pixels from then on. */
export function edit(l, target = 'canvas') {
  l[target] = cloneCanvas(l[target])
  if (target === 'canvas') l.text = null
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
  const hgt = gaussian({ width: w, height: h, data: a }, Math.max(1, size / 2)).data // Safari's canvas has no blur filter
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
  // The changed pixels replace what is below by the mask and the opacity. Drawing them over it would harden soft edges.
  g.save()
  g.globalAlpha = l.opacity
  g.globalCompositeOperation = 'destination-out'
  l.mask ? g.drawImage(l.mask, 0, 0) : g.fillRect(0, 0, w, h)
  g.globalCompositeOperation = 'lighter'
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
  if (top.kind === 'group' || below.kind || top.group !== below.group || !top.visible || !below.visible) return false
  const merged = canvas(doc.width, doc.height)
  // Two layers clipped to the same base merge as they are and stay clipped to it.
  composite({ layers: [{ ...below, blend: 'source-over', clip: false, group: null }, { ...top, clip: !!top.clip && !below.clip, group: null }] }, merged.getContext('2d'))
  doc.layers.splice(i - 1, 2, { ...below, canvas: merged, mask: null, far: null, style: {}, text: null, v: below.v + 1, dx: 0, dy: 0, opacity: 1 })
  doc.active = i - 1
  return true
}
/** One layer of everything visible. `onlyVisible` keeps the hidden layers, and hidden groups with what is in them. */
export function flatten(doc, onlyVisible = false) {
  const hidden = l => { for (let x = l; x; x = doc.layers.find(y => y.id === x.group)) if (!x.visible) return true; return false }
  const keep = onlyVisible ? doc.layers.filter(hidden) : []
  const merged = layer(doc.width, doc.height, { name: onlyVisible ? 'Merged' : 'Background', canvas: flat(doc) })
  doc.layers = [...keep.map(l => (keep.some(x => x.id === l.group) ? l : { ...l, group: null })), merged]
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

// Layers are the size of the image. What a move, a transform or a placed picture pushes past the edge waits in
// `far` ({ canvas, mask }: a canvas and the place of its corner), so moving the layer back brings it back.
const FAR_LIMIT = 100e6 // pixels
/** All pixels of a layer, those past the edge included: { c, x, y }. */
export function whole(l, key = 'canvas') {
  const far = l.far?.[key]
  const now = l[key]
  if (!far) return { c: now, x: 0, y: 0 }
  const x = Math.min(0, far.x)
  const y = Math.min(0, far.y)
  const c = canvas(Math.max(now.width, far.x + far.c.width) - x, Math.max(now.height, far.y + far.c.height) - y)
  const g = c.getContext('2d')
  g.drawImage(far.c, far.x - x, far.y - y)
  g.clearRect(-x, -y, now.width, now.height) // inside the image the layer itself is newer
  g.drawImage(now, -x, -y)
  return { c, x, y }
}
/** Where a canvas has pixels: { x, y, w, h }, or null when it is empty. */
export function inkBox(c, x = 0, y = 0, w = c.width, h = c.height) {
  if (w < 1 || h < 1) return null
  const a = new Uint32Array(ctx2d(c).getImageData(x, y, w, h).data.buffer)
  const ink = p => a[p] >>> 24
  let y0 = 0, y1 = h - 1
  const row = v => { for (let p = v * w, e = p + w; p < e; p++) if (ink(p)) return true; return false }
  while (y0 < h && !row(y0)) y0++
  if (y0 === h) return null
  while (!row(y1)) y1--
  let x0 = w, x1 = -1
  for (let v = y0; v <= y1; v++) {
    for (let u = 0; u < x0; u++) if (ink(v * w + u)) { x0 = u; break }
    for (let u = w - 1; u > x1; u--) if (ink(v * w + u)) { x1 = u; break }
  }
  return { x: x + x0, y: y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
/** Whether a piece ({ c, x, y }) has pixels outside a w × h image. */
function sticksOut({ c, x, y }, w, h) {
  const top = Math.min(c.height, Math.max(0, -y)), bottom = Math.min(c.height, Math.max(top, h - y))
  const left = Math.min(c.width, Math.max(0, -x)), right = Math.min(c.width, Math.max(left, w - x))
  return !!(inkBox(c, 0, 0, c.width, top) || inkBox(c, 0, bottom, c.width, c.height - bottom)
    || inkBox(c, 0, top, left, bottom - top) || inkBox(c, right, top, c.width - right, bottom - top))
}
/** Redraws a layer, its mask and its pixels past the edge through a matrix, into a w × h image. */
export function transformLayer(l, m, w, h, { crop = false, from = {} } = {}) {
  const far = {}
  const slide = m.a === 1 && m.d === 1 && !m.b && !m.c && Number.isInteger(m.e) && Number.isInteger(m.f)
  // Type that is only moved or scaled evenly stays type.
  const type = l.text && !m.b && !m.c && m.a > 0 && Math.abs(m.a - m.d) < 1e-6 ? { ...l.text, x: l.text.x * m.a + m.e, y: l.text.y * m.d + m.f, size: l.text.size * m.a } : null
  for (const key of ['canvas', 'mask']) {
    if (!l[key] || (type && key === 'canvas')) continue
    const s = from[key] || whole(l, key)
    const c = canvas(w, h)
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.setTransform(m)
    g.drawImage(s.c, s.x, s.y)
    l[key] = c
    if (crop) continue
    const pts = [[s.x, s.y], [s.x + s.c.width, s.y], [s.x, s.y + s.c.height], [s.x + s.c.width, s.y + s.c.height]].map(([x, y]) => m.transformPoint({ x, y }))
    const x0 = Math.floor(Math.min(...pts.map(p => p.x)) + 1e-6), x1 = Math.ceil(Math.max(...pts.map(p => p.x)) - 1e-6)
    const y0 = Math.floor(Math.min(...pts.map(p => p.y)) + 1e-6), y1 = Math.ceil(Math.max(...pts.map(p => p.y)) - 1e-6)
    if ((x0 >= 0 && y0 >= 0 && x1 <= w && y1 <= h) || (x1 - x0) * (y1 - y0) > FAR_LIMIT) continue
    let piece = { c: s.c, x: s.x + m.e, y: s.y + m.f }
    if (!slide) {
      piece = { c: canvas(x1 - x0, y1 - y0), x: x0, y: y0 }
      const pg = piece.c.getContext('2d')
      pg.imageSmoothingQuality = 'high'
      pg.translate(-x0, -y0)
      pg.transform(m.a, m.b, m.c, m.d, m.e, m.f)
      pg.drawImage(s.c, s.x, s.y)
    }
    if (sticksOut(piece, w, h)) far[key] = piece
  }
  l.far = far.canvas || far.mask ? far : null
  l.text = type
  if (type) drawText(l, w, h)
  l.v++
}
/** Moves a layer's pixels by (dx, dy) for good. */
export function bake(l) {
  if (!l.dx && !l.dy) return
  const m = new DOMMatrix().translate(l.dx, l.dy)
  l.dx = l.dy = 0
  transformLayer(l, m, l.canvas.width, l.canvas.height)
}
/** Redraws every layer through a matrix at a new size: crop, resize, rotate, flip. `crop` drops what falls outside. */
export function transformAll(doc, w, h, m, { crop = false } = {}) {
  for (const l of doc.layers) transformLayer(l, m, w, h, { crop })
  const straight = !m.b && !m.c
  doc.guides = straight ? (doc.guides || []).map(g => ({ axis: g.axis, at: Math.round(g.axis === 'x' ? g.at * m.a + m.e : g.at * m.d + m.f) })).filter(g => g.at > 0 && g.at < (g.axis === 'x' ? w : h)) : []
  doc.width = w
  doc.height = h
  doc.selection = null
  doc.saved = []
}

// ---------- selection ----------
/** A selection from a 0..255 mask: the mask, a Path2D and bounds of what is at least half selected, and whether it has soft edges. */
export function selectionFromMask(mask, w, h) {
  const path = new Path2D()
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  let soft = false
  let any = false
  for (let y = 0; y < h; y++) {
    let run = -1
    for (let x = 0; x <= w; x++) {
      const v = x < w ? mask[y * w + x] : 0
      if (v) { any = true; if (v < 255) soft = true }
      const on = v > 127
      if (on && run < 0) run = x
      if (!on && run >= 0) {
        path.rect(run, y, x - run, 1)
        x0 = Math.min(x0, run); x1 = Math.max(x1, x - 1); y0 = Math.min(y0, y); y1 = y
        run = -1
      }
    }
  }
  if (!any) return null
  // A selection fainter than half everywhere has no outline, but it still counts.
  if (x1 < 0) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1 }
  return { mask, path, soft, width: w, height: h, bounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } }
}
const alphas = new WeakMap()
/** The selection as a canvas whose alpha is how much each pixel is selected. */
export function selectionAlpha(sel) {
  let c = alphas.get(sel)
  if (c) return c
  c = canvas(sel.width, sel.height)
  const img = new ImageData(sel.width, sel.height)
  for (let p = 0; p < sel.mask.length; p++) img.data[p * 4 + 3] = sel.mask[p]
  c.getContext('2d').putImageData(img, 0, 0)
  alphas.set(sel, c)
  return c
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
const snapshot = doc => ({ width: doc.width, height: doc.height, active: doc.active, selection: doc.selection, guides: [...(doc.guides || [])], saved: [...(doc.saved || [])],
  layers: doc.layers.map(l => ({ ...l, style: structuredClone(l.style || {}), text: l.text && { ...l.text } })) })
export function restore(doc, s) {
  doc.width = s.width
  doc.height = s.height
  doc.active = s.active
  doc.selection = s.selection
  doc.guides = [...(s.guides || [])]
  doc.saved = [...(s.saved || [])]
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
    for (const e of this.entries) for (const l of e.state.layers) for (const c of [l.canvas, l.mask, l.far?.canvas?.c, l.far?.mask?.c]) if (c && !seen.has(c)) { seen.add(c); n += c.width * c.height * 4 }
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
/** The document as plain data. `png(canvas)` turns each picture into what is stored: a data URL, or bytes for the autosave. */
export async function serialize(doc, png = async c => c.toDataURL('image/png')) {
  const layers = []
  for (const l of doc.layers) {
    const far = {}
    for (const key of ['canvas', 'mask']) if (l.far?.[key]) far[key] = { x: l.far[key].x, y: l.far[key].y, w: l.far[key].c.width, h: l.far[key].c.height, png: await png(l.far[key].c) }
    layers.push({ id: l.id, kind: l.kind, group: l.group, adjust: l.adjust, name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, clip: !!l.clip, style: l.style, text: l.text,
      png: l.kind ? null : await png(l.canvas), mask: l.mask ? await png(l.mask) : null, far })
  }
  return { format: PROJECT, version: 2, width: doc.width, height: doc.height, active: doc.active, guides: doc.guides || [], layers }
}
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('This image could not be read.'))
    img.src = src
  })
}
/** Reads a project. With `lost` (an array), a layer whose picture is damaged is left out and named there instead of losing the rest. */
export async function deserialize(data, lost = null) {
  if (data?.format !== PROJECT || !Array.isArray(data.layers)) throw new Error('This is not an OCADE image project.')
  const width = Math.min(8000, Math.max(1, data.width | 0))
  const height = Math.min(8000, Math.max(1, data.height | 0))
  const toCanvas = async (src, w = width, h = height) => {
    const c = canvas(w, h)
    const url = src instanceof ArrayBuffer ? URL.createObjectURL(new Blob([src], { type: 'image/png' })) : typeof src === 'string' && src.startsWith('data:image/') ? src : ''
    if (url) try { c.getContext('2d').drawImage(await loadImage(url), 0, 0) } finally { URL.revokeObjectURL(url) }
    return c
  }
  const layers = []
  for (const l of data.layers.slice(0, 200)) {
    try {
      const far = {}
      for (const key of ['canvas', 'mask']) {
        const f = l.far?.[key]
        if (f && [f.x, f.y, f.w, f.h].every(Number.isFinite) && f.w > 0 && f.h > 0 && f.w * f.h <= FAR_LIMIT) far[key] = { c: await toCanvas(f.png, f.w | 0, f.h | 0), x: f.x | 0, y: f.y | 0 }
      }
      layers.push(layer(width, height, { id: Number.isSafeInteger(l.id) ? l.id : undefined, kind: ['group', 'adjust'].includes(l.kind) ? l.kind : undefined,
        group: Number.isSafeInteger(l.group) ? l.group : null, adjust: l.adjust && ADJUST[l.adjust.name] ? { name: l.adjust.name, params: l.adjust.params || {} } : undefined,
        name: String(l.name || 'Layer').slice(0, 80), opacity: Math.max(0, Math.min(1, +l.opacity || 0)),
        blend: BLENDS.some(([b]) => b === l.blend) ? l.blend : 'source-over', visible: l.visible !== false, locked: !!l.locked, clip: !!l.clip,
        style: l.style && typeof l.style === 'object' ? l.style : {}, text: l.text && typeof l.text === 'object' ? l.text : null,
        canvas: await toCanvas(l.png), mask: l.mask ? await toCanvas(l.mask) : null, far: far.canvas || far.mask ? far : null }))
    } catch (e) {
      if (!lost) throw e
      lost.push(String(l?.name || 'Layer'))
    }
  }
  if (!layers.length) layers.push(layer(width, height, { name: 'Background' }))
  for (const l of layers) if (l.id === undefined) l.id = ++ids
  const guides = Array.isArray(data.guides) ? data.guides.filter(g => ['x', 'y'].includes(g?.axis) && isFinite(g.at)).slice(0, 100).map(g => ({ axis: g.axis, at: +g.at })) : []
  return { width, height, layers, active: Math.min(layers.length - 1, Math.max(0, data.active | 0)), selection: null, guides, saved: [] }
}
