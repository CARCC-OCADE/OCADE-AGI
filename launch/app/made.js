// What OCADE made, shown in the chat: a picture, a video, a document, a sheet, slides. One card for all of them, with a
// large preview, the title, Download, and one menu with the rest. While it is being made the same card, at the same
// size, says what is happening and how far it is, with Stop. This file draws; it saves nothing and calls no model.
import { icon } from './icons.js'
import { busy } from './loading.js'
import { contextMenu } from './ui.js'

const GLYPH = { picture: 'image', video: 'play', doc: 'file', pdf: 'file', sheet: 'chart', deck: 'monitor', board: 'edit', project: 'code' }
/** Width by height, until the real one is known. A page is shown from its top, not whole. */
const RATIO = { picture: 1, video: 16 / 9, deck: 16 / 9 }

function frame({ el }, { kind, title, ratio }, state) {
  const view = el('div', { className: 'made-view' })
  view.style.setProperty('--ratio', ratio || RATIO[kind] || 1.5)
  const foot = el('div', { className: 'made-foot' })
  const card = el('article', { className: 'made' + state, ariaLabel: title }, view, foot)
  card.dataset.kind = kind
  return { card, view, foot }
}
const words = ({ el }, title, note) => el('div', { className: 'made-words' }, el('strong', { textContent: title, title }), note)

/** A finished thing. `preview` is a node, or the address of a picture or video. */
export function resultCard(ctx, { kind, title, note = '', preview, ratio, open, download, actions = [] }) {
  const { el } = ctx
  const { card, view, foot } = frame(ctx, { kind, title, ratio }, '')
  const broken = () => view.replaceChildren(icon(GLYPH[kind] || 'file', 32), el('p', { textContent: 'No preview. The file itself can be downloaded.' }))
  const show = typeof preview !== 'string' ? preview
    : kind === 'video' ? el('video', { src: preview, controls: true, playsInline: true, preload: 'metadata', ariaLabel: title, onerror: broken })
      : el('img', { src: preview, alt: title, onerror: broken })
  if (!show) broken()
  // A video has its own controls; pressing anything else opens it.
  else if (open && kind !== 'video') view.append(el('button', { type: 'button', className: 'made-open', ariaLabel: 'Open ' + title, onclick: open }), show)
  else view.append(show)
  if (show && kind !== 'picture' && kind !== 'video') show.inert = true // a picture of the thing: its text is not a second copy to walk through
  const rows = () => [open && { text: 'Open', icon: 'maximize', run: open }, ...actions].filter(Boolean)
  const save = el('button', { type: 'button', className: 'btn primary', textContent: 'Download', onclick: () => busy(save, download).catch(e => ctx.say(e.message)) })
  foot.append(icon(GLYPH[kind] || 'file', 18), words(ctx, title, el('small', { textContent: note })), save,
    rows().length ? ctx.iconButton('more', 'More for ' + title, e => ctx.openMenu(e.currentTarget, rows()), { ariaHasPopup: 'menu' }) : '')
  return rows().length ? contextMenu(ctx, card, rows, 'video, a') : card
}

/** The same card while the thing is being made: `step(text, done)`, `fail(text, again)`, and Stop. */
export function resultWait(ctx, { kind, title, ratio, stop }) {
  const { el } = ctx
  const { card, view, foot } = frame(ctx, { kind, title, ratio }, ' wait')
  const say = el('small', { role: 'status', textContent: 'Starting' })
  const bar = el('div', { className: 'made-bar', role: 'progressbar', ariaLabel: title, ariaValueMin: 0, ariaValueMax: 100 }, el('i'))
  const end = el('button', { type: 'button', className: 'btn', textContent: 'Stop', onclick: () => {
    end.disabled = true
    say.textContent = 'Stopping'
    stop()
  } })
  view.append(icon(GLYPH[kind] || 'file', 32), bar)
  foot.append(icon(GLYPH[kind] || 'file', 18), words(ctx, title, say), end)
  card.ariaBusy = 'true'
  card.step = (text, done) => {
    if (end.disabled) return // the person pressed Stop: nothing says otherwise any more
    if (say.textContent !== text) say.textContent = text
    const known = Number.isFinite(done)
    bar.classList.toggle('known', known)
    bar.ariaValueNow = known ? Math.round(Math.max(0, Math.min(1, done)) * 100) : null
    bar.firstChild.style.transform = known ? `scaleX(${Math.max(0, Math.min(1, done))})` : ''
  }
  card.fail = (text, again) => {
    card.classList.replace('wait', 'failed')
    card.ariaBusy = null
    say.textContent = text
    bar.remove()
    if (again) end.replaceWith(el('button', { type: 'button', className: 'btn', textContent: 'Try again', onclick: again }))
    else end.remove()
  }
  return card
}

/** The top left corner of a sheet: rows of texts, the first one is the heading. */
export function sheetPreview({ el }, rows) {
  const wide = Math.min(6, Math.max(1, ...rows.map(r => r.length)))
  const cells = (tag, r) => Array.from({ length: wide }, (_, i) => el(tag, { textContent: String(r[i] ?? ''), className: /^[^\p{L}]*\d[^\p{L}]*$/u.test(String(r[i] ?? '')) ? 'num' : '' }))
  const [head = [], ...body] = rows.slice(0, 13)
  return el('table', { className: 'made-sheet' }, el('thead', {}, el('tr', {}, ...cells('th', head))), el('tbody', {}, ...body.map(r => el('tr', {}, ...cells('td', r)))))
}
/** The top of the first page. `node` holds the text as it is shown elsewhere in OCADE. */
export const pagePreview = ({ el }, node) => el('div', { className: 'made-page' }, node)
/** The first slide, `node` drawn at 960 by 540; the card scales it. */
export const slidePreview = ({ el }, node) => el('div', { className: 'made-slide' }, node)
