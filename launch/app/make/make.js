// The maker: turns the code of a scene into a finished picture or video, in this browser, offline and free.
//
//   run(code, { kind, width, height, fps, t, format, data, onProgress, signal }) => { file, poster, note, error }
//   play(code, { canvas, width, height, … }) => { start, stop, close, error }                       live, where no file can be written
//   check(code, { kind, width, height, t, data, signal }) => { ok, problems, picture, error }      looks at real frames
//   create(wish, { ask, … }) and change(work, wish, { ask, … })                                    plan, code, check, repair
//
// `code` is one scene, or { scenes: [code, …], fade, sound }: several scenes one after the other, each in a frame of its
// own, joined by cuts or by `fade` seconds of overlap; `sound` is code with only window.SOUND, for music under all of them.
//
// A scene is JavaScript (or a page) that draws into the canvas or svg with the id "stage", W by H large:
//   window.DUR = 6                 seconds; not needed for a picture
//   window.render = t => { … }     draws the whole frame at t seconds; nothing may be carried over from another frame
//   window.READY = promise         optional: wait for this before the first frame
//   window.SOUND = ac => { … }     optional: builds the sound on an AudioContext, from 0 to DUR
//   window.DATA                    the person's own pictures, by name
//   window.CLIPS = [{ name, from, to, at, volume }]   parts of the person's own videos: seconds `from` to `to` of the clip
//                                  play from `at` on; window.CLIP[i] is the picture of CLIPS[i] at t, or null. Their sound
//                                  is mixed in. Give the files as clips: { name: File }; they are only read.
// The code comes from a model that may have read hostile files. It runs in the /canvas frame (stage.js): no origin, no
// storage, no network. Nothing it sends is trusted: only pictures and sound samples of the right size pass.
// `run` never throws. `error` is { code, message, line }; the message is for the person or the model, whoever called.
import * as m from 'mediabunny'
import { openClips } from './clips.js'
import { film } from './film.js'
import { MakeError, stopped } from './frame.js'
import { said } from './said.js'
export { check } from './check.js'
export { change, create } from './direct.js'
export { catalogue, howTo } from './shelf.js'
export { MakeError }

const VIDEO = 1920 * 1920, PICTURE = 4096 * 4096, LONGEST = 180, RATE = 48000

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
    if (!scene.svg) throw new MakeError('pixels', said('This picture is made of pixels, so it can be saved as PNG but not as SVG.'))
    const file = new File([cleanSvg(await scene.drawing(t))], name + '.svg', { type: 'image/svg+xml' })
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
  if (scene.duration > LONGEST) throw new MakeError('long', said('The video would be {0} seconds long. The longest is {1} seconds.', Math.round(scene.duration), LONGEST))
  const mp4 = format !== 'webm', size = { width, height }
  const codec = await m.getFirstEncodableVideoCodec(mp4 ? ['avc', 'hevc', 'av1', 'vp9'] : ['vp9', 'av1', 'vp8'], size).catch(() => null)
  if (!codec) throw new MakeError('browser', said('This browser cannot write video files. Try a current Chrome, Edge or Safari, or play it here.'))
  const voice = scene.sound ? await m.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus'], { numberOfChannels: 2, sampleRate: RATE }).catch(() => null) : null
  const total = Math.max(1, Math.round(scene.duration * fps)), note = []
  if (scene.sound && !voice) note.push(said('This browser cannot write sound, so the video is silent.'))
  if (mp4 && (codec !== 'avc' || voice === 'opus')) note.push(said('This browser cannot write the most common kind of MP4. The file plays in browsers, but perhaps not in every player.'))
  const output = new m.Output({ format: mp4 ? new m.Mp4OutputFormat({ fastStart: 'in-memory' }) : new m.WebMOutputFormat(), target: new m.BufferTarget() })
  const quality = new m.Quality('high'), pictures = new m.VideoSampleSource({ codec, quality }), tones = voice && new m.AudioBufferSource({ codec: voice, quality })
  output.addVideoTrack(pictures, { frameRate: fps })
  if (tones) output.addAudioTrack(tones)
  try {
    await output.start()
    if (tones) {
      onProgress?.({ step: 'sound', done: 0, total })
      const channels = await scene.tones(RATE), buffer = new AudioBuffer({ numberOfChannels: 2, length: channels[0].length, sampleRate: RATE })
      channels.forEach((c, i) => buffer.copyToChannel(c, i))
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

export async function run(code, { kind = 'video', width = 1280, height = 720, fps = 30, t = 0, format = 'mp4', data, fonts, clips, name = 'ocade', onProgress, signal } = {}) {
  let scene, reel
  try {
    ;[width, height] = [width, height].map(v => Math.max(16, Math.round(v / 2) * 2)) // video codecs need even sides
    if (width * height > (kind === 'video' ? VIDEO : PICTURE)) throw new MakeError('large', said('This size is too large for a browser.'))
    if (signal?.aborted) throw stopped()
    onProgress?.({ step: 'start', done: 0, total: 0 })
    reel = await openClips(clips)
    scene = await film(code, { width, height, data, fonts, clips: reel, signal })
    return { note: '', error: null, ...await (kind === 'video' ? video(scene, { width, height, fps, format, name, onProgress, signal }) : picture(scene, { t, kind, name })) }
  } catch (e) {
    const error = signal?.aborted ? stopped() : e instanceof MakeError ? e : new MakeError('failed', e?.name === 'QuotaExceededError' || /memory/i.test(e?.message) ? said('This device does not have enough memory for this. Try a smaller size.') : 'The file could not be made. ' + (e?.message || ''))
    return { file: null, poster: null, note: '', error: { code: error.code, message: error.message, line: error.line } }
  } finally { scene?.close(); reel?.close() }
}

/** Plays a scene or film in `canvas`, with its sound, without making a file. `start(from)` and `stop()`; `close()` when done. */
export async function play(code, { canvas, width = 1280, height = 720, data, fonts, clips, signal, onTime } = {}) {
  let scene, reel, audio, voice, turn = 0
  const stop = () => { turn++; try { voice?.stop() } catch { /* it had ended */ } voice = null }
  const close = () => { stop(); audio?.close(); audio = null; scene?.close(); reel?.close() }
  try {
    reel = await openClips(clips)
    scene = await film(code, { width, height, data, fonts, clips: reel, signal })
    if (!(scene.duration > 0)) throw new MakeError('scene', 'The scene does not say how long it is: window.DUR is missing.')
    const g = Object.assign(canvas, { width, height }).getContext('2d'), show = async t => { const b = await scene.frame(t); g.drawImage(b, 0, 0); b.close() }
    await show(0)
    return { error: null, stop, close, duration: scene.duration,
      /** Resolves at the end or when it is stopped. Frames that come too late are left out, so picture and sound stay together. */
      async start(from = 0) {
        stop()
        const mine = turn
        if (scene.sound) {
          audio ||= new AudioContext({ sampleRate: RATE })
          if (!audio.whole) { const channels = await scene.tones(RATE); audio.whole = new AudioBuffer({ numberOfChannels: 2, length: channels[0].length, sampleRate: RATE }); channels.forEach((c, i) => audio.whole.copyToChannel(c, i)) }
          if (mine !== turn) return
          voice = Object.assign(audio.createBufferSource(), { buffer: audio.whole })
          voice.connect(audio.destination)
          voice.start(0, from)
        }
        const began = performance.now() - from * 1000
        for (let t = from; t < scene.duration && mine === turn; t = (performance.now() - began) / 1000) { await show(t); onTime?.(t); await new Promise(requestAnimationFrame) }
        if (mine === turn) stop()
      } }
  } catch (e) { close(); return { error: { code: e.code || 'failed', message: e.message, line: e.line || 0 } } }
}
