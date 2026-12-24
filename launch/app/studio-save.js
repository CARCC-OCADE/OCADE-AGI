// Image Studio's safety net: the open picture is kept on this device (IndexedDB) after every step, and the last few
// pictures stay when another one is opened. Only layers that changed are packed again, and they are read from the
// history, whose canvases no longer change, so a save never catches half a brush stroke.
import { serialize, flat } from './studio-doc.js'

const KEEP = 5 // earlier pictures
const RUSH = 16e6 // pixels that can still be packed while the page closes

let db = null
const open = () => (db ??= new Promise((resolve, reject) => {
  const req = indexedDB.open('ocade-studio', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('docs')
  req.onerror = () => { db = null; reject(req.error) }
  req.onsuccess = () => {
    req.result.onclose = () => { db = null }
    req.result.onversionchange = () => { req.result.close(); db = null }
    resolve(req.result)
  }
}))
async function store(mode, fn) {
  const base = await open()
  return new Promise((resolve, reject) => {
    const t = base.transaction('docs', mode)
    const r = fn(t.objectStore('docs'))
    t.oncomplete = () => resolve(r?.result)
    t.onerror = t.onabort = () => reject(t.error)
  })
}

const packed = new WeakMap() // canvas: its PNG bytes
async function pack(c) {
  let bytes = packed.get(c)
  if (!bytes) {
    const blob = await new Promise(r => c.toBlob(r, 'image/png'))
    if (!blob) throw new Error('This picture could not be packed.')
    packed.set(c, bytes = await blob.arrayBuffer())
  }
  return bytes
}
function packNow(c) {
  let bytes = packed.get(c)
  if (!bytes) {
    const text = atob(c.toDataURL('image/png').split(',')[1])
    bytes = Uint8Array.from(text, x => x.charCodeAt(0)).buffer
    packed.set(c, bytes)
  }
  return bytes
}
const canvases = doc => doc.layers.flatMap(l => [l.kind ? null : l.canvas, l.mask, l.far?.canvas?.c, l.far?.mask?.c]).filter(Boolean)
const unpacked = doc => canvases(doc).filter(c => !packed.has(c)).reduce((n, c) => n + c.width * c.height, 0)

let latest = null // () => the state to keep, while there is something not yet kept
let timer = 0
let running = null
let base = null // the open connection, for the moment the page closes
let tell = () => {}

async function save() {
  clearTimeout(timer)
  if (running) await running
  if (!latest) return
  running = (async () => {
    const get = latest
    const state = get()
    try {
      const data = await serialize(state, pack)
      base = await open()
      await store('readwrite', s => s.put(data, 'current'))
      if (latest === get && get() === state) latest = null
      tell(latest ? 'saving' : 'saved')
    } catch {
      latest = null
      tell('failed')
    }
  })()
  await running
  running = null
  if (latest) await save()
}
/** Something changed: `state()` gives the newest finished step. */
export function touch(state, report) {
  tell = report
  latest = state
  tell('saving')
  clearTimeout(timer)
  timer = setTimeout(save, 300)
}
addEventListener('visibilitychange', () => { if (document.hidden && latest) save() })
addEventListener('pagehide', () => {
  if (!latest || !base) return
  const state = latest()
  if (unpacked(state) > RUSH) return
  // Nothing in here waits for more than a microtask, and those still run before the page goes.
  serialize(state, packNow).then(data => {
    const t = base.transaction('docs', 'readwrite')
    t.objectStore('docs').put(data, 'current')
    t.commit?.()
  }).catch(() => {})
})
addEventListener('beforeunload', e => { if (latest && (!base || unpacked(latest()) > RUSH)) e.preventDefault() })

/** The picture kept from last time, or null. */
export async function load() {
  await save()
  base = await open()
  return store('readonly', s => s.get('current'))
}
/** Keeps a picture that is about to be replaced, with a small preview. */
export async function archive(state, name) {
  const pic = flat(state)
  const k = Math.min(1, 160 / Math.max(pic.width, pic.height))
  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.round(pic.width * k)); small.height = Math.max(1, Math.round(pic.height * k))
  small.getContext('2d').drawImage(pic, 0, 0, small.width, small.height)
  const data = await serialize(state, pack)
  await store('readwrite', s => s.put({ ...data, title: name, at: Date.now(), preview: small.toDataURL('image/jpeg', 0.7) }, 'past-' + Date.now()))
  const keys = (await store('readonly', s => s.getAllKeys())).filter(k => String(k).startsWith('past-')).sort()
  if (keys.length > KEEP) await store('readwrite', s => { for (const k of keys.slice(0, -KEEP)) s.delete(k) })
}
/** The earlier pictures, newest first. */
export async function past() {
  const keys = (await store('readonly', s => s.getAllKeys())).filter(k => String(k).startsWith('past-')).sort().reverse()
  return Promise.all(keys.map(k => store('readonly', s => s.get(k))))
}
