// Slides without a screen: themes, layouts, and one slide as DOM for previews, printing and pictures. .pptx is written and read
// in office-ooxml.js.
import { SLIDE_W, slideHeight } from './office-ooxml.js'
import { setHtml } from './office-doc.js'

export const THEMES = {
  light: { name: 'Light', bg: '#ffffff', title: '#111827', text: '#374151', accent: '#2563eb', font: 'Calibri' },
  dark: { name: 'Dark', bg: '#0f172a', title: '#f8fafc', text: '#cbd5e1', accent: '#38bdf8', font: 'Calibri' },
  ocean: { name: 'Ocean', bg: '#e0f2fe', title: '#0c4a6e', text: '#075985', accent: '#0284c7', font: 'Segoe UI' },
  sunset: { name: 'Sunset', bg: '#fff7ed', title: '#9a3412', text: '#7c2d12', accent: '#f97316', font: 'Georgia' },
  forest: { name: 'Forest', bg: '#f0fdf4', title: '#14532d', text: '#166534', accent: '#16a34a', font: 'Calibri' },
  mono: { name: 'Mono', bg: '#fafafa', title: '#000000', text: '#262626', accent: '#525252', font: 'Helvetica' },
  royal: { name: 'Royal', bg: '#1e1b4b', title: '#fde68a', text: '#e0e7ff', accent: '#a78bfa', font: 'Garamond' },
  coral: { name: 'Coral', bg: '#fff1f2', title: '#881337', text: '#9f1239', accent: '#fb7185', font: 'Trebuchet MS' },
  sky: { name: 'Sky glass', bg: '#eef6ff', title: '#1e3a8a', text: '#334155', accent: '#60a5fa', font: 'Segoe UI' }
}
export const SHAPES = { rect: 'Rectangle', round: 'Rounded rectangle', ellipse: 'Oval', triangle: 'Triangle', diamond: 'Diamond', arrow: 'Arrow', chevron: 'Chevron', hexagon: 'Hexagon', star: 'Star', heart: 'Heart', cloud: 'Cloud', plus: 'Plus', pentagon: 'Pentagon', octagon: 'Octagon', trapezoid: 'Trapezoid', parallelogram: 'Parallelogram', left: 'Left arrow', up: 'Up arrow', down: 'Down arrow', callout: 'Callout', line: 'Line' }
const PATHS = {
  rect: 'M0,0H100V100H0Z', round: 'M12,0H88Q100,0 100,12V88Q100,100 88,100H12Q0,100 0,88V12Q0,0 12,0Z', ellipse: 'M50,0A50,50 0 1,1 49.9,0Z', triangle: 'M50,0L100,100H0Z', diamond: 'M50,0L100,50L50,100L0,50Z',
  arrow: 'M0,30H65V0L100,50L65,100V70H0Z', chevron: 'M0,0H75L100,50L75,100H0L25,50Z', hexagon: 'M25,0H75L100,50L75,100H25L0,50Z',
  star: 'M50,0L61,35H98L68,57L79,92L50,70L21,92L32,57L2,35H39Z', heart: 'M50,95C20,70 0,50 0,28C0,10 15,0 28,0C40,0 47,8 50,16C53,8 60,0 72,0C85,0 100,10 100,28C100,50 80,70 50,95Z', line: 'M0,50H100',
  plus: 'M38,0H62V38H100V62H62V100H38V62H0V38H38Z', pentagon: 'M50,0L100,38L81,100H19L0,38Z', octagon: 'M29,0H71L100,29V71L71,100H29L0,71V29Z', trapezoid: 'M25,0H75L100,100H0Z', parallelogram: 'M25,0H100L75,100H0Z', left: 'M100,30H35V0L0,50L35,100V70H100Z', up: 'M30,100V35H0L50,0L100,35H70V100Z', down: 'M30,0V65H0L50,100L100,65H70V0Z', callout: 'M0,0H100V75H42L20,100L22,75H0Z', cloud: 'M25,85C5,85 0,60 15,52C5,30 30,15 42,25C52,5 82,10 80,32C100,35 102,65 85,70C82,88 60,92 52,82C45,92 32,92 25,85Z'
}
export const TRANSITIONS = { none: 'None', fade: 'Fade', push: 'Push', wipe: 'Wipe', zoom: 'Zoom', cover: 'Cover' }
const uid = () => crypto.randomUUID().slice(0, 12)

/** A slide for a layout, styled by the theme. */
export function layoutSlide(layout, t, text = {}) {
  const T = (x, y, w, h, html, size, extra = {}) => ({ id: uid(), type: 'text', x, y, w, h, html, size, color: extra.color || t.text, font: t.font, ...extra })
  const esc = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])
  const list = items => (items?.length ? '<ul>' + items.map(i => `<li>${esc(i)}</li>`).join('') + '</ul>' : '<ul><li>Add a point</li></ul>')
  const title = text.title ?? 'Click to add title'
  const objects = {
    title: [T(80, 170, 800, 110, `<p>${esc(title)}</p>`, 48, { color: t.title, bold: true, align: 'center', valign: 'middle' }), T(160, 300, 640, 60, `<p>${esc(text.subtitle ?? 'Click to add subtitle')}</p>`, 24, { align: 'center' }),
      { id: uid(), type: 'shape', shape: 'rect', x: 400, y: 380, w: 160, h: 6, fill: t.accent }],
    content: [T(60, 36, 840, 80, `<p>${esc(title)}</p>`, 36, { color: t.title, bold: true }), T(60, 130, 840, 370, list(text.bullets), 24)],
    two: [T(60, 36, 840, 80, `<p>${esc(title)}</p>`, 36, { color: t.title, bold: true }), T(60, 130, 410, 370, list(text.left), 22), T(490, 130, 410, 370, list(text.right), 22)],
    comparison: [T(60, 36, 840, 70, `<p>${esc(title)}</p>`, 34, { color: t.title, bold: true }), T(60, 120, 410, 50, `<p>${esc(text.leftTitle ?? 'Option A')}</p>`, 24, { color: t.accent, bold: true }), T(490, 120, 410, 50, `<p>${esc(text.rightTitle ?? 'Option B')}</p>`, 24, { color: t.accent, bold: true }),
      T(60, 175, 410, 320, list(text.left), 20), T(490, 175, 410, 320, list(text.right), 20)],
    section: [{ id: uid(), type: 'shape', shape: 'rect', x: 0, y: 0, w: 24, h: 540, fill: t.accent }, T(80, 200, 800, 120, `<p>${esc(title)}</p>`, 54, { color: t.title, bold: true, valign: 'middle' }), T(80, 320, 800, 50, `<p>${esc(text.subtitle ?? '')}</p>`, 22)],
    titleOnly: [T(60, 36, 840, 80, `<p>${esc(title)}</p>`, 36, { color: t.title, bold: true })],
    quote: [T(120, 140, 720, 200, `<p>“${esc(text.quote ?? title)}”</p>`, 36, { color: t.title, italic: true, align: 'center', valign: 'middle' }), T(120, 360, 720, 50, `<p>${esc(text.author ? '— ' + text.author : '')}</p>`, 20, { align: 'center' })],
    image: [T(60, 36, 840, 70, `<p>${esc(title)}</p>`, 34, { color: t.title, bold: true }), { id: uid(), type: 'shape', shape: 'rect', x: 60, y: 120, w: 840, h: 330, fill: '#e5e7eb', html: '<p>Insert a picture</p>', size: 20, color: '#6b7280', align: 'center', valign: 'middle' }, T(60, 460, 840, 50, `<p>${esc(text.caption ?? 'Caption')}</p>`, 18, { align: 'center' })],
    blank: []
  }[layout] || []
  return { id: uid(), layout, bg: null, transition: 'none', notes: text.notes || '', objects }
}
export const LAYOUTS = { title: 'Title slide', content: 'Title and content', two: 'Two content', comparison: 'Comparison', section: 'Section header', titleOnly: 'Title only', quote: 'Quote', image: 'Picture with caption', blank: 'Blank' }
export const newDeck = (name = 'Presentation', theme = 'light') => ({ kind: 'deck', name, theme, slides: [layoutSlide('title', THEMES[theme], { title: name, subtitle: '' })] })

/** One slide as DOM at a scale (thumbnails, editor, show, print). */
export const themeOf = deck => (deck.theme === 'custom' && deck.customTheme ? deck.customTheme : THEMES[deck.theme] || THEMES.light)
export const EFFECTS = { appear: 'Appear', fade: 'Fade', fly: 'Fly in', wipe: 'Wipe', zoom: 'Zoom' }
export const EMPHASIS = { pulse: 'Pulse', spin: 'Spin', grow: 'Grow/Shrink', teeter: 'Teeter', flash: 'Flash' }
export const EXITS = { appear: 'Disappear', fade: 'Fade out', fly: 'Fly out', wipe: 'Wipe out', zoom: 'Zoom out' }
export const MOTIONS = { right: ['Right', 200, 0], left: ['Left', -200, 0], up: ['Up', 0, -150], down: ['Down', 0, 150] }
export const TRIGGERS = { click: 'On click', with: 'With previous', after: 'After previous' }
const KINDS = { entr: EFFECTS, emph: EMPHASIS, exit: EXITS }
export const animLabel = a => (a.kind === 'path' ? 'Motion path' : (KINDS[a.kind || 'entr'] || EFFECTS)[a.effect] || a.effect) + (a.trigger && a.trigger !== 'click' ? ` (${TRIGGERS[a.trigger]})` : '')

/** Fill or background value: a colour string, `{ grad: { angle, stops: [{ pos, color }], radial } }` or `{ img }`. */
const safeSrc = src => (/^(data:image\/(png|jpe?g|gif|webp);base64,|https:)/i.test(src || '') ? src : '')
export function fillCss(f) {
  if (!f) return ''
  if (typeof f === 'string') return f
  if (f.img) return safeSrc(f.img) ? `center / cover no-repeat url("${safeSrc(f.img)}")` : ''
  if (f.grad?.stops?.length) {
    const stops = f.grad.stops.map(st => `${st.color} ${st.pos}%`).join(', ')
    return f.grad.radial ? `radial-gradient(circle, ${stops})` : `linear-gradient(${((f.grad.angle || 0) + 90) % 360}deg, ${stops})`
  }
  return ''
}

/** Every animation of an object, in the order it was given: `anim` first, then `more`. Each is
 * `{ effect, order, kind: entr|emph|exit|path, trigger: click|with|after, dur, dx, dy }`. */
export const animsOf = o => [...(o.anim ? [o.anim] : []), ...(o.more || [])]
/** The slide's animations in play order, grouped by click. `auto` = the first group starts with the slide. */
export function animGroups(slide) {
  const seq = slide.objects.flatMap(o => animsOf(o).map(a => ({ o, a }))).sort((x, y) => (x.a.order ?? 0) - (y.a.order ?? 0))
  const groups = []
  for (const it of seq) if (!groups.length || (it.a.trigger || 'click') === 'click') groups.push([it]); else groups.at(-1).push(it)
  return { groups, auto: !!seq.length && (seq[0].a.trigger || 'click') !== 'click' }
}
/** Clicks a slide takes before it moves on. */
export const clickCount = slide => { const { groups, auto } = animGroups(slide); return groups.length - (auto ? 1 : 0) }

/** One slide as DOM. The master's objects sit behind every slide. `step` (slide show) is the number of clicks
 * taken: objects show the state after those clicks, and the animations of the last click play, with-previous
 * and after-previous effects timed in sequence. */
export function renderSlide(slide, deck, scale = 1, { edit = false, step = null } = {}) {
  const t = themeOf(deck)
  const box = document.createElement('div')
  box.className = 'sl-slide'
  Object.assign(box.style, { width: SLIDE_W + 'px', height: slideHeight(deck) + 'px', background: fillCss(slide.bg || deck.bg) || t.bg, transform: scale !== 1 ? `scale(${scale})` : '', transformOrigin: '0 0', fontFamily: t.font })
  if (slide !== deck.master) for (const o of deck.master?.objects || []) { const n = renderObject(o, false); n.classList.add('sl-master-obj'); delete n.dataset.id; box.append(n) }
  const { groups, auto } = animGroups(slide)
  const played = step == null ? null : Math.min(groups.length, step + (auto ? 1 : 0))
  const state = new Map()
  for (const o of slide.objects) { const first = animsOf(o).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))[0]; state.set(o, { shown: !first || (first.kind || 'entr') !== 'entr', dx: 0, dy: 0, from: null, play: [] }) }
  if (played != null) groups.slice(0, played).forEach((g, gi) => {
    let start = 0
    let end = 0
    for (const { o, a } of g) {
      const st = state.get(o)
      const kind = a.kind || 'entr'
      const dur = a.dur ?? (kind === 'path' ? 1 : 0.5)
      const at = a.trigger === 'after' ? end : a.trigger === 'with' ? start : 0
      start = at
      end = Math.max(end, at + dur)
      if (gi === played - 1) st.play.push({ a, kind, at, dur, fx: st.dx, fy: st.dy })
      if (kind === 'entr') st.shown = true
      if (kind === 'exit') st.shown = false
      if (kind === 'path') { st.dx += a.dx || 0; st.dy += a.dy || 0 }
    }
  })
  const seqNo = new Map()
  groups.flat().forEach((it, i) => seqNo.has(it.o) || seqNo.set(it.o, i))
  for (const o of slide.objects) {
    const n = renderObject(o, edit)
    const st = state.get(o)
    if (played != null) {
      const playing = st.play.find(p => p.kind === 'exit')
      if (!st.shown && !playing) n.classList.add('sl-anim-hidden')
      if (st.dx || st.dy) n.style.translate = `${st.dx}px ${st.dy}px`
      // One object can have several effects in the click (fade in, then spin): the last one owns the CSS animation.
      const p = st.play.at(-1)
      if (p) {
        n.classList.add(p.kind === 'entr' ? 'anim-' + p.a.effect : p.kind === 'exit' ? 'anim-out-' + p.a.effect : p.kind === 'emph' ? 'anim-emph-' + p.a.effect : 'anim-path')
        n.style.animationDelay = p.at + 's'
        n.style.animationDuration = p.dur + 's'
        if (p.kind === 'path') { n.style.setProperty('--fx', p.fx + 'px'); n.style.setProperty('--fy', p.fy + 'px'); n.style.setProperty('--tx', st.dx + 'px'); n.style.setProperty('--ty', st.dy + 'px') }
        if (p.kind === 'entr' && st.play.length > 1) n.classList.remove('sl-anim-hidden')
      }
    }
    if (edit && seqNo.has(o)) n.append(Object.assign(document.createElement('span'), { className: 'sl-anim-badge', textContent: String(seqNo.get(o) + 1), title: animsOf(o).map(animLabel).join(', ') }))
    box.append(n)
  }
  return box
}
function renderObject(o, edit) {
  const n = document.createElement('div')
  n.className = 'sl-obj sl-' + o.type
  n.dataset.id = o.id
  Object.assign(n.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px', transform: o.rot ? `rotate(${o.rot}deg)` : '', opacity: o.opacity ?? 1 })
  if (o.type === 'image') {
    const img = document.createElement('img')
    img.src = /^data:image\/|^https:/.test(o.src || '') ? o.src : ''
    img.alt = o.alt || ''
    img.draggable = false
    if (o.crop) { const { l = 0, t = 0, r = 0, b = 0 } = o.crop; const [w, h] = [1 - l - r, 1 - t - b]; n.style.overflow = 'hidden'; Object.assign(img.style, { position: 'absolute', objectFit: 'fill', maxWidth: 'none', width: 100 / w + '%', height: 100 / h + '%', left: -100 * l / w + '%', top: -100 * t / h + '%' }) }
    n.append(img)
    return n
  }
  if (o.type === 'shape') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    svg.setAttribute('preserveAspectRatio', 'none')
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', PATHS[o.shape] || PATHS.rect)
    const line = o.shape === 'line'
    const paint = !line && o.fill && typeof o.fill === 'object' ? shapePaint(svg, o.fill) : null
    p.setAttribute('fill', line ? 'none' : paint || (typeof o.fill === 'string' && o.fill) || 'transparent')
    p.setAttribute('stroke', line ? o.stroke || o.fill || '#333' : o.stroke || 'none')
    p.setAttribute('stroke-width', String(o.strokeWidth || (line ? 3 : 2)))
    p.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.append(p)
    n.append(svg)
  }
  if (o.type === 'text' && o.stroke) n.style.border = `${o.strokeWidth || 1}px solid ${o.stroke}`
  if (o.type === 'text' || o.html) {
    const t = document.createElement('div')
    t.className = 'sl-text'
    setHtml(t, o.html || '')
    Object.assign(t.style, { fontSize: (o.size || 24) + 'px', color: o.color || '', fontFamily: o.font || '', fontWeight: o.bold ? '700' : '', fontStyle: o.italic ? 'italic' : '', textAlign: o.align || 'left',
      justifyContent: { middle: 'center', bottom: 'flex-end' }[o.valign] || 'flex-start', background: o.type === 'text' && o.fill ? fillCss(o.fill) : '' })
    if (edit) t.dataset.editable = '1'
    n.append(t)
  }
  return n
}

let paints = 0
/** A gradient or picture fill as an SVG paint server inside `svg`; returns the `url(#…)` to fill with. */
function shapePaint(svg, f) {
  const NS = 'http://www.w3.org/2000/svg'
  const id = 'slp' + ++paints
  const defs = document.createElementNS(NS, 'defs')
  let server
  if (f.img && safeSrc(f.img)) {
    server = document.createElementNS(NS, 'pattern')
    for (const [k, v] of [['patternUnits', 'objectBoundingBox'], ['width', '1'], ['height', '1'], ['patternContentUnits', 'objectBoundingBox']]) server.setAttribute(k, v)
    const img = document.createElementNS(NS, 'image')
    for (const [k, v] of [['href', safeSrc(f.img)], ['width', '1'], ['height', '1'], ['preserveAspectRatio', 'xMidYMid slice']]) img.setAttribute(k, v)
    server.append(img)
  } else if (f.grad?.stops?.length) {
    server = document.createElementNS(NS, f.grad.radial ? 'radialGradient' : 'linearGradient')
    if (!f.grad.radial) server.setAttribute('gradientTransform', `rotate(${f.grad.angle || 0} .5 .5)`)
    for (const st of f.grad.stops) { const s = document.createElementNS(NS, 'stop'); s.setAttribute('offset', st.pos + '%'); s.setAttribute('stop-color', st.color); server.append(s) }
  } else return null
  server.id = id
  defs.append(server)
  svg.append(defs)
  return `url(#${id})`
}
