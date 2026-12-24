// Everything the person has saved on this device, in one list: files, what OCADE made, and the documents, spreadsheets, slides
// and pictures from the former Business and Image Studio, which stay where they were saved.
import { asPng } from './actions-picture.js'
import { slug } from './docs.js'
import { Calc } from './office-book.js'
import { sanitize } from './office-doc.js'
import { writeDocx, writePptx, writeXlsx } from './office-ooxml.js'
import { rescue, store as office } from './office-store.js'
import { files } from './store.js'

const EXT = { sheet: '.xlsx', doc: '.docx', deck: '.pptx' }
const TYPE = { sheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', deck: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
const old = () => import('./old-pictures.js') // only for people who have such pictures

/** The stored record behind a thing, or nothing when it is not on this device. */
export const load = async t => (t.ref.in === 'office' ? office.get(t.ref.id) : t.ref.in === 'studio' ? (await old()).oldPicture(t.ref.id) : files.get(t.ref.id))

/** The real file behind a thing: Excel, Word, PowerPoint, a picture, a video or a page. */
export async function fileOf(t) {
  const f = await load(t)
  if (!f) return null
  if (t.kind === 'sheet') return new File([writeXlsx(f.data, new Calc(f.data))], slug(f.name) + EXT.sheet)
  if (t.kind === 'doc') return new File([await writeDocx({ ...f.data, html: sanitize(f.data.html), title: f.name })], slug(f.name) + EXT.doc)
  if (t.kind === 'deck') return new File([writePptx(f.data)], slug(f.name) + EXT.deck)
  return new File([f.blob], f.name, { type: f.type })
}
/** A picture as PNG, and a picture of the former studio with its layers. */
export const pngOf = async t => { const f = await load(t); return new File([await asPng(f.blob)], f.name.replace(/\.svg$/, '.png'), { type: 'image/png' }) }
export const layersOf = async t => (await old()).layeredFile(t.ref.id)

const kindOf = f => (f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'picture' : f.source === 'made' && f.type === 'text/html' ? 'tool' : '')
/** All of it, as the Files page lists it: { id, name, type, size, added, source, favorite, folder, thing }. */
export async function everything(account) {
  await rescue.restore().catch(() => {}) // what a page that closed in the middle had not saved yet
  const [own, made, pictures] = await Promise.all([files.list(account), office.all(), old().then(o => o.oldPictures()).catch(() => [])])
  return [
    ...own.map(f => ({ ...f, thing: kindOf(f) ? { kind: kindOf(f), name: f.name, ref: { in: 'files', id: f.id }, ...(f.scene ? { drawn: kindOf(f) === 'picture' } : {}) } : null })),
    ...made.filter(f => !f.account || f.account === account).map(f => ({ id: f.id, name: f.name + EXT[f.kind], type: TYPE[f.kind], added: f.updated || f.created || 0, source: 'made', favorite: f.favorite, folder: f.folder || '', thing: { kind: f.kind, name: f.name, ref: { in: 'office', id: f.id } } })),
    ...pictures.map(f => ({ ...f, type: 'image/png', source: 'studio', folder: '', thing: { kind: 'picture', name: f.name, ref: { in: 'studio', id: f.id } } }))
  ]
}
/** Changes its name, folder or favourite mark. Pictures of the former studio keep theirs. */
export const mark = (f, patch) => (f.thing?.ref.in === 'office' ? office.patch(f.id, patch.name ? { ...patch, name: patch.name.replace(/\.(xlsx|docx|pptx)$/i, '') } : patch) : files.update(f.id, patch))
export const drop = async f => (f.thing?.ref.in === 'office' ? office.remove(f.id) : f.thing?.ref.in === 'studio' ? (await old()).removeOldPicture(f.id) : files.remove(f.id))
