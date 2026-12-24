// What OCADE can do with pictures, for the shared list (actions.js). Pictures are kept with the person's files; Image
// Studio opens them from there.
import { describe } from './actions.js'
import { files } from './store.js'

/** A picture in the person's files as a thing. */
export const pictureThing = (f, note = '') => ({ kind: 'picture', name: f.name, ref: { in: 'files', id: f.id }, open: '#/studio?file=' + f.id, openLabel: 'Edit in Image Studio', note })
export const SHAPES = { square: [1080, 1080], portrait: [1080, 1350], poster: [1200, 1800], story: [1080, 1920], landscape: [1620, 1080], wide: [1920, 1080] }
const fileName = (prompt, type) => (prompt.replace(/[^\p{L}\p{N} ]+/gu, '').trim().split(/\s+/).slice(0, 6).join(' ') || 'Picture') + '.' + ({ 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type] || 'png')
/** True when the bytes really are a picture this browser can show. */
export async function isPicture(blob) {
  try { const b = await createImageBitmap(blob); b.close(); return b.width > 0 } catch { return false }
}

describe('studio', 'Image Studio', [{
  name: 'make_picture',
  title: 'Make a picture',
  about: 'Makes one finished picture from a description: a poster, photo, logo, drawing or background. Describe the subject, style, light and colours in full, and put any words that must appear in it in quotation marks.',
  words: 'image poster photo logo draw drawing banner flyer illustration wallpaper icon design thumbnail art',
  input: {
    prompt: { type: 'string', description: 'The whole picture in words', maxLength: 2000 },
    shape: { type: 'string', enum: Object.keys(SHAPES), description: 'poster and portrait stand, landscape and wide lie, story fills a phone' }
  },
  needs: ['prompt'],
  gives: 'picture',
  effect: 'makes',
  leaves: 'the picture model',
  ready: () => navigator.onLine || 'Making a picture needs the internet.',
  async run({ prompt, shape = 'square' }, job) {
    const [width, height] = SHAPES[shape]
    const { image } = await job.api('image', { prompt, width, height }, job.signal)
    const blob = await (await fetch(image)).blob()
    const f = await files.add(job.account, new File([blob], fileName(prompt, blob.type), { type: blob.type }), 'made')
    return { text: `Made a ${shape} picture.`, thing: pictureThing(f), undo: { id: f.id } }
  },
  async check({ thing }) {
    const f = await files.get(thing.ref.id)
    return f && await isPicture(f.blob) ? true : 'The answer was not a picture.'
  },
  undo: ({ id }) => files.remove(id)
}])
