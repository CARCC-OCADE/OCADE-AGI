// The phone, its Chrome and the web app, for more.test.mjs. See emulator.test.mjs for the rules it follows.
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

export const API = 54621, WEB = 4178, APP = 'in.ocade.bubble', PROBE = 'in.ocade.probe', SERVICE = `${APP}/${APP}.OcadeService`
const LAUNCH = fileURLToPath(new URL('../../launch/', import.meta.url))
const WebSocket = createRequire(LAUNCH + 'package.json')('ws')
const ADB = process.env.ADB || 'adb', SLOW = Number(process.env.SLOW || 1)
const OUT = process.env.OUT || fileURLToPath(new URL('out', import.meta.url))
mkdirSync(OUT, { recursive: true })

const run = promisify(execFile)
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const adb = async (...args) => (await run(ADB, args, { maxBuffer: 1e8, timeout: 180000 * SLOW })).stdout
export const sh = async command => (await adb('shell', command)).trim()
/** Never fails: for clean-up and for commands only some Android versions know. */
export const tryTo = command => sh(command).catch(e => String(e.message))
export const until = async (check, what, ms = 60000) => {
  let last
  for (const end = Date.now() + ms * SLOW; Date.now() < end; await sleep(150)) {
    try { const value = await check(); if (value) return value } catch (error) { last = error }
  }
  await shot('waited-' + what.replace(/\W+/g, '-')).catch(() => {})
  throw new Error('waited in vain: ' + what, { cause: last })
}
export async function shot(name) {
  const { stdout } = await run(ADB, ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 1e8, timeout: 60000 })
  writeFileSync(`${OUT}/${name}.png`, stdout)
}
export const save = (name, text) => writeFileSync(`${OUT}/${name}`, text)
/** A line in notes.txt, uploaded with the pictures. */
export const note = (what, value) => { const line = `${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`; console.log('NOTE ' + line); appendFileSync(OUT + '/notes.txt', line + '\n') }

// ---------- the phone ----------
const plain = text => text.replace(/&(quot|apos|lt|gt|amp);/g, (_, e) => ({ quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' })[e])
export async function dump() {
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
  if (!xml.includes('<node ')) throw new Error(xml.slice(0, 200))
  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const n = Object.fromEntries([...node.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], plain(m[2])]))
    n.box = n.bounds.match(/-?\d+/g).map(Number)
    n.label = n['content-desc'] || n.text
    return n
  })
}
/** Android 14 ends the app once more a moment after `pm clear` has answered, together with a screen opened right then. */
export const clear = async app => { if (!/Success/.test(await sh(`pm clear ${app}`))) throw new Error('pm clear ' + app); await sleep(2000) }
export const words = nodes => nodes.map(n => n.label).filter(Boolean).join('\n')
export const tapAt = ([x1, y1, x2, y2]) => sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`)
/** Presses the first thing on screen whose words match; scrolls down for it when it must. */
export async function press(label, { scroll = 0 } = {}) {
  for (let i = 0; ; i++) {
    const node = await until(async () => (await dump()).find(n => label.test(n.label) && n.box[3] > n.box[1]), 'the button ' + label, i < scroll ? 3000 : 20000).catch(e => { if (i < scroll) return null; throw e })
    if (node) { await tapAt(node.box); return node }
    await scrollBy(.75, .4)
  }
}
/** The size of the screen as it is turned now. */
export async function size() {
  const [w, h] = /(\d+)x(\d+)\s*$/.exec(await sh('wm size')).slice(1).map(Number)
  const turned = /mCurrentRotation=(?:ROTATION_)?(\d+)/.exec(await sh('dumpsys window displays'))?.[1] || '0'
  return ['1', '3', '90', '270'].includes(turned) ? [h, w] : [w, h]
}
export async function scrollBy(from, to) {
  const [w, h] = await size()
  await sh(`input swipe ${w >> 1} ${Math.round(h * from)} ${w >> 1} ${Math.round(h * to)} 300`)
  await sleep(400)
}
export const turn = async rotation => { await sh(`settings put system accelerometer_rotation 0; settings put system user_rotation ${rotation}`); await sleep(1500) }
export const font = async scale => { await sh(`settings put system font_scale ${scale}`); await sleep(1500) }
export const night = async on => { await tryTo(`cmd uimode night ${on ? 'yes' : 'no'}`); await sleep(1000) }
export const resumed = async () => /(?:topR|mR)esumedActivity[=:].*? (\S+\/\S+)/.exec(await sh('dumpsys activity activities'))?.[1] || ''
export const sdk = async () => Number(await sh('getprop ro.build.version.sdk'))
export async function accessibility(on) {
  await sh(on ? `settings put secure enabled_accessibility_services ${SERVICE}; settings put secure accessibility_enabled 1` : 'settings delete secure enabled_accessibility_services; settings put secure accessibility_enabled 0')
}
export const serving = async () => /ServiceRecord\{.*OcadeService/.test(await sh(`dumpsys activity services ${APP}`))
export const token = async () => /name="token">([^<]+)/.exec(await sh(`run-as ${APP} cat shared_prefs/ocade.xml 2>/dev/null || true`))?.[1] || ''
export async function bubble() {
  const window = (await sh('dumpsys window windows')).split(/\n\s*Window #\d+ /).find(w => w.includes(APP) && /ty=(ACCESSIBILITY_OVERLAY|2032)\b/.test(w))
  const frame = window && /(?:\bframe|mFrame)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(window)
  const box = frame?.slice(1).map(Number)
  return box && box[2] > box[0] && box[3] > box[1] ? box : null // 0x0 until Android has drawn it
}
/** The phone reaches this computer by these two ports; without them it has no internet, as far as OCADE can tell. */
export const online = async on => { for (const port of [API, WEB]) await adb('reverse', ...(on ? [`tcp:${port}`, `tcp:${port}`] : ['--remove', `tcp:${port}`])).catch(e => { if (on) throw e }) }
export async function booted() {
  await adb('wait-for-device')
  await until(async () => (await sh('getprop sys.boot_completed')) === '1' && (await sh('pm path android')).startsWith('package:'), 'the phone to start', 300000)
  await online(true)
  await until(async () => { await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard'); return !/keyguard/i.test(await resumed()) && await resumed() }, 'the home screen after the start', 120000)
}
/** Lines OCADE and the test app write to the log, with the moment each one reached this computer. */
export const lines = []
let logger
export function listen() {
  logger?.kill()
  logger = spawn(ADB, ['logcat', '-v', 'raw', '-T', '1', '-s', 'OcadeService:I', 'Probe:I'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let rest = ''
  logger.stdout.setEncoding('utf8').on('data', chunk => {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop()
    for (const text of parts) lines.push({ at: Date.now(), text })
  })
}
export const deaf = () => logger?.kill()

// ---------- the web app ----------
/** The built website on this computer, talking to the local server instead of OCADE's. */
export async function website() {
  const worker = (await import(pathToFileURL(LAUNCH + 'dist/worker.mjs'))).default
  const LIVE = 'sazhgaisyhkdbrooycdv.supabase.co', here = `http://127.0.0.1:${WEB}`
  const server = createServer(async (req, res) => {
    const r = await worker.fetch(new Request(here + req.url, { method: req.method, headers: { accept: req.headers.accept || '*/*' } }), { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local-test' })
    const local = text => text.replaceAll('https://' + LIVE, `http://127.0.0.1:${API}`).replaceAll('wss://' + LIVE, `ws://127.0.0.1:${API}`)
    const headers = Object.fromEntries([...r.headers].map(([k, v]) => [k, local(v)]))
    const body = Buffer.from(await r.arrayBuffer())
    res.writeHead(r.status, headers)
    res.end(/text|javascript|json/.test(headers['content-type'] || '') ? local(body.toString()) : body)
  })
  await new Promise(r => server.listen(WEB, '127.0.0.1', r))
  return server
}
/** Chrome without its own welcome pages, which need a person and a Google account. */
export async function chrome() {
  await sh(`echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line`)
  await tryTo('am set-debug-app --persistent com.android.chrome')
  await tryTo('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS')
  return /versionName=(\S+)/.exec(await sh('dumpsys package com.android.chrome'))?.[1] || ''
}
/** The open page of the web app, spoken to over Chrome's own debugging channel. */
export async function page() {
  await adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote')
  const found = await until(async () => (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find(t => t.type === 'page' && t.url.includes(`:${WEB}/`)), 'the web app in Chrome')
  const ws = new WebSocket(found.webSocketDebuggerUrl)
  await new Promise((yes, no) => ws.once('open', yes).once('error', no))
  let id = 0
  const waiting = new Map()
  ws.on('message', data => { const m = JSON.parse(data); waiting.get(m.id)?.(m) })
  ws.on('close', () => { for (const done of waiting.values()) done({ error: { message: 'the page closed' } }) })
  const send = (method, params = {}) => new Promise((yes, no) => {
    const n = ++id
    const timer = setTimeout(() => no(new Error(method + ' got no answer')), 30000)
    waiting.set(n, m => { clearTimeout(timer); waiting.delete(n); m.error ? no(new Error(m.error.message)) : yes(m.result) })
    ws.send(JSON.stringify({ id: n, method, params }))
  })
  /** Runs a function in the page. */
  const evaluate = async (fn, arg) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg) ?? ''})`, awaitPromise: true, returnByValue: true, userGesture: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }
  const visible = (selector, ms) => until(() => evaluate(s => { const n = document.querySelector(s); return Boolean(n && n.getClientRects().length) }, selector), selector + ' on the page', ms)
  return { send, evaluate, visible, url: found.url, close: () => ws.close() }
}
