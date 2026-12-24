// What OCADE can do in Office, for the shared list (actions.js). Files go into the same store the editors open.
import { describe } from './actions.js'
import { newBook, newSheet, key } from './office-book.js'
import { make, store } from './office-home.js'

const text = (description, more = {}) => ({ type: 'string', description, ...more })
/** A saved Office file as a thing the next step, and the person, can open. */
export const officeThing = (f, note = '') => ({ kind: f.kind, name: f.name, ref: { in: 'office', id: f.id }, open: '#/business?open=' + f.id, openLabel: 'Open in Office', note })
/** Saves a new file; the stamp tells later whether the person has worked on it since. */
export async function keepFile(f) {
  await store.put(f)
  return { id: f.id, stamp: (await store.get(f.id)).updated }
}
/** Takes a file OCADE made away again, unless the person has changed it meanwhile. */
export async function takeBack({ id, stamp }) {
  const f = await store.get(id)
  if (!f) return
  if (f.updated !== stamp) throw new Error(`“${f.name}” was changed after OCADE made it, so it stays.`)
  await store.remove(id)
}
const sheetName = (name, i, used) => {
  let n = String(name || '').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet' + (i + 1)
  while (used.has(n.toLowerCase())) n = n.slice(0, 27) + ' ' + (used.size + 1)
  used.add(n.toLowerCase())
  return n
}

describe('office', 'Office', [{
  name: 'make_sheet',
  title: 'Make a spreadsheet',
  about: 'Makes a new spreadsheet that opens in Office and saves as Excel. Rows are lists of cells, the first row holds the headings. A cell that starts with = is a formula, such as =SUM(B2:B9).',
  words: 'excel workbook table budget list csv rows columns calculate total',
  input: {
    name: text('Name of the file', { maxLength: 80 }),
    sheets: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', required: ['rows'], properties: { name: text('Name of the sheet'), rows: { type: 'array', maxItems: 5000, items: { type: 'array', maxItems: 200, items: { type: 'string' } } } } } }
  },
  needs: ['name', 'sheets'],
  gives: 'sheet',
  effect: 'makes',
  async run({ name, sheets }) {
    const book = newBook(name)
    const used = new Set()
    book.sheets = sheets.map((s, i) => {
      const sheet = newSheet(sheetName(s.name, i, used))
      s.rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '') sheet.cells[key(r, c)] = { v, ...(r ? {} : { s: { b: true } }) } }))
      if (s.rows.length > 1) sheet.freeze = { r: 1, c: 0 }
      return sheet
    })
    const f = make('sheet', name, book)
    const undo = await keepFile(f)
    return { text: `Made “${name}” with ${sheets.reduce((n, s) => n + s.rows.length, 0)} rows.`, thing: officeThing(f), undo }
  },
  async check({ thing }) {
    const f = await store.get(thing.ref.id)
    return f && f.data.sheets.some(s => Object.keys(s.cells).length) ? true : 'The spreadsheet is empty.'
  },
  undo: takeBack
}])
