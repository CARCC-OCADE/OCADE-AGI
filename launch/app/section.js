// The message box of a section (Business, Study …): the same box as in the chats, with OCADE's actions behind it. The person
// writes what they want, adds files, presses Send and gets the finished thing; the next message goes on from there.
import { action, EFFECTS } from './actions.js'
import { base64, LIMITS } from './intake.js'
import { icon } from './icons.js'
import { mountComposer } from './composer.js'
import { MAKES } from './chat-make.js'
import { openPlus } from './plus.js'
import { work } from './work.js'

// One box for each place, kept with its files, its last answer and the job it is doing while the person looks at another page.
const boxes = new Map()
const RUNNING = 'ocade.working'
const running = () => { try { return JSON.parse(sessionStorage.getItem(RUNNING)) || {} } catch { return {} } }
const mark = (key, names) => sessionStorage.setItem(RUNNING, JSON.stringify({ ...running(), [key]: names }))
let closing = false // a reload ends every request first: that is no answer, and the note about it must stay
for (const event of ['beforeunload', 'pagehide']) addEventListener(event, () => { closing = true; setTimeout(() => { closing = false }, 3000) })
/** Whether the box for this place is working now. */
export const busyAt = (ctx, key) => Boolean(boxes.get(key + '-' + ctx.state.account.id)?.composer.working())
addEventListener('online', () => { for (const b of boxes.values()) b.composer.update() })
addEventListener('offline', () => { for (const b of boxes.values()) b.composer.update() })

/**
 * The box for `key`, made on first use. `use` may change each time the page is drawn:
 * {
 *   label, placeholder, about      its name, its hint, and what the model should know about this place
 *   offer                          names of the actions a message may use here
 *   makes                          kinds made here, each with its action: { doc: 'make_doc' }; the others are made in a new chat
 *   options()                      rows of the last menu of "+": the other functions of this place
 *   run(message, job)              instead of offer, for a place with its own way of working; message: { text, files, make, given }.
 *                                  Resolves { say, bad, made, did, notes }; `quiet` when the page itself shows the result
 *   take(file)                     true when the page opens this file itself
 *   local(text)                    true when these words need no internet, such as a command
 *   keys(event)                    a key in the box, before the box reacts to it
 *   early                          the page shows the message at once, so the box empties when it is sent
 *   on()                           what is switched on, each shown in the box until it is pressed: [{ text, icon, end }]
 *   things(files, job)             Map id -> thing: what the person attached and what is open, as the actions take it
 *   start(), end(done)             around a job. `end` opens what was made, while the person is still here, and may give the
 *                                  box where the talk goes on
 * }
 * Put it on the page with `box.place(root)`.
 */
export function sectionBox(ctx, key, zone, use) {
  key += '-' + ctx.state.account.id
  const old = boxes.get(key)
  if (old) {
    old.use = use
    old.composer.update()
    return old
  }
  const { el, say } = ctx
  const id = 'box-' + key.replace(/\W+/g, '-').slice(0, 60)
  const round = (name, text) => el('button', { type: 'button', className: 'icon-btn', title: text, ariaLabel: text }, icon(name, 18))
  const list = el('div', { className: 'attachments', ariaLabel: 'Attachments' })
  const area = el('textarea', { id, rows: 1, maxLength: 20000 })
  const label = el('label', { className: 'sr', htmlFor: id })
  const picker = el('input', { type: 'file', multiple: true, hidden: true, ariaLabel: 'Files' })
  const plus = Object.assign(round('plus', 'Add, make or do'), { ariaHasPopup: 'menu' })
  const chips = el('span', { className: 'box-on' })
  const status = el('span', { className: 'status', role: 'status' })
  const mic = round('mic', 'Voice input')
  mic.classList.add('mic')
  const send = el('button', { type: 'submit', className: 'send' })
  const talk = el('div', { className: 'box-talk', role: 'log', ariaLive: 'polite', hidden: true })
  const drop = el('div', { className: 'drop', hidden: true }, el('p', { textContent: 'Drop files to attach' }))
  const form = el('form', { className: 'composer' }, list, label, area, el('div', { className: 'composer-bar' }, plus, picker, chips, status, mic, send))
  const box = { use, key, history: [], make: null, step: '' }
  box.dock = el('div', { className: 'dock' }, talk, form, el('p', { className: 'note', textContent: 'OCADE can make mistakes. Check important information.' }), drop)

  let given = '' // a request that did not come from the box
  const blocked = () => (!navigator.onLine || !ctx.state.session) && !box.use.local?.(area.value)
  const composer = box.composer = mountComposer({ form, box: area, list, picker, mic, send, drop, zone: zone || box.dock }, ctx, {
    draft: { key: () => key, get: k => ctx.state.store.draft(k), set: (k, text) => ctx.state.store?.setDraft(k, text) },
    enterSends: () => ctx.prefs().enterSends,
    blocked,
    refuse: () => (ctx.flagOn('attachments') ? '' : 'Attachments are turned off right now.'),
    take: f => box.use.take?.(f),
    changed: draw,
    send: (text, signal) => run(text, signal)
  })
  /** Does `wish` without touching what the person is typing, as when a button of the page stands for a whole request. */
  box.ask = wish => {
    if (composer.working()) return say('OCADE is still working on your last message.')
    if (blocked()) return say(navigator.onLine ? 'Sign in to use this.' : 'You are offline. This needs the internet.')
    given = wish
    composer.start(wish)
  }
  area.addEventListener('keydown', e => box.use.keys?.(e), true)
  mic.hidden = !composer.canListen || !ctx.flagOn('voice')
  function draw() {
    label.textContent = area.ariaLabel = box.use.label
    area.placeholder = box.make ? MAKES[box.make].ask : box.use.placeholder
    const on = [box.make && { text: MAKES[box.make].title, icon: MAKES[box.make].icon, end: () => { box.make = null } }, ...(box.use.on?.() || [])].filter(Boolean)
    const names = on.map(o => o.text).join()
    if (chips.dataset.on !== names) { // drawn again only when it changes, so a press is never lost
      chips.dataset.on = names
      chips.replaceChildren(...on.map(o => {
        const b = el('button', { type: 'button', className: 'model-pick temp-pick', title: 'Switch off: ' + o.text, onclick: () => { o.end(); draw(); area.focus() } }, icon(o.icon, 17), el('span', { textContent: o.text }), icon('close', 14))
        b.setAttribute('aria-pressed', 'true')
        return b
      }))
    }
    status.textContent = box.step || (!navigator.onLine ? 'Offline: connect to send' : !ctx.state.session ? 'Sign in to send' : '')
  }
  const step = text => { box.step = text; draw() }
  box.draw = draw
  plus.onclick = () => openPlus(ctx, plus, {
    files: ctx.flagOn('attachments') && composer.pickFiles,
    makes: MAKES,
    make: kind => { box.make = kind; draw(); area.focus() },
    task: ctx.flagOn('control') && (() => { ctx.state.store.setDraft('new-control', area.value); ctx.go('#/control') }),
    options: box.use.options?.() || [],
    title: box.use.menu || 'More tools'
  })

  /** Shows what came out, with what can be done about it. */
  function tell(text, { bad = false, rows = [], notes = [] } = {}) {
    talk.hidden = !text
    talk.replaceChildren(text ? el('div', { className: bad ? 'fail' : 'answer', role: bad ? 'alert' : undefined }, bad ? el('p', { textContent: text }) : ctx.markdown(text)) : '',
      ...notes.map(n => el('p', { className: 'muted', textContent: n })),
      el('div', { className: 'row' }, ...rows, el('button', { type: 'button', className: 'btn small', textContent: 'Close', onclick: () => { tell(''); area.focus() } })))
  }
  box.tell = tell
  box.place = root => { root.append(box.dock); composer.fit() }

  async function run(typed, signal) {
    const use = box.use
    const text = given || typed
    const own = !given // the words in the box are this message
    given = ''
    const files = composer.files()
    const wish = text || 'Work with the attached file: make what fits it best.'
    const make = box.make
    if (make && !(make in (use.makes || {}))) {
      box.make = null
      composer.release()
      composer.sent(key)
      return ctx.makeInChat(make, text, files)
    }
    mark(key, files.map(a => a.file.name))
    tell('')
    step('Reading…')
    use.start?.()
    const job = { api: ctx.call, markdown: ctx.markdown, account: ctx.state.account.id, model: ctx.prefs().model, signal, wish, step,
      allow: a => ctx.ask({ title: a.title + '?', text: a.forever || '', ok: EFFECTS[a.effect].button || 'Continue', danger: a.effect === 'deletes' }) }
    // Words typed meanwhile are the next message.
    const clear = () => { if (own && area.value.trim() === typed) composer.sent(key, files); else composer.remove(files) }
    let done
    try {
      const shut = files.find(a => a.kind === 'stored')
      if (shut) throw Object.assign(new Error(`${shut.file.name} cannot be read: ${/: (.*?)\. OCADE kept/.exec(shut.text)?.[1] || 'its contents are closed'}. Take it out, or add it in another form.`), { plain: true })
      if (use.early) clear()
      const binary = files.filter(a => a.kind === 'pdf' || a.kind === 'image')
      if (binary.reduce((n, a) => n + a.file.size, 0) > LIMITS.binaryTotal) throw Object.assign(new Error('PDFs and pictures in one message can total 12 MB. Send fewer at a time.'), { plain: true })
      if (use.run) done = { made: [], did: [], ...(await use.run({ text, files, make, own }, job)) }
      else {
        const things = await use.things(files, job)
        const offer = (make ? [use.makes[make]] : use.offer).map(action)
        done = await work({ wish, offer, things, files: await Promise.all(binary.map(async a => ({ name: a.file.name, type: a.type, data: await base64(a.file) }))), history: box.history, must: Boolean(make), about: use.about }, job)
      }
      if (!done.bad) {
        box.make = null
        clear()
      } else if (use.early && own && !area.value.trim()) composer.set(typed)
    } catch (e) {
      if (closing) return
      if (use.early && own && !area.value.trim()) composer.set(typed)
      done = { made: e.made || [], did: e.did || [], bad: e.name !== 'AbortError', say: e.name === 'AbortError' ? 'Stopped. Your message is still here.' : e.plain || e.final ? e.message : ctx.problem(e) }
    }
    const { [key]: _, ...others } = running()
    sessionStorage.setItem(RUNNING, JSON.stringify(others))
    step('')
    ctx.refreshUsage()
    const here = box.dock.isConnected
    const next = (await use.end?.(done, here)) || box
    if (!done.bad && done.say) next.history.push({ role: 'user', text: wish }, { role: 'assistant', text: done.say })
    if (!done.quiet) next.tell(done.say || 'Done.', { bad: done.bad, rows: done.did.length ? [undo(done.did, job, next)] : [], notes: done.notes })
    const last = done.made.at(-1)
    if (last && !here) say(`“${last.name}” is ready.`, { label: 'Open', run: () => ctx.go(last.open) })
  }
  /** Takes back everything the last message did, newest first. */
  function undo(did, job, at) {
    const button = el('button', { type: 'button', className: 'btn small', textContent: 'Undo', onclick: async () => {
      button.disabled = true
      try {
        for (const { action: a, undo: data } of [...did].reverse()) if (a.undo) await a.undo(data, job)
        const next = (await at.use.end?.({ made: [], did, undone: true }, true)) || at
        next.tell('Taken back.')
      } catch (e) {
        button.closest('.box-talk')?.append(el('p', { className: 'fail', role: 'alert', textContent: e.message }))
      }
    } })
    return button
  }
  const cut = running()[key]
  if (cut) {
    const { [key]: _, ...others } = running()
    sessionStorage.setItem(RUNNING, JSON.stringify(others))
    tell(`This page was closed before OCADE had finished. Your message is still here.${cut.length ? ' Add again: ' + cut.join(', ') + '.' : ''}`, { bad: true })
  }
  boxes.set(key, box)
  composer.load()
  return box
}
