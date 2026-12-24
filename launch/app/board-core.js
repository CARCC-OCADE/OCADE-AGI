// The whiteboard's things and how they look: geometry, text wrapping, pen outlines and connectors. Each thing becomes the
// same few parts (paths, lines of text, one picture) for the screen, for SVG and for PNG, so an export matches the board.
// Things are never changed in place: an edit puts a new object in the list, which makes undo and every cache simple.
import { words } from './board-words.js'

export const uid = () => crypto.randomUUID().slice(0, 13)
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
export const COLORS = { ink: 'Black', grey: 'Grey', blue: 'Blue', green: 'Green', amber: 'Yellow', red: 'Red', violet: 'Purple' }
export const SHAPES = { rect: 'Rectangle', round: 'Rounded rectangle', ellipse: 'Circle', diamond: 'Diamond', triangle: 'Triangle', hexagon: 'Hexagon', star: 'Star' }
export const LINKS = { curve: 'Curved', straight: 'Straight', elbow: 'Right angles' }
// [line and text, soft fill] for each colour, then the paper a sticky note is made of (the same in both themes).
export const THEMES = {
  light: { bg: '#ffffff', dot: '#d9d9d9', solid: '#ffffff', ink: ['#1b1b1b', '#ffffff'], grey: ['#5f6368', '#f1f1f1'], blue: ['#2c67c5', '#e6eefb'], green: ['#1f7a45', '#e2f4e9'],
    amber: ['#96560a', '#fdf1d3'], red: ['#c0322b', '#fce8e6'], violet: ['#6b46c1', '#efe8fc'] },
  dark: { bg: '#0f0f10', dot: '#303030', solid: '#111111', ink: ['#ecebe9', '#1d1d1d'], grey: ['#a9abad', '#232323'], blue: ['#7aa7f0', '#14233d'], green: ['#5fcf8f', '#102a1c'],
    amber: ['#f0b849', '#33270c'], red: ['#f58a80', '#3a1614'], violet: ['#b79df2', '#251a3f'] }
}
export const PAPER = { ink: '#ffffff', grey: '#e3e3e3', blue: '#c9dfff', green: '#c5edd3', amber: '#ffe791', red: '#ffcfca', violet: '#dfd1ff' }
const LINE = 1.3
const round = n => Math.round(n * 100) / 100

// ---------- geometry ----------
export const centre = o => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 })
export const turn = (x, y, deg) => {
  if (!deg) return { x, y }
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return { x: x * c - y * s, y: x * s + y * c }
}
/** A board point in the thing's own box, before its rotation. */
export function toLocal(o, x, y) {
  const c = centre(o), p = turn(x - c.x, y - c.y, -(o.r || 0))
  return { x: p.x + o.w / 2, y: p.y + o.h / 2 }
}
export const corners = o => {
  const c = centre(o)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = turn((a * o.w) / 2, (b * o.h) / 2, o.r || 0); return { x: c.x + p.x, y: c.y + p.y } })
}
export const union = list => list.length && ({ x: Math.min(...list.map(b => b.x)), y: Math.min(...list.map(b => b.y)),
  x2: Math.max(...list.map(b => b.x2)), y2: Math.max(...list.map(b => b.y2)) })
export const meets = (a, b) => a.x <= b.x2 && a.x2 >= b.x && a.y <= b.y2 && a.y2 >= b.y
const boxOf = points => ({ x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)), x2: Math.max(...points.map(p => p.x)), y2: Math.max(...points.map(p => p.y)) })
const boxes = new WeakMap()
/** The upright box around a thing. `map` finds the things a connector joins. */
export function bounds(o, map) {
  if (o.type === 'link') return route(o, map).box
  let b = boxes.get(o)
  if (!b) boxes.set(o, (b = o.r ? boxOf(corners(o)) : { x: o.x, y: o.y, x2: o.x + o.w, y2: o.y + o.h }))
  return b
}
const toSegment = (x, y, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy)
}
export const toLine = (x, y, points) => {
  let best = Infinity
  for (let i = 1; i < points.length; i++) best = Math.min(best, toSegment(x, y, points[i - 1], points[i]))
  return points.length === 1 ? Math.hypot(x - points[0].x, y - points[0].y) : best
}

// ---------- text ----------
let measure
const width = (text, size, weight = 400) => {
  measure ??= document.createElement('canvas').getContext('2d')
  measure.font = `${weight} ${size}px ${FONT}`
  return measure.measureText(text).width
}
/** Breaks text into lines no wider than `max`; a word that is too long is cut. */
export function wrap(text, size, max, weight) {
  const out = []
  for (const para of String(text).split('\n')) {
    let line = ''
    for (const word of para.split(/(?<=\s)/)) {
      if (!line || width((line + word).trimEnd(), size, weight) <= max) line += word
      else { out.push(line.trimEnd()); line = word }
      while (line.length > 1 && width(line.trimEnd(), size, weight) > max) {
        let n = line.length - 1
        while (n > 1 && width(line.slice(0, n), size, weight) > max) n = n > 40 ? Math.floor(n * 0.8) : n - 1
        out.push(line.slice(0, n))
        line = line.slice(n)
      }
    }
    out.push(line.trimEnd())
  }
  return out
}
/** Text in the middle of a box, made smaller when it would not fit. */
function fitted(text, size, w, h, weight) {
  let s = size, lines = wrap(text, s, w, weight)
  while (s > 6 && lines.length * s * LINE > h) { s = Math.max(6, s * 0.88); lines = wrap(text, s, w, weight) }
  return { s, lines }
}
/** A text thing is as large as its words, unless the person chose a width. */
export function sizeText(o) {
  const lines = wrap(o.t || ' ', o.s, o.fixed ? o.w : 640)
  return { ...o, w: o.fixed ? o.w : Math.max(20, Math.ceil(Math.max(...lines.map(l => width(l, o.s)))) + 2), h: Math.ceil(lines.length * o.s * LINE) }
}

// ---------- pen ----------
export const penPoints = o => {
  const kx = o.w / o.pw, ky = o.h / o.ph, out = []
  for (let i = 0; i < o.pts.length; i += 3) out.push({ x: o.pts[i] * kx, y: o.pts[i + 1] * ky, p: o.pts[i + 2] })
  return out
}
/** The outline of a stroke whose width follows the pressure, as one filled path. */
export function strokePath(points, sw) {
  const rad = p => (sw / 2) * (0.4 + 1.2 * p)
  const ring = ({ x, y, p }) => { const r = round(rad(p)); return `M${round(x - r)},${round(y)}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0Z` }
  if (points.length < 2) return points.length ? ring(points[0]) : ''
  const left = [], right = []
  let extra = '', last
  points.forEach((q, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len }, r = rad(q.p)
    // At a sharp corner the two sides cross; a round joint fills the gap.
    if (last && n.x * last.x + n.y * last.y < 0.5) extra += ring(q)
    last = n
    left.push([q.x + n.x * r, q.y + n.y * r])
    right.push([q.x - n.x * r, q.y - n.y * r])
  })
  const side = list => {
    let d = ''
    for (let i = 1; i < list.length - 1; i++) d += `Q${round(list[i][0])},${round(list[i][1])} ${round((list[i][0] + list[i + 1][0]) / 2)},${round((list[i][1] + list[i + 1][1]) / 2)}`
    return d + `L${round(list.at(-1)[0])},${round(list.at(-1)[1])}`
  }
  const cap = (r, to) => `A${round(r)},${round(r)} 0 0 0 ${round(to[0])},${round(to[1])}`
  right.reverse()
  return `M${round(left[0][0])},${round(left[0][1])}${side(left)}${cap(rad(points.at(-1).p), right[0])}${side(right)}${cap(rad(points[0].p), left[0])}Z${extra}`
}
/** A pen thing from board points [{x, y, p}]. */
export function penThing(points, extra) {
  const b = boxOf(points), w = Math.max(1, b.x2 - b.x), h = Math.max(1, b.y2 - b.y)
  return { id: uid(), type: 'pen', x: b.x, y: b.y, w, h, pw: w, ph: h, pts: points.flatMap(q => [round(q.x - b.x), round(q.y - b.y), round(q.p)]), ...extra }
}

// ---------- shapes ----------
const poly = (w, h, list) => 'M' + list.map(([x, y]) => `${round(x * w)},${round(y * h)}`).join('L') + 'Z'
const POLY = { diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], triangle: [[0.5, 0], [1, 1], [0, 1]], hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  star: Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 0.2 : 0.5; return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)] }) }
const box = (w, h, r) => { r = Math.min(r, w / 2, h / 2); return `M${r},0H${round(w - r)}Q${w},0 ${w},${r}V${round(h - r)}Q${w},${h} ${round(w - r)},${h}H${r}Q0,${h} 0,${round(h - r)}V${r}Q0,0 ${r},0Z` }
export function shapePath(k, w, h) {
  if (k === 'ellipse') return `M0,${h / 2}A${w / 2},${h / 2} 0 1 1 ${w},${h / 2}A${w / 2},${h / 2} 0 1 1 0,${h / 2}Z`
  return POLY[k] ? poly(w, h, POLY[k]) : box(w, h, k === 'round' ? Math.min(w, h) * 0.2 : 3)
}
// The part of the box that text may use: [left and right margin, top and bottom margin] as a share of the box.
const INNER = { ellipse: [0.15, 0.15], diamond: [0.25, 0.25], triangle: [0.25, 0.4], star: [0.3, 0.35], hexagon: [0.15, 0.05] }

// ---------- connectors ----------
/** Where a connector meets a thing: the middle of the side that faces the other end. */
function meet(o, to) {
  const c = centre(o), p = turn(to.x - c.x, to.y - c.y, -(o.r || 0))
  const wide = Math.abs(p.x) / (o.w || 1) > Math.abs(p.y) / (o.h || 1)
  const n = wide ? { x: Math.sign(p.x) || 1, y: 0 } : { x: 0, y: Math.sign(p.y) || 1 }
  const inset = o.k === 'triangle' && wide ? 0.25 : o.k === 'star' && wide ? 0.12 : 0
  const at = turn(n.x * (o.w * (0.5 - inset) + 4), n.y * (o.h / 2 + 4), o.r || 0), nn = turn(n.x, n.y, o.r || 0)
  return { x: c.x + at.x, y: c.y + at.y, nx: nn.x, ny: nn.y }
}
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const routes = new WeakMap()
/** A connector's path now: end points, a line of points for selecting it, its label's place and its box. */
export function route(l, map) {
  const A = l.a.id ? map.get(l.a.id) : null, B = l.b.id ? map.get(l.b.id) : null
  const old = routes.get(l)
  if (old && old.A === A && old.B === B) return old
  const ca = A ? centre(A) : l.a, cb = B ? centre(B) : l.b
  const from = A ? meet(A, cb) : { x: l.a.x, y: l.a.y }, to = B ? meet(B, ca) : { x: l.b.x, y: l.b.y }
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
  for (const [e, o] of [[from, to], [to, from]]) if (e.nx == null) { e.nx = (o.x - e.x) / len; e.ny = (o.y - e.y) / len }
  let d, points
  if (l.k === 'straight') { points = [from, to]; d = `M${round(from.x)},${round(from.y)}L${round(to.x)},${round(to.y)}` }
  else if (l.k === 'elbow') {
    const flat = e => Math.abs(e.nx) >= Math.abs(e.ny), m = mid(from, to)
    const turns = flat(from) && flat(to) ? [{ x: m.x, y: from.y }, { x: m.x, y: to.y }] : !flat(from) && !flat(to) ? [{ x: from.x, y: m.y }, { x: to.x, y: m.y }]
      : [flat(from) ? { x: to.x, y: from.y } : { x: from.x, y: to.y }]
    points = [from, ...turns, to]
    d = `M${round(from.x)},${round(from.y)}`
    for (let i = 1; i < points.length - 1; i++) {
      const [p, q, r] = [points[i - 1], points[i], points[i + 1]]
      const near = (e, s) => { const n = Math.hypot(e.x - q.x, e.y - q.y) || 1, k = Math.min(10, n / 2) / n; return `${s}${round(q.x + (e.x - q.x) * k)},${round(q.y + (e.y - q.y) * k)}` }
      d += near(p, 'L') + `Q${round(q.x)},${round(q.y)}` + near(r, ' ')
    }
    d += `L${round(to.x)},${round(to.y)}`
  } else {
    const k = Math.max(24, Math.min(180, len * 0.45))
    const c1 = { x: from.x + from.nx * k, y: from.y + from.ny * k }, c2 = { x: to.x + to.nx * k, y: to.y + to.ny * k }
    d = `M${round(from.x)},${round(from.y)}C${round(c1.x)},${round(c1.y)} ${round(c2.x)},${round(c2.y)} ${round(to.x)},${round(to.y)}`
    points = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
      return { x: w[0] * from.x + w[1] * c1.x + w[2] * c2.x + w[3] * to.x, y: w[0] * from.y + w[1] * c1.y + w[2] * c2.y + w[3] * to.y }
    })
  }
  const head = (tip, back) => {
    const a = Math.atan2(tip.y - back.y, tip.x - back.x), s = 7 + (l.sw || 2) * 2
    const leg = da => `${round(tip.x - s * Math.cos(a + da))},${round(tip.y - s * Math.sin(a + da))}`
    return `M${leg(0.5)}L${round(tip.x)},${round(tip.y)}L${leg(-0.5)}`
  }
  if (l.ends !== 'none') d += head(to, points.at(-2))
  if (l.ends === 'both') d += head(from, points[1])
  const at = points.length % 2 ? points[(points.length - 1) / 2] : mid(points[points.length / 2 - 1], points[points.length / 2])
  const text = l.t ? { s: l.s || 14, lines: wrap(l.t, l.s || 14, 180) } : null
  if (text) { text.w = Math.max(...text.lines.map(x => width(x, text.s))) + 12; text.h = text.lines.length * text.s * LINE + 4 }
  const b = boxOf(points), pad = 14 + (l.sw || 2) * 2
  const out = { A, B, d, points, from, to, at, text, box: union([{ x: b.x - pad, y: b.y - pad, x2: b.x2 + pad, y2: b.y2 + pad }, ...(text ? [{ x: at.x - text.w / 2, y: at.y - text.h / 2, x2: at.x + text.w / 2, y2: at.y + text.h / 2 }] : [])]) }
  routes.set(l, out)
  return out
}

// ---------- how each thing looks ----------
const column = (lines, s, x, top, color, align, weight) => lines.map((text, i) => ({ text, x, y: top + (i + 0.5) * s * LINE, s, color, align, weight }))
const middle = (o, text, size, color, [mx, my], weight) => {
  const f = fitted(text, size, Math.max(8, o.w * (1 - 2 * mx)), Math.max(8, o.h * (1 - 2 * my)), weight)
  return column(f.lines, f.s, o.w / 2, (o.h - f.lines.length * f.s * LINE) / 2 + (o.k === 'triangle' ? o.h * 0.16 : 0), color, 'center', weight)
}
const LOOK = {
  pen: (o, C) => ({ ops: [{ d: strokePath(penPoints(o), o.sw), fill: C[o.c][0], alpha: o.hl ? 0.35 : 1 }] }),
  shape: (o, C) => {
    const [line, soft] = C[o.c], solid = o.f === 'solid'
    return { ops: [{ d: shapePath(o.k, o.w, o.h), fill: solid ? line : o.f === 'none' ? null : soft, stroke: line, sw: o.sw }],
      text: o.t ? middle(o, o.t, o.s, solid ? C.solid : C.ink[0], INNER[o.k] || [Math.min(0.2, 10 / o.w), Math.min(0.2, 8 / o.h)]) : [] }
  },
  note: o => ({ ops: [{ d: box(o.w, o.h, 4), fill: PAPER[o.c], stroke: 'rgba(0,0,0,.14)', sw: 1 }], text: o.t ? middle(o, o.t, o.s, '#1b1b1b', [Math.min(0.2, 12 / o.w), Math.min(0.2, 12 / o.h)]) : [] }),
  text: (o, C) => ({ ops: [], text: column(wrap(o.t, o.s, o.fixed ? o.w : 640), o.s, 0, 0, C[o.c][0], 'left') }),
  image: (o, C) => ({ ops: [{ d: box(o.w, o.h, 2), fill: C.grey[1] }], src: o.src }),
  section: (o, C) => ({ ops: [{ d: box(o.w, o.h, 12), fill: C[o.c][1], stroke: C[o.c][0], sw: 1.5 }], text: o.t ? column(wrap(o.t, o.s, o.w - 32, 600).slice(0, 1), o.s, 16, 10, C[o.c][0], 'left', 600) : [] })
}
const looks = { light: new WeakMap(), dark: new WeakMap() }
/** What to draw for a thing: `ops` (paths), `text` (lines) and `src` (a picture), in its own box; a connector's are in board points. */
export function look(o, map, theme) {
  const C = THEMES[theme]
  if (o.type === 'link') {
    const r = route(o, map)
    r.look ||= {}
    return (r.look[theme] ||= { ops: [{ d: r.d, stroke: C[o.c][0], sw: o.sw }, ...(r.text ? [{ d: box(r.text.w, r.text.h, 4), fill: C.bg, at: { x: r.at.x - r.text.w / 2, y: r.at.y - r.text.h / 2 } }] : [])],
      text: r.text ? column(r.text.lines, r.text.s, r.at.x, r.at.y - (r.text.lines.length * r.text.s * LINE) / 2, C.ink[0], 'center') : [] })
  }
  let out = looks[theme].get(o)
  if (!out) looks[theme].set(o, (out = LOOK[o.type](o, C)))
  return out
}

/** Is (x, y) on the thing? `tol` is how far off still counts. */
export function hits(o, x, y, tol, map) {
  const b = bounds(o, map)
  if (x < b.x - tol || x > b.x2 + tol || y < b.y - tol || y > b.y2 + tol) return false
  if (o.type === 'link') {
    const r = route(o, map)
    return toLine(x, y, r.points) <= tol + o.sw || Boolean(r.text && Math.abs(x - r.at.x) < r.text.w / 2 && Math.abs(y - r.at.y) < r.text.h / 2)
  }
  const p = toLocal(o, x, y)
  if (p.x < -tol || p.y < -tol || p.x > o.w + tol || p.y > o.h + tol) return false
  if (o.type === 'pen') return toLine(p.x, p.y, penPoints(o)) <= tol + o.sw / 2
  const edge = Math.min(Math.abs(p.x), Math.abs(p.y), Math.abs(o.w - p.x), Math.abs(o.h - p.y)) <= tol + 4
  if (o.type === 'section') return edge || p.y < 40
  // A large empty outline is something people draw around other things: only its edge and its words count.
  return !(o.type === 'shape' && o.f === 'none' && !o.t && o.w > 220 && o.h > 220) || edge
}

/** Lines up a moving box with the boxes around it. Returns the correction and the guide lines to show. */
export function snap(b, others, tol, { x: doX = true, y: doY = true } = {}) {
  const find = (lo, hi, side) => {
    let best = tol, d = 0, at = null
    const mine = [b[lo], (b[lo] + b[hi]) / 2, b[hi]]
    for (const o of others) for (const v of [o[lo], (o[lo] + o[hi]) / 2, o[hi]]) for (const m of side || mine) {
      const gap = Math.abs(v - m)
      if (gap < best) { best = gap; d = v - m; at = { v, o } }
    }
    return { d, at }
  }
  const X = doX ? find('x', 'x2', doX.length && doX) : { d: 0 }, Y = doY ? find('y', 'y2', doY.length && doY) : { d: 0 }
  const guides = []
  if (X.at) guides.push([X.at.v, Math.min(b.y, X.at.o.y), X.at.v, Math.max(b.y2, X.at.o.y2)])
  if (Y.at) guides.push([Math.min(b.x, Y.at.o.x), Y.at.v, Math.max(b.x2, Y.at.o.x2), Y.at.v])
  return { dx: X.d, dy: Y.d, guides }
}

const first = (t, n = 80) => { const s = (t || '').trim().replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s }
/** A thing in words, for screen readers and the list of items. */
export function describe(o, map) {
  const own = first(o.t)
  if (o.type === 'link') {
    const end = e => { const x = e.id && map.get(e.id); return x ? first(x.t, 40) || describe(x, map) : words('open space') }
    return words('Connector from {0} to {1}', end(o.a), end(o.b)) + (own ? `: ${own}` : '')
  }
  const kind = words(o.type === 'shape' ? SHAPES[o.k] : { pen: 'Drawing', note: 'Sticky note', text: 'Text', image: 'Picture', section: 'Section' }[o.type])
  return own || o.name ? `${kind}: ${own || o.name}` : o.type === 'pen' || o.type === 'image' ? kind : words('{0}, empty', kind)
}
/** Top to bottom, then left to right, in rows. */
export const inOrder = (list, map) => {
  const at = new Map(list.map(o => [o, bounds(o, map)]))
  return [...list].sort((p, q) => { const a = at.get(p), b = at.get(q); return Math.round(a.y / 60) - Math.round(b.y / 60) || a.x - b.x })
}
