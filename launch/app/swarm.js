// Swarm view: one coloured lane and one animated cursor per agent. The colours match the Companion's
// on-screen cursors (apps/companion/ocade_companion/team.py), so the web view and the desktop agree.
export const SWARM = { Supervisor: '#2a4bd7', Advisor: '#8b5cf6', Monitor: '#f59e0b' }
;['#10b981', '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#ef4444', '#14b8a6', '#a855f7', '#eab308', '#3b82f6']
  .forEach((c, i) => (SWARM['Worker ' + (i + 1)] = c))
const ORDER = Object.keys(SWARM)
const GLIDE_MS = 700
const ARROW = 'M0 0 L0 18 L4.6 13.8 L7.8 21 L10.6 19.8 L7.4 12.8 L13 12.8 Z'

const node = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props)
  n.append(...kids)
  return n
}

/** Each agent's latest step: { text, ok, count } by role, in swarm order. */
export function swarmSteps(t) {
  const latest = new Map()
  for (const s of t?.log || []) {
    const [role, ...rest] = String(s.note || '').split(' · ')
    if (rest.length && SWARM[role]) latest.set(role, { text: rest.join(' · '), ok: s.ok !== false, count: (latest.get(role)?.count || 0) + 1 })
  }
  return [...latest].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
}

export function swarmLanes(t) {
  const steps = swarmSteps(t)
  if (steps.length < 2) return []
  return [node('ul', { className: 'swarm', ariaLabel: 'Swarm agents' }, ...steps.map(([role, s]) => {
    const dot = node('span', { className: 'swarm-dot', ariaHidden: 'true' })
    dot.style.background = SWARM[role]
    return node('li', { className: s.ok ? '' : 'fail' }, dot, node('strong', { textContent: role }), node('span', { textContent: s.text }))
  }))]
}

/** Where an agent's cursor goes for its n-th step: a spread-out, repeatable spot in the stage (percent). */
export function spot(role, n) {
  let h = 2166136261
  for (const c of `${role}:${n}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  // One row per agent (six rows, reused every sixth agent), so labels rarely overlap; x leaves room for the label.
  const row = ORDER.indexOf(role) % 6
  return { x: 4 + ((h >>> 0) % 58), y: 6 + row * 14 + ((h >>> 8) % 4) }
}

// Stages and their cursors' last positions outlive re-renders, so each new step glides from where the
// cursor was instead of jumping. Keyed by task id.
const stages = new Map()

function cursor(role) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '-1 -1 16 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', ARROW)
  path.setAttribute('fill', SWARM[role])
  path.setAttribute('stroke', '#fff')
  path.setAttribute('stroke-width', '1.4')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  const tag = node('span', { className: 'agent-tag', textContent: role })
  tag.style.background = SWARM[role]
  const box = node('div', { className: 'agent-cursor' }, node('span', { className: 'agent-ring', ariaHidden: 'true' }), svg, tag)
  box.dataset.role = role
  box.style.setProperty('--agent', SWARM[role])
  return box
}

/** The live stage: a faint window where each agent's coloured cursor glides to where it works and
 * ripples as it acts. The person's own pointer is never involved; this only shows the agents. */
export function swarmStage(t) {
  const steps = swarmSteps(t)
  if (steps.length < 2 || !t?.id) return []
  let s = stages.get(t.id)
  if (!s) {
    const field = node('div', { className: 'stage-field' })
    const stage = node('div', { className: 'swarm-stage', role: 'img', ariaLabel: 'Swarm agents at work' },
      node('div', { className: 'stage-bar' }, node('i'), node('i'), node('i')), field)
    s = { stage, field, cursors: new Map(), seen: new Map() }
    stages.set(t.id, s)
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const [role, step] of steps) {
    let c = s.cursors.get(role)
    if (!c) {
      c = cursor(role)
      s.cursors.set(role, c)
      s.field.append(c)
    }
    if (s.seen.get(role) === step.count) continue
    const from = s.seen.has(role) ? spot(role, s.seen.get(role)) : spot(role, step.count)
    const to = spot(role, step.count)
    s.seen.set(role, step.count)
    c.style.left = to.x + '%'
    c.style.top = to.y + '%'
    c.classList.toggle('fail', !step.ok)
    c.querySelector('.agent-tag').textContent = `${role} · ${step.text}`
    if (still || !c.animate) continue
    c.animate([{ left: from.x + '%', top: from.y + '%' }, { left: to.x + '%', top: to.y + '%' }],
      { duration: GLIDE_MS, easing: 'cubic-bezier(.22, 1, .36, 1)' })
    c.querySelector('.agent-ring').animate(
      [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(.2)', opacity: .9, offset: .01 }, { transform: 'scale(1.6)', opacity: 0 }],
      { duration: 520, delay: GLIDE_MS * .8, easing: 'ease-out', fill: 'backwards' })
  }
  for (const [role, c] of s.cursors) c.hidden = !steps.some(([r]) => r === role)
  return [s.stage]
}

/** Forget a finished task's stage. */
export function dropStage(id) {
  stages.delete(id)
}
