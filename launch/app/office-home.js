// The Office home: new workbooks, documents and presentations (blank or from templates), recent files kept on
// this device (IndexedDB, autosaved), and opening .xlsx/.csv/.docx/.md/.txt/.pptx files from the device.
import { newBook, key, parseTable } from './office-book.js'
import { toSerial } from './office-formula.js'
import { newDeck, layoutSlide, THEMES } from './office-slides.js'
import { readXlsx, readDocx, readPptx } from './office-ooxml.js'
import { sanitize } from './office-doc.js'

const DB = 'ocade-office'
// One connection for the page: a save made while the page closes has no time to open another.
let connection
const open = () => (connection ??= new Promise((resolve, reject) => {
  const req = indexedDB.open(DB, 1)
  req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'id' })
  req.onsuccess = () => {
    req.result.onclose = req.result.onversionchange = () => { req.result.close(); connection = undefined }
    resolve(req.result)
  }
  req.onerror = () => { connection = undefined; reject(req.error) }
}))
const tx = async (mode, fn) => {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction('files', mode)
    const out = fn(t.objectStore('files'))
    t.oncomplete = () => resolve(out?.result ?? out)
    t.onerror = t.onabort = () => reject(t.error)
  })
}
const held = new Map() // files of temporary chats: never written to the device
let last = 0
export const store = {
  all: () => tx('readonly', s => s.getAll()),
  get: async id => (held.has(id) ? structuredClone(held.get(id)) : tx('readonly', s => s.get(id))),
  put: async f => {
    // Every save has its own stamp, also two within one millisecond: a change is recognised by it.
    const saved = { ...f, by: undefined, updated: (last = Math.max(Date.now(), last + 1)) }
    if (f.temporary) held.set(f.id, structuredClone(saved))
    else await tx('readwrite', s => s.put(saved))
    tell(f.id)
  },
  /** Changes a few fields of the file as it is stored now, which another tab may have saved since this one read it. */
  patch: async (id, change) => { const f = await store.get(id); if (f) await store.put({ ...f, ...change }) },
  /** Saves what the editor `by` holds. If someone else saved the file after this editor read it, theirs stays and `file`
   * becomes a file of its own, a copy. Resolves to true then. */
  async save(file, by) {
    const { id } = file
    let copied = false
    await tx('readwrite', s => {
      const read = s.get(id)
      read.onsuccess = () => {
        const now = read.result
        if (file.id === id && now && now.by !== by && now.updated !== file.updated) {
          Object.assign(file, { id: crypto.randomUUID(), name: file.name + ' (copy)' })
          copied = true
        }
        s.put({ ...file, by, updated: Math.max(Date.now(), (now?.updated || 0) + 1) })
      }
    })
    tell(file.id)
    return copied
  },
  remove: async id => { if (!held.delete(id)) await tx('readwrite', s => s.delete(id)) }
}
// A page that closes cannot wait for the database. What it had not saved yet waits here for the next visit.
const RESCUE = 'ocade.office.rescue.'
export const rescue = {
  keep: (file, by) => localStorage.setItem(RESCUE + by, JSON.stringify({ file, by })),
  drop: by => localStorage.removeItem(RESCUE + by),
  /** Saves what closed pages left. Resolves to true when one of them had to become a copy. */
  async restore() {
    let copied = false
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(RESCUE))) {
      const { file, by } = JSON.parse(localStorage.getItem(key))
      copied = await store.save(file, by) || copied
      localStorage.removeItem(key)
    }
    return copied
  }
}
// Open editors in other tabs hear which file was saved.
let tabs // opened with the first save, so that reading this file starts nothing
const tell = id => (tabs ??= new BroadcastChannel('ocade.office')).postMessage(id)
export const KINDS = { sheet: 'Workbook', doc: 'Document', deck: 'Presentation' }
const ICON = { sheet: '▦', doc: '¶', deck: '▭' }

// ---------- templates ----------
const rows = (sheet, data, styles = {}) => data.forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v != null) sheet.cells[key(r, c)] = { v: String(v), ...(styles[r] ? { s: { ...styles[r] } } : {}) } }))
const HEAD = { b: true, fill: '#1f4e79', color: '#ffffff' }
export const TEMPLATES = {
  sheet: {
    blank: { name: 'Blank workbook', make: () => newBook('Book') },
    budget: { name: 'Monthly budget', make: () => {
      const b = newBook('Monthly budget')
      const s = b.sheets[0]
      s.name = 'Budget'
      rows(s, [['Category', 'Planned', 'Actual', 'Difference'], ['Rent', 25000, 25000], ['Groceries', 8000, 9200], ['Transport', 3000, 2600], ['Utilities', 2500, 2700], ['Savings', 10000, 8000], ['Fun', 4000, 5100], ['Total']], { 0: HEAD })
      for (let r = 1; r <= 6; r++) s.cells[key(r, 3)] = { v: `=B${r + 1}-C${r + 1}` }
      s.cells[key(7, 0)] = { v: 'Total', s: { b: true } }
      for (const c of [1, 2, 3]) s.cells[key(7, c)] = { v: `=SUM(${'ABCD'[c]}2:${'ABCD'[c]}7)`, s: { b: true, border: true } }
      for (let r = 1; r <= 7; r++) for (const c of [1, 2, 3]) s.cells[key(r, c)].s = { ...s.cells[key(r, c)].s, fmt: 'currency', cur: '₹', dec: 0 }
      s.cols = { 0: 140, 1: 110, 2: 110, 3: 110 }
      s.cond.push({ range: 'D2:D7', op: '<', a: '0', fill: '#fde2e2', color: '#9b1c1c' })
      s.charts.push({ id: 'c1', type: 'column', range: 'A1:C7', title: 'Planned vs actual' })
      s.freeze = { r: 1, c: 0 }
      return b
    } },
    invoice: { name: 'Invoice', make: () => {
      const b = newBook('Invoice')
      const s = b.sheets[0]
      s.name = 'Invoice'
      rows(s, [['INVOICE'], ['Invoice no.', 'INV-001', '', 'Date', String(Math.floor((Date.now() - Date.UTC(1899, 11, 30)) / 86400000))], ['Bill to', 'Client name'], [], ['Item', 'Qty', 'Rate', 'Amount'], ['Design work', 10, 1500], ['Development', 20, 2000], ['Support', 5, 800], [], ['', '', 'Subtotal'], ['', '', 'GST 18%'], ['', '', 'Total']])
      s.cells[key(0, 0)].s = { b: true, size: 20, color: '#1f4e79' }
      for (let c = 0; c < 4; c++) s.cells[key(4, c)].s = HEAD
      s.cells[key(1, 4)].s = { fmt: 'date' }
      for (let r = 5; r <= 7; r++) s.cells[key(r, 3)] = { v: `=B${r + 1}*C${r + 1}`, s: { fmt: 'currency', cur: '₹' } }
      s.cells[key(9, 3)] = { v: '=SUM(D6:D8)', s: { fmt: 'currency', cur: '₹' } }
      s.cells[key(10, 3)] = { v: '=ROUND(D10*18%,2)', s: { fmt: 'currency', cur: '₹' } }
      s.cells[key(11, 3)] = { v: '=D10+D11', s: { fmt: 'currency', cur: '₹', b: true, border: true } }
      s.cols = { 0: 180, 1: 90, 2: 110, 3: 130, 4: 110 }
      return b
    } },
    sales: { name: 'Sales tracker', make: () => {
      const b = newBook('Sales tracker')
      const s = b.sheets[0]
      s.name = 'Sales'
      const regions = ['North', 'South', 'East', 'West']
      const data = [['Date', 'Region', 'Product', 'Units', 'Price', 'Revenue']]
      for (let i = 0; i < 24; i++) data.push([String(toSerial(`2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + ((i * 5) % 28)).padStart(2, '0')}`)), regions[i % 4], ['Basic', 'Pro', 'Team'][i % 3], 10 + ((i * 7) % 23), [499, 999, 1999][i % 3]])
      rows(s, data, { 0: HEAD })
      for (let r = 1; r <= 24; r++) { s.cells[key(r, 5)] = { v: `=D${r + 1}*E${r + 1}`, s: { fmt: 'currency', cur: '₹', dec: 0 } }; s.cells[key(r, 0)].s = { fmt: 'date' } }
      s.filter = { r: 0, c1: 0, c2: 5, hide: {} }
      s.freeze = { r: 1, c: 0 }
      s.cols = { 0: 110, 2: 90, 5: 120 }
      return b
    } }
  },
  doc: {
    blank: { name: 'Blank document', make: () => ({ html: '<p><br></p>' }) },
    report: { name: 'Report', make: () => ({ html: '<h1 style="text-align:center">Report title</h1><p style="text-align:center"><em>Prepared by · Date</em></p><h2>Executive summary</h2><p>Summarise the purpose, the key findings and what you recommend.</p><h2>Background</h2><p>Why this work was done.</p><h2>Findings</h2><ul><li>Finding one</li><li>Finding two</li></ul><table><tbody><tr><th>Metric</th><th>Before</th><th>After</th></tr><tr><td>Cost</td><td>100</td><td>80</td></tr></tbody></table><h2>Recommendations</h2><ol><li>First step</li><li>Second step</li></ol>', header: '<p>Company name</p>', footer: '<p style="text-align:center">Confidential</p>' }) },
    letter: { name: 'Letter', make: () => ({ html: `<p>Your name<br>Your address<br>City, PIN</p><p>${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</p><p>Recipient name<br>Company<br>Address</p><p>Dear Recipient,</p><p>Write the purpose of your letter in the first paragraph.</p><p>Add details in the next paragraph.</p><p>Yours sincerely,</p><p>Your name</p>` }) },
    minutes: { name: 'Meeting notes', make: () => ({ html: '<h1>Meeting notes</h1><p><strong>Date:</strong> <br><strong>Attendees:</strong> </p><h2>Agenda</h2><ol><li>Item</li></ol><h2>Decisions</h2><ul><li>Decision</li></ul><h2>Action items</h2><ul class="checklist"><li data-checked="false">Owner – task – due date</li></ul>' }) },
    resume: { name: 'Resume', make: () => ({ html: '<h1>Your Name</h1><p>email@example.com · +91 00000 00000 · City</p><h2>Summary</h2><p>Two lines about what you do best.</p><h2>Experience</h2><h3>Role · Company · 2022–present</h3><ul><li>Achievement with a number</li></ul><h2>Education</h2><p>Degree · College · Year</p><h2>Skills</h2><p>Skill, skill, skill</p>' }) }
  },
  deck: {
    blank: { name: 'Blank presentation', make: () => newDeck('Presentation', 'light') },
    pitch: { name: 'Pitch deck', make: () => {
      const d = newDeck('Pitch deck', 'dark')
      const t = THEMES.dark
      d.slides = [
        layoutSlide('title', t, { title: 'Company name', subtitle: 'One line on what you do', notes: 'Introduce yourself and the company.' }),
        layoutSlide('content', t, { title: 'The problem', bullets: ['Who has it', 'How painful it is', 'What they do today'] }),
        layoutSlide('content', t, { title: 'Our solution', bullets: ['What it is', 'Why it works', 'Proof so far'] }),
        layoutSlide('two', t, { title: 'Market', left: ['Total market', 'Serviceable market'], right: ['Who buys first', 'Why now'] }),
        layoutSlide('content', t, { title: 'Business model', bullets: ['Pricing', 'Unit economics', 'Channels'] }),
        layoutSlide('comparison', t, { title: 'Competition', leftTitle: 'Them', rightTitle: 'Us', left: ['Slow', 'Expensive'], right: ['Fast', 'Affordable'] }),
        layoutSlide('content', t, { title: 'Traction', bullets: ['Users', 'Revenue', 'Growth rate'] }),
        layoutSlide('content', t, { title: 'Team', bullets: ['Founder – background', 'Co-founder – background'] }),
        layoutSlide('section', t, { title: 'The ask', subtitle: 'How much, and what it buys' })
      ]
      return d
    } },
    update: { name: 'Project update', make: () => {
      const d = newDeck('Project update', 'sky')
      const t = THEMES.sky
      d.slides = [layoutSlide('title', t, { title: 'Project update', subtitle: 'Week of …' }), layoutSlide('content', t, { title: 'Done', bullets: ['Shipped …'] }), layoutSlide('content', t, { title: 'Next', bullets: ['Plan …'] }), layoutSlide('content', t, { title: 'Risks', bullets: ['Risk and mitigation'] })]
      return d
    } }
  }
}

/** A file record for the store. */
export const make = (kind, name, data) => ({ id: crypto.randomUUID(), kind, name, data, created: Date.now() })
export function fromTemplate(kind, key2) {
  const t = TEMPLATES[kind][key2]
  const data = t.make()
  if (kind === 'doc') { data.comments = []; data.header ||= ''; data.footer ||= '' }
  return make(kind, key2 === 'blank' ? (kind === 'sheet' ? 'Book' : kind === 'doc' ? 'Document' : 'Presentation') : t.name, data)
}

/** Opens a file from the device as a new Office file. */
export async function importFile(f, ctx) {
  const name = f.name.replace(/\.\w+$/, '') || 'Imported'
  if (/\.xlsx$/i.test(f.name)) return make('sheet', name, await readXlsx(await f.arrayBuffer(), name))
  if (/\.(csv|tsv)$/i.test(f.name)) {
    const b = newBook(name)
    parseTable(await f.text()).forEach((row, r) => row.forEach((v, c) => { if (v !== '') b.sheets[0].cells[key(r, c)] = { v } }))
    b.sheets[0].name = name.slice(0, 31).replace(/[\\/?*[\]:]/g, ' ') || 'Sheet1'
    return make('sheet', name, b)
  }
  if (/\.docx$/i.test(f.name)) { const d = await readDocx(await f.arrayBuffer()); return make('doc', name, { html: sanitize(d.html), header: sanitize(d.header), footer: sanitize(d.footer), comments: d.comments, ...(d.page ? { page: d.page } : {}) }) }
  if (/\.(md|markdown)$/i.test(f.name)) { const box = document.createElement('div'); box.append(ctx.markdown(await f.text())); return make('doc', name, { html: sanitize(box.innerHTML), comments: [] }) }
  if (/\.(txt|html?)$/i.test(f.name)) { const t = await f.text(); return make('doc', name, { html: sanitize(/\.html?$/i.test(f.name) ? t : t.split(/\n{2,}/).map(p => `<p>${p.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]).replace(/\n/g, '<br>')}</p>`).join('')), comments: [] }) }
  if (/\.pptx$/i.test(f.name)) { const d = await readPptx(await f.arrayBuffer(), name); return make('deck', name, d) }
  throw new Error('OCADE Office opens .xlsx, .csv, .docx, .md, .txt, .html and .pptx files')
}

/** The home screen. `openFile(file)` opens an editor. */
export async function homeView(ctx, openFile) {
  const { el, say, ask } = ctx
  const list = el('div', { className: 'office-recent' })
  const search = el('input', { type: 'search', placeholder: 'Search your files', ariaLabel: 'Search files' })
  const filter = el('select', { ariaLabel: 'Show' }, el('option', { value: '', textContent: 'All files' }), ...Object.entries(KINDS).map(([k, v]) => el('option', { value: k, textContent: v + 's' })))
  const create = async (kind, key2) => { const f = fromTemplate(kind, key2); await store.put(f); openFile(f) }
  const picker = el('input', { type: 'file', hidden: true, multiple: true, accept: '.xlsx,.csv,.tsv,.docx,.md,.markdown,.txt,.html,.htm,.pptx', ariaLabel: 'Open a file from this device', onchange: async () => {
    let last
    for (const f of picker.files) { try { last = await importFile(f, ctx); await store.put(last) } catch (e) { say(`${f.name}: ${e.message}`) } }
    picker.value = ''
    if (last) openFile(last)
  } })
  const draw = async () => {
    const files = (await store.all()).sort((a, b) => b.updated - a.updated).filter(f => (!filter.value || f.kind === filter.value) && f.name.toLowerCase().includes(search.value.toLowerCase()))
    list.replaceChildren(...(files.length ? files.map(f => el('div', { className: 'office-file' },
      el('button', { type: 'button', className: 'office-open', onclick: () => openFile(f) }, el('span', { className: 'office-icon k-' + f.kind, textContent: ICON[f.kind] }), el('span', { className: 'office-fname', textContent: f.name }), el('span', { className: 'muted', textContent: `${KINDS[f.kind]} · ${new Date(f.updated).toLocaleString()}` })),
      el('button', { type: 'button', className: 'link-btn', textContent: 'Rename', ariaLabel: 'Rename ' + f.name, onclick: async () => { const n = await ask({ title: 'Rename', input: 'Name', value: f.name, ok: 'Rename' }); if (n) { await store.patch(f.id, { name: n.slice(0, 120) }); draw() } } }),
      el('button', { type: 'button', className: 'link-btn', textContent: 'Duplicate', ariaLabel: 'Duplicate ' + f.name, onclick: async () => { await store.put({ ...structuredClone(f), id: crypto.randomUUID(), name: f.name + ' (copy)' }); draw() } }),
      el('button', { type: 'button', className: 'link-btn danger', textContent: 'Delete', ariaLabel: 'Delete ' + f.name, onclick: async () => { if (await ask({ title: `Delete ${f.name}?`, text: 'It is removed from this device.', ok: 'Delete', danger: true })) { await store.remove(f.id); draw() } } })))
      : [el('p', { className: 'muted', textContent: search.value ? 'No files match.' : 'Your files appear here. They are saved on this device as you work.' })]))
  }
  search.oninput = draw
  filter.onchange = draw
  const gallery = (kind, title) => el('section', { className: 'office-new' }, el('h3', { textContent: title }),
    el('div', { className: 'office-templates' }, ...Object.entries(TEMPLATES[kind]).map(([k, t]) => el('button', { type: 'button', className: 'office-template k-' + kind, onclick: () => create(kind, k) }, el('span', { className: 'office-icon k-' + kind, textContent: k === 'blank' ? '+' : ICON[kind] }), el('span', { textContent: t.name })))))
  await draw()
  return el('div', { className: 'office-home' },
    el('div', { className: 'row' }, el('h2', { textContent: 'Office' }), el('span', { className: 'grow' }), el('button', { type: 'button', className: 'btn', textContent: 'Open from device', onclick: () => picker.click() }), picker),
    gallery('sheet', 'Sheets (Excel)'), gallery('doc', 'Docs (Word)'), gallery('deck', 'Slides (PowerPoint)'),
    el('section', {}, el('div', { className: 'row' }, el('h3', { textContent: 'Recent' }), el('span', { className: 'grow' }), filter, search), list))
}
