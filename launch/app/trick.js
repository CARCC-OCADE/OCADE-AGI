// Is this a trick?: paste a strange message or add a picture of it; one sentence says whether it looks like fraud, with
// the signs seen and the one safe thing to do. The check runs on this device. Only a press, after a question, asks the AI.
import { base64 } from './intake.js'
import { icon } from './icons.js'
import { jpeg, smallCopy } from './picture.js'
import { NO_SIGN_STEP, SIGNS, check, question, readAnswer, together } from './trick-rules.js'

const MAX = 20000
const SHOWN = 3
const PICTURE_SIDE = 1600
const VERDICT = {
  trick: ['alert', 'This looks like a trick.'],
  careful: ['alert', 'Be careful. This could be a trick.'],
  none: ['search', 'OCADE sees no known sign of a trick.'],
  unread: ['image', 'OCADE cannot read this picture without the AI.']
}
/** What a QR code in the picture says, where the browser can read one. */
async function qrText(canvas) {
  try { return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas)).map(c => c.rawValue).join('\n') } catch { return '' }
}

export function trickPage(root, ctx) {
  const { el, say, ask } = ctx
  const view = el('div', { className: 'trick' })
  let picture = null // { canvas, url }
  let run = null // the AI check under way
  const own = (tag, props) => { const n = el(tag, props); n.setAttribute('data-no-translate', ''); return n }
  const dropPicture = () => { if (picture) URL.revokeObjectURL(picture.url); picture = null }

  // ---------- the message ----------
  const text = el('textarea', { id: 'trick-text', rows: 6, maxLength: MAX, oninput: () => { hint.hidden = true } })
  const hint = el('p', { className: 'fail', role: 'alert', hidden: true, textContent: 'Paste the message or add a picture first.' })
  const shown = el('div', { className: 'trick-picture', hidden: true })
  const chooser = el('input', { type: 'file', accept: 'image/*', hidden: true, ariaLabel: 'Picture of the message', onchange: () => addPicture(chooser.files[0]) })
  async function addPicture(file) {
    chooser.value = ''
    if (!file) return
    try {
      const canvas = await smallCopy(file, PICTURE_SIDE)
      const url = URL.createObjectURL(await jpeg(canvas))
      dropPicture()
      picture = { canvas, url }
    } catch { return say('This picture could not be opened. Try a screenshot of the message.') }
    hint.hidden = true
    shown.hidden = false
    shown.replaceChildren(el('img', { src: picture.url, ariaLabel: 'Picture of the message' }),
      el('button', { type: 'button', className: 'btn', textContent: 'Remove picture', onclick: () => { dropPicture(); shown.hidden = true; text.focus() } }))
  }
  const form = el('form', { className: 'trick-form', onsubmit: async e => {
    e.preventDefault()
    const message = text.value.trim()
    if (!message && !picture) { hint.hidden = false; return void text.focus() }
    const code = picture ? await qrText(picture.canvas) : ''
    const found = check([message, code].join('\n'))
    // Words inside a picture were not read here: that must not look like a clean result.
    result(message, picture && found.level === 'none' ? { ...found, level: 'unread' } : found)
  } },
  el('div', { className: 'trick-field' }, el('label', { htmlFor: 'trick-text', textContent: 'Paste the strange message or link' }), text),
  shown, hint,
  el('div', { className: 'trick-acts' }, el('button', { className: 'btn primary', textContent: 'Check it' }),
    el('button', { type: 'button', className: 'btn', textContent: 'Add picture', onclick: () => chooser.click() })),
  el('p', { className: 'muted trick-note', textContent: 'Checked on this device. Nothing is sent, saved or opened.' }))
  const start = () => {
    run?.abort()
    dropPicture()
    text.value = ''
    shown.hidden = hint.hidden = true
    view.replaceChildren(form)
    text.focus()
  }

  // ---------- the answer ----------
  function result(message, found, asked = false) {
    const signs = found.signs.slice(0, SHOWN)
    const [face, sentence] = VERDICT[found.level]
    const title = el('h2', { tabIndex: -1, textContent: sentence })
    const status = el('p', { className: 'muted trick-status', role: 'status' })
    const label = found.level === 'unread' ? 'Ask the AI' : 'Ask the AI too'
    const deeper = el('button', { type: 'button', className: 'btn' + (found.level === 'unread' ? ' primary' : ''), textContent: label, onclick: () => askAi(message, found, deeper, status) })
    const step = found.level === 'unread' ? 'Until you know, do not reply, pay or open anything.' : signs.length ? SIGNS[signs[0]][1] : NO_SIGN_STEP
    view.replaceChildren(el('section', { className: 'trick-result is-' + found.level },
      el('div', { className: 'trick-verdict' }, el('span', { className: 'trick-face' }, icon(face, 24)), title),
      signs.length ? el('ul', { className: 'trick-signs', ariaLabel: 'Signs' }, ...signs.map(s => el('li', {}, el('span', { textContent: SIGNS[s][0] }),
        s === 'link' && found.hosts.length ? own('code', { textContent: found.hosts[0].slice(0, 80) }) : ''))) : '',
      el('div', { className: 'trick-step' }, el('strong', { textContent: 'Do this now' }), el('p', { textContent: step }))),
    el('div', { className: 'trick-acts' }, el('button', { type: 'button', className: 'btn' + (found.level === 'unread' ? '' : ' primary'), textContent: 'Check another', onclick: start }), asked ? '' : deeper),
    status,
    el('p', { className: 'muted trick-note', textContent: asked ? 'The AI has checked it too. OCADE can still be wrong.' : 'OCADE can be wrong. Fraud can look honest.' }),
    found.level === 'trick' ? el('p', { className: 'muted trick-note', textContent: 'Already paid in India? Call 1930 now.' }) : '')
    title.focus({ preventScroll: true })
  }
  async function askAi(message, found, button, status) {
    if (run) return
    if (!ctx.online()) return void (status.textContent = 'You are offline. The check on this device still counts.')
    if (!ctx.state.session) return void (status.textContent = 'Sign in to ask the AI. The check on this device still counts.')
    if (!(await ask({ title: 'Send this message to the AI?', ok: 'Send and check',
      text: 'The message and its picture leave this device. They go through OCADE to Google Gemini, or to the provider of your own key. It uses one chat message.' }))) return
    const mine = (run = new AbortController())
    const limit = setTimeout(() => mine.abort('slow'), 60000)
    const label = button.textContent
    button.textContent = 'Checking…'
    button.ariaDisabled = 'true'
    status.textContent = ''
    let problem = 'The AI could not check it now. The check on this device still counts.'
    try {
      const files = picture ? [{ name: 'message.jpg', type: 'image/jpeg', data: await base64(await jpeg(picture.canvas)) }] : undefined
      // No memory, plugins or web search: a stranger's words must not reach anything of the person's.
      const { text: answer } = await ctx.api('chat', { model: 'ocade', memory: false, connectors: false, search: false, messages: [{ role: 'user', text: question(message), files }] }, mine.signal)
      const ai = readAnswer(answer)
      if (ai && button.isConnected) return result(message, together({ ...found, level: found.level === 'unread' ? 'none' : found.level }, ai), true)
      problem = 'The AI gave no clear answer. The check on this device still counts.'
    } catch (e) {
      if (e.status === 429) problem = 'You have used all chat messages for now. The check on this device still counts.'
    } finally {
      clearTimeout(limit)
      if (run === mine) run = null
    }
    button.textContent = label
    button.ariaDisabled = 'false'
    status.textContent = problem
  }

  root.append(chooser, view)
  view.replaceChildren(form)
  const leave = () => { run?.abort(); dropPicture() }
  addEventListener('hashchange', leave, { once: true })
  const { strange } = ctx.state
  if (strange) {
    ctx.state.strange = null
    text.value = String(strange.text || '').slice(0, MAX)
    Promise.resolve(strange.picture && addPicture(strange.picture)).then(() => form.requestSubmit())
  }
}
