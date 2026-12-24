// From a wish to a finished picture or video, and from one more sentence to the changed one:
//   a plan of a few lines, the code of every scene in one answer, a look at real frames, and at most two repairs, each only of
//   the scenes that need it. That is two to four questions to the model for a whole film.
//
//   create(wish, options)        => { work, film, ok, notes, picture, error }
//   change(work, wish, options)  => the same; scenes the wish does not touch keep their code letter by letter
//
// options: { ask, kind: 'video'|'image', width, height, data, brand, onStep, signal }
//   ask({ prompt, images }) => the model's answer as text; the caller owns the model, the keys and the counting.
//   data    the person's own pictures by name (Files or ImageBitmaps); clips: their own videos by name (Files); brand { name, colors: [], logo, font } goes into every work.
// `work` is plain data: keep it with the chat, and give it to change() or, as `film`, to run() at any size.
// `notes` says in plain words what is still not right after the repairs. Nothing here throws, except what `ask` throws.
import { check } from './check.js'
import { openClips, overview } from './clips.js'
import { GUIDES } from './guides.js'
import { said } from './said.js'
import { SHELF, catalogue, howTo } from './shelf.js'

const RULES = `THE SCENE. Write JavaScript modules, one for each scene. No HTML, no network, no storage, no timers, no requestAnimationFrame.
- The canvas is document.getElementById('stage'), already W by H pixels. W, H, DATA and window are there. For a drawing made of shapes you may replace it with an <svg id="stage" viewBox=…>.
- window.DUR = the scene's length in seconds.
- window.render = t => { … } draws the whole frame for the time t (0 to DUR), background first. Work out everything from t. Never keep or add up values between frames: frames may be asked for in any order.
- Take every place and size from W and H, so that the same code works wide, square and tall (H > W). Put things below each other when it is tall.
- Reset globalAlpha, transforms and shadows, or use save() and restore().
- window.SOUND = ac => { … } is optional: it builds the sound with Web Audio from time 0 on ac.destination. It must end with the scene.
- window.READY = a promise, if something must be loaded first.
- Fonts: Inter (100 to 900), "Instrument Serif", Caveat (by hand)FONT. Other scripts fall back to the system's fonts.
- import only from the libraries named below.
LOOK. One idea in each scene. Few words, large: a title at least a tenth of the smaller side, no text below a thirtieth. Keep 8% free at every edge. Text and its background must differ clearly. A text stays until it is read: half a second and a quarter second for each word. Things arrive softly and at different moments; something always moves a little. Nothing written over anything else.
TRUTH. Use the person's numbers, names and facts exactly. Never invent any; if one is missing, leave it out.`

const words = { contrast: 'Some text is hard to read.', empty: 'A part of it is empty.', outside: 'Some text reaches over the edge.', overlap: 'Some texts overlap.', small: 'Some text is small.', short: 'Some text disappears quickly.', still: 'Nothing moves in it.', carries: 'Some movement may jump.', silent: 'It has no sound that can be heard.' }
const REPAIR = new Set(['syntax', 'library', 'scene', 'slow', 'long', 'empty', 'failed', 'carries', 'contrast', 'outside', 'overlap', 'small', 'short', 'still', 'silent'])
/** These leave nothing to show. */
const BROKEN = new Set(['syntax', 'library', 'scene', 'slow', 'long', 'failed'])
const LIBRARIES = new Set(SHELF.map(l => l.name))
const num = (v, low, high, or) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(low, Math.min(high, +v)) : or)
const line = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const list = v => (Array.isArray(v) ? v : [])

/** The first { … } in an answer that is JSON, or null. */
export function json(text) {
  for (let a = String(text).indexOf('{'); a >= 0; a = text.indexOf('{', a + 1)) for (let b = text.lastIndexOf('}'); b > a; b = text.lastIndexOf('}', b - 1)) { try { return JSON.parse(text.slice(a, b + 1)) } catch { if (b - a > 40000) break } }
  return null
}
/** The code blocks of an answer: Map of 1, 2, … or 'sound' to code. Blocks without a name count up. */
export function blocks(text) {
  const out = new Map()
  let next = 1
  for (const [, head, code] of String(text).matchAll(/```([^\n]*)\n([\s\S]*?)(?:```|$)/g)) {
    if (/^\s*json/i.test(head)) continue
    const n = +/scene\D{0,3}(\d+)/i.exec(head)?.[1] || (/sound|music/i.test(head) ? 'sound' : next)
    if (code.trim()) out.set(n, code.trim())
    if (n !== 'sound') next = n + 1
  }
  return out
}
function planFrom(answer, wish, kind, longest = 30) {
  const p = json(answer) || {}, video = kind === 'video'
  const scenes = list(p.scenes).slice(0, 12).map(s => ({ seconds: num(s?.seconds, 1, longest, 4), shows: line(s?.shows), text: line(s?.text, 400) }))
  return { title: line(p.title, 80) || line(wish, 60), style: Object.hasOwn(GUIDES, p.style) ? p.style : 'clean', colors: list(p.colors).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6), libraries: list(p.libraries).filter(l => LIBRARIES.has(l)).slice(0, 4),
    fade: p.fade ? 0.5 : 0, sound: line(p.sound), scenes: video ? (scenes.length ? scenes : [{ seconds: 6, shows: line(wish), text: '' }]) : [scenes[0] || { seconds: 0, shows: line(wish), text: '' }] }
}
const size = ({ width, height }) => `${width} by ${height} pixels (${width > height * 1.1 ? 'wide' : height > width * 1.1 ? 'tall, for a phone' : 'square'})`
function own({ data, brand, reel }) {
  const out = []
  if (brand) out.push(`THE PERSON'S BRAND, use it: ${[brand.name && 'name ' + line(brand.name, 80), list(brand.colors).length && 'colours ' + brand.colors.map(c => line(c, 20)).join(', '), brand.font && 'font "Brand" for all text', brand.logo && 'logo as an image in DATA.logo, shown whole and never recoloured'].filter(Boolean).join('; ')}.`)
  const names = Object.entries(data || {}).filter(([k]) => k !== 'logo')
  if (names.length) out.push('THE PERSON\'S PICTURES, as images for drawImage: ' + names.map(([k, v]) => `DATA[${JSON.stringify(k)}] (${v.width} by ${v.height})`).join(', ') + '.')
  if (reel?.length) out.push(`THE PERSON'S VIDEOS: ${reel.map(c => `${JSON.stringify(c.name)} (${c.width} by ${c.height}, ${c.seconds.toFixed(1)} s${c.sound ? ', with sound' : ''})`).join(', ')}. The pictures show moments of each with their times.
To use parts of them a scene sets window.CLIPS = [{ name, from, to, at, volume }]: the clip's seconds "from" to "to" play from second "at" of the scene on; volume 0 to 1 (0 is silent). In render, window.CLIP[i] is the picture of CLIPS[i] at t, or null when it is not on: draw it with cover(ctx, CLIP[i], { x: 0, y: 0, w: W, h: H, focus: [0.5, 0.4] }) from "kit", which cuts it to any shape. caption(ctx, 'words') from "kit" writes a caption. Cutting is choosing from and to; joining is putting parts one after the other; one scene may hold the whole film. Never write as a caption what you only guess was said.`)
  return out.join('\n')
}
const rules = brand => RULES.replace('FONT', brand?.font ? ', "Brand"' : '')
const outline = plan => plan.scenes.map((s, i) => `Scene ${i + 1}${s.seconds ? `, ${s.seconds} s` : ''}: ${s.shows}${s.text ? ` | Text: ${s.text}` : ''}`).join('\n')

/** Pictures become ImageBitmaps, which the closed frame can take; videos are looked at once. */
async function prepare({ data = {}, brand, clips }) {
  const all = { ...data, ...(brand?.logo ? { logo: brand.logo } : {}) }, out = {}, notes = []
  for (const [k, v] of Object.entries(all)) try { out[k] = v instanceof Blob ? await createImageBitmap(v) : v } catch { notes.push(said('“{0}” could not be read as a picture.', k)) }
  const fonts = brand?.font ? [{ family: 'Brand', weight: '100 900', style: 'normal', bytes: await brand.font.arrayBuffer() }] : []
  const seen = { reel: [], images: [] }
  if (clips && Object.keys(clips).length) {
    let reel
    try {
      reel = await openClips(clips)
      for (const name of Object.keys(clips)) { seen.reel.push({ name, ...reel.get(name) }); seen.images.push(await overview(reel, name)) }
    } catch (e) { return { error: { code: e.code || 'clip', message: e.message } } } finally { reel?.close() }
  }
  return { data: out, fonts, notes, clips, ...seen }
}
export const filmOf = work => ({ scenes: work.scenes, fade: work.plan.fade, sound: work.sound })

/** Looks at the work and lets the model repair what is wrong, twice at most. */
async function finish(work, options, ready) {
  const { ask, onStep, signal } = options, { kind, width, height } = work
  let best = null
  for (let round = 0; ; round++) {
    onStep?.({ step: 'look', round })
    const seen = await check(filmOf(work), { kind, width, height, data: ready.data, fonts: ready.fonts, clips: ready.clips, signal })
    if (seen.stopped) return stop(work)
    const outside = seen.problems.find(p => !REPAIR.has(p.code))
    if (outside) return { work, film: null, ok: false, notes: [], picture: null, error: { code: outside.code, message: outside.message } }
    const score = seen.problems.reduce((n, p) => n + (BROKEN.has(p.code) ? 100 : 1), 0)
    // A repair that made it worse is not taken.
    if (!best || score <= best.score) best = { work, seen, score }
    if (seen.ok || round === 2) break
    const { seen: now, work: from } = best, bad = [...new Set(now.problems.map(p => p.scene))], name = i => (i === 'sound' ? 'sound' : `scene ${i + 1}`)
    onStep?.({ step: 'repair', round: round + 1, scenes: bad.map(i => (i === 'sound' ? i : i + 1)) })
    const answer = await ask({ images: now.picture ? [now.picture] : [], prompt: `${rules(options.brand)}\n${own({ ...ready, brand: options.brand })}\n\nThese scenes were run at ${size(work)} and looked at. Repair what is listed and keep everything else as it is.${now.picture ? ' The picture shows frames of the first of them.' : ''}
${bad.map(i => `\n${name(i).toUpperCase()}\nWhat is wrong:\n${now.problems.filter(p => p.scene === i).map(p => '- ' + p.message).join('\n')}\n\`\`\`js ${name(i)}\n${i === 'sound' ? from.sound : from.scenes[i]}\n\`\`\``).join('\n')}
\nLIBRARIES:\n${howTo(work.plan.libraries) || catalogue()}\n\nAnswer only with the whole repaired code of each of these scenes, in blocks that begin with ${bad.map(i => '```js ' + name(i)).join(', ')}.` })
    if (signal?.aborted) return stop(work)
    const fixed = blocks(answer)
    work = { ...from, sound: (bad.includes('sound') && fixed.get('sound')) || from.sound, scenes: from.scenes.map((c, i) => (bad.includes(i) && fixed.get(i + 1)) || c) }
  }
  work = best.work
  const { problems, picture } = best.seen, notes = [...ready.notes], gone = [...new Set(problems.filter(p => BROKEN.has(p.code)).map(p => p.scene))], lost = gone.filter(i => i !== 'sound'), mute = gone.includes('sound')
  if (lost.length === work.scenes.length) return { work, film: null, ok: false, notes, picture, error: { code: 'unfinished', message: said('This could not be made, even after two repairs. Say it in other words, or ask for something simpler.') } }
  for (const i of lost) notes.push(said('Scene {0} is missing: {1} It could not be made, even after two repairs.', i + 1, (work.plan.scenes[i]?.shows || '').replace(/[.\s]*$/, '.')))
  if (mute) notes.push(said('The music is missing. It could not be made, even after two repairs.'))
  for (const code of new Set(problems.map(p => p.code))) if (words[code]) notes.push(said(words[code]))
  const film = { ...filmOf(work), ...(mute ? { sound: '' } : {}), scenes: work.scenes.filter((_, i) => !lost.includes(i)) }
  return { work, film, ok: !problems.length, notes, picture, error: null }
}
const stop = work => ({ work, film: null, ok: false, notes: [], picture: null, error: { code: 'stopped', message: said('Stopped.') } })

export async function create(wish, options) {
  const { ask, kind = 'video', brand, onStep, signal } = options, width = options.width || 1280, height = options.height || 720, ready = await prepare(options), mine = own({ ...ready, brand })
  if (ready.error) return { work: null, film: null, ok: false, notes: [], picture: null, error: ready.error }
  onStep?.({ step: 'plan' })
  const answer = await ask({ images: ready.images, prompt: `Plan a ${kind === 'video' ? 'short video' : 'picture'} of ${size({ width, height })} that will be made with code. Do not write code yet.
THE PERSON WANTS: ${String(wish).slice(0, 8000)}
${mine}
STYLES:\n${Object.entries(GUIDES).map(([k, g]) => `${k}: ${g.good}`).join('\n')}
LIBRARIES:\n${catalogue()}
Answer only with JSON: {"title": "…", "style": "one of the styles", "colors": ["#rrggbb", three to five], "libraries": [only what is needed], ${kind === 'video' ? '"fade": true or false (soft change between scenes), "sound": "music and sounds in one line, or empty", "scenes": [{"seconds": 4, "shows": "what is seen and how it moves", "text": "the exact words on it"}]}\nOne to six scenes, 5 to 30 seconds in all unless the person says how long.' : '"scenes": [{"shows": "what is seen", "text": "the exact words on it"}]}\nExactly one scene.'}
Use the person's language for the words on the ${kind === 'video' ? 'video' : 'picture'}. Use only facts the person gave.` })
  const plan = planFrom(answer, wish, kind, ready.clips ? 180 : 30), guide = GUIDES[plan.style]
  let work = { version: 1, kind, width, height, wish: String(wish).slice(0, 8000), plan, scenes: [], sound: '' }
  if (signal?.aborted) return stop(work)
  onStep?.({ step: 'code', plan })
  const code = blocks(await ask({ images: ready.images, prompt: `${rules(brand)}
STYLE "${plan.style}". ${guide.text}\n${mine}
LIBRARIES you may import:\n${howTo([...new Set(['kit', ...plan.libraries])])}

An example of the quality that is wanted, not of the content:\n\`\`\`js\n${guide.scene}\n\`\`\`

THE PERSON WANTS: ${work.wish}
MAKE THIS PLAN at ${size(work)}. Colours: ${plan.colors.join(', ') || 'as the style says'}.
${outline(plan)}${plan.sound ? `\nSound: ${plan.sound}. Put sounds that belong to one moment into that scene, and music under everything into a block of its own that sets only window.SOUND.` : ''}

Answer only with code: one block for each scene that begins with \`\`\`js scene N${plan.sound ? ', and if there is music one that begins with ```js sound' : ''}. ${kind === 'video' ? 'Each scene sets its own window.DUR.' : 'It is one still picture: draw it finished in render(0).'}` }))
  work = { ...work, sound: code.get('sound') || '', scenes: plan.scenes.map((_, i) => code.get(i + 1) || '// The scene is missing.') }
  return signal?.aborted ? stop(work) : finish(work, options, ready)
}

export async function change(work, wish, options) {
  const { ask, brand, onStep, signal } = options, ready = await prepare(options)
  if (ready.error) return { work, film: null, ok: false, notes: [], picture: null, error: ready.error }
  work = { ...work, width: options.width || work.width, height: options.height || work.height }
  onStep?.({ step: 'code' })
  const answer = await ask({ images: ready.images, prompt: `${rules(brand)}
STYLE "${work.plan.style}". ${GUIDES[work.plan.style]?.text || ''}\n${own({ ...ready, brand })}
LIBRARIES you may import:\n${catalogue()}\n${howTo([...new Set(['kit', ...work.plan.libraries])])}

This is a finished ${work.kind === 'video' ? 'video' : 'picture'} of ${size(work)}. The person first asked: ${work.wish}
${work.scenes.map((c, i) => `\`\`\`js scene ${i + 1}\n${c}\n\`\`\``).join('\n')}${work.sound ? `\n\`\`\`js sound\n${work.sound}\n\`\`\`` : ''}

NOW THE PERSON WANTS: ${String(wish).slice(0, 8000)}
Change only what this asks for. Answer only with the whole new code of the scenes that change, in blocks that begin with \`\`\`js scene N, and the music as \`\`\`js sound if it changes. A new scene gets the next free number. If scenes are added, removed or put in another order, begin with {"order": [the numbers in their new order]}.` })
  if (signal?.aborted) return stop(work)
  const code = blocks(answer), order = json(String(answer).split('```')[0])?.order, before = work.scenes, count = Math.max(before.length, ...[...code.keys()].filter(Number.isInteger).filter(n => n <= 24))
  const every = Array.from({ length: count }, (_, i) => code.get(i + 1) || before[i])
  const wanted = Array.isArray(order) ? order.filter((n, i) => Number.isInteger(n) && every[n - 1] && order.indexOf(n) === i) : []
  const now = wanted.length ? wanted : every.flatMap((c, i) => (c ? [i + 1] : []))
  if (!code.size && !wanted.length) return { work, film: filmOf(work), ok: false, notes: [said('Nothing was changed: the answer had no code in it. Say it in other words.')], picture: null, error: null }
  const imports = [...code.values()].join('\n').matchAll(/from\s*['"]([^'"]+)['"]/g)
  const next = { ...work, wish: `${work.wish}\nThen: ${String(wish)}`.slice(-8000), sound: code.get('sound') ?? work.sound, scenes: now.map(n => every[n - 1]),
    plan: { ...work.plan, libraries: [...new Set([...work.plan.libraries, ...[...imports].map(m => m[1]).filter(l => LIBRARIES.has(l))])], scenes: now.map(n => work.plan.scenes[n - 1] || { seconds: 0, shows: line(wish), text: '' }) } }
  return finish(next, options, ready)
}
