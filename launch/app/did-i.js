// Did I?: one tap when you lock the door, turn off the gas or take a medicine; later one look answers "did I?", with the
// time and, when wanted, a photo as proof. Needs no internet, no server and no AI: everything stays in this browser.
import { proofs } from './store.js'
import { icon } from './icons.js'

const DAY = 864e5
const PHOTO_DAYS = 7
const MARK_DAYS = 30
const TOO_SOON = 36e5
const MAX_ITEMS = 30
const PHOTO_SIDE = 1280
// `careful` asks before a second mark on the same day: a medicine taken twice does harm, a door locked twice does not.
const READY = [['Lock the door'], ['Turn off the gas'], ['Take my medicine', true], ['Turn off the iron'], ['Turn off the water heater'], ['Close the windows'], ['Feed the pet'], ['Water the plants']]
const MEDICINE = /medicine|tablet|\bpills?\b|insulin|\bdawai?\b|दवा|गोली/i

const language = () => document.documentElement.lang || 'en'
const midnight = at => new Date(at).setHours(0, 0, 0, 0)
const daysAgo = at => Math.round((midnight(Date.now()) - midnight(at)) / DAY)
const clock = at => new Date(at).toLocaleTimeString(language(), { hour: 'numeric', minute: '2-digit' })
const stamp = at => new Date(at).toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'short' })
const relative = (n, unit) => new Intl.RelativeTimeFormat(language(), { numeric: 'auto' }).format(-n, unit)
/** "8:42 AM · 3 hours ago" for today, "yesterday, 10:10 PM" before that. */
function when(at) {
  if (daysAgo(at) > 0) return `${relative(daysAgo(at), 'day')}, ${clock(at)}`
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 6e4))
  return `${clock(at)} · ${minutes < 1 ? relative(0, 'second') : minutes < 60 ? relative(minutes, 'minute') : relative(Math.floor(minutes / 60), 'hour')}`
}
/** Photos that have been kept long enough go, whether or not the page is opened again. */
export const expirePhotos = account => proofs.expire(account, Date.now() - PHOTO_DAYS * DAY).catch(() => {})
const today = item => item.marks.filter(m => daysAgo(m.at) === 0).length
const done = item => today(item) >= item.times

/** A smaller copy with the date and time written on it. Drawing it again also drops the place a camera hides in a photo. */
async function proofPhoto(file, at) {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, PHOTO_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const g = canvas.getContext('2d')
  g.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const size = Math.max(12, Math.round(canvas.width / 26))
  g.font = `600 ${size}px system-ui, sans-serif`
  g.fillStyle = 'rgb(0 0 0 / .6)'
  g.fillRect(0, canvas.height - size * 2, canvas.width, size * 2)
  g.fillStyle = '#fff'
  g.textBaseline = 'middle'
  g.fillText(stamp(at), size * .7, canvas.height - size, canvas.width - size * 1.4)
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .8))
  if (!blob) throw new Error('no picture')
  return new File([blob], `proof-${new Date(at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`, { type: 'image/jpeg' })
}

export function didIPage(root, ctx) {
  const { el, say, ask } = ctx
  const store = ctx.state.store
  const account = store.id
  const urls = new Map() // photo id -> object URL, for as long as the page is open
  const saving = new Set() // items whose photo is being saved
  // What a person wrote never goes to the translator; the ready-made names do, they ship in Hindi.
  const own = (tag, props, ...kids) => { const n = el(tag, props, ...kids); n.setAttribute('data-no-translate', ''); return n }
  const nameOf = (item, tag = 'span', props = {}) => (item.ready ? el : own)(tag, { ...props, textContent: item.name })
  const labelled = (node, ...ids) => { node.setAttribute('aria-labelledby', ids.join(' ')); return node }

  /** Reads the newest list, changes it and writes it, so two open tabs cannot undo each other. False: nothing was kept. */
  const change = fn => {
    const items = store.didI()
    fn(items)
    const kept = store.setDidI(items)
    draw()
    return kept
  }
  const withItem = (id, fn) => change(items => { const item = items.find(i => i.id === id); if (item) fn(item) })
  const forget = async photo => {
    if (!photo) return
    await proofs.remove(photo).catch(() => {})
    URL.revokeObjectURL(urls.get(photo))
    urls.delete(photo)
  }
  const photoUrl = async id => {
    if (!urls.has(id)) {
      const record = await proofs.get(id).catch(() => null)
      if (!record) return null
      if (!urls.has(id)) urls.set(id, URL.createObjectURL(record.blob))
    }
    return urls.get(id)
  }

  // ---------- marking ----------
  // Also soon after the last mark: a double tap must not count as both doses of a medicine taken twice a day.
  const mayMark = async item => !item.careful || !(done(item) || (today(item) && Date.now() - item.marks[0].at < TOO_SOON)) || Boolean(await ask({ title: 'Already done today',
    text: 'You marked this as done today. Mark it again only if you really did it again.', ok: 'I did it again' }))
  const mark = (id, at, photo) => {
    if (!withItem(id, item => { item.marks = [{ at, ...(photo ? { photo } : {}) }, ...item.marks].filter(m => at - m.at < MARK_DAYS * DAY) })) return forget(photo)
    say('Marked as done.', { label: 'Undo', run: () => { withItem(id, item => { item.marks = item.marks.filter(m => m.at !== at) }); forget(photo) } })
  }
  const markDone = async item => { if (await mayMark(item)) mark(item.id, Date.now()) }
  const camera = el('input', { type: 'file', accept: 'image/*', hidden: true, ariaLabel: 'Photo as proof' })
  camera.setAttribute('capture', 'environment')
  let forItem = null
  const withPhoto = async item => {
    if (!(await mayMark(item))) return
    forItem = item.id
    camera.value = ''
    camera.click()
  }
  camera.onchange = async () => {
    const [file] = camera.files
    const id = forItem
    if (!file || !id) return
    const at = Date.now()
    saving.add(id)
    draw()
    let record = null
    try { record = await proofs.add(account, await proofPhoto(file, at)) } catch {}
    saving.delete(id)
    if (record) return mark(id, at, record.id)
    draw()
    say('This photo could not be saved, so nothing is marked.', { label: 'Mark without photo', run: () => mark(id, at) })
  }

  // ---------- choosing things ----------
  function picker(first, added = () => {}) {
    const have = new Set(store.didI().map(i => i.name))
    const left = READY.filter(([name]) => !have.has(name))
    const chips = left.map(([name], i) => {
      const chip = el('button', { type: 'button', className: 'btn didi-chip', onclick: () => { chip.setAttribute('aria-pressed', String(chip.ariaPressed !== 'true')); hint.hidden = true } }, icon('check', 16), el('span', { textContent: name }))
      chip.setAttribute('aria-pressed', String(first && i < 3))
      return chip
    })
    const other = el('input', { id: 'did-i-own', maxLength: 60, autocomplete: 'off', oninput: () => { hint.hidden = true } })
    const hint = el('p', { className: 'fail', role: 'alert', hidden: true, textContent: 'Choose one, or write your own.' })
    const form = el('form', { className: 'didi-pick', onsubmit: e => {
      e.preventDefault()
      const chosen = left.filter((_, i) => chips[i].ariaPressed === 'true').map(([name, careful]) => ({ name, careful: Boolean(careful), ready: true }))
      const name = other.value.replace(/\s+/g, ' ').trim()
      if (name && !have.has(name) && !chosen.some(c => c.name === name)) chosen.push({ name, careful: MEDICINE.test(name), ready: false })
      if (!chosen.length) { hint.hidden = false; return void other.focus() }
      if (store.didI().length + chosen.length > MAX_ITEMS) return void say('Your list is full. Remove something first.')
      if (change(items => items.push(...chosen.map(c => ({ id: crypto.randomUUID(), times: 1, marks: [], ...c }))))) added()
    } },
    chips.length ? el('div', { className: 'didi-chips', role: 'group', ariaLabel: 'Things to remember' }, ...chips) : '',
    el('div', { className: 'didi-field' }, el('label', { htmlFor: 'did-i-own', textContent: 'Something else' }), other),
    hint, el('button', { className: 'btn primary', textContent: 'Add to my list' }))
    return form
  }
  function dialog(title, ...kids) {
    const d = el('dialog', { className: 'dialog sheet didi-dialog' }, title, ...kids)
    title.id = 'did-i-title'
    d.setAttribute('aria-labelledby', 'did-i-title')
    const leave = () => d.close() // the phone's Back button must not leave it open over another page
    addEventListener('hashchange', leave)
    d.onclose = () => { removeEventListener('hashchange', leave); d.remove(); draw() }
    document.body.append(d)
    d.showModal()
    return d
  }
  const closer = text => el('button', { type: 'button', className: 'btn', textContent: text, onclick: e => e.currentTarget.closest('dialog').close() })
  function addDialog() {
    const form = picker(false, () => d.close())
    form.lastChild.replaceWith(el('div', { className: 'row end' }, closer('Cancel'), form.lastChild.cloneNode(true)))
    const d = dialog(el('h2', { textContent: 'Add to your list' }), form)
  }

  // ---------- one thing: proof, history, changes ----------
  async function details(id) {
    const item = store.didI().find(i => i.id === id)
    if (!item) return draw()
    const last = item.marks[0]
    const photo = last?.photo ? await proofs.get(last.photo).catch(() => null) : null
    const url = photo && await photoUrl(last.photo)
    if (document.querySelector('.didi-dialog')) return // a second tap while the photo was being read
    const title = nameOf(item, 'h2')
    const text = () => `${title.textContent}: ${stamp(last.at)}`
    const withFile = Boolean(photo && navigator.canShare?.({ files: [photo.blob] }))
    // The device's own share sheet asks who gets it; nothing is sent before that.
    const send = !last ? '' : navigator.share
      ? el('button', { type: 'button', className: 'btn primary', textContent: 'Send proof', onclick: () => navigator.share({ text: text(), ...(withFile ? { files: [photo.blob] } : {}) }).catch(() => {}) })
      : el('button', { type: 'button', className: 'btn primary', textContent: 'Copy as text', onclick: e => ctx.copy(text(), e.currentTarget) })
    const d = dialog(title, el('div', { className: 'didi-body' },
      url ? el('img', { className: 'didi-photo', src: url, ariaLabel: 'Your photo' }) : '',
      item.marks.length
        ? el('ul', { className: 'didi-history', ariaLabel: 'Last times' }, ...item.marks.slice(0, 10).map(m => el('li', {}, icon('check', 16), own('span', { textContent: stamp(m.at) }),
          m.photo && m !== last ? el('button', { type: 'button', className: 'link-btn', textContent: 'See photo', onclick: e => seePhoto(m.photo, e.currentTarget) }) : '')))
        : el('p', { className: 'muted', textContent: 'Not marked yet.' }),
      el('div', { className: 'row' }, send, photo && !withFile ? el('button', { type: 'button', className: 'btn', textContent: 'Save photo', onclick: () => ctx.download(photo.name, photo.blob) }) : ''),
      settings(item)),
    el('div', { className: 'row end' },
      el('button', { type: 'button', className: 'btn danger', textContent: 'Remove', onclick: async () => {
        if (!(await ask({ title: 'Remove this from your list?', text: 'Its times and photos are deleted too.', ok: 'Remove', danger: true }))) return
        const photos = store.didI().find(i => i.id === id)?.marks.map(m => m.photo) || []
        if (change(items => items.splice(0, items.length, ...items.filter(i => i.id !== id)))) await Promise.all(photos.map(forget))
        d.close()
        say('Removed from your list.')
      } }), closer('Close')))
  }
  async function seePhoto(photo, button) {
    const url = await photoUrl(photo)
    button.replaceWith(url ? el('img', { className: 'didi-photo', src: url, ariaLabel: 'Your photo' }) : el('span', { className: 'muted', textContent: 'The photo is deleted.' }))
  }
  const settings = item => {
    const times = el('select', { id: 'did-i-times', onchange: () => withItem(item.id, i => { i.times = +times.value }) },
      ...[1, 2, 3, 4].map(n => el('option', { value: n, textContent: n, selected: n === item.times })))
    const careful = el('input', { type: 'checkbox', checked: item.careful, onchange: () => withItem(item.id, i => { i.careful = careful.checked }) })
    return el('div', { className: 'didi-settings' },
      el('div', { className: 'didi-times' }, el('label', { htmlFor: 'did-i-times', textContent: 'Times a day' }), times),
      el('label', { className: 'check' }, careful, el('span', { textContent: 'Ask me before I mark it too often. Good for medicine.' })))
  }

  // ---------- the list ----------
  function card(item, i, primary) {
    const [name, answer] = [`did-i-n${i}`, `did-i-a${i}`]
    const count = today(item)
    const last = item.marks[0]
    const busy = saving.has(item.id)
    const face = el('span', { className: 'didi-face' }, icon(done(item) ? 'check' : 'clock', 22))
    if (last?.photo && count) photoUrl(last.photo).then(src => src && face.replaceChildren(el('img', { src, alt: '' })))
    const detail = !last ? '' : count && item.times > 1 ? `${count}/${item.times} · ${when(last.at)}` : when(last.at)
    const act = (key, text, run, cls = '') => {
      const b = el('button', { type: 'button', className: 'btn ' + cls, id: `did-i-${key}${i}`, ariaDisabled: String(busy), onclick: () => busy || run() }, el('span', { textContent: text })) // still focusable while the photo is saved
      b.dataset.key = key + item.id
      return labelled(b, b.id, name)
    }
    const open = labelled(el('button', { type: 'button', className: 'didi-open', onclick: () => details(item.id) }, face,
      el('span', { className: 'didi-text' }, nameOf(item, 'span', { id: name, className: 'didi-name' }),
        el('span', { id: answer, className: 'didi-answer' },
          el('strong', { textContent: busy ? 'Saving the photo…' : done(item) ? 'Yes' : count ? 'Not finished today' : 'Not yet today' }), ' ',
          own('span', { textContent: busy ? '' : detail })))), name, answer)
    open.dataset.key = 'open' + item.id
    const li = el('li', { className: 'didi-card' + (done(item) ? ' yes' : '') }, open,
      el('div', { className: 'didi-acts' }, act('done', done(item) ? 'Done again' : 'Done', () => markDone(item), primary ? 'primary' : ''), act('photo', 'Done with photo', () => withPhoto(item))))
    li.setAttribute('aria-busy', String(busy))
    return li
  }
  const view = el('div', { className: 'didi' })
  function draw() {
    const items = store.didI()
    if (!items.length) {
      if (view.dataset.state === 'first') return // keep what is being chosen
      view.dataset.state = 'first'
      return view.replaceChildren(el('div', { className: 'didi-first' }, el('h2', { textContent: 'Did I lock the door?' }),
        el('p', { className: 'muted', textContent: 'Tap when you do it. Later, one look here tells you, wherever you are.' }), picker(true)))
    }
    view.dataset.state = 'list'
    const focus = view.contains(document.activeElement) ? document.activeElement.dataset.key : null
    const left = items.filter(i => !done(i))
    view.replaceChildren(
      el('div', { className: 'didi-top' }, el('h2', {}, el('span', { textContent: left.length ? 'Still to do today' : 'Everything is done today' }), left.length ? own('span', { className: 'didi-count', textContent: left.length }) : ''),
        el('button', { type: 'button', className: 'btn', onclick: addDialog }, icon('plus', 16), el('span', { textContent: 'Add' }))),
      el('ul', { className: 'didi-list', ariaLabel: 'Your list' }, ...items.map((item, i) => card(item, i, item === left[0]))),
      el('p', { className: 'muted didi-note', textContent: 'OCADE remembers what you tap. It cannot see your door or your gas, so add a photo when you want to be sure.' }),
      el('p', { className: 'muted didi-note', textContent: 'Your list and photos stay on this device. Photos are deleted after 7 days.' }))
    if (focus) [...view.querySelectorAll('[data-key]')].find(n => n.dataset.key === focus)?.focus({ preventScroll: true })
  }
  root.append(camera, view)
  draw()
  expirePhotos(account)

  // "3 hours ago" and "today" move on while the page is open or comes back; another tab may have changed the list.
  const again = () => {
    if (view.isConnected) return document.visibilityState === 'visible' && !document.querySelector('.didi-dialog[open]') && draw()
    clearInterval(timer)
    removeEventListener('storage', again)
    document.removeEventListener('visibilitychange', again)
    for (const url of urls.values()) URL.revokeObjectURL(url)
  }
  const timer = setInterval(again, 30000)
  addEventListener('storage', again)
  document.addEventListener('visibilitychange', again)
}
