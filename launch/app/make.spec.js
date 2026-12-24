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
      say.sound = { duration: b.duration, start: loud(0, 0.05), middle: loud(1, 1.9) }
    } catch { say.sound = null }
  }
  return say
}, [code, options])
const near = (a, b, by = 12) => a.every((v, i) => Math.abs(v - b[i]) <= by)

test('a scene becomes an MP4 with sound: right size, length and frames, and a still becomes a PNG', async ({ page }) => {
  await start(page)
  const film = await make(page, scene('numbers'), { width: 640, height: 360, fps: 30, look: [[0.1, 0.92, 0.75], [5, 0.92, 0.75], [5, 0.02, 0.02]] })
  expect(film).toMatchObject({ error: null, type: 'video/mp4', name: 'ocade.mp4', width: 640, height: 360, poster: 'image/jpeg', frames: 0, steps: ['start', 'sound', 'pictures', 'file'] })
  expect(Math.abs(film.duration - 6)).toBeLessThan(0.1) // sound is stored in small blocks, so a file may end a little later
  expect(near(film.at[0], [244, 241, 234])).toBe(true) // the last bar has not grown yet
  expect(near(film.at[1], [31, 122, 74])).toBe(true) // now it stands
  expect(near(film.at[2], [244, 241, 234])).toBe(true)
  expect(Math.abs(film.sound.duration - 6)).toBeLessThan(0.1)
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

const SCENES = ['clean', 'product', 'numbers', 'title', 'watercolour', 'paper', 'drawing', 'space', 'map', 'social']
const look = (page, code, options = {}) => page.evaluate(async ([code, options]) => { const r = await window.maker.check(code, options); return { ok: r.ok, picture: r.picture?.size || 0, problems: r.problems } }, [code, options])
for (const half of [SCENES.slice(0, 5), SCENES.slice(5)]) test(`our own scenes pass the checks in every shape: ${half.join(', ')}`, async ({ page }, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'the size of the window does not change a scene')
  await start(page)
  for (const name of half) for (const [width, height] of [[1280, 720], [720, 720], [720, 1280]]) expect(await look(page, scene(name), { width, height }), `${name} ${width}x${height}`).toMatchObject({ ok: true, problems: [] })
})

test('the checks find what is wrong with a scene and say it so that it can be repaired', async ({ page }) => {
  await start(page)
  const say = (draw, seconds = 4) => `const c = document.getElementById('stage').getContext('2d'); let n = 0\nwindow.DUR = ${seconds}\nwindow.render = t => { c.globalAlpha = 1; c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H); c.fillStyle = '#336699'; c.fillRect(t * 50, 300, 90, 90); c.font = '60px Inter'; c.fillStyle = '#111111'; ${draw} }`
  const codes = async (code, options) => (await look(page, code, { width: 640, height: 360, ...options })).problems.map(p => p.code)
  expect(await codes(say("c.fillText('Good', 40, 100)"))).toEqual([])
  expect(await codes('window.DUR = 3; window.render = () => {}')).toEqual(['empty'])
  expect(await codes(say("c.fillStyle = '#f0f0f0'; c.fillText('Pale', 40, 100)"))).toEqual(['contrast'])
  expect(await codes(say("c.fillText('Far too long for this', 200, 100)"))).toEqual(['outside'])
  expect(await codes(say("c.fillText('One', 40, 100); c.fillText('Two', 60, 110)"))).toEqual(['overlap'])
  expect(await codes(say("c.font = '5px Inter'; c.fillText('Tiny', 40, 100)"))).toEqual(['small'])
  expect(await codes(say("if (t > 1 && t < 1.6) c.fillText('Six words that nobody can read', 40, 100, 500)"))).toEqual(['short'])
  expect(await codes(say("n += 7; c.fillRect(n * 5, 200, 80, 80)"))).toEqual(['carries'])
  expect(await codes("const c = document.getElementById('stage').getContext('2d'); window.DUR = 3; window.render = () => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#c00'; c.fillRect(0, 0, 99, 99) }")).toEqual(['still'])
  expect(await codes(say("c.fillText('Good', 40, 100)") + '\nwindow.SOUND = ac => {}')).toEqual(['silent'])
  // Counting numbers, letters that come one by one, words flying in, and a text with a shadow of itself are fine.
  expect(await codes(say("c.fillText(Math.round(t * 20) + ' km', 40, 100); c.fillText('Letter by letter'.slice(0, Math.ceil(t * 8)), 40, 340); c.fillText('Flies in', Math.max(300, 900 - t * 800), 200)"))).toEqual([])
  const bad = await look(page, say("c.fillStyle = '#f0f0f0'; c.fillText('Pale', 40, 100)"), { width: 640, height: 360 })
  expect(bad.problems[0].message).toContain('“Pale”')
  expect(bad.picture).toBeGreaterThan(1000)
})

test('a film of several scenes: right length with a soft change, sounds in their places, music under all', async ({ page }) => {
  await start(page)
  const plain = (color, hz) => `window.DUR = 2; const c = document.getElementById('stage').getContext('2d'); window.render = () => { c.fillStyle = '${color}'; c.fillRect(0, 0, W, H) }${hz ? `; window.SOUND = ac => { const o = ac.createOscillator(); o.frequency.value = ${hz}; o.connect(ac.destination); o.start() }` : ''}`
  const film = { scenes: [plain('#ff0000'), plain('#0000ff')], fade: 0.5 }
  const out = await make(page, film, { width: 320, height: 180, fps: 20, look: [[0.5, 0.5, 0.5], [1.75, 0.5, 0.5], [3, 0.5, 0.5]] })
  expect(out).toMatchObject({ error: null, width: 320 })
  expect(Math.abs(out.duration - 3.5)).toBeLessThan(0.1)
  expect(near(out.at[0], [255, 0, 0], 20)).toBe(true)
  expect(out.at[1][0]).toBeGreaterThan(70); expect(out.at[1][2]).toBeGreaterThan(70)
  expect(near(out.at[2], [0, 0, 255], 20)).toBe(true)
  const loud = await make(page, { scenes: [plain('#ff0000'), plain('#0000ff', 300)] }, { width: 320, height: 180, fps: 10 })
  expect(loud.sound.start).toBeLessThan(0.01)
  expect(loud.sound.middle).toBeLessThan(0.01) // 1 to 2 s: still the silent scene
  const music = await make(page, { scenes: [plain('#ff0000'), plain('#0000ff')], sound: 'window.SOUND = ac => { const o = ac.createOscillator(); o.connect(ac.destination); o.start() }' }, { width: 320, height: 180, fps: 10 })
  expect(music.sound.middle).toBeGreaterThan(0.3)
  const broken = await look(page, { scenes: [plain('#ff0000'), 'window.DUR = 2; window.render = t => { nothing() }'] }, { width: 320, height: 180 })
  expect(broken.problems.at(-1)).toMatchObject({ code: 'scene', scene: 1 })
})

/** A stand-in for the model: gives the answers in turn and keeps what it was asked. `film` is what the maker made of it. */
const direct = (page, how, answers, options = {}) => page.evaluate(async ([how, answers, options]) => {
  const asked = [], steps = [], ask = async ({ prompt, images }) => { asked.push({ prompt, images: images.map(i => [i.type, i.size > 500]) }); return answers[asked.length - 1] ?? '' }
  const { run, create, change } = window.maker, all = { width: 640, height: 360, ...options, ask, onStep: s => steps.push(s.step) }
  if (options.picture) { const c = new OffscreenCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 40, 30); all.data = { dog: await c.convertToBlob() }; all.brand = { name: 'Chai & Co', colors: ['#aa3300'], logo: await c.convertToBlob() } }
  const out = how === 'create' ? await create('A film about tea', all) : await change(window.last, how, all)
  window.last = out.work
  const made = out.film && options.file ? await run(out.film, all) : null
  return { ok: out.ok, notes: out.notes, error: out.error, scenes: out.film?.scenes, work: JSON.parse(JSON.stringify(out.work)), asked, steps, file: made?.file?.size, failed: made?.error }
}, [how, answers, options])
const PLAN = (n, more = {}) => 'Here it is:\n' + JSON.stringify({ title: 'Tea', style: 'title', colors: ['#112233', 'red'], libraries: ['d3', 'left-pad'], fade: false, scenes: Array.from({ length: n }, (_, i) => ({ seconds: 2, shows: 'part ' + (i + 1), text: 'Tea' })), ...more })
const block = (n, word, size = 60, color = '#111111') => '```js scene ' + n + `\nconst c = document.getElementById('stage').getContext('2d')\nwindow.DUR = 2\nwindow.render = t => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H); c.fillStyle = '#336699'; c.fillRect(t * 90, 250, 60, 60); c.fillStyle = '${color}'; c.font = '${size}px Inter'; c.fillText('${word}', 40, 100) }\n` + '```'

test('from a wish to a film: plan, code, a look, a repair of the one bad scene, and a change that touches only its scene', async ({ page }) => {
  await start(page)
  const first = await direct(page, 'create', [PLAN(2), block(1, 'Leaves') + '\n' + block(2, 'Cups', 60, '#f4f4f4'), block(2, 'Cups')], { file: true, picture: true })
  expect(first).toMatchObject({ ok: true, notes: [], error: null, failed: null })
  expect(first.file).toBeGreaterThan(1000)
  expect(first.steps).toEqual(['plan', 'code', 'look', 'repair', 'look'])
  expect(first.work.plan).toMatchObject({ style: 'title', colors: ['#112233'], libraries: ['d3'] }) // only what exists
  const [plan, code, repair] = first.asked
  expect(plan.prompt).toContain('A film about tea')
  expect(plan.prompt).not.toContain('scaleLinear') // examples come only with the libraries that were asked for
  expect(code.prompt).toContain('scaleLinear')
  expect(code.prompt).toContain('DATA["dog"] (40 by 30)')
  expect(code.prompt).toContain('Chai & Co')
  expect(repair.prompt).toContain('SCENE 2')
  expect(repair.prompt).not.toContain('SCENE 1')
  expect(repair.prompt).toContain('hard to read')
  expect(repair.images).toEqual([['image/jpeg', true]])
  const next = await direct(page, 'Write Glasses instead of Cups', [block(2, 'Glasses')])
  expect(next.ok).toBe(true)
  expect(next.asked).toHaveLength(1)
  expect(next.scenes[0]).toBe(first.scenes[0])
  expect(next.scenes[1]).toContain('Glasses')
  const turned = await direct(page, 'Glasses first, and an end card', ['{"order": [2, 1, 3]}\n' + block(3, 'The end')])
  expect(turned.scenes.map(s => /fillText\('(.*?)'/.exec(s)[1])).toEqual(['Glasses', 'Leaves', 'The end'])
})

test('after two repairs it says plainly what is missing, and a repair that makes it worse is not taken', async ({ page }) => {
  await start(page)
  const broken = '```js scene 2\nwindow.DUR = 2; window.render = t => { oops() }\n```'
  const some = await direct(page, 'create', [PLAN(2), block(1, 'Leaves') + '\n' + broken, broken, broken], { file: true })
  expect(some).toMatchObject({ ok: false, error: null })
  expect(some.asked).toHaveLength(4)
  expect(some.asked[2].prompt).toContain('oops is not defined')
  expect(some.scenes).toHaveLength(1)
  expect(some.file).toBeGreaterThan(1000)
  expect(some.notes.join(' ')).toContain('Scene 2 is missing: part 2.')
  const worse = await direct(page, 'create', [PLAN(1), block(1, 'Leaves', 60, '#f4f4f4'), broken.replace('scene 2', 'scene 1'), 'Sorry, I cannot.'])
  expect(worse.notes).toEqual(['Some text is hard to read.'])
  expect(worse.scenes[0]).toContain('Leaves')
  expect(await direct(page, 'create', ['no plan', 'no code', '', ''])).toMatchObject({ ok: false, error: { code: 'unfinished' } })
  expect((await direct(page, 'create', [PLAN(1), block(1, 'Tea')], { kind: 'image', file: true })).file).toBeGreaterThan(500)
})

// ---------- the person's own video ----------
/** A video to work on, made here: every second has its own colour and its own tone, and the left third is white. */
const SOURCE = `const c = document.getElementById('stage').getContext('2d'), COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff']
window.DUR = 5
window.render = t => { c.fillStyle = COLORS[Math.floor(t)]; c.fillRect(0, 0, W, H); c.fillStyle = '#ffffff'; c.fillRect(0, 0, W / 3, H) }
window.SOUND = ac => { const o = ac.createOscillator(), g = ac.createGain(); g.gain.setValueAtTime(0.5, 0); g.gain.setValueAtTime(0, 2); g.gain.setValueAtTime(0.5, 3); o.connect(g).connect(ac.destination); o.start() }`
const source = (page, options = {}) => page.evaluate(async ([code, options]) => { window.clip = (await window.maker.run(code, { width: 480, height: 270, fps: 10, ...options })).file; return window.clip.size }, [SOURCE, options])
const edit = (page, code, options) => page.evaluate(async ([code, options]) => {
  const { file, error } = await window.maker.run(code, { ...options, clips: { trip: window.clip } })
  if (error) return { error }
  const v = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(file) })
  await new Promise(ok => { v.onloadeddata = ok })
  const out = { error, width: v.videoWidth, height: v.videoHeight, duration: v.duration, at: [], loud: [] }
  for (const [t, x, y] of options.look) {
    await new Promise(ok => { v.onseeked = () => setTimeout(ok, 150); v.currentTime = t })
    const g = new OffscreenCanvas(v.videoWidth, v.videoHeight).getContext('2d')
    g.drawImage(v, 0, 0)
    out.at.push([...g.getImageData(Math.round(x * v.videoWidth), Math.round(y * v.videoHeight), 1, 1).data].slice(0, 3).map(n => (n > 200 ? 1 : n < 60 ? 0 : 0.5)))
  }
  const d = (await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await file.arrayBuffer())).getChannelData(0)
  for (const [a, b] of options.hear || []) { let s = 0; for (let i = a * 48000; i < b * 48000; i++) s += d[Math.round(i)] ** 2; out.loud.push(Math.sqrt(s / ((b - a) * 48000)) > 0.1) }
  return out
}, [code, options])

test('own video: two parts are cut out and joined, cropped for a phone, with a title and the sound of each part', async ({ page }) => {
  await start(page)
  for (const format of ['mp4', 'webm']) {
    expect(await source(page, { format })).toBeGreaterThan(1000)
    const film = await edit(page, `import { cover, caption } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
window.CLIPS = [{ name: 'trip', from: 1, to: 2.5, at: 0 }, { name: 'trip', from: 3.5, to: 4.5, at: 1.5 }]
window.DUR = 2.5
window.render = t => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); for (const c of CLIP) cover(ctx, c, { w: W, h: H, focus: [0.8, 0.5] }); caption(ctx, 'Our trip') }`,
    { width: 270, height: 480, fps: 20, look: [[0.5, 0.05, 0.1], [1.3, 0.05, 0.1], [1.8, 0.95, 0.1], [2.3, 0.95, 0.1]], hear: [[0.2, 0.9], [1.1, 1.45], [1.6, 2.4]] })
    expect(film).toMatchObject({ error: null, width: 270, height: 480, at: [[0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1]], loud: [true, false, true] })
    expect(Math.abs(film.duration - 2.5)).toBeLessThan(0.1)
  }
})

test('own video: wrong parts and files that are no video are explained; the model sees moments of the clip and what it may do', async ({ page }) => {
  await start(page)
  await source(page)
  const scene = clips => `window.CLIPS = ${clips}; window.DUR = 2; window.render = t => {}`
  expect((await edit(page, scene("[{ name: 'trip', from: 8, to: 9 }]"), { look: [] })).error.message).toContain('it is 5.0 seconds long')
  expect((await edit(page, scene("[{ name: 'beach', from: 0, to: 1 }]"), { look: [] })).error.message).toContain('no clip called')
  const wrong = await page.evaluate(async () => (await window.maker.run('window.render = () => {}', { kind: 'image', clips: { notes: new File(['hello'], 'notes.mp4') } })).error)
  expect(wrong).toMatchObject({ code: 'clip' })
  const out = await page.evaluate(async answers => {
    const asked = [], ask = async ({ prompt, images }) => { asked.push({ prompt, images: images.map(i => i.name) }); return answers[asked.length - 1] }
    const out = await window.maker.create('Cut the middle', { ask, width: 270, height: 480, clips: { 'my trip': window.clip } })
    return { ok: out.ok, notes: out.notes, error: out.error, asked }
  }, [JSON.stringify({ style: 'social', scenes: [{ seconds: 2, shows: 'the middle', text: '' }] }), "```js scene 1\nimport { cover } from 'kit'\nconst ctx = document.getElementById('stage').getContext('2d')\nwindow.CLIPS = [{ name: 'my trip', from: 1, to: 3, at: 0 }]\nwindow.DUR = 2\nwindow.render = t => cover(ctx, CLIP[0], { w: W, h: H, focus: [0.2, 0.5] })\n```"])
  expect(out).toMatchObject({ ok: true, notes: [], error: null })
  expect(out.asked[0].images).toEqual(['my-trip.jpg'])
  expect(out.asked[1].prompt).toContain('"my trip" (480 by 270, 5.0 s, with sound)')
})

test('where no file can be written a film still plays in the page, stops, and the words are Hindi in Hindi', async ({ page }) => {
  await start(page)
  const out = await page.evaluate(async code => {
    document.documentElement.lang = 'hi'
    const canvas = document.createElement('canvas'), film = await window.maker.play(code, { canvas, width: 320, height: 180 }), dot = () => canvas.getContext('2d').getImageData(290, 135, 1, 1).data.join()
    const before = dot(), end = film.start(2), began = performance.now()
    await new Promise(r => setTimeout(r, 800))
    const later = dot()
    film.stop()
    await end
    const ms = performance.now() - began
    film.close()
    // A browser without an encoder says so.
    const own = window.VideoEncoder
    window.VideoEncoder = undefined
    const none = await window.maker.run(code, { width: 320, height: 180 })
    window.VideoEncoder = own
    return { before, later, ms, frames: document.querySelectorAll('.make-frame').length, none: none.error }
  }, scene('numbers'))
  expect(out.before).not.toBe(out.later)
  expect(out.ms).toBeLessThan(1500)
  expect(out.frames).toBe(0)
  expect(out.none.code).toBe('browser')
  expect(out.none.message).toContain('यहीं चलाएँ')
})
