// Pictures and videos made from code: charts, diagrams, posters, logos, short films. The model writes a scene, the maker
// (make/make.js) runs it in a closed frame and gives back a real SVG, PNG or MP4. Exact, sharp and free to change.
import { describe } from './actions.js'
import { SHAPES, pictureThing } from './actions-picture.js'
import { files } from './store.js'
import { final } from './work.js'

const HOW = `Write JavaScript that draws the finished thing. W and H hold its size in pixels; use them and never fixed positions, so nothing is cut off. The fonts are Inter, "Instrument Serif" and Caveat. Draw into the canvas with the id "stage" (document.getElementById('stage')), or for anything made of lines, shapes and words put one <svg id="stage" viewBox="0 0 W H"> into the page instead. Define window.render = t => {}: it draws the whole frame at t seconds and must not depend on an earlier frame. window.DATA holds what is there by its id: each table as rows, such as DATA.f1[1][2] (the first row holds the headings, numbers are numbers), each picture as an address for an image. Take every number from DATA or from the wish and calculate in the code; never type a number you worked out yourself. If something has to load, set window.READY to a promise. There is no internet. Leave air at the edges, use few colours with good contrast, and let no text overlap or run out of the picture.`
const FILM = ` For a video also set window.DUR, its length in seconds (at most 60), and move things smoothly; window.SOUND = ac => {} may build a quiet sound on an AudioContext from 0 to DUR.`
const NAME = { type: 'string', description: 'Its name', maxLength: 80 }
const CODE = { type: 'string', description: 'The whole code', maxLength: 60_000 }
const SHAPE = { type: 'string', enum: Object.keys(SHAPES), description: 'poster and portrait stand, landscape and wide lie, story fills a phone' }
const EDITS = { type: 'array', maxItems: 60, items: { type: 'object', required: ['find', 'replace'], properties: { find: { type: 'string', description: 'A piece of the code exactly as it stands, long enough to occur only once' }, replace: { type: 'string', description: 'What stands there instead' } } } }
// These have nothing to do with the code, so writing it again would not help.
const HOPELESS = ['offline', 'browser', 'failed']

/** What the scene may read: tables as values, pictures as addresses. */
async function dataFor(job) {
  const data = {}
  for (const [id, t] of job.things) {
    if (t.values) data[id] = await t.values()
    else if (t.kind === 'picture' && !t.code) data[id] = await address(t)
  }
  return data
}
async function address(t) {
  const blob = t.ref.in === 'box' ? t.ref.file : (await files.get(t.ref.id))?.blob
  return blob && new Promise(resolve => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => resolve(''); r.readAsDataURL(blob) })
}
const SIZE = { picture: SHAPES, video: { square: [1080, 1080], portrait: [1080, 1350], poster: [1080, 1620], story: [1080, 1920], landscape: [1620, 1080], wide: [1920, 1080] } }

async function produce({ name, code, shape, kind, data }, job) {
  const { run } = await job.maker().catch(() => { throw final('The part that draws could not be loaded. Check your connection and try again.') })
  const [width, height] = SIZE[kind][shape]
  const doing = kind === 'video' ? 'Making the video…' : 'Drawing…'
  const ask = as => run(code, { kind: as, width, height, data, name: name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'OCADE', signal: job.signal,
    onProgress: p => job.step(p.step === 'sound' ? 'Making the sound…' : p.step === 'file' ? 'Saving the video…' : doing, p.total ? p.done / p.total : undefined, kind) })
  // A drawing of lines and words is kept as SVG, which stays sharp at any size; one made of pixels as PNG.
  let out = await ask(kind === 'video' ? 'video' : 'svg')
  if (out.error?.code === 'pixels') out = await ask('image')
  job.signal?.throwIfAborted()
  if (out.error) {
    if (HOPELESS.includes(out.error.code)) throw final(out.error.message)
    throw new Error(`The code stopped${out.error.line ? ` in line ${out.error.line}` : ''}: ${out.error.message}`)
  }
  const f = await files.add(job.account, out.file, job.temporary ? 'temporary' : 'made')
  await files.update(f.id, { scene: { code, shape, data } })
  return { text: `Made “${name}”.`, thing: { ...(kind === 'video' ? { kind, name: f.name, ref: { in: 'files', id: f.id } } : { ...pictureThing(f), drawn: true }), ...(out.note ? { note: out.note } : {}) }, undo: { id: f.id } }
}
/** The code as it stands with the changes put in, or a whole new one. */
function rewrite(code, { edits = [], code: whole }) {
  if (whole) return whole
  if (!edits.length) throw new Error('Give edits, or the whole code.')
  for (const { find, replace } of edits) {
    const n = code.split(find).length - 1
    if (!find || n !== 1) throw new Error(`${JSON.stringify(find.slice(0, 80))} occurs ${n} times in the code. Give a piece that occurs exactly once, or the whole code.`)
    code = code.replace(find, () => replace)
  }
  return code
}
const change = kind => async ({ file, shape, ...more }, job) => {
  const f = await files.get(job.things.get(file).ref.id)
  if (!f?.scene) throw new Error('This one was not made from code, so its code cannot be changed.')
  const data = { ...f.scene.data, ...await dataFor(job) }
  return produce({ name: f.name.replace(/\.\w+$/, ''), code: rewrite(f.scene.code, more), shape: shape || f.scene.shape, kind, data }, job)
}
const there = async ({ thing }) => ((await files.get(thing.ref.id))?.size > 0 ? true : 'The file is empty.')
const away = ({ id }) => files.remove(id)

describe('draw', 'Drawings and videos', [{
  name: 'draw_picture',
  title: 'Drawing',
  about: 'Draws an exact picture from code: chart, graph, diagram, timeline, map of steps, poster, flyer, invitation, card, logo, icon, pattern, infographic. Not for photos or paintings. ' + HOW,
  words: 'चार्ट पोस्टर लोगो आरेख chart graph diagram flowchart timeline infographic poster banner flyer invitation logo icon badge certificate card pattern sketch',
  input: { name: NAME, shape: SHAPE, code: CODE },
  needs: ['name', 'code'],
  gives: 'picture',
  effect: 'makes',
  run: async ({ name, shape = 'square', code }, job) => produce({ name, shape, code, kind: 'picture', data: await dataFor(job) }, job),
  check: there,
  undo: away
}, {
  name: 'change_drawing',
  title: 'Changing the drawing',
  about: 'Changes a drawing that was made from code; its code is shown. Give the pieces that change, or the whole code when much changes.',
  words: 'chart poster logo diagram colour bigger text',
  input: { file: { type: 'string', thing: ['picture'], description: 'The drawing to change.' }, edits: EDITS, code: CODE, shape: SHAPE },
  needs: ['file'],
  gives: 'picture',
  effect: 'makes',
  run: change('picture'),
  check: there,
  undo: away
}, {
  name: 'make_video',
  title: 'Making the video',
  about: 'Makes a short video from code, with moving shapes, words, numbers, charts and the person\'s own pictures: explainer, reel, title, animated chart, slide show, greeting. It cannot film real scenes. ' + HOW + FILM,
  words: 'वीडियो video film clip reel animation animated movie intro explainer slideshow',
  input: { name: NAME, shape: SHAPE, code: CODE },
  needs: ['name', 'code'],
  gives: 'video',
  effect: 'makes',
  run: async ({ name, shape = 'wide', code }, job) => produce({ name, shape, code, kind: 'video', data: await dataFor(job) }, job),
  check: there,
  undo: away
}, {
  name: 'change_video',
  title: 'Changing the video',
  about: 'Changes a video that was made here; its code is shown. Give the pieces that change, or the whole code when much changes.',
  words: 'video film longer shorter faster slower music colour text',
  input: { file: { type: 'string', thing: ['video'], description: 'The video to change.' }, edits: EDITS, code: CODE, shape: SHAPE },
  needs: ['file'],
  gives: 'video',
  effect: 'makes',
  run: change('video'),
  check: there,
  undo: away
}])
