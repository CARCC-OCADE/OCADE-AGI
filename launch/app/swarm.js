// Swarm view: one coloured lane per agent. The colours match the Companion's
// on-screen cursors (apps/companion/ocade_companion/team.py), so the web view and the desktop agree.
export const SWARM = { Supervisor: '#2a4bd7', Advisor: '#8b5cf6', Monitor: '#f59e0b' }
;['#10b981', '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#ef4444', '#14b8a6', '#a855f7', '#eab308', '#3b82f6']
  .forEach((c, i) => (SWARM['Worker ' + (i + 1)] = c))
const ORDER = Object.keys(SWARM)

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
