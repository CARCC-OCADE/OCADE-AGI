// The person's own videos, read here and never changed. A scene names the parts it wants (window.CLIPS); this gives it the
// right picture for each moment and mixes the sound.
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input, VideoSampleSink } from 'mediabunny'
import { MakeError } from './frame.js'
import { said } from './said.js'

const LARGEST = 1920
export async function openClips(files = {}) {
  const all = new Map(), close = () => { for (const c of all.values()) { c.reader.stop(); c.input.dispose() } all.clear() }
  try {
    for (const [name, file] of Object.entries(files)) {
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) }), bad = message => { input.dispose(); return new MakeError('clip', message) }
      let video, audio, seconds
      try { video = await input.getPrimaryVideoTrack(); audio = await input.getPrimaryAudioTrack(); seconds = await (video || audio)?.computeDuration() } catch { throw bad(said('“{0}” could not be read. The file may be damaged, or it is not a video.', name)) }
      if (!video) throw bad(said('There is no picture in “{0}”.', name))
      if (!(await video.canDecode())) throw bad(said('This browser cannot open the kind of video in “{0}”. Try another browser, or save it as MP4 first.', name))
      const [width, height] = [await video.getDisplayWidth(), await video.getDisplayHeight()]
      all.set(name, { input, seconds, audio: audio && await audio.canDecode() ? audio : null, width, height, reader: reader(video, width, height) })
    }
  } catch (e) { close(); throw e }
  return { close,
    get: name => { const c = all.get(name); return c && { seconds: c.seconds, width: c.width, height: c.height, sound: Boolean(c.audio) } },
    frame: (name, at) => all.get(name).reader.at(at),
    /** The sound of the parts, each in its place: left and right. */
    async tones(parts, duration, rate) {
      const mix = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
      for (const { name, from, to, at, volume } of parts) {
        const gain = mix.createGain(), end = Math.min(duration, at + to - from), soft = Math.min(0.01, (end - at) / 4)
        if (end <= at) continue
        // A hundredth of a second soft at both ends: a hard cut would click.
        gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(volume, at + soft); gain.gain.setValueAtTime(volume, end - soft); gain.gain.linearRampToValueAtTime(0, end)
        gain.connect(mix.destination)
        for await (const { buffer, timestamp } of new AudioBufferSink(all.get(name).audio).buffers(from, to)) {
          const node = mix.createBufferSource(), when = at + timestamp - from
          node.buffer = buffer
          node.connect(gain)
          node.start(Math.max(0, when), Math.max(0, -when))
        }
      }
      const done = await mix.startRendering()
      return [0, 1].map(i => done.getChannelData(i))
    } }
}

/** Pictures by time. Going forward is quick; a jump begins again at the place it jumps to. */
function reader(track, width, height) {
  const sink = new VideoSampleSink(track), k = Math.min(1, LARGEST / Math.max(width, height)), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k))
  let run = null, now = null, next = null, line = Promise.resolve()
  const stop = () => { now?.close(); next?.close(); now = next = null; run?.return?.().catch(() => {}); run = null }
  const step = async () => { const { value, done } = await run.next(); return done ? null : value }
  async function get(t) {
    if (!run || !now || t < now.timestamp - 0.001 || t > now.timestamp + 3) {
      stop()
      run = sink.samples(Math.max(0, t))
      now = await step()
      next = now && await step()
    }
    while (next && next.timestamp <= t + 0.001) { now.close(); now = next; next = await step() }
    if (!now) return null
    const c = new OffscreenCanvas(w, h)
    now.draw(c.getContext('2d'), 0, 0, w, h)
    return c.transferToImageBitmap()
  }
  return { stop, at: t => { const p = line.then(() => get(t)); line = p.catch(() => {}); return p } }
}

/** Eight moments of a clip in one picture with their times, so that the model knows what is in it. */
export async function overview(reel, name) {
  const { seconds, width, height } = reel.get(name), n = 8, w = 300, h = Math.round((w * height) / width), c = new OffscreenCanvas(w * 4, h * 2), g = c.getContext('2d')
  g.font = '600 18px sans-serif'
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * seconds, b = await reel.frame(name, t), x = (i % 4) * w, y = Math.floor(i / 4) * h
    if (b) { g.drawImage(b, x, y, w, h); b.close() }
    g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x, y, 78, 26); g.fillStyle = '#fff'; g.fillText(t.toFixed(1) + ' s', x + 8, y + 19)
  }
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 })], name.replace(/[^\w-]+/g, '-') + '.jpg', { type: 'image/jpeg' })
}
