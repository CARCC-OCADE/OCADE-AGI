// Line drawing: a pen draws the thing while you watch. Every line knows when it begins.
import rough from 'rough'
import { during, ease, write } from 'kit'
const canvas = document.getElementById('stage'), ctx = canvas.getContext('2d'), pen = rough.canvas(canvas)
const U = Math.min(W, H) / 100, cx = W / 2, cy = H * (H > W * 0.9 ? 0.56 : 0.58)
const at = points => points.map(([x, y]) => [cx + x * U, cy + y * U])
// A bicycle: circles for the wheels, then the frame, then the small things. [points, or a circle, start]
const ARCS = Array.from({ length: 41 }, (_, i) => [Math.cos((i / 40) * 6.283 - 1.57), Math.sin((i / 40) * 6.283 - 1.57)])
const wheel = x => ARCS.map(([a, b]) => [x + a * 14, 14 + b * 14])
const LINES = [[wheel(-24), 0.2], [wheel(24), 0.6], [[[-24, 14], [-10, -10], [15, -10], [-2, 14], [-24, 14]], 1.3], [[[-2, 14], [-12, -15]], 1.9], [[[24, 14], [13, -17], [6, -19]], 2.2], [[[-18, -15], [-7, -15]], 2.5]]
/** The first part `p` of a line, as points. */
function begin(points, p) {
  const long = points.slice(1).map((b, i) => Math.hypot(b[0] - points[i][0], b[1] - points[i][1])), out = [points[0]]
  let left = long.reduce((a, b) => a + b, 0) * p
  for (const [i, l] of long.entries()) { if (left <= 0) break; const f = Math.min(1, left / l), [a, b] = [points[i], points[i + 1]]; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); left -= l }
  return out
}
window.DUR = 6
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, W, H)
  const seed = 1 + (Math.floor(t * 5) % 3) // the lines tremble a little
  if (t > 3) { ctx.globalAlpha = during(t, 3, 0.8) * 0.9; pen.circle(cx, cy - 2 * U, 62 * U, { seed: 4, stroke: 'none', fill: '#ffd166', fillStyle: 'hachure', hachureGap: 2.2 * U, fillWeight: 0.7 * U }); ctx.globalAlpha = 1 }
  for (const [points, from] of LINES) {
    const p = during(t, from, 0.9, ease.both)
    if (p > 0.01) pen.linearPath(at(begin(points, p)), { seed, stroke: '#22303c', strokeWidth: 0.9 * U, roughness: 1.3 })
  }
  ctx.globalAlpha = during(t, 3.2, 0.7)
  write(ctx, 'Two wheels are enough', { x: 8 * U, y: 6 * U, w: W - 16 * U, h: 16 * U, size: 11 * U, font: 'Caveat', color: '#22303c', align: 'center', middle: true })
}
