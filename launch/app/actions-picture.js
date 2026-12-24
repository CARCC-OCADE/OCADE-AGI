// What OCADE can do with pictures, for the shared list (actions.js): realistic ones come from the picture model.
import { describe } from './actions.js'
import { base64 } from './intake.js'
import { files } from './store.js'
import { final } from './work.js'

/** A picture in the person's files as a thing. */
export const pictureThing = (f, note = '') => ({ kind: 'picture', name: f.name, ref: { in: 'files', id: f.id }, note })
export const SHAPES = { square: [1080, 1080], portrait: [1080, 1350], poster: [1200, 1800], story: [1080, 1920], landscape: [1620, 1080], wide: [1920, 1080] }
const MOST = 2048
const fileName = (prompt, type) => (prompt.replace(/[^\p{L}\p{M}\p{N} ]+/gu, '').trim().split(/\s+/).slice(0, 6).join(' ') || 'Picture') + '.' + ({ 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type] || 'png')

/** The bytes behind a picture, wherever it is: attached, among the files, or saved by the former Image Studio. */
export async function blobOf(t) {
  if (t.ref.in === 'box') return t.ref.file
  if (t.ref.in === 'studio') return (await (await import('./old-pictures.js')).oldPicture(t.ref.id))?.blob
  return (await files.get(t.ref.id))?.blob
}
/** Its size when the bytes really are a picture this browser can show, else null. */
async function sizeOf(blob) {
  try { const b = await createImageBitmap(blob); const size = [b.width, b.height]; b.close(); return size } catch { return null }
}
/** An SVG as a PNG at twice its size, for places that take no SVG, such as Word, PowerPoint and the models. */
export async function asPng(blob) {
  if (blob.type !== 'image/svg+xml') return blob
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await blob.text())
  await img.decode()
  const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth * 2, height: img.naturalHeight * 2 })
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return new Promise(resolve => c.toBlob(resolve, 'image/png'))
}
/** The picture as it is sent: at most 2048 px on its long side. */
export async function shrink(blob) {
  blob = await asPng(blob)
  const size = await sizeOf(blob)
  if (!size) throw final('That picture cannot be opened. Add it again as PNG or JPEG.')
  const scale = Math.min(1, MOST / Math.max(...size))
  if (scale === 1 && /^image\/(png|jpeg|webp)$/.test(blob.type)) return blob
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(size[0] * scale), height: Math.round(size[1] * scale) })
  const b = await createImageBitmap(blob)
  c.getContext('2d').drawImage(b, 0, 0, c.width, c.height)
  b.close()
  return new Promise((resolve, reject) => c.toBlob(x => (x ? resolve(x) : reject(final('That picture is too large for this browser.'))), blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92))
}
/** A data URL as a file. The page's rules forbid fetch() on data URLs. */
function decoded(url) {
  const [head, body] = url.split(',')
  return new Blob([Uint8Array.from(atob(body), c => c.charCodeAt(0))], { type: /:(.*?)[;,]/.exec(head)?.[1] || 'image/png' })
}
const NONE = 'Realistic pictures cannot be made right now. Try again later, or ask for a drawing, a chart or a poster.'
async function paint(body, job, name) {
  const { image, key } = await job.api('image', body, job.signal).catch(e => { throw e.status === 503 ? final(NONE) : e })
  if (!image) throw final(NONE)
  const blob = decoded(image)
  const f = await files.add(job.account, new File([blob], fileName(name, blob.type), { type: blob.type }), job.temporary ? 'temporary' : 'made')
  return { text: `Made “${f.name}”.`, thing: pictureThing(f, key === 'own' ? 'Made with your own API key.' : ''), undo: { id: f.id } }
}
const shown = async ({ thing }) => (await sizeOf((await files.get(thing.ref.id))?.blob || new Blob()) ? true : 'The answer was not a picture.')
const away = ({ id }) => files.remove(id)
const PROMPT = { type: 'string', description: 'The whole picture in words', maxLength: 2000 }

describe('picture', 'Pictures', [{
  name: 'make_picture',
  title: 'Making the picture',
  about: 'Makes one finished realistic picture from a description: a photo, painting, illustration, product shot or background. Charts, diagrams, posters and logos are drawn better from code. Describe the subject, style, light and colours in full, and put any words that must appear in it in quotation marks.',
  words: 'चित्र तस्वीर फोटो image photo picture painting illustration wallpaper portrait landscape',
  input: { prompt: PROMPT, shape: { type: 'string', enum: Object.keys(SHAPES), description: 'poster and portrait stand, landscape and wide lie, story fills a phone' } },
  needs: ['prompt'],
  gives: 'picture',
  effect: 'makes',
  leaves: 'the picture model',
  ready: () => navigator.onLine || 'Making a picture needs the internet.',
  run: ({ prompt, shape = 'square' }, job) => paint({ prompt, width: SHAPES[shape][0], height: SHAPES[shape][1] }, job, prompt),
  check: shown,
  undo: away
}, {
  name: 'change_picture',
  title: 'Changing the picture',
  about: 'Changes a picture that is there, one the person added or one made before: other colours, a new background, something added or taken away. Say only what changes; the rest stays.',
  words: 'image photo edit background remove colour brighter',
  input: { file: { type: 'string', thing: ['picture'], description: 'The picture to change.' }, prompt: { ...PROMPT, description: 'What to change in it' } },
  needs: ['file', 'prompt'],
  gives: 'picture',
  effect: 'makes',
  leaves: 'the picture model',
  ready: () => navigator.onLine || 'Changing a picture needs the internet.',
  async run({ file, prompt }, job) {
    const t = job.things.get(file)
    const blob = await blobOf(t)
    if (!blob) throw final(`The picture ${t.name} is not on this device any more.`)
    const small = await shrink(blob)
    const [width, height] = await sizeOf(small)
    return paint({ prompt, width, height, picture: { name: t.name, mime: small.type, data: await base64(small) } }, job, t.name.replace(/\.\w+$/, ''))
  },
  check: shown,
  undo: away
}])
