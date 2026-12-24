// Layered .psd files: writes 8-bit RGB documents with one raster layer per picture layer (raw channels, names,
// opacity, visibility, blend mode, clipping, masks, groups) and reads them back, including PackBits (RLE) compressed
// channels as most desktop editors save them. What a file has that the studio cannot show is named in `notes`. Pure byte work over ImageData-like layers so it runs in tests and workers.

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

/**
 * layers, bottom first: { id, group, kind: 'group' or nothing, name, image: ImageData-like, mask: 0..255 per pixel or
 * null, opacity 0..1, visible, blend, clip }. composite: ImageData-like.
 */
export function writePsd(width, height, layers, composite) {
  const records = new Out(), pixels = new Out()
  const n = width * height
  let count = 0
  const plane = (data, c) => { const out = new Uint8Array(n); for (let p = 0; p < n; p++) out[p] = data[p * 4 + c]; return out }
  const record = (l, divider = 0) => {
    count++
    const channels = [...(l.image ? [3, 0, 1, 2].map(c => [c === 3 ? -1 : c, plane(l.image.data, c)]) : [-1, 0, 1, 2].map(id => [id, null])), ...(l.mask ? [[-2, l.mask]] : [])]
    const [h, w] = l.image ? [height, width] : [0, 0]
    records.u32(0); records.u32(0); records.u32(h); records.u32(w)
    records.u16(channels.length)
    for (const [id, bytes] of channels) { records.u16(id & 0xffff); records.u32(2 + (bytes?.length || 0)) }
    records.ascii('8BIM'); records.ascii(KEYS[l.blend] || 'norm')
    records.u8(Math.round((l.opacity ?? 1) * 255)); records.u8(l.clip ? 1 : 0); records.u8((l.visible === false ? 2 : 0) | (divider ? 24 : 0)); records.u8(0)
    const extra = new Out()
    if (l.mask) { extra.u32(20); extra.u32(0); extra.u32(0); extra.u32(height); extra.u32(width); extra.u8(0); extra.u8(0); extra.u16(0) } else extra.u32(0)
    extra.u32(0) // blending ranges
    // The old one-byte name, then the full one in Unicode.
    const text = String(l.name || 'Layer')
    const short = [...text].slice(0, 63).map(c => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63))
    extra.u8(short.length); extra.bytes(short); extra.bytes(new Uint8Array(Math.ceil((short.length + 1) / 4) * 4 - 1 - short.length))
    const block = (key, data) => { extra.ascii('8BIM'); extra.ascii(key); extra.u32(data.size); extra.bytes(data.join()) }
    const uni = new Out()
    uni.u32(text.length); for (let i = 0; i < text.length; i++) uni.u16(text.charCodeAt(i))
    if (text.length % 2) uni.u16(0)
    block('luni', uni)
    if (divider) { const d = new Out(); d.u32(divider); if (divider < 3) { d.ascii('8BIM'); d.ascii(KEYS[l.blend] || 'norm') } block('lsct', d) }
    records.u32(extra.size); records.bytes(extra.join())
    for (const [, bytes] of channels) { pixels.u16(0); if (bytes) pixels.bytes(bytes) }
  }
  const emit = parent => {
    for (const l of layers) {
      if ((l.group ?? null) !== parent) continue
      if (l.kind !== 'group') { record(l); continue }
      record({ name: '</Layer group>' }, 3)
      emit(l.id)
      record(l, 1)
    }
  }
  emit(null)
  const out = new Out()
  out.ascii('8BPS'); out.u16(1); out.bytes(new Uint8Array(6)); out.u16(4); out.u32(height); out.u32(width); out.u16(8); out.u16(3)
  out.u32(0) // colour mode data
  out.u32(0) // image resources
  const size = 2 + records.size + pixels.size, pad = size % 2
  out.u32(4 + size + pad + 4); out.u32(size + pad)
  out.u16(-count & 0xffff) // negative: the first alpha channel is the merged transparency
  for (const part of [records, pixels]) for (const p of part.parts) out.bytes(p)
  if (pad) out.u8(0)
  out.u32(0)
  out.u16(0) // raw composite
  for (const c of [0, 1, 2, 3]) out.bytes(plane(composite.data, c))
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

// Layer information the studio has no counterpart for, by the four letters Photoshop files it under.
const UNSUPPORTED = [['adjustment layers', /^(levl|curv|hue2|hue |blnc|brit|CgEd|mixr|selc|expA|vibA|blwh|phfl|clrL|nvrt|post|thrs|grdm|SoCo|GdFl|PtFl)$/], ['layer effects', /^(lfx2|lrFX|lmfx)$/], ['vector masks', /^(vmsk|vsms)$/]]
/**
 * Returns { width, height, layers, notes }, layers bottom first and a group after its members:
 * { id, group, kind, name, left, top, image, mask (0..255 per picture pixel), opacity, visible, blend, clip }.
 */
export function readPsd(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sig = String.fromCharCode(...bytes.subarray(0, 4))
  if (sig !== '8BPS' || view.getUint16(4) !== 1) throw new Error('This is not a Photoshop-format (.psd) file.')
  if (bytes.length < 30) throw new RangeError('cut off')
  const height = view.getUint32(14), width = view.getUint32(18), depth = view.getUint16(22), mode = view.getUint16(24)
  if (!width || !height) throw new RangeError('no size')
  if (width > 8000 || height > 8000) throw new Error(`This .psd is ${width} × ${height}. The studio opens layered files up to 8000 × 8000.`)
  if (depth !== 8 || (mode !== 3 && mode !== 1)) throw new Error('Only 8-bit RGB or greyscale .psd files can be opened.')
  let at = 26
  at += 4 + view.getUint32(at) // colour mode data
  at += 4 + view.getUint32(at) // image resources
  const lmEnd = at + 4 + view.getUint32(at)
  at += 4
  const layers = []
  const notes = new Set()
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
      let mask = null
      if (view.getUint32(e) >= 18) {
        const [mt, ml, mb, mr] = [4, 8, 12, 16].map(o => view.getInt32(e + o))
        mask = { top: mt, left: ml, w: mr - ml, h: mb - mt, outside: bytes[e + 20], off: !!(bytes[e + 21] & 2) }
      }
      e += 4 + view.getUint32(e); e += 4 + view.getUint32(e)
      const nameLen = bytes[e]
      let name = new TextDecoder().decode(bytes.subarray(e + 1, e + 1 + nameLen))
      // A section divider ('lsct') marks a group's bottom (3) or its header on top (1 open, 2 closed), without pixels of its own.
      let divider = 0
      for (let k = e + Math.ceil((nameLen + 1) / 4) * 4; k + 12 <= extraEnd;) {
        const key = String.fromCharCode(...bytes.subarray(k + 4, k + 8)), len = view.getUint32(k + 8)
        if (key === 'lsct' || key === 'lsdk') divider = view.getUint32(k + 12)
        if (key === 'luni') name = new TextDecoder('utf-16be').decode(bytes.subarray(k + 16, k + 16 + view.getUint32(k + 12) * 2)).replace(/\0+$/, '')
        for (const [what, keys] of UNSUPPORTED) if (keys.test(key)) notes.add(what)
        k += 12 + len + (len % 2)
      }
      at = extraEnd
      recs.push({ top, left, w: right - left, h: bottom - top, chans, blend, opacity, clip, visible, name, divider, mask })
    }
    let next = 0
    const open = [] // the groups we are inside of, innermost last
    for (const r of recs) {
      const planes = {}
      for (const [id, len] of r.chans) {
        const [w, h] = id === -2 && r.mask ? [r.mask.w, r.mask.h] : [r.w, r.h]
        if (w > 0 && h > 0 && len > 2 && id >= -2) planes[id] = channel(view, bytes, at, w, h)
        at += len
      }
      let mask = null
      if (r.mask && !r.mask.off) {
        mask = new Uint8Array(width * height).fill(r.mask.outside)
        for (let y = Math.max(0, r.mask.top); y < Math.min(height, r.mask.top + r.mask.h); y++) for (let x = Math.max(0, r.mask.left); x < Math.min(width, r.mask.left + r.mask.w); x++) {
          mask[y * width + x] = planes[-2]?.[(y - r.mask.top) * r.mask.w + x - r.mask.left] ?? r.mask.outside
        }
      }
      const common = { name: r.name || 'Layer', mask, opacity: r.opacity, visible: r.visible, blend: BLEND_OF[r.blend] || 'source-over', clip: r.clip }
      if (r.divider === 3) { open.push(++next); continue }
      if (r.divider) { const id = open.pop() ?? ++next; layers.push({ ...common, id, group: open.at(-1) ?? null, kind: 'group', clip: false }); continue }
      if (r.w <= 0 || r.h <= 0) continue
      const data = new Uint8ClampedArray(r.w * r.h * 4)
      for (let p = 0; p < r.w * r.h; p++) {
        data[p * 4] = planes[0]?.[p] ?? 0
        data[p * 4 + 1] = (mode === 1 ? planes[0] : planes[1])?.[p] ?? 0
        data[p * 4 + 2] = (mode === 1 ? planes[0] : planes[2])?.[p] ?? 0
        data[p * 4 + 3] = planes[-1]?.[p] ?? 255
      }
      layers.push({ ...common, id: ++next, group: open.at(-1) ?? null, left: r.left, top: r.top, image: { width: r.w, height: r.h, data } })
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
    layers.push({ id: 1, group: null, name: 'Background', left: 0, top: 0, image: { width, height, data }, opacity: 1, visible: true, blend: 'source-over', clip: false })
  }
  return { width, height, layers, notes: [...notes] }
}
