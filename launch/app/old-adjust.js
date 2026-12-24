// The adjustment layers a saved picture of the former Image Studio may hold (old-pictures.js). Every function reads an
// ImageData-like object and returns a new one.
const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v)
export const image = (width, height, data = new Uint8ClampedArray(width * height * 4)) => ({ width, height, data })
const copy = src => image(src.width, src.height, new Uint8ClampedArray(src.data))

/** Applies a per-channel lookup table (256 entries, or one per channel) to RGB. */
function lut(src, table) {
  const [r, g, b] = Array.isArray(table) ? table : [table, table, table]
  const out = copy(src)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r[d[i]]
    d[i + 1] = g[d[i + 1]]
    d[i + 2] = b[d[i + 2]]
  }
  return out
}
const table = fn => Uint8ClampedArray.from({ length: 256 }, (_, v) => clamp(Math.round(fn(v))))
const perPixel = (src, fn) => {
  const out = copy(src)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) fn(d, i)
  return out
}

// ---------- colour conversions ----------
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
export function hslToRgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = t => {
    t = (t + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255]
}
export const hex = ([r, g, b]) => '#' + [r, g, b].map(v => clamp(Math.round(v)).toString(16).padStart(2, '0')).join('')
export const rgb = h => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255] }
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b

function boxBlurH(s, t, w, h, r) {
  const n = r * 2 + 1
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0
      const row = y * w
      for (let x = -r; x <= r; x++) acc += s[(row + Math.min(w - 1, Math.max(0, x))) * 4 + c]
      for (let x = 0; x < w; x++) {
        t[(row + x) * 4 + c] = acc / n
        acc += s[(row + Math.min(w - 1, x + r + 1)) * 4 + c] - s[(row + Math.max(0, x - r)) * 4 + c]
      }
    }
  }
}
function boxBlurV(s, t, w, h, r) {
  const n = r * 2 + 1
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0
      for (let y = -r; y <= r; y++) acc += s[(Math.min(h - 1, Math.max(0, y)) * w + x) * 4 + c]
      for (let y = 0; y < h; y++) {
        t[(y * w + x) * 4 + c] = acc / n
        acc += s[(Math.min(h - 1, y + r + 1) * w + x) * 4 + c] - s[(Math.max(0, y - r) * w + x) * 4 + c]
      }
    }
  }
}
/** Gaussian blur approximated by three box blurs (fast at any radius). */
export function gaussian(src, radius) {
  const r = Math.max(0, Math.round(radius))
  if (!r) return copy(src)
  const { width: w, height: h } = src
  let a = new Float32Array(src.data)
  let b = new Float32Array(a.length)
  const boxes = (() => { // box sizes for 3 passes (Ivan Kutskir's method)
    const ideal = Math.sqrt((12 * r * r) / 3 + 1)
    let wl = Math.floor(ideal)
    if (wl % 2 === 0) wl--
    const m = Math.round((12 * r * r - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4))
    return [0, 1, 2].map(i => ((i < m ? wl : wl + 2) - 1) / 2)
  })()
  for (const br of boxes) {
    boxBlurH(a, b, w, h, br)
    boxBlurV(b, a, w, h, br)
  }
  return image(w, h, Uint8ClampedArray.from(a))
}
function box(src, radius) {
  const r = Math.max(0, Math.round(radius)), { width: w, height: h, data: s } = src
  if (!r) return copy(src)
  const sat = new Float64Array((w + 1) * (h + 1) * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
    const i = ((y + 1) * (w + 1) + x + 1) * 4 + c
    sat[i] = s[(y * w + x) * 4 + c] + sat[i - 4] + sat[i - (w + 1) * 4] - sat[i - (w + 2) * 4]
  }
  const out = copy(src), d = out.data
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    const n = (x1 - x0) * (y1 - y0)
    for (let c = 0; c < 4; c++) {
      const at = (yy, xx) => sat[(yy * (w + 1) + xx) * 4 + c]
      d[(y * w + x) * 4 + c] = (at(y1, x1) - at(y0, x1) - at(y1, x0) + at(y0, x0)) / n
    }
  }
  return out
}
/** Smooth value noise in 0..1 with octaves, for Clouds and Fibers. */
const hexRgb = h => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255] }

// ---------- remaining adjustments ----------
const LOOKS = {
  warm: [[1.08, 0, 0, 8], [0, 1.02, 0, 2], [0, 0, 0.9, -6]], cool: [[0.92, 0, 0, -6], [0, 1, 0, 0], [0, 0, 1.1, 10]],
  film: [[0.9, 0.08, 0, 14], [0.04, 0.88, 0.04, 12], [0, 0.1, 0.8, 18]], tealOrange: [[1.1, 0, -0.05, 4], [0, 1, 0, 0], [-0.1, 0.05, 1.05, 8]],
  bleach: [[0.75, 0.2, 0.05, 6], [0.2, 0.75, 0.05, 6], [0.2, 0.2, 0.6, 6]]
}
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function rgbFrom(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]
}

// ---------- menu entries: [key, label, fields], grouped like a desktop editor's Filter menu ----------
const EXTRA = {
  /** Stretches brightness so the darkest 0.5% is black and the brightest is white, keeping colour balance. */
  autoContrast: src => {
    const s = src.data, hist = new Uint32Array(256)
    let n = 0
    for (let i = 0; i < s.length; i += 4) if (s[i + 3]) { hist[Math.round(luma(s[i], s[i + 1], s[i + 2]))]++; n++ }
    let lo = 0, hi = 255, acc = 0
    while (lo < 255 && (acc += hist[lo]) < n * 0.005) lo++
    acc = 0
    while (hi > 0 && (acc += hist[hi]) < n * 0.005) hi--
    const k = hi > lo ? 255 / (hi - lo) : 1
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = clamp((d[i + c] - lo) * k) })
  },
  /** Indexed colour: every pixel snaps to the nearest of a 6x6x6 (web) palette, optionally dithered. */
  indexed: (src, { dither = true } = {}) => {
    const { width: w, data } = src, out = copy(src), d = out.data, err = new Float32Array(data.length)
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) {
      const v = d[i + c] + (dither ? err[i + c] : 0), q = Math.max(0, Math.min(5, Math.round(v / 51))) * 51, e = v - q
      d[i + c] = q
      if (!dither) continue
      const x = (i >> 2) % w
      if (x + 1 < w) err[i + 4 + c] += e * 7 / 16
      if (i + w * 4 < d.length) { if (x) err[i + w * 4 - 4 + c] += e * 3 / 16; err[i + w * 4 + c] += e * 5 / 16; if (x + 1 < w) err[i + w * 4 + 4 + c] += e / 16 }
    }
    return out
  },
  grayscale: src => perPixel(src, (d, i) => { const l = luma(d[i], d[i + 1], d[i + 2]); d[i] = d[i + 1] = d[i + 2] = l }),
  desaturate: src => perPixel(src, (d, i) => { const l = (Math.max(d[i], d[i + 1], d[i + 2]) + Math.min(d[i], d[i + 1], d[i + 2])) / 2; d[i] = d[i + 1] = d[i + 2] = l }),
  /** Histogram equalisation of brightness, applied as a shared tone curve. */
  equalize: src => {
    const s = src.data, hist = new Float64Array(256)
    for (let i = 0; i < s.length; i += 4) hist[Math.round(luma(s[i], s[i + 1], s[i + 2]))]++
    let acc = 0
    const n = s.length / 4, map = hist.map(v => (acc += v) / n * 255)
    return perPixel(src, (d, i) => { const l = luma(d[i], d[i + 1], d[i + 2]), k = l ? map[Math.round(l)] / l : 1; for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] * k) })
  },
  /** Each output channel is a percentage mix of the three input channels plus a constant. */
  channelMixer: (src, { rr = 100, rg = 0, rb = 0, gr = 0, gg = 100, gb = 0, br = 0, bg = 0, bb = 100, constant = 0, mono = false } = {}) => perPixel(src, (d, i) => {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], k = constant * 2.55
    const R = (r * rr + g * rg + b * rb) / 100 + k
    if (mono) { d[i] = d[i + 1] = d[i + 2] = clamp(R); return }
    d[i] = clamp(R); d[i + 1] = clamp((r * gr + g * gg + b * gb) / 100 + k); d[i + 2] = clamp((r * br + g * bg + b * bb) / 100 + k)
  }),
  /** Shifts cyan/magenta/yellow/black only in pixels of the chosen colour family (relative method). */
  selectiveColor: (src, { colors = 'reds', cyan = 0, magenta = 0, yellow = 0, black = 0 } = {}) => perPixel(src, (d, i) => {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], max = Math.max(r, g, b), min = Math.min(r, g, b), mid = r + g + b - max - min
    const weight = { reds: r === max ? max - mid : 0, greens: g === max ? max - mid : 0, blues: b === max ? max - mid : 0,
      cyans: r === min ? mid - min : 0, magentas: g === min ? mid - min : 0, yellows: b === min ? mid - min : 0,
      whites: Math.max(0, min * 2 - 255), neutrals: 255 - Math.abs(max - 127.5) - Math.abs(min - 127.5), blacks: Math.max(0, 255 - max * 2) }[colors] / 255
    if (!weight) return
    const adj = [cyan, magenta, yellow].map(v => (v + black) / 100)
    d[i] = clamp(r - adj[0] * weight * r); d[i + 1] = clamp(g - adj[1] * weight * g); d[i + 2] = clamp(b - adj[2] * weight * b)
  }),
  /** Recolours pixels whose hue is within `fuzziness` degrees of `fromHue`. */
  replaceColor: (src, { fromHue = 0, fuzziness = 30, hue = 120, saturation = 0, lightness = 0 } = {}) => perPixel(src, (d, i) => {
    const [h, s, l] = hsl(d[i], d[i + 1], d[i + 2]), diff = Math.abs(((h * 360 - fromHue + 540) % 360) - 180)
    if (diff > fuzziness || s < 0.08) return
    const k = 1 - diff / (fuzziness + 1), nh = (h * 360 + (hue - fromHue) * k + 360) % 360 / 360
    const [r, g, b] = rgbFrom(nh, Math.min(1, Math.max(0, s + saturation / 100 * k)), Math.min(1, Math.max(0, l + lightness / 200 * k)))
    d[i] = r; d[i + 1] = g; d[i + 2] = b
  }),
  colorLookup: (src, { look = 'warm' } = {}) => {
    const m = LOOKS[look] || LOOKS.warm
    return perPixel(src, (d, i) => { const v = [d[i], d[i + 1], d[i + 2]]; for (let c = 0; c < 3; c++) d[i + c] = clamp(m[c][0] * v[0] + m[c][1] * v[1] + m[c][2] * v[2] + m[c][3]) })
  },
  /** Local contrast (detail) plus a global tone push, like HDR toning. */
  hdrToning: (src, { detail = 60, exposure = 0, saturation = 20 } = {}) => {
    const blur = box(src, Math.max(4, Math.round(Math.min(src.width, src.height) / 30))), k = detail / 100, e = 2 ** (exposure / 2), sat = 1 + saturation / 100
    return perPixel(src, (d, i) => {
      for (let c = 0; c < 3; c++) d[i + c] = clamp((d[i + c] + (d[i + c] - blur.data[i + c]) * k * 1.5) * e)
      const l = luma(d[i], d[i + 1], d[i + 2])
      for (let c = 0; c < 3; c++) d[i + c] = clamp(l + (d[i + c] - l) * sat)
    })
  },
  /** Adjusts tone and colour toward a target colour's statistics (match colour to a swatch). */
  matchColor: (src, { target = '#d9a066', amount = 50 } = {}) => {
    const t = hexRgb(target), s = src.data, mean = [0, 0, 0], n = s.length / 4, k = amount / 100
    for (let i = 0; i < s.length; i += 4) for (let c = 0; c < 3; c++) mean[c] += s[i + c] / n
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + (t[c] - mean[c]) * k) })
  }
}
// ---------- adjustments ----------
export const ADJUST = {
  /** brightness -150..150, contrast -100..100 */
  brightnessContrast: (src, { brightness = 0, contrast = 0 } = {}) => {
    const c = Math.max(-99, Math.min(100, contrast))
    const f = (259 * (c * 2.55 + 255)) / (255 * (259 - c * 2.55))
    return lut(src, table(v => f * (v + brightness - 128) + 128))
  },
  /** input black/white 0..255, gamma 0.1..9.99, output black/white 0..255 */
  levels: (src, { inBlack = 0, inWhite = 255, gamma = 1, outBlack = 0, outWhite = 255 } = {}) => {
    const span = Math.max(1, inWhite - inBlack)
    return lut(src, table(v => outBlack + (outWhite - outBlack) * Math.pow(Math.max(0, Math.min(1, (v - inBlack) / span)), 1 / Math.max(0.01, gamma))))
  },
  /** points: [[in, out], ...] from 0..255, joined by straight lines (enough for a curve editor with a few points) */
  curves: (src, { points = [[0, 0], [255, 255]] } = {}) => {
    const p = [...points].map(([a, b]) => [clamp(a), clamp(b)]).sort((a, b) => a[0] - b[0])
    if (p[0][0] > 0) p.unshift([0, p[0][1]])
    if (p.at(-1)[0] < 255) p.push([255, p.at(-1)[1]])
    return lut(src, table(v => {
      const i = p.findIndex(([x]) => x >= v)
      if (i <= 0) return p[0][1]
      const [x0, y0] = p[i - 1]
      const [x1, y1] = p[i]
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (v - x0)) / (x1 - x0)
    }))
  },
  /** hue -180..180, saturation -100..100, lightness -100..100 */
  hueSaturation: (src, { hue = 0, saturation = 0, lightness = 0 } = {}) => perPixel(src, (d, i) => {
    let [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2])
    h = (h + hue / 360 + 1) % 1
    s = Math.max(0, Math.min(1, saturation >= 0 ? s + (1 - s) * (saturation / 100) * s : s * (1 + saturation / 100)))
    l = Math.max(0, Math.min(1, lightness >= 0 ? l + (1 - l) * (lightness / 100) : l * (1 + lightness / 100)))
    ;[d[i], d[i + 1], d[i + 2]] = hslToRgb(h, s, l)
  }),
  /** cyanRed, magentaGreen, yellowBlue -100..100, for tones 'shadows' | 'midtones' | 'highlights' */
  colorBalance: (src, { cyanRed = 0, magentaGreen = 0, yellowBlue = 0, tones = 'midtones' } = {}) => perPixel(src, (d, i) => {
    const l = luma(d[i], d[i + 1], d[i + 2]) / 255
    const w = tones === 'shadows' ? Math.max(0, 1 - l * 2) : tones === 'highlights' ? Math.max(0, l * 2 - 1) : 1 - Math.abs(l - 0.5) * 2
    d[i] = clamp(d[i] + cyanRed * 1.28 * w)
    d[i + 1] = clamp(d[i + 1] + magentaGreen * 1.28 * w)
    d[i + 2] = clamp(d[i + 2] + yellowBlue * 1.28 * w)
  }),
  /** vibrance -100..100: saturates the dull colours more than the vivid ones */
  vibrance: (src, { vibrance = 0 } = {}) => perPixel(src, (d, i) => {
    const max = Math.max(d[i], d[i + 1], d[i + 2])
    const avg = (d[i] + d[i + 1] + d[i + 2]) / 3
    const amt = ((Math.abs(max - avg) * 2) / 255) * (-vibrance / 100) * 3
    for (let c = 0; c < 3; c++) if (d[i + c] !== max) d[i + c] = clamp(d[i + c] + (max - d[i + c]) * amt)
  }),
  /** exposure -5..5 stops, offset -0.5..0.5, gamma 0.1..9.99 */
  exposure: (src, { exposure = 0, offset = 0, gamma = 1 } = {}) =>
    lut(src, table(v => 255 * Math.pow(Math.max(0, (v / 255) * Math.pow(2, exposure) + offset), 1 / Math.max(0.01, gamma)))),
  invert: src => lut(src, table(v => 255 - v)),
  blackWhite: src => perPixel(src, (d, i) => { d[i] = d[i + 1] = d[i + 2] = luma(d[i], d[i + 1], d[i + 2]) }),
  sepia: (src, { amount = 100 } = {}) => perPixel(src, (d, i) => {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]]
    const k = amount / 100
    d[i] = clamp(r + k * (r * 0.393 + g * 0.769 + b * 0.189 - r))
    d[i + 1] = clamp(g + k * (r * 0.349 + g * 0.686 + b * 0.168 - g))
    d[i + 2] = clamp(b + k * (r * 0.272 + g * 0.534 + b * 0.131 - b))
  }),
  threshold: (src, { level = 128 } = {}) => perPixel(src, (d, i) => { d[i] = d[i + 1] = d[i + 2] = luma(d[i], d[i + 1], d[i + 2]) >= level ? 255 : 0 }),
  posterize: (src, { levels = 4 } = {}) => {
    const n = Math.max(2, Math.min(255, Math.round(levels)))
    return lut(src, table(v => Math.round((Math.round((v / 255) * (n - 1)) / (n - 1)) * 255)))
  },
  /** shadows 0..100 lifts the dark tones, highlights 0..100 recovers the bright ones */
  shadowsHighlights: (src, { shadows = 35, highlights = 0 } = {}) => perPixel(src, (d, i) => {
    const l = luma(d[i], d[i + 1], d[i + 2]) / 255
    const lift = (shadows / 100) * (1 - l) ** 2 * 160 - (highlights / 100) * l ** 2 * 160
    for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + lift)
  }),
  /** Maps dark to `from` and light to `to` (hex colours) */
  gradientMap: (src, { from = '#000000', to = '#ffffff' } = {}) => {
    const a = rgb(from)
    const b = rgb(to)
    return perPixel(src, (d, i) => {
      const t = luma(d[i], d[i + 1], d[i + 2]) / 255
      for (let c = 0; c < 3; c++) d[i + c] = a[c] + (b[c] - a[c]) * t
    })
  },
  /** A coloured lens filter: color hex, density 0..100, keeping brightness */
  photoFilter: (src, { color = '#ec8a00', density = 25 } = {}) => {
    const f = rgb(color)
    const k = density / 100
    return perPixel(src, (d, i) => {
      const l = luma(d[i], d[i + 1], d[i + 2])
      const tinted = [0, 1, 2].map(c => d[i + c] * (1 - k) + ((d[i + c] * f[c]) / 255) * k)
      const nl = luma(...tinted) || 1
      for (let c = 0; c < 3; c++) d[i + c] = clamp((tinted[c] * l) / nl)
    })
  },
  /** Stretches each channel so its darkest 0.5% becomes black and its brightest white (Auto Tone). */
  autoTone: src => {
    const tables = [0, 1, 2].map(c => {
      const hist = new Uint32Array(256)
      let count = 0
      for (let i = 0; i < src.data.length; i += 4) if (src.data[i + 3]) { hist[src.data[i + c]]++; count++ }
      const cut = count * 0.005
      let lo = 0
      let hi = 255
      for (let s = 0; lo < 255 && (s += hist[lo]) <= cut; lo++);
      for (let s = 0; hi > 0 && (s += hist[hi]) <= cut; hi--);
      return hi <= lo ? table(v => v) : table(v => ((v - lo) * 255) / (hi - lo))
    })
    return lut(src, tables)
  }
}

Object.assign(ADJUST, EXTRA)
