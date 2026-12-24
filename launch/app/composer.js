// The one message box of OCADE. It owns the text and its saved draft, the files (by button, paste or drop), dictation,
// and the round button that sends and stops. What a message means is not decided here: the owner of the box passes `send`.
import { LIMITS, inspect } from './intake.js'
import { icon } from './icons.js'
import { mountDictation } from './voice.js'

const LONG_PASTE = 4000
export const size = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB')

/**
 * Brings a message box to life.
 * nodes: { form, box, list, picker, mic, send, drop, zone } — `zone` is where files may be dropped, `drop` says so.
 * on: {
 *   send(text, signal)   takes the message. The text and the files stay in the box until the owner calls sent().
 *   draft                { key(), get(key), set(key, text) }: where unfinished text is kept
 *   busy(), stop()       when the owner runs several jobs, as the chats do. Without them the box is busy until send() ends
 *                        and Stop aborts the signal.
 *   sending(), blocked() a message is on its way; nothing can be sent now
 *   refuse(kind)         why files, or files of this kind, cannot be added now
 *   take(file)           true when the owner opens this file itself instead of having it attached
 *   enterSends(), changed()
 * }
 */
export function mountComposer({ form, box, list, picker, mic, send, drop, zone }, { el, iconButton, say }, on) {
  let items = [] // the files of the place on screen
  let shown // that place, as the draft names it
  const elsewhere = new Map() // files attached in other places, until the person comes back or reloads
  let waiting = false // Send was pressed while a file was still being read: it goes as soon as that is done
  let job = null // the message being worked on, when the box keeps count itself
  const busy = () => (on.busy ? on.busy() : Boolean(job))

  /** Brings the round button and whatever the owner shows beside it up to date. */
  function update() {
    const face = busy() ? 'stop' : waiting || on.sending?.() ? 'sending' : 'send'
    send.classList.toggle('stop', face === 'stop')
    if (send.dataset.icon !== face) {
      send.dataset.icon = face
      send.replaceChildren(face === 'sending' ? el('span', { className: 'spinner' }) : icon(face, 18))
    }
    send.ariaLabel = send.title = { stop: 'Stop generating (Esc)', sending: 'Sending', send: 'Send (Enter)' }[face]
    send.disabled = face !== 'stop' && Boolean(face === 'sending' || (!box.value.trim() && !items.length) || on.blocked?.())
    on.changed?.()
  }
  /** Grows or shrinks the message box from its current height, so the change animates instead of jumping. `atOnce` when it just came on the page. */
  function autosize(atOnce = false) {
    if (!box.offsetParent) return update() // not on the page yet: fit() measures it there
    const from = box.offsetHeight
    box.style.transition = 'none'
    box.style.height = 'auto'
    const to = Math.min(box.scrollHeight, innerHeight * 0.4)
    box.style.height = from + 'px'
    if (atOnce) box.style.height = to + 'px'
    else if (from !== to) {
      void box.offsetHeight // commit the start height before animating
      box.style.transition = ''
      box.style.height = to + 'px'
    } else box.style.transition = ''
    update()
  }

  // ---------- draft ----------
  let timer
  let unsaved // the place the text on screen belongs to, which may no longer be the one the owner shows
  function flush() {
    clearTimeout(timer)
    if (unsaved === undefined) return
    on.draft.set(unsaved, box.value)
    unsaved = undefined
  }
  /** Text the app itself puts in the box (a share, a suggestion) is a draft like any other. */
  function set(text) {
    box.value = text
    unsaved = on.draft.key()
    flush()
    autosize()
  }
  /** Shows the draft of the place the owner shows now. */
  function load() {
    flush()
    dictation.stop()
    const key = on.draft.key()
    if (shown !== key) waiting = false
    if (shown !== undefined && shown !== key) {
      items.length ? elsewhere.set(shown, items) : elsewhere.delete(shown)
      items = elsewhere.get(key) || []
      elsewhere.delete(key)
      render()
    }
    shown = key
    box.value = on.draft.get(key)
    autosize()
  }
  /** The message has gone: empties the box and its draft, kept under `from`. `gone`: the files that went with it. */
  function sent(from = on.draft.key(), gone = []) {
    dictation.stop()
    clearTimeout(timer)
    unsaved = undefined
    on.draft.set(from, '')
    box.value = ''
    shown = on.draft.key() // a new chat has its own name now, and keeps what was attached meanwhile
    remove(gone)
    autosize()
  }
  // Saving on every key makes typing stutter on slow devices; save once the typing pauses. A reload, a closed tab or
  // another chat opening must not lose the last keys typed.
  box.addEventListener('input', () => {
    autosize()
    clearTimeout(timer)
    unsaved = on.draft.key()
    timer = setTimeout(flush, 250)
  })
  /** Moves the words and files on screen to another place, where the person goes next. */
  function carry(to) {
    if (!box.value.trim() && !items.length) return
    on.draft.set(to, box.value)
    if (items.length) elsewhere.set(to, items)
    release()
    sent()
  }
  box.addEventListener('blur', flush)
  addEventListener('pagehide', flush)

  // ---------- files ----------
  // Each file is checked by its own bytes (intake.js). Text, code and Office documents are read into text up front;
  // PDFs and pictures are sent to the model as data. A file shows at once and can be sent when it has been read.
  async function attach(files) {
    const no = on.refuse?.()
    if (no) return say(no)
    files = [...files].filter(f => !on.take?.(f))
    if (!files.length) return
    const room = LIMITS.count - items.length
    if (files.length > room) say(`Attach up to ${LIMITS.count} files at a time.`)
    const added = files.slice(0, Math.max(0, room)).map(file => ({ file, reading: true, url: '' }))
    items.push(...added)
    render()
    for (const a of added) {
      const name = a.file.name
      const seen = await inspect(a.file).catch(() => ({ refused: 'it could not be read' }))
      if (a.gone) continue // taken out meanwhile
      const never = seen.refused ? `${name} was not attached: ${seen.refused}.` : on.refuse?.(seen.kind)
      if (never) {
        say(never)
        remove([a])
        continue
      }
      if (seen.cleaned) say(`${name}: ${seen.cleaned}. Attached safely.`)
      const file = seen.file || a.file
      Object.assign(a, { file, reading: false, kind: seen.kind, type: seen.mime || file.type || 'text/plain', text: seen.text ?? null, url: seen.kind === 'image' ? URL.createObjectURL(file) : '' })
      render()
    }
    if (!waiting || items.some(a => a.reading)) return
    waiting = false
    update()
    form.requestSubmit()
  }
  function remove(gone) {
    if (!gone.length) return
    for (const a of gone) {
      a.gone = true
      if (a.url) URL.revokeObjectURL(a.url)
    }
    for (const [key, list] of elsewhere) elsewhere.set(key, list.filter(a => !a.gone))
    items = items.filter(a => !a.gone)
    render()
  }
  function render() {
    list.replaceChildren(...items.map(a =>
      el('div', { className: 'attachment', ariaBusy: String(Boolean(a.reading)) }, a.reading ? el('span', { className: 'spinner' }) : a.url ? el('img', { src: a.url, alt: '' }) : icon(a.thing?.kind === 'picture' ? 'image' : 'file', 16),
        el('span', { textContent: a.file.name, title: a.file.name }), a.file.size ? el('small', { textContent: size(a.file.size) }) : '',
        iconButton('close', 'Remove ' + a.file.name, () => { remove([a]); box.focus() }))))
    update()
  }
  /** Gives the files to another box, or takes them from one: they were read already. */
  const release = () => { items = []; render() }
  const adopt = files => { items.push(...files.slice(0, LIMITS.count - items.length)); render() }
  /** Opens the device's file chooser; `accept` narrows it, so a phone offers its camera for a photo. `then` runs once they are in. */
  let after
  function pickFiles(accept = '', then) {
    after = then
    picker.accept = accept
    picker.click()
  }
  picker.onchange = async () => {
    const chosen = [...picker.files]
    const then = after
    after = undefined
    picker.value = ''
    await attach(chosen)
    then?.()
  }
  box.addEventListener('paste', e => {
    const pasted = [...(e.clipboardData?.files || [])]
    if (pasted.length) {
      e.preventDefault()
      return attach(pasted)
    }
    // A long paste becomes a text file beside the message, as in other chat apps, so the box stays usable.
    const text = e.clipboardData?.getData('text/plain') || ''
    if (text.length < LONG_PASTE || on.refuse?.()) return
    e.preventDefault()
    const n = items.filter(a => a.file.name.startsWith('Pasted text')).length
    attach([new File([text], `Pasted text${n ? ' ' + (n + 1) : ''}.txt`, { type: 'text/plain' })])
  })
  let depth = 0
  const over = show => {
    if (!show) depth = 0
    drop.hidden = !show
  }
  // Several boxes may share a page over time: only the one on screen takes the files.
  zone.addEventListener('dragenter', e => { if (form.isConnected && e.dataTransfer?.types.includes('Files') && !on.refuse?.()) { depth++; over(true) } })
  zone.addEventListener('dragleave', () => { if (--depth <= 0) over(false) })
  zone.addEventListener('dragover', e => e.preventDefault())
  zone.addEventListener('drop', e => {
    if (!form.isConnected || e.defaultPrevented) return // an editor on the page took it
    e.preventDefault()
    over(false)
    if (e.dataTransfer?.files.length) attach([...e.dataTransfer.files])
  })

  // Files cannot be kept over a reload, so the browser asks before it throws them away.
  const holding = () => Boolean(items.length || [...elsewhere.values()].some(l => l.length))
  addEventListener('beforeunload', e => { if (holding()) e.preventDefault() })

  // ---------- send and stop ----------
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && job) {
      e.preventDefault()
      return stop()
    }
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !(on.enterSends() || e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    if (!send.disabled && !busy()) form.requestSubmit()
  })
  form.addEventListener('submit', e => {
    e.preventDefault()
    if (busy()) return stop()
    if (send.disabled) return
    if (!items.some(a => a.reading)) return start(box.value.trim())
    waiting = true
    update()
  })
  async function start(text) {
    if (on.busy) return on.send(text)
    if (job) return
    job = new AbortController()
    update()
    try {
      await on.send(text, job.signal)
    } finally {
      job = null
      update()
    }
  }
  // Send turns into Stop under the finger: the second half of a double press must not end what the first one began.
  send.addEventListener('click', e => { if (e.detail > 1 && busy()) e.preventDefault() })
  const stop = () => (on.stop ? on.stop() : job?.abort())

  const dictation = mountDictation({ mic, box, say, heard: () => { unsaved = on.draft.key(); autosize() }, saved: flush })
  return { box, update, set, load, carry, holding, flush, sent, attach, remove, release, adopt, pickFiles, start, submit: () => form.requestSubmit(), fit: () => autosize(true), working: busy, stop, files: () => [...items], canListen: dictation.can }
}
