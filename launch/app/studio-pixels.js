// Image Studio pixel operations. Every function here is pure: it reads an ImageData-like object
// ({ width, height, data: Uint8ClampedArray }) and returns a new one, so adjustments preview without touching the
// layer, and the same code runs for the menus, the AI tool script and the tests. Alpha is kept as it is.
import { EXTRA_FILTER, EXTRA_ADJUST } from './studio-filters.js'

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

// ---------- filters ----------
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
function convolve(src, kernel, { bias = 0, grey = false } = {}) {
  const { width: w, height: h, data: s } = src
  const out = copy(src)
  const d = out.data
  const k = Math.sqrt(kernel.length) | 0
  const half = k >> 1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0
      for (let ky = 0; ky < k; ky++) {
        const sy = Math.min(h - 1, Math.max(0, y + ky - half))
        for (let kx = 0; kx < k; kx++) {
          const sx = Math.min(w - 1, Math.max(0, x + kx - half))
          const o = (sy * w + sx) * 4
          const f = kernel[ky * k + kx]
          r += s[o] * f; g += s[o + 1] * f; b += s[o + 2] * f
        }
      }
      const o = (y * w + x) * 4
      if (grey) d[o] = d[o + 1] = d[o + 2] = clamp(luma(r, g, b) + bias)
      else { d[o] = clamp(r + bias); d[o + 1] = clamp(g + bias); d[o + 2] = clamp(b + bias) }
    }
  }
  return out
}
/** A seeded random generator, so "Add noise" gives the same picture for the same seed (repeatable, testable). */
export function random(seed = 1) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const FILTER = {
  gaussianBlur: (src, { radius = 4 } = {}) => gaussian(src, radius),
  /** angle in degrees, distance in pixels */
  motionBlur: (src, { angle = 0, distance = 12 } = {}) => {
    const { width: w, height: h, data: s } = src
    const out = copy(src)
    const d = out.data
    const n = Math.max(1, Math.round(distance))
    const dx = Math.cos((angle * Math.PI) / 180)
    const dy = Math.sin((angle * Math.PI) / 180)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0
        for (let i = -n; i <= n; i++) {
          const sx = Math.min(w - 1, Math.max(0, Math.round(x + dx * i)))
          const sy = Math.min(h - 1, Math.max(0, Math.round(y + dy * i)))
          const o = (sy * w + sx) * 4
          r += s[o]; g += s[o + 1]; b += s[o + 2]; a += s[o + 3]
        }
        const o = (y * w + x) * 4
        const m = 2 * n + 1
        d[o] = r / m; d[o + 1] = g / m; d[o + 2] = b / m; d[o + 3] = a / m
      }
    }
    return out
  },
  /** Unsharp mask: amount 0..500 (%), radius in pixels */
  sharpen: (src, { amount = 100, radius = 1 } = {}) => {
    const blur = gaussian(src, radius)
    const k = amount / 100
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + k * (d[i + c] - blur.data[i + c])) })
  },
  /** amount 0..100 (%), mono true for grey noise */
  noise: (src, { amount = 20, mono = true, seed = 1 } = {}) => {
    const rnd = random(seed)
    const k = (amount / 100) * 255
    return perPixel(src, (d, i) => {
      const n = (rnd() - 0.5) * k
      for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + (mono ? n : (rnd() - 0.5) * k))
    })
  },
  /** cell size in pixels */
  pixelate: (src, { size = 12 } = {}) => {
    const { width: w, height: h, data: s } = src
    const out = copy(src)
    const d = out.data
    const n = Math.max(1, Math.round(size))
    for (let by = 0; by < h; by += n) {
      for (let bx = 0; bx < w; bx += n) {
        const acc = [0, 0, 0, 0]
        let count = 0
        for (let y = by; y < Math.min(h, by + n); y++) for (let x = bx; x < Math.min(w, bx + n); x++) {
          const o = (y * w + x) * 4
          for (let c = 0; c < 4; c++) acc[c] += s[o + c]
          count++
        }
        for (let y = by; y < Math.min(h, by + n); y++) for (let x = bx; x < Math.min(w, bx + n); x++) {
          const o = (y * w + x) * 4
          for (let c = 0; c < 4; c++) d[o + c] = acc[c] / count
        }
      }
    }
    return out
  },
  emboss: src => convolve(src, [-2, -1, 0, -1, 1, 1, 0, 1, 2], { bias: 128, grey: true }),
  /** Photoshop's Find Edges: dark lines on white */
  findEdges: src => {
    const gx = convolve(src, [-1, 0, 1, -2, 0, 2, -1, 0, 1], { bias: 0 })
    const gy = convolve(src, [-1, -2, -1, 0, 0, 0, 1, 2, 1], { bias: 0 })
    const nx = convolve(src, [1, 0, -1, 2, 0, -2, 1, 0, -1], { bias: 0 })
    const ny = convolve(src, [1, 2, 1, 0, 0, 0, -1, -2, -1], { bias: 0 })
    return perPixel(src, (d, i) => {
      for (let c = 0; c < 3; c++) d[i + c] = clamp(255 - Math.hypot(Math.max(gx.data[i + c], nx.data[i + c]), Math.max(gy.data[i + c], ny.data[i + c])))
    })
  },
  /** Keeps only detail finer than the radius, on mid grey (for sharpening with Overlay) */
  highPass: (src, { radius = 4 } = {}) => {
    const blur = gaussian(src, radius)
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] - blur.data[i + c] + 128) })
  },
  /** Reduce noise: the median of each pixel's neighbourhood (radius 1..3) */
  median: (src, { radius = 1 } = {}) => {
    const { width: w, height: h, data: s } = src
    const r = Math.max(1, Math.min(3, Math.round(radius)))
    const out = copy(src)
    const d = out.data
    const win = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        win.length = 0
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) win.push(s[(Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))) * 4 + c])
        win.sort((a, b) => a - b)
        d[o + c] = win[win.length >> 1]
      }
    }
    return out
  },
  /** Twirl: rotates the middle of the picture by `angle` degrees, less towards the edge */
  twirl: (src, { angle = 90 } = {}) => {
    const { width: w, height: h, data: s } = src
    const out = copy(src)
    const d = out.data
    const cx = w / 2
    const cy = h / 2
    const R = Math.min(cx, cy)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x - cx
      const dy = y - cy
      const r = Math.hypot(dx, dy)
      if (r >= R) continue
      const a = Math.atan2(dy, dx) - ((angle * Math.PI) / 180) * (1 - r / R)
      const sx = Math.min(w - 1, Math.max(0, Math.round(cx + r * Math.cos(a))))
      const sy = Math.min(h - 1, Math.max(0, Math.round(cy + r * Math.sin(a))))
      const o = (y * w + x) * 4
      const so = (sy * w + sx) * 4
      for (let c = 0; c < 4; c++) d[o + c] = s[so + c]
    }
    return out
  },
  /** amount 0..100 darkens the corners; size 0..100 is how far in the darkening reaches */
  vignette: (src, { amount = 50, size = 50 } = {}) => {
    const { width: w, height: h } = src
    const cx = w / 2
    const cy = h / 2
    const max = Math.hypot(cx, cy)
    const start = 1 - size / 100
    return perPixel(src, (d, i) => {
      const p = i / 4
      const t = Math.hypot((p % w) - cx, Math.floor(p / w) - cy) / max
      const f = 1 - (amount / 100) * Math.max(0, Math.min(1, (t - start) / Math.max(0.001, 1 - start))) ** 2
      d[i] *= f; d[i + 1] *= f; d[i + 2] *= f
    })
  }
}

/**
 * Fills the masked pixels (0..255) from their surroundings, like Content-Aware Fill and the Spot Healing Brush:
 * normalized convolution at growing radii, so each hole pixel takes the nearest known colours, smoothly blended.
 */
export function inpaint(src, mask) {
  const { width: w, height: h } = src
  const n = w * h
  const out = copy(src)
  const known = image(w, h)
  for (let p = 0; p < n; p++) {
    const k = 1 - mask[p] / 255
    const i = p * 4
    for (let c = 0; c < 3; c++) known.data[i + c] = src.data[i + c] * k
    known.data[i + 3] = 255 * k
  }
  const filled = new Uint8Array(n)
  for (let r = 2; r <= Math.max(w, h); r *= 2) {
    const b = gaussian(known, r)
    let left = 0
    for (let p = 0; p < n; p++) {
      if (!mask[p] || filled[p]) continue
      const i = p * 4
      const a = b.data[i + 3]
      if (a < 8) { left++; continue }
      const m = mask[p] / 255
      for (let c = 0; c < 3; c++) out.data[i + c] = src.data[i + c] * (1 - m) + Math.min(255, (b.data[i + c] * 255) / a) * m
      out.data[i + 3] = Math.max(src.data[i + 3], 255 * m)
      filled[p] = 1
    }
    if (!left) break
  }
  return out
}

/** Brightness histogram (256 bins) of the pixels inside the mask (or all), for the Levels dialog. */
export function histogram(src, mask) {
  const bins = new Uint32Array(256)
  const d = src.data
  for (let p = 0; p < src.width * src.height; p++) {
    const i = p * 4
    if (!d[i + 3] || (mask && mask[p] < 128)) continue
    bins[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++
  }
  return bins
}
/** Keeps `result` only in one channel (0 red, 1 green, 2 blue); the others come from `base`. */
export function onlyChannel(base, result, c) {
  const out = copy(base)
  for (let i = c; i < out.data.length; i += 4) out.data[i] = result.data[i]
  return out
}

/** Mixes `result` into `base` by a 0..255 mask (the selection): outside the selection nothing changes. */
export function within(base, result, mask) {
  if (!mask) return result
  const out = copy(base)
  const d = out.data
  for (let p = 0; p < mask.length; p++) {
    const m = mask[p] / 255
    if (!m) continue
    const i = p * 4
    for (let c = 0; c < 4; c++) d[i + c] = base.data[i + c] + (result.data[i + c] - base.data[i + c]) * m
  }
  return out
}

/** Pixels like the one at (x, y) within `tolerance` (0..255): the magic wand and the paint bucket. Returns a mask. */
export function similar(src, x, y, tolerance = 32, contiguous = true) {
  const { width: w, height: h, data: s } = src
  const mask = new Uint8Array(w * h)
  x = Math.floor(x); y = Math.floor(y)
  if (x < 0 || y < 0 || x >= w || y >= h) return mask
  const o = (y * w + x) * 4
  const [r, g, b, a] = [s[o], s[o + 1], s[o + 2], s[o + 3]]
  const near = p => {
    const i = p * 4
    return Math.max(Math.abs(s[i] - r), Math.abs(s[i + 1] - g), Math.abs(s[i + 2] - b), Math.abs(s[i + 3] - a)) <= tolerance
  }
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (near(p)) mask[p] = 255
    return mask
  }
  const stack = [y * w + x]
  mask[y * w + x] = 255
  while (stack.length) {
    const p = stack.pop()
    const px = p % w
    for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q < 0 || q >= w * h || mask[q] || !near(q)) continue
      mask[q] = 255
      stack.push(q)
    }
  }
  return mask
}

/** Selection refinements on a 0..255 mask. */
export const MASK = {
  feather: (mask, w, h, radius) => {
    const img = image(w, h)
    for (let p = 0; p < mask.length; p++) img.data[p * 4 + 3] = mask[p]
    const out = gaussian(img, radius)
    return Uint8Array.from({ length: mask.length }, (_, p) => out.data[p * 4 + 3])
  },
  /** grows (by > 0) or shrinks (by < 0) the selection by about `by` pixels */
  grow: (mask, w, h, by) => {
    const soft = MASK.feather(mask, w, h, Math.abs(by))
    const cut = by > 0 ? 8 : 247
    return soft.map(v => (v > cut ? 255 : 0))
  },
  invert: mask => mask.map(v => 255 - v)
}
Object.assign(FILTER, EXTRA_FILTER)
Object.assign(ADJUST, EXTRA_ADJUST)
