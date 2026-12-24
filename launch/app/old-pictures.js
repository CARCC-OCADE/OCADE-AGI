// Pictures made with the former Image Studio stay on this device, layers and all. This file reads them, shows them as one
// picture, and writes their layers as a .psd. Nothing here changes what was saved, unless the person deletes it.
import { image, gaussian, ADJUST } from './old-adjust.js'

const DB = 'ocade-studio'
const DESIGN = 'ocade.studio' // the vector design of the first studio, in localStorage

async function entries() {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('docs')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction('docs')
      const keys = t.objectStore('docs').getAllKeys()
      const docs = t.objectStore('docs').getAll()
      t.oncomplete = () => resolve(keys.result.map((key, i) => [String(key), docs.result[i]]))
      t.onerror = () => reject(t.error)
    })
  } finally { db.close() }
}
const nameOf = (key, d) => String(d.title || (key === 'current' ? 'Picture' : 'Earlier picture')).replace(/\.\w{2,5}$/, '')
const design = () => { try { const d = JSON.parse(localStorage.getItem(DESIGN)); return d?.layers?.length ? d : null } catch { return null } }

/** What there is, without opening the pictures: [{ id, name, added }], newest first. */
export async function oldPictures() {
  const list = (await entries()).filter(([, d]) => d?.layers).map(([key, d]) => ({ id: 'studio:' + key, name: nameOf(key, d) + '.png', added: d.at || Number(key.split('-')[1]) || 0 }))
  if (design()) list.push({ id: 'studio:design', name: 'Design.svg', added: 0 })
  return list.sort((a, b) => b.added - a.added)
}
/** Deletes one, when the person asks for it. */
export async function removeOldPicture(id) {
  opened.delete(id)
  const key = id.slice('studio:'.length)
  if (key === 'design') return localStorage.removeItem(DESIGN)
  const db = await new Promise((resolve, reject) => { const open = indexedDB.open(DB, 1); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error) })
  await new Promise((resolve, reject) => { const t = db.transaction('docs', 'readwrite'); t.objectStore('docs').delete(key); t.oncomplete = resolve; t.onerror = () => reject(t.error) })
  db.close()
}
const opened = new Map()
/** One of them as a file record: { id, name, type, size, added, blob, layered }. Null when it is gone. */
export function oldPicture(id) {
  if (!opened.has(id)) opened.set(id, read(id).catch(e => { opened.delete(id); throw e }))
  return opened.get(id)
}
async function read(id) {
  const key = id.slice('studio:'.length)
  const old = key === 'design' && design()
  if (old) return record(id, 'Design.svg', 0, new Blob([svgOf(old)], { type: 'image/svg+xml' }))
  const found = (await entries()).find(([k]) => k === key)?.[1]
  if (!found) return null
  const lost = []
  const doc = await deserialize(found, lost)
  for (const l of doc.layers) if (l.text) drawText(l, doc.width, doc.height)
  const blob = await new Promise(resolve => flat(doc).toBlob(resolve, 'image/png'))
  return { ...record(id, nameOf(key, found) + '.png', found.at || 0, blob), layered: true }
}
const record = (id, name, added, blob) => ({ id, name, type: blob.type, size: blob.size, added, source: 'studio', blob })
/** The same picture with its layers, for Photoshop and other editors. */
export async function layeredFile(id) {
  const found = (await entries()).find(([k]) => k === id.slice('studio:'.length))[1]
  const doc = await deserialize(found, [])
  for (const l of doc.layers) if (l.text) drawText(l, doc.width, doc.height)
  const alphaOf = i => { const out = new Uint8Array(i.width * i.height); for (let p = 0; p < out.length; p++) out[p] = i.data[p * 4 + 3]; return out }
  const asImage = c => ctx2d(c).getImageData(0, 0, c.width, c.height)
  const parts = doc.layers.filter(l => l.kind !== 'adjust').map(l => ({ id: l.id, group: l.group ?? null, kind: l.kind, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, clip: l.clip,
    image: l.kind ? null : asImage(visual({ ...l, mask: null })), mask: l.mask ? alphaOf(asImage(l.mask)) : null }))
  return new File([writePsd(doc.width, doc.height, parts, asImage(flat(doc)))], 'picture.psd', { type: 'image/vnd.adobe.photoshop' })
}
/** The first studio's design { width, height, background, layers: [rect | ellipse | text | line | polygon] } as SVG. */
function svgOf({ width = 1080, height = 1080, background = '#ffffff', layers }) {
  const esc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  const n = v => Number(v) || 0
  const paint = l => `fill="${esc(typeof l.fill === 'string' ? l.fill : l.fill?.from || 'none')}"${l.stroke ? ` stroke="${esc(l.stroke)}" stroke-width="${n(l.width) || 1}"` : ''} opacity="${l.opacity ?? 1}"`
  const DRAW = {
    rect: l => `<rect x="${n(l.x)}" y="${n(l.y)}" width="${n(l.w)}" height="${n(l.h)}" rx="${n(l.radius)}" ${paint(l)}/>`,
    ellipse: l => `<ellipse cx="${n(l.x) + n(l.w) / 2}" cy="${n(l.y) + n(l.h) / 2}" rx="${n(l.w) / 2}" ry="${n(l.h) / 2}" ${paint(l)}/>`,
    line: l => `<line x1="${n(l.x)}" y1="${n(l.y)}" x2="${n(l.x2)}" y2="${n(l.y2)}" ${paint(l)}/>`,
    polygon: l => `<polygon points="${(l.points || []).map(p => p.map(n).join(',')).join(' ')}" ${paint(l)}/>`,
    text: l => `<text x="${n(l.x)}" y="${n(l.y)}" font-size="${n(l.size) || 48}" font-weight="${n(l.weight) || 400}" font-family="system-ui, sans-serif" text-anchor="${{ center: 'middle', right: 'end' }[l.align] || 'start'}" ${paint(l)}>${esc(l.text)}</text>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}"><rect width="100%" height="100%" fill="${esc(background)}"/>${layers.map(l => DRAW[l?.type]?.(l) || '').join('')}</svg>`
}

// ---------- the saved document: a stack of layers with blend modes, masks, groups, styles and adjustments ----------
const PROJECT = 'ocade-image'
const FAR_LIMIT = 100e6 // pixels
const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'],
  ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
  ['dissolve', 'Dissolve'], ['linear-burn', 'Linear Burn'], ['darker-color', 'Darker Color'], ['linear-dodge', 'Linear Dodge (Add)'], ['lighter-color', 'Lighter Color'],
  ['vivid-light', 'Vivid Light'], ['linear-light', 'Linear Light'], ['pin-light', 'Pin Light'], ['hard-mix', 'Hard Mix'], ['subtract', 'Subtract'], ['divide', 'Divide']]

// Blend modes the 2D canvas lacks, per channel on 0..1 values (b = below, s = this layer). Dissolve and the
// two "color" modes work on whole pixels, so they are handled in pixelBlend.
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b
const burn = (b, s) => (s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s))
const dodge = (b, s) => (s >= 1 ? 1 : Math.min(1, b / (1 - s)))
const PIXEL_BLENDS = {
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

function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const ctx2d = c => c.getContext('2d', { willReadFrequently: true })
function cloneCanvas(src) {
  const c = canvas(src.width, src.height)
  c.getContext('2d').drawImage(src, 0, 0)
  return c
}

// Layer kinds: pixels (kind undefined), 'group' (a folder: its members carry `group: <its id>` and are composited
// together, then drawn with the group's opacity and blend mode where the group sits) and 'adjust' (an adjustment
// layer: it changes what is below it without touching those pixels, and can be edited or removed any time).
let ids = 0
function layer(w, h, props = {}) {
  const l = { id: ++ids, name: 'Layer', canvas: canvas(w, h), opacity: 1, blend: 'source-over', visible: true, locked: false,
    mask: null, style: {}, text: null, dx: 0, dy: 0, v: 0, group: null, ...props }
  ids = Math.max(ids, +l.id || 0)
  return l
}
// ---------- text layers ----------
function drawText(l, w, h) {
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
function visual(l) {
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
function composite(doc, g, from = 0, to = doc.layers.length, parent = null) {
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
function flat(doc, background) {
  const c = canvas(doc.width, doc.height)
  const g = c.getContext('2d')
  if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height) }
  composite(doc, g)
  return c
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('This image could not be read.'))
    img.src = src
  })
}
/** Reads a project. With `lost` (an array), a layer whose picture is damaged is left out and named there instead of losing the rest. */
async function deserialize(data, lost = null) {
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

// ---------- layers as .psd ----------
const KEYS = { 'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', darken: 'dark', lighten: 'lite', 'color-dodge': 'div ',
  'color-burn': 'idiv', 'hard-light': 'hLit', 'soft-light': 'sLit', difference: 'diff', exclusion: 'smud', hue: 'hue ', saturation: 'sat ', color: 'colr',
  luminosity: 'lum ', dissolve: 'diss', 'linear-burn': 'lbrn', 'darker-color': 'dkCl', 'linear-dodge': 'lddg', 'lighter-color': 'lgCl', 'vivid-light': 'vLit',
  'linear-light': 'lLit', 'pin-light': 'pLit', 'hard-mix': 'hMix', subtract: 'fsub', divide: 'fdiv' }

class Out {
  constructor() { this.parts = []; this.size = 0 }
  bytes(a) { this.parts.push(a instanceof Uint8Array ? a : Uint8Array.from(a)); this.size += a.length }
  u8(v) { this.bytes([v & 255]) }
  u16(v) { this.bytes([(v >> 8) & 255, v & 255]) }
  u32(v) { this.bytes([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]) }
  ascii(s) { this.bytes([...s].map(c => c.charCodeAt(0))) }
  join() { const all = new Uint8Array(this.size); let at = 0; for (const p of this.parts) { all.set(p, at); at += p.length } return all }
}

/**
 * layers, bottom first: { id, group, kind: 'group' or nothing, name, image: ImageData-like, mask: 0..255 per pixel or
 * null, opacity 0..1, visible, blend, clip }. composite: ImageData-like.
 */
function writePsd(width, height, layers, composite) {
  const records = new Out(), pixels = new Out()
  const n = width * height
  let count = 0
  const plane = (data, c) => { const out = new Uint8Array(n); for (let p = 0; p < n; p++) out[p] = data[p * 4 + c]; return out }
  const record = (l, divider = 0) => {
    count++
    const channels = [...(l.image ? [3, 0, 1, 2].map(c => [c === 3 ? -1 : c, plane(l.image.data, c)]) : [-1, 0, 1, 2].map(id => [id, null])), ...(l.mask ? [[-2, l.mask]] : [])]
    const [h, w] = l.image ? [height, width] : [0, 0]
    records.u32(0); records.u32(0); records.u32(h); records.u32(w)
    records.u16(channels.length)
    for (const [id, bytes] of channels) { records.u16(id & 0xffff); records.u32(2 + (bytes?.length || 0)) }
    records.ascii('8BIM'); records.ascii(KEYS[l.blend] || 'norm')
    records.u8(Math.round((l.opacity ?? 1) * 255)); records.u8(l.clip ? 1 : 0); records.u8((l.visible === false ? 2 : 0) | (divider ? 24 : 0)); records.u8(0)
    const extra = new Out()
    if (l.mask) { extra.u32(20); extra.u32(0); extra.u32(0); extra.u32(height); extra.u32(width); extra.u8(0); extra.u8(0); extra.u16(0) } else extra.u32(0)
    extra.u32(0) // blending ranges
    // The old one-byte name, then the full one in Unicode.
    const text = String(l.name || 'Layer')
    const short = [...text].slice(0, 63).map(c => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63))
    extra.u8(short.length); extra.bytes(short); extra.bytes(new Uint8Array(Math.ceil((short.length + 1) / 4) * 4 - 1 - short.length))
    const block = (key, data) => { extra.ascii('8BIM'); extra.ascii(key); extra.u32(data.size); extra.bytes(data.join()) }
    const uni = new Out()
    uni.u32(text.length); for (let i = 0; i < text.length; i++) uni.u16(text.charCodeAt(i))
    if (text.length % 2) uni.u16(0)
    block('luni', uni)
    if (divider) { const d = new Out(); d.u32(divider); if (divider < 3) { d.ascii('8BIM'); d.ascii(KEYS[l.blend] || 'norm') } block('lsct', d) }
    records.u32(extra.size); records.bytes(extra.join())
    for (const [, bytes] of channels) { pixels.u16(0); if (bytes) pixels.bytes(bytes) }
  }
  const emit = parent => {
    for (const l of layers) {
      if ((l.group ?? null) !== parent) continue
      if (l.kind !== 'group') { record(l); continue }
      record({ name: '</Layer group>' }, 3)
      emit(l.id)
      record(l, 1)
    }
  }
  emit(null)
  const out = new Out()
  out.ascii('8BPS'); out.u16(1); out.bytes(new Uint8Array(6)); out.u16(4); out.u32(height); out.u32(width); out.u16(8); out.u16(3)
  out.u32(0) // colour mode data
  out.u32(0) // image resources
  const size = 2 + records.size + pixels.size, pad = size % 2
  out.u32(4 + size + pad + 4); out.u32(size + pad)
  out.u16(-count & 0xffff) // negative: the first alpha channel is the merged transparency
  for (const part of [records, pixels]) for (const p of part.parts) out.bytes(p)
  if (pad) out.u8(0)
  out.u32(0)
  out.u16(0) // raw composite
  for (const c of [0, 1, 2, 3]) out.bytes(plane(composite.data, c))
  return out.join()
}

