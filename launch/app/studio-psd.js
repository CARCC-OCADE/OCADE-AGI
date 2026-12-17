// Layered .psd files: writes 8-bit RGB documents with one raster layer per picture layer (raw channels, names,
// opacity, visibility, blend mode, clipping) and reads them back, including PackBits (RLE) compressed channels
// as most desktop editors save them. Pure byte work over ImageData-like layers so it runs in tests and workers.

const KEYS = { 'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', darken: 'dark', lighten: 'lite', 'color-dodge': 'div ',
  'color-burn': 'idiv', 'hard-light': 'hLit', 'soft-light': 'sLit', difference: 'diff', exclusion: 'smud', hue: 'hue ', saturation: 'sat ', color: 'colr',
  luminosity: 'lum ', dissolve: 'diss', 'linear-burn': 'lbrn', 'darker-color': 'dkCl', 'linear-dodge': 'lddg', 'lighter-color': 'lgCl', 'vivid-light': 'vLit',
  'linear-light': 'lLit', 'pin-light': 'pLit', 'hard-mix': 'hMix', subtract: 'fsub', divide: 'fdiv' }
const BLEND_OF = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v, k]))

class Out {
  constructor() { this.parts = []; this.size = 0 }
  bytes(a) { this.parts.push(a instanceof Uint8Array ? a : Uint8Array.from(a)); this.size += a.length }
  u8(v) { this.bytes([v & 255]) }
  u16(v) { this.bytes([(v >> 8) & 255, v & 255]) }
  u32(v) { this.bytes([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]) }
  ascii(s) { this.bytes([...s].map(c => c.charCodeAt(0))) }
  join() { const all = new Uint8Array(this.size); let at = 0; for (const p of this.parts) { all.set(p, at); at += p.length } return all }
}

/** layers: [{ name, image: {width, height, data}, opacity 0..1, visible, blend, clip }] bottom first; composite: ImageData-like. */
export function writePsd(width, height, layers, composite) {
  const records = new Out(), pixels = new Out()
  for (const l of layers) {
    const { data } = l.image, n = width * height
    records.u32(0); records.u32(0); records.u32(height); records.u32(width)
    records.u16(4)
    for (const id of [-1, 0, 1, 2]) { records.u16(id & 0xffff); records.u32(2 + n) }
    records.ascii('8BIM'); records.ascii(KEYS[l.blend] || 'norm')
    records.u8(Math.round((l.opacity ?? 1) * 255)); records.u8(l.clip ? 1 : 0); records.u8(l.visible === false ? 2 : 0); records.u8(0)
    const name = new TextEncoder().encode(String(l.name || 'Layer')).slice(0, 255)
    const nameLen = Math.ceil((name.length + 1) / 4) * 4
    records.u32(4 + 4 + nameLen)
    records.u32(0); records.u32(0)
    records.u8(name.length); records.bytes(name); records.bytes(new Uint8Array(nameLen - 1 - name.length))
    for (const c of [3, 0, 1, 2]) {
      pixels.u16(0)
      const plane = new Uint8Array(n)
      for (let p = 0; p < n; p++) plane[p] = data[p * 4 + c]
      pixels.bytes(plane)
    }
  }
  let info = new Out()
  info.u16(-layers.length & 0xffff) // negative: the first alpha channel is the merged transparency
  info.bytes(records.join()); info.bytes(pixels.join())
  let infoBytes = info.join()
  if (infoBytes.length % 2) infoBytes = Uint8Array.from([...infoBytes, 0])
  const out = new Out()
  out.ascii('8BPS'); out.u16(1); out.bytes(new Uint8Array(6)); out.u16(4); out.u32(height); out.u32(width); out.u16(8); out.u16(3)
  out.u32(0) // colour mode data
  out.u32(0) // image resources
  out.u32(4 + infoBytes.length + 4); out.u32(infoBytes.length); out.bytes(infoBytes); out.u32(0)
  out.u16(0) // raw composite
  const n = width * height
  for (const c of [0, 1, 2, 3]) { const plane = new Uint8Array(n); for (let p = 0; p < n; p++) plane[p] = composite.data[p * 4 + c]; out.bytes(plane) }
  return out.join()
}

/** PackBits: a header byte n, then n+1 literal bytes (n >= 0) or one byte repeated 1-n times (n < 0). */
function unpack(src, at, size) {
  const out = new Uint8Array(size)
  let o = 0
  while (o < size && at < src.length) {
    const n = src[at] > 127 ? src[at] - 256 : src[at]
    at++
    if (n >= 0) { out.set(src.subarray(at, at + n + 1), o); o += n + 1; at += n + 1 } else if (n !== -128) { out.fill(src[at], o, o + 1 - n); o += 1 - n; at++ }
  }
  return out
}
function channel(view, bytes, at, w, h) {
  const compression = view.getUint16(at)
  if (compression === 0) return bytes.subarray(at + 2, at + 2 + w * h)
  if (compression !== 1) throw new Error('This .psd uses ZIP-compressed layers, which are not supported yet.')
  return unpack(bytes, at + 2 + h * 2, w * h)
}

/** Returns { width, height, layers: [{ name, left, top, image, opacity, visible, blend, clip }] } bottom first. */
export function readPsd(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sig = String.fromCharCode(...bytes.subarray(0, 4))
  if (sig !== '8BPS' || view.getUint16(4) !== 1) throw new Error('This is not a Photoshop-format (.psd) file.')
  const height = view.getUint32(14), width = view.getUint32(18), depth = view.getUint16(22), mode = view.getUint16(24)
  if (depth !== 8 || (mode !== 3 && mode !== 1)) throw new Error('Only 8-bit RGB or greyscale .psd files can be opened.')
  let at = 26
  at += 4 + view.getUint32(at) // colour mode data
  at += 4 + view.getUint32(at) // image resources
  const lmEnd = at + 4 + view.getUint32(at)
  at += 4
  const layers = []
  if (lmEnd > at + 4) {
    at += 4 // layer info length
    const count = Math.abs(view.getInt16(at)); at += 2
    const recs = []
    for (let i = 0; i < count; i++) {
      const top = view.getInt32(at), left = view.getInt32(at + 4), bottom = view.getInt32(at + 8), right = view.getInt32(at + 12)
      const nch = view.getUint16(at + 16); at += 18
      const chans = []
      for (let c = 0; c < nch; c++) { chans.push([view.getInt16(at), view.getUint32(at + 2)]); at += 6 }
      const blend = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
      const opacity = bytes[at + 8] / 255, clip = bytes[at + 9] === 1, visible = !(bytes[at + 10] & 2)
      const extra = view.getUint32(at + 12); at += 16
      const extraEnd = at + extra
      let e = at
      e += 4 + view.getUint32(e); e += 4 + view.getUint32(e)
      const nameLen = bytes[e]
      const name = new TextDecoder().decode(bytes.subarray(e + 1, e + 1 + nameLen))
      // A section divider ('lsct') marks a group start or end; those records carry no pixels of their own.
      let divider = false
      for (let k = e + Math.ceil((nameLen + 1) / 4) * 4; k + 12 <= extraEnd;) {
        const key = String.fromCharCode(...bytes.subarray(k + 4, k + 8)), len = view.getUint32(k + 8)
        if (key === 'lsct' || key === 'lsdk') divider = true
        k += 12 + len + (len % 2)
      }
      at = extraEnd
      recs.push({ top, left, w: right - left, h: bottom - top, chans, blend, opacity, clip, visible, name, divider })
    }
    for (const r of recs) {
      const planes = {}
      for (const [id, len] of r.chans) { if (r.w > 0 && r.h > 0) planes[id] = channel(view, bytes, at, r.w, r.h); at += len }
      if (r.divider || r.w <= 0 || r.h <= 0) continue
      const data = new Uint8ClampedArray(r.w * r.h * 4)
      for (let p = 0; p < r.w * r.h; p++) {
        data[p * 4] = planes[0]?.[p] ?? 0
        data[p * 4 + 1] = (mode === 1 ? planes[0] : planes[1])?.[p] ?? 0
        data[p * 4 + 2] = (mode === 1 ? planes[0] : planes[2])?.[p] ?? 0
        data[p * 4 + 3] = planes[-1]?.[p] ?? 255
      }
      layers.push({ name: r.name || 'Layer', left: r.left, top: r.top, image: { width: r.w, height: r.h, data }, opacity: r.opacity, visible: r.visible, blend: BLEND_OF[r.blend] || 'source-over', clip: r.clip })
    }
  }
  if (!layers.length) {
    // No layers: the merged image after the layer section is the picture.
    at = lmEnd
    const compression = view.getUint16(at), n = width * height, chans = mode === 1 ? 1 : Math.min(4, view.getUint16(12))
    let planes = []
    if (compression === 0) for (let c = 0; c < chans; c++) planes.push(bytes.subarray(at + 2 + c * n, at + 2 + (c + 1) * n))
    else {
      let p = at + 2 + chans * height * 2
      for (let c = 0; c < chans; c++) {
        let len = 0
        for (let r = 0; r < height; r++) len += view.getUint16(at + 2 + (c * height + r) * 2)
        planes.push(unpack(bytes, p, n)); p += len
      }
    }
    const data = new Uint8ClampedArray(n * 4)
    for (let p = 0; p < n; p++) {
      data[p * 4] = planes[0][p]; data[p * 4 + 1] = (planes[1] || planes[0])[p]; data[p * 4 + 2] = (planes[2] || planes[0])[p]; data[p * 4 + 3] = planes[3]?.[p] ?? 255
    }
    layers.push({ name: 'Background', left: 0, top: 0, image: { width, height, data }, opacity: 1, visible: true, blend: 'source-over', clip: false })
  }
  return { width, height, layers }
}
