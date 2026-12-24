// Documents, spreadsheets and slides kept on this device (IndexedDB), and opening .xlsx, .csv, .docx, .md, .txt and .pptx files.
import { newBook, key, parseTable } from './office-book.js'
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
  /** Saves `file`. If someone else saved it after it was read, theirs stays and `file` becomes a copy. Resolves to true then. */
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
/** A file record for the store. */
export const make = (kind, name, data) => ({ id: crypto.randomUUID(), kind, name, data, created: Date.now() })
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
  throw new Error('OCADE opens .xlsx, .csv, .docx, .md, .txt, .html and .pptx files')
}
