// A rough drawing becomes a clean shape, on this device: the stroke is laid over each shape in the same box, and the one it
// lies closest to wins. A straight stroke becomes a line, and a connector when it ends on things.
import { penPoints, toLine, turn, uid } from './board-core.js'

const box = pts => { const x = pts.map(p => p.x), y = pts.map(p => p.y); return { x: Math.min(...x), y: Math.min(...y), x2: Math.max(...x), y2: Math.max(...y) } }
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const long = pts => pts.reduce((n, p, i) => n + (i ? gap(p, pts[i - 1]) : 0), 0)
/** The same line as `n` points with equal steps, so a slow hand counts no more than a quick one. */
function even(pts, n) {
  const step = long(pts) / (n - 1), out = [pts[0]]
  let left = step
  for (let i = 1, a = pts[0]; i < pts.length; i++) {
    let d = gap(a, pts[i])
    while (d >= left && out.length < n - 1) { a = { x: a.x + ((pts[i].x - a.x) * left) / d, y: a.y + ((pts[i].y - a.y) * left) / d }; out.push(a); d = gap(a, pts[i]); left = step }
    left -= d
    a = pts[i]
  }
  while (out.length < n) out.push(pts.at(-1))
  return out
}
const OUTLINES = {
  rect: [[0, 0], [1, 0], [1, 1], [0, 1]], diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], triangle: [[0.5, 0], [1, 1], [0, 1]],
  ellipse: Array.from({ length: 40 }, (_, i) => [0.5 + 0.5 * Math.cos((i * Math.PI) / 20), 0.5 + 0.5 * Math.sin((i * Math.PI) / 20)])
}
/** What a stroke [{x, y}] was meant to be: { line, a, b, arrow }, { k, x, y, w, h }, or null when it is just a drawing. */
export function recognise(pts) {
  if (pts.length < 3) return null
  const b = box(pts), w = b.x2 - b.x, h = b.y2 - b.y, size = Math.hypot(w, h), len = long(pts)
  if (size < 20) return null
  const from = pts[0], to = pts.at(-1)
  const straight = list => { const a = list[0], z = list.at(-1), n = gap(a, z); return n > 20 && long(list) < n * 1.2 && list.every(p => toLine(p.x, p.y, [a, z]) < Math.max(6, n * 0.07)) }
  if (straight(pts)) return { line: true, a: from, b: to }
  // An arrow in one stroke: a straight line, then a short head that turns back.
  const far = Math.max(...pts.map(p => gap(p, from)))
  let tip = pts.findIndex(p => gap(p, from) > far * 0.92)
  while (tip + 1 < pts.length && gap(pts[tip + 1], from) >= gap(pts[tip], from)) tip++
  const head = pts.slice(tip)
  if (tip > 2 && head.length > 2 && straight(pts.slice(0, tip + 1)) && long(head) < gap(from, pts[tip]) * 1.8 && Math.max(...head.map(p => gap(p, pts[tip]))) < gap(from, pts[tip]) * 0.5) return { line: true, arrow: true, a: from, b: pts[tip] }
  if (gap(from, to) > size * 0.25 || len < size * 1.6 || len > size * 4.2 || Math.min(w, h) < 12) return null
  // Hands draw a little askew: the stroke is also tried turned by a few degrees.
  let best = null
  for (const tilt of [0, -4, 4, -8, 8]) best = fit(even([...pts, from], 72).map(p => { const q = turn(p.x - b.x - w / 2, p.y - b.y - h / 2, tilt); return { x: q.x + b.x + w / 2, y: q.y + b.y + h / 2 } }), Math.abs(tilt) / 4000, best)
  if (best.off > 0.035) return null
  // Nearly as wide as high was meant to be a square or a circle.
  const same = Math.abs(w - h) < Math.max(w, h) * 0.15, W = same ? (w + h) / 2 : w, H = same ? W : h
  return { k: best.k, x: b.x + (w - W) / 2, y: b.y + (h - H) / 2, w: W, h: H }
}
/** The shape a closed line lies closest to; `best` is what was found before. */
function fit(mine, handicap, best) {
  const b = box(mine), w = b.x2 - b.x, h = b.y2 - b.y, size = Math.hypot(w, h)
  for (const [k, list] of Object.entries(OUTLINES)) {
    const edge = [...list, list[0]].map(([x, y]) => ({ x: b.x + x * w, y: b.y + y * h })), its = even(edge, 72)
    const off = (its.reduce((n, p) => n + toLine(p.x, p.y, mine), 0) + mine.reduce((n, p) => n + toLine(p.x, p.y, edge), 0)) / 144 / size + handicap
    if (!best || off < best.off) best = { k, off }
  }
  return best
}

/** The clean thing for a stroke in board points, or null. `near(p)` finds a thing a line may hold on to. */
export function cleaned(pts, look, near) {
  const r = recognise(pts)
  if (!r) return null
  if (!r.line) return { id: uid(), type: 'shape', k: r.k, c: look.c, f: 'none', sw: look.sw > 8 ? 4 : look.sw, s: 18, t: '', x: r.x, y: r.y, w: r.w, h: r.h }
  let { a, b } = r
  if (Math.abs(b.y - a.y) < Math.abs(b.x - a.x) * 0.08) { const y = (a.y + b.y) / 2; a = { x: a.x, y }; b = { x: b.x, y } }
  else if (Math.abs(b.x - a.x) < Math.abs(b.y - a.y) * 0.08) { const x = (a.x + b.x) / 2; a = { x, y: a.y }; b = { x, y: b.y } }
  const A = near(a), B = near(b), hold = (p, o) => (o ? { id: o.id, x: p.x, y: p.y } : { x: p.x, y: p.y })
  if (A && A === B) return null // a mark on one thing
  return { id: uid(), type: 'link', k: 'straight', c: look.c, sw: look.sw > 8 ? 4 : look.sw, ends: r.arrow || (A && B) ? 'end' : 'none', a: hold(a, A), b: hold(b, B) }
}
/** The points of a pen thing on the board, its size and turn included. */
export const onBoard = o => penPoints(o).map(p => { const q = turn(p.x - o.w / 2, p.y - o.h / 2, o.r || 0); return { x: o.x + o.w / 2 + q.x, y: o.y + o.h / 2 + q.y } })
/** Several strokes as one, each joined at its nearest end. */
export function joined(list) {
  let [line, ...rest] = list
  while (rest.length) {
    const end = line.at(-1)
    let best = 0, back = false, d = Infinity
    rest.forEach((p, i) => { for (const [q, r] of [[p[0], false], [p.at(-1), true]]) if (gap(end, q) < d) { d = gap(end, q); best = i; back = r } })
    const [next] = rest.splice(best, 1)
    line = [...line, ...(back ? [...next].reverse() : next)]
  }
  return line
}
