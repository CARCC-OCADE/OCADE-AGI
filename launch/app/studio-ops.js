// Image Studio operations: what the menus, the tools and the AI all do to the document. None of them commits to
// the history; the caller does, once per user-visible step. `S` is the studio state (studio.js): { doc, fg, bg }.
import { ADJUST, FILTER, within, rgb, inpaint, similar, MASK, onlyChannel, rgbToHsl, hslToRgb } from './studio-pixels.js'
import { layer, edit, pixels, putPixels, drawText, asImage, canvas, selectionAlpha, transformLayer } from './studio-doc.js'

export const active = S => S.doc.layers[S.doc.active]

/** The layer to paint on, or null with a reason the studio shows (locked, hidden). Type becomes pixels once it is changed (`edit`). */
export function paintable(S) {
  const l = active(S)
  if (!l) return null
  if (l.kind && !(S.maskEdit && l.mask)) {
    S.status?.(l.kind === 'group' ? `${l.name} is a group. Pick a layer inside it to paint, or paint on its mask.` : `${l.name} is an adjustment layer. Double-click it to change the adjustment, or paint on its mask.`)
    return null
  }
  if (l.locked) { S.status?.(`${l.name} is locked. Unlock it in the Layers panel.`); return null }
  if (!l.visible) { S.status?.(`${l.name} is hidden. Show it to paint on it.`); return null }
  return l
}

export function addLayer(S, props = {}, at = S.doc.active + 1) {
  const l = layer(S.doc.width, S.doc.height, { name: `Layer ${S.doc.layers.length}`, ...props })
  S.doc.layers.splice(at, 0, l)
  S.doc.active = at
  return l
}

/** A fill: '#rrggbb', or a gradient { from, to, angle } / { from, to, type: 'radial' } in a box. */
export function paint(g, fill, box) {
  if (!fill || typeof fill === 'string') return fill || '#000000'
  if (fill.pattern) return g.createPattern(fill.pattern, 'repeat')
  let grad
  if (fill.type === 'radial') {
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    grad = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(box.w, box.h) / 2)
  } else {
    const a = ((+fill.angle || 0) * Math.PI) / 180
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    const r = Math.hypot(box.w, box.h) / 2
    grad = g.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r)
  }
  const stops = Array.isArray(fill.stops) && fill.stops.length > 1 ? fill.stops : [fill.from || '#000000', fill.to || '#ffffff']
  stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), String(c)))
  return grad
}

const clipped = (S, g) => { if (S.doc.selection) g.clip(S.doc.selection.path) }
/** Draws inside the selection. Soft (feathered or smooth) edges let only part of the drawing through. */
function inSelection(S, g, draw, { alpha = 1, blend = 'source-over' } = {}) {
  const sel = S.doc.selection
  g.save()
  g.globalAlpha = alpha
  g.globalCompositeOperation = blend
  if (!sel?.soft) {
    clipped(S, g)
    draw(g)
  } else {
    const t = canvas(S.doc.width, S.doc.height)
    const tg = t.getContext('2d')
    tg.save(); draw(tg); tg.restore()
    tg.globalCompositeOperation = 'destination-in'
    tg.drawImage(selectionAlpha(sel), 0, 0)
    g.drawImage(t, 0, 0)
  }
  g.restore()
}

/** Fills the selection (or the whole layer) with a colour or gradient. */
export function fill(S, color, l = paintable(S)) {
  if (!l) return false
  const g = edit(l)
  inSelection(S, g, t => {
    t.fillStyle = paint(t, color, { x: 0, y: 0, w: S.doc.width, h: S.doc.height })
    t.fillRect(0, 0, S.doc.width, S.doc.height)
  })
  return true
}
export function clear(S, l = paintable(S)) {
  if (!l) return false
  const g = edit(l)
  if (!S.doc.selection) g.clearRect(0, 0, S.doc.width, S.doc.height)
  else { g.save(); g.globalCompositeOperation = 'destination-out'; S.doc.selection.soft ? g.drawImage(selectionAlpha(S.doc.selection), 0, 0) : g.fill(S.doc.selection.path); g.restore() }
  return true
}

/** The gradient tool: from (x1, y1) to (x2, y2), linear or radial, foreground to background (or to transparent). */
export function gradient(S, { x1, y1, x2, y2, from = S.fg, to = S.bg, type = 'linear', opacity = 1, transparent = false, blend = 'source-over' }, l = paintable(S)) {
  if (!l) return false
  const g = edit(l)
  const grad = type === 'radial' ? g.createRadialGradient(x1, y1, 0, x1, y1, Math.max(1, Math.hypot(x2 - x1, y2 - y1))) : g.createLinearGradient(x1, y1, x2, y2)
  grad.addColorStop(0, from)
  const [r, gg, b] = rgb(to)
  grad.addColorStop(1, transparent ? `rgba(${rgb(from).join(',')},0)` : `rgb(${r},${gg},${b})`)
  inSelection(S, g, t => { t.fillStyle = grad; t.fillRect(0, 0, S.doc.width, S.doc.height) }, { alpha: opacity, blend })
  return true
}

/** A shape drawn onto the layer: { type: rect|ellipse|line|polygon|star, x, y, w, h, fill, stroke, strokeWidth, radius, rotate, opacity } */
export function shape(S, sh, l = paintable(S)) {
  if (!l) return false
  const box = sh.type === 'polygon' && sh.points?.length
    ? (() => { const xs = sh.points.map(p => p[0]); const ys = sh.points.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } })()
    : sh.type === 'line' ? { x: Math.min(sh.x, sh.x2), y: Math.min(sh.y, sh.y2), w: Math.abs(sh.x2 - sh.x) || 1, h: Math.abs(sh.y2 - sh.y) || 1 }
      : { x: +sh.x || 0, y: +sh.y || 0, w: +sh.w || 0, h: +sh.h || 0 }
  const turn = g => {
    g.translate(box.x + box.w / 2, box.y + box.h / 2)
    g.rotate((sh.rotate * Math.PI) / 180)
    g.translate(-(box.x + box.w / 2), -(box.y + box.h / 2))
  }
  const p = new Path2D()
  if (sh.type === 'ellipse') p.ellipse(box.x + box.w / 2, box.y + box.h / 2, Math.abs(box.w / 2), Math.abs(box.h / 2), 0, 0, Math.PI * 2)
  else if (sh.type === 'line') { p.moveTo(sh.x, sh.y); p.lineTo(sh.x2, sh.y2) }
  else if (sh.type === 'polygon') { sh.points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath() }
  else if (sh.type === 'star') {
    const n = Math.max(3, Math.min(24, sh.points || 5))
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? (Math.min(box.w, box.h) / 2) * (sh.inner ?? 0.45) : Math.min(box.w, box.h) / 2
      const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2
      const x = box.x + box.w / 2 + Math.cos(a) * r
      const y = box.y + box.h / 2 + Math.sin(a) * r
      i ? p.lineTo(x, y) : p.moveTo(x, y)
    }
    p.closePath()
  } else p.roundRect(box.x, box.y, box.w, box.h, Math.max(0, +sh.radius || 0))
  inSelection(S, edit(l), g => {
    if (sh.rotate) turn(g)
    if (sh.type !== 'line' && sh.fill !== 'none') { g.fillStyle = paint(g, sh.fill ?? S.fg, box); g.fill(p) }
    if (sh.type === 'line' || (sh.stroke && sh.stroke !== 'none')) {
      g.strokeStyle = sh.stroke && sh.stroke !== 'none' ? sh.stroke : sh.fill || S.fg
      g.lineWidth = Math.max(1, +sh.strokeWidth || +sh.width || 4)
      g.lineCap = g.lineJoin = 'round'
      g.stroke(p)
    }
  }, { alpha: sh.opacity ?? 1 })
  return true
}

/** A new text layer: { text, x, y, size, weight, font, color, align, italic } */
export function text(S, t, name) {
  const l = addLayer(S, { name: name || String(t.text || 'Text').slice(0, 24) })
  l.text = { text: String(t.text ?? ''), x: +t.x || 0, y: +t.y || 0, size: Math.max(4, Math.min(2000, +t.size || 64)), weight: t.weight || 700,
    font: String(t.font || 'system-ui').replace(/[;{}]/g, ''), color: t.color || t.fill || S.fg, align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left', italic: !!t.italic }
  drawText(l, S.doc.width, S.doc.height)
  return l
}
export function retext(S, l, changes) {
  l.text = { ...l.text, ...changes }
  drawText(l, S.doc.width, S.doc.height)
}

// ---------- brushes ----------
const stamps = new Map()
/** A round brush tip: hardness 0..1 makes the edge soft or crisp. Cached per size, hardness and colour. */
export function tip(size, hardness, color) {
  const key = `${size}|${hardness}|${color}`
  let c = stamps.get(key)
  if (c) return c
  const s = Math.max(1, Math.ceil(size))
  c = document.createElement('canvas')
  c.width = c.height = s
  const g = c.getContext('2d')
  const r = s / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  const [cr, cg, cb] = rgb(color)
  grad.addColorStop(0, `rgba(${cr},${cg},${cb},1)`)
  grad.addColorStop(Math.min(0.99, Math.max(0, hardness)), `rgba(${cr},${cg},${cb},1)`)
  grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
  g.fillStyle = grad
  g.beginPath()
  g.arc(r, r, r, 0, Math.PI * 2)
  g.fill()
  if (stamps.size > 64) stamps.clear()
  stamps.set(key, c)
  return c
}
/** Points from a to b, `step` apart: how a brush lays down dabs between two pointer events. */
export function along([x0, y0], [x1, y1], step) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(0.5, step)))
  return Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * (i + 1)) / n, y0 + ((y1 - y0) * (i + 1)) / n])
}

/**
 * A brush stroke. mode: 'brush' | 'pencil' | 'eraser'. Returns { to(point), end() } so a pointer can drive it
 * live; the AI calls it with a list of points. On a layer mask, dark paint hides and light paint (or the eraser)
 * reveals.
 */
export function stroke(S, { mode = 'brush', size = 20, hardness = 0.8, color = S.fg, opacity = 1, onMask = false }, start, l = paintable(S)) {
  if (!l) return null
  const target = onMask && l.mask ? 'mask' : 'canvas'
  const g = edit(l, target)
  g.save()
  clipped(S, g)
  g.globalAlpha = Math.max(0.01, Math.min(1, opacity))
  let col = color
  if (target === 'mask') {
    const [r, gg, b] = rgb(color)
    const hide = mode !== 'eraser' && 0.299 * r + 0.587 * gg + 0.114 * b < 128
    g.globalCompositeOperation = hide ? 'destination-out' : 'source-over'
    col = '#ffffff'
  } else if (mode === 'eraser') g.globalCompositeOperation = 'destination-out'
  const pencil = mode === 'pencil'
  // `k` scales the tip, e.g. by pen pressure.
  const dab = ([x, y], k = 1) => {
    const s = Math.max(1, Math.round(size * k))
    if (pencil) {
      g.fillStyle = col
      if (s <= 2) g.fillRect(Math.floor(x), Math.floor(y), s, s)
      else { g.beginPath(); g.arc(Math.round(x), Math.round(y), s / 2, 0, Math.PI * 2); g.fill() }
    } else { const t = tip(s, hardness, col); g.drawImage(t, x - t.width / 2, y - t.height / 2) }
  }
  let last = start
  dab(start)
  const spacing = Math.max(1, size * (pencil ? 0.3 : 0.15))
  return {
    layer: l,
    to(p, k = 1) { along(last, p, spacing * Math.max(0.2, k)).forEach(q => dab(q, k)); last = p; l.v++ },
    end() { g.restore(); l.v++ }
  }
}

/**
 * Tools that change the pixels under the brush instead of painting: clone, blur, sharpen, smudge, dodge, burn.
 * Each dab reads the area under the tip, changes it and writes it back, weighted by a soft round falloff.
 */
export function retouch(S, { mode, size = 40, strength = 0.5, source = null, tolerance = 40 }, start, l = paintable(S)) {
  if (!l) return null
  const before = l.canvas
  const g = edit(l)
  const W = S.doc.width
  const H = S.doc.height
  const sel = S.doc.selection?.mask
  const r = Math.max(1, size / 2)
  const offset = source ? [source[0] - start[0], source[1] - start[1]] : [0, 0]
  let carried = null
  const fgHsl = rgbToHsl(...rgb(S.fg || '#000000'))
  const picked = before.getContext('2d', { willReadFrequently: true }).getImageData(Math.max(0, Math.min(W - 1, Math.round(start[0]))), Math.max(0, Math.min(H - 1, Math.round(start[1]))), 1, 1).data
  const heal = ([cx, cy]) => {
    // The spot under the tip is rebuilt from the ring of pixels around it.
    const x0 = Math.max(0, Math.floor(cx - r * 2))
    const y0 = Math.max(0, Math.floor(cy - r * 2))
    const w = Math.min(W, Math.ceil(cx + r * 2)) - x0
    const h = Math.min(H, Math.ceil(cy + r * 2)) - y0
    if (w <= 0 || h <= 0) return
    const area = g.getImageData(x0, y0, w, h)
    const hole = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dist = Math.hypot(x0 + x - cx, y0 + y - cy) / r
      let k = dist < 0.8 ? 1 : dist < 1 ? (1 - dist) / 0.2 : 0
      if (sel) k *= sel[(y0 + y) * W + x0 + x] / 255
      hole[y * w + x] = Math.round(255 * k * strength)
    }
    const out = inpaint({ width: w, height: h, data: area.data }, hole)
    area.data.set(out.data)
    g.putImageData(area, x0, y0)
  }
  // Liquify: each pixel under the tip takes its colour from somewhere else under the tip (bilinear).
  const liquify = ([cx, cy], prev) => {
    const pad = Math.ceil(r)
    const x0 = Math.max(0, Math.floor(cx - pad))
    const y0 = Math.max(0, Math.floor(cy - pad))
    const w = Math.min(W, Math.ceil(cx + pad)) - x0
    const h = Math.min(H, Math.ceil(cy + pad)) - y0
    if (w <= 1 || h <= 1) return
    const area = g.getImageData(x0, y0, w, h)
    const src = new Uint8ClampedArray(area.data)
    const d = area.data
    const mx = prev ? cx - prev[0] : 0
    const my = prev ? cy - prev[1] : 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x0 + x
      const py = y0 + y
      const dist = Math.hypot(px - cx, py - cy) / r
      if (dist >= 1) continue
      let k = strength * (1 - dist * dist) ** 2
      if (sel) k *= sel[py * W + px] / 255
      if (k <= 0) continue
      let sx, sy
      if (mode === 'push') { sx = px - mx * k * 1.5; sy = py - my * k * 1.5 }
      else { const f = mode === 'bloat' ? 1 - 0.35 * k : 1 + 0.35 * k; sx = cx + (px - cx) * f; sy = cy + (py - cy) * f }
      sx = Math.min(w - 1.001, Math.max(0, sx - x0)); sy = Math.min(h - 1.001, Math.max(0, sy - y0))
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy
      const o = (y * w + x) * 4
      const a = (iy * w + ix) * 4, b = a + 4, c2 = a + w * 4, e = c2 + 4
      for (let c = 0; c < 4; c++) d[o + c] = (src[a + c] * (1 - fx) + src[b + c] * fx) * (1 - fy) + (src[c2 + c] * (1 - fx) + src[e + c] * fx) * fy
    }
    g.putImageData(area, x0, y0)
  }
  const dab = mode === 'heal' ? heal : ['push', 'bloat', 'pucker'].includes(mode) ? liquify : ([cx, cy]) => {
    const x0 = Math.max(0, Math.floor(cx - r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const x1 = Math.min(W, Math.ceil(cx + r))
    const y1 = Math.min(H, Math.ceil(cy + r))
    const w = x1 - x0
    const h = y1 - y0
    if (w <= 0 || h <= 0) return
    const area = g.getImageData(x0, y0, w, h)
    const d = area.data
    let src = null
    if (mode === 'clone') {
      const sx = Math.round(x0 + offset[0])
      const sy = Math.round(y0 + offset[1])
      src = before.getContext('2d', { willReadFrequently: true }).getImageData(sx, sy, w, h).data
    } else if (mode === 'blur' || mode === 'sharpen') {
      const blurred = FILTER.gaussianBlur({ width: w, height: h, data: new Uint8ClampedArray(d) }, { radius: Math.max(1, r / 6) }).data
      src = mode === 'blur' ? blurred : d.map((v, i) => (i % 4 === 3 ? v : v + (v - blurred[i]) * 1.5))
    } else if (mode === 'smudge') {
      src = carried && carried.length === d.length ? carried : new Uint8ClampedArray(d)
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dist = Math.hypot(x0 + x - cx, y0 + y - cy) / r
        if (dist >= 1) continue
        let k = strength * (1 - dist * dist)
        if (sel) k *= sel[(y0 + y) * W + x0 + x] / 255
        if (k <= 0) continue
        const i = (y * w + x) * 4
        if (mode === 'sponge' || mode === 'desponge') {
          const l2 = (d[i] + d[i + 1] + d[i + 2]) / 3, f = mode === 'sponge' ? 1 + k : 1 - k
          for (let c = 0; c < 3; c++) d[i + c] = l2 + (d[i + c] - l2) * f
        } else if (mode === 'colorReplace') {
          // Keeps each pixel's lightness, takes the foreground colour's hue and saturation.
          const [, , lt] = rgbToHsl(d[i], d[i + 1], d[i + 2]), nc = hslToRgb(fgHsl[0], fgHsl[1], lt)
          for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (nc[c] - d[i + c]) * k
        } else if (mode === 'bgErase') {
          const diff = Math.max(Math.abs(d[i] - picked[0]), Math.abs(d[i + 1] - picked[1]), Math.abs(d[i + 2] - picked[2]))
          if (diff <= tolerance) d[i + 3] = d[i + 3] * (1 - Math.min(1, k * 2))
        } else if (mode === 'dodge' || mode === 'burn') {
          for (let c = 0; c < 3; c++) d[i + c] = mode === 'dodge' ? d[i + c] + (255 - d[i + c]) * k * 0.5 : d[i + c] * (1 - k * 0.5)
        } else if (src) {
          for (let c = 0; c < 4; c++) d[i + c] = d[i + c] + (src[i + c] - d[i + c]) * k
        }
      }
    }
    if (mode === 'smudge') carried = new Uint8ClampedArray(d)
    g.putImageData(area, x0, y0)
  }
  let last = start
  if (mode !== 'push') dab(start)
  return {
    layer: l,
    to(p) { let prev = last; along(last, p, Math.max(1, r / (mode === 'push' ? 6 : 3))).forEach(q => { dab(q, prev); prev = q }); last = p; l.v++ },
    end() { l.v++ }
  }
}

// ---------- adjustments and filters ----------
/** Runs a pixel function on the active layer, only inside the selection. Returns the new pixels without applying. */
export function preview(S, kind, name, params, base) {
  const fn = (kind === 'filter' ? FILTER : ADJUST)[name]
  if (!fn) throw new Error('Unknown ' + kind + ': ' + name)
  const out = within(base, fn(base, params), S.doc.selection?.mask)
  // With one colour channel chosen in the Channels panel, only that channel changes.
  const c = { r: 0, g: 1, b: 2, a: 3 }[S.channel]
  return c == null ? out : onlyChannel(base, out, c)
}
export function apply(S, kind, name, params = {}) {
  const l = paintable(S)
  if (!l) return false
  putPixels(l, preview(S, kind, name, params, asImage(l.canvas)))
  return true
}

/** Content-Aware Fill: the selection is rebuilt from what surrounds it (removes objects). */
export function contentFill(S, l = paintable(S)) {
  if (!l || !S.doc.selection) return false
  putPixels(l, inpaint(asImage(l.canvas), S.doc.selection.mask))
  return true
}
/**
 * The background as a mask: everything like the picture's edges and connected to them (plain or studio
 * backgrounds). Select Subject is its inverse.
 */
export function backgroundMask(src, tolerance = 40) {
  const { width: w, height: h } = src
  const mask = new Uint8Array(w * h)
  const seeds = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1], [w >> 1, 0], [w >> 1, h - 1], [0, h >> 1], [w - 1, h >> 1]]
  for (const [x, y] of seeds) {
    if (mask[y * w + x]) continue
    const m = similar(src, x, y, tolerance, true)
    for (let p = 0; p < m.length; p++) if (m[p]) mask[p] = 255
  }
  return MASK.feather(mask, w, h, 1)
}
/** Pixels within `tolerance` of a colour anywhere in the picture (Select → Color Range). */
export function colourRange(src, colour, tolerance = 40) {
  const [r, g, b] = rgb(colour)
  const mask = new Uint8Array(src.width * src.height)
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4
    if (Math.max(Math.abs(src.data[i] - r), Math.abs(src.data[i + 1] - g), Math.abs(src.data[i + 2] - b)) <= tolerance) mask[p] = 255
  }
  return mask
}

/** Puts a picture on a new layer, scaled to fit inside the image and centred. */
export function place(S, img, name = 'Placed image', { cover = false } = {}) {
  const l = addLayer(S, { name })
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  const k = (cover ? Math.max : Math.min)(S.doc.width / iw, S.doc.height / ih, cover ? 0 : 1)
  const w = iw * k
  const h = ih * k
  const [x, y] = [(S.doc.width - w) / 2, (S.doc.height - h) / 2]
  if (cover && (x < 0 || y < 0)) { // what reaches past the edge is kept: the picture can still be moved into place
    const c = canvas(iw, ih)
    c.getContext('2d').drawImage(img, 0, 0)
    transformLayer(l, new DOMMatrix([k, 0, 0, k, x, y]), S.doc.width, S.doc.height, { from: { canvas: { c, x: 0, y: 0 } } })
  } else edit(l).drawImage(img, x, y, w, h)
  return l
}

/** Copies the selected pixels of the active layer (or all of it) into a canvas the size of the image. */
export function copySelection(S) {
  const l = active(S)
  const c = document.createElement('canvas')
  c.width = S.doc.width
  c.height = S.doc.height
  const g = c.getContext('2d')
  g.drawImage(l.canvas, l.dx || 0, l.dy || 0)
  if (S.doc.selection) { g.globalCompositeOperation = 'destination-in'; g.drawImage(selectionAlpha(S.doc.selection), 0, 0) }
  return c
}

export { pixels }
