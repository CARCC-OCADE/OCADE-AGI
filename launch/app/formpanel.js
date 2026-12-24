// The floating form-fill window. When an OCADE Control agent meets a form that needs the person's own details,
// it sends the form's fields (labels, types, dropdown options) and waits; this window mirrors them so the person
// types or speaks every answer in one place, then confirms and the agent fills the real form.
// It floats free of the page: draggable anywhere, and "Pop out" lifts it into an always-on-top window of its own
// (Document Picture-in-Picture) that stays over other apps while the agent works. "Answer by voice" reads each
// question aloud and listens, then asks to confirm. Answers can be remembered on this device (never the server).
import { icon } from './icons.js'

const MEMORY = 'ocade.formMemory'
const remembered = () => JSON.parse(localStorage.getItem(MEMORY) || '{}')
// Never kept: passwords, codes and card details, in the languages of the app. When in doubt a field counts as secret.
const SECRET = /pass(word|code|phrase|wort)?\b|\bpin\b|\botp\b|\bcv[vc]2?\b|\bcard|\bcode\b|secret|token|\bkey\b|contrase|senha|mot de passe|code|karte|carte|tarjeta|cart[ãa]o|парол|код|पासवर्ड|पासकोड|कूटशब्द|पिन|ओटीपी|कोड|कार्ड|সংকেত|পাসওয়ার্ড|পিন|কোড|কার্ড|கடவுச்சொல்|குறியீடு|பின்|அட்டை|పాస్‌?వర్డ్|పిన్|కోడ్|కార్డ్|ಪಾಸ್‌?ವರ್ಡ್|ಪಿನ್|ಕೋಡ್|ಕಾರ್ಡ್|പാസ്‌?വേഡ്|പിൻ|കോഡ്|കാർഡ്|પાસવર્ડ|પિન|કોડ|કાર્ડ|ਪਾਸਵਰਡ|ਪਿੰਨ|ਕੋਡ|ਕਾਰਡ|کوڈ|پاس ?ورڈ|كلمة|رمز|بطاقة|پن|密码|密碼|验证码|驗證碼|卡号|暗証|パスワード|コード|カード|비밀번호|코드|카드/iu
const POSTAL = /post(al)? ?code|zip|country code|पिन ?कोड|area code/i // an address is not a secret
const secret = f => f.type === 'password' || (SECRET.test(`${f.label || ''} ${f.name || ''}`) && !POSTAL.test(f.label || f.name || ''))
const keyOf = f => String(f.label || f.name).trim().toLowerCase()
let shownFor = ''

/** Opens the panel for the first running task waiting on a form, or closes it when none is. */
export function renderFormPanel(ctx, tasks) {
  const panel = document.getElementById('form-panel')
  const task = [...tasks].find(t => t.status === 'running' && t.form && !t.answers)
  if (!task) {
    panel.hidden = true
    shownFor = ''
    return
  }
  const question = task.id + (task.form.id || '')
  if (shownFor === question) return // keep what the person is typing
  shownFor = question
  const { el, say, sb } = ctx
  if (DECISIONS[task.form.kind]) return decision(ctx, panel, task)
  const memory = remembered()
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  const inputs = []
  const fields = (task.form.fields || []).map((f, i) => {
    const id = 'ff-' + i
    const type = ['text', 'email', 'tel', 'number', 'date', 'select', 'textarea', 'checkbox'].includes(f.type) ? f.type : 'text'
    const value = f.value || (secret(f) ? '' : memory[keyOf(f)]) || ''
    let input
    if (type === 'select') input = el('select', { id, required: Boolean(f.required) }, el('option', { value: '', textContent: 'Choose…' }),
      ...(f.options || []).map(o => el('option', { value: o, textContent: o, selected: o === value })))
    else if (type === 'textarea') input = el('textarea', { id, rows: 3, value, required: Boolean(f.required) })
    else if (type === 'checkbox') input = el('input', { id, type: 'checkbox', checked: value === true || value === 'true' })
    else input = el('input', { id, type, value, required: Boolean(f.required), autocomplete: 'on' })
    inputs.push([f, input])
    const mic = Recognition && ['text', 'email', 'tel', 'textarea', 'number'].includes(type)
      ? el('button', { type: 'button', className: 'icon-btn small', ariaLabel: 'Say ' + (f.label || f.name), title: 'Speak this answer', onclick: e => {
        const rec = new Recognition()
        rec.lang = navigator.language
        e.currentTarget.classList.add('listening')
        const btn = e.currentTarget
        rec.onresult = r => { input.value = r.results[0][0].transcript.trim(); input.dispatchEvent(new Event('input')) }
        rec.onend = () => btn.classList.remove('listening')
        rec.start()
      } }, icon('mic', 16))
      : ''
    return el('div', { className: 'ff-field' + (type === 'checkbox' ? ' ff-check' : '') },
      el('label', { htmlFor: id, textContent: (f.label || f.name) + (f.required ? ' *' : '') }),
      el('div', { className: 'ff-input' }, input, mic),
      f.hint ? el('small', { className: 'muted', textContent: f.hint }) : '')
  })
  const keep = el('input', { type: 'checkbox', id: 'ff-keep', checked: true })
  const form = el('form', { className: 'ff-form', onsubmit: async e => {
    e.preventDefault()
    const answers = {}
    for (const [f, input] of inputs) answers[f.name] = input.type === 'checkbox' ? input.checked : input.value.trim()
    if (keep.checked) {
      const m = remembered()
      for (const [f, input] of inputs) if (input.type !== 'checkbox' && input.value.trim() && !secret(f)) m[keyOf(f)] = input.value.trim()
      localStorage.setItem(MEMORY, JSON.stringify(m))
    }
    const { data, error } = await sb.rpc('ocade_app_answer_form', { p_task: task.id, p_answers: { ...answers, _form: task.form.id } })
    if (error || !data) return say('The details could not be sent. The task may have stopped.')
    panel.hidden = true
    say('Sent. OCADE is filling the form.')
  } },
  ...fields,
  el('label', { className: 'check' }, keep, el('span', { textContent: 'Remember these details on this device (never passwords or card numbers)' })),
  el('div', { className: 'row end' },
    Recognition && 'speechSynthesis' in globalThis ? el('button', { type: 'button', className: 'btn', textContent: 'Answer by voice', onclick: () => byVoice(inputs, form, Recognition, say) }) : '',
    el('button', { type: 'submit', className: 'btn primary', textContent: 'Confirm and fill' })))
  panel.replaceChildren(
    el('header', { className: 'ff-head' }, el('div', {}, el('h2', { id: 'form-title', textContent: task.form.title || 'Details needed' }),
      el('p', { className: 'muted', textContent: 'OCADE is filling a form for “' + task.goal.slice(0, 80) + '”. Type or speak your answers; it fills them in.' })),
    el('div', { className: 'row' },
      globalThis.documentPictureInPicture ? el('button', { type: 'button', className: 'icon-btn', ariaLabel: 'Pop out', title: 'Pop out: float above every app', onclick: () => popOut(panel) }, icon('external', 17)) : '',
      el('button', { type: 'button', className: 'icon-btn', ariaLabel: 'Hide panel', title: 'Hide (the task keeps waiting)', onclick: () => { panel.hidden = true } }, icon('close', 17)))),
    form)
  panel.hidden = false
  draggable(panel)
  panel.querySelector('input,select,textarea')?.focus()
}

// Questions with a yes or no: Allow or Deny one action, tick a list of changes, or "I did it myself".
const DECISIONS = { approve: ['Deny', 'Allow once'], preview: ['Cancel all', 'Run ticked steps'], hand_over: ['Stop this step', 'Continue'] }
function decision(ctx, panel, task) {
  const { el, say, sb } = ctx
  const { kind, title, text, app, fields = [] } = task.form
  const [no, yes] = DECISIONS[kind]
  const ticks = fields.map(f => el('input', { type: 'checkbox', id: 'ff-' + f.name, name: f.name, checked: f.value !== false }))
  const answer = async decided => {
    // The question's id goes along, so a second click can never answer the question after it.
    const answers = { decision: decided, _form: task.form.id, ...Object.fromEntries(ticks.map(t => [t.name, t.checked])) }
    const { data, error } = await sb.rpc('ocade_app_answer_form', { p_task: task.id, p_answers: answers })
    if (error || !data) return say('Your answer could not be sent. The task may have stopped.')
    panel.hidden = true
    say({ deny: 'OCADE will not do that.', always: `OCADE may use ${app} from now on.`, allow: kind === 'approve' ? 'Allowed this time.' : 'OCADE goes on.' }[decided])
  }
  const go = el('button', { type: 'button', className: 'btn primary', textContent: yes, onclick: () => answer('allow') })
  // Running nothing is what "Cancel all" is for.
  const count = () => { go.disabled = ticks.length > 0 && !ticks.some(t => t.checked) }
  const all = value => { for (const t of ticks) t.checked = value; count() }
  for (const t of ticks) t.onchange = count
  panel.replaceChildren(
    el('header', { className: 'ff-head' }, el('div', {}, el('h2', { id: 'form-title', textContent: title }), el('p', { className: 'muted', textContent: text || '' })),
      el('button', { type: 'button', className: 'icon-btn', ariaLabel: 'Hide panel', title: 'Hide (the task keeps waiting)', onclick: () => { panel.hidden = true } }, icon('close', 17))),
    el('div', { className: 'ff-form' },
      ticks.length > 3 ? el('div', { className: 'row' }, el('button', { type: 'button', className: 'link-btn', textContent: 'Tick all', onclick: () => all(true) }), el('button', { type: 'button', className: 'link-btn', textContent: 'Untick all', onclick: () => all(false) })) : '',
      ...ticks.map((t, i) => el('label', { className: 'check ff-change' }, t, el('span', { textContent: fields[i].label }))),
      el('div', { className: 'row end' }, el('button', { type: 'button', className: 'btn', textContent: no, onclick: () => answer('deny') }),
        kind === 'approve' && app ? el('button', { type: 'button', className: 'btn', textContent: 'Always allow', onclick: () => answer('always') }) : '',
        go)))
  count()
  panel.hidden = false
  draggable(panel)
  // Deny has the focus: an Enter meant for something else must never allow an action.
  panel.querySelector('.row.end .btn').focus()
}

/** Drag the window by its header; it stays inside the viewport. */
function draggable(panel) {
  const head = panel.querySelector('.ff-head')
  head.onpointerdown = e => {
    if (e.target.closest('button') || panel.ownerDocument !== document) return
    const box = panel.getBoundingClientRect()
    const dx = e.clientX - box.left
    const dy = e.clientY - box.top
    head.setPointerCapture(e.pointerId)
    head.onpointermove = m => {
      panel.style.left = Math.max(0, Math.min(innerWidth - box.width, m.clientX - dx)) + 'px'
      panel.style.top = Math.max(0, Math.min(innerHeight - 60, m.clientY - dy)) + 'px'
      panel.style.right = panel.style.bottom = 'auto'
    }
    head.onpointerup = () => (head.onpointermove = null)
  }
}

/** Moves the window into an always-on-top Picture-in-Picture window, and back when that closes. */
async function popOut(panel) {
  const pip = await globalThis.documentPictureInPicture.requestWindow({ width: 420, height: 640 })
  for (const sheet of document.styleSheets) {
    try {
      const style = pip.document.createElement('style')
      style.textContent = [...sheet.cssRules].map(r => r.cssText).join('\n')
      pip.document.head.append(style)
    } catch {}
  }
  pip.document.documentElement.className = document.documentElement.className
  for (const a of ['data-theme', 'data-glass', 'dir', 'lang']) if (document.documentElement.hasAttribute(a)) pip.document.documentElement.setAttribute(a, document.documentElement.getAttribute(a))
  panel.classList.add('popped')
  pip.document.body.append(panel)
  pip.addEventListener('pagehide', () => {
    panel.classList.remove('popped')
    document.body.append(panel)
  })
}

const voice = () => speechSynthesis.getVoices().find(v => /female|zira|samantha|aria|jenny|google uk english female|victoria|karen/i.test(v.name)) || null
function speak(text) {
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text)
    u.voice = voice()
    u.onend = u.onerror = resolve
    speechSynthesis.speak(u)
  })
}
function listen(Recognition) {
  return new Promise(resolve => {
    const rec = new Recognition()
    rec.lang = navigator.language
    let heard = ''
    rec.onresult = r => (heard = r.results[0][0].transcript.trim())
    rec.onend = () => resolve(heard)
    rec.onerror = () => resolve('')
    rec.start()
  })
}
/** Reads each empty question aloud, fills in what it hears, then asks to confirm and sends. */
async function byVoice(inputs, form, Recognition, say) {
  for (const [f, input] of inputs) {
    if (input.type === 'checkbox' || input.value || /password|card|cvv|otp|pin/i.test(f.label + f.name)) continue
    input.focus()
    await speak(f.label || f.name)
    const heard = await listen(Recognition)
    if (!heard) continue
    if (input.tagName === 'SELECT') {
      const option = [...input.options].find(o => o.value && o.text.toLowerCase().includes(heard.toLowerCase()))
      if (option) input.value = option.value
    } else input.value = heard
    input.dispatchEvent(new Event('input'))
  }
  await speak('Say confirm to send, or cancel to check first.')
  const answer = (await listen(Recognition)).toLowerCase()
  if (/confirm|yes|send|submit|haan|ok/.test(answer)) form.requestSubmit()
  else say('Not sent. Check the answers, then press Confirm and fill.')
}

/** Shows the panel again after the person hid it. */
export function reopenFormPanel(ctx, task) {
  shownFor = ''
  renderFormPanel(ctx, [task])
}
