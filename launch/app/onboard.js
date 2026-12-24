// First sign-in: accept the terms (again whenever their version changes), then straight to the first question. Acceptance is
// stored on the server (ocade_app_accept_terms), so it follows the account to every device. The tour never starts by
// itself (DESIGN.md, law 20): it points at where things are when someone opens it from the profile menu.
export async function onboard(ctx) {
  const version = ctx.state.site.terms?.version
  const { data: account } = await ctx.sb.from('ocade_app_accounts').select('terms_version').maybeSingle().then(r => r, () => ({}))
  if (!version || account?.terms_version === version) return
  await termsGate(ctx, version)
  // On a phone the keyboard would cover the suggestions.
  if (matchMedia('(pointer: fine)').matches && ctx.state.route.view === 'online') document.getElementById('prompt').focus()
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
      resolve()
    }
  })
}

const STEPS = [
  ['#prompt', 'Ask anything', 'Write the way you talk. Rough is fine: OCADE works out what you mean.'],
  ['#attach', 'Attach files', 'PDFs, pictures, Word, Excel, PowerPoint and code. Every file is checked for safety first.'],
  ['#mode-switch', 'Online or offline', 'Online uses OCADE\'s cloud AI. Offline runs on this device: private, and unlimited.'],
  ['[data-nav=control]', 'OCADE Control', 'Give your computer a task. Agents plan it, work in parallel, each with its own cursor, and finish it.'],
  ['.open-side', 'Everything else', 'Your chats, files, studios and connected devices are in this menu.'],
  ['[data-action=search]', 'Find anything', 'Search your chats, settings and every tool from one place.']
]

/** A step-by-step spotlight over the real controls; Back, Next, Skip, and arrow keys. */
export function startTour(ctx) {
  const host = document.getElementById('tour')
  const steps = STEPS.filter(([sel]) => {
    const node = document.querySelector(sel)
    const r = node?.checkVisibility() && node.getBoundingClientRect()
    return r && r.width && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight // not in a closed drawer
  })
  if (!steps.length) return
  let at = 0
  const finish = () => {
    host.hidden = true
    host.replaceChildren()
    removeEventListener('keydown', keys)
    removeEventListener('resize', draw)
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
    const [sel, title, text] = steps[at]
    const target = document.querySelector(sel)
    const r = target.getBoundingClientRect()
    const { el } = ctx
    const spot = el('div', { className: 'tour-spot' })
    Object.assign(spot.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' })
    const card = el('div', { className: 'tour-card', role: 'dialog', ariaModal: 'true', ariaLabel: title },
      el('small', { className: 'muted', textContent: `${at + 1} of ${steps.length}` }),
      el('h2', { textContent: title }), el('p', { textContent: text }),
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
