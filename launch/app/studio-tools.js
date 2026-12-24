// Image Studio tools, Photoshop's set and shortcuts. A key picks the first tool of its group; Shift+key cycles
// through the group (M: rectangle and ellipse marquee, B: brush and pencil, G: gradient and paint bucket, ...).
// Each tool has options (shown in the options bar) and pointer handlers that get document coordinates.
import { similar, MASK } from './studio-pixels.js'
import { selectShape, combine, flat, ctx2d, asImage, bake, edit, transformAll, transformLayer, whole, inkBox, canvas, cloneCanvas, selectionAlpha } from './studio-doc.js'
import * as ops from './studio-ops.js'
import { pathShape } from './studio-warp.js'

const range = (key, label, min, max, value, step = 1) => ({ key, label, type: 'range', min, max, value, step })
const choice = (key, label, options, value) => ({ key, label, type: 'select', options, value })
const check = (key, label, value) => ({ key, label, type: 'check', value })
const SELECT_MODE = choice('mode', 'Selection', [['new', 'New'], ['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect']], 'new')
const BRUSH = [range('size', 'Size', 1, 500, 24), range('hardness', 'Hardness', 0, 100, 80), range('opacity', 'Opacity', 1, 100, 100)]

const modeOf = (o, e) => (e.shiftKey ? 'add' : e.altKey ? 'subtract' : o.mode)
const box = (a, b, square) => {
  let w = b[0] - a[0]
  let h = b[1] - a[1]
  if (square) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s }
  return { x: Math.min(a[0], a[0] + w), y: Math.min(a[1], a[1] + h), w: Math.abs(w), h: Math.abs(h) }
}
const dashed = (g, S, draw) => {
  g.save()
  g.lineWidth = 1 / S.zoom
  g.setLineDash([5 / S.zoom, 4 / S.zoom])
  g.strokeStyle = '#000'
  g.beginPath(); draw(); g.stroke()
  g.lineDashOffset = 5 / S.zoom
  g.strokeStyle = '#fff'
  g.beginPath(); draw(); g.stroke()
  g.restore()
}

function painter(mode) {
  return {
    down(S, p, e) {
      const o = S.opts(this.id)
      const color = e.altKey && mode === 'brush' ? S.bg : S.fg
      // In Quick Mask, painting edits the selection: dark paint deselects, light paint (or the eraser) selects.
      this.s = S.quick ? ops.stroke(S, { mode, size: o.size, hardness: (o.hardness ?? 100) / 100, opacity: o.opacity / 100, color, onMask: true }, p, S.quick)
        : ops.stroke(S, { mode, size: o.size, hardness: (o.hardness ?? 100) / 100, opacity: o.opacity / 100, color, onMask: S.maskEdit }, p)
      if (this.s) S.render()
    },
    // A pen's pressure makes the stroke thinner or thicker, as with a drawing tablet.
    move(S, p, e) { if (this.s) { this.s.to(p, e.pointerType === 'pen' && e.pressure > 0 ? Math.min(1.5, e.pressure * 1.5) : 1); S.render() } },
    up(S) { if (this.s) { this.s.end(); this.s = null; S.quick ? S.render() : S.commit(this.name) } },
    hover(S, g, p) {
      const o = S.opts(this.id)
      g.save(); g.lineWidth = 1 / S.zoom; g.strokeStyle = 'rgba(0,0,0,.7)'
      g.beginPath(); g.arc(p[0], p[1], Math.max(1, o.size / 2), 0, Math.PI * 2); g.stroke(); g.restore()
    }
  }
}
function retoucher(mode, options) {
  return {
    options,
    down(S, p, e) {
      const o = S.opts(this.id)
      if (mode === 'clone' && e.altKey) { o.source = p; S.status(`Clone source set at ${Math.round(p[0])}, ${Math.round(p[1])}. Now paint where it should go.`); return }
      if (mode === 'clone' && !o.source) { S.status('Alt-click (or long-press with Alt) to set where to clone from first.'); return }
      this.s = ops.retouch(S, { mode: o.mode || mode, size: o.size, strength: (o.strength ?? 50) / 100, source: o.source, tolerance: o.tolerance }, p)
      if (this.s) S.render()
    },
    move(S, p) { if (this.s) { this.s.to(p); S.render() } },
    up(S) { if (this.s) { this.s.end(); this.s = null; if (mode === 'clone') S.opts(this.id).source = null; S.commit(this.name) } },
    hover(S, g, p) {
      const o = S.opts(this.id)
      g.save(); g.lineWidth = 1 / S.zoom; g.strokeStyle = 'rgba(0,0,0,.7)'
      g.beginPath(); g.arc(p[0], p[1], o.size / 2, 0, Math.PI * 2); g.stroke()
      if (o.source) { g.beginPath(); g.moveTo(o.source[0] - 6, o.source[1]); g.lineTo(o.source[0] + 6, o.source[1]); g.moveTo(o.source[0], o.source[1] - 6); g.lineTo(o.source[0], o.source[1] + 6); g.stroke() }
      g.restore()
    }
  }
}
const marquee = ellipse => ({
  options: [SELECT_MODE, range('feather', 'Feather', 0, 100, 0)],
  down(S, p) { this.a = p; this.b = p },
  move(S, p, e) { this.b = p; this.square = e.shiftKey && !!this.a; S.render() },
  up(S, p, e) {
    if (!this.a) return
    const b = box(this.a, p, this.square)
    this.a = null
    const o = S.opts(this.id)
    if (b.w < 2 && b.h < 2) { if (S.doc.selection) { S.doc.selection = null; S.commit('Deselect') } return }
    const shape = new Path2D()
    ellipse ? shape.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2) : shape.rect(b.x, b.y, b.w, b.h)
    selectShape(S.doc, shape, modeOf(o, e))
    if (o.feather && S.doc.selection) combine(S.doc, MASK.feather(S.doc.selection.mask, S.doc.width, S.doc.height, o.feather))
    S.commit(ellipse ? 'Elliptical Marquee' : 'Rectangular Marquee')
  },
  overlay(S, g) {
    if (!this.a) return
    const b = box(this.a, this.b, this.square)
    dashed(g, S, () => (ellipse ? g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2) : g.rect(b.x, b.y, b.w, b.h)))
  }
})
const shapeTool = type => ({
  options: [check('fill', 'Fill', true), check('strokeOn', 'Stroke', false), range('strokeWidth', 'Stroke width', 1, 100, 6), range('radius', 'Corner radius', 0, 400, 0), ...(type === 'star' ? [range('points', 'Points', 3, 24, 5)] : [])],
  down(S, p) { this.a = p; this.b = p },
  move(S, p, e) { this.b = p; this.square = e.shiftKey; S.render() },
  up(S, p, e) {
    if (!this.a) return
    const a = this.a
    this.a = null
    const o = S.opts(this.id)
    const b = box(a, p, e.shiftKey)
    if (b.w < 2 && b.h < 2 && type !== 'line') return
    ops.addLayer(S, { name: { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', star: 'Star' }[type] })
    ops.shape(S, type === 'line' ? { type, x: a[0], y: a[1], x2: p[0], y2: p[1], stroke: S.fg, strokeWidth: o.strokeWidth }
      : { type, ...b, fill: o.fill ? S.fg : 'none', stroke: o.strokeOn ? S.bg : 'none', strokeWidth: o.strokeWidth, radius: o.radius, points: o.points })
    S.commit({ rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', star: 'Star' }[type] + ' tool')
  },
  overlay(S, g) {
    if (!this.a) return
    const b = box(this.a, this.b, this.square)
    dashed(g, S, () => (type === 'line' ? (g.moveTo(...this.a), g.lineTo(...this.b)) : type === 'ellipse' ? g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2) : g.rect(b.x, b.y, b.w, b.h)))
  }
})

// Free Transform: handles to scale (corners keep proportions unless Shift), stretch (edges), skew (Ctrl+edge),
// rotate (outside the box; Shift snaps to 15°) and move (inside). Enter applies, Escape cancels.
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
function matrix(t) {
  const { x, y, w, h } = t.box
  const cx = x + w / 2
  const cy = y + h / 2
  return new DOMMatrix().translate(cx + t.tx, cy + t.ty).rotate(t.rot).skewX((Math.atan(t.kx) * 180) / Math.PI).scale(t.sx, t.sy).translate(-cx, -cy)
}
const handlePoint = (t, [hx, hy]) => matrix(t).transformPoint({ x: t.box.x + t.box.w / 2 + (hx * t.box.w) / 2, y: t.box.y + t.box.h / 2 + (hy * t.box.h) / 2 })
/** The pointer in the box's own frame: centred, unrotated, before skew and scale. */
function local(t, [px, py]) {
  const cx = t.box.x + t.box.w / 2 + t.tx
  const cy = t.box.y + t.box.h / 2 + t.ty
  const a = (-t.rot * Math.PI) / 180
  const qx = (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a)
  const qy = (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a)
  return [qx - t.kx * qy, qy, qx]
}
const transformTool = {
  /** Starts on the active layer with its mask, or only on what is selected. The pixels are redrawn from the originals each time. */
  begin(S) {
    const l = ops.paintable(S)
    if (!l) return null
    const sel = S.doc.selection
    const src = sel ? { canvas: { c: ops.copySelection(S), x: 0, y: 0 } } : { canvas: whole(l), ...(l.mask ? { mask: whole(l, 'mask') } : {}) }
    const box = inkBox(src.canvas.c)
    if (!box) { S.status(sel ? 'Nothing is selected on this layer: pick the layer that has it.' : 'This layer is empty: nothing to transform.'); return null }
    let rest = null
    if (sel) {
      rest = cloneCanvas(l.canvas)
      const g = rest.getContext('2d')
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(selectionAlpha(sel), 0, 0)
    }
    box.x += src.canvas.x
    box.y += src.canvas.y
    this.t = { l, src, rest, sel, canvas: l.canvas, mask: l.mask, views: {}, box, tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, kx: 0 }
    S.doc.selection = null
    S.status('Drag the handles: corners scale, edges stretch, Ctrl+edge skews, outside rotates, inside moves. Enter applies, Escape cancels.')
    S.render()
    return this.t
  },
  draw(S) {
    const t = this.t
    for (const key of Object.keys(t.src)) {
      const c = (t.views[key] ??= canvas(S.doc.width, S.doc.height))
      const g = c.getContext('2d')
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, c.width, c.height)
      if (t.rest) g.drawImage(t.rest, 0, 0)
      g.setTransform(matrix(t))
      g.imageSmoothingQuality = 'high'
      g.drawImage(t.src[key].c, t.src[key].x, t.src[key].y)
      t.l[key] = c
    }
    t.changed = true
    t.l.v++
    S.render()
  },
  down(S, p, e) {
    const t = this.t || this.begin(S)
    if (!t) return
    const near = HANDLES.find(h => { const q = handlePoint(t, h); return Math.hypot(q.x - p[0], q.y - p[1]) < 10 / S.zoom })
    const [lx, ly] = local(t, p)
    const inBox = Math.abs(lx) <= (Math.abs(t.sx) * t.box.w) / 2 && Math.abs(ly) <= (Math.abs(t.sy) * t.box.h) / 2
    this.drag = { p, start: { ...t }, handle: near, mode: near ? (near[0] && near[1] ? 'scale' : e.ctrlKey || e.metaKey ? 'skew' : 'stretch') : inBox ? 'move' : 'rotate',
      angle: Math.atan2(p[1] - (t.box.y + t.box.h / 2 + t.ty), p[0] - (t.box.x + t.box.w / 2 + t.tx)) }
  },
  move(S, p, e) {
    const d = this.drag
    const t = this.t
    if (!d || !t) return
    const s0 = d.start
    if (d.mode === 'move') { t.tx = s0.tx + p[0] - d.p[0]; t.ty = s0.ty + p[1] - d.p[1] }
    else if (d.mode === 'rotate') {
      const a = Math.atan2(p[1] - (t.box.y + t.box.h / 2 + t.ty), p[0] - (t.box.x + t.box.w / 2 + t.tx))
      t.rot = s0.rot + ((a - d.angle) * 180) / Math.PI
      if (e.shiftKey) t.rot = Math.round(t.rot / 15) * 15
    } else {
      const [hx, hy] = d.handle
      const [lx, ly, rawX] = local(t, p)
      if (d.mode === 'skew') {
        if (hy) t.kx = rawX / ((hy * t.box.h * t.sy) / 2 || 1)
      } else {
        const nx = hx ? lx / ((hx * t.box.w) / 2) : t.sx
        const ny = hy ? ly / ((hy * t.box.h) / 2) : t.sy
        if (d.mode === 'scale' && !e.shiftKey) { const k = (Math.abs(nx / s0.sx) + Math.abs(ny / s0.sy)) / 2; t.sx = s0.sx * k * Math.sign(nx * s0.sx || 1); t.sy = s0.sy * k * Math.sign(ny * s0.sy || 1) }
        else { t.sx = nx || 0.01; t.sy = ny || 0.01 }
      }
    }
    this.draw(S)
  },
  up() { this.drag = null },
  apply(S) {
    const t = this.t
    if (!t) return
    this.cancel(S)
    if (!t.changed) return
    const m = matrix(t)
    if (t.sel) {
      const g = edit(t.l)
      g.globalCompositeOperation = 'copy'
      g.drawImage(t.rest, 0, 0)
      g.globalCompositeOperation = 'source-over'
      g.imageSmoothingQuality = 'high'
      g.setTransform(m)
      g.drawImage(t.src.canvas.c, 0, 0)
      const picked = canvas(S.doc.width, S.doc.height)
      const pg = picked.getContext('2d')
      pg.setTransform(m)
      pg.drawImage(selectionAlpha(t.sel), 0, 0)
      const a = asImage(picked).data
      combine(S.doc, Uint8Array.from({ length: S.doc.width * S.doc.height }, (_, p) => a[p * 4 + 3]))
    } else transformLayer(t.l, m, S.doc.width, S.doc.height, { from: t.src })
    S.commit('Free Transform')
  },
  cancel(S) {
    const t = this.t
    if (!t) return
    t.l.canvas = t.canvas
    t.l.mask = t.mask
    t.l.v++
    S.doc.selection = t.sel
    this.t = null
    this.drag = null
    S.render()
  },
  onKey(S, e) {
    if (e.key === 'Enter' && this.t) { this.apply(S); return true }
    if (e.key === 'Escape' && this.t) { this.cancel(S); return true }
  },
  dbl(S) { this.apply(S) },
  overlay(S, g) {
    const t = this.t
    if (!t) return
    const pts = HANDLES.map(h => handlePoint(t, h))
    g.save()
    g.lineWidth = 1 / S.zoom
    g.strokeStyle = '#2c67c5'
    g.beginPath()
    ;[0, 2, 4, 6].forEach((i, j) => (j ? g.lineTo(pts[i].x, pts[i].y) : g.moveTo(pts[i].x, pts[i].y)))
    g.closePath()
    g.stroke()
    const s = 7 / S.zoom
    g.fillStyle = '#fff'
    for (const q of pts) { g.fillRect(q.x - s / 2, q.y - s / 2, s, s); g.strokeRect(q.x - s / 2, q.y - s / 2, s, s) }
    g.restore()
  }
}

export const TOOLS = [
  { id: 'move', name: 'Move', key: 'v', group: 'v', icon: '✥', cursor: 'move',
    options: [check('auto', 'Auto-select layer', false)],
    down(S, p) {
      const o = S.opts('move')
      if (o.auto) {
        const hit = [...S.doc.layers.keys()].reverse().find(i => {
          const l = S.doc.layers[i]
          return l.visible && ctx2d(l.canvas).getImageData(Math.floor(p[0]), Math.floor(p[1]), 1, 1).data[3] > 10
        })
        if (hit != null) { S.doc.active = hit; S.refresh() }
      }
      const l = ops.active(S)
      if (!l || l.locked) return S.status(l ? `${l.name} is locked.` : 'No layer to move.')
      this.l = l
      this.a = p
      if (S.doc.selection) {
        // Moving a selection lifts its pixels and drops them where the pointer is released.
        this.float = ops.copySelection(S)
        ops.clear(S, l)
        this.sel = S.doc.selection
      } else if (l.far) this.src = { was: [l.canvas, l.mask], pieces: Object.fromEntries(['canvas', 'mask'].filter(k => l[k]).map(k => [k, whole(l, k)])) }
    },
    move(S, p) {
      if (!this.l) return
      const dx = Math.round(p[0] - this.a[0])
      const dy = Math.round(p[1] - this.a[1])
      if (this.float) this.off = [dx, dy]
      else if (this.src) {
        // Something waits past the edge: show it as it comes in.
        for (const [k, s] of Object.entries(this.src.pieces)) {
          const c = canvas(S.doc.width, S.doc.height)
          c.getContext('2d').drawImage(s.c, s.x + dx, s.y + dy)
          this.l[k] = c
        }
        this.src.to = [dx, dy]
        this.l.v++
      } else { this.l.dx = dx; this.l.dy = dy }
      S.render()
    },
    up(S) {
      if (!this.l) return
      if (this.float) {
        const [dx, dy] = this.off || [0, 0]
        const g = edit(this.l)
        g.drawImage(this.float, dx, dy)
        const shifted = new Uint8Array(S.doc.width * S.doc.height)
        const { mask } = this.sel
        for (let y = 0; y < S.doc.height; y++) for (let x = 0; x < S.doc.width; x++) {
          const sx = x - dx
          const sy = y - dy
          if (sx >= 0 && sy >= 0 && sx < S.doc.width && sy < S.doc.height) shifted[y * S.doc.width + x] = mask[sy * S.doc.width + sx]
        }
        combine(S.doc, shifted)
        this.float = this.off = this.sel = null
      } else {
        if (this.src) { [this.l.canvas, this.l.mask] = this.src.was; [this.l.dx, this.l.dy] = this.src.to || [0, 0]; this.src = null }
        if (!this.l.dx && !this.l.dy) { this.l = null; return S.render() }
        bake(this.l)
      }
      this.l = null
      S.commit('Move')
    },
    overlay(S, g) { if (this.float && this.off) g.drawImage(this.float, ...this.off) } },
  { id: 'transform', name: 'Free Transform', key: 'v', group: 'v', icon: '⤢', cursor: 'default', ...transformTool },
  { id: 'marquee', name: 'Rectangular Marquee', key: 'm', group: 'm', icon: '⬚', cursor: 'crosshair', ...marquee(false) },
  { id: 'ellipseMarquee', name: 'Elliptical Marquee', key: 'm', group: 'm', icon: '◌', cursor: 'crosshair', ...marquee(true) },
  { id: 'lasso', name: 'Lasso', key: 'l', group: 'l', icon: '➰', cursor: 'crosshair', options: [SELECT_MODE],
    down(S, p) { this.pts = [p] },
    move(S, p) { if (this.pts) { this.pts.push(p); S.render() } },
    up(S, p, e) {
      const pts = this.pts
      this.pts = null
      if (!pts || pts.length < 3) return
      const shape = new Path2D()
      pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)))
      shape.closePath()
      selectShape(S.doc, shape, modeOf(S.opts('lasso'), e))
      S.commit('Lasso')
    },
    overlay(S, g) { if (this.pts) dashed(g, S, () => this.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))) } },
  { id: 'polyLasso', name: 'Polygonal Lasso', key: 'l', group: 'l', icon: '⟡', cursor: 'crosshair', options: [SELECT_MODE],
    down(S, p, e) {
      this.pts ??= []
      const first = this.pts[0]
      if (first && this.pts.length > 2 && (e.detail > 1 || Math.hypot(p[0] - first[0], p[1] - first[1]) < 8 / S.zoom)) return this.finish(S, e)
      this.pts.push(p)
      S.render()
    },
    move(S, p) { this.at = p; if (this.pts) S.render() },
    finish(S, e = {}) {
      const pts = this.pts
      this.pts = null
      if (!pts || pts.length < 3) return
      const shape = new Path2D()
      pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)))
      shape.closePath()
      selectShape(S.doc, shape, modeOf(S.opts('polyLasso'), e))
      S.commit('Polygonal Lasso')
    },
    onKey(S, e) { if (e.key === 'Enter') { this.finish(S); return true } if (e.key === 'Escape' && this.pts) { this.pts = null; S.render(); return true } },
    overlay(S, g) { if (this.pts) dashed(g, S, () => [...this.pts, this.at].filter(Boolean).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))) } },
  { id: 'wand', name: 'Magic Wand', key: 'w', group: 'w', icon: '✦', cursor: 'crosshair',
    options: [SELECT_MODE, range('tolerance', 'Tolerance', 0, 255, 32), check('contiguous', 'Contiguous', true), check('all', 'Sample all layers', false)],
    down(S, p, e) {
      const o = S.opts('wand')
      const src = o.all ? asImage(flat(S.doc)) : asImage(ops.active(S).canvas)
      combine(S.doc, similar(src, p[0], p[1], o.tolerance, o.contiguous), modeOf(o, e))
      S.commit('Magic Wand')
    } },
  { id: 'crop', name: 'Crop', key: 'c', group: 'c', icon: '⌗', cursor: 'crosshair',
    options: [choice('ratio', 'Ratio', [['free', 'Free'], ['1', '1:1'], ['0.8', '4:5'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['1.5', '3:2']], 'free')],
    down(S, p) { this.a = p; this.b = p },
    move(S, p) {
      if (!this.a) return
      const r = S.opts('crop').ratio
      if (r !== 'free') { const w = p[0] - this.a[0]; p = [p[0], this.a[1] + Math.sign(p[1] - this.a[1] || 1) * Math.abs(w) / +r] }
      this.b = p
      S.render()
    },
    up(S) { if (this.a) { this.rect = box(this.a, this.b); this.a = null; S.status('Press Enter (or double-click) to crop, Escape to cancel.'); S.render() } },
    onKey(S, e) {
      if (e.key === 'Escape' && this.rect) { this.rect = null; S.render(); return true }
      if (e.key === 'Enter' && this.rect) { this.apply(S); return true }
    },
    apply(S) {
      const r = this.rect
      this.rect = null
      if (!r || r.w < 1 || r.h < 1) return
      const x = Math.max(0, Math.round(r.x))
      const y = Math.max(0, Math.round(r.y))
      const w = Math.min(S.doc.width - x, Math.round(r.w))
      const h = Math.min(S.doc.height - y, Math.round(r.h))
      transformAll(S.doc, w, h, new DOMMatrix([1, 0, 0, 1, -x, -y]), { crop: true })
      S.commit('Crop')
      S.fit()
    },
    dbl(S) { this.apply(S) },
    overlay(S, g) {
      const r = this.a ? box(this.a, this.b) : this.rect
      if (!r) return
      g.save()
      g.fillStyle = 'rgba(0,0,0,.45)'
      g.beginPath(); g.rect(0, 0, S.doc.width, S.doc.height); g.rect(r.x, r.y, r.w, r.h); g.fill('evenodd')
      g.restore()
      dashed(g, S, () => g.rect(r.x, r.y, r.w, r.h))
    } },
  { id: 'eyedropper', name: 'Eyedropper', key: 'i', group: 'i', icon: '⚲', cursor: 'crosshair',
    down(S, p, e) {
      const c = ctx2d(flat(S.doc)).getImageData(Math.floor(p[0]), Math.floor(p[1]), 1, 1).data
      const color = '#' + [c[0], c[1], c[2]].map(v => v.toString(16).padStart(2, '0')).join('')
      e.altKey ? S.setColors(S.fg, color) : S.setColors(color, S.bg)
    } },
  { id: 'heal', name: 'Spot Healing Brush', key: 'j', group: 'j', icon: '✚', cursor: 'none', ...retoucher('heal', [range('size', 'Size', 4, 300, 30), range('strength', 'Strength', 1, 100, 100)]) },
  { id: 'clone', name: 'Clone Stamp', key: 's', group: 's', icon: '⎘', cursor: 'crosshair', ...retoucher('clone', [range('size', 'Size', 2, 500, 40), range('strength', 'Opacity', 1, 100, 100)]) },
  { id: 'brush', name: 'Brush', key: 'b', group: 'b', icon: '🖌', cursor: 'none', options: BRUSH, ...painter('brush') },
  { id: 'pencil', name: 'Pencil', key: 'b', group: 'b', icon: '✎', cursor: 'none', options: [range('size', 'Size', 1, 200, 2), range('opacity', 'Opacity', 1, 100, 100)], ...painter('pencil') },
  { id: 'eraser', name: 'Eraser', key: 'e', group: 'e', icon: '⌫', cursor: 'none', options: BRUSH, ...painter('eraser') },
  { id: 'gradient', name: 'Gradient', key: 'g', group: 'g', icon: '◧', cursor: 'crosshair',
    options: [choice('type', 'Type', [['linear', 'Linear'], ['radial', 'Radial']], 'linear'), check('transparent', 'Foreground to transparent', false), range('opacity', 'Opacity', 1, 100, 100)],
    down(S, p) { this.a = p; this.b = p },
    move(S, p) { if (this.a) { this.b = p; S.render() } },
    up(S, p) {
      if (!this.a) return
      const o = S.opts('gradient')
      const ok = ops.gradient(S, { x1: this.a[0], y1: this.a[1], x2: p[0], y2: p[1], type: o.type, transparent: o.transparent, opacity: o.opacity / 100 })
      this.a = null
      if (ok) S.commit('Gradient')
    },
    overlay(S, g) { if (this.a) dashed(g, S, () => { g.moveTo(...this.a); g.lineTo(...this.b) }) } },
  { id: 'bucket', name: 'Paint Bucket', key: 'g', group: 'g', icon: '🪣', cursor: 'crosshair',
    options: [range('tolerance', 'Tolerance', 0, 255, 32), check('contiguous', 'Contiguous', true), check('all', 'Sample all layers', false)],
    down(S, p) {
      const l = ops.paintable(S)
      if (!l) return
      const o = S.opts('bucket')
      const region = similar(o.all ? asImage(flat(S.doc)) : asImage(l.canvas), p[0], p[1], o.tolerance, o.contiguous)
      const sel = S.doc.selection?.mask
      if (sel) for (let i = 0; i < region.length; i++) region[i] = Math.min(region[i], sel[i])
      const c = document.createElement('canvas')
      c.width = S.doc.width
      c.height = S.doc.height
      const g = c.getContext('2d')
      const img = g.createImageData(c.width, c.height)
      const n = parseInt(S.fg.slice(1), 16)
      for (let i = 0; i < region.length; i++) if (region[i]) { const o4 = i * 4; img.data[o4] = n >> 16; img.data[o4 + 1] = (n >> 8) & 255; img.data[o4 + 2] = n & 255; img.data[o4 + 3] = region[i] }
      g.putImageData(img, 0, 0)
      edit(l).drawImage(c, 0, 0)
      S.commit('Paint Bucket')
    } },
  { id: 'blur', name: 'Blur', key: 'r', group: 'r', icon: '💧', cursor: 'none', ...retoucher('blur', [range('size', 'Size', 2, 400, 40), range('strength', 'Strength', 1, 100, 50)]) },
  { id: 'sharpen', name: 'Sharpen', key: 'r', group: 'r', icon: '△', cursor: 'none', ...retoucher('sharpen', [range('size', 'Size', 2, 400, 40), range('strength', 'Strength', 1, 100, 50)]) },
  { id: 'smudge', name: 'Smudge', key: 'r', group: 'r', icon: '☝', cursor: 'none', ...retoucher('smudge', [range('size', 'Size', 2, 400, 40), range('strength', 'Strength', 1, 100, 50)]) },
  { id: 'liquify', name: 'Liquify', key: 'w', group: 'w', icon: '〰', cursor: 'none',
    ...retoucher('push', [choice('mode', 'Mode', [['push', 'Forward Warp'], ['bloat', 'Bloat'], ['pucker', 'Pucker']], 'push'), range('size', 'Size', 4, 600, 80), range('strength', 'Pressure', 1, 100, 60)]) },
  { id: 'dodge', name: 'Dodge', key: 'o', group: 'o', icon: '◐', cursor: 'none', ...retoucher('dodge', [range('size', 'Size', 2, 400, 60), range('strength', 'Exposure', 1, 100, 50)]) },
  { id: 'burn', name: 'Burn', key: 'o', group: 'o', icon: '◑', cursor: 'none', ...retoucher('burn', [range('size', 'Size', 2, 400, 60), range('strength', 'Exposure', 1, 100, 50)]) },
  { id: 'sponge', name: 'Sponge', key: 'o', group: 'o', icon: '◍', cursor: 'none', ...retoucher('sponge', [choice('mode', 'Mode', [['sponge', 'Saturate'], ['desponge', 'Desaturate']], 'desponge'), range('size', 'Size', 2, 400, 60), range('strength', 'Flow', 1, 100, 50)]) },
  { id: 'colorReplace', name: 'Color Replacement', key: 'b', group: 'b', icon: '🖌', cursor: 'none', ...retoucher('colorReplace', [range('size', 'Size', 2, 400, 40), range('strength', 'Strength', 1, 100, 80)]) },
  { id: 'bgEraser', name: 'Background Eraser', key: 'e', group: 'e', icon: '⌧', cursor: 'none', ...retoucher('bgErase', [range('size', 'Size', 2, 400, 60), range('tolerance', 'Tolerance', 0, 255, 40), range('strength', 'Strength', 1, 100, 100)]) },
  { id: 'magicEraser', name: 'Magic Eraser', key: 'e', group: 'e', icon: '✧', cursor: 'crosshair',
    options: [range('tolerance', 'Tolerance', 0, 255, 32), check('contiguous', 'Contiguous', true)],
    down(S, p) {
      const l = ops.paintable(S)
      if (!l) return
      const o = S.opts('magicEraser'), mask = similar(asImage(l.canvas), p[0], p[1], o.tolerance, o.contiguous), g = edit(l)
      const img = g.getImageData(0, 0, S.doc.width, S.doc.height)
      for (let i = 0; i < mask.length; i++) if (mask[i]) img.data[i * 4 + 3] = img.data[i * 4 + 3] * (1 - mask[i] / 255)
      g.putImageData(img, 0, 0)
      l.v++
      S.commit('Magic Eraser')
    } },
  { id: 'redEye', name: 'Red Eye', key: 'j', group: 'j', icon: '◉', cursor: 'crosshair',
    options: [range('size', 'Pupil size', 4, 200, 30), range('strength', 'Darken amount', 1, 100, 50)],
    down(S, p) {
      const l = ops.paintable(S)
      if (!l) return
      const o = S.opts('redEye'), r = o.size / 2, x0 = Math.max(0, Math.floor(p[0] - r)), y0 = Math.max(0, Math.floor(p[1] - r))
      const w = Math.min(S.doc.width, Math.ceil(p[0] + r)) - x0, h = Math.min(S.doc.height, Math.ceil(p[1] + r)) - y0
      if (w <= 0 || h <= 0) return
      const g = edit(l), area = g.getImageData(x0, y0, w, h), d = area.data, dark = 1 - o.strength / 200
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (Math.hypot(x0 + x - p[0], y0 + y - p[1]) > r) continue
        const i = (y * w + x) * 4, other = (d[i + 1] + d[i + 2]) / 2
        if (d[i] > other * 1.4 && d[i] > 60) { d[i] = other * dark; d[i + 1] *= dark; d[i + 2] *= dark }
      }
      g.putImageData(area, x0, y0)
      l.v++
      S.commit('Red Eye')
    } },
  { id: 'ruler', name: 'Ruler', key: 'i', group: 'i', icon: '📏', cursor: 'crosshair', options: [],
    down(S, p) { this.a = p; this.b = p },
    move(S, p) { if (this.a) { this.b = p; S.render(); S.status(this.read()) } },
    up(S) { if (this.a) { S.measure = { a: this.a, b: this.b }; S.status(this.read()); this.a = null } },
    read() {
      const [x1, y1] = this.a, [x2, y2] = this.b
      return `X ${Math.round(x1)}  Y ${Math.round(y1)}  W ${Math.round(x2 - x1)}  H ${Math.round(y2 - y1)}  A ${(Math.atan2(y1 - y2, x2 - x1) * 180 / Math.PI).toFixed(1)}°  L ${Math.hypot(x2 - x1, y2 - y1).toFixed(1)} px`
    },
    overlay(S, g) {
      const m = this.a ? { a: this.a, b: this.b } : S.measure
      if (!m) return
      g.save(); g.lineWidth = 1.5 / S.zoom; g.strokeStyle = '#0a84ff'
      g.beginPath(); g.moveTo(...m.a); g.lineTo(...m.b); g.stroke(); g.restore()
    } },
  { id: 'pen', name: 'Pen', key: 'p', group: 'p', icon: '✒', cursor: 'crosshair', options: [],
    // Click adds a corner point, drag pulls out a curve handle, clicking the first point closes the path.
    down(S, p) {
      if (!S.pen || S.pen.closed) S.pen = { points: [], closed: false }
      const pts = S.pen.points
      if (pts.length > 2 && Math.hypot(p[0] - pts[0].x, p[1] - pts[0].y) < 8 / S.zoom) { S.pen.closed = true; S.status('Path closed. Use the Paths menu to select, fill or stroke it.'); S.render(); return }
      this.pt = { x: p[0], y: p[1], h: null }
      pts.push(this.pt)
      S.render()
    },
    move(S, p) { if (this.pt && Math.hypot(p[0] - this.pt.x, p[1] - this.pt.y) > 2) { this.pt.h = [p[0], p[1]]; S.render() } },
    up(S) { this.pt = null; S.status(`${S.pen?.points.length || 0} points. Click the first point to close.`) },
    overlay(S, g) {
      if (!S.pen?.points.length) return
      g.save(); g.lineWidth = 1.5 / S.zoom; g.strokeStyle = '#0a84ff'; g.fillStyle = '#fff'
      g.stroke(pathShape(S.pen.points, S.pen.closed))
      const r = 3.5 / S.zoom
      for (const q of S.pen.points) {
        if (q.h) { g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(...q.h); g.stroke(); g.beginPath(); g.arc(q.h[0], q.h[1], r * 0.8, 0, 7); g.fill(); g.stroke() }
        g.fillRect(q.x - r, q.y - r, r * 2, r * 2); g.strokeRect(q.x - r, q.y - r, r * 2, r * 2)
      }
      g.restore()
    } },
  { id: 'text', name: 'Type', key: 't', group: 't', icon: 'T', cursor: 'text',
    options: [choice('font', 'Font', [['system-ui', 'System'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times'], ['Arial', 'Arial'], ['Impact', 'Impact'], ['Courier New', 'Courier'], ['cursive', 'Script']], 'system-ui'),
      range('size', 'Size', 6, 600, 72), choice('weight', 'Weight', [['400', 'Regular'], ['700', 'Bold'], ['900', 'Black']], '700'),
      choice('align', 'Align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], 'left')],
    down(S, p) {
      // Clicking an existing text layer edits it; elsewhere starts a new one.
      const hit = [...S.doc.layers.keys()].reverse().find(i => {
        const l = S.doc.layers[i]
        return l.text && l.visible && ctx2d(l.canvas).getImageData(Math.floor(p[0]), Math.floor(p[1]), 1, 1).data[3] > 0
      })
      S.typeAt(p, hit)
    } },
  { id: 'rectShape', name: 'Rectangle', key: 'u', group: 'u', icon: '▭', cursor: 'crosshair', ...shapeTool('rect') },
  { id: 'ellipseShape', name: 'Ellipse', key: 'u', group: 'u', icon: '◯', cursor: 'crosshair', ...shapeTool('ellipse') },
  { id: 'lineShape', name: 'Line', key: 'u', group: 'u', icon: '╱', cursor: 'crosshair', ...shapeTool('line') },
  { id: 'starShape', name: 'Star', key: 'u', group: 'u', icon: '☆', cursor: 'crosshair', ...shapeTool('star') },
  { id: 'hand', name: 'Hand', key: 'h', group: 'h', icon: '✋', cursor: 'grab',
    down(S, p, e) { this.at = [e.clientX, e.clientY] },
    move(S, p, e) { if (this.at) { S.pan(this.at[0] - e.clientX, this.at[1] - e.clientY); this.at = [e.clientX, e.clientY] } },
    up() { this.at = null } },
  { id: 'zoom', name: 'Zoom', key: 'z', group: 'z', icon: '🔍', cursor: 'zoom-in',
    down(S, p, e) { S.zoomBy(e.altKey ? 1 / 1.5 : 1.5, e) } }
]
for (const t of TOOLS) t.options ??= []
export const tool = id => TOOLS.find(t => t.id === id)

/** The tool a key press picks: the group's first tool, or the next one in the group with Shift. */
export function toolForKey(current, key, shift) {
  const group = TOOLS.filter(t => t.key === key)
  if (!group.length) return null
  const at = group.findIndex(t => t.id === current)
  if (shift) return group[(at + 1) % group.length]
  return at >= 0 ? group[at] : group[0]
}
