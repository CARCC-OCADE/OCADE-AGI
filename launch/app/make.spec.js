// The maker (app/make): hand-written scenes run in the closed frame and become real files. The files are opened again with
// the browser's own video and sound decoder, not with the library that wrote them.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockBackend } from './mock.js'
import { SHELF, TOOLS } from './make/shelf.js'

const scene = name => readFileSync(new URL(`./make/scenes/${name}.js`, import.meta.url), 'utf8')
async function start(page) {
  await mockBackend(page)
  await page.goto('/app#/online')
  await expect(page.locator('#chat-view')).toBeVisible()
  await load(page)
}
async function load(page) {
  await page.evaluate(async () => { window.maker = await import('/app-make.js?v=' + new URL(document.querySelector('script[src*="/app.js"]').src).searchParams.get('v')) })
}
/** Runs a scene and says what came out, with the file opened again. */
const make = (page, code, options = {}) => page.evaluate(async ([code, options]) => {
  const steps = [], began = performance.now()
  const out = await window.maker.run(code, { ...options, onProgress: p => steps.push(p.step) })
  const say = { error: out.error, note: out.note, ms: performance.now() - began, steps: [...new Set(steps)], frames: document.querySelectorAll('.make-frame').length }
  if (!out.file) return say
  window.made = out
  Object.assign(say, { name: out.file.name, type: out.file.type, size: out.file.size, poster: out.poster?.type })
  const colors = source => { const c = new OffscreenCanvas(source.videoWidth || source.width, source.videoHeight || source.height), g = c.getContext('2d'); g.drawImage(source, 0, 0); return (x, y) => [...g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data].slice(0, 3) }
  if (out.file.type.startsWith('image/png')) { const b = await createImageBitmap(out.file); Object.assign(say, { width: b.width, height: b.height, at: (options.look || []).map(p => colors(b)(...p)) }) }
  if (out.file.type.startsWith('video/')) {
    const v = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(out.file) })
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(Error('the video does not open: ' + v.error.message)) })
    Object.assign(say, { width: v.videoWidth, height: v.videoHeight, duration: v.duration, at: [] })
    for (const [t, x, y] of options.look || []) { await new Promise(ok => { v.onseeked = () => setTimeout(ok, 150); v.currentTime = t }); say.at.push(colors(v)(x, y)) }
    try {
      const b = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await out.file.arrayBuffer()), d = b.getChannelData(0), loud = (from, to) => { let s = 0; const a = Math.round(from * 48000), z = Math.round(to * 48000); for (let i = a; i < z; i++) s += d[i] ** 2; return Math.sqrt(s / (z - a)) }
      say.sound = { duration: b.duration, start: loud(0, 0.05), middle: loud(1, 2) }
    } catch { say.sound = null }
  }
  return say
}, [code, options])
const near = (a, b, by = 12) => a.every((v, i) => Math.abs(v - b[i]) <= by)

test('a scene becomes an MP4 with sound: right size, length and frames, and a still becomes a PNG', async ({ page }) => {
  await start(page)
  const film = await make(page, scene('numbers'), { width: 640, height: 360, fps: 30, look: [[0.1, 0.92, 0.75], [5, 0.92, 0.75], [5, 0.02, 0.02]] })
  expect(film).toMatchObject({ error: null, type: 'video/mp4', name: 'ocade.mp4', width: 640, height: 360, poster: 'image/jpeg', frames: 0, steps: ['start', 'sound', 'pictures', 'file'] })
  expect(film.duration).toBeCloseTo(6, 1)
  expect(near(film.at[0], [244, 241, 234])).toBe(true) // the last bar has not grown yet
  expect(near(film.at[1], [31, 122, 74])).toBe(true) // now it stands
  expect(near(film.at[2], [244, 241, 234])).toBe(true)
  expect(film.sound.duration).toBeCloseTo(6, 1)
  expect(film.sound.start).toBeLessThan(0.02)
  expect(film.sound.middle).toBeGreaterThan(0.05)
  const still = await make(page, scene('numbers'), { kind: 'image', t: 5, width: 1080, height: 1920, look: [[0.02, 0.02], [0.85, 0.85]] })
  expect(still).toMatchObject({ error: null, type: 'image/png', width: 1080, height: 1920 })
  expect(still.at).toEqual([[244, 241, 234], [31, 122, 74]])
})

test('drawings are saved as SVG that carries nothing that runs, and as PNG', async ({ page }) => {
  await start(page)
  const code = `const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.id = 'stage'; s.setAttribute('viewBox', '0 0 100 100'); document.body.replaceChildren(s)
window.render = () => { s.innerHTML = '<rect width="100" height="100" fill="#ff0000"/><text x="10" y="50" font-family="Inter">Hi</text><script>1</script><a href="https://x.test/"><circle onclick="x()" r="5" style="fill:url(https://x.test/)"/></a><foreignObject/>' }`
  expect(await make(page, code, { kind: 'svg', width: 300, height: 300 })).toMatchObject({ error: null, type: 'image/svg+xml' })
  const text = await page.evaluate(() => window.made.file.text())
  expect(text).toContain('<rect')
  expect(text).not.toMatch(/script|onclick|x\.test|foreignObject/)
  expect(await make(page, code, { kind: 'image', width: 300, height: 300, look: [[0.9, 0.9]] })).toMatchObject({ error: null, width: 300, at: [[255, 0, 0]] })
  expect((await make(page, scene('numbers'), { kind: 'svg' })).error.code).toBe('pixels')
})

test('the frame is closed: no network, storage, page or devices; chance and clock are the same every time', async ({ page }) => {
  await start(page)
  const reached = []
  // The browser names what its policy refused before sending; anything else went out.
  page.on('requestfinished', r => /x\.test|probe/.test(r.url()) && reached.push(r.url()))
  page.on('requestfailed', r => /x\.test|probe/.test(r.url()) && r.failure().errorText !== 'csp' && reached.push(r.url() + ' ' + r.failure().errorText))
  const code = `const got = {}
const attempt = async (name, fn) => { try { await fn(); got[name] = 'open' } catch { got[name] = 'shut' } }
await attempt('fetch', () => fetch('https://x.test/probe')); await attempt('own site', () => fetch('/app?probe'))
await attempt('storage', () => localStorage.length); await attempt('database', () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = no }))
await attempt('page', () => parent.document.title); await attempt('cookie', () => document.cookie)
await attempt('peer', () => new RTCPeerConnection()); await attempt('eval', () => new Function('1')()); await attempt('image', () => new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = no; i.src = 'https://x.test/probe.png' }))
await attempt('worker', () => new Promise((ok, no) => { const w = new WebSocket('wss://x.test/probe'); w.onopen = ok; w.onerror = no }))
window.render = () => { throw new Error(JSON.stringify([got, Math.random(), Date.now()])) }`
  const first = await make(page, code, { kind: 'image' }), again = await make(page, code, { kind: 'image' })
  const [got] = JSON.parse(first.error.message)
  expect(Object.entries(got).filter(([, v]) => v !== 'shut')).toEqual([])
  expect(again.error.message).toBe(first.error.message)
  expect(reached).toEqual([])
})

test('mistakes come back in words with their line; nothing hangs', async ({ page }) => {
  await start(page)
  const error = async (code, options) => (await make(page, code, { kind: 'image', ...options })).error
  expect(await error('')).toMatchObject({ code: 'empty' })
  expect(await error('const a = 1\nwindow.render = t => {\n  a a\n}')).toMatchObject({ code: 'syntax', line: 3 })
  expect(await error('window.render = t => {\n  const ctx = null\n  ctx.fill()\n}')).toMatchObject({ code: 'scene', line: 3 })
  expect(await error('const a = 1')).toMatchObject({ code: 'scene', message: 'The scene has no window.render(t).' })
  expect(await error("import x from 'left-pad'\nwindow.render = () => {}")).toMatchObject({ code: 'library' })
  expect(await error('window.render = t => {}', { kind: 'video' })).toMatchObject({ code: 'scene' })
  expect(await error('window.DUR = 9999; window.render = t => {}', { kind: 'video' })).toMatchObject({ code: 'long' })
  expect(await error('window.render = t => {}', { width: 9000, height: 9000 })).toMatchObject({ code: 'large' })
  const loop = await make(page, 'window.render = t => { let i = 0; while (true) i++ }', { kind: 'image' })
  expect(loop.error.message).toContain('did not end')
  expect(loop.ms).toBeLessThan(12000)
  expect(loop.frames).toBe(0)
})

test('Stop ends the work at once, in the middle of a film and of a frame that never answers', async ({ page }) => {
  await start(page)
  for (const code of [scene('numbers').replace('DUR = 6', 'DUR = 60'), 'window.DUR = 5; window.render = () => new Promise(() => {})']) {
    const out = await page.evaluate(async code => {
      const stop = new AbortController(), work = window.maker.run(code, { signal: stop.signal, width: 640, height: 360 })
      await new Promise(r => setTimeout(r, 1500))
      const began = performance.now()
      stop.abort()
      const { error, file } = await work
      return { code: error.code, file, ms: performance.now() - began, frames: document.querySelectorAll('.make-frame').length }
    }, code)
    expect(out).toMatchObject({ code: 'stopped', file: null, frames: 0 })
    expect(out.ms).toBeLessThan(100)
  }
})

test('without internet a film is still made, once the parts were used before', async ({ page, context }) => {
  // Without the stand-in backend: it would turn the browser's cache off.
  await page.goto('/app')
  await load(page)
  expect((await make(page, scene('numbers'), { kind: 'image' })).error).toBe(null)
  await context.setOffline(true)
  expect(await make(page, scene('numbers'), { width: 320, height: 180, fps: 10 })).toMatchObject({ error: null, type: 'video/mp4' })
})

test('code that cannot be interrupted from inside does not hold the app: Stop still ends it', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'only Chromium runs a closed frame in its own process')
  await start(page)
  const out = await page.evaluate(async () => {
    const stop = new AbortController(), work = window.maker.run("window.render = () => /^(a+)+$/.test('a'.repeat(60) + 'b')", { kind: 'image', signal: stop.signal })
    let worst = 0, last = performance.now()
    const beat = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now }, 10)
    await new Promise(r => setTimeout(r, 2500))
    const began = performance.now()
    stop.abort()
    const { error } = await work
    clearInterval(beat)
    return { code: error.code, ms: performance.now() - began, worst }
  })
  expect(out.code).toBe('stopped')
  expect(out.ms).toBeLessThan(100)
  expect(out.worst).toBeLessThan(600)
})

test('the shelf: every library is the pinned one, its example draws a real picture, and a changed file is not run', async ({ page }) => {
  const packages = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dependencies
  for (const l of [...SHELF, ...TOOLS]) if (l.version !== 'own') expect(packages[l.packages?.[0] || l.name.split('/')[0]], l.name).toBe(l.version)
  await start(page)
  for (const l of SHELF) {
    const out = await page.evaluate(async code => {
      const { file, error } = await window.maker.run(code, { kind: 'image', t: 2, width: 320, height: 180 })
      if (error) return { error }
      const b = await createImageBitmap(file), g = new OffscreenCanvas(320, 180).getContext('2d')
      g.drawImage(b, 0, 0)
      return { error, colors: new Set(new Uint32Array(g.getImageData(0, 0, 320, 180).data.buffer)).size }
    }, l.example)
    expect(out.error, l.name).toBe(null)
    expect(out.colors, l.name).toBeGreaterThan(3)
  }
  const brief = await page.evaluate(() => [window.maker.catalogue(), window.maker.howTo(['d3', 'nothing'])])
  expect(brief[0].split('\n')).toHaveLength(SHELF.length)
  expect(brief[0].length).toBeLessThan(1200)
  expect(brief[1]).toContain("from 'd3'")
  expect(brief[1]).not.toContain("from 'three'")
})

test('a library that is not exactly the built one is refused', async ({ page }) => {
  await start(page)
  await page.route('**/app-lib/noise.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'export const createNoise3D = () => () => 0' }))
  expect((await make(page, SHELF.find(l => l.name === 'noise').example, { kind: 'image' })).error.code).toBe('offline')
})

test('Open-source thanks lists every library with its licence and text', async ({ page }) => {
  await page.goto('/open-source')
  for (const l of [...SHELF, ...TOOLS]) if (l.version !== 'own') await expect(page.locator('tbody tr', { hasText: `${l.name} ${l.version}` }).first()).toContainText(l.licence)
  await page.locator('summary', { hasText: 'mediabunny' }).click()
  await expect(page.locator('details[open]')).toContainText('Mozilla Public License')
})
