// Boards on this device: kept as files of the signed-in account (store.js), saved after every change, with a safety copy
// for a page that closes before a save is finished. Also the SVG and PDF exports.
import { files } from './store.js'
import { FONT, THEMES, bounds, look, union } from './board-core.js'

export const BOARD = 'application/x-ocade-board+json'
export const blank = () => ({ v: 1, objects: [], cam: null })
const pack = data => new Blob([JSON.stringify(data)], { type: BOARD })
const stash = account => `ocade.v2.${account}.board.unsaved`

export async function listBoards(account) {
  return (await files.list(account)).filter(f => f.type === BOARD).sort((a, b) => (b.updated || b.added) - (a.updated || a.added))
}
export async function createBoard(account, name, data = blank()) {
  const blob = pack(data)
  return files.add(account, new File([blob], name, { type: BOARD }), 'board')
}
export const saveBoard = (id, data) => { const blob = pack(data); return files.update(id, { blob, size: blob.size, updated: Date.now() }) }
export const renameBoard = (id, name) => files.update(id, { name })
export const removeBoard = id => files.remove(id)

/** Only what this version can draw: a damaged or foreign file must not break the page. */
const good = o => o && typeof o.id === 'string' && (o.type === 'link' ? o.a && o.b : ['pen', 'shape', 'note', 'text', 'image', 'section'].includes(o.type) && [o.x, o.y, o.w, o.h].every(Number.isFinite))
export async function openBoard(id, account) {
  const record = await files.get(id)
  if (!record || record.account !== account || record.type !== BOARD) return null
  let data = blank()
  try { data = JSON.parse(await record.blob.text()) } catch { throw new Error('This board could not be read.') }
  const left = JSON.parse(localStorage.getItem(stash(account)) || 'null')
  if (left?.id === id) {
    if (left.at > (record.updated || 0)) {
      const src = new Map(data.objects.filter(o => o.src).map(o => [o.id, o.src]))
      data = { ...left.data, objects: left.data.objects.map(o => o.type === 'image' && !o.src ? { ...o, src: src.get(o.id) || '' } : o) }
      await saveBoard(id, data)
    }
    localStorage.removeItem(stash(account))
  }
  return { record, data: { ...data, objects: (data.objects || []).filter(good) } }
}
/** The browser gives a closing page no time to finish a save; this copy is written at once and used at the next opening. */
export function keepUnsaved(account, id, data) {
  const put = d => localStorage.setItem(stash(account), JSON.stringify({ id, at: Date.now(), data: d }))
  try { put(data) } catch {
    try { put({ ...data, objects: data.objects.map(o => (o.src ? { ...o, src: undefined } : o)) }) } catch { /* no room: the save itself is still under way */ }
  }
}
export const clearUnsaved = account => localStorage.removeItem(stash(account))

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
