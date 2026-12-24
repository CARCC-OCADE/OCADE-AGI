// What OCADE can do in Office, for the shared list (actions.js). Files go into the same store the editors open.
import { describe } from './actions.js'
import { Calc, FORMATS, addr, colName, display, isErr, key, newBook, newSheet, parseRange, shift, uniqueName, unkey } from './office-book.js'
import { CHARTS } from './office-chart.js'
import { sanitize, toMarkdown } from './office-doc.js'
import { importFile, make, store } from './office-store.js'
import { LAYOUTS, THEMES, layoutSlide } from './office-slides.js'
import { chartPicture, compute, dataBook, strangeNumbers } from './figures.js'
import { asPng, blobOf } from './actions-picture.js'
import { final } from './work.js'

const text = (description, more = {}) => ({ type: 'string', description, ...more })
/** A saved Office file as a thing the next step, and the person, can open. */
export const officeThing = (f, note = '') => ({ kind: f.kind, name: f.name, ref: { in: 'office', id: f.id }, note })
/** Saves a new file; the stamp tells later whether the person has worked on it since. */
export async function keepFile(f, job) {
  await store.put({ ...f, account: job.account, ...(job.temporary ? { temporary: true } : {}) })
  return { id: f.id, stamp: (await store.get(f.id)).updated }
}
/** Takes a file OCADE made away again, unless the person has changed it meanwhile. */
export async function takeBack({ id, stamp }) {
  const f = await store.get(id)
  if (!f) return
  if (f.updated !== stamp) throw new Error(`“${f.name}” was changed after OCADE made it, so it stays.`)
  await store.remove(id)
}
/** Takes back the last change: the file keeps the version before it beside the present one. */
async function putBack({ id, stamp, made }) {
  if (made) return takeBack({ id, stamp })
  const f = await store.get(id)
  if (!f) throw new Error('That file is not on this device any more.')
  if (f.updated !== stamp || !f.previous) throw new Error(`“${f.name}” was changed since, so this change stays.`)
  await store.put({ ...f, data: f.previous, previous: null })
}
/** Reads the file, lets `change` work on it and saves it. Another tab may have saved it meanwhile: then nothing happens. */
async function changeFile(thing, change, job) {
  const own = thing.ref.in === 'box' // the attached file itself stays as it is; its copy is changed and kept
  const f = own ? { ...await officeFile(thing, job), account: job.account, ...(job.temporary ? { temporary: true } : {}) } : await store.get(thing.ref.id)
  if (!f) throw final('That file is not on this device any more.')
  if (thing.stamp && f.updated !== thing.stamp) throw final('The file was changed while OCADE was working, so nothing was done. Send your message again.')
  if (!own) f.previous = structuredClone(f.data)
  await change(f)
  await store.put(f)
  thing.stamp = (await store.get(f.id)).updated // the next step of the same wish works on what this one saved
  if (own) thing.ref = { in: 'office', id: f.id }
  return { id: f.id, stamp: thing.stamp, ...(own ? { made: true } : {}) }
}

// ---------- what an attached or earlier file holds ----------
const TABLE = /\.(xlsx|csv|tsv)$/i
const PAGES = /\.(docx|md|markdown)$/i
const SLIDES = /\.pptx$/i
/** The kind of Office file a name stands for, or nothing. */
export const officeKind = name => (TABLE.test(name) ? 'sheet' : PAGES.test(name) ? 'doc' : SLIDES.test(name) ? 'deck' : undefined)
/** The Office file behind a thing: from the store, or read from what the person attached. */
async function officeFile(thing, job) {
  if (thing.ref.in === 'office') return store.get(thing.ref.id)
  return (thing.read ||= importFile(thing.ref.file, job))
}
/** A file from the message box as a thing of its real kind, with the text the model reads. */
export async function boxThing(a, job) {
  const thing = { kind: { image: 'picture', pdf: 'pdf', text: 'text' }[a.kind] || 'file', name: a.file.name, ref: { in: 'box', file: a.file }, text: a.text || '' }
  const kind = officeKind(a.file.name)
  if (!kind || a.kind !== 'text') return thing
  const { data } = await officeFile(thing, job)
  if (kind !== 'sheet') return { ...thing, kind, text: '' }
  if (!data.sheets.some(s => Object.keys(s.cells).length)) return thing
  return { ...thing, kind: 'sheet', text: '', data }
}
const used = sheet => {
  let rows = 0
  let cols = 0
  for (const k in sheet.cells) { const { r, c } = unkey(k); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) }
  return { rows, cols }
}
/** A sheet as numbered rows; formulas as they are written, so they can be changed. A long one shows its start and end. */
function sheetText(sheet, name, most = 400) {
  const { rows, cols } = used(sheet)
  const line = r => `${r + 1}\t` + Array.from({ length: Math.min(cols, 60) }, (_, c) => String(sheet.cells[key(r, c)]?.v ?? '').replace(/\s+/g, ' ').slice(0, 200)).join('\t')
  const shown = rows > most ? [...Array(most - 5).keys(), ...Array.from({ length: 5 }, (_, i) => rows - 5 + i)] : [...Array(rows).keys()]
  return `${name}: ${rows} rows, columns A to ${colName(Math.max(0, cols - 1))}\n${shown.map(line).join('\n')}${rows > most ? `\n(${rows - most} rows in the middle are not shown)` : ''}`
}
const blocks = html => [...new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.childNodes].filter(n => n.nodeType === 1 || n.nodeValue.trim())
const words = html => toMarkdown(html).trim()
/** Fills in `text`, what the model reads of each Office file, and names the tables it can calculate with. */
export async function readOffice(things, job) {
  const books = await tables(things, job)
  for (const [id, t] of things) {
    if (t.kind === 'sheet') {
      const { data } = await officeFile(t, job)
      t.values = () => valuesOf(data)
      const most = Math.max(20, Math.floor(400 / data.sheets.length))
      t.text = data.sheets.map(s => sheetText(s, id === 'open' ? `Sheet ${JSON.stringify(s.name)}` : `Sheet ${JSON.stringify(s.name)}, for formulas ${books.from.find(b => b.id === id && b.name === s.name).data}`, most)).join('\n\n') + (t.note ? '\nOCADE checked it: ' + t.note : '')
    } else if (t.kind === 'doc') t.text = blocks((await officeFile(t, job)).data.html).map((n, i) => `[${i + 1}] ${words(n.outerHTML || n.nodeValue)}`).join('\n')
    else if (t.kind === 'deck') t.text = (await officeFile(t, job)).data.slides.map((s, i) => `Slide ${i + 1} (${s.layout})\n` + s.objects.map((o, j) => (o.html ? `  [${j + 1}] ${words(o.html).replace(/\n+/g, ' / ')}` : `  [${j + 1}] ${o.type}`)).join('\n') + (s.notes ? `\n  notes: ${s.notes}` : '')).join('\n')
  }
}
/** The first sheet that holds something, as rows of worked-out values. */
function valuesOf(book) {
  const sheet = book.sheets.find(s => Object.keys(s.cells).length) || book.sheets[0]
  const calc = new Calc(book)
  const { rows, cols } = used(sheet)
  return Array.from({ length: Math.min(rows, 20_000) }, (_, r) => Array.from({ length: cols }, (_, c) => { const v = calc.value(sheet.name, r, c); return isErr(v) ? null : v }))
}
async function tables(things, job) {
  const books = []
  for (const [id, t] of things) if (t.kind === 'sheet') books.push({ id, book: (await officeFile(t, job)).data })
  return dataBook(books)
}
/** Refuses numbers the model made up although there is a table to take them from. The person's wish and files may name any number. */
function honest(text, job) {
  const things = [...job.things.values()]
  if (!things.some(t => t.kind === 'sheet')) return
  const strange = strangeNumbers(text, [job.wish, ...things.map(t => t.text || '')])
  if (!strange.length) return
  if (job.lastTry) return void job.notes.push(`Check these numbers: they are not in your files. ${strange.slice(0, 8).join(', ')}`)
  throw new Error(`These numbers are not in the files: ${strange.slice(0, 8).join(', ')}. Work them out with formulas, such as {{=SUM(Data1!B2:B9)}} in documents and slides, or leave them out.`)
}
async function pictureOf(id, job) {
  const t = job.things.get(String(id))
  if (t?.kind !== 'picture') throw new Error(`${id} is not a picture. Use the id of a picture, such as f1.`)
  const blob = await blobOf(t)
  if (!blob) throw new Error(`The picture ${t.name} is not on this device any more.`)
  const flat = await asPng(blob) // Word and PowerPoint take no SVG
  return { alt: t.name, src: await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error(`${t.name} could not be read.`)); r.readAsDataURL(flat) }) }
}

// ---------- spreadsheets ----------
const RANGE = text('Cells, such as D2:D40. Leave the last row out, as in D2:D, for all rows down to the end')
const CELLS = {
  set: { type: 'object', description: 'Single cells: {"B2":"120","B9":"=SUM(B2:B8)"}' },
  fill: { type: 'array', maxItems: 100, items: { type: 'object', required: ['range', 'formula'], properties: { range: RANGE, formula: text('The formula for the first cell; it moves along as when copying') } } },
  format: { type: 'array', maxItems: 100, items: { type: 'object', required: ['range', 'as'], properties: { range: RANGE, as: { type: 'string', enum: ['heading', 'bold', ...Object.keys(FORMATS)] }, currency: text('Its sign, for currency') } } },
  charts: { type: 'array', maxItems: 10, items: { type: 'object', required: ['type', 'range'], properties: { type: { type: 'string', enum: Object.keys(CHARTS) }, range: text('Labels in the first column, names in the first row'), title: text('Title') } } }
}
function cellsOf(range, sheet) {
  const open = /^([A-Z]{1,3})(\d+):([A-Z]{1,3})$/i.exec(range.trim())
  const g = parseRange(open ? `${range.trim()}${Math.max(used(sheet).rows, +open[2])}` : range.replace(/\$/g, ''))
  if (!g || (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 400_000) throw new Error(`${range} is not a range of cells.`)
  return g
}
/** Writes into a sheet what the model asked for; `touched` collects the cells to check. */
function edit(sheet, e, touched) {
  const put = (r, c, v) => {
    const k = key(r, c)
    if (v === '' || v == null) return void delete sheet.cells[k]
    sheet.cells[k] = { ...sheet.cells[k], v: String(v) }
    if (String(v).startsWith('=')) touched.push([sheet, r, c])
  }
  const each = (range, run) => { const g = cellsOf(range, sheet); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) run(r, c, g) }
  for (const range of e.clear || []) each(range, (r, c) => put(r, c, ''))
  const start = e.append ? used(sheet).rows : 0
  ;(e.rows || e.append || []).forEach((row, r) => row.forEach((v, c) => put(start + r, c, v)))
  for (const [a, v] of Object.entries(e.set || {})) { const g = cellsOf(a, sheet); put(g.r1, g.c1, v) }
  for (const f of e.fill || []) {
    if (!f.formula.startsWith('=')) throw new Error(`${f.formula} is not a formula: it must start with =.`)
    each(f.range, (r, c, g) => put(r, c, shift(f.formula, r - g.r1, c - g.c1)))
  }
  for (const f of e.format || []) each(f.range, (r, c) => {
    const k = key(r, c)
    const style = f.as === 'heading' ? { b: true, fill: '#1f4e79', color: '#ffffff' } : f.as === 'bold' ? { b: true } : { fmt: f.as, ...(f.currency ? { cur: f.currency.slice(0, 4) } : {}) }
    if (sheet.cells[k]) sheet.cells[k].s = { ...sheet.cells[k].s, ...style }
  })
  for (const c of e.charts || []) { cellsOf(c.range, sheet); sheet.charts.push({ id: crypto.randomUUID().slice(0, 8), type: c.type, range: c.range.toUpperCase(), title: c.title || '' }) }
}
/** Every formula that was written must give a value. */
function calculates(book, touched) {
  const calc = new Calc(book)
  const wrong = touched.filter(([s, r, c]) => isErr(calc.value(s.name, r, c)))
  if (wrong.length) throw new Error('These formulas do not work: ' + wrong.slice(0, 6).map(([s, r, c]) => `${s.name}!${addr(r, c)} ${s.cells[key(r, c)].v} gives ${display(calc.value(s.name, r, c))}`).join('; ') + '.')
}
const sheetName = name => String(name || '').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Sheet'
function widths(sheet) {
  const { rows, cols } = used(sheet)
  for (let c = 0; c < cols; c++) {
    let most = 0
    for (let r = 0; r < Math.min(rows, 200); r++) { const v = sheet.cells[key(r, c)]?.v || ''; if (v[0] !== '=') most = Math.max(most, v.length) }
    sheet.cols[c] ??= Math.min(280, Math.max(80, most * 8 + 20))
  }
}
const ROWS = { type: 'array', maxItems: 5000, items: { type: 'array', maxItems: 200, items: { type: 'string' } } }

describe('office', 'Office', [{
  name: 'make_sheet',
  title: 'Making the spreadsheet',
  about: 'Makes a new spreadsheet that saves as Excel. Give rows (the first row holds the headings), or "data" to start from all rows of a table that is there, without copying them. A cell that starts with = is a formula, such as =SUM(B2:B9): every total, average and share must be one.',
  words: 'शीट तालिका बजट excel workbook spreadsheet table budget invoice csv',
  input: {
    name: text('Name of the file', { maxLength: 80 }),
    sheets: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { name: text('Name of the sheet'), data: text('Id of a spreadsheet, such as f1: this sheet starts with its rows'), from: text('Which of its sheets, by name'), rows: ROWS, ...CELLS } } }
  },
  needs: ['name', 'sheets'],
  gives: 'sheet',
  effect: 'makes',
  async run({ name, sheets }, job) {
    const book = newBook(name)
    book.sheets = []
    const touched = []
    for (const s of sheets) {
      const sheet = newSheet(uniqueName(book, sheetName(s.name)))
      book.sheets.push(sheet)
      if (s.data) {
        const t = job.things.get(s.data)
        if (t?.kind !== 'sheet') throw new Error(`${s.data} is not a spreadsheet.`)
        const { sheets: all } = (await officeFile(t, job)).data
        const source = all.find(x => x.name === s.from) || all[0]
        Object.assign(sheet, structuredClone(source), { name: sheet.name })
      }
      edit(sheet, s, touched)
      for (const k in sheet.cells) if (k.startsWith('0,')) sheet.cells[k].s = { b: true, ...sheet.cells[k].s }
      if (used(sheet).rows > 1) sheet.freeze = { r: 1, c: 0 }
      widths(sheet)
    }
    calculates(book, touched)
    honest(JSON.stringify(sheets.map(s => [s.rows, s.set])), job)
    const f = make('sheet', name, book)
    const undo = await keepFile(f, job)
    return { text: `Made “${name}”.`, thing: officeThing(f), undo }
  },
  async check({ thing }) {
    const f = await store.get(thing.ref.id)
    return f && f.data.sheets.some(s => Object.keys(s.cells).length) ? true : 'The spreadsheet is empty.'
  },
  undo: takeBack
}, {
  name: 'change_sheet',
  title: 'Changing the spreadsheet',
  about: 'Changes the spreadsheet that is open: cells, formulas, new rows at the end, formats, charts, new sheets. Only what is named changes. Every total, average and share must be a formula.',
  words: 'excel cell column row formula chart sort total add',
  input: {
    file: { type: 'string', thing: ['sheet'], description: 'The spreadsheet to change.' },
    edits: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { sheet: text('Name of the sheet; a new name adds a sheet'), clear: { type: 'array', maxItems: 100, items: RANGE }, append: { ...ROWS, description: 'New rows after the last one' }, ...CELLS } } }
  },
  needs: ['file', 'edits'],
  gives: 'sheet',
  effect: 'changes',
  async run({ file, edits }, job) {
    const thing = job.things.get(file)
    const undo = await changeFile(thing, f => {
      const book = f.data
      const touched = []
      for (const e of edits) {
        let sheet = e.sheet ? book.sheets.find(s => s.name.toLowerCase() === e.sheet.toLowerCase()) : book.sheets[book.active] || book.sheets[0]
        if (!sheet) book.sheets.push(sheet = newSheet(uniqueName(book, sheetName(e.sheet))))
        edit(sheet, e, touched)
      }
      calculates(book, touched)
      honest(JSON.stringify(edits.map(e => [e.append, e.set])), job)
    }, job)
    return { text: `Changed “${thing.name}”.`, thing, undo }
  },
  check: async ({ thing }) => ((await store.get(thing.ref.id)) ? true : 'The spreadsheet was not saved.'),
  undo: putBack
}, {
  name: 'make_doc',
  title: 'Writing the document',
  about: 'Writes a new document that saves as Word: report, letter, summary, offer, notes. Write it whole, in Markdown. Numbers that have to be worked out: {{=SUM(Data1!B2:B9)}}, with |number, |whole, |percent or |date for the format. A chart: {{chart column Data1!A1:B9 | Title}} on its own line. A picture: ![caption](f2) on its own line.',
  words: 'पत्र रिपोर्ट दस्तावेज़ word document report letter contract minutes cv resume essay proposal',
  input: { name: text('Name of the file', { maxLength: 80 }), text: text('The whole document in Markdown') },
  needs: ['name', 'text'],
  gives: 'doc',
  effect: 'makes',
  async run({ name, text: md }, job) {
    const f = make('doc', name, { html: await pageHtml(md, job), header: '', footer: '', comments: [] })
    const undo = await keepFile(f, job)
    return { text: `Wrote “${name}”.`, thing: officeThing(f), undo }
  },
  async check({ thing }) {
    const f = await store.get(thing.ref.id)
    return f && words(f.data.html).length > 1 ? true : 'The document is empty.'
  },
  undo: takeBack
}, {
  name: 'change_doc',
  title: 'Changing the document',
  about: 'Changes the document that is open, paragraph by paragraph. Each paragraph has its number in square brackets; the numbers stay those of the document as it was. Paragraphs that are not named stay exactly as they are. Text in Markdown, with formulas, charts and pictures as in make_doc.',
  words: 'word rewrite shorter longer translate correct tone add paragraph',
  input: {
    file: { type: 'string', thing: ['doc'], description: 'The document to change.' },
    edits: { type: 'array', minItems: 1, maxItems: 300, items: { type: 'object', required: ['do', 'paragraph'], properties: { do: { type: 'string', enum: ['replace', 'add_after', 'delete'] }, paragraph: { type: 'integer', minimum: 0, description: 'Its number; add_after 0 is the very top' }, text: text('The new text in Markdown') } } }
  },
  needs: ['file', 'edits'],
  gives: 'doc',
  effect: 'changes',
  async run({ file, edits }, job) {
    const thing = job.things.get(file)
    const undo = await changeFile(thing, async f => {
      const list = blocks(f.data.html).map(n => n.outerHTML || `<p>${sanitize(n.nodeValue)}</p>`)
      const top = []
      const after = list.map(() => [])
      for (const e of edits) {
        if (e.paragraph > list.length || (e.do !== 'add_after' && !e.paragraph)) throw new Error(`There is no paragraph ${e.paragraph}. The document has ${list.length}.`)
        const html = e.do === 'delete' ? '' : await pageHtml(e.text || '', job)
        if (e.do === 'add_after') (e.paragraph ? after[e.paragraph - 1] : top).push(html)
        else list[e.paragraph - 1] = html
      }
      f.data.html = top.join('') + list.map((html, i) => html + after[i].join('')).join('') || '<p><br></p>'
    }, job)
    return { text: `Changed “${thing.name}”.`, thing, undo }
  },
  check: async ({ thing }) => ((await store.get(thing.ref.id)) ? true : 'The document was not saved.'),
  undo: putBack
}, {
  name: 'make_deck',
  title: 'Making the slides',
  about: 'Makes a new presentation that saves as PowerPoint. Short points (at most 6 on a slide, under 12 words each), real content, speaker notes. Numbers that have to be worked out: {{=SUM(Data1!B2:B9)}}.',
  words: 'स्लाइड प्रस्तुति powerpoint presentation slides deck pitch talk',
  input: { name: text('Name of the file', { maxLength: 80 }), theme: { type: 'string', enum: Object.keys(THEMES) }, slides: { type: 'array', minItems: 1, maxItems: 40, items: slideShape() } },
  needs: ['name', 'slides'],
  gives: 'deck',
  effect: 'makes',
  async run({ name, theme = 'light', slides }, job) {
    const deck = { kind: 'deck', name, theme, slides: [] }
    for (const s of slides) deck.slides.push(await slideOf(s, THEMES[theme], job))
    const f = make('deck', name, deck)
    const undo = await keepFile(f, job)
    return { text: `Made “${name}” with ${slides.length} slides.`, thing: officeThing(f), undo }
  },
  check: async ({ thing }) => ((await store.get(thing.ref.id))?.data.slides.length ? true : 'There are no slides.'),
  undo: takeBack
}, {
  name: 'change_deck',
  title: 'Changing the slides',
  about: 'Changes the presentation that is open. Slide numbers stay those of the presentation as it was. "text" gives one box of a slide new text and keeps its look; "replace" makes the slide anew; "add_after" adds one; slides that are not named stay as they are.',
  words: 'powerpoint slide theme notes shorter add remove',
  input: {
    file: { type: 'string', thing: ['deck'], description: 'The presentation to change.' },
    theme: { type: 'string', enum: Object.keys(THEMES) },
    edits: { type: 'array', maxItems: 100, items: { type: 'object', required: ['do', 'slide'], properties: { do: { type: 'string', enum: ['text', 'notes', 'replace', 'add_after', 'delete'] }, slide: { type: 'integer', minimum: 0 }, box: { type: 'integer', minimum: 1, description: 'For text: the number of the box' }, text: text('For text (Markdown) and notes'), new: slideShape() } } }
  },
  needs: ['file'],
  gives: 'deck',
  effect: 'changes',
  async run({ file, theme, edits = [] }, job) {
    const thing = job.things.get(file)
    const undo = await changeFile(thing, async f => {
      const deck = f.data
      if (theme) deck.theme = theme
      const look = THEMES[deck.theme] || deck.customTheme || THEMES.light
      const list = deck.slides.map(s => [s])
      list.unshift([]) // what comes before the first slide
      for (const e of edits) {
        const at = list[e.slide]
        if (!at || (!e.slide && e.do !== 'add_after')) throw new Error(`There is no slide ${e.slide}. There are ${list.length - 1}.`)
        const old = deck.slides[e.slide - 1]
        if (e.do === 'add_after') at.push(await slideOf(e.new || {}, look, job))
        else if (e.do === 'delete') at[0] = null
        else if (e.do === 'replace') at[0] = await slideOf(e.new || {}, look, job)
        else if (e.do === 'notes') old.notes = compute(e.text || '', job.data ||= await tables(job.things, job))
        else {
          const box = old.objects[(e.box || 1) - 1]
          if (box?.html == null) throw new Error(`Slide ${e.slide} has no text box ${e.box}.`)
          box.html = await pageHtml(e.text || '', job)
        }
      }
      deck.slides = list.flat().filter(Boolean)
      if (!deck.slides.length) throw new Error('At least one slide must stay.')
    }, job)
    return { text: `Changed “${thing.name}”.`, thing, undo }
  },
  check: async ({ thing }) => ((await store.get(thing.ref.id)) ? true : 'The slides were not saved.'),
  undo: putBack
}])

/** Markdown with formulas, charts and pictures as safe HTML for a document or a text box. */
async function pageHtml(md, job) {
  honest(md, job)
  const book = (job.data ||= await tables(job.things, job))
  const media = []
  const hold = make => { media.push(make); return `\n\nOCADEMEDIA${media.length - 1}X\n\n` }
  md = compute(md, book)
    .replace(/\{\{\s*chart\s+(\w+)\s+([^|}]+?)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_, type, range, title) => hold(async () => ({ src: await chartPicture({ type, range, title }, book), alt: title || 'Chart' })))
    .replace(/!\[([^\]]*)\]\(\s*(open|[a-z]\d+)\s*\)/g, (_, alt, id) => hold(async () => { const p = await pictureOf(id, job); return { ...p, alt: alt || p.alt } }))
  const box = document.createElement('div')
  box.append(job.markdown(md))
  // The chat shows headings two levels smaller than a document has them.
  let html = sanitize(box.innerHTML.replace(/<(\/?)h([3-6])\b/g, (_, end, n) => `<${end}h${n - 2}`))
  for (let i = 0; i < media.length; i++) {
    const img = Object.assign(document.createElement('img'), await media[i]())
    img.style.width = '80%'
    html = html.replace(`OCADEMEDIA${i}X`, () => sanitize(img.outerHTML))
  }
  return html
}
function slideShape() {
  const list = { type: 'array', maxItems: 12, items: { type: 'string' } }
  return { type: 'object', properties: { layout: { type: 'string', enum: Object.keys(LAYOUTS).filter(l => l !== 'blank') }, title: text('Title'), subtitle: text('For title and section'), bullets: list, left: list, right: list, leftTitle: text('For comparison'), rightTitle: text('For comparison'), quote: text('For quote'), author: text('For quote'), notes: text('Speaker notes'),
    picture: text('Id of a picture for this slide, such as f2'), chart: { type: 'object', properties: { type: { type: 'string', enum: Object.keys(CHARTS) }, range: text('Such as Data1!A1:B9'), title: text('Title') } } } }
}
async function slideOf(s, theme, job) {
  honest(JSON.stringify(s), job)
  const book = (job.data ||= await tables(job.things, job))
  const fill = v => (typeof v === 'string' ? compute(v, book) : Array.isArray(v) ? v.map(fill) : v)
  const filled = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'chart' ? v : fill(v)]))
  const seen = s.picture ? await pictureOf(s.picture, job) : s.chart ? { src: await chartPicture(s.chart, book), alt: s.chart.title || 'Chart' } : null
  const beside = seen && s.bullets?.length
  const slide = layoutSlide(seen ? (beside ? 'two' : 'titleOnly') : LAYOUTS[s.layout] && s.layout !== 'image' ? s.layout : 'content', theme, beside ? { ...filled, left: filled.bullets, right: [''] } : filled)
  if (!seen) return slide
  if (beside) slide.objects.pop()
  const room = beside ? { x: 490, y: 130, w: 410, h: 370 } : { x: 60, y: 120, w: 840, h: 390 }
  const size = await new Promise(resolve => { const i = new Image(); i.onload = () => resolve([i.naturalWidth, i.naturalHeight]); i.onerror = () => resolve(null); i.src = seen.src })
  if (!size) throw new Error(`${seen.alt} is not a picture this browser can show.`)
  const scale = Math.min(room.w / size[0], room.h / size[1])
  const [w, h] = size.map(n => Math.round(n * scale))
  slide.objects.push({ id: crypto.randomUUID().slice(0, 8), type: 'image', src: seen.src, alt: seen.alt, x: Math.round(room.x + (room.w - w) / 2), y: Math.round(room.y + (room.h - h) / 2), w, h })
  return slide
}
