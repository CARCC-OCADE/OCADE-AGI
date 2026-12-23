// An Android phone over USB, from Chrome or Edge, with nothing installed on the phone: ADB spoken by Tango (ya-webadb)
// through WebUSB. The screen is read as elements first; the live picture is for the person.
import { Adb, AdbDaemonTransport } from '@yume-chan/adb'
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb'
import AdbWebCredentialStore from '@yume-chan/adb-credential-web'

const KEYS = { back: 4, home: 3, recents: 187, enter: 66, delete: 67 }

/** The browser's own chooser. Resolves null when the person closed it. */
export async function choose() {
  const device = await AdbDaemonWebUsbDeviceManager.BROWSER.requestDevice()
  return device ? { name: device.name, serial: device.serial, open: () => device.connect() } : null
}
export async function connect(device) {
  const connection = await device.open()
  const transport = await AdbDaemonTransport.authenticate({ serial: device.serial, connection, credentialStore: new AdbWebCredentialStore('OCADE') })
  return new Phone(new Adb(transport), device.name)
}

/** H.264 as screenrecord writes it, cut into whole pictures for the decoder. */
export class Pictures {
  constructor(emit) { this.emit = emit; this.buffer = new Uint8Array(0); this.unit = []; this.config = null; this.sps = this.pps = null }
  push(chunk) {
    const joined = new Uint8Array(this.buffer.length + chunk.length)
    joined.set(this.buffer)
    joined.set(chunk, this.buffer.length)
    let start = -1
    for (let i = 0; i + 3 < joined.length; i++) {
      if (joined[i] || joined[i + 1] || joined[i + 2] !== 1) continue
      if (start >= 0) this.nal(joined.subarray(start, joined[i - 1] === 0 ? i - 1 : i))
      start = i + 3
      i += 2
    }
    this.buffer = start < 0 ? joined : joined.slice(Math.max(0, start - 3))
  }
  nal(bytes) {
    const type = bytes[0] & 31
    if (type === 7) this.sps = bytes.slice()
    else if (type === 8) this.pps = bytes.slice()
    else if (type === 1 || type === 5) {
      if (!this.sps || !this.pps) return
      const codec = 'avc1.' + [...this.sps.subarray(1, 4)].map(b => b.toString(16).padStart(2, '0')).join('')
      const parts = type === 5 ? [this.sps, this.pps, bytes] : [bytes]
      const data = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0))
      let at = 0
      for (const p of parts) { data.set([0, 0, 0, 1], at); data.set(p, at + 4); at += 4 + p.length }
      this.emit({ codec, key: type === 5, data })
    }
  }
}

/** Android's own description of the screen, reduced to what can be read or pressed. Password text is never taken over. */
export function elements(xml) {
  const doc = new DOMParser().parseFromString(xml.slice(xml.indexOf('<?xml'), xml.lastIndexOf('>') + 1), 'text/xml')
  const out = []
  for (const n of doc.querySelectorAll('node')) {
    const box = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(n.getAttribute('bounds') || '')?.slice(1).map(Number)
    const secret = n.getAttribute('password') === 'true'
    const label = (secret ? n.getAttribute('content-desc') : n.getAttribute('text') || n.getAttribute('content-desc')) || ''
    const kind = (n.getAttribute('class') || '').split('.').pop()
    const pressable = n.getAttribute('clickable') === 'true' || n.getAttribute('focusable') === 'true'
    if (!box || box[2] <= box[0] || box[3] <= box[1] || (!label && !(pressable && /Edit|Button|Switch|Check|Image/.test(kind)))) continue
    out.push({ kind, label: label.slice(0, 120), secret, pressable, x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2 })
  }
  return out.slice(0, 200)
}
/** One word for the phone's shell: single quotes keep everything literal. */
export const quote = text => "'" + String(text).replaceAll("'", "'\\''") + "'"

export class Phone {
  constructor(adb, name) { this.adb = adb; this.name = name; this.stopLive = null; this.gone = Promise.resolve(adb.disconnected).catch(() => {}) }
  sh(command) { return this.adb.subprocess.noneProtocol.spawnWaitText(command) }
  async size() {
    const m = /(\d+)x(\d+)/.exec((await this.sh('wm size')).split('\n').reverse().join(' '))
    return m ? { w: Number(m[1]), h: Number(m[2]) } : { w: 1080, h: 2400 }
  }
  async read() { return elements(await this.sh('uiautomator dump /dev/tty')) }
  tap(x, y) { return this.sh(`input tap ${Math.round(x)} ${Math.round(y)}`) }
  swipe(x1, y1, x2, y2, ms) { return this.sh(`input swipe ${[x1, y1, x2, y2, Math.min(3000, Math.max(30, ms))].map(Math.round).join(' ')}`) }
  key(name) { return this.sh('input keyevent ' + KEYS[name]) }
  async type(text) {
    // `input text` takes plain ASCII only; a space is written %s.
    if (!/^[\x20-\x7e]*$/.test(text)) throw new Error('The phone accepts only plain letters, numbers and signs this way. Use the phone\'s own keyboard for other scripts.')
    for (const [i, line] of text.split('%').entries()) {
      if (i) await this.sh('input text ' + quote('%'))
      if (line) await this.sh('input text ' + quote(line.replaceAll(' ', '%s')))
    }
  }
  /** Draws the live screen until `stop`. Pictures come from Android's own screen recorder; nothing is saved. */
  async live(canvas, { onframe, onerror } = {}) {
    const size = await this.size()
    const scale = Math.min(1, 1280 / Math.max(size.w, size.h))
    const [w, h] = [size.w, size.h].map(n => Math.round((n * scale) / 16) * 16)
    canvas.width = w
    canvas.height = h
    const paint = canvas.getContext('2d')
    let on = true
    let proc
    this.stopLive = () => { on = false; proc?.kill() }
    const drawn = () => onframe?.()
    const film = async () => {
      let decoder
      const pictures = new Pictures(({ codec, key, data }) => {
        if (!decoder) {
          if (!key) return
          decoder = new VideoDecoder({ output: f => { paint.drawImage(f, 0, 0, w, h); f.close(); drawn() }, error: e => { on && onerror?.(e) } })
          decoder.configure({ codec, optimizeForLatency: true })
        }
        if (decoder.state === 'configured') decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: performance.now() * 1000, data }))
      })
      // The recorder stops itself after three minutes; the next one takes over.
      proc = await this.adb.subprocess.noneProtocol.spawn(`screenrecord --output-format=h264 --size ${w}x${h} --bit-rate 6000000 --time-limit 175 -`)
      const reader = proc.output.getReader()
      let bytes = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done || !on) break
        bytes += value.length
        pictures.push(value)
      }
      if (decoder?.state === 'configured') decoder.close()
      return bytes > 0
    }
    const photos = async () => {
      const png = await this.adb.subprocess.noneProtocol.spawnWait('screencap -p')
      const picture = await createImageBitmap(new Blob([png], { type: 'image/png' }))
      paint.drawImage(picture, 0, 0, w, h)
      picture.close()
      drawn()
    }
    const run = async () => {
      let filmed = 'VideoDecoder' in globalThis
      while (on) {
        if (filmed) filmed = await film().catch(() => false)
        else await photos()
      }
    }
    run().catch(e => on && onerror?.(e))
    return size
  }
  async close() {
    this.stopLive?.()
    await this.adb.close()
  }
}
