// Draws the board on one canvas at 60 frames a second. Everything that stands still is kept in a picture (`base`): moving
// the board shifts that picture and draws only the new edge, a change redraws only its own rectangle, and zooming stretches
// it while a sharp one is drawn a few milliseconds per frame. What the person is moving is drawn on top, live.
import { THEMES, FONT, bounds, look, meets, union } from './board-core.js'

const pictures = new Map()
/** A loaded picture, or null while it loads; `done` is called once it can be drawn. */
export function picture(src, done) {
  let p = pictures.get(src)
  if (!p) {
    p = { img: new Image(), ready: false, waiting: [] }
    p.promise = new Promise(resolve => { p.img.onload = () => { p.ready = true; resolve(); p.waiting.splice(0).forEach(f => f()) }; p.img.onerror = resolve })
    p.img.src = src
    pictures.set(src, p)
  }
  if (!p.ready && done) p.waiting.push(done)
  return p.ready ? p.img : null
}
export const pictureLoaded = src => { picture(src); return pictures.get(src).promise }

/** Draws one thing. `k` is device pixels per board unit; (ex, ey) is where the board's origin is on the canvas. */
export function paint(c, o, map, theme, k, ex, ey, done) {
  const { ops, text = [], src } = look(o, map, theme)
  let cos = k, sin = 0, tx = ex, ty = ey
  if (o.type !== 'link') {
    if (o.r) {
      const a = (o.r * Math.PI) / 180, hw = o.w / 2, hh = o.h / 2
      cos = k * Math.cos(a); sin = k * Math.sin(a)
      tx += (o.x + hw) * k - hw * cos + hh * sin
      ty += (o.y + hh) * k - hw * sin - hh * cos
    } else { tx += o.x * k; ty += o.y * k }
  }
  c.setTransform(cos, sin, -sin, cos, tx, ty)
  for (const op of ops) {
    op.path ||= new Path2D(op.d)
    if (op.at) c.setTransform(k, 0, 0, k, tx + op.at.x * k, ty + op.at.y * k)
    if (op.alpha < 1) c.globalAlpha = op.alpha
    if (op.fill) { c.fillStyle = op.fill; c.fill(op.path) }
    if (op.stroke && op.sw) { c.strokeStyle = op.stroke; c.lineWidth = op.sw; c.stroke(op.path) }
    if (op.alpha < 1) c.globalAlpha = 1
    if (op.at) c.setTransform(cos, sin, -sin, cos, tx, ty)
  }
  if (src) { const img = picture(src, done); if (img) c.drawImage(img, 0, 0, o.w, o.h) }
  for (const l of text) {
    c.fillStyle = l.color
    if (l.s * k < 4) { // too small to read: a bar where the line is
      const w = Math.min(o.w || 100, l.text.length * l.s * 0.5)
      c.globalAlpha = 0.5
      c.fillRect(l.align === 'center' ? l.x - w / 2 : l.x, l.y - l.s * 0.25, w, l.s * 0.5)
      c.globalAlpha = 1
      continue
    }
    const font = `${l.weight || 400} ${l.s}px ${FONT}`
    if (c.lastFont !== font) c.font = c.lastFont = font
    c.textAlign = l.align
    c.textBaseline = 'middle'
    c.fillText(l.text, l.x, l.y)
  }
}
const ready = c => { c.lineCap = c.lineJoin = 'round'; c.lastFont = ''; return c }

/** The whole board, or some of it, on a new canvas (exports and small previews). */
export async function toCanvas(objects, map, { scale = 2, margin = 32, theme = 'light', max = 8000, only = objects, clear = false } = {}) {
  await Promise.all(only.filter(o => o.type === 'image').map(o => pictureLoaded(o.src)))
  const b = union(only.map(o => bounds(o, map))) || { x: 0, y: 0, x2: 400, y2: 300 }
  const w = b.x2 - b.x + 2 * margin, h = b.y2 - b.y + 2 * margin
  const k = Math.min(scale, max / w, max / h, Math.sqrt(4e7 / (w * h)))
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k))
  const c = ready(cv.getContext('2d'))
  cv.k = k
  if (!clear) { c.fillStyle = THEMES[theme].bg; c.fillRect(0, 0, cv.width, cv.height) }
  for (const o of only) paint(c, o, map, theme, k, (margin - b.x) * k, (margin - b.y) * k)
  return cv
}

const BUDGET = 5 // milliseconds a frame may spend on sharpening after a zoom
const HEAVY = 200 // more moving things than this are moved as one picture
/** `S` holds objects, map, hidden (ids drawn live), live (their current versions), cam and theme; `over` draws handles on top. */
export function createView(canvas, S, over) {
  const c = ready(canvas.getContext('2d', { alpha: false }))
  const sheet = () => { const cv = document.createElement('canvas'); return { cv, c: ready(cv.getContext('2d', { alpha: false })) } }
  let base = sheet(), spare = sheet(), job = null, lift = null, waiting = 0, dpr = 1
  const stats = { draws: 0, last: 0 }

  const request = () => { waiting ||= requestAnimationFrame(render) }
  const late = o => () => { base.stale = [...(base.stale || []), o]; request() }
  function resize() {
    const box = canvas.getBoundingClientRect()
    dpr = Math.min(3, devicePixelRatio || 1)
    const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr))
    if (canvas.width === w && canvas.height === h) return
    for (const cv of [canvas, base.cv, spare.cv]) { cv.width = w; cv.height = h }
    for (const x of [c, base.c, spare.c]) ready(x)
    base.cam = null
    job = lift = null
    if (waiting) cancelAnimationFrame(waiting)
    waiting = 0
    render()
  }
  const area = (cam, r) => { const k = cam.z * dpr; return { x: cam.x + r.x / k, y: cam.y + r.y / k, x2: cam.x + (r.x + r.w) / k, y2: cam.y + (r.y + r.h) / k } }
  function ground(g, cam, r) {
    const T = THEMES[S.theme], k = cam.z * dpr
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = T.bg
    g.fillRect(r.x, r.y, r.w, r.h)
    let step = 24
    while (step * cam.z < 16) step *= 4
    while (step * cam.z > 80) step /= 2
    const v = area(cam, r), dot = Math.max(1, Math.round(1.25 * dpr))
    g.fillStyle = T.dot
    g.beginPath()
    for (let x = Math.floor(v.x / step) * step; x <= v.x2; x += step) for (let y = Math.floor(v.y / step) * step; y <= v.y2; y += step) g.rect(Math.round((x - cam.x) * k), Math.round((y - cam.y) * k), dot, dot)
    g.fill()
  }
  /** Draws the part `r` (device pixels) of the board into a sheet. */
  function part(g, cam, r) {
    const k = cam.z * dpr, v = area(cam, r)
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip()
    ground(g, cam, r)
    for (const o of S.objects) if (!S.hidden.has(o.id) && meets(bounds(o, S.map), v)) { paint(g, o, S.map, S.theme, k, -cam.x * k, -cam.y * k, late(o)); stats.draws++ }
    g.restore()
    g.lastFont = ''
  }
  const settle = () => Object.assign(base, { objects: S.objects, map: S.map, hidden: S.hidden, theme: S.theme })
  function whole() {
    part(base.c, S.cam, { x: 0, y: 0, w: canvas.width, h: canvas.height })
    base.cam = { ...S.cam }
    base.stale = null
    job = null
    settle()
  }
  /** The board rectangle that looks different since the base was drawn; null when it is simpler to draw all of it. */
  function changed() {
    const odd = new Map()
    if (base.objects !== S.objects) {
      const before = new Set(base.objects), now = new Set(S.objects)
      for (const o of base.objects) if (!now.has(o)) odd.set(o.id, [o])
      for (const o of S.objects) if (!before.has(o)) odd.set(o.id, [...(odd.get(o.id) || []), o])
      if (!odd.size) return null // only the order changed
    }
    if (base.hidden !== S.hidden) for (const id of new Set([...base.hidden, ...S.hidden])) if (base.hidden.has(id) !== S.hidden.has(id) && !odd.has(id) && S.map.has(id)) odd.set(id, [S.map.get(id)])
    for (const o of base.stale || []) odd.set(o.id, [o])
    if (odd.size > 400) return null
    const rects = [...odd.values()].flat().flatMap(o => o.type === 'link' ? [bounds(o, base.map), bounds(o, S.map)] : [bounds(o)])
    for (const [list, map] of [[base.objects, base.map], [S.objects, S.map]]) for (const o of list) if (o.type === 'link' && (odd.has(o.a.id) || odd.has(o.b.id))) rects.push(bounds(o, map))
    return union(rects) || false
  }
  function sync() {
    const cam = S.cam, W = canvas.width, H = canvas.height
    if (!base.cam || base.theme !== S.theme) return whole()
    if (base.objects !== S.objects || base.hidden !== S.hidden || base.stale) {
      const b = changed()
      if (b === null) return whole()
      job = null
      if (b) {
        const k = base.cam.z * dpr, pad = 4 * dpr + 8 * k
        const x = Math.max(0, Math.floor((b.x - base.cam.x) * k - pad)), y = Math.max(0, Math.floor((b.y - base.cam.y) * k - pad))
        const r = { x, y, w: Math.min(W, Math.ceil((b.x2 - base.cam.x) * k + pad)) - x, h: Math.min(H, Math.ceil((b.y2 - base.cam.y) * k + pad)) - y }
        settle()
        base.stale = null
        if (r.w > 0 && r.h > 0) part(base.c, base.cam, r)
      } else { settle(); base.stale = null }
    }
    if (cam.z !== base.cam.z) return sharpen()
    job = null
    const k = cam.z * dpr, dx = Math.round((base.cam.x - cam.x) * k), dy = Math.round((base.cam.y - cam.y) * k)
    if (!dx && !dy) return
    if (Math.abs(dx) >= W || Math.abs(dy) >= H) return whole()
    spare.c.setTransform(1, 0, 0, 1, 0, 0)
    spare.c.drawImage(base.cv, dx, dy)
    Object.assign(spare, { cam: { ...cam } })
    ;[base, spare] = [spare, base]
    settle()
    if (dx) part(base.c, cam, { x: dx > 0 ? 0 : W + dx, y: 0, w: Math.abs(dx), h: H })
    if (dy) part(base.c, cam, { x: 0, y: dy > 0 ? 0 : H + dy, w: W, h: Math.abs(dy) })
  }
  /** After a zoom: the sharp picture is drawn a little per frame, then takes the place of the stretched one. */
  function sharpen() {
    const end = performance.now() + BUDGET, all = { x: 0, y: 0, w: canvas.width, h: canvas.height }
    if (!job) { job = { cam: { ...S.cam }, i: 0 }; ground(spare.c, job.cam, all) }
    const { cam } = job, k = cam.z * dpr, v = area(cam, all)
    for (; job.i < S.objects.length; job.i++) {
      const o = S.objects[job.i]
      if (S.hidden.has(o.id) || !meets(bounds(o, S.map), v)) continue
      if (performance.now() > end) return request()
      paint(spare.c, o, S.map, S.theme, k, -cam.x * k, -cam.y * k, late(o))
      stats.draws++
    }
    spare.cam = cam
    ;[base, spare] = [spare, base]
    settle()
    job = null
    if (cam.z === S.cam.z) sync() // what was panned meanwhile
    else request()
  }
  /** Many things moved together: drawn once with room around the screen, then shifted. */
  function lifted(cam) {
    const W = canvas.width, H = canvas.height
    if (lift?.key !== S.hidden || lift.z !== cam.z) {
      const q = 1 / dpr
      lift = { key: S.hidden, z: cam.z, q, x: cam.x - W / 2 / (cam.z * dpr), y: cam.y - H / 2 / (cam.z * dpr), cv: document.createElement('canvas') }
      lift.cv.width = Math.round(2 * W * q); lift.cv.height = Math.round(2 * H * q)
      const g = ready(lift.cv.getContext('2d')), k = cam.z * dpr * q
      const v = { x: lift.x, y: lift.y, x2: lift.x + (2 * W) / (cam.z * dpr), y2: lift.y + (2 * H) / (cam.z * dpr) }
      for (const o of S.objects) if (S.move.ids.has(o.id) && meets(bounds(o, S.map), v)) paint(g, o, S.map, S.theme, k, -lift.x * k, -lift.y * k)
    }
    const k = cam.z * dpr
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(lift.cv, (lift.x + S.move.dx - cam.x) * k, (lift.y + S.move.dy - cam.y) * k, 2 * W, 2 * H)
  }
  function render() {
    waiting = 0
    const began = performance.now()
    sync()
    const { cam } = S, W = canvas.width, H = canvas.height, k = cam.z * dpr
    c.setTransform(1, 0, 0, 1, 0, 0)
    if (base.cam.z === cam.z) c.drawImage(base.cv, Math.round((base.cam.x - cam.x) * k), Math.round((base.cam.y - cam.y) * k))
    else {
      const f = cam.z / base.cam.z, x = (base.cam.x - cam.x) * k, y = (base.cam.y - cam.y) * k
      if (x > 0 || y > 0 || x + W * f < W || y + H * f < H) ground(c, cam, { x: 0, y: 0, w: W, h: H })
      c.drawImage(base.cv, x, y, W * f, H * f)
    }
    if (S.live) {
      const heavy = S.move && S.move.ids.size > HEAVY
      if (heavy) lifted(cam); else lift = null
      const v = area(cam, { x: 0, y: 0, w: W, h: H })
      for (const o of S.live.values()) if (!(heavy && S.move.ids.has(o.id)) && meets(bounds(o, S.liveMap), v)) paint(c, o, S.liveMap, S.theme, k, -cam.x * k, -cam.y * k, request)
    } else lift = null
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    over(c, dpr)
    c.lastFont = ''
    stats.last = performance.now() - began
  }
  const watch = new ResizeObserver(resize)
  watch.observe(canvas)
  return { request, resize, stats, get dpr() { return dpr }, get sharp() { return !job && base.cam?.z === S.cam.z }, destroy() { watch.disconnect(); cancelAnimationFrame(waiting) } }
}
