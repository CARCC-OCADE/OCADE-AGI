// Runs inside the sandboxed /canvas frame, before the scene and around it: it sets up the stage, asks the scene for one
// frame at a time and hands the pictures to make.js. The frame has no origin, no storage and no network. What it sends is
// data from code nobody has read, so make.js checks every answer.
const clock = performance.now.bind(performance), port = window.parent
const send = (id, body = {}, give = []) => port.postMessage({ make: id, ...body }, '*', give)
// The page policy stops requests; these could still reach out by another door.
for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) delete window[k]

let W, H, now = 0, limit = 0, count = 0, made = {}, fault = null, sources = []
window.$$loop = () => { if (!(++count & 255) && clock() > limit) throw new Error('A loop did not end in time.') }
const allow = ms => { limit = clock() + ms }
const plain = (e, line) => ({ message: String(e?.message || e || 'The scene stopped with an error.').slice(0, 500), line: line || lineOf(e) })
/** The line in the scene's own code, from the error's trace. */
function lineOf(e) {
  for (const src of sources) { const m = String(e?.stack || '').split(src)[1]?.match(/^:(\d+)/); if (m) return +m[1] }
  return 0
}
addEventListener('error', e => { fault ||= plain(e.error || e.message, sources.includes(e.filename) ? e.lineno : 0) })
addEventListener('unhandledrejection', e => { fault ||= plain(e.reason) })

// The same scene gives the same film every time: chance has a seed and the clock is the film's.
let seed = 1
Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
performance.now = () => now * 1000
Date.now = () => 1767225600000 + now * 1000
Object.defineProperty(window, 'devicePixelRatio', { value: 1 })

const part = name => window[name] ?? made[name]
const stage = () => document.getElementById('stage') || document.querySelector('canvas, svg')

const load = async ({ width, height, markup, scripts, fonts, data }) => {
  W = window.W = width; H = window.H = height
  allow(20000)
  document.documentElement.style.cssText = document.body.style.cssText = 'margin:0;overflow:hidden'
  await Promise.all(fonts.map(async f => document.fonts.add(await new FontFace(f.family, f.bytes, { weight: f.weight, style: f.style }).load())))
  window.DATA = data
  document.body.innerHTML = markup
  if (!stage()) document.body.append(Object.assign(document.createElement('canvas'), { id: 'stage', width: W, height: H }))
  for (const code of scripts) {
    const src = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    sources.push(src)
    // The script element reports the line of an error, the import gives what the scene exports.
    await new Promise(done => document.head.append(Object.assign(document.createElement('script'), { type: 'module', src, onload: done, onerror: done })))
    if (fault) throw fault
    made = { ...made, ...await import(src) }
  }
  const ready = part('READY')
  await (typeof ready === 'function' ? ready() : ready)
  if (fault) throw fault
  if (typeof part('render') !== 'function' && typeof part('SOUND') !== 'function') throw { message: 'The scene has no window.render(t).', line: 0 }
  const clips = Array.isArray(part('CLIPS')) ? part('CLIPS').slice(0, 50).map(c => ({ name: String(c?.name), from: Number(c?.from) || 0, to: Number(c?.to) || 0, at: Number(c?.at) || 0, volume: Number(c?.volume ?? 1) })) : []
  return { duration: Number(part('DUR')) || 0, clips, sound: typeof part('SOUND') === 'function', svg: stage() instanceof SVGElement }
}
// Everything written on a canvas is noted down with its place, size and colour, so that it can be checked.
let texts = []
for (const kind of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) for (const k of kind ? ['fillText', 'strokeText'] : []) {
  const own = kind.prototype[k]
  kind.prototype[k] = function (text, x, y, max) {
    if (texts.length < 400 && String(text).trim()) {
      const m = this.measureText(text), at = this.getTransform(), size = parseFloat(/([\d.]+)px/.exec(this.font)?.[1]) || 10, f = max && m.width > max ? max / m.width : 1
      const pts = [[-m.actualBoundingBoxLeft * f, -m.actualBoundingBoxAscent], [m.actualBoundingBoxRight * f, -m.actualBoundingBoxAscent], [m.actualBoundingBoxRight * f, m.actualBoundingBoxDescent], [-m.actualBoundingBoxLeft * f, m.actualBoundingBoxDescent]].map(([a, b]) => at.transformPoint({ x: x + a, y: y + b }))
      const xs = pts.map(p => p.x), ys = pts.map(p => p.y), color = k === 'fillText' ? this.fillStyle : this.strokeStyle
      texts.push({ text: String(text), x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), size: size * Math.hypot(at.a, at.b), alpha: this.globalAlpha, color: typeof color === 'string' ? color : '' })
    }
    return max === undefined ? own.call(this, text, x, y) : own.call(this, text, x, y, max)
  }
}
const written = () => {
  const s = stage()
  if (!(s instanceof SVGElement)) return texts
  return [...s.querySelectorAll('text')].slice(0, 400).filter(n => n.textContent.trim()).map(n => {
    const b = n.getBoundingClientRect(), c = getComputedStyle(n), m = n.getScreenCTM()
    let alpha = 1
    for (let e = n; e && e !== document.body; e = e.parentElement) alpha *= +getComputedStyle(e).opacity
    return { text: n.textContent, x: b.x, y: b.y, w: b.width, h: b.height, size: parseFloat(c.fontSize) * Math.hypot(m.a, m.b), alpha: alpha * c.fillOpacity, color: c.fill }
  })
}
const draw = async ({ t, clips = [] }) => {
  now = t
  for (const c of window.CLIP || []) c?.close()
  window.CLIP = clips
  texts = []
  seed = 1 + Math.round(t * 1000)
  allow(8000)
  if (typeof part('render') !== 'function') throw { message: 'The scene has no window.render(t).', line: 0 }
  await part('render')(t)
  if (fault) throw fault
}
const svgText = fontCss => {
  const s = stage().cloneNode(true)
  s.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  s.setAttribute('width', W); s.setAttribute('height', H)
  if (fontCss) s.prepend(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'style'), { textContent: fontCss }))
  return new XMLSerializer().serializeToString(s)
}
const picture = async fontCss => {
  const el = stage()
  if (!(el instanceof SVGElement)) {
    if (el.width === W && el.height === H) return createImageBitmap(el)
    return createImageBitmap(el, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' })
  }
  const img = new Image(W, H)
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText(fontCss))
  await img.decode()
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H })
  c.getContext('2d').drawImage(img, 0, 0, W, H)
  return createImageBitmap(c)
}
const sound = async ({ duration, rate }) => {
  allow(20000)
  const ac = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
  await part('SOUND')(ac)
  const buffer = await ac.startRendering()
  if (fault) throw fault
  const channels = [0, 1].map(i => buffer.getChannelData(i).slice())
  return [{ channels }, channels.map(c => c.buffer)]
}
const JOBS = {
  load: async m => [await load(m)],
  frame: async m => { await draw(m); const bitmap = await picture(m.fontCss); return [{ bitmap }, [bitmap]] },
  look: async m => { await draw(m); const list = written(); if (!m.picture) return [{ texts: list }]; const bitmap = await picture(m.fontCss); return [{ texts: list, bitmap }, [bitmap]] },
  svg: async m => { await draw(m); return [{ text: svgText('') }] },
  sound
}
let line = Promise.resolve()
addEventListener('message', e => {
  if (e.source !== port || !Object.hasOwn(JOBS, e.data?.job)) return
  line = line.then(async () => {
    try { const [body, give] = await JOBS[e.data.job](e.data); send(e.data.id, body, give) } catch (err) { send(e.data.id, { error: 'line' in Object(err) && !(err instanceof Error) ? err : plain(err) }) }
  })
})
send('up')
