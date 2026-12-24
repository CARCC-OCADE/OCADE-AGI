// The closed frame of one scene: loads its libraries and fonts, starts it in /canvas (stage.js) and asks it for frames.
import { guard, parts } from './guard.js'
import { said } from './said.js'
import { SHELF, fileOf } from './shelf.js'

/* global STAGE_JS, SHELF_HASHES */
export class MakeError extends Error { constructor(code, message, line = 0) { super(message); Object.assign(this, { code, line }) } }
export const stopped = () => new MakeError('stopped', said('Stopped.'))

// This file is asked for as /app-make.js?v=RELEASE; what it fetches carries the same release, so it stays in the browser.
const VERSION = new URL(import.meta.url).search
const cache = new Map()
/** A library's code, exactly as it was built: anything else is not run. */
const library = name => { if (!cache.has(name)) cache.set(name, fetch(fileOf(name) + VERSION).then(async r => {
  const bytes = r.ok && await r.arrayBuffer(), sum = bytes && [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
  if (sum !== SHELF_HASHES[name]) throw Error(name)
  return new TextDecoder().decode(bytes)
}).catch(() => { cache.delete(name); throw new MakeError('offline', said('A part that this needs could not be loaded. Check your connection and try again.')) })); return cache.get(name) }
let fontFiles
const fonts = () => (fontFiles ||= Promise.all([['Inter', 'inter', '100 900', 'normal'], ['Instrument Serif', 'display', '400', 'normal'], ['Instrument Serif', 'display-italic', '400', 'italic'], ['Caveat', 'hand', '500', 'normal']]
  .map(async ([family, file, weight, style]) => { const r = await fetch(`/investor-assets/${file}.woff2`); if (!r.ok) throw Error(file); return { family, weight, style, bytes: await r.arrayBuffer() } }))
  .catch(() => { fontFiles = null; throw new MakeError('offline', said('The fonts could not be loaded. Check your connection and try again.')) }))
const base64 = bytes => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s) }
const fontCss = list => list.map(f => `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};src:url(data:font/woff2;base64,${base64(f.bytes)})}`).join('')

/** Opens the closed frame with a scene in it. ask(job, body, ms) gives its answer or throws a MakeError. */
export async function open(code, { width, height, data = {}, fonts: own = [], clips: reel, signal }) {
  const { markup, scripts } = parts(code)
  if (!scripts.length) throw new MakeError('empty', 'There is no code to run.')
  const guarded = scripts.map(guard), bad = guarded.find(g => g.broken)
  if (bad) throw new MakeError('syntax', `Line ${bad.broken} is not valid JavaScript.`, bad.broken)
  const asked = [...new Set(guarded.flatMap(g => g.imports))], unknown = asked.find(n => !SHELF.some(l => l.name === n))
  if (unknown) throw new MakeError('library', `There is no library called “${unknown.slice(0, 60)}” here.`)
  const names = [...new Set(asked.flatMap(n => [...(SHELF.find(l => l.name === n).needs || []), n]))]
  const [ours, ...libs] = await Promise.all([fonts(), ...names.map(library)])
  const files = [...ours, ...own]
  if (signal?.aborted) throw stopped()

  const frame = Object.assign(document.createElement('iframe'), { title: 'Drawing', tabIndex: -1, ariaHidden: 'true', className: 'make-frame' })
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${width}px;height:${height}px;pointer-events:none`
  const waiting = new Map()
  let ended = null, next = 0
  const close = why => {
    if (ended) return
    ended = why || stopped()
    frame.remove() // this ends the code, whatever it is doing
    removeEventListener('message', heard)
    signal?.removeEventListener('abort', abort)
    for (const w of waiting.values()) w.no(ended)
    waiting.clear()
  }
  const abort = () => close(stopped())
  const wait = (id, ms) => new Promise((ok, no) => {
    const timer = setTimeout(() => close(new MakeError('slow', 'The scene took too long and was stopped.')), ms)
    waiting.set(id, { ok: v => { clearTimeout(timer); ok(v) }, no: e => { clearTimeout(timer); no(e) } })
  })
  function heard(e) {
    if (e.source !== frame.contentWindow || !waiting.has(e.data?.make)) return
    const w = waiting.get(e.data.make)
    waiting.delete(e.data.make)
    const { error } = e.data
    error ? w.no(new MakeError('scene', String(error.message).slice(0, 500), Number(error.line) || 0)) : w.ok(e.data)
  }
  addEventListener('message', heard)
  signal?.addEventListener('abort', abort)
  const ask = (job, body = {}, ms = 15000, give = []) => {
    if (ended) return Promise.reject(ended)
    const id = 'j' + next++, answer = wait(id, ms)
    frame.contentWindow.postMessage({ job, id, ...body }, '*', give)
    return answer
  }
  const up = wait('up', 20000)
  frame.onload = () => { frame.onload = null; frame.contentWindow?.postMessage({ html: `<!doctype html><meta charset="utf-8"><body><script>${STAGE_JS.replaceAll('</script', '<\\/script')}</` + 'script>', libs: Object.fromEntries(names.map((n, i) => [n, libs[i]])), imports: Object.fromEntries(names.map(n => [n, n])) }, '*') }
  frame.src = '/canvas' + VERSION
  document.body.append(frame)
  try {
    await up
    const info = await ask('load', { width, height, markup, scripts: guarded.map(g => g.code), fonts: files, data }, 30000)
    const clips = (Array.isArray(info.clips) ? info.clips.slice(0, 50) : []).map(({ name, from, to, at, volume }) => {
      const c = reel?.get(name)
      if (!c) throw new MakeError('scene', `There is no clip called “${String(name).slice(0, 60)}”.`)
      if (![from, to, at, volume].every(Number.isFinite) || from < 0 || at < 0 || to <= from || from >= c.seconds) throw new MakeError('scene', `The part ${from} to ${to} of the clip “${name}” does not exist: it is ${c.seconds.toFixed(1)} seconds long.`)
      return { name, from, to: Math.min(to, c.seconds), at, volume: Math.max(0, Math.min(2, volume)), sound: c.sound }
    })
    /** Asks for the frame at `t` together with what the person's clips show then. */
    const draw = async (job, t, more) => {
      const now = await Promise.all(clips.map(c => (t >= c.at && t < c.at + c.to - c.from ? reel.frame(c.name, c.from + t - c.at) : null)))
      return ask(job, { t, clips: now, fontCss: css, ...more }, 15000, now.filter(Boolean))
    }
    const spoken = clips.filter(c => c.sound && c.volume)
    const css = info.svg ? fontCss(files) : ''
    const right = bitmap => { if (!(bitmap instanceof ImageBitmap) || bitmap.width !== width || bitmap.height !== height) throw new MakeError('scene', 'The scene did not give a picture.'); return bitmap }
    return { close, duration: Number(info.duration) || 0, sound: info.sound === true || spoken.length > 0, svg: info.svg === true,
      /** The finished frame at `t`, as an ImageBitmap of the right size. */
      async frame(t) {
        return right((await draw('frame', t)).bitmap)
      },
      /** What is written on the frame at `t`: [{ text, x, y, w, h, size, color, alpha }], and its picture when asked for. */
      async look(t, picture) {
        const { bitmap, texts } = await draw('look', t, { picture }), n = v => (Number.isFinite(v) ? v : 0)
        return { bitmap: picture ? right(bitmap) : null, texts: (Array.isArray(texts) ? texts : []).slice(0, 400).map(o => ({ text: String(o.text).slice(0, 500), x: n(o.x), y: n(o.y), w: n(o.w), h: n(o.h), size: n(o.size), alpha: n(o.alpha), color: String(o.color).slice(0, 60) })) }
      },
      async drawing(t) { return String((await draw('svg', t)).text) },
      /** The sound of `duration` seconds: left and right, every value from -1 to 1. */
      async tones(rate, duration = Number(info.duration)) {
        const length = Math.ceil(duration * rate), { channels } = info.sound === true ? await ask('sound', { duration, rate }, 60000) : { channels: [new Float32Array(length), new Float32Array(length)] }
        if (!Array.isArray(channels) || channels.length !== 2 || channels.some(c => !(c instanceof Float32Array) || c.length !== length)) throw new MakeError('scene', 'The scene did not give a sound of the right length.')
        for (const c of channels) for (let i = 0; i < length; i++) if (!(c[i] >= -1 && c[i] <= 1)) c[i] = c[i] > 1 ? 1 : c[i] < -1 ? -1 : 0
        if (spoken.length) (await reel.tones(spoken, duration, rate)).forEach((c, k) => { for (let i = 0; i < length; i++) channels[k][i] = Math.max(-1, Math.min(1, channels[k][i] + c[i])) })
        return channels
      } }
  } catch (e) { close(e); throw e }
}
