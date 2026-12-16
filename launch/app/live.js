// Live: OCADE's own tab. Every agent on every connected device, working right now, in one place: the Swarm's
// coloured cursors gliding on each running task, what each device is doing, and what finished today, with
// one-tap Stop, Run again and Save as recipe. No other assistant shows your own computers working like this.
import { swarmLanes, swarmStage } from './swarm.js'

const LIVE = new Set(['queued', 'running'])
const minutes = ms => (ms < 60000 ? Math.max(1, Math.round(ms / 1000)) + 's' : Math.round(ms / 60000) + 'm')
const took = t => new Date(t.updated_at || t.created_at) - new Date(t.created_at)

export function livePage(root, c) {
  const { el } = c
  const tasks = [...c.state.tasks.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const running = tasks.filter(t => LIVE.has(t.status))
  const today = tasks.filter(t => !LIVE.has(t.status) && Date.now() - new Date(t.created_at) < 864e5)
  const done = today.filter(t => t.status === 'done')
  const device = id => c.state.devices.find(d => d.id === id)

  const stat = (value, label) => el('div', { className: 'live-stat' }, el('strong', { textContent: String(value) }), el('span', { textContent: label }))
  const stats = el('div', { className: 'live-stats' },
    stat(running.length, running.length === 1 ? 'agent task running' : 'agent tasks running'),
    stat(c.state.devices.filter(c.deviceOnline).length + ' / ' + c.state.devices.length, 'devices online'),
    stat(done.length, 'finished today'),
    stat(today.length ? Math.round((done.length / today.length) * 100) + '%' : '–', 'success today'))

  const devices = el('ul', { className: 'live-devices', ariaLabel: 'Devices' }, ...c.state.devices.map(d => {
    const busy = running.filter(t => t.device_id === d.id).length
    return el('li', { className: c.deviceOnline(d) ? 'on' : '' }, el('span', { className: 'live-dot', ariaHidden: 'true' }),
      el('strong', { textContent: d.name }), el('span', { textContent: busy ? `${busy} running` : c.deviceOnline(d) ? 'Ready' : 'Offline' }))
  }))

  const card = t => {
    const d = device(t.device_id)
    const last = t.log?.at(-1)
    return el('article', { className: 'live-task' },
      el('header', {}, el('strong', { textContent: t.goal.slice(0, 140) }),
        el('small', { textContent: `${d?.name || 'Device'} · ${t.status === 'queued' ? 'waiting' : 'working for ' + minutes(Date.now() - new Date(t.created_at))}` })),
      ...swarmStage(t),
      swarmLanes(t).length ? swarmLanes(t)[0] : el('p', { className: 'live-line', textContent: last?.note || last?.action || 'Starting' }),
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small', textContent: 'Stop', onclick: () => c.cancelTask(t) }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Take over', onclick: () => c.cancelTask(t, true) })))
  }

  const recent = el('ul', { className: 'live-recent', ariaLabel: 'Finished today' }, ...today.slice(0, 12).map(t =>
    el('li', { className: t.status },
      el('span', { className: 'live-badge', textContent: { done: 'Done', failed: 'Failed', cancelled: 'Stopped' }[t.status] || t.status }),
      el('div', { className: 'grow' }, el('strong', { textContent: t.goal.slice(0, 120) }),
        el('small', { textContent: `${device(t.device_id)?.name || 'Device'} · ${minutes(took(t))}${t.result ? ' · ' + t.result.replace(/\s+/g, ' ').slice(0, 90) : ''}` })),
      el('button', { type: 'button', className: 'btn small', textContent: 'Run again', onclick: () => c.useRecipe(t.goal) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Save as recipe', onclick: () => c.saveRecipe(t.goal) }))))

  root.append(
    el('div', { className: 'page-head' },
      el('p', { className: 'muted', textContent: 'Every agent on every device, working right now. Each Swarm agent has its own coloured cursor.' })),
    stats,
    c.state.devices.length ? devices : el('p', { className: 'muted' }, 'No devices yet. ', el('a', { href: '#/devices', textContent: 'Connect a computer or phone' }), ' to watch it work here.'),
    el('h3', { textContent: 'Working now' }),
    running.length ? el('div', { className: 'live-grid' }, ...running.map(card))
      : el('div', { className: 'live-idle' }, el('p', { textContent: 'Nothing is running. Give your agents something to do.' }),
        el('button', { type: 'button', className: 'btn primary', textContent: 'Start a task', onclick: () => c.go('#/control') })),
    el('h3', { textContent: 'Finished today' }),
    today.length ? recent : el('p', { className: 'muted', textContent: 'Finished tasks from the last day appear here.' }))
}
