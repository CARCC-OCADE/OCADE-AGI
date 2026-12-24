// The one message box of OCADE: text that grows, files by button, paste or drop, dictation, Send and Stop. The chats use
// the box that is already in the page; every section builds the same one with `newComposer`. What a message means is not
// decided here: the owner of the box passes `send`.
import { LIMITS, inspect } from './intake.js'
import { icon } from './icons.js'
import { mountDictation } from './voice.js'

const LONG_PASTE = 4000
export const size = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB')

/** Brings a message box to life. `nodes`: { form, box, list, file, attach, mic, send, drop, zone }, the last two for dropping files.
 *  `on`: { send(text), stop(), changed(), typed(), saved(), busy(), enterSends(), refuse(kind) } — `refuse` answers why files, or files of one kind, cannot be added now. */
export function mountComposer(nodes, ctx, on) {
  const { form, box, list, file: picker, attach: clip, mic, send, drop, zone } = nodes
  const { el, iconButton, say } = ctx
  const items = []

  /** Grows or shrinks the message box from its current height, so the change animates instead of jumping. */
  function autosize() {
    const from = box.offsetHeight
    box.style.transition = 'none'
    box.style.height = 'auto'
    const to = Math.min(box.scrollHeight, innerHeight * 0.4)
    box.style.height = from + 'px'
    if (from !== to) {
      void box.offsetHeight // commit the start height before animating
      box.style.transition = ''
      box.style.height = to + 'px'
    } else box.style.transition = ''
    on.changed()
  }
  /** Shows what the round button does now: 'send', 'sending' or 'stop'. */
  function face(name, blocked = false) {
    send.classList.toggle('stop', name === 'stop')
    if (send.dataset.icon !== name) {
      send.dataset.icon = name
      send.replaceChildren(name === 'sending' ? el('span', { className: 'spinner' }) : icon(name, 18))
    }
    send.ariaLabel = send.title = { stop: 'Stop generating (Esc)', sending: 'Sending', send: 'Send (Enter)' }[name]
    send.disabled = name !== 'stop' && (blocked || name === 'sending' || (!box.value.trim() && !items.length))
  }

  // Attachments: each file is checked by its own bytes (intake.js). Text, code and Office documents are read
  // into text up front; PDFs and pictures are sent to the model as data.
  async function attach(files) {
    const no = on.refuse?.()
    if (no) return say(no)
    for (let file of files) {
      if (items.length >= LIMITS.count) { say(`Attach up to ${LIMITS.count} files at a time.`); break }
      const seen = await inspect(file)
      if (seen.refused) { say(`${file.name} was not attached: ${seen.refused}.`); continue }
      if (seen.cleaned) say(`${file.name}: ${seen.cleaned}. Attached safely.`)
      if (seen.file) file = seen.file
      const never = on.refuse?.(seen.kind)
      if (never) { say(never); continue }
      items.push({ file, kind: seen.kind, type: seen.mime || file.type || 'text/plain', text: seen.text ?? null, url: seen.kind === 'image' ? URL.createObjectURL(file) : '' })
    }
    render()
  }
  function render() {
    list.replaceChildren(...items.map((a, i) =>
      el('div', { className: 'attachment' }, a.url ? el('img', { src: a.url, alt: '' }) : icon('file', 16), el('span', { textContent: a.file.name, title: a.file.name }), el('small', { textContent: size(a.file.size) }),
        iconButton('close', 'Remove ' + a.file.name, () => { URL.revokeObjectURL(a.url); items.splice(i, 1); render(); box.focus() }))))
    on.changed()
  }
  /** Hands over the attached files and empties the row. */
  const take = () => { const taken = items.splice(0); render(); return taken }

  box.addEventListener('input', () => { autosize(); on.typed?.() })
  box.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !(on.enterSends() || e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    if (!send.disabled && !on.busy()) form.requestSubmit()
  })
  form.addEventListener('submit', e => {
    e.preventDefault()
    if (on.busy()) return on.stop()
    on.send(box.value.trim())
  })
  clip.onclick = () => picker.click()
  picker.onchange = () => { attach([...picker.files]); picker.value = '' }
  box.addEventListener('paste', e => {
    const pasted = [...(e.clipboardData?.files || [])]
    if (pasted.length) { e.preventDefault(); return attach(pasted) }
    // A long paste becomes a text file beside the message, as in other chat apps, so the box stays usable.
    const text = e.clipboardData?.getData('text/plain') || ''
    if (text.length < LONG_PASTE || on.refuse?.()) return
    e.preventDefault()
    const n = items.filter(a => a.file.name.startsWith('Pasted text')).length
    attach([new File([text], `Pasted text${n ? ' ' + (n + 1) : ''}.txt`, { type: 'text/plain' })])
  })
  let depth = 0
  const over = show => { if (!show) depth = 0; drop.hidden = !show }
  zone.addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files') && !on.refuse?.()) { depth++; over(true) } })
  zone.addEventListener('dragleave', () => { if (--depth <= 0) over(false) })
  zone.addEventListener('dragover', e => e.preventDefault())
  zone.addEventListener('drop', e => {
    e.preventDefault()
    over(false)
    if (e.dataTransfer?.files.length) attach([...e.dataTransfer.files])
  })
  const dictation = mountDictation({ mic, box, say, autosize, saved: () => on.saved?.() })
  return { box, items, attach, take, autosize, face, dictation, set: text => { box.value = text; autosize() } }
}

/** The same box for a section, with its own dock. Returns { dock, ...mountComposer }. `zone` is where files may be dropped. */
export function newComposer(ctx, { label, placeholder, note, zone, ...on }) {
  const { el } = ctx
  const id = 'box-' + label.toLowerCase().replace(/\W+/g, '-')
  const part = (tag, props, ...kids) => el(tag, props, ...kids)
  const round = (name, text, props = {}) => part('button', { type: 'button', className: 'icon-btn', title: text, ariaLabel: text, ...props }, icon(name, 18))
  const list = part('div', { className: 'attachments', ariaLabel: 'Attachments' })
  const box = part('textarea', { id, rows: 1, maxLength: 20000, placeholder })
  const file = part('input', { type: 'file', multiple: true, hidden: true, ariaLabel: 'Files' })
  const attach = round('attach', 'Attach files')
  const mic = round('mic', 'Voice input')
  const send = part('button', { type: 'submit', className: 'send' })
  const status = part('span', { className: 'status', role: 'status' })
  const drop = part('div', { className: 'drop', hidden: true }, part('p', { textContent: 'Drop files to attach' }))
  const form = part('form', { className: 'composer' }, list, part('label', { className: 'sr', htmlFor: id, textContent: label }), box,
    part('div', { className: 'composer-bar' }, attach, file, status, mic, send))
  const dock = part('div', { className: 'dock' }, form, part('p', { className: 'note', textContent: note }))
  zone.append(drop)
  const made = mountComposer({ form, box, list, file, attach, mic, send, drop, zone }, ctx, on)
  mic.hidden = !made.dictation.can
  return { dock, status, ...made }
}
