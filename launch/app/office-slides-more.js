// More of a desktop presentation app's ribbon for Slides: WordArt, equations, icons and SmartArt-style diagrams as
// ordinary slide objects; comments; a slide sorter, outline view and sections; custom shows and looping.
import { mathText } from './office-doc-more.js'

const ICONS = ['⭐', '✅', '⚠️', '💡', '📈', '📉', '🎯', '🚀', '🔒', '⚙️', '📅', '💬', '👥', '🏆', '❤️', '🌍', '📦', '💰', '⏱️', '🔍']
const WORDART = { Outline: '-2px -2px 0 #1e40af, 2px -2px 0 #1e40af, -2px 2px 0 #1e40af, 2px 2px 0 #1e40af', Shadow: '4px 4px 0 #93c5fd', Glow: '0 0 10px #f59e0b, 0 0 20px #f59e0b', Retro: '3px 3px 0 #fbbf24, 6px 6px 0 #f97316' }
const esc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])

/** Diagram layouts: each returns boxes [{ x, y, w, h, shape }] for n items on a 960 x 540 slide. */
const DIAGRAMS = {
  process: n => Array.from({ length: n }, (_, i) => ({ x: 60 + i * (840 / n), y: 220, w: 840 / n - 30, h: 110, shape: 'chevron' })),
  list: n => Array.from({ length: n }, (_, i) => ({ x: 200, y: 120 + i * (360 / n), w: 560, h: 360 / n - 14, shape: 'round' })),
  cycle: n => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return { x: 480 + Math.cos(a) * 170 - 80, y: 290 + Math.sin(a) * 170 - 45, w: 160, h: 90, shape: 'ellipse' } }),
  hierarchy: n => [{ x: 380, y: 110, w: 200, h: 80, shape: 'rect' }, ...Array.from({ length: n - 1 }, (_, i) => ({ x: 60 + i * (840 / (n - 1)), y: 300, w: 840 / (n - 1) - 30, h: 80, shape: 'rect' }))],
  pyramid: n => Array.from({ length: n }, (_, i) => { const w = 220 + (i * 520) / Math.max(1, n - 1); return { x: 480 - w / 2, y: 110 + i * (340 / n), w, h: 340 / n - 8, shape: 'rect' } })
}

export function moreSlides(x) {
  const { el, group, deck, slide, change, say, ask, openMenu, ribbon, theme, uid } = x
  const btn = (label, run, opts = {}) => x.btn(label, run, { title: opts.title || label, ...opts })
  const addObj = o => change(() => { slide().objects.push(o); x.select(o.id) }, 'Insert')

  const wordArt = () => openMenu(ribbon, Object.keys(WORDART).map(name => ({ text: name, run: async () => {
    const t = await ask({ title: 'WordArt', input: 'Text', value: 'Your text here', ok: 'Insert' })
    if (t != null) addObj({ id: uid(), type: 'text', x: 180, y: 200, w: 600, h: 120, html: `<p style="text-shadow:${WORDART[name]}">${esc(t)}</p>`, size: 64, color: theme().accent, font: theme().font, bold: true, align: 'center' })
  } })))
  const equation = async () => {
    const t = await ask({ title: 'Equation', input: 'Equation (e.g. a^2 + b^2 = c^2, \\sum x_i)', value: 'a^2 + b^2 = c^2', ok: 'Insert' })
    if (t != null) addObj({ id: uid(), type: 'text', x: 280, y: 230, w: 400, h: 80, html: `<p>${esc(mathText(t))}</p>`, size: 36, color: theme().text, font: 'Cambria Math, Times New Roman, serif', align: 'center' })
  }
  const icon = () => openMenu(ribbon, ICONS.map(i => ({ text: i, run: () => addObj({ id: uid(), type: 'text', x: 430, y: 220, w: 100, h: 100, html: `<p>${i}</p>`, size: 64, color: theme().text, align: 'center' }) })))
  const diagram = () => openMenu(ribbon, Object.keys(DIAGRAMS).map(kind => ({ text: kind[0].toUpperCase() + kind.slice(1), run: async () => {
    const t = await ask({ title: 'Diagram (' + kind + ')', input: 'Items, separated by commas', value: 'Plan, Build, Test, Launch', ok: 'Insert' })
    if (t == null) return
    const items = t.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8)
    if (items.length < 2) return say('A diagram needs at least two items.')
    const boxes = DIAGRAMS[kind](items.length), th = theme()
    change(() => {
      const ids = []
      boxes.forEach((b, i) => { const o = { id: uid(), type: 'shape', shape: b.shape, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), fill: th.accent, stroke: null, html: `<p>${esc(items[i])}</p>`, size: 20, color: '#ffffff', align: 'center', valign: 'middle' }; slide().objects.push(o); ids.push(o.id) })
      x.select(...ids)
    }, 'Diagram')
  } })))

  const comment = async () => {
    const s = slide()
    const list = (s.comments || []).map(c => `${c.who}: ${c.text}`).join('\n')
    const t = await ask({ title: 'Comments on this slide', text: list || 'No comments yet.', input: 'New comment', value: '', ok: 'Post' })
    if (t) change(() => { s.comments = [...(s.comments || []), { who: x.me(), text: t, at: Date.now() }] }, 'Comment')
  }

  /** Slide sorter: every slide as a thumbnail; click to open, arrows to move. */
  const sorter = () => {
    const grid = el('ol', { className: 'sl-sorter' })
    const d = el('dialog', { className: 'office-dialog wide', ariaLabel: 'Slide sorter' }, el('h3', { textContent: 'Slide sorter' }), grid,
      el('div', { className: 'row end' }, el('button', { type: 'button', className: 'btn primary', textContent: 'Close', onclick: () => d.close() })))
    const fill = () => grid.replaceChildren(...deck.slides.map((s, i) => {
      const thumb = el('button', { type: 'button', className: 'sl-sort-thumb', ariaLabel: `Open slide ${i + 1}`, onclick: () => { x.goTo(i); d.close() } })
      thumb.append(x.render(s, deck, 180 / 960))
      return el('li', { className: s.hidden ? 'hidden-slide' : '' }, thumb, el('div', { className: 'row' }, el('span', { textContent: String(i + 1) + (sectionAt(i) ? ' · ' + sectionAt(i) : '') }),
        el('button', { type: 'button', className: 'btn small', textContent: '←', ariaLabel: `Move slide ${i + 1} earlier`, disabled: !i, onclick: () => { change(() => { [deck.slides[i - 1], deck.slides[i]] = [deck.slides[i], deck.slides[i - 1]] }, 'Move slide'); fill() } }),
        el('button', { type: 'button', className: 'btn small', textContent: '→', ariaLabel: `Move slide ${i + 1} later`, disabled: i === deck.slides.length - 1, onclick: () => { change(() => { [deck.slides[i + 1], deck.slides[i]] = [deck.slides[i], deck.slides[i + 1]] }, 'Move slide'); fill() } })))
    }))
    fill()
    d.onclose = () => d.remove()
    document.body.append(d)
    d.showModal()
  }
  const titleOf = s => s.objects.find(o => o.type === 'text' && o.html)
  /** Outline view: each slide's title as one line; edits go back to the slides. */
  const outline = () => {
    const text = el('textarea', { ariaLabel: 'Outline', rows: Math.min(20, deck.slides.length + 2), value: deck.slides.map(s => (titleOf(s) ? new DOMParser().parseFromString(titleOf(s).html, 'text/html').body.textContent : '')).join('\n') })
    const d = el('dialog', { className: 'office-dialog' }, el('h3', { textContent: 'Outline (one slide title per line)' }), text,
      el('div', { className: 'row end' }, el('button', { type: 'button', className: 'btn', textContent: 'Cancel', onclick: () => d.close() }), el('button', { type: 'button', className: 'btn primary', textContent: 'Apply', onclick: () => {
        const lines = text.value.split('\n')
        change(() => lines.forEach((l, i) => { const s = deck.slides[i]; if (!s) return; const t = titleOf(s); if (t) t.html = `<p>${esc(l)}</p>` }), 'Outline')
        d.close()
      } })))
    d.onclose = () => d.remove()
    document.body.append(d)
    d.showModal()
  }
  const sectionAt = i => (deck.sections || []).find(sc => deck.slides.findIndex(s => s.id === sc.start) === i)?.name
  const addSection = async () => {
    const name = await ask({ title: 'Add section', input: 'Section name', value: 'Section ' + ((deck.sections?.length || 0) + 1), ok: 'Add' })
    if (name) change(() => { deck.sections = [...(deck.sections || []).filter(sc => sc.start !== deck.slides[x.current()].id), { name, start: deck.slides[x.current()].id }] }, 'Section')
  }
  const sections = () => {
    if (!deck.sections?.length) return say('No sections yet. Add one from View → Add section.')
    openMenu(ribbon, deck.sections.map(sc => ({ text: 'Go to ' + sc.name, run: () => x.goTo(deck.slides.findIndex(s => s.id === sc.start)) })))
  }
  const customShow = async () => {
    const shows = deck.shows || []
    const pick = await ask({ title: 'Custom show', input: 'Slide numbers to show, in order (e.g. 1, 3, 4)', value: shows.at(-1)?.slides.map(id => deck.slides.findIndex(s => s.id === id) + 1).join(', ') || '1', ok: 'Save and play' })
    if (!pick) return
    const ids = pick.split(/[,\s]+/).map(Number).filter(n => n >= 1 && n <= deck.slides.length).map(n => deck.slides[n - 1].id)
    if (!ids.length) return say('Give slide numbers from 1 to ' + deck.slides.length + '.')
    change(() => { deck.shows = [...shows, { name: 'Custom show ' + (shows.length + 1), slides: ids }] }, 'Custom show')
    x.present(0, false, { only: ids })
  }

  return {
    Insert: [group('Illustrations', btn('WordArt', wordArt), btn('Equation', equation), btn('Icons', icon), btn('Diagram', diagram)),
      group('Comments', btn('Comment', comment))],
    View: [group('Views', btn('Slide sorter', sorter), btn('Outline view', outline)), group('Sections', btn('Add section', addSection), btn('Go to section', sections))],
    'Slide Show': [group('Set up', btn('Custom show', customShow), btn(deck.loop ? '✓ Loop until Esc' : 'Loop until Esc', () => { change(() => { deck.loop = !deck.loop }, 'Loop'); x.drawRibbon() }))]
  }
}
