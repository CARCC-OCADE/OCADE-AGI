// OCADE Slides: a PowerPoint/Google Slides-class deck editor. Slides of text boxes, shapes, pictures and charts on
// a 16:9 canvas; layouts and themes; drag, resize and rotate with snapping guides; arrange and align; speaker notes;
// transitions; a full-screen slide show with presenter view; .pptx in and out, and PDF. AI drafts whole decks.
import { writePptx, readPptx, SLIDE_W, slideHeight } from './office-ooxml.js'
import { sanitize, setHtml, cssOf, printHtml } from './office-doc.js'
import { moreSlides } from './office-slides-more.js'
import { makeRibbon, makeGroup, commandIcon } from './office-ribbon.js'
import { chartSvg, svgToPng, CHARTS } from './office-chart.js'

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

export function slidesEditor(root, ctx, file, persist) {
  const { el, say, ask } = ctx
  let pressed = null // the command just used: its menu opens under it
  const openMenu = (anchor, items) => ctx.openMenu(anchor === ribbon && pressed?.isConnected ? pressed : anchor, items)
  const deck = file.data
  deck.theme ||= 'light'
  if (!deck.slides.length) deck.slides.push(layoutSlide('title', themeOf(deck)))
  deck.master ||= { objects: [] }
  let masterMode = false
  let current = 0
  let selected = new Set()
  let editingText = null
  let clipboard = null
  const undo = []
  const redo = []
  const theme = () => themeOf(deck)
  const SLIDE_H = slideHeight(deck)
  const slide = () => (masterMode ? deck.master : deck.slides[current])
  const objs = () => slide().objects.filter(o => selected.has(o.id))

  let timer
  const save = () => { clearTimeout(timer); timer = setTimeout(() => persist(file), 400) }
  const snap = () => JSON.stringify({ slides: deck.slides, theme: deck.theme, current })
  const change = (fn, label) => { undo.push(snap()); if (undo.length > 100) undo.shift(); redo.length = 0; const out = fn(); save(); draw(); return out }
  const restore = s => { const o = JSON.parse(s); deck.slides = o.slides; deck.theme = o.theme; current = Math.min(o.current, deck.slides.length - 1); selected.clear(); save(); draw() }
  const doUndo = () => { const s = undo.pop(); if (s) { redo.push(snap()); restore(s) } }
  const doRedo = () => { const s = redo.pop(); if (s) { undo.push(snap()); restore(s) } }

  const thumbs = el('ol', { className: 'sl-thumbs', ariaLabel: 'Slides' })
  const stage = el('div', { className: 'sl-stage', tabIndex: 0, ariaLabel: 'Slide editor. Arrow keys move the selection; Delete removes it.' })
  const stageWrap = el('div', { className: 'sl-stage-wrap' }, stage)
  const notes = el('textarea', { className: 'sl-notes', placeholder: 'Click to add speaker notes', ariaLabel: 'Speaker notes', oninput: () => { slide().notes = notes.value; save() } })
  const ribbon = el('div', { className: 'office-ribbon' })
  const status = el('div', { className: 'doc-status' })
  let scale = 1

  // ---------- drawing ----------
  function draw() {
    current = Math.max(0, Math.min(current, deck.slides.length - 1))
    drawThumbs()
    drawStage()
    if (document.activeElement !== notes) notes.value = slide().notes || ''
    status.textContent = `${masterMode ? 'Editing the slide master (shown behind every slide)   ' : ''}Slide ${current + 1} of ${deck.slides.length}   Theme: ${theme().name}${selected.size ? `   ${selected.size} selected` : ''}`
  }
  function drawThumbs() {
    thumbs.replaceChildren(...deck.slides.map((s, i) => {
      const li = el('li', { className: 'sl-thumb' + (i === current ? ' on' : '') + (s.hidden ? ' hidden-slide' : ''), draggable: true, tabIndex: 0, ariaLabel: `Slide ${i + 1}`, ariaCurrent: i === current ? 'true' : undefined,
        onclick: () => { commitText(); current = i; selected.clear(); draw() }, onkeydown: e => { if (e.key === 'Delete') delSlide(i); if (e.key === 'ArrowDown' && i < deck.slides.length - 1) { current = i + 1; draw(); thumbs.children[current]?.focus() } if (e.key === 'ArrowUp' && i) { current = i - 1; draw(); thumbs.children[current]?.focus() } },
        oncontextmenu: e => { e.preventDefault(); openMenu(e.currentTarget, [{ text: 'New slide after', run: () => addSlide('content', i + 1) }, { text: 'Duplicate', run: () => dupSlide(i) }, { text: s.hidden ? 'Show slide' : 'Hide slide', run: () => change(() => (s.hidden = !s.hidden)) }, { text: 'Delete', danger: true, run: () => delSlide(i) }]) } },
      el('span', { className: 'sl-num', textContent: i + 1 }), el('div', { className: 'sl-mini', style: `height:${160 * SLIDE_H / SLIDE_W}px` }, renderSlide(s, deck, 160 / SLIDE_W)))
      li.ondragstart = e => e.dataTransfer.setData('text/slide', String(i))
      li.ondragover = e => e.preventDefault()
      li.ondrop = e => { e.preventDefault(); const from = +e.dataTransfer.getData('text/slide'); if (Number.isNaN(from) || from === i) return; change(() => { const [s2] = deck.slides.splice(from, 1); deck.slides.splice(i, 0, s2); current = i }, 'Move slide') }
      return li
    }), el('li', {}, el('button', { type: 'button', className: 'btn small', textContent: '+ New slide', onclick: () => addSlide('content') })))
  }
  function drawStage() {
    const avail = Math.max(200, stageWrap.clientWidth - 24)
    const availH = Math.max(120, stageWrap.clientHeight - 24)
    scale = Math.min(avail / SLIDE_W, availH / SLIDE_H, 2)
    stage.style.width = SLIDE_W * scale + 'px'
    stage.style.height = SLIDE_H * scale + 'px'
    const view = renderSlide(slide(), deck, scale, { edit: true })
    for (const n of view.children) if (selected.has(n.dataset.id)) n.classList.add('sel')
    stage.replaceChildren(view)
    // Handles for a single selection; a frame for several.
    const sel = objs()
    if (sel.length === 1) {
      const o = sel[0]
      const h = el('div', { className: 'sl-handles', style: `left:${o.x * scale}px;top:${o.y * scale}px;width:${o.w * scale}px;height:${o.h * scale}px;transform:rotate(${o.rot || 0}deg)` })
      for (const d of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) h.append(el('span', { className: 'sl-h ' + d, onpointerdown: e => startResize(e, o, d) }))
      h.append(el('span', { className: 'sl-h rot', title: 'Rotate', onpointerdown: e => startRotate(e, o) }))
      stage.append(h)
    }
  }
  new ResizeObserver(() => drawStage()).observe(stageWrap)

  // ---------- pointer: select, move with snapping, resize, rotate ----------
  const toSlide = e => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale } }
  const guides = []
  const showGuides = lines => { for (const g of guides.splice(0)) g.remove(); for (const l of lines) { const g = el('div', { className: 'sl-guide ' + l.axis, style: l.axis === 'v' ? `left:${l.at * scale}px` : `top:${l.at * scale}px` }); stage.append(g); guides.push(g) } }
  const snapMove = (moving, dx, dy) => {
    const others = slide().objects.filter(o => !selected.has(o.id))
    const xs = [0, SLIDE_W / 2, SLIDE_W, ...others.flatMap(o => [o.x, o.x + o.w / 2, o.x + o.w])]
    const ys = [0, SLIDE_H / 2, SLIDE_H, ...others.flatMap(o => [o.y, o.y + o.h / 2, o.y + o.h])]
    const b = { x: Math.min(...moving.map(m => m.x0)) + dx, y: Math.min(...moving.map(m => m.y0)) + dy }
    const w = Math.max(...moving.map(m => m.x0 + m.o.w)) - Math.min(...moving.map(m => m.x0))
    const hh = Math.max(...moving.map(m => m.y0 + m.o.h)) - Math.min(...moving.map(m => m.y0))
    const lines = []
    let sx = 0
    let sy = 0
    for (const [edge, off] of [[b.x, 0], [b.x + w / 2, w / 2], [b.x + w, w]]) { const hit = xs.find(x => Math.abs(x - edge) < 6); if (hit != null && !sx) { sx = hit - edge; lines.push({ axis: 'v', at: hit }); void off } }
    for (const [edge] of [[b.y], [b.y + hh / 2], [b.y + hh]]) { const hit = ys.find(y => Math.abs(y - edge) < 6); if (hit != null && !sy) { sy = hit - edge; lines.push({ axis: 'h', at: hit }) } }
    showGuides(lines)
    return [dx + sx, dy + sy]
  }
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('.sl-h')) return
    const node = e.target.closest('.sl-obj')
    if (editingText && node?.dataset.id === editingText.id) return
    commitText()
    stage.focus({ preventScroll: true })
    if (!node) { selected.clear(); drawStage(); return marquee(e) }
    const id = node.dataset.id
    // A second press on the same object within 450 ms starts typing in it (dblclick is unreliable under capture).
    if (lastPress.id === id && Date.now() - lastPress.at < 450 && !e.shiftKey) { e.preventDefault(); lastPress = {}; editText(id); return }
    lastPress = { id, at: Date.now() }
    if (e.shiftKey) { selected.has(id) ? selected.delete(id) : selected.add(id) } else if (!selected.has(id)) selected = new Set([id])
    const start = toSlide(e)
    const moving = objs().map(o => ({ o, x0: o.x, y0: o.y }))
    const before = snap()
    let moved = false
    stage.setPointerCapture(e.pointerId)
    const move = m => {
      const p = toSlide(m)
      let dx = p.x - start.x
      let dy = p.y - start.y
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      if (!m.altKey) [dx, dy] = snapMove(moving, dx, dy)
      for (const mv of moving) { mv.o.x = Math.round(mv.x0 + dx); mv.o.y = Math.round(mv.y0 + dy) }
      drawStage()
    }
    const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); showGuides([]); if (moved) { undo.push(before); redo.length = 0; save(); drawThumbs() } }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerup', up)
    drawStage()
  })
  const marquee = e => {
    const start = toSlide(e)
    const box = el('div', { className: 'sl-marquee' })
    stage.append(box)
    stage.setPointerCapture(e.pointerId)
    const move = m => { const p = toSlide(m); const x = Math.min(p.x, start.x); const y = Math.min(p.y, start.y); Object.assign(box.style, { left: x * scale + 'px', top: y * scale + 'px', width: Math.abs(p.x - start.x) * scale + 'px', height: Math.abs(p.y - start.y) * scale + 'px' }) }
    const up = m => {
      stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up)
      const p = toSlide(m)
      const r = { x1: Math.min(p.x, start.x), y1: Math.min(p.y, start.y), x2: Math.max(p.x, start.x), y2: Math.max(p.y, start.y) }
      if (r.x2 - r.x1 > 4) selected = new Set(slide().objects.filter(o => o.x >= r.x1 && o.y >= r.y1 && o.x + o.w <= r.x2 && o.y + o.h <= r.y2).map(o => o.id))
      box.remove()
      drawStage()
    }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerup', up)
  }
  function startResize(e, o, dir) {
    e.stopPropagation(); e.preventDefault()
    const start = toSlide(e)
    const o0 = { ...o }
    const before = snap()
    const ratio = o.w / o.h
    stage.setPointerCapture(e.pointerId)
    const move = m => {
      const p = toSlide(m)
      const dx = p.x - start.x
      const dy = p.y - start.y
      if (dir.includes('e')) o.w = Math.max(10, o0.w + dx)
      if (dir.includes('s')) o.h = Math.max(6, o0.h + dy)
      if (dir.includes('w')) { o.w = Math.max(10, o0.w - dx); o.x = o0.x + o0.w - o.w }
      if (dir.includes('n')) { o.h = Math.max(6, o0.h - dy); o.y = o0.y + o0.h - o.h }
      if ((m.shiftKey || o.type === 'image') && dir.length === 2) { o.h = o.w / ratio; if (dir.includes('n')) o.y = o0.y + o0.h - o.h }
      for (const k of ['x', 'y', 'w', 'h']) o[k] = Math.round(o[k])
      drawStage()
    }
    const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); undo.push(before); redo.length = 0; save(); drawThumbs() }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerup', up)
  }
  function startRotate(e, o) {
    e.stopPropagation(); e.preventDefault()
    const before = snap()
    const cx = o.x + o.w / 2
    const cy = o.y + o.h / 2
    stage.setPointerCapture(e.pointerId)
    const move = m => { const p = toSlide(m); let a = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90; if (m.shiftKey) a = Math.round(a / 15) * 15; o.rot = Math.round(((a % 360) + 360) % 360); drawStage() }
    const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); undo.push(before); redo.length = 0; save(); drawThumbs() }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerup', up)
  }
  // Double-click a text box or shape to type in it.
  let lastPress = {}
  stage.addEventListener('dblclick', e => {
    const node = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest?.('.sl-stage .sl-obj')).find(Boolean)
    if (node && editingText?.id !== node.dataset.id) editText(node.dataset.id)
  })
  function editText(id) {
    const node = stage.querySelector(`.sl-obj[data-id="${id}"]`)
    if (!node) return
    const o = slide().objects.find(x => x.id === id)
    if (!o || o.type === 'image') return
    selected = new Set([id])
    if (!node.querySelector('.sl-text')) o.html = '<p></p>'
    drawStage()
    const t = stage.querySelector(`[data-id="${o.id}"] .sl-text`)
    editingText = o
    editingText.before = snap()
    t.contentEditable = 'true'
    const focusText = () => { t.focus(); const r = document.createRange(); r.selectNodeContents(t); const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
    focusText()
    setTimeout(() => { if (document.activeElement !== t && t.isConnected) focusText() })
    t.addEventListener('input', () => { o.html = sanitize(t.innerHTML) })
    // Leaving the text box (clicking the notes, the ribbon's fields, anywhere else) finishes the edit.
    t.addEventListener('blur', () => setTimeout(() => { if (editingText === o && !t.contains(document.activeElement) && !ribbon.contains(document.activeElement)) { commitText(); drawStage() } }, 0))
  }
  function commitText() {
    if (!editingText) return
    const o = editingText
    const node = stage.querySelector(`[data-id="${o.id}"] .sl-text`)
    if (node) o.html = sanitize(node.innerHTML)
    undo.push(o.before); delete o.before
    editingText = null
    save()
    drawThumbs()
  }
  const execText = (cmd, v) => { if (editingText) { document.execCommand('styleWithCSS', false, false); document.execCommand(cmd, false, v); const node = stage.querySelector(`[data-id="${editingText.id}"] .sl-text`); editingText.html = sanitize(node.innerHTML); save() } }

  // ---------- keyboard ----------
  stage.addEventListener('keydown', e => {
    if (editingText) { if (e.key === 'Escape') { commitText(); drawStage(); stage.focus() } return }
    const mod = e.ctrlKey || e.metaKey
    const k = e.key
    const nudge = e.shiftKey ? 10 : 1
    const arrows = { ArrowLeft: [-nudge, 0], ArrowRight: [nudge, 0], ArrowUp: [0, -nudge], ArrowDown: [0, nudge] }
    if (arrows[k] && selected.size) { e.preventDefault(); return change(() => { for (const o of objs()) { o.x += arrows[k][0]; o.y += arrows[k][1] } }, 'Nudge') }
    if (arrows[k] && !selected.size && (k === 'ArrowRight' || k === 'ArrowDown') && current < deck.slides.length - 1) { current++; return draw() }
    if (arrows[k] && !selected.size && (k === 'ArrowLeft' || k === 'ArrowUp') && current > 0) { current--; return draw() }
    if ((k === 'Delete' || k === 'Backspace') && selected.size) { e.preventDefault(); return change(() => { slide().objects = slide().objects.filter(o => !selected.has(o.id)); selected.clear() }, 'Delete') }
    if (k === 'Enter' && selected.size === 1) { e.preventDefault(); return editText([...selected][0]) }
    if (k === 'Escape') { selected.clear(); return drawStage() }
    if (!mod) return
    const map = {
      z: doUndo, y: doRedo, a: () => { selected = new Set(slide().objects.map(o => o.id)); drawStage() }, d: duplicate, c: () => { clipboard = structuredClone(objs()) }, x: () => { clipboard = structuredClone(objs()); change(() => { slide().objects = slide().objects.filter(o => !selected.has(o.id)); selected.clear() }, 'Cut') },
      v: () => { if (clipboard?.length) change(() => { const copies = clipboard.map(o => ({ ...structuredClone(o), id: uid(), x: o.x + 20, y: o.y + 20 })); slide().objects.push(...copies); selected = new Set(copies.map(o => o.id)) }, 'Paste') },
      m: () => addSlide('content'), s: () => { persist(file); say('Saved on this device.') }, g: () => {}
    }
    if (e.shiftKey && k.toLowerCase() === 'z') { e.preventDefault(); return doRedo() }
    if (map[k.toLowerCase()]) { e.preventDefault(); map[k.toLowerCase()]() }
  })
  // Pictures dropped or pasted onto the slide.
  const fileToDataUrl = f => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f) })
  const addImage = async f => {
    const src = await fileToDataUrl(f)
    const img = new Image()
    img.src = src
    await img.decode().catch(() => {})
    const w = Math.min(600, img.naturalWidth || 400)
    const h = img.naturalWidth ? (w * img.naturalHeight) / img.naturalWidth : 300
    change(() => { const o = { id: uid(), type: 'image', src, x: Math.round((SLIDE_W - w) / 2), y: Math.round((SLIDE_H - Math.min(h, 460)) / 2), w: Math.round(w), h: Math.round(Math.min(h, 460)), alt: f.name }; slide().objects.push(o); selected = new Set([o.id]) }, 'Picture')
  }
  stage.addEventListener('dragover', e => e.preventDefault())
  stage.addEventListener('drop', e => { e.preventDefault(); for (const f of e.dataTransfer.files) if (f.type.startsWith('image/')) addImage(f) })
  stage.addEventListener('paste', e => { if (editingText) return; const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); addImage(f) } })

  // ---------- operations ----------
  const addSlide = (layout, at = current + 1) => change(() => { deck.slides.splice(at, 0, layoutSlide(layout, theme())); current = at; selected.clear() }, 'New slide')
  const dupSlide = (i = current) => change(() => { const s = structuredClone(deck.slides[i]); s.id = uid(); for (const o of s.objects) o.id = uid(); deck.slides.splice(i + 1, 0, s); current = i + 1 }, 'Duplicate slide')
  const delSlide = (i = current) => { if (deck.slides.length < 2) return say('A deck needs at least one slide.'); change(() => { deck.slides.splice(i, 1); current = Math.min(current, deck.slides.length - 1) }, 'Delete slide') }
  const duplicate = () => change(() => { const copies = objs().map(o => ({ ...structuredClone(o), id: uid(), x: o.x + 20, y: o.y + 20 })); slide().objects.push(...copies); selected = new Set(copies.map(o => o.id)) }, 'Duplicate')
  const addText = () => change(() => { const t = theme(); const o = { id: uid(), type: 'text', x: 280, y: 220, w: 400, h: 80, html: '<p>New text</p>', size: 28, color: t.text, font: t.font }; slide().objects.push(o); selected = new Set([o.id]) }, 'Text box')
  const addShape = shape => change(() => { const o = { id: uid(), type: 'shape', shape, x: 380, y: 170, w: shape === 'line' ? 240 : 200, h: shape === 'line' ? 20 : 200, fill: shape === 'line' ? null : theme().accent, stroke: shape === 'line' ? theme().text : null, html: '', size: 22, color: '#ffffff', align: 'center', valign: 'middle' }; slide().objects.push(o); selected = new Set([o.id]) }, 'Shape')
  const setProp = (patch, label = 'Format') => { if (editingText && ('color' in patch || 'bold' in patch || 'italic' in patch)) { if (patch.color) execText('foreColor', patch.color); if ('bold' in patch) execText('bold'); if ('italic' in patch) execText('italic'); return } if (!selected.size) return say('Select something on the slide first.'); change(() => { for (const o of objs()) Object.assign(o, typeof patch === 'function' ? patch(o) : patch) }, label) }
  const renumber = () => slide().objects.flatMap(animsOf).sort((a, b) => a.order - b.order).forEach((a, i) => (a.order = i))
  const nextOrder = () => Math.max(-1, ...slide().objects.flatMap(animsOf).map(a => a.order)) + 1
  /** Adds an effect after the object's others (an entrance replaces its entrance). */
  const addAnim = a => { if (!selected.size) return say('Select something on the slide first.'); change(() => { for (const o of objs()) { const x = { ...a, order: nextOrder() }; if (!o.anim) o.anim = x; else (o.more ||= []).push(x) } }, 'Animation'); drawRibbon() }
  const setTrigger = trigger => { if (!selected.size) return say('Select an animated object.'); change(() => { for (const o of objs()) { const last = animsOf(o).sort((a, b) => a.order - b.order).at(-1); if (last) last.trigger = trigger } }, 'Animation start'); drawRibbon() }
  const moveAnim = d => {
    const o = objs().find(x => x.anim)
    if (!o) return say('Select an animated object.')
    change(() => {
      renumber()
      const list = slide().objects.flatMap(animsOf).sort((a, b) => a.order - b.order)
      const i = list.indexOf(o.anim)
      const j = Math.max(0, Math.min(list.length - 1, i + d))
      ;[list[i].order, list[j].order] = [list[j].order, list[i].order]
    }, 'Animation order')
  }
  const arrange = how => change(() => {
    const list = slide().objects
    for (const o of objs()) {
      const i = list.indexOf(o)
      list.splice(i, 1)
      if (how === 'front') list.push(o); else if (how === 'back') list.unshift(o); else if (how === 'forward') list.splice(Math.min(list.length, i + 1), 0, o); else list.splice(Math.max(0, i - 1), 0, o)
    }
  }, 'Arrange')
  const align = how => setProp(o => ({ left: { x: 0 }, center: { x: Math.round((SLIDE_W - o.w) / 2) }, right: { x: SLIDE_W - o.w }, top: { y: 0 }, middle: { y: Math.round((SLIDE_H - o.h) / 2) }, bottom: { y: SLIDE_H - o.h } })[how], 'Align')
  const distribute = axis => change(() => {
    const list = objs().sort((a, b) => (axis === 'h' ? a.x - b.x : a.y - b.y))
    if (list.length < 3) return
    const first = list[0]
    const last = list.at(-1)
    const span = axis === 'h' ? last.x - first.x : last.y - first.y
    list.forEach((o, i) => { if (axis === 'h') o.x = Math.round(first.x + (span * i) / (list.length - 1)); else o.y = Math.round(first.y + (span * i) / (list.length - 1)) })
  }, 'Distribute')
  const applyTheme = key => change(() => {
    const old = theme()
    deck.theme = key
    const t = THEMES[key]
    for (const s of deck.slides) for (const o of s.objects) {
      if (o.color === old.title) o.color = t.title; else if (o.color === old.text) o.color = t.text
      if (o.fill === old.accent) o.fill = t.accent
      if (o.font === old.font) o.font = t.font
    }
  }, 'Theme')
  const chartDialog = async () => {
    const data = await ask({ title: 'Insert chart', text: 'One line per item: label, value (for example: Q1, 120). Add more values per line for more series.', input: 'Data', value: 'Q1, 120\nQ2, 150\nQ3, 170\nQ4, 210', ok: 'Next' })
    if (!data) return
    const rows = data.split('\n').map(l => l.split(',').map(x => x.trim())).filter(r => r.length > 1)
    const series = rows[0].slice(1).map((_, j) => ({ name: 'Series ' + (j + 1), values: rows.map(r => Number(r[j + 1]) || 0) }))
    openMenu(ribbon, Object.entries(CHARTS).map(([k, v]) => ({ text: v, run: async () => {
      const src = await svgToPng(chartSvg({ labels: rows.map(r => r[0]), series }, k, ''), 2)
      change(() => { const o = { id: uid(), type: 'image', src, x: 180, y: 120, w: 600, h: 340, alt: v + ' chart', chart: { type: k, title: '', labels: rows.map(r => r[0]), series } }; slide().objects.push(o); selected = new Set([o.id]) }, 'Chart')
    } })))
  }
  const tableDialog = async () => {
    const size = await ask({ title: 'Insert table', input: 'Columns × rows', value: '3x3', ok: 'Insert' })
    const m = /(\d+)\s*[x×*,]\s*(\d+)/.exec(size || '')
    if (!m) return
    const cols = Math.min(8, +m[1])
    const rows = Math.min(12, +m[2])
    const html = '<table>' + Array.from({ length: rows }, (_, r) => '<tr>' + Array.from({ length: cols }, (_, c) => `<${r ? 'td' : 'th'}>${r ? '' : 'Heading ' + (c + 1)}</${r ? 'td' : 'th'}>`).join('') + '</tr>').join('') + '</table>'
    change(() => { const o = { id: uid(), type: 'text', x: 80, y: 120, w: 800, h: rows * 40, html, size: 18, color: theme().text, font: theme().font }; slide().objects.push(o); selected = new Set([o.id]) }, 'Table')
  }

  // ---------- slide show ----------
  function present(from = 0, presenter = false, { rehearse = false, only = null } = {}) {
    commitText()
    if (masterMode) { masterMode = false; draw() }
    const order = only ? only.map(id => deck.slides.findIndex(s => s.id === id)).filter(i => i >= 0) : deck.slides.map((s, i) => i).filter(i => !deck.slides[i].hidden)
    let at = only ? 0 : Math.max(0, order.indexOf(from) >= 0 ? order.indexOf(from) : 0)
    const started = Date.now()
    let step = 0
    let slideStart = Date.now()
    let auto = 0
    const steps = clickCount
    const recorded = rehearse ? {} : null
    const show = el('div', { className: 'sl-show' + (presenter ? ' presenter' : ''), tabIndex: 0, role: 'dialog', ariaLabel: 'Slide show' })
    const screen = el('div', { className: 'sl-screen' })
    const side = el('div', { className: 'sl-presenter' })
    const timerEl = el('span', { className: 'sl-timer' })
    show.append(screen, ...(presenter ? [side] : []))
    document.body.append(show)
    const fit = (box, w, h) => Math.min(w / SLIDE_W, h / SLIDE_H)
    let black = false
    const render = (dir = 1) => {
      const s = deck.slides[order[at]]
      const wrap = el('div', { className: 'sl-frame t-' + (s.transition || 'none') + (dir < 0 ? ' back' : '') })
      const narrow = innerWidth <= 900
      const w = presenter && !narrow ? innerWidth * 0.62 : innerWidth
      const h = presenter ? innerHeight * (narrow ? 0.4 : 0.7) : innerHeight
      const k = fit(null, w, h)
      wrap.style.width = SLIDE_W * k + 'px'
      wrap.style.height = SLIDE_H * k + 'px'
      wrap.append(renderSlide(s, deck, k, { step }))
      if (dir === 0) wrap.className = 'sl-frame'
      screen.replaceChildren(black ? el('div', { className: 'sl-black' }) : wrap)
      if (rehearse) screen.append(el('div', { className: 'sl-rehearse', textContent: `Rehearsing: slide ${at + 1} · ${((Date.now() - slideStart) / 1000).toFixed(1)} s` }))
      clearTimeout(auto)
      if (deck.useTimings && !rehearse && s.advance != null) auto = setTimeout(() => show.isConnected && go(1), s.advance * 1000)
      if (presenter) {
        const next = order[at + 1] != null ? deck.slides[order[at + 1]] : null
        side.replaceChildren(el('div', { className: 'row' }, el('strong', { textContent: `Slide ${at + 1} of ${order.length}` }), timerEl),
          el('h4', { textContent: 'Next' }), next ? (() => { const m = el('div', { className: 'sl-next' }); m.append(renderSlide(next, deck, 280 / SLIDE_W)); return m })() : el('p', { className: 'muted', textContent: 'End of show' }),
          el('h4', { textContent: 'Notes' }), el('div', { className: 'sl-show-notes', textContent: s.notes || '(No notes)' }),
          el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn small', textContent: '◀ Previous', onclick: () => go(-1) }), el('button', { type: 'button', className: 'btn small', textContent: 'Next ▶', onclick: () => go(1) }), el('button', { type: 'button', className: 'btn small', textContent: 'End show', onclick: end })))
      }
    }
    const tick = setInterval(() => { const sec = Math.floor((Date.now() - started) / 1000); timerEl.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}` }, 500)
    const go = d => {
      const s = deck.slides[order[at]]
      // Click animations play one by one before the slide changes.
      if (d > 0 && step < steps(s)) { step++; return render(0) }
      if (d < 0 && step > 0) { step--; return render(0) }
      if (recorded && d > 0) recorded[order[at]] = (recorded[order[at]] || 0) + (Date.now() - slideStart) / 1000
      const n = at + d
      if (n < 0) return
      if (n >= order.length) { if (!deck.loop) return end(); at = 0; step = 0; slideStart = Date.now(); return render() }
      at = n
      step = d < 0 ? steps(deck.slides[order[at]]) : 0
      slideStart = Date.now()
      black = false
      render(d)
    }
    let typed = ''
    const keys = e => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'n', 'Enter'].includes(e.key) && !(e.key === 'Enter' && typed)) { e.preventDefault(); go(1) } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); go(-1) } else if (e.key === 'Escape') end()
      else if (e.key === 'Home') { at = 0; render() } else if (e.key === 'End') { at = order.length - 1; render() } else if (e.key === 'b' || e.key === '.') { black = !black; render() } else if (/^\d$/.test(e.key)) typed += e.key
      else if (e.key === 'Enter' && typed) { const n = +typed - 1; typed = ''; if (n >= 0 && n < order.length) { at = n; render() } }
    }
    show.addEventListener('keydown', keys)
    show.addEventListener('click', e => { if (!e.target.closest('button') && !presenter) go(1) })
    function end() {
      clearTimeout(auto)
      if (recorded && Object.keys(recorded).length) {
        change(() => { for (const [i, sec] of Object.entries(recorded)) deck.slides[i].advance = Math.round(sec * 10) / 10; deck.useTimings = true }, 'Rehearse timings')
        drawRibbon()
        say(`Timings saved: ${Object.values(recorded).reduce((a, b) => a + b, 0).toFixed(1)} s in total. Slide Show → Use timings turns them off.`)
      }
      clearInterval(tick); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); show.remove(); stage.focus() }
    show.requestFullscreen?.().catch(() => {})
    // In full screen the browser keeps the first Escape for itself and only leaves full screen: that ends the show too.
    show.addEventListener('fullscreenchange', () => { if (show.isConnected && !document.fullscreenElement) end() })
    addEventListener('resize', () => show.isConnected && render(), { once: false })
    render()
    show.focus()
  }

  // ---------- AI ----------
  const aiAsk = async text => (await ctx.api('chat', { messages: [{ role: 'user', text }], model: ctx.prefs().model })).text || ''
  const aiDeck = async () => {
    const topic = await ask({ title: 'Create a presentation', text: 'Describe the deck: topic, audience, number of slides.', input: 'Topic', value: '', ok: 'Create deck' })
    if (!topic) return
    say('OCADE is designing your deck…')
    try {
      const answer = await aiAsk(`You design presentations. Reply with JSON only: {"title":"…","theme":"light|dark|ocean|sunset|forest|mono|royal|coral|sky","slides":[{"layout":"title|content|two|comparison|section|quote","title":"…","subtitle":"…","bullets":["…"],"left":["…"],"right":["…"],"leftTitle":"…","rightTitle":"…","quote":"…","author":"…","notes":"speaker notes"}]}. 6 to 12 slides, short bullets (max 6 per slide, under 12 words each), real content, speaker notes for every slide.\n\nDeck: ${topic}`)
      const json = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1))
      if (!Array.isArray(json.slides) || !json.slides.length) throw new Error('no slides')
      change(() => {
        if (THEMES[json.theme]) deck.theme = json.theme
        deck.slides = json.slides.slice(0, 40).map(s => layoutSlide(LAYOUTS[s.layout] ? s.layout : 'content', theme(), s))
        if (json.title && /^(Presentation|Untitled)/.test(file.name)) file.name = String(json.title).slice(0, 80)
        current = 0
      }, 'AI deck')
      say(`Created ${deck.slides.length} slides.`)
    } catch (e) { say(e.status === 429 ? 'The usage limit for this window is reached.' : 'The deck could not be created: ' + e.message) }
  }
  const aiNotes = async (all = false) => {
    const targets = all ? deck.slides : [slide()]
    try {
      for (const s of targets) {
        const text = s.objects.map(o => o.html ? o.html.replace(/<[^>]+>/g, ' ') : '').join('\n')
        s.notes = (await aiAsk(`Write short speaker notes (3 to 5 sentences, conversational) for a slide with this content:\n${text}\n\nReply with the notes only.`)).trim()
      }
      save(); draw(); say('Speaker notes written.')
    } catch (e) { say('The AI could not answer: ' + e.message) }
  }
  const aiRewrite = async how => {
    const o = objs().find(x => x.html) || slide().objects.find(x => x.type === 'text' && x !== slide().objects[0]) || slide().objects.find(x => x.html)
    if (!o) return say('Select a text box first.')
    try {
      const md = await aiAsk(`${how} Keep it as slide text (a few short lines or bullets). Reply in Markdown only.\n\n${o.html.replace(/<li>/g, '- ').replace(/<[^>]+>/g, '\n').replace(/\n{2,}/g, '\n')}`)
      const box = document.createElement('div'); box.append(ctx.markdown(md))
      change(() => (o.html = sanitize(box.innerHTML)), 'AI rewrite')
    } catch (e) { say('The AI could not answer: ' + e.message) }
  }

  // ---------- import / export ----------
  const download = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }
  const exportPdf = () => {
    const html = deck.slides.filter(s => !s.hidden).map(s => { const n = renderSlide(s, deck, 1); n.style.position = 'relative'; n.style.overflow = 'hidden'; n.style.breakAfter = 'page'; n.style.zoom = '0.72'; return n.outerHTML }).join('')
    printHtml(html, file.name, '@page{size:landscape;margin:8mm}.sl-obj{position:absolute}.sl-obj svg{width:100%;height:100%;display:block}.sl-obj img{width:100%;height:100%;object-fit:contain}.sl-text{position:absolute;inset:0;display:flex;flex-direction:column;padding:6px 10px;line-height:1.25}.sl-text p,.sl-text ul{margin:0 0 .3em}')
  }
  const importer = el('input', { type: 'file', hidden: true, multiple: true, accept: '.pptx,image/png,image/jpeg,image/gif,image/webp', ariaLabel: 'Open presentation or pictures', onchange: async () => {
    const files = [...importer.files]
    importer.value = ''
    for (const f of files) {
      if (/\.pptx$/i.test(f.name)) {
        try { const d = await readPptx(await f.arrayBuffer(), f.name); change(() => { deck.slides.push(...d.slides); current = deck.slides.length - d.slides.length }, 'Import'); say(`Added ${d.slides.length} slide(s) from ${f.name}.`) } catch (e) { say('That presentation could not be opened: ' + e.message) }
      } else if (f.type.startsWith('image/')) { addSlide('blank'); await addImage(f) }
    }
  } })
  const bgPicker = el('input', { type: 'file', hidden: true, accept: 'image/png,image/jpeg,image/gif', ariaLabel: 'Picture background', onchange: async () => { const f = bgPicker.files[0]; bgPicker.value = ''; if (f) { const img = await fileToDataUrl(f); change(() => (slide().bg = { img }), 'Background') } } })
  const imagePicker = el('input', { type: 'file', hidden: true, accept: 'image/png,image/jpeg,image/gif,image/webp', ariaLabel: 'Insert picture', onchange: () => { const f = imagePicker.files[0]; imagePicker.value = ''; if (f) addImage(f) } })

  // ---------- ribbon ----------
  const btn = (label, run, opts = {}) => el('button', { type: 'button', className: 'rb', title: opts.title || label, ariaLabel: opts.title || label, onmousedown: e => { if (editingText) e.preventDefault() }, onclick: e => { pressed = e.currentTarget; run(e) } }, commandIcon(label) || opts.icon || label)
  const group = makeGroup(el)
  const sel = (label, options, onchange) => el('select', { className: 'rb-select', ariaLabel: label, title: label, onchange: e => { const v = e.target.value; e.target.selectedIndex = 0; if (v) onchange(v) } }, el('option', { value: '', textContent: label }), ...Object.entries(options).map(([v, t]) => el('option', { value: v, textContent: t })))
  const color = (label, run, initial) => { const i = el('input', { type: 'color', value: initial, ariaLabel: label }); i.onchange = () => run(i.value); return el('label', { className: 'rb color', title: label }, el('span', { className: 'rb-ink', style: `border-color:${initial}` }, label === 'Text colour' ? 'A' : commandIcon(label === 'Outline' ? 'Outline' : 'Fill', 16)), i) }
  const more = () => moreSlides({ el, btn, group, deck, slide, change, say, ask, openMenu, ribbon, theme, uid, render: renderSlide, present, drawRibbon: () => drawRibbon(),
    select: (...ids) => { selected = new Set(ids) }, current: () => current, goTo: i => { commitText(); current = Math.max(0, Math.min(deck.slides.length - 1, i)); selected.clear(); draw() },
    me: () => ctx.state?.user?.email?.split('@')[0] || 'You' })
  const RIBBON = {
    File: () => [
      group('Open', btn('Open .pptx or pictures', () => importer.click()), importer),
      group('Download', btn('PowerPoint (.pptx)', () => download(writePptx(deck), (file.name || 'Presentation') + '.pptx')), btn('PDF', exportPdf, { title: 'Print or save as PDF, no watermark' }),
        btn('Slide as PNG', async () => { const n = renderSlide(slide(), deck, 1); const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_W}" height="${SLIDE_H}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${new XMLSerializer().serializeToString(n)}</div></foreignObject></svg>`; try { download(await (await fetch(await svgToPng(svg))).blob(), `slide-${current + 1}.png`) } catch { say('This browser could not draw the slide as a picture.') } }),
        btn('Outline (text)', () => download(new Blob([deck.slides.map((s, i) => `Slide ${i + 1}\n` + s.objects.map(o => (o.html || '').replace(/<li>/g, '• ').replace(/<[^>]+>/g, '\n').replace(/\n{2,}/g, '\n').trim()).filter(Boolean).join('\n') + (s.notes ? `\nNotes: ${s.notes}` : '')).join('\n\n')], { type: 'text/plain' }), (file.name || 'Presentation') + '.txt')))
    ],
    Home: () => [
      group('Undo', btn('Undo', doUndo, { icon: '↶', title: 'Undo (Ctrl+Z)' }), btn('Redo', doRedo, { icon: '↷', title: 'Redo (Ctrl+Y)' })),
      group('Slides', sel('New slide', LAYOUTS, v => addSlide(v)), sel('Layout', LAYOUTS, v => change(() => { const s = layoutSlide(v, theme()); const texts = slide().objects.filter(o => o.type === 'text'); s.objects.forEach((o, i) => { if (o.type === 'text' && texts[i]) o.html = texts[i].html }); slide().objects = s.objects; slide().layout = v }, 'Layout'))),
      group('Font', sel('Font', Object.fromEntries(['Calibri', 'Arial', 'Georgia', 'Garamond', 'Segoe UI', 'Trebuchet MS', 'Helvetica', 'Courier New', 'Noto Sans Devanagari'].map(f => [f, f])), v => setProp({ font: v }, 'Font')), sel('Size', Object.fromEntries([12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 66, 80].map(n => [n, n + ' px'])), v => setProp({ size: +v }, 'Size')), btn('Bold', () => setProp(o => ({ bold: !o.bold }), 'Bold')), btn('Italic', () => setProp(o => ({ italic: !o.italic }), 'Italic')), color('Text colour', v => setProp({ color: v }, 'Colour'), '#111111')),
      group('Paragraph', btn('Align left', () => setProp({ align: 'left' })), btn('Center', () => setProp({ align: 'center' })), btn('Align right', () => setProp({ align: 'right' })), btn('Bullets', () => execText('insertUnorderedList'), { title: 'Bullets (while typing)' }), btn('Numbering', () => execText('insertOrderedList'), { title: 'Numbering (while typing)' })),
      group('Drawing', btn('Text box', addText), sel('Shape', SHAPES, v => addShape(v)), color('Fill', v => setProp({ fill: v }, 'Fill'), '#2563eb'), color('Outline', v => setProp({ stroke: v }, 'Outline'), '#111111')),
      group('This slide', 'rare', btn('Duplicate slide', () => dupSlide()), btn('Delete slide', () => delSlide())),
      group('More text and shape', 'rare', btn('Top', () => setProp({ valign: 'top' })), btn('Middle', () => setProp({ valign: 'middle' })), btn('Bottom', () => setProp({ valign: 'bottom' })), btn('No outline', () => setProp({ stroke: null }, 'Outline')), sel('Opacity', { 1: '100%', 0.8: '80%', 0.6: '60%', 0.4: '40%', 0.2: '20%' }, v => setProp({ opacity: +v }, 'Opacity')))
    ],
    Insert: () => [
      group('Slides', sel('New slide', LAYOUTS, v => addSlide(v))),
      group('Content', btn('Text box', addText), btn('Picture', () => imagePicker.click()), imagePicker, sel('Shape', SHAPES, v => addShape(v)), btn('Table', tableDialog), btn('Chart', chartDialog), btn('Slide number', () => change(() => { slide().objects.push({ id: uid(), type: 'text', x: 860, y: 500, w: 80, h: 30, html: `<p>${current + 1}</p>`, size: 14, color: theme().text, align: 'right' }) }, 'Slide number')), btn('Date', () => change(() => slide().objects.push({ id: uid(), type: 'text', x: 20, y: 500, w: 260, h: 30, html: `<p>${new Date().toLocaleDateString()}</p>`, size: 14, color: theme().text }), 'Date'))),
      ...more()['Insert']
    ],
    Design: () => [
      group('Themes', ...(deck.customTheme ? [el('button', { type: 'button', className: 'rb theme-swatch' + (deck.theme === 'custom' ? ' on' : ''), title: 'Imported theme', ariaLabel: 'Theme Imported', style: `background:${deck.customTheme.bg};color:${deck.customTheme.title};border-color:${deck.customTheme.accent}`, textContent: 'Aa', onclick: () => applyTheme('custom') })] : []), ...Object.entries(THEMES).map(([k, t]) => el('button', { type: 'button', className: 'rb theme-swatch' + (k === deck.theme ? ' on' : ''), title: t.name, ariaLabel: 'Theme ' + t.name, style: `background:${t.bg};color:${t.title};border-color:${t.accent}`, textContent: 'Aa', onclick: () => applyTheme(k) }))),
      group('Slide master', btn(masterMode ? 'Close master view' : 'Edit slide master', () => { commitText(); masterMode = !masterMode; selected.clear(); draw(); drawRibbon() }, { title: masterMode ? 'Close master view' : 'Edit slide master: what you add here shows behind every slide' }),
        btn('Footer on every slide', () => { const t = theme(); change(() => deck.master.objects.push({ id: uid(), type: 'text', x: 20, y: 500, w: 600, h: 30, html: `<p>${(file.name || '').replace(/[<>&]/g, '')}</p>`, size: 14, color: t.text, font: t.font }), 'Master footer') }, { title: 'Add a footer to the master' })),
      group('Background', color('Slide background', v => change(() => (slide().bg = v), 'Background'), '#ffffff'), btn('Gradient', () => change(() => (slide().bg = { grad: { angle: 135, stops: [{ pos: 0, color: theme().bg }, { pos: 100, color: theme().accent }] } }), 'Background'), { title: 'Gradient background from the theme' }), btn('Picture', () => bgPicker.click(), { title: 'Picture background' }), bgPicker, btn('Apply to all', () => change(() => { for (const s of deck.slides) s.bg = structuredClone(slide().bg) }, 'Background')), btn('Reset background', () => change(() => (slide().bg = null), 'Background')))
    ],
    Transitions: () => [
      group('Transition to this slide', ...Object.entries(TRANSITIONS).map(([k, v]) => el('button', { type: 'button', className: 'rb' + ((slide().transition || 'none') === k ? ' on' : ''), textContent: v, onclick: () => { change(() => (slide().transition = k), 'Transition'); drawRibbon() } })), btn('Apply to all', () => change(() => { for (const s of deck.slides) s.transition = slide().transition }, 'Transition')))
    ],
    Arrange: () => [
      group('Order', btn('Bring to front', () => arrange('front')), btn('Bring forward', () => arrange('forward')), btn('Send backward', () => arrange('backward')), btn('Send to back', () => arrange('back'))),
      group('Align to slide', ...['left', 'center', 'right', 'top', 'middle', 'bottom'].map(a => btn(a[0].toUpperCase() + a.slice(1), () => align(a), { title: 'Align ' + a }))),
      group('Distribute', btn('Horizontally', () => distribute('h')), btn('Vertically', () => distribute('v'))),
      group('Object', btn('Duplicate', duplicate, { title: 'Duplicate (Ctrl+D)' }), btn('Rotate 90°', () => setProp(o => ({ rot: ((o.rot || 0) + 90) % 360 }), 'Rotate')), btn('Flip size', () => setProp(o => ({ w: o.h, h: o.w }), 'Swap size')), btn('Delete', () => change(() => { slide().objects = slide().objects.filter(o => !selected.has(o.id)); selected.clear() }, 'Delete')))
    ],
    Animations: () => [
      group('Entrance', ...Object.entries(EFFECTS).map(([k, v]) => el('button', { type: 'button', className: 'rb' + ((objs()[0]?.anim?.kind || 'entr') === 'entr' && objs()[0]?.anim?.effect === k ? ' on' : ''), textContent: v, title: v + ' entrance', onclick: () => { if (!selected.size) return say('Select something on the slide first.'); change(() => { let next = nextOrder(); for (const o of objs()) o.anim = { ...(o.anim || {}), effect: k, kind: 'entr', order: o.anim?.order ?? next++ } }, 'Animation'); drawRibbon() } })),
        btn('No animation', () => change(() => { for (const o of objs()) { delete o.anim; delete o.more } renumber() }, 'Animation'), { title: 'Remove every animation of the selection' })),
      group('Emphasis', ...Object.entries(EMPHASIS).map(([k, v]) => btn(v, () => addAnim({ effect: k, kind: 'emph' }), { title: v + ' emphasis' }))),
      group('Exit', ...Object.entries(EXITS).map(([k, v]) => btn(v, () => addAnim({ effect: k, kind: 'exit' }), { title: v + ' exit' }))),
      group('Motion path', ...Object.entries(MOTIONS).map(([k, [v, dx, dy]]) => btn(v, () => addAnim({ effect: k, kind: 'path', dx, dy }), { title: 'Move ' + v.toLowerCase() }))),
      group('Start', ...Object.entries(TRIGGERS).map(([k, v]) => el('button', { type: 'button', className: 'rb' + ((animsOf(objs()[0] || {}).sort((a, b) => a.order - b.order).at(-1)?.trigger || 'click') === k && objs()[0] && animsOf(objs()[0]).length ? ' on' : ''), textContent: v, title: 'Start the last effect ' + v.toLowerCase(), onclick: () => setTrigger(k) }))),
      group('Order', btn('Move earlier', () => moveAnim(-1)), btn('Move later', () => moveAnim(1)), btn('Preview', () => present(current), { title: 'Play this slide' }))
    ],
    'Slide Show': () => [
      group('Start', btn('From beginning', () => present(0), { title: 'From beginning (F5)' }), btn('From current slide', () => present(current), { title: 'From current slide (Shift+F5)' }), btn('Presenter view', () => present(current, true))),
      group('Set up', btn('Hide slide', () => change(() => (slide().hidden = !slide().hidden), 'Hide slide')), btn('Rehearse timings', () => present(0, false, { rehearse: true }), { title: 'Rehearse timings: the time on each slide is recorded' }),
        btn(deck.useTimings ? 'Use timings: on' : 'Use timings: off', () => { change(() => (deck.useTimings = !deck.useTimings), 'Timings'); drawRibbon() }, { title: 'Advance slides automatically with the rehearsed timings' }), btn('Clear timings', () => change(() => { for (const s2 of deck.slides) delete s2.advance; deck.useTimings = false }, 'Timings'))),
      ...more()['Slide Show']
    ],
    View: () => more().View,
    AI: () => [
      group('Create', btn('Create deck from a topic', aiDeck, { title: 'Generate a whole presentation' })),
      group('Improve', btn('Rewrite text', () => aiRewrite('Rewrite this slide text to be punchier and clearer.')), btn('Shorter', () => aiRewrite('Cut this slide text to the essentials.')), btn('Speaker notes (this slide)', () => aiNotes(false)), btn('Speaker notes (all)', () => aiNotes(true)),
        btn('Design idea', () => applyTheme(Object.keys(THEMES)[(Object.keys(THEMES).indexOf(deck.theme) + 1) % Object.keys(THEMES).length])))
    ]
  }

  const drawRibbon = () => ribbon.replaceChildren(el('div', { className: 'rb-tabs', role: 'tablist' }, ...Object.keys(RIBBON).map(t => el('button', { type: 'button', role: 'tab', ariaSelected: String(t === tab), textContent: t, onclick: () => { tab = t; drawRibbon() } }))), el('div', { className: 'rb-body' }, ...RIBBON[tab]()))
  const onKey = e => { if (!root.isConnected) return removeEventListener('keydown', onKey); if (e.key === 'F5') { e.preventDefault(); present(e.shiftKey ? current : 0) } }
  addEventListener('keydown', onKey)

  root.append(el('div', { className: 'sl' }, ribbon, el('div', { className: 'sl-main' }, thumbs, el('div', { className: 'sl-center' }, stageWrap, notes)), status))
  drawRibbon()
  draw()
  return { destroy: () => { commitText(); clearTimeout(timer); removeEventListener('keydown', onKey); persist(file) }, present }
}
