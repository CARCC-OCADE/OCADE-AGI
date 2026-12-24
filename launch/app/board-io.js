// Boards on this device: kept as files of the signed-in account (store.js), saved after every change, with a safety copy
// for a page that closes before a save is finished. Also the SVG and PDF exports.
import { files } from './store.js'
import { FONT, THEMES, bounds, look, uid, union } from './board-core.js'

export const BOARD = 'application/x-ocade-board+json'
export const blank = () => ({ v: 1, objects: [], cam: null })
const pack = data => new Blob([JSON.stringify(data)], { type: BOARD })
const stash = (account, id = '') => `ocade.v2.${account}.board.unsaved.${id}`
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('ocade-board') : null
export const tellTabs = id => tabs?.postMessage(id)
/** Calls `run(id)` when another tab changed or deleted a board. Returns how to stop. */
export function onTabs(run) {
  const heard = e => run(e.data)
  tabs?.addEventListener('message', heard)
  return () => tabs?.removeEventListener('message', heard)
}
/** Reading, joining and writing a board is one step, whatever other tabs do. */
const alone = (id, run) => (navigator.locks ? navigator.locks.request('ocade-board-' + id, run) : run())

export async function listBoards(account) {
  const list = (await files.list(account)).filter(f => f.type === BOARD).sort((a, b) => (b.updated || b.added) - (a.updated || a.added))
  // Safety copies nobody needs any more give their room back.
  for (const key of Object.keys(localStorage)) if (key.startsWith(stash(account))) {
    const f = list.find(x => stash(account, x.id) === key)
    if (!f || f.revs?.includes(readUnsaved(key)?.next)) localStorage.removeItem(key)
  }
  return list
}
export async function createBoard(account, name, data = blank()) {
  const blob = pack(data)
  return files.add(account, new File([blob], name, { type: BOARD }), 'board')
}
const write = (record, data, rev) => { const blob = pack(data); return files.update(record.id, { blob, size: blob.size, updated: Date.now(), rev, revs: [...(record.revs || []), rev].slice(-20) }) }
export const saveBoard = (id, data) => alone(id, async () => { const record = await files.get(id); if (record) { await write(record, data, uid()); tellTabs(id) } })
/** Brings this tab and the stored board together. `rev` names the version `base` came from; `next` names the one to write, or
 * is empty to only look. Gives { list, rev }, where `list` is `mine` itself when no other tab changed anything, or null when
 * the board is gone. */
export const syncBoard = (id, { base, rev, mine, next, cam }) => alone(id, async () => {
  const record = await files.get(id)
  if (!record) return null
  let list = mine
  if (record.rev !== rev) {
    const was = new Map(base.map(o => [o.id, o]))
    const theirs = await record.blob.text().then(t => JSON.parse(t).objects.filter(good).map(o => (same(o, was.get(o.id)) ? was.get(o.id) : o)), () => base)
    if (theirs.length !== base.length || theirs.some((o, i) => o !== base[i])) list = merge(base, mine, theirs)
  }
  if (next) await write(record, { v: 1, objects: list, cam }, next)
  return { list, rev: next || record.rev }
})
const same = (a, b) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b))
/** Two sets of changes to the same things. Both stay; where both changed the same property, `mine` wins; a thing one side
 * deleted and the other changed is kept. */
export function merge(base, mine, theirs) {
  const [B, M, T] = [base, mine, theirs].map(list => new Map(list.map(o => [o.id, o]))), out = new Map()
  const both = id => {
    const b = B.get(id), m = M.get(id), t = T.get(id)
    if (same(m, b)) return same(t, b) ? m : t
    if (same(t, b) || !t) return m
    if (!m) return t
    const o = { ...t }
    for (const k of new Set([...Object.keys(m), ...Object.keys(b || {})])) if (!same(m[k], b?.[k])) o[k] = m[k]
    return o
  }
  // The order is theirs, unless it was changed here.
  const kept = mine.filter(o => B.has(o.id)), before = base.filter(o => M.has(o.id)), moved = kept.some((o, i) => o.id !== before[i].id)
  const [lead, rest] = moved ? [mine, theirs] : [theirs, mine], first = new Set(lead.map(o => o.id)), more = rest.filter(o => !first.has(o.id))
  for (const { id } of [...more.filter(o => o.type === 'section'), ...lead, ...more.filter(o => o.type !== 'section')]) { const o = both(id); if (o) out.set(id, o) }
  return [...out.values()].filter(o => o.type !== 'link' || [o.a, o.b].every(e => !e.id || out.has(e.id)))
}
export const renameBoard = (id, name) => files.update(id, { name })
export const removeBoard = async id => { await files.remove(id); tellTabs(id) }

/** Only what this version can draw: a damaged or foreign file must not break the page. */
const good = o => o && typeof o.id === 'string' && (o.type === 'link' ? o.a && o.b : ['pen', 'shape', 'note', 'text', 'image', 'section'].includes(o.type) && [o.x, o.y, o.w, o.h].every(Number.isFinite))
export async function openBoard(id, account) {
  const record = await files.get(id)
  if (!record || record.account !== account || record.type !== BOARD) return null
  let data = blank(), missing = 0
  try { data = JSON.parse(await record.blob.text()) } catch { throw new Error('This board could not be read.') }
  const key = stash(account, id), left = readUnsaved(key)
  if (left && !record.revs?.includes(left.next)) {
    const src = new Map(data.objects.filter(o => o.src).map(o => [o.id, o.src]))
    const mine = left.data.objects.map(o => (o.type === 'image' && !o.src ? { ...o, src: src.get(o.id) } : o)).filter(o => o.type !== 'image' || o.src || !++missing)
    // Another tab saved in the meantime: what it added stays as well.
    data = { ...left.data, objects: left.rev === record.rev ? mine : merge([], mine, data.objects) }
    await saveBoard(id, data)
  }
  localStorage.removeItem(key)
  return { record: await files.get(id), missing, data: { ...data, objects: (data.objects || []).filter(good) } }
}
const ROOM = 1e6 // characters: chats and settings share this small storage
function readUnsaved(key) {
  try { const left = JSON.parse(localStorage.getItem(key)); return Array.isArray(left?.data?.objects) ? left : null } catch { return null }
}
/** The browser gives a closing page no time to finish a save; this copy is written at once and used at the next opening.
 * `rev` is the stored version it builds on, `next` the save under way. Pictures that are stored already are left out, and
 * new ones too once they would take much room. */
export function keepUnsaved(account, id, data, { rev, next, stored }) {
  let room = ROOM
  const objects = data.objects.map(o => (o.src && (stored.has(o.id) || (room -= o.src.length) < 0) ? { ...o, src: undefined } : o))
  try { localStorage.setItem(stash(account, id), JSON.stringify({ rev, next, data: { ...data, objects } })) } catch { /* no room: the save itself is still under way */ }
}
export const clearUnsaved = (account, id) => localStorage.removeItem(stash(account, id))

const xml = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
export function toSvg(objects, map, { margin = 32, theme = 'light', only = objects } = {}) {
  const b = union(only.map(o => bounds(o, map))) || { x: 0, y: 0, x2: 400, y2: 300 }
  const x = b.x - margin, y = b.y - margin, w = b.x2 - b.x + 2 * margin, h = b.y2 - b.y + 2 * margin
  const body = only.map(o => {
    const { ops, text = [], src } = look(o, map, theme)
    const place = o.type === 'link' ? '' : ` transform="translate(${o.x} ${o.y})${o.r ? ` rotate(${o.r} ${o.w / 2} ${o.h / 2})` : ''}"`
    return `<g${place}>` + ops.map(p => `<path d="${p.d}" fill="${p.fill || 'none'}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw}"` : ''}${p.alpha < 1 ? ` opacity="${p.alpha}"` : ''}${p.at ? ` transform="translate(${p.at.x} ${p.at.y})"` : ''}/>`).join('') +
      (src ? `<image href="${xml(src)}" width="${o.w}" height="${o.h}" preserveAspectRatio="none"/>` : '') +
      text.map(l => `<text x="${l.x}" y="${l.y}" font-size="${l.s}" fill="${l.color}"${l.weight ? ` font-weight="${l.weight}"` : ''}${l.align === 'center' ? ' text-anchor="middle"' : ''} dominant-baseline="central">${xml(l.text)}</text>`).join('') + '</g>'
  }).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" font-family="${xml(FONT)}" stroke-linecap="round" stroke-linejoin="round">\n<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${THEMES[theme].bg}"/>\n${body}\n</svg>`
}

/** One PDF page, as large as the board, holding its picture: every script and emoji looks as it does on screen. */
export async function toPdf(canvas) {
  const jpg = new Uint8Array(await (await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer())
  // 96 board units are one inch, 72 PDF points; a page may be at most 14400 points long.
  const f = Math.min(0.75 / canvas.k, 14400 / Math.max(canvas.width, canvas.height)), w = (canvas.width * f).toFixed(2), h = (canvas.height * f).toFixed(2)
  const draw = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`
  const enc = new TextEncoder(), out = [], at = []
  let size = 0
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; out.push(b); size += b.length }
  const object = (head, stream) => { at.push(size); put(`${at.length} 0 obj\n${head}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n') } put('endobj\n') }
  put('%PDF-1.4\n')
  object('<</Type/Catalog/Pages 2 0 R>>')
  object('<</Type/Pages/Kids[3 0 R]/Count 1>>')
  object(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</P 5 0 R>>>>/Contents 4 0 R>>`)
  object(`<</Length ${draw.length}>>`, draw)
  object(`<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`, jpg)
  const start = size
  put(`xref\n0 6\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`)
  return new Blob(out, { type: 'application/pdf' })
}
