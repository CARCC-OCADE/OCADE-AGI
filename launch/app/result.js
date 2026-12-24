// A finished thing in an answer: a preview, one main button (Download) and one menu for the rest. In a document or a
// spreadsheet a click on a text or a cell corrects it by hand, without AI and without internet.
import { asPng } from './actions-picture.js'
import { icon } from './icons.js'
import { resultCard } from './made.js'
import { Calc, colName, display, key, unkey } from './office-book.js'
import { live, printHtml, sanitize, setHtml } from './office-doc.js'
import { store as office } from './office-home.js'
import { SLIDE_W, writeDocx, writePptx, writeXlsx } from './office-ooxml.js'
import { renderSlide } from './office-slides.js'
import { files } from './store.js'
import { slug } from './docs.js'

const ROWS = 200
const COLS = 26
const NAMES = { picture: 'Picture', video: 'Video', sheet: 'Spreadsheet', doc: 'Document', deck: 'Slides', tool: 'Small program' }
const EXT = { sheet: '.xlsx', doc: '.docx', deck: '.pptx', tool: '.html' }
const load = t => (t.ref.in === 'office' ? office.get(t.ref.id) : files.get(t.ref.id))

/** The real file behind a thing: Excel, Word, PowerPoint, a picture or a page. */
export async function fileOf(t) {
  const f = await load(t)
  if (!f) return null
  if (t.kind === 'sheet') return new File([writeXlsx(f.data, new Calc(f.data))], slug(f.name) + EXT.sheet)
  if (t.kind === 'doc') return new File([await writeDocx({ ...f.data, html: sanitize(f.data.html), title: f.name })], slug(f.name) + EXT.doc)
  if (t.kind === 'deck') return new File([writePptx(f.data)], slug(f.name) + EXT.deck)
  return new File([f.blob], f.name, { type: f.type })
}

/** The card for one thing. `undo()` takes back what the answer did, when it can. */
export function madeCard(ctx, t, { undo } = {}) {
  const { say } = ctx
  const card = resultCard(ctx, {
    kind: t.kind, title: t.name.replace(/\.(png|jpe?g|webp|svg|mp4|webm)$/, ''), note: [NAMES[t.kind] || 'File', t.note].filter(Boolean).join('. '),
    open: t.kind === 'picture' ? () => large(ctx, t) : undefined,
    async download() {
      const f = await fileOf(t).catch(() => { throw new Error('The file could not be written. Try again.') })
      f ? ctx.download(f.name, f) : say('This file is not on this device.')
    },
    actions: [
      t.kind !== 'picture' && { text: 'Open large', icon: 'maximize', run: () => large(ctx, t) },
      ['doc', 'deck'].includes(t.kind) && { text: 'Save as PDF', icon: 'download', run: () => pdf(t, say) },
      t.drawn && { text: 'Save as PNG', icon: 'download', run: async () => { const f = await load(t); if (f) ctx.download(f.name.replace(/\.svg$/, '.png'), await asPng(f.blob)) } },
      (t.drawn || t.kind === 'video') && { text: 'Show code', icon: 'code', run: () => showCode(ctx, t) },
      t.kind === 'tool' && { text: 'Show code', icon: 'code', run: async () => { const f = await load(t); if (f) ctx.openCanvas(await f.blob.text()) } },
      undo && { text: 'Undo', icon: 'back', run: undo }
    ]
  })
  load(t).catch(() => null).then(f => (f ? card.show(preview(ctx, t, f)) : card.gone('This file is on the device where it was made, or it was deleted.')))
  return card
}
/** The address of a picture, or a node to look at and work in; null when it cannot be shown. */
function preview(ctx, t, f, big = false) {
  try { return DRAW[t.kind](ctx, f, big) } catch { return null }
}
/** Saves a correction made by hand, on the newest version: OCADE may have changed another part meanwhile. */
async function correct(ctx, id, change) {
  const now = await office.get(id)
  if (!now) return ctx.say('This file is not on this device any more.')
  change(now)
  await office.put(now).catch(() => ctx.say('Not saved: this browser is out of space.'))
}

// One address for each file while the page is open: an answer is drawn again and again.
const addresses = new Map()
const address = f => {
  if (!addresses.has(f.id)) addresses.set(f.id, URL.createObjectURL(f.blob))
  return addresses.get(f.id)
}
const DRAW = {
  picture: (ctx, f) => address(f),
  video: (ctx, f) => address(f),
  tool: ({ el }, f) => {
    const frame = el('iframe', { title: f.name.replace(/\.html$/, ''), className: 'made-frame' })
    frame.setAttribute('sandbox', 'allow-scripts allow-modals') // no origin of its own, no network (canvas.js)
    frame.onload = async () => frame.contentWindow?.postMessage({ html: await f.blob.text() }, '*')
    frame.src = '/canvas?' + Date.now()
    return frame
  },
  sheet: (ctx, f) => sheetView(ctx, f),
  doc: (ctx, f) => docView(ctx, f),
  deck: (ctx, f, big) => deckView(ctx, f, big)
}

function sheetView(ctx, f) {
  const { el } = ctx
  let at = Math.min(f.data.active || 0, f.data.sheets.length - 1)
  const box = el('div', { className: 'made-sheet' })
  const drawSheet = () => {
    const sheet = f.data.sheets[at]
    const calc = new Calc(f.data)
    let rows = 0
    let cols = 0
    for (const k in sheet.cells) { const { r, c } = unkey(k); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) }
    const table = el('table', { ariaLabel: sheet.name }, el('thead', {}, el('tr', {}, el('th', {}), ...Array.from({ length: Math.min(cols, COLS) }, (_, c) => el('th', { scope: 'col', textContent: colName(c) })))),
      el('tbody', {}, ...Array.from({ length: Math.min(rows, ROWS) }, (_, r) => el('tr', {}, el('th', { scope: 'row', textContent: r + 1 }), ...Array.from({ length: Math.min(cols, COLS) }, (_, c) => {
        const x = sheet.cells[key(r, c)]
        const v = calc.value(sheet.name, r, c)
        const td = el('td', { textContent: display(v, x?.s), tabIndex: 0, className: typeof v === 'number' ? 'n' : '', onclick: () => edit(td, r, c), onkeydown: e => { if (e.key === 'Enter' && e.target === td) { e.preventDefault(); edit(td, r, c) } } })
        if (x?.s?.b) td.style.fontWeight = '600'
        return td
      })))))
    const less = rows > ROWS || cols > COLS
    box.replaceChildren(el('div', { className: 'made-scroll' }, table), ...(less ? [el('p', { className: 'muted', textContent: `The preview shows the first ${ROWS} rows and ${COLS} columns. The download has all ${rows.toLocaleString()} rows.` })] : []),
      ...(f.data.sheets.length > 1 ? [el('div', { className: 'made-tabs', role: 'tablist' }, ...f.data.sheets.map((s, i) => el('button', { type: 'button', role: 'tab', ariaSelected: String(i === at), textContent: s.name, onclick: () => { at = i; drawSheet() } })))] : []))
  }
  function edit(td, r, c) {
    if (td.querySelector('input')) return
    const sheet = f.data.sheets[at]
    const was = String(sheet.cells[key(r, c)]?.v ?? '')
    let done = false
    const input = el('input', { value: was, ariaLabel: 'Cell ' + colName(c) + (r + 1) })
    const end = async keep => {
      if (done) return
      done = true
      const v = input.value
      if (keep && v !== was) {
        const put = book => { const s = book.sheets[at]; if (v === '') delete s.cells[key(r, c)]; else s.cells[key(r, c)] = { ...s.cells[key(r, c)], v } }
        put(f.data)
        await correct(ctx, f.id, now => put(now.data))
      }
      drawSheet()
      box.querySelectorAll('tbody tr')[r]?.children[c + 1]?.focus()
    }
    input.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); end(true) } else if (e.key === 'Escape') { e.stopPropagation(); end(false) }
    }
    input.onblur = () => end(true)
    td.replaceChildren(input)
    input.focus()
    input.select()
  }
  drawSheet()
  return box
}

function docView(ctx, f) {
  const page = ctx.el('div', { className: 'made-page', contentEditable: 'true', role: 'textbox', ariaMultiLine: 'true', ariaLabel: 'Text of ' + f.name, spellcheck: false })
  page.setAttribute('data-no-translate', '')
  setHtml(page, sanitize(f.data.html))
  let was = page.innerHTML
  let timer
  const save = () => {
    clearTimeout(timer)
    if (page.innerHTML === was) return
    was = page.innerHTML
    return correct(ctx, f.id, now => { now.data.html = sanitize(page.innerHTML) })
  }
  page.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 400) })
  page.addEventListener('blur', save)
  page.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) })
  page.addEventListener('drop', e => e.preventDefault())
  return page
}

function deckView({ el }, f, big) {
  let at = 0
  const stage = el('div', { className: 'made-stage' })
  const count = el('span', { className: 'muted', role: 'status' })
  const step = (label, glyph, by) => el('button', { type: 'button', className: 'icon-btn', ariaLabel: label, title: label, onclick: () => { at += by; show() } }, icon(glyph, 17))
  const back = step('Previous slide', 'back', -1)
  const next = step('Next slide', 'chevron', 1)
  const show = () => {
    const scale = (stage.clientWidth || (big ? 960 : 480)) / SLIDE_W
    stage.replaceChildren(renderSlide(f.data.slides[at], f.data, scale))
    count.textContent = `${at + 1} of ${f.data.slides.length}`
    back.disabled = !at
    next.disabled = at === f.data.slides.length - 1
  }
  new ResizeObserver(show).observe(stage)
  return el('div', { className: 'made-deck' }, stage, el('div', { className: 'row' }, back, count, next))
}

function large(ctx, t) {
  const { el } = ctx
  const view = el('div', { className: 'made-view live' })
  const d = el('dialog', { className: 'dialog made-large', ariaLabel: t.name }, el('div', { className: 'row' }, el('h2', { textContent: t.name }), el('span', { className: 'grow' }),
    el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => d.close() })), view)
  d.onclose = () => { d.remove(); document.dispatchEvent(new CustomEvent('ocade:made', { detail: t.ref.id })) }
  document.body.append(d)
  d.showModal()
  load(t).then(f => {
    const p = f && preview(ctx, t, f, true)
    view.replaceChildren(typeof p === 'string' ? el('img', { src: p, alt: t.name }) : p || '')
  })
}
async function showCode(ctx, t) {
  const f = await load(t)
  if (!f?.scene) return ctx.say('This file is not on this device.')
  const { el } = ctx
  const d = el('dialog', { className: 'dialog made-large', ariaLabel: 'Code of ' + t.name }, el('div', { className: 'row' }, el('h2', { textContent: 'Code' }), el('span', { className: 'grow' }),
    el('button', { type: 'button', className: 'btn', textContent: 'Copy', onclick: () => ctx.copy(f.scene.code) }), el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => d.close() })),
  el('pre', { className: 'made-code', tabIndex: 0 }, el('code', { textContent: f.scene.code })))
  d.onclose = () => d.remove()
  document.body.append(d)
  d.showModal()
}
async function pdf(t, say) {
  const f = await load(t)
  if (!f) return say('This file is not on this device.')
  if (t.kind === 'doc') return printHtml(live(sanitize(f.data.html)), f.name)
  printHtml(f.data.slides.filter(s => !s.hidden).map(s => { const n = renderSlide(s, f.data, 1); n.style.cssText += ';position:relative;overflow:hidden;break-after:page;zoom:.72'; return n.outerHTML }).join(''), f.name, '@page{size:landscape;margin:8mm}.sl-obj{position:absolute}.sl-obj img{width:100%;height:100%;object-fit:contain}.sl-text{position:absolute;inset:0;display:flex;flex-direction:column;padding:6px 10px;line-height:1.25}')
}
