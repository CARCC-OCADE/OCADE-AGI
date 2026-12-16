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

/** Where an agent's cursor goes (percent of the stage). A step on a cell ("Filling C4") lands on that cell of
 * the stage's sheet grid; other steps keep the agent in its own lane, so cursors never wander at random. */
export function spot(role, text = '') {
  const cell = /\b([A-Z])([1-9]\d?)\b/.exec(text)
  if (cell) return { x: 6 + (cell[1].charCodeAt(0) - 65) * 11 + 4, y: 8 + Math.min(Number(cell[2]) - 1, 9) * 8.6 + 3 }
  return { x: 74, y: 8 + (ORDER.indexOf(role) % 7) * 12.5 }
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
    // A sheet grid (A to F, rows 1 to 10) where cell work lands, and a lane on the right for other work.
    for (let c = 0; c < 6; c++) {
      const head = node('span', { className: 'grid-col', textContent: String.fromCharCode(65 + c) })
      head.style.left = 6 + c * 11 + '%'
      field.append(head)
    }
    for (let r = 0; r < 10; r++) {
      const head = node('span', { className: 'grid-row', textContent: String(r + 1) })
      head.style.top = 8 + r * 8.6 + '%'
      field.append(head)
    }
    const stage = node('div', { className: 'swarm-stage', role: 'img', ariaLabel: 'Swarm agents at work' },
      node('div', { className: 'stage-bar' }, node('i'), node('i'), node('i')), field)
    s = { stage, field, cursors: new Map(), seen: new Map(), at: new Map() }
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
    const from = s.at.get(role) || spot(role, step.text)
    const to = spot(role, step.text)
    s.seen.set(role, step.count)
    s.at.set(role, to)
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

/** How far a task has come: agents at work, and parts done out of the Supervisor's split (total 0: not split). */
export function progress(t) {
  let total = 0
  const done = new Set()
  const roles = new Set()
  for (const s of t?.log || []) {
    const [role, ...rest] = String(s.note || '').split(' · ')
    if (!rest.length || !SWARM[role]) continue
    roles.add(role)
    const split = /^Split into (\d+) parts/.exec(rest.join(' · '))
    if (role === 'Supervisor' && split) total = Number(split[1])
    if (role.startsWith('Worker') && rest.join(' · ') === 'Done') done.add(role)
  }
  return { agents: Math.max(roles.size, 1), done: done.size, total }
}
