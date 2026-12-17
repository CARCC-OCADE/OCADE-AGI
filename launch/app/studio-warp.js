// Distort, Perspective and Warp for a layer, as pure pixel remaps (inverse mapping with bilinear sampling), and
// pen paths: anchor points with Bézier handles that become a Path2D for selections, fills and strokes.

function sample(s, w, h, x, y, out, o) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) { out[o + 3] = 0; return }
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4
  for (let k = 0; k < 4; k++) out[o + k] = (s[a + k] * (1 - fx) + s[b + k] * fx) * (1 - fy) + (s[c + k] * (1 - fx) + s[d + k] * fx) * fy
}
function remap(src, fn) {
  const { width: w, height: h, data: s } = src, data = new Uint8ClampedArray(s.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = fn(x, y)
    if (p) sample(s, w, h, p[0], p[1], data, (y * w + x) * 4)
  }
  return { width: w, height: h, data }
}

/** The 3x3 homography taking the unit square's corners to quad [[x,y] x4: top-left, top-right, bottom-right, bottom-left]. */
function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (sx * dy2 - dx2 * sy) / den, hh = (dx1 * sy - sx * dy1) / den
  return [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh, 1]
}
function invert3([a, b, c, d, e, f, g, h, i]) {
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1e-9
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det]
}
/** Maps the whole layer onto the quad `corners` (Distort / Perspective). */
export function perspective(src, corners) {
  const { width: w, height: h } = src, m = invert3(squareToQuad(corners))
  return remap(src, (x, y) => {
    const z = m[6] * x + m[7] * y + m[8], u = (m[0] * x + m[1] * y + m[2]) / z, v = (m[3] * x + m[4] * y + m[5]) / z
    return u < 0 || v < 0 || u > 1 || v > 1 ? null : [u * (w - 1), v * (h - 1)]
  })
}

/** Warp presets with a bend from -100 to 100, like a desktop editor's Warp menu. */
export const WARPS = {
  arc: (u, v, b) => [u, v - b * 0.25 * (1 - (2 * u - 1) ** 2)],
  arch: (u, v, b) => [u, v - b * 0.25 * (1 - (2 * u - 1) ** 2) * (1 - v * 0.5)],
  bulge: (u, v, b) => { const dx = u - 0.5, dy = v - 0.5, r = Math.hypot(dx, dy) * 2, k = 1 - b * 0.4 * Math.max(0, 1 - r * r); return [0.5 + dx * k, 0.5 + dy * k] },
  flag: (u, v, b) => [u, v + b * 0.1 * Math.sin(u * Math.PI * 2)],
  wave: (u, v, b) => [u + b * 0.05 * Math.sin(v * Math.PI * 4), v + b * 0.08 * Math.sin(u * Math.PI * 3)],
  fish: (u, v, b) => [u, 0.5 + (v - 0.5) * (1 + b * 0.4 * Math.sin(u * Math.PI))],
  rise: (u, v, b) => [u, v - b * 0.2 * (u - 0.5)],
  squeeze: (u, v, b) => [0.5 + (u - 0.5) * (1 + b * 0.4 * (1 - Math.abs(2 * v - 1))), v],
  twist: (u, v, b) => { const dx = u - 0.5, dy = v - 0.5, r = Math.hypot(dx, dy), a = b * 1.5 * Math.max(0, 0.7 - r); return [0.5 + dx * Math.cos(a) - dy * Math.sin(a), 0.5 + dx * Math.sin(a) + dy * Math.cos(a)] }
}
export function warp(src, style, bend) {
  const { width: w, height: h } = src, fn = WARPS[style] || WARPS.arc, b = bend / 100
  return remap(src, (x, y) => { const [u, v] = fn(x / (w - 1 || 1), y / (h - 1 || 1), b); return [u * (w - 1), v * (h - 1)] })
}

/** A pen path: [{ x, y, h: [hx, hy] | null }] anchors with an outgoing handle; the incoming one mirrors it. */
export function pathShape(points, closed) {
  const p = new Path2D()
  if (!points.length) return p
  p.moveTo(points[0].x, points[0].y)
  const seg = (a, b) => {
    const c1 = a.h ? a.h : [a.x, a.y], c2 = b.h ? [2 * b.x - b.h[0], 2 * b.y - b.h[1]] : [b.x, b.y]
    p.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], b.x, b.y)
  }
  for (let i = 1; i < points.length; i++) seg(points[i - 1], points[i])
  if (closed && points.length > 2) { seg(points[points.length - 1], points[0]); p.closePath() }
  return p
}
