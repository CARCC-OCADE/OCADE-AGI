// First sign-in: accept the terms (again whenever their version changes), opt in to notifications, then a short
// tour that points at where things are. Acceptance is stored on the server (ocade_app_accept_terms), so it follows
// the account to every device; the tour is shown once per account.
import { setPref } from './store.js'

/** Resolves true when it showed anything, so the caller does not stack another prompt on top. */
export async function onboard(ctx) {
  const { sb, state } = ctx
  const version = state.site.terms?.version
  const { data: account } = await sb.from('ocade_app_accounts').select('terms_version,tour_done').maybeSingle().then(r => r, () => ({}))
  let shown = false
  if (version && account?.terms_version !== version) {
    await termsGate(ctx, version)
    shown = true
  }
  if (!account?.tour_done && !localStorage.getItem('ocade.toured.' + state.account.id)) {
    startTour(ctx)
    shown = true
  }
  return shown
}

function termsGate(ctx, version) {
  const d = document.getElementById('terms-dialog')
  const agree = document.getElementById('terms-agree')
  const accept = document.getElementById('terms-accept')
  agree.checked = false
  accept.disabled = true
  agree.onchange = () => { accept.disabled = !agree.checked }
  d.dataset.locked = 'true' // Escape does not dismiss it: the terms must be answered
  d.oncancel = e => e.preventDefault()
  d.showModal()
  return new Promise(resolve => {
    d.onclose = async () => {
      if (!agree.checked) return d.showModal()
      delete d.dataset.locked
      await ctx.sb.rpc('ocade_app_accept_terms', { p_version: version }).then(() => {}, () => {})
      if (document.getElementById('terms-notify').checked && 'Notification' in globalThis) {
        setPref('notify', true)
        if (Notification.permission === 'default') Notification.requestPermission().catch(() => {})
      }
      resolve()
    }
  })
}

// On a phone the tour is short: the steps marked `true`, and no keyboard shortcuts.
const onPhone = () => matchMedia('(pointer: coarse), (max-width: 700px)').matches
const STEPS = [
  ['#new-chat', 'Start fresh', 'A new chat any time.', true, ' Shortcut: Ctrl+Shift+O.'],
  ['#mode-switch', 'Online or offline', 'Online uses OCADE\'s cloud AI. Offline runs on this device: private, and unlimited.', true],
  ['#prompt', 'Ask anything', 'Write the way you talk. Rough is fine: OCADE works out what you mean.', true],
  ['#enhance', 'The magic pen', 'Turns a rough idea into a clear, complete prompt before you send it.'],
  ['#attach', 'Attach files', 'PDFs, pictures, Word, Excel, PowerPoint and code. Every file is checked for safety first.', true],
  ['[data-nav=control]', 'OCADE Control', 'Give your computer a task. Agents plan it, work in parallel, each with its own cursor, and finish it.', true],
  ['#meter', 'Your usage', 'How much of this window you have used, as a percentage. It refills every 6 h 28 min.'],
  ['#talk', 'Talk to OCADE', 'A hands-free voice conversation, and spoken commands for your computer.'],
  ['#bell', 'Updates', 'News from the OCADE team and finished tasks land here.'],
  ['[data-nav=settings]', 'Make it yours', 'Your own API key, memory, connectors, voice and appearance live in Settings.']
]

/** A step-by-step spotlight over the real controls; Back, Next, Skip, and arrow keys. */
export function startTour(ctx) {
  const host = document.getElementById('tour')
  const steps = STEPS.filter(([sel, , , short]) => {
    if (onPhone() && !short) return false
    const node = document.querySelector(sel)
    return node && !node.hidden && node.offsetParent !== null
  })
  if (!steps.length) return
  let at = 0
  const finish = () => {
    host.hidden = true
    host.replaceChildren()
    removeEventListener('keydown', keys)
    removeEventListener('resize', draw)
    localStorage.setItem('ocade.toured.' + ctx.state.account.id, '1')
    ctx.sb.rpc('ocade_app_tour_done').then(() => {}, () => {})
  }
  const keys = e => {
    if (e.key === 'Escape') finish()
    else if (e.key === 'ArrowRight') move(1)
    else if (e.key === 'ArrowLeft') move(-1)
  }
  const move = by => {
    at += by
    if (at >= steps.length) return finish()
    at = Math.max(0, at)
    draw()
  }
  function draw() {
    const [sel, title, text, , shortcut = ''] = steps[at]
    const target = document.querySelector(sel)
    const r = target.getBoundingClientRect()
    const { el } = ctx
    const spot = el('div', { className: 'tour-spot' })
    Object.assign(spot.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' })
    const card = el('div', { className: 'tour-card', role: 'dialog', ariaModal: 'true', ariaLabel: title },
      el('small', { className: 'muted', textContent: `${at + 1} of ${steps.length}` }),
      el('h2', { textContent: title }), el('p', { textContent: onPhone() ? text : text + shortcut }),
      el('div', { className: 'row between' },
        el('button', { type: 'button', className: 'link-btn', textContent: 'Skip tour', onclick: finish }),
        el('div', { className: 'row' },
          at ? el('button', { type: 'button', className: 'btn small', textContent: 'Back', onclick: () => move(-1) }) : '',
          el('button', { type: 'button', className: 'btn small primary', textContent: at === steps.length - 1 ? 'Done' : 'Next', onclick: () => move(1) }))))
    const below = r.bottom + 220 < innerHeight
    Object.assign(card.style, {
      left: Math.max(12, Math.min(innerWidth - 332, r.left)) + 'px',
      top: (below ? r.bottom + 14 : Math.max(12, r.top - 200)) + 'px'
    })
    host.replaceChildren(spot, card)
    host.hidden = false
    card.querySelector('.primary').focus()
  }
  addEventListener('keydown', keys)
  addEventListener('resize', draw)
  draw()
}
