// Image Studio (Beta): images drawn from shapes, gradients and type, not generated pixels. The model designs a
// layer list (JSON); the studio draws it layer by layer so the person watches it being built, then every layer
// stays editable: move it by dragging, change colours, gradients, text and size, add or delete layers, ask for
// changes in words, undo, and export PNG or SVG. No watermark; nothing is uploaded except the prompt.

const SIZES = { square: [1080, 1080], story: [1080, 1920], wide: [1920, 1080], poster: [1240, 1754] }
const KEY = 'ocade.studio'

export const DESIGN_BRIEF = `You are a graphic designer. Design an image as layers drawn on a canvas. Reply with JSON only:
{"width":1080,"height":1080,"background":FILL,"layers":[LAYER,...]}
FILL is a colour "#rrggbb" or a gradient {"from":"#rrggbb","to":"#rrggbb","angle":0-360}.
LAYER is one of:
{"type":"rect","x":0,"y":0,"w":100,"h":100,"fill":FILL,"radius":0,"opacity":1,"rotate":0}
{"type":"ellipse","x":0,"y":0,"w":100,"h":100,"fill":FILL,"opacity":1}
{"type":"text","x":0,"y":0,"text":"…","size":64,"weight":700,"font":"system-ui","fill":"#rrggbb","align":"left|center|right","opacity":1}
{"type":"line","x":0,"y":0,"x2":100,"y2":100,"stroke":"#rrggbb","width":4}
{"type":"polygon","points":[[x,y],…],"fill":FILL,"opacity":1}
Use 6 to 30 layers, a clear focal point, generous spacing, a harmonious palette, readable contrast, and real words.
Coordinates are pixels from the top-left. Name each layer with a short "name".`

/** The first JSON object in a model answer, or null. */
export function design(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const d = JSON.parse(text.slice(start, end + 1))
    if (!Array.isArray(d.layers)) return null
    d.width = Math.min(4000, Math.max(64, +d.width || 1080))
    d.height = Math.min(4000, Math.max(64, +d.height || 1080))
    d.layers = d.layers.slice(0, 200).filter(l => ['rect', 'ellipse', 'text', 'line', 'polygon'].includes(l?.type))
    return d
  } catch {
    return null
  }
}

function paint(g, fill, box) {
  if (!fill || typeof fill === 'string') return fill || '#000'
  const a = ((+fill.angle || 0) * Math.PI) / 180
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const r = Math.hypot(box.w, box.h) / 2
  const grad = g.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r)
  grad.addColorStop(0, fill.from || '#000')
  grad.addColorStop(1, fill.to || '#fff')
  return grad
}

const bounds = l => l.type === 'line' ? { x: Math.min(l.x, l.x2), y: Math.min(l.y, l.y2), w: Math.abs(l.x2 - l.x) || 1, h: Math.abs(l.y2 - l.y) || 1 }
  : l.type === 'polygon' ? (() => { const xs = l.points.map(p => p[0]); const ys = l.points.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } })()
    : l.type === 'text' ? { x: l.align === 'center' ? l.x - (l.text.length * (l.size || 48)) / 4 : l.align === 'right' ? l.x - (l.text.length * (l.size || 48)) / 2 : l.x, y: l.y - (l.size || 48), w: (l.text.length * (l.size || 48)) / 2, h: (l.size || 48) * 1.2 }
      : { x: l.x, y: l.y, w: l.w, h: l.h }

/** Draws a design onto a 2D context; `upto` limits how many layers are drawn (for the build-up animation). */
export function draw(g, d, upto = d.layers.length, selected = -1) {
  g.save()
  g.clearRect(0, 0, d.width, d.height)
  g.fillStyle = paint(g, d.background || '#ffffff', { x: 0, y: 0, w: d.width, h: d.height })
  g.fillRect(0, 0, d.width, d.height)
  d.layers.slice(0, upto).forEach((l, i) => {
    g.save()
    g.globalAlpha = l.opacity ?? 1
    const b = bounds(l)
    if (l.rotate) {
      g.translate(b.x + b.w / 2, b.y + b.h / 2)
      g.rotate((l.rotate * Math.PI) / 180)
      g.translate(-(b.x + b.w / 2), -(b.y + b.h / 2))
    }
    g.fillStyle = paint(g, l.fill, b)
    if (l.type === 'rect') {
      g.beginPath()
      g.roundRect(l.x, l.y, l.w, l.h, l.radius || 0)
      g.fill()
    } else if (l.type === 'ellipse') {
      g.beginPath()
      g.ellipse(l.x + l.w / 2, l.y + l.h / 2, Math.abs(l.w / 2), Math.abs(l.h / 2), 0, 0, Math.PI * 2)
      g.fill()
    } else if (l.type === 'text') {
      g.font = `${l.weight || 400} ${l.size || 48}px ${l.font || 'system-ui'}, sans-serif`
      g.textAlign = l.align || 'left'
      g.textBaseline = 'alphabetic'
      g.fillText(String(l.text ?? ''), l.x, l.y)
    } else if (l.type === 'line') {
      g.strokeStyle = l.stroke || '#000'
      g.lineWidth = l.width || 2
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(l.x, l.y)
      g.lineTo(l.x2, l.y2)
      g.stroke()
    } else if (l.type === 'polygon' && l.points?.length > 2) {
      g.beginPath()
      l.points.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.closePath()
      g.fill()
    }
    g.restore()
    if (i === selected) {
      g.save()
      g.strokeStyle = '#2c67c5'
      g.lineWidth = Math.max(2, d.width / 400)
      g.setLineDash([12, 8])
      g.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12)
      g.restore()
    }
  })
  g.restore()
}

/** The design as SVG text. */
export function svg(d) {
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  const defs = []
  const fill = (f, id) => {
    if (!f || typeof f === 'string') return esc(f || '#000')
    defs.push(`<linearGradient id="g${id}" gradientTransform="rotate(${+f.angle || 0} .5 .5)"><stop offset="0" stop-color="${esc(f.from)}"/><stop offset="1" stop-color="${esc(f.to)}"/></linearGradient>`)
    return `url(#g${id})`
  }
  const body = d.layers.map((l, i) => {
    const o = `opacity="${l.opacity ?? 1}"`
    if (l.type === 'rect') return `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="${l.radius || 0}" fill="${fill(l.fill, i)}" ${o}/>`
    if (l.type === 'ellipse') return `<ellipse cx="${l.x + l.w / 2}" cy="${l.y + l.h / 2}" rx="${Math.abs(l.w / 2)}" ry="${Math.abs(l.h / 2)}" fill="${fill(l.fill, i)}" ${o}/>`
    if (l.type === 'text') return `<text x="${l.x}" y="${l.y}" font-size="${l.size || 48}" font-weight="${l.weight || 400}" font-family="${esc(l.font || 'system-ui')}, sans-serif" text-anchor="${{ center: 'middle', right: 'end' }[l.align] || 'start'}" fill="${fill(l.fill, i)}" ${o}>${esc(l.text)}</text>`
    if (l.type === 'line') return `<line x1="${l.x}" y1="${l.y}" x2="${l.x2}" y2="${l.y2}" stroke="${esc(l.stroke || '#000')}" stroke-width="${l.width || 2}" stroke-linecap="round"/>`
    return `<polygon points="${(l.points || []).map(p => p.join(',')).join(' ')}" fill="${fill(l.fill, i)}" ${o}/>`
  }).join('')
  const bg = fill(d.background || '#fff', 'bg')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d.width}" height="${d.height}" viewBox="0 0 ${d.width} ${d.height}"><defs>${defs.join('')}</defs><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`
}

export async function studioPage(root, ctx, query = '') {
  const { el, say, api } = ctx
  let d = JSON.parse(localStorage.getItem(KEY) || 'null') || { width: 1080, height: 1080, background: { from: '#dbeafe', to: '#f5f3ff', angle: 135 }, layers: [] }
  let selected = -1
  const history = []
  const canvas = el('canvas', { className: 'studio-canvas', ariaLabel: 'Image canvas' })
  const g = canvas.getContext('2d')
  const layers = el('ol', { className: 'studio-layers', ariaLabel: 'Layers' })
  const props = el('div', { className: 'studio-props' })
  const prompt = el('textarea', { rows: 2, placeholder: 'Describe the image, or a change: “make the title bigger and gold”', ariaLabel: 'Describe the image' })
  const status = el('p', { className: 'muted', role: 'status' })
  const keep = () => localStorage.setItem(KEY, JSON.stringify(d))
  const snapshot = () => history.push(JSON.stringify(d))
  const render = () => {
    canvas.width = d.width
    canvas.height = d.height
    draw(g, d, d.layers.length, selected)
    layers.replaceChildren(...d.layers.map((l, i) => el('li', {}, el('button', { type: 'button', ariaCurrent: i === selected ? 'true' : undefined,
      textContent: l.name || (l.type === 'text' ? `Text “${String(l.text).slice(0, 18)}”` : l.type), onclick: () => { selected = i; render() } }))).reverse())
    drawProps()
  }
  const field = (label, value, set, type = 'text') => {
    const input = el('input', { type, value: value ?? '', ariaLabel: label, onchange: () => { snapshot(); set(type === 'number' ? +input.value : input.value); keep(); render() } })
    return el('label', { className: 'studio-field' }, el('span', { textContent: label }), input)
  }
  const colour = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : typeof v === 'object' && v?.from ? v.from : '#000000')
  const drawProps = () => {
    const l = d.layers[selected]
    if (!l) return props.replaceChildren(el('p', { className: 'muted', textContent: 'Select a layer to edit it, or drag on the image to move it.' }),
      field('Background from', colour(d.background), v => (d.background = { ...(typeof d.background === 'object' ? d.background : { angle: 135 }), from: v, to: typeof d.background === 'object' ? d.background.to : v }), 'color'),
      field('Background to', typeof d.background === 'object' ? d.background.to : colour(d.background), v => (d.background = { ...(typeof d.background === 'object' ? d.background : { from: colour(d.background), angle: 135 }), to: v }), 'color'))
    const gradient = typeof l.fill === 'object' && l.fill
    props.replaceChildren(
      l.type === 'text' ? field('Text', l.text, v => (l.text = v)) : '',
      l.type === 'text' ? field('Size', l.size, v => (l.size = v), 'number') : '',
      l.type !== 'line' ? field(gradient ? 'Colour from' : 'Colour', colour(l.fill), v => (l.fill = gradient ? { ...gradient, from: v } : v), 'color') : field('Colour', l.stroke, v => (l.stroke = v), 'color'),
      gradient ? field('Colour to', gradient.to, v => (l.fill = { ...gradient, to: v }), 'color') : '',
      l.type !== 'line' ? el('button', { type: 'button', className: 'btn small', textContent: gradient ? 'Solid colour' : 'Make gradient', onclick: () => { snapshot(); l.fill = gradient ? gradient.from : { from: colour(l.fill), to: '#ffffff', angle: 90 }; keep(); render() } }) : '',
      field('Opacity', l.opacity ?? 1, v => (l.opacity = Math.max(0, Math.min(1, v))), 'number'),
      'w' in l ? field('Width', l.w, v => (l.w = v), 'number') : '', 'h' in l ? field('Height', l.h, v => (l.h = v), 'number') : '',
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small', textContent: 'Bring forward', onclick: () => { if (selected < d.layers.length - 1) { snapshot(); [d.layers[selected], d.layers[selected + 1]] = [d.layers[selected + 1], d.layers[selected]]; selected++; keep(); render() } } }),
        el('button', { type: 'button', className: 'btn small danger', textContent: 'Delete layer', onclick: () => { snapshot(); d.layers.splice(selected, 1); selected = -1; keep(); render() } })))
  }
  // Dragging on the image moves the topmost layer under the pointer.
  const at = e => {
    const r = canvas.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * d.width, ((e.clientY - r.top) / r.height) * d.height]
  }
  canvas.onpointerdown = e => {
    const [x, y] = at(e)
    selected = d.layers.map((l, i) => [l, i]).reverse().find(([l]) => { const b = bounds(l); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h })?.[1] ?? -1
    render()
    if (selected < 0) return
    snapshot()
    canvas.setPointerCapture(e.pointerId)
    let [px, py] = [x, y]
    canvas.onpointermove = m => {
      const [nx, ny] = at(m)
      const l = d.layers[selected]
      const dx = nx - px
      const dy = ny - py
      ;[px, py] = [nx, ny]
      if (l.type === 'polygon') l.points = l.points.map(([a, b]) => [a + dx, b + dy])
      else { l.x += dx; l.y += dy; if (l.type === 'line') { l.x2 += dx; l.y2 += dy } }
      draw(g, d, d.layers.length, selected)
    }
    canvas.onpointerup = () => { canvas.onpointermove = null; keep(); render() }
  }
  const add = layer => { snapshot(); d.layers.push(layer); selected = d.layers.length - 1; keep(); render() }
  const build = async () => {
    const text = prompt.value.trim()
    if (!text) return
    status.textContent = 'Designing…'
    try {
      const change = d.layers.length ? `\nCurrent design (change it as asked, keep what works):\n${JSON.stringify(d).slice(0, 60_000)}` : ''
      const { text: answer } = await api('chat', { messages: [{ role: 'user', text: `${DESIGN_BRIEF}${change}\n\nRequest: ${text}` }], model: ctx.prefs().model })
      const next = design(answer || '')
      if (!next) return (status.textContent = 'The design could not be read. Try again or rephrase.')
      snapshot()
      d = next
      selected = -1
      keep()
      prompt.value = ''
      // Watch it being built: one layer at a time.
      canvas.width = d.width
      canvas.height = d.height
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      for (let i = 0; i <= d.layers.length && !still; i++) {
        draw(g, d, i)
        status.textContent = `Drawing layer ${i} of ${d.layers.length}…`
        await new Promise(r => setTimeout(r, 90))
      }
      status.textContent = `${d.layers.length} layers. Click any layer to edit it.`
      render()
    } catch (e) {
      status.textContent = e.status === 429 ? 'The usage limit for this window is reached.' : 'Could not design right now: ' + e.message
    }
  }
  const save = (name, blob) => {
    const a = el('a', { href: URL.createObjectURL(blob), download: name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const size = el('select', { ariaLabel: 'Canvas size', onchange: () => { snapshot(); [d.width, d.height] = SIZES[size.value]; keep(); render() } },
    ...Object.entries({ square: 'Square 1080', story: 'Story 1080×1920', wide: 'Wide 1920×1080', poster: 'Poster A4' }).map(([v, t]) => el('option', { value: v, textContent: t })))
  root.append(el('div', { className: 'studio' },
    el('div', { className: 'studio-tools', role: 'toolbar', ariaLabel: 'Add' },
      size,
      el('button', { type: 'button', className: 'btn small', textContent: 'Text', onclick: () => add({ type: 'text', name: 'Text', x: d.width / 2, y: d.height / 2, text: 'Your text', size: 96, weight: 700, fill: '#111111', align: 'center' }) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Rectangle', onclick: () => add({ type: 'rect', name: 'Rectangle', x: d.width * 0.3, y: d.height * 0.3, w: d.width * 0.4, h: d.height * 0.2, radius: 24, fill: '#2c67c5' }) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Circle', onclick: () => add({ type: 'ellipse', name: 'Circle', x: d.width * 0.35, y: d.height * 0.35, w: d.width * 0.3, h: d.width * 0.3, fill: { from: '#f472b6', to: '#8b5cf6', angle: 45 } }) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Line', onclick: () => add({ type: 'line', name: 'Line', x: d.width * 0.2, y: d.height * 0.8, x2: d.width * 0.8, y2: d.height * 0.8, stroke: '#111111', width: 6 }) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Undo', onclick: () => { if (history.length) { d = JSON.parse(history.pop()); selected = -1; keep(); render() } } }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Export PNG', onclick: () => { draw(g, d); canvas.toBlob(b => save('ocade-image.png', b)); render() } }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Export SVG', onclick: () => save('ocade-image.svg', new Blob([svg(d)], { type: 'image/svg+xml' })) })),
    el('div', { className: 'studio-main' }, el('div', { className: 'studio-stage' }, canvas), el('aside', { className: 'studio-side' }, el('h3', { textContent: 'Layers' }), layers, props)),
    el('div', { className: 'studio-ask' }, prompt, el('button', { type: 'button', className: 'btn primary', textContent: 'Design', onclick: build }), status)))
  prompt.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); build() } }
  render()
  const q = new URLSearchParams(query).get('q')
  if (q) { prompt.value = q; build() }
  else if (!d.layers.length) say('Describe an image, or add text and shapes from the toolbar.')
}
