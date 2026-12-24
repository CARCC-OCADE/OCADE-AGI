// What OCADE made, shown in the chat: a picture, a video, a document, a sheet, slides. One card for all of them, with a
// large preview, the title, Download, and one menu with the rest. While it is being made the same card, at the same
// size, says what is happening and how far it is, with Stop. This file draws the shell; what goes into it, and saving, is result.js.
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

// What a person can type in, and links, keep the browser's own menu.
const OWN_MENU = 'video, a, input, textarea, select, [contenteditable=true]'

/**
 * A finished thing. `preview` is the address of a picture or video, or a node that may be worked in (cells, text, pages).
 * Without it the card shows that it is loading until `card.show(preview)`; `card.gone(text)` when there is no file at all.
 * `open` is what a press on a picture does; a node is never covered, so give its card an "Open large" row in `actions`.
 */
export function resultCard(ctx, { kind, title, note = '', preview, ratio, open, download, actions = [] }) {
  const { el } = ctx
  const { card, view, foot } = frame(ctx, { kind, title, ratio }, '')
  const alone = text => { view.classList.remove('live'); view.replaceChildren(icon(GLYPH[kind] || 'file', 32), el('p', { textContent: text })) }
  const broken = () => alone('No preview. The file itself can be downloaded.')
  const rows = () => (foot.classList.contains('empty') ? [] : [open && { text: 'Open', icon: 'maximize', run: open }, ...actions].filter(Boolean))
  card.show = p => {
    card.ariaBusy = null
    view.classList.toggle('live', Boolean(p) && typeof p !== 'string')
    if (!p) return broken()
    if (typeof p !== 'string') return view.replaceChildren(p)
    const show = kind === 'video' ? el('video', { src: p, controls: true, playsInline: true, preload: 'metadata', ariaLabel: title, onerror: broken })
      : el('img', { src: p, alt: title, onerror: broken })
    // A video has its own controls; pressing a picture opens it.
    view.replaceChildren(...(open && kind !== 'video' ? [el('button', { type: 'button', className: 'made-open', ariaLabel: 'Open ' + title, onclick: open })] : []), show)
  }
  card.gone = text => {
    card.ariaBusy = null
    foot.classList.add('empty')
    for (const b of foot.querySelectorAll('button')) b.hidden = true
    alone(text)
  }
  const save = el('button', { type: 'button', className: 'btn primary', textContent: 'Download', onclick: () => busy(save, download).catch(e => ctx.say(e.message)) })
  foot.append(icon(GLYPH[kind] || 'file', 18), words(ctx, title, el('small', { textContent: note })), save,
    rows().length ? ctx.iconButton('more', 'More for ' + title, e => ctx.openMenu(e.currentTarget, rows()), { ariaHasPopup: 'menu' }) : '')
  if (preview === undefined) {
    card.ariaBusy = 'true'
    view.append(el('span', { className: 'spinner', role: 'status', ariaLabel: 'Loading' }))
  } else card.show(preview)
  return rows().length ? contextMenu(ctx, card, rows, OWN_MENU) : card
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
