// The maker: turns the code of a scene into a finished picture or video, in this browser, offline and free.
//
//   run(code, { kind, width, height, fps, t, format, data, onProgress, signal }) => { file, poster, note, error }
//
// A scene is JavaScript (or a page) that draws into the canvas or svg with the id "stage", W by H large:
//   window.DUR = 6                 seconds; not needed for a picture
//   window.render = t => { … }     draws the whole frame at t seconds; nothing may be carried over from another frame
//   window.READY = promise         optional: wait for this before the first frame
//   window.SOUND = ac => { … }     optional: builds the sound on an AudioContext, from 0 to DUR
//   window.DATA                    the person's own pictures and files, by name
// The code comes from a model that may have read hostile files. It runs in the /canvas frame (stage.js): no origin, no
// storage, no network. Nothing it sends is trusted: only pictures and sound samples of the right size pass.
// `run` never throws. `error` is { code, message, line }; the message is for the person or the model, whoever called.
import { guard, parts } from './guard.js'
import { SHELF, catalogue, fileOf, howTo } from './shelf.js'

/* global STAGE_JS, SHELF_HASHES */
const VIDEO = 1920 * 1920, PICTURE = 4096 * 4096, LONGEST = 180, RATE = 48000
export class MakeError extends Error { constructor(code, message, line = 0) { super(message); Object.assign(this, { code, line }) } }
const stopped = () => new MakeError('stopped', 'Stopped.')

// This file is asked for as /app-make.js?v=RELEASE; what it fetches carries the same release, so it stays in the browser.
const VERSION = new URL(import.meta.url).search
const cache = new Map()
/** A library's code, exactly as it was built: anything else is not run. */
const library = name => { if (!cache.has(name)) cache.set(name, fetch(fileOf(name) + VERSION).then(async r => {
  const bytes = r.ok && await r.arrayBuffer(), sum = bytes && [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
  if (sum !== SHELF_HASHES[name]) throw Error(name)
  return new TextDecoder().decode(bytes)
}).catch(() => { cache.delete(name); throw new MakeError('offline', 'A part that this needs could not be loaded. Check your connection and try again.') })); return cache.get(name) }
let fontFiles
const fonts = () => (fontFiles ||= Promise.all([['Inter', 'inter', '100 900', 'normal'], ['Instrument Serif', 'display', '400', 'normal'], ['Instrument Serif', 'display-italic', '400', 'italic'], ['Caveat', 'hand', '500', 'normal']]
  .map(async ([family, file, weight, style]) => { const r = await fetch(`/investor-assets/${file}.woff2`); if (!r.ok) throw Error(file); return { family, weight, style, bytes: await r.arrayBuffer() } }))
  .catch(() => { fontFiles = null; throw new MakeError('offline', 'The fonts could not be loaded. Check your connection and try again.') }))
const base64 = bytes => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s) }
const fontCss = list => list.map(f => `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};src:url(data:font/woff2;base64,${base64(f.bytes)})}`).join('')

/** Opens the closed frame with a scene in it. ask(job, body, ms) gives its answer or throws a MakeError. */
export async function open(code, { width, height, data = {}, signal }) {
  const { markup, scripts } = parts(code)
  if (!scripts.length) throw new MakeError('empty', 'There is no code to run.')
  const guarded = scripts.map(guard), bad = guarded.find(g => g.broken)
  if (bad) throw new MakeError('syntax', `Line ${bad.broken} is not valid JavaScript.`, bad.broken)
  const asked = [...new Set(guarded.flatMap(g => g.imports))], unknown = asked.find(n => !SHELF.some(l => l.name === n))
  if (unknown) throw new MakeError('library', `There is no library called “${unknown.slice(0, 60)}” here.`)
  const names = [...new Set(asked.flatMap(n => [...(SHELF.find(l => l.name === n).needs || []), n]))]
  const [files, ...libs] = await Promise.all([fonts(), ...names.map(library)])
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
    const css = info.svg ? fontCss(files) : ''
    return { close, ask, duration: Number(info.duration) || 0, sound: info.sound === true, svg: info.svg === true,
      /** The finished frame at `t`, as an ImageBitmap of the right size. */
      async frame(t) {
        const { bitmap } = await ask('frame', { t, fontCss: css })
        if (!(bitmap instanceof ImageBitmap) || bitmap.width !== width || bitmap.height !== height) throw new MakeError('scene', 'The scene did not give a picture.')
        return bitmap
      } }
  } catch (e) { close(e); throw e }
}

/** A bitmap as a file. */
export async function save(bitmap, type = 'image/png', quality) {
  const c = new OffscreenCanvas(bitmap.width, bitmap.height)
  c.getContext('2d').drawImage(bitmap, 0, 0)
  return c.convertToBlob({ type, quality })
}
/** An SVG from the scene without anything that runs or loads. */
export function cleanSvg(source) {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml'), root = doc.documentElement
  if (doc.querySelector('parsererror') || root.localName !== 'svg') throw new MakeError('scene', 'The scene did not give a drawing.')
  for (const n of [root, ...root.querySelectorAll('*')]) {
    if (['script', 'foreignObject', 'iframe', 'object', 'embed'].includes(n.localName)) { n.remove(); continue }
    for (const a of [...n.attributes]) if (/^on/i.test(a.localName) || (a.localName === 'href' && !/^(#|data:image\/(png|jpeg|webp|gif);)/i.test(a.value.trim())) || /url\(\s*['"]?(?!#|['"]?data:)/i.test(a.value) || /javascript:/i.test(a.value)) n.removeAttributeNode(a)
    if (n.localName === 'style') n.textContent = n.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*['"]?(?!#|data:)[^)]*\)/gi, 'none')
  }
  return new XMLSerializer().serializeToString(doc)
}

async function picture(scene, { t, kind, name }) {
  if (kind === 'svg') {
    if (!scene.svg) throw new MakeError('pixels', 'This picture is made of pixels, so it can be saved as PNG but not as SVG.')
    const { text: source } = await scene.ask('svg', { t })
    const file = new File([cleanSvg(String(source))], name + '.svg', { type: 'image/svg+xml' })
    return { file, poster: file }
  }
  const file = new File([await save(await scene.frame(t))], name + '.png', { type: 'image/png' })
  return { file, poster: file }
}

// Why not MediaRecorder: it records what a screen shows in real time. A frame that takes longer to draw is lost, a page in
// the background stands still, a minute of film takes a minute, and there is no way to say which moment a frame belongs
// to. Here each frame is drawn, given its exact time and encoded by the browser (WebCodecs), however long it takes; the
// file around it (MP4 or WebM) is written by Mediabunny, because browsers have no function for that.
async function video(scene, { width, height, fps, format, name, onProgress, signal }) {
  if (!(scene.duration > 0)) throw new MakeError('scene', 'The scene does not say how long it is: window.DUR is missing.')
  if (scene.duration > LONGEST) throw new MakeError('long', `The video would be ${Math.round(scene.duration)} seconds long. The longest is ${LONGEST} seconds.`)
  const m = await import('mediabunny')
  const mp4 = format !== 'webm', size = { width, height }
  const codec = await m.getFirstEncodableVideoCodec(mp4 ? ['avc', 'hevc', 'av1', 'vp9'] : ['vp9', 'av1', 'vp8'], size).catch(() => null)
  if (!codec) throw new MakeError('browser', 'This browser cannot write video files. Try a current Chrome, Edge or Safari, or play it here.')
  const voice = scene.sound ? await m.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus'], { numberOfChannels: 2, sampleRate: RATE }).catch(() => null) : null
  const total = Math.max(1, Math.round(scene.duration * fps)), note = []
  if (scene.sound && !voice) note.push('This browser cannot write sound, so the video is silent.')
  if (mp4 && (codec !== 'avc' || voice === 'opus')) note.push('This browser cannot write the most common kind of MP4. The file plays in browsers, but perhaps not in every player.')
  const output = new m.Output({ format: mp4 ? new m.Mp4OutputFormat({ fastStart: 'in-memory' }) : new m.WebMOutputFormat(), target: new m.BufferTarget() })
  const quality = new m.Quality('high'), pictures = new m.VideoSampleSource({ codec, quality }), tones = voice && new m.AudioBufferSource({ codec: voice, quality })
  output.addVideoTrack(pictures, { frameRate: fps })
  if (tones) output.addAudioTrack(tones)
  try {
    await output.start()
    if (tones) {
      onProgress?.({ step: 'sound', done: 0, total })
      const { channels } = await scene.ask('sound', { duration: scene.duration, rate: RATE }, 60000), length = Math.ceil(scene.duration * RATE)
      if (!Array.isArray(channels) || channels.length !== 2 || channels.some(c => !(c instanceof Float32Array) || c.length !== length)) throw new MakeError('scene', 'The scene did not give a sound of the right length.')
      const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: RATE })
      channels.forEach((c, i) => buffer.copyToChannel(c.map(v => (v >= -1 && v <= 1 ? v : v > 1 ? 1 : v < -1 ? -1 : 0)), i))
      await tones.add(buffer)
      tones.close()
    }
    // The next frames are drawn while one is encoded.
    const ahead = [], still = Math.min(total - 1, Math.round(total * 0.4))
    let poster, asked = 0
    for (let i = 0; i < total; i++) {
      while (asked < total && ahead.length < 3) { const p = scene.frame(asked++ / fps); p.catch(() => {}); ahead.push(p) }
      const bitmap = await ahead.shift()
      if (signal?.aborted) throw stopped()
      if (i === still) poster = new File([await save(bitmap, 'image/jpeg', 0.85)], name + '.jpg', { type: 'image/jpeg' })
      const sample = new m.VideoSample(bitmap, { timestamp: i / fps, duration: 1 / fps })
      await pictures.add(sample)
      sample.close(); bitmap.close()
      onProgress?.({ step: 'pictures', done: i + 1, total })
    }
    scene.close()
    onProgress?.({ step: 'file', done: total, total })
    await output.finalize()
    if (signal?.aborted) throw stopped()
    const type = mp4 ? 'video/mp4' : 'video/webm'
    return { file: new File([output.target.buffer], `${name}.${mp4 ? 'mp4' : 'webm'}`, { type }), poster, note: note.join(' ') }
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  }
}

export { catalogue, howTo }
export async function run(code, { kind = 'video', width = 1280, height = 720, fps = 30, t = 0, format = 'mp4', data, name = 'ocade', onProgress, signal } = {}) {
  let scene
  try {
    ;[width, height] = [width, height].map(v => Math.max(16, Math.round(v / 2) * 2)) // video codecs need even sides
    if (width * height > (kind === 'video' ? VIDEO : PICTURE)) throw new MakeError('large', 'This size is too large for a browser.')
    if (signal?.aborted) throw stopped()
    onProgress?.({ step: 'start', done: 0, total: 0 })
    scene = await open(String(code), { width, height, data, signal })
    return { note: '', error: null, ...await (kind === 'video' ? video(scene, { width, height, fps, format, name, onProgress, signal }) : picture(scene, { t, kind, name })) }
  } catch (e) {
    const error = signal?.aborted ? stopped() : e instanceof MakeError ? e : new MakeError('failed', e?.name === 'QuotaExceededError' || /memory/i.test(e?.message) ? 'This device does not have enough memory for this. Try a smaller size.' : 'The file could not be made. ' + (e?.message || ''))
    return { file: null, poster: null, note: '', error: { code: error.code, message: error.message, line: error.line } }
  } finally { scene?.close() }
}
