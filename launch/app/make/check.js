// Looks at the frames of a scene before anybody sees it, and says in words a model can act on what is wrong with them.
import { openClips } from './clips.js'
import { film } from './film.js'
import { MakeError } from './frame.js'

const STEP = 0.25 // seconds between two looks at the texts
const luma = ([r, g, b]) => { const [x, y, z] = [r, g, b].map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * x + 0.7152 * y + 0.0722 * z }
const contrast = (a, b) => { const [x, y] = [luma(a), luma(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
const quote = t => `“${t.length > 40 ? t.slice(0, 40) + '…' : t}”`
const secs = t => t.toFixed(1) + ' s'
/** Seconds a text must stay to be read: a moment to find it, then about four words a second. Scripts without spaces count by letters. */
const reading = t => { const words = Math.max(t.trim().split(/\s+/).length, [...t].length / 12); return Math.min(6, 0.5 + words * 0.25) }

function reader(bitmap) {
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(bitmap, 0, 0)
  const tiny = new OffscreenCanvas(32, 32), h = tiny.getContext('2d', { willReadFrequently: true })
  h.drawImage(bitmap, 0, 0, 32, 32)
  return { canvas: c, small: h.getImageData(0, 0, 32, 32).data, box: (x, y, w, h) => g.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data }
}
/** All one colour, as far as an eye can tell. */
const flat = px => { let low = [255, 255, 255], high = [0, 0, 0]; for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], px[i + k]); high[k] = Math.max(high[k], px[i + k]) } return high.every((v, k) => v - low[k] < 8) }
const differ = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length }
const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
function rgb(color) { probe.clearRect(0, 0, 1, 1); probe.fillStyle = '#000'; probe.fillStyle = color; probe.fillRect(0, 0, 1, 1); const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data; return a < 250 ? null : [r, g, b] }

/** The colour behind a text: the most usual one in its box that is not the text's own. */
function behind(px, color) {
  const count = new Map()
  for (let i = 0; i < px.length; i += 4) { const c = [px[i], px[i + 1], px[i + 2]]; if (far(c, color) < 40) continue; const k = c.map(v => v >> 4).join(); const e = count.get(k) || { n: 0, c }; e.n++; count.set(k, e) }
  const best = [...count.values()].sort((a, b) => b.n - a.n)[0]
  return best && best.n > px.length / 4 / 20 ? best.c : color
}

export async function look(scene, { kind = 'video', width: W, height: H, t = 0 }) {
  const problems = [], known = new Set(), add = (code, at, message, about = message) => { const k = code + about; if (!known.has(k)) { known.add(k); problems.push({ code, at, message }) } }
  const video = kind === 'video', long = video ? scene.duration : 0
  if (video && !(long > 0)) throw new MakeError('scene', 'The scene does not say how long it is: window.DUR is missing.')
  const inside = v => Math.min(Math.max(0, long - 0.02), v)
  // 1. Pictures at up to eight moments.
  const n = video ? Math.min(8, Math.max(4, Math.ceil(long))) : 1, moments = Array.from({ length: n }, (_, i) => (video ? inside(((i + 0.5) / n) * long) : t)), shots = []
  for (const at of moments) {
    const { bitmap, texts } = await scene.look(at, true), r = reader(bitmap)
    bitmap.close()
    shots.push({ at, r })
    for (const o of texts) {
      if (o.alpha < 0.7 || o.w < 2 || o.h < 2 || !o.color) continue
      const color = rgb(o.color), x = Math.max(0, o.x), y = Math.max(0, o.y), w = Math.min(W, o.x + o.w) - x, h = Math.min(H, o.y + o.h) - y
      if (!color || w < 2 || h < 2) continue
      const ratio = contrast(color, behind(r.box(x, y, w, h), color))
      if (ratio < 3) add('contrast', at, `${quote(o.text)} at ${secs(at)} is hard to read: its colour and what is behind it are too alike (${ratio.toFixed(1)} to 1, at least 3 is needed). Change the colour or put a calm area behind it.`, o.text.replace(/\p{Nd}+/gu, '#'))
    }
  }
  const empty = shots.filter(s => flat(s.r.small))
  if (empty.length === shots.length) add('empty', 0, 'The picture is empty: one colour from side to side.')
  else if (empty.length > shots.length / 3) add('empty', empty[0].at, `The picture is empty at ${empty.map(s => secs(s.at)).join(', ')}.`)
  if (video && shots.length > 1 && empty.length < shots.length && shots.every(s => differ(s.r.small, shots[0].r.small) < 0.05)) {
    const near = shots.slice(1).every(s => differ(s.r.box(0, 0, W, H), shots[0].r.box(0, 0, W, H)) < 0.02)
    if (near) add('still', 0, 'Nothing moves: every frame is the same. Use t in render(t).')
  }
  // 2. The same moment twice must look the same.
  if (video && shots.length > 2) {
    const { bitmap } = await scene.look(shots[1].at, true), again = reader(bitmap)
    bitmap.close()
    if (differ(again.small, shots[1].r.small) > 1) add('carries', shots[1].at, 'The frame at one moment looks different when it is drawn again. Work everything out from t; do not add to values from the frame before.')
  }
  // 3. Every text over time.
  const seen = new Map(), steps = video ? Math.min(720, Math.floor(long / STEP)) : 0
  for (let i = 0; i <= steps; i++) {
    const at = video ? inside(i * STEP) : t, { texts } = await scene.look(at, false), here = texts.filter(o => o.alpha > 0.5 && o.w > 0)
    // The same words drawn twice at one place are one text with an edge or a shadow.
    const own = here.filter((o, k) => !here.slice(0, k).some(p => p.text === o.text && Math.hypot(p.x - o.x, p.y - o.y) < o.size * 0.3))
    for (const o of own) {
      const key = o.text.replace(/\p{Nd}+/gu, '#') // a number that counts up stays one text
      const s = seen.get(key) || { text: o.text, first: at, n: 0, out: 0, over: new Map(), size: 0, last: null }
      s.n++
      s.text = o.text
      s.size = Math.max(s.size, o.size)
      // What flies in or out may cross the edge and other texts; what stands there may not.
      const calm = !video || (s.last && s.last.i === i - 1 && Math.hypot(s.last.o.x - o.x, s.last.o.y - o.y) < o.size * 0.15)
      if (calm && (o.x < -W * 0.005 || o.y < -H * 0.005 || o.x + o.w > W * 1.005 || o.y + o.h > H * 1.005)) s.out++
      if (calm) for (const p of own) {
        if (p === o || p.text === o.text) continue
        const w = Math.min(o.x + o.w, p.x + p.w) - Math.max(o.x, p.x), h = Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y)
        if (w > o.size * 0.15 && h > Math.min(o.h, p.h) * 0.25) s.over.set(p.text, (s.over.get(p.text) || 0) + 1)
      }
      s.last = { i, o }
      seen.set(key, s)
    }
  }
  const enough = video ? 2 : 1, all = [...seen.values()], said = new Set()
  for (const s of all) {
    if (s.out >= enough) add('outside', s.first, `${quote(s.text)} is partly outside the picture (${W} × ${H}). Make it smaller, break it into lines or move it in.`)
    for (const [other, count] of s.over) if (count >= enough && !said.has(other + '\n' + s.text)) { said.add(s.text + '\n' + other); add('overlap', s.first, `${quote(s.text)} and ${quote(other)} are written over each other.`) }
    if (s.size < Math.min(W, H) * 0.02) add('small', s.first, `${quote(s.text)} is too small to read (${Math.round(s.size)} px, at least ${Math.ceil(Math.min(W, H) * 0.02)} px).`)
    // Words that grow letter by letter are read once they are whole.
    if (video && s.n * STEP < reading(s.text) - STEP && !all.some(o => o !== s && o.text.length > s.text.length && o.text.startsWith(s.text))) add('short', s.first, `${quote(s.text)} is only there for ${secs(s.n * STEP)}; reading it takes about ${secs(reading(s.text))}.`)
  }
  // 4. Sound that cannot be heard.
  if (video && scene.sound) {
    const [left, right] = await scene.tones(16000)
    let sum = 0
    for (let i = 0; i < left.length; i++) sum += left[i] ** 2 + right[i] ** 2
    if (Math.sqrt(sum / left.length / 2) < 0.003) add('silent', 0, 'window.SOUND makes no sound that can be heard.')
  }
  return { problems, picture: await sheet(shots, W, H) }
}
/** The looks side by side as one small picture. */
async function sheet(shots, W, H) {
  const cols = Math.min(shots.length, W >= H ? 2 : 4), rows = Math.ceil(shots.length / cols), w = Math.round(Math.min(480, 960 / cols)), h = Math.round((w * H) / W), c = new OffscreenCanvas(cols * w, rows * h), g = c.getContext('2d')
  shots.forEach((s, i) => g.drawImage(s.r.canvas, (i % cols) * w, Math.floor(i / cols) * h, w, h))
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })], 'frames.jpg', { type: 'image/jpeg' })
}

/** Runs and looks. Never throws: { ok, stopped, problems: [{ code, at, message, scene }], picture }. The scenes of a film are
 * looked at one by one, so that each can be repaired without the others; `scene` is its place, or 'sound' for the music. */
export async function check(code, { kind = 'video', width = 1280, height = 720, t = 0, data, fonts, clips, signal } = {}) {
  const scenes = typeof code === 'string' ? [code] : code.scenes || [], problems = []
  let picture = null, stopped = false, reel
  try { reel = await openClips(clips) } catch (e) { return { ok: false, stopped, problems: [{ code: e.code || 'failed', at: 0, scene: 0, message: e.message }], picture } }
  const part = async (source, place, run) => {
    let scene
    try {
      scene = await film(source, { width, height, data, fonts, clips: reel, signal })
      await run(scene)
    } catch (e) {
      stopped ||= signal?.aborted || e.code === 'stopped'
      problems.push({ code: e instanceof MakeError ? e.code : 'failed', at: 0, scene: place, message: (e.line ? `Line ${e.line}: ` : '') + (e.message || 'The scene could not be run.') })
    } finally { scene?.close() }
  }
  for (const [i, source] of scenes.entries()) if (!stopped) await part(String(source), i, async scene => {
    const r = await look(scene, { kind, width, height, t })
    problems.push(...r.problems.map(p => ({ ...p, scene: i })))
    // The picture shows the first scene that needs work.
    if (!picture || (r.problems.length && problems.every(p => p.scene === i))) picture = r.picture
  })
  if (code?.sound && !stopped) await part(String(code.sound), 'sound', async scene => { if (!scene.sound) throw new MakeError('scene', 'The music has no window.SOUND.'); await scene.tones(16000, 2) })
  reel.close()
  return { ok: !problems.length, stopped, problems, picture }
}
