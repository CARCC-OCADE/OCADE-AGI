// Our own helpers for scenes, as the library "kit": motion that depends on the time alone, and text that fits. Own code,
// because the animation library we use on the landing page may not be used in tools that make animations for people.
export const clamp = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v))
export const mix = (a, b, p) => a + (b - a) * p
export const ease = {
  line: p => p,
  in: p => p * p * p,
  out: p => 1 - (1 - p) ** 3,
  both: p => (p < 0.5 ? 4 * p * p * p : 1 - (2 - 2 * p) ** 3 / 2),
  /** A little too far, then back. */
  over: p => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
  bounce: p => (p < 1 / 2.75 ? 7.5625 * p * p : p < 2 / 2.75 ? 7.5625 * (p - 1.5 / 2.75) ** 2 + 0.75 : p < 2.5 / 2.75 ? 7.5625 * (p - 2.25 / 2.75) ** 2 + 0.9375 : 7.5625 * (p - 2.625 / 2.75) ** 2 + 0.984375)
}
/** How far something is that begins at `from` and takes `long` seconds: 0 before, 1 after. */
export const during = (t, from, long, curve = ease.out) => { const p = clamp((t - from) / long); return p === 0 || p === 1 ? p : curve(p) }
/** In and out again: 1 between `from` and `to`, with soft edges of `soft` seconds. */
export const shown = (t, from, to, soft = 0.4) => Math.min(during(t, from, soft), 1 - during(t, to - soft, soft, ease.in))
/** The value at `t` between points [[time, value], …]. */
export function path(t, points, curve = ease.both) {
  const i = points.findIndex(p => p[0] > t)
  if (i === 0) return points[0][1]
  if (i < 0) return points.at(-1)[1]
  const [a, b] = [points[i - 1], points[i]]
  return mix(a[1], b[1], curve((t - a[0]) / (b[0] - a[0])))
}
/** A fixed random number from 0 to 1 for each `n`. */
export const chance = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

/** Breaks a text into lines at most `wide` px long, for the font that is set on ctx. Works for scripts without spaces too. */
export function lines(ctx, text, wide) {
  const out = []
  for (const part of String(text).split('\n')) {
    let row = ''
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(part)) {
      if (row.trim() && ctx.measureText(row + segment).width > wide && segment.trim()) { out.push(row.trimEnd()); row = '' }
      row += segment
    }
    out.push(row.trimEnd())
  }
  return out
}
/** Writes a text into a box: it breaks lines and gets smaller until it fits. Returns { size, height, lines }.
 * box: { x, y, w, h, size, font, weight, color, align: 'left'|'center'|'right', middle: true, lead } with x, y at the top left. */
export function write(ctx, text, { x, y, w, h = Infinity, size, font = 'Inter', weight = 500, color = '#111111', align = 'left', middle = false, lead = 1.2 }) {
  let rows, s = size
  for (;; s *= 0.94) {
    ctx.font = `${weight} ${s}px "${font}", "Noto Sans", sans-serif`
    rows = lines(ctx, text, w)
    if (s < 8 || (rows.length * s * lead <= h && rows.every(r => ctx.measureText(r).width <= w))) break
  }
  const height = rows.length * s * lead, top = y + (middle && h < Infinity ? (h - height) / 2 : 0)
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  rows.forEach((r, i) => ctx.fillText(r, align === 'center' ? x + w / 2 : align === 'right' ? x + w : x, top + (i + 0.5) * s * lead + s * 0.36))
  return { size: s, height, lines: rows }
}
/** A plain note for window.SOUND. */
export function note(ac, to, { hz = 440, at = 0, long = 0.5, loud = 0.2, wave = 'sine' }) {
  const o = ac.createOscillator(), g = ac.createGain()
  o.type = wave
  o.frequency.value = hz
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(loud, at + Math.min(0.02, long / 4))
  g.gain.exponentialRampToValueAtTime(0.0008, at + long)
  o.connect(g).connect(to)
  o.start(at)
  o.stop(at + long)
}
