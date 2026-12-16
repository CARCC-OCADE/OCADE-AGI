// The form-fill side panel. When an OCADE Control agent meets a form that needs the person's own details, it
// sends the form's fields (labels, types, dropdown options) and waits; this panel mirrors them so the person types
// or speaks every answer in one place, then the agent fills the real form. Answers can be remembered on this
// device (never on the server) to prefill the next form.
import { icon } from './icons.js'

const MEMORY = 'ocade.formMemory'
const remembered = () => JSON.parse(localStorage.getItem(MEMORY) || '{}')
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
  if (shownFor === task.id) return // keep what the person is typing
  shownFor = task.id
  const { el, say, sb } = ctx
  const memory = remembered()
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  const inputs = []
  const fields = (task.form.fields || []).map((f, i) => {
    const id = 'ff-' + i
    const type = ['text', 'email', 'tel', 'number', 'date', 'select', 'textarea', 'checkbox'].includes(f.type) ? f.type : 'text'
    const value = f.value || memory[keyOf(f)] || ''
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
      for (const [f, input] of inputs) if (input.type !== 'checkbox' && input.value.trim() && !/password|card|cvv|otp|pin/i.test(f.label + f.name)) m[keyOf(f)] = input.value.trim()
      localStorage.setItem(MEMORY, JSON.stringify(m))
    }
    const { data, error } = await sb.rpc('ocade_app_answer_form', { p_task: task.id, p_answers: answers })
    if (error || !data) return say('The details could not be sent. The task may have stopped.')
    panel.hidden = true
    say('Sent. OCADE is filling the form.')
  } },
  ...fields,
  el('label', { className: 'check' }, keep, el('span', { textContent: 'Remember these details on this device (never passwords or card numbers)' })),
  el('div', { className: 'row end' }, el('button', { type: 'submit', className: 'btn primary', textContent: 'Send to OCADE' })))
  panel.replaceChildren(
    el('header', { className: 'ff-head' }, el('div', {}, el('h2', { id: 'form-title', textContent: task.form.title || 'Details needed' }),
      el('p', { className: 'muted', textContent: 'OCADE is filling a form for “' + task.goal.slice(0, 80) + '”. Type or speak your answers; it fills them in.' })),
    el('button', { type: 'button', className: 'icon-btn', ariaLabel: 'Hide panel', title: 'Hide (the task keeps waiting)', onclick: () => { panel.hidden = true } }, icon('close', 17))),
    form)
  panel.hidden = false
  panel.querySelector('input,select,textarea')?.focus()
}

/** Shows the panel again after the person hid it. */
export function reopenFormPanel(ctx, task) {
  shownFor = ''
  renderFormPanel(ctx, [task])
}
