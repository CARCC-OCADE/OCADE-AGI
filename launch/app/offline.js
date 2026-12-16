// Offline chat: the LFM2.5-VL model lives once per browser in OPFS (shared by every OCADE account
// signed in here) and runs in this tab through wllama (llama.cpp in WebAssembly, WebGPU when faster).
// Model files are versioned apart from the website, so site updates never download them again.
// The engine is its own file (/app-engine.js, same version as this script), fetched only when offline chat
// starts, so the app itself opens without its 100 KB.
const engineModule = () => import(new URL('/app-engine.js' + new URL(import.meta.url).search, location.origin).href)

const MODEL = 'lfm25-vl-450m-q5'
// Ed25519 key that signed the offline manifest; the matching private key is not kept anywhere.
const PUBLIC_KEY = 'MCowBQYDK2VwAyEAlnlgYhRCZftnJ2I+t72ny0Z5VYV6k3el1W76ubfgrEM='
const READY_KEY = 'ocade.offline.ready'
const ENGINE_KEY = 'ocade.offline.engine'
export const metrics = (globalThis.__ocadeMetrics = {})

const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0))

/** Fetches the manifest and checks its signature; browsers without Ed25519 rely on HTTPS and the range hashes. */
async function manifest() {
  const r = await fetch('/offline/manifest', { cache: 'no-store' })
  if (!r.ok) throw new Error('manifest unavailable')
  const { body, signature } = await r.json()
  let key
  try {
    key = await crypto.subtle.importKey('spki', bytes(PUBLIC_KEY), { name: 'Ed25519' }, false, ['verify'])
  } catch {
    key = null
  }
  if (key && !(await crypto.subtle.verify({ name: 'Ed25519' }, key, bytes(signature), new TextEncoder().encode(body))))
    throw new Error('manifest signature is invalid')
  return JSON.parse(body)
}

async function modelDir(create = false) {
  const root = await navigator.storage.getDirectory()
  const models = await root.getDirectoryHandle('ocade-models', { create })
  return models.getDirectoryHandle(MODEL, { create })
}

/** The installed model's files, or null when missing, incomplete or evicted by the browser. */
export async function installedFiles() {
  const ready = JSON.parse(localStorage.getItem(READY_KEY) || 'null')
  if (!ready || !navigator.storage?.getDirectory) return null
  try {
    const dir = await modelDir()
    const files = await Promise.all(ready.files.map(async f => (await dir.getFileHandle(f.name)).getFile()))
    return files.every((file, i) => file.size === ready.files[i].size) ? files : null
  } catch {
    return null
  }
}

/** What stops this browser from running offline chat, or '' when nothing does. */
export async function unsupportedReason() {
  if (!navigator.storage?.getDirectory) return 'This browser cannot store the offline model. Use a recent Chrome, Edge, Safari or Firefox.'
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return 'This browser cannot run the offline model.'
  if ((navigator.deviceMemory ?? 4) < 2) return 'This device has too little memory for the offline model.'
  const { quota = 0, usage = 0 } = (await navigator.storage.estimate?.()) ?? {}
  if (quota && quota - usage < 420e6) return 'Not enough free storage on this device for the offline model. Free some space and try again.'
  return ''
}

/** Downloads (or resumes) the model into OPFS. `token` is the signed-in user's access token. */
export async function install(token, onProgress, signal) {
  const reason = await unsupportedReason()
  if (reason) throw new Error(reason)
  await navigator.storage.persist?.()
  const info = await manifest()
  const started = performance.now()
  await new Promise((resolve, reject) => {
    const worker = new Worker('/offline/dl.js')
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data.done / data.total, data.bytes)
      else {
        worker.terminate()
        data.type === 'done' ? resolve() : reject(new Error(data.message))
      }
    }
    worker.onerror = e => {
      worker.terminate()
      reject(new Error(e.message || 'download worker failed'))
    }
    // Cancelling stops the worker; the ranges already written stay, so the next attempt resumes.
    signal?.addEventListener('abort', () => {
      worker.terminate()
      reject(new DOMException('Download cancelled', 'AbortError'))
    })
    worker.postMessage({ files: info.files, base: '/offline/model', token, dirName: MODEL })
  })
  metrics.downloadMs = Math.round(performance.now() - started)
  const files = info.files.map(({ name, size, sha256 }) => ({ name, size, sha256 }))
  localStorage.setItem(READY_KEY, JSON.stringify({ version: info.version, files }))
}

let wllama = null
let loading = null

async function load(files, gpu) {
  const { Wllama } = await engineModule()
  const instance = new Wllama({ default: '/offline/engine/ocade.wasm' }, { suppressNativeLog: true })
  instance.setCompat({ wasm: '/offline/engine/ocade-compat.wasm' })
  const phone = matchMedia('(pointer: coarse)').matches
  await instance.loadModel(files, { n_ctx: phone ? 2048 : 4096, ...(gpu ? {} : { n_gpu_layers: 0 }) })
  return instance
}

async function speed(instance) {
  const started = performance.now()
  let tokens = 0
  await instance.createChatCompletion({
    messages: [{ role: 'user', content: 'Count from 1 to 30.' }],
    max_tokens: 32,
    stream: true,
    onData: () => tokens++
  })
  return tokens / ((performance.now() - started) / 1000)
}

/** Loads the model once per tab; the first time, WebGPU is kept only if it measured faster than the CPU. */
export function engine() {
  loading ??= (async () => {
    const files = await installedFiles()
    if (!files) throw new Error('The offline model is not installed.')
    const started = performance.now()
    let choice = localStorage.getItem(ENGINE_KEY)
    if (!choice) {
      const { Wllama } = await engineModule()
      const probe = new Wllama({ default: '/offline/engine/ocade.wasm' })
      choice = 'cpu'
      if (probe.isSupportWebGPU()) {
        try {
          const gpu = await load(files, true)
          const gpuSpeed = await speed(gpu)
          await gpu.exit()
          const cpu = await load(files, false)
          const cpuSpeed = await speed(cpu)
          await cpu.exit()
          choice = gpuSpeed > cpuSpeed ? 'webgpu' : 'cpu'
          Object.assign(metrics, { gpuTokensPerSec: gpuSpeed, cpuTokensPerSec: cpuSpeed })
        } catch {
          choice = 'cpu'
        }
      }
      localStorage.setItem(ENGINE_KEY, choice)
    }
    try {
      wllama = await load(files, choice === 'webgpu')
    } catch (error) {
      if (choice !== 'webgpu') throw error
      localStorage.setItem(ENGINE_KEY, 'cpu') // the GPU path failed on this device: never try it again
      wllama = await load(files, false)
    }
    Object.assign(metrics, { engine: localStorage.getItem(ENGINE_KEY), initMs: Math.round(performance.now() - started) })
    return wllama
  })().catch(error => {
    loading = null
    throw error
  })
  return loading
}

/**
 * Answers locally. `history` is [{role, text}], `image` an optional ArrayBuffer for the last message.
 * Nothing here touches the network.
 */
export async function ask(history, image, onText, signal) {
  const model = await engine()
  const messages = [
    { role: 'system', content: 'You are OCADE, a helpful assistant running fully offline on this device. Answer clearly and concisely.' },
    ...history.map((m, i) => ({
      role: m.role,
      content:
        image && i === history.length - 1
          ? [{ type: 'image', data: image }, { type: 'text', text: m.text }]
          : m.text
    }))
  ]
  let text = ''
  let tokens = 0
  const started = performance.now()
  await model.createChatCompletion({
    messages,
    max_tokens: 1024,
    temperature: 0.3,
    stream: true,
    abortSignal: signal,
    onData: chunk => {
      text += chunk.choices?.[0]?.delta?.content ?? ''
      tokens++
      onText(text)
    }
  })
  metrics.tokensPerSec = tokens / ((performance.now() - started) / 1000)
  return text
}

/** Removes the model from this browser (Settings → Remove offline model). */
export async function remove() {
  await wllama?.exit().catch(() => {})
  wllama = null
  loading = null
  const root = await navigator.storage.getDirectory()
  await root.removeEntry('ocade-models', { recursive: true }).catch(() => {})
  localStorage.removeItem(READY_KEY)
  localStorage.removeItem(ENGINE_KEY)
}

export const isReady = async () => Boolean(await installedFiles())
