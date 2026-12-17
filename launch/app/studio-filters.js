// The rest of the filter gallery and the remaining adjustments, as pure functions over ImageData-like objects
// ({ width, height, data }). studio-pixels.js merges them into FILTER and ADJUST; MENU_FILTERS and MENU_ADJUST
// are the menu entries in the same [key, label, fields] shape studio.js already renders.

const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v)
const img = (width, height, data = new Uint8ClampedArray(width * height * 4)) => ({ width, height, data })
const copy = s => img(s.width, s.height, new Uint8ClampedArray(s.data))
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b
const rand = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
const perPixel = (src, fn) => { const out = copy(src); const d = out.data; for (let i = 0; i < d.length; i += 4) fn(d, i); return out }

/** Bilinear sample with edge clamp; returns [r, g, b, a]. */
function sample(s, w, h, x, y) {
  x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y))
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1)
  const fx = x - x0, fy = y - y0
  const o = [], a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4
  for (let k = 0; k < 4; k++) o[k] = (s[a + k] * (1 - fx) + s[b + k] * fx) * (1 - fy) + (s[c + k] * (1 - fx) + s[d + k] * fx) * fy
  return o
}
/** Every output pixel (x, y) reads the source at fn(x, y). */
function remap(src, fn) {
  const { width: w, height: h, data: s } = src
  const out = copy(src), d = out.data
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [sx, sy] = fn(x, y)
    const v = sample(s, w, h, sx, sy), o = (y * w + x) * 4
    d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; d[o + 3] = v[3]
  }
  return out
}
/** Per-channel min or max over a square window (separable). */
function rank(src, radius, pick) {
  const r = Math.max(1, Math.round(radius)), { width: w, height: h } = src
  const pass = (s, horizontal) => {
    const out = copy(s), d = out.data
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        let v = s.data[o + c]
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + k)) : x, yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + k))
          v = pick(v, s.data[(yy * w + xx) * 4 + c])
        }
        d[o + c] = v
      }
    }
    return out
  }
  return pass(pass(src, true), false)
}
/** Box blur with a summed-area table: O(1) per pixel for any radius. */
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
function noiseField(w, h, seed, scale, octaves = 5) {
  const rnd = rand(seed), G = 257, grid = Float32Array.from({ length: G * G }, rnd)
  const at = (x, y) => grid[((y % G) + G) % G * G + ((x % G) + G) % G]
  const smooth = t => t * t * (3 - 2 * t)
  const val = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0)
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  }
  const f = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0, amp = 0.5, freq = 1 / scale
    for (let o = 0; o < octaves; o++) { v += amp * val(x * freq, y * freq); amp /= 2; freq *= 2 }
    f[y * w + x] = v / (1 - 0.5 ** octaves)
  }
  return f
}
/** Voronoi cells: index of the nearest seed per pixel, and the seeds. */
function cells(w, h, size, seed) {
  const rnd = rand(seed), s = Math.max(2, size), cols = Math.ceil(w / s), rows = Math.ceil(h / s)
  const pts = []
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push([(i + rnd()) * s, (j + rnd()) * s])
  const owner = new Int32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ci = Math.floor(x / s), cj = Math.floor(y / s)
    let best = 0, bd = Infinity
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue
      const k = j * cols + i, dx = pts[k][0] - x, dy = pts[k][1] - y, dd = dx * dx + dy * dy
      if (dd < bd) { bd = dd; best = k }
    }
    owner[y * w + x] = best
  }
  return { owner, count: pts.length, pts }
}
const KERNELS = {
  sharpen: [0, -1, 0, -1, 5, -1, 0, -1, 0], edges: [-1, -1, -1, -1, 8, -1, -1, -1, -1], emboss: [-2, -1, 0, -1, 1, 1, 0, 1, 2],
  outline: [1, 1, 1, 1, -7, 1, 1, 1, 1], blur: [1, 2, 1, 2, 4, 2, 1, 2, 1], sobelX: [-1, 0, 1, -2, 0, 2, -1, 0, 1], sobelY: [-1, -2, -1, 0, 0, 0, 1, 2, 1]
}
function kernel(src, k, scale = k.reduce((a, b) => a + b, 0) || 1, offset = 0) {
  const { width: w, height: h, data: s } = src, out = copy(src), d = out.data
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let v = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++)
      v += s[(Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4 + c] * k[(j + 1) * 3 + i + 1]
    d[(y * w + x) * 4 + c] = clamp(v / scale + offset)
  }
  return out
}

export const EXTRA_FILTER = {
  // ----- Blur -----
  boxBlur: (src, { radius = 5 } = {}) => box(src, radius),
  average: src => {
    const s = src.data, n = s.length / 4, t = [0, 0, 0]
    for (let i = 0; i < s.length; i += 4) for (let c = 0; c < 3; c++) t[c] += s[i + c]
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = t[c] / n })
  },
  radialBlur: (src, { amount = 10, method = 'spin' } = {}) => {
    const { width: w, height: h, data: s } = src, cx = w / 2, cy = h / 2, out = copy(src), d = out.data, n = 12
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const acc = [0, 0, 0, 0], dx = x - cx, dy = y - cy
      for (let k = 0; k < n; k++) {
        const t = (k / (n - 1) - 0.5) * amount / 100
        const [sx, sy] = method === 'zoom' ? [cx + dx * (1 + t), cy + dy * (1 + t)]
          : [cx + dx * Math.cos(t) - dy * Math.sin(t), cy + dx * Math.sin(t) + dy * Math.cos(t)]
        const v = sample(s, w, h, sx, sy)
        for (let c = 0; c < 4; c++) acc[c] += v[c]
      }
      const o = (y * w + x) * 4
      for (let c = 0; c < 4; c++) d[o + c] = acc[c] / n
    }
    return out
  },
  /** Edge-preserving blur: neighbours count only when within threshold of the centre. */
  surfaceBlur: (src, { radius = 3, threshold = 25 } = {}) => {
    const r = Math.max(1, Math.round(radius)), { width: w, height: h, data: s } = src, out = copy(src), d = out.data
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        let sum = 0, wt = 0
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          const v = s[(Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4 + c]
          const k = Math.max(0, 1 - Math.abs(v - s[o + c]) / (2.5 * threshold + 1))
          sum += v * k; wt += k
        }
        d[o + c] = sum / wt
      }
    }
    return out
  },
  // ----- Sharpen -----
  smartSharpen: (src, { amount = 150, radius = 1, threshold = 4 } = {}) => {
    const blur = box(src, radius), k = amount / 100
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) { const diff = d[i + c] - blur.data[i + c]; if (Math.abs(diff) >= threshold) d[i + c] = clamp(d[i + c] + k * diff) } })
  },
  // ----- Distort -----
  pinch: (src, { amount = 50 } = {}) => {
    const { width: w, height: h } = src, cx = w / 2, cy = h / 2, R = Math.min(cx, cy), k = amount / 100
    return remap(src, (x, y) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / R
      if (r >= 1 || !r) return [x, y]
      const t = r ** (1 - k * 0.5)
      return [cx + dx * t / r, cy + dy * t / r]
    })
  },
  spherize: (src, { amount = 100 } = {}) => {
    const { width: w, height: h } = src, cx = w / 2, cy = h / 2, R = Math.min(cx, cy), k = amount / 100
    return remap(src, (x, y) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / R
      if (r >= 1 || !r) return [x, y]
      const t = (1 - k) * r + k * Math.asin(r) / (Math.PI / 2)
      return [cx + dx * t / r, cy + dy * t / r]
    })
  },
  ripple: (src, { amount = 100, size = 12 } = {}) => remap(src, (x, y) => [x + Math.sin(y / size) * amount / 25, y + Math.sin(x / size) * amount / 25]),
  wave: (src, { wavelength = 60, amplitude = 10 } = {}) => remap(src, (x, y) => [x + amplitude * Math.sin((2 * Math.PI * y) / wavelength), y + amplitude * Math.cos((2 * Math.PI * x) / wavelength)]),
  zigzag: (src, { amount = 30, ridges = 5 } = {}) => {
    const { width: w, height: h } = src, cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy)
    return remap(src, (x, y) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx) + (amount / 100) * Math.sin((r / R) * ridges * 2 * Math.PI) * (1 - r / R)
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
    })
  },
  polar: (src, { mode = 'toPolar' } = {}) => {
    const { width: w, height: h } = src, cx = w / 2, cy = h / 2, R = Math.min(cx, cy)
    return remap(src, mode === 'toPolar'
      ? (x, y) => { const a = Math.atan2(y - cy, x - cx), r = Math.hypot(x - cx, y - cy); return [((a + Math.PI) / (2 * Math.PI)) * w, (r / R) * h] }
      : (x, y) => { const a = (x / w) * 2 * Math.PI - Math.PI, r = (y / h) * R; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] })
  },
  shear: (src, { amount = 20 } = {}) => { const h = src.height; return remap(src, (x, y) => [x + Math.sin((y / h) * Math.PI) * amount, y]) },
  offset: (src, { x: ox = 50, y: oy = 50, wrap = true } = {}) => {
    const { width: w, height: h, data: s } = src, out = img(w, h), d = out.data
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sx = x - ox, sy = y - oy
      if (wrap) { sx = ((sx % w) + w) % w; sy = ((sy % h) + h) % h } else if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
      d.set(s.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w + x) * 4)
    }
    return out
  },
  // ----- Noise -----
  despeckle: src => EXTRA_FILTER.surfaceBlur(src, { radius: 1, threshold: 12 }),
  /** Median that only replaces pixels differing from it by more than the threshold. */
  dustScratches: (src, { radius = 2, threshold = 20 } = {}) => {
    const r = Math.max(1, Math.round(radius)), { width: w, height: h, data: s } = src, out = copy(src), d = out.data, win = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        win.length = 0
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) win.push(s[(Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4 + c])
        win.sort((a, b) => a - b)
        const m = win[win.length >> 1]
        if (Math.abs(s[o + c] - m) > threshold) d[o + c] = m
      }
    }
    return out
  },
  // ----- Pixelate -----
  colorHalftone: (src, { radius = 6 } = {}) => {
    const { width: w, height: h, data: s } = src, out = copy(src), d = out.data, cell = Math.max(2, radius * 2)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        const ang = [15, 75, 0][c] * Math.PI / 180, u = x * Math.cos(ang) + y * Math.sin(ang), v = -x * Math.sin(ang) + y * Math.cos(ang)
        const cu = (Math.floor(u / cell) + 0.5) * cell, cv = (Math.floor(v / cell) + 0.5) * cell
        const sx = cu * Math.cos(ang) - cv * Math.sin(ang), sy = cu * Math.sin(ang) + cv * Math.cos(ang)
        const ink = 1 - sample(s, w, h, sx, sy)[c] / 255, dist = Math.hypot(u - cu, v - cv) / (cell / 2)
        d[o + c] = dist < Math.sqrt(ink) * 1.2 ? 0 : 255
      }
    }
    return out
  },
  crystallize: (src, { size = 12, seed = 3 } = {}) => {
    const { width: w, height: h, data: s } = src, { owner, count } = cells(w, h, size, seed), sum = new Float64Array(count * 4), n = new Uint32Array(count)
    for (let p = 0; p < w * h; p++) { n[owner[p]]++; for (let c = 0; c < 4; c++) sum[owner[p] * 4 + c] += s[p * 4 + c] }
    const out = copy(src)
    for (let p = 0; p < w * h; p++) for (let c = 0; c < 4; c++) out.data[p * 4 + c] = sum[owner[p] * 4 + c] / n[owner[p]]
    return out
  },
  pointillize: (src, { size = 8, seed = 5 } = {}) => {
    const { width: w, height: h, data: s } = src, { pts } = cells(w, h, size, seed), out = img(w, h), d = out.data
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = s[i + 3] }
    const r = size * 0.55
    for (const [px, py] of pts) {
      const v = sample(s, w, h, px, py)
      for (let y = Math.max(0, Math.floor(py - r)); y < Math.min(h, py + r); y++) for (let x = Math.max(0, Math.floor(px - r)); x < Math.min(w, px + r); x++)
        if (Math.hypot(x - px, y - py) <= r) { const o = (y * w + x) * 4; d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2] }
    }
    return out
  },
  facet: src => EXTRA_FILTER.surfaceBlur(src, { radius: 2, threshold: 40 }),
  fragment: src => {
    const { width: w, height: h } = src, a = copy(src), offs = [[-4, -4], [4, -4], [-4, 4], [4, 4]]
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 4; c++) {
        let t = 0
        for (const [i, j] of offs) t += src.data[(Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4 + c]
        a.data[o + c] = t / 4
      }
    }
    return a
  },
  mezzotint: (src, { seed = 7 } = {}) => { const rnd = rand(seed); return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = rnd() * 255 < d[i + c] ? 255 : 0 }) },
  // ----- Render -----
  clouds: (src, { seed = 11, scale = 120, fg = '#000000', bg = '#ffffff' } = {}) => {
    const { width: w, height: h } = src, f = noiseField(w, h, seed, scale), a = hexRgb(fg), b = hexRgb(bg)
    return perPixel(src, (d, i) => { const t = f[i >> 2]; for (let c = 0; c < 3; c++) d[i + c] = a[c] * (1 - t) + b[c] * t; d[i + 3] = 255 })
  },
  differenceClouds: (src, { seed = 13, scale = 120 } = {}) => {
    const f = noiseField(src.width, src.height, seed, scale)
    return perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) d[i + c] = Math.abs(d[i + c] - f[i >> 2] * 255) })
  },
  fibers: (src, { seed = 17, variance = 16, fg = '#000000', bg = '#ffffff' } = {}) => {
    const { width: w, height: h } = src, f = noiseField(w, h, seed, 1), g = noiseField(w, h, seed + 1, variance * 4, 2), a = hexRgb(fg), b = hexRgb(bg)
    return perPixel(src, (d, i) => {
      const x = (i >> 2) % w, y = ((i >> 2) / w) | 0, t = Math.min(1, Math.max(0, f[(Math.min(h - 1, (y * 0.05) | 0) * w) + x] * 0.6 + g[i >> 2] * 0.4))
      for (let c = 0; c < 3; c++) d[i + c] = a[c] * (1 - t) + b[c] * t
      d[i + 3] = 255
    })
  },
  lensFlare: (src, { x = 30, y = 30, brightness = 100 } = {}) => {
    const { width: w, height: h } = src, fx = (x / 100) * w, fy = (y / 100) * h, k = brightness / 100, R = Math.hypot(w, h)
    const rings = [0.25, 0.5, 0.8].map(t => [fx + (w / 2 - fx) * 2 * t, fy + (h / 2 - fy) * 2 * t, R * 0.03 * (1 + t)])
    return perPixel(src, (d, i) => {
      const px = (i >> 2) % w, py = ((i >> 2) / w) | 0, r = Math.hypot(px - fx, py - fy) / R
      let add = k * (Math.exp(-r * 18) * 255 + Math.max(0, 1 - Math.abs(r - 0.08) * 60) * 60)
      for (const [rx, ry, rr] of rings) add += k * Math.max(0, 1 - Math.hypot(px - rx, py - ry) / rr) * 40
      d[i] = clamp(d[i] + add); d[i + 1] = clamp(d[i + 1] + add * 0.92); d[i + 2] = clamp(d[i + 2] + add * 0.75)
    })
  },
  /** One directional light over the picture's own brightness as a height map. */
  lighting: (src, { angle = 135, intensity = 60, ambient = 20 } = {}) => {
    const { width: w, height: h, data: s } = src, lx = Math.cos(angle * Math.PI / 180), ly = Math.sin(angle * Math.PI / 180), out = copy(src), d = out.data
    const H = (x, y) => { const o = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4; return luma(s[o], s[o + 1], s[o + 2]) / 255 }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * 4, ny = (H(x, y - 1) - H(x, y + 1)) * 4, len = Math.hypot(nx, ny, 1)
      const lam = Math.max(0, (nx * lx + ny * ly + 0.6) / len) * intensity / 50 + ambient / 100, o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) d[o + c] = clamp(s[o + c] * lam)
    }
    return out
  },
  // ----- Stylize -----
  diffuse: (src, { seed = 19 } = {}) => { const rnd = rand(seed); return remap(src, (x, y) => [x + Math.round(rnd() * 4 - 2), y + Math.round(rnd() * 4 - 2)]) },
  /** Kuwahara-style oil paint: each pixel takes the mean of its least-varied quadrant, then posterised by levels. */
  oilPaint: (src, { radius = 3, levels = 20 } = {}) => {
    const r = Math.max(1, Math.round(radius)), { width: w, height: h, data: s } = src, out = copy(src), d = out.data, step = 255 / Math.max(2, levels)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let best = null, bv = Infinity
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const m = [0, 0, 0]; let v = 0, n = 0
        for (let j = 0; j <= r; j++) for (let i = 0; i <= r; i++) {
          const o = (Math.min(h - 1, Math.max(0, y + j * sy)) * w + Math.min(w - 1, Math.max(0, x + i * sx))) * 4, l = luma(s[o], s[o + 1], s[o + 2])
          m[0] += s[o]; m[1] += s[o + 1]; m[2] += s[o + 2]; v += l * l; n++
        }
        const mean = luma(m[0], m[1], m[2]) / n, variance = v / n - mean * mean
        if (variance < bv) { bv = variance; best = m.map(t => t / n) }
      }
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) d[o + c] = Math.round(best[c] / step) * step
    }
    return out
  },
  solarize: src => perPixel(src, (d, i) => { for (let c = 0; c < 3; c++) if (d[i + c] > 127) d[i + c] = 255 - d[i + c] }),
  tiles: (src, { count = 8, offset = 10, seed = 23 } = {}) => {
    const { width: w, height: h, data: s } = src, size = Math.max(4, Math.round(Math.min(w, h) / count)), rnd = rand(seed), out = img(w, h), d = out.data
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = s[i + 3] }
    for (let ty = 0; ty < h; ty += size) for (let tx = 0; tx < w; tx += size) {
      const ox = Math.round((rnd() - 0.5) * size * offset / 50), oy = Math.round((rnd() - 0.5) * size * offset / 50)
      for (let y = ty; y < Math.min(h, ty + size); y++) for (let x = tx; x < Math.min(w, tx + size); x++) {
        const nx = x + ox, ny = y + oy
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) d.set(s.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (ny * w + nx) * 4)
      }
    }
    return out
  },
  traceContour: (src, { level = 128 } = {}) => {
    const { width: w, height: h, data: s } = src, out = copy(src), d = out.data
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, r = (Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)) * 4
      for (let c = 0; c < 3; c++) d[o + c] = (s[o + c] >= level) !== (s[r + c] >= level) ? 0 : 255
    }
    return out
  },
  wind: (src, { strength = 20, direction = 'right' } = {}) => {
    const { width: w, height: h, data: s } = src, out = copy(src), d = out.data, dir = direction === 'left' ? -1 : 1, rnd = rand(29)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      if (luma(s[o], s[o + 1], s[o + 2]) < 150 || rnd() > 0.3) continue
      const len = Math.round(rnd() * strength)
      for (let k = 1; k <= len; k++) {
        const xx = x + k * dir
        if (xx < 0 || xx >= w) break
        const p = (y * w + xx) * 4, t = 1 - k / (len + 1)
        for (let c = 0; c < 3; c++) d[p + c] = Math.max(d[p + c], s[o + c] * t + d[p + c] * (1 - t))
      }
    }
    return out
  },
  extrude: (src, { size = 16 } = {}) => {
    const out = blocks(src, size), { width: w, height: h } = out, d = out.data
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x % size) / size, v = (y % size) / size, o = (y * w + x) * 4
      const shade = u < 0.12 || v < 0.12 ? 1.25 : u > 0.88 || v > 0.88 ? 0.7 : 1
      for (let c = 0; c < 3; c++) d[o + c] = clamp(d[o + c] * shade)
    }
    return out
  },
  // ----- Other -----
  maximum: (src, { radius = 2 } = {}) => rank(src, radius, Math.max),
  minimum: (src, { radius = 2 } = {}) => rank(src, radius, Math.min),
  customKernel: (src, { preset = 'sharpen', offset = 0 } = {}) => kernel(src, KERNELS[preset] || KERNELS.sharpen, undefined, offset),
  posterEdges: (src, { levels = 6 } = {}) => {
    const edges = kernel(src, KERNELS.edges, 1), step = 255 / Math.max(2, levels)
    return perPixel(src, (d, i) => { const e = luma(edges.data[i], edges.data[i + 1], edges.data[i + 2]) > 60; for (let c = 0; c < 3; c++) d[i + c] = e ? 0 : Math.round(d[i + c] / step) * step })
  }
}
function blocks(src, size) {
    const { width: w, height: h, data: s } = src, out = copy(src), d = out.data
    for (let ty = 0; ty < h; ty += size) for (let tx = 0; tx < w; tx += size) {
      const v = sample(s, w, h, Math.min(w - 1, tx + size / 2), Math.min(h - 1, ty + size / 2))
      for (let y = ty; y < Math.min(h, ty + size); y++) for (let x = tx; x < Math.min(w, tx + size); x++) { const o = (y * w + x) * 4; d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2] }
    }
    return out
  }
const hexRgb = h => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255] }

// ---------- remaining adjustments ----------
const LOOKS = {
  warm: [[1.08, 0, 0, 8], [0, 1.02, 0, 2], [0, 0, 0.9, -6]], cool: [[0.92, 0, 0, -6], [0, 1, 0, 0], [0, 0, 1.1, 10]],
  film: [[0.9, 0.08, 0, 14], [0.04, 0.88, 0.04, 12], [0, 0.1, 0.8, 18]], tealOrange: [[1.1, 0, -0.05, 4], [0, 1, 0, 0], [-0.1, 0.05, 1.05, 8]],
  bleach: [[0.75, 0.2, 0.05, 6], [0.2, 0.75, 0.05, 6], [0.2, 0.2, 0.6, 6]]
}
export const EXTRA_ADJUST = {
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
export const MENU_FILTERS = [
  ['Blur', [['boxBlur', 'Box Blur…', [['radius', 'Radius', 1, 100, 5]]], ['average', 'Average', null],
    ['radialBlur', 'Radial Blur…', [['amount', 'Amount', 1, 100, 10], ['method', 'Method', [['spin', 'Spin'], ['zoom', 'Zoom']], 'spin']]],
    ['surfaceBlur', 'Surface Blur…', [['radius', 'Radius', 1, 10, 3], ['threshold', 'Threshold', 2, 255, 25]]]]],
  ['Sharpen', [['smartSharpen', 'Smart Sharpen…', [['amount', 'Amount %', 1, 500, 150], ['radius', 'Radius', 1, 20, 1], ['threshold', 'Threshold', 0, 255, 4]]]]],
  ['Distort', [['pinch', 'Pinch…', [['amount', 'Amount %', -100, 100, 50]]], ['spherize', 'Spherize…', [['amount', 'Amount %', -100, 100, 100]]],
    ['ripple', 'Ripple…', [['amount', 'Amount', 0, 999, 100], ['size', 'Size', 2, 60, 12]]], ['wave', 'Wave…', [['wavelength', 'Wavelength', 4, 400, 60], ['amplitude', 'Amplitude', 0, 100, 10]]],
    ['zigzag', 'ZigZag…', [['amount', 'Amount', -100, 100, 30], ['ridges', 'Ridges', 1, 20, 5]]],
    ['polar', 'Polar Coordinates…', [['mode', 'Conversion', [['toPolar', 'Rectangular to Polar'], ['toRect', 'Polar to Rectangular']], 'toPolar']]],
    ['shear', 'Shear…', [['amount', 'Amount', -200, 200, 20]]],
    ['offset', 'Offset…', [['x', 'Horizontal', -2000, 2000, 50], ['y', 'Vertical', -2000, 2000, 50], ['wrap', 'Wrap around', true]]]]],
  ['Noise', [['despeckle', 'Despeckle', null], ['dustScratches', 'Dust & Scratches…', [['radius', 'Radius', 1, 10, 2], ['threshold', 'Threshold', 0, 255, 20]]]]],
  ['Pixelate', [['colorHalftone', 'Color Halftone…', [['radius', 'Max radius', 2, 40, 6]]], ['crystallize', 'Crystallize…', [['size', 'Cell size', 3, 200, 12]]],
    ['facet', 'Facet', null], ['fragment', 'Fragment', null], ['mezzotint', 'Mezzotint', null], ['pointillize', 'Pointillize…', [['size', 'Cell size', 3, 100, 8]]]]],
  ['Render', [['clouds', 'Clouds', [['scale', 'Scale', 10, 600, 120], ['seed', 'Variation', 1, 999, 11]]], ['differenceClouds', 'Difference Clouds', [['scale', 'Scale', 10, 600, 120], ['seed', 'Variation', 1, 999, 13]]],
    ['fibers', 'Fibers…', [['variance', 'Variance', 1, 64, 16], ['seed', 'Variation', 1, 999, 17]]],
    ['lensFlare', 'Lens Flare…', [['x', 'Centre X %', 0, 100, 30], ['y', 'Centre Y %', 0, 100, 30], ['brightness', 'Brightness %', 10, 300, 100]]],
    ['lighting', 'Lighting Effects…', [['angle', 'Light angle', 0, 360, 135], ['intensity', 'Intensity', 0, 100, 60], ['ambient', 'Ambience', 0, 100, 20]]]]],
  ['Stylize', [['diffuse', 'Diffuse', null], ['extrude', 'Extrude…', [['size', 'Block size', 4, 100, 16]]], ['oilPaint', 'Oil Paint…', [['radius', 'Stylization', 1, 8, 3], ['levels', 'Cleanliness', 2, 64, 20]]],
    ['solarize', 'Solarize', null], ['tiles', 'Tiles…', [['count', 'Number of tiles', 2, 99, 8], ['offset', 'Maximum offset %', 0, 99, 10]]],
    ['traceContour', 'Trace Contour…', [['level', 'Level', 0, 255, 128]]], ['wind', 'Wind…', [['strength', 'Strength', 2, 100, 20], ['direction', 'Direction', [['right', 'From the left'], ['left', 'From the right']], 'right']]],
    ['posterEdges', 'Poster Edges…', [['levels', 'Posterization', 2, 16, 6]]]]],
  ['Other', [['maximum', 'Maximum…', [['radius', 'Radius', 1, 50, 2]]], ['minimum', 'Minimum…', [['radius', 'Radius', 1, 50, 2]]],
    ['customKernel', 'Custom…', [['preset', 'Kernel', [['sharpen', 'Sharpen'], ['edges', 'Edges'], ['emboss', 'Emboss'], ['outline', 'Outline'], ['blur', 'Blur'], ['sobelX', 'Sobel X'], ['sobelY', 'Sobel Y']], 'sharpen'], ['offset', 'Offset', -255, 255, 0]]]]]
]
export const MENU_ADJUST = [
  ['desaturate', 'Desaturate', 'Shift+Ctrl+Alt+U', null], ['equalize', 'Equalize', '', null],
  ['channelMixer', 'Channel Mixer…', '', [['rr', 'Red ← Red %', -200, 200, 100], ['rg', 'Red ← Green %', -200, 200, 0], ['rb', 'Red ← Blue %', -200, 200, 0],
    ['gr', 'Green ← Red %', -200, 200, 0], ['gg', 'Green ← Green %', -200, 200, 100], ['gb', 'Green ← Blue %', -200, 200, 0],
    ['br', 'Blue ← Red %', -200, 200, 0], ['bg', 'Blue ← Green %', -200, 200, 0], ['bb', 'Blue ← Blue %', -200, 200, 100], ['constant', 'Constant %', -200, 200, 0], ['mono', 'Monochrome', false]]],
  ['selectiveColor', 'Selective Color…', '', [['colors', 'Colors', [['reds', 'Reds'], ['yellows', 'Yellows'], ['greens', 'Greens'], ['cyans', 'Cyans'], ['blues', 'Blues'], ['magentas', 'Magentas'], ['whites', 'Whites'], ['neutrals', 'Neutrals'], ['blacks', 'Blacks']], 'reds'],
    ['cyan', 'Cyan %', -100, 100, 0], ['magenta', 'Magenta %', -100, 100, 0], ['yellow', 'Yellow %', -100, 100, 0], ['black', 'Black %', -100, 100, 0]]],
  ['replaceColor', 'Replace Color…', '', [['fromHue', 'Hue to replace', 0, 359, 0], ['fuzziness', 'Fuzziness', 1, 180, 30], ['hue', 'New hue', 0, 359, 120], ['saturation', 'Saturation', -100, 100, 0], ['lightness', 'Lightness', -100, 100, 0]]],
  ['colorLookup', 'Color Lookup…', '', [['look', 'Look', [['warm', 'Warm'], ['cool', 'Cool'], ['film', 'Faded film'], ['tealOrange', 'Teal and orange'], ['bleach', 'Bleach bypass']], 'warm']]],
  ['hdrToning', 'HDR Toning…', '', [['detail', 'Detail', 0, 300, 60], ['exposure', 'Exposure', -5, 5, 0], ['saturation', 'Saturation', -100, 100, 20]]],
  ['matchColor', 'Match Color (to a warm tone)…', '', [['amount', 'Strength %', 0, 100, 50]]]
]
