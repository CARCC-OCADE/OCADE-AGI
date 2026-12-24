// The pages around OCADE Control: Permissions, Activity (with the time machine), and Skills (saved skills, teaching,
// automations, Ask my PC). They read and change the person's own data through row-level security, or ask one of
// their computers to act (device-actions.js).
import { actions } from './ui.js'
import { icon } from './icons.js'
import { computers, run } from './device-actions.js'
import { isInstalled, platform } from './install.js'
import { pushState, setPush } from './notify.js'
import { answer, busy, load } from './loading.js'

let c
const h = (...a) => c.el(...a)
const button = (text, onclick, cls = 'btn small', extra = {}) => h('button', { type: 'button', className: cls, textContent: text, onclick, ...extra })
const rows = (...kids) => h('div', { className: 'rows' }, ...kids)
const section = (title, ...kids) => h('section', { className: 'section' }, h('h2', { textContent: title }), ...kids)
const line = (title, detail, ...end) => h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: title }), detail ? h('small', { textContent: detail }) : ''), ...end)
const empty = (title, text, action) => h('div', { className: 'empty-state' }, h('strong', { textContent: title }), h('p', { textContent: text }), action || '')
/** Runs a button's work with the button busy, and says what went wrong in the person's words. */
const working = (label, work, cls, extra) => button(label, e => busy(e.currentTarget, work).catch(error => c.say(error.message)), cls, extra)
/** Offline or signed out: one sentence instead of a page of errors. */
const needsNet = root => {
  if (c.state.session && navigator.onLine) return false
  root.append(empty('You are offline', 'This page needs the internet. Saved skills still run from the tray icon on your computer.'))
  return true
}
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

// ---------- Permissions ----------
const settingsSteps = { ios: 'Settings app, Apps, Safari (or OCADE on the Home Screen)', android: 'Browser menu, Settings, Site settings, ocade.in', mac: 'Browser settings, Websites (or the icon beside the address)',
  windows: 'The icon beside the web address, then Site settings', linux: 'The icon beside the web address, then Site settings' }
const query = name => navigator.permissions?.query({ name }).then(p => p.state, () => 'prompt') ?? Promise.resolve('prompt')
const media = kind => async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true })
  for (const t of stream.getTracks()) t.stop()
}
// Each browser permission: why OCADE wants it, whether this browser has it, its state now, and how to ask.
const BROWSER = [
  { id: 'notifications', glyph: 'bell', title: 'Notifications', why: 'Tells you when a task is done, failed or needs your answer.', has: () => 'Notification' in globalThis,
    state: () => (Notification.permission === 'default' ? 'prompt' : Notification.permission), ask: () => setPush(c, true), deny: () => setPush(c, false) },
  { id: 'microphone', glyph: 'mic', title: 'Microphone', why: 'Lets you speak a message or a task instead of typing.', has: () => Boolean(navigator.mediaDevices?.getUserMedia), state: () => query('microphone'), ask: media('audio') },
  { id: 'camera', glyph: 'image', title: 'Camera', why: 'Only when you choose to take a photo for a chat.', has: () => Boolean(navigator.mediaDevices?.getUserMedia), state: () => query('camera'), ask: media('video') },
  { id: 'location', glyph: 'link', title: 'Location', why: 'Only when you ask about places near you. It is never stored.', has: () => 'geolocation' in navigator, state: () => query('geolocation'),
    ask: () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject)) },
  { id: 'files', glyph: 'files', title: 'Files', why: 'OCADE sees only the files you attach. It cannot browse this device.', has: () => true, state: () => 'each time' },
  { id: 'clipboard', glyph: 'copy', title: 'Clipboard', why: 'Copies an answer when you select Copy. It does not read your clipboard.', has: () => Boolean(navigator.clipboard), state: () => 'each time' }
]
const STATE = { granted: ['Allowed', 'ok'], allowed: ['Allowed', 'ok'], denied: ['Denied', 'bad'], prompt: ['Not asked yet', ''], 'each time': ['You choose each time', ''], 'not needed': ['Not needed', ''], unsupported: ['Not available here', ''] }
const pill = state => h('span', { className: 'pill ' + (STATE[state]?.[1] || ''), textContent: STATE[state]?.[0] || state })
const denied = () => JSON.parse(localStorage.getItem('ocade.denied') || '[]')
/** "Deny" in OCADE: a browser does not let a page take a permission back, so OCADE stops using it and says so. */
const allowedHere = id => !denied().includes(id)
const setDenied = (id, off) => localStorage.setItem('ocade.denied', JSON.stringify(off ? [...new Set([...denied(), id])] : denied().filter(x => x !== id)))

async function browserRow(p, redraw) {
  const has = p.has()
  const real = has ? await p.state() : 'unsupported'
  const off = !allowedHere(p.id)
  const state = off && real !== 'unsupported' ? 'denied' : real
  const allow = async () => {
    setDenied(p.id, false)
    // The browser itself said no earlier: only its own settings can change that.
    if (real === 'denied') { redraw(); return c.say(`Your browser blocks this for ocade.in. To allow it: ${settingsSteps[platform()]}.`) }
    try { await p.ask?.() } catch { c.say(`Not allowed. You can change it later: ${settingsSteps[platform()]}.`) }
    redraw()
  }
  const deny = async () => { setDenied(p.id, true); await p.deny?.(); c.say(`${p.title} is off in OCADE. Everything else keeps working.`); redraw() }
  // One switch says what is so and changes it. The browser itself asks when it goes on for the first time.
  const pick = h('input', { type: 'checkbox', className: 'switch', id: 'perm-' + p.id, ariaLabel: p.title, checked: state === 'granted' || state === 'each time', onchange: () => (pick.checked ? allow() : deny()) })
  return h('div', { className: 'permission' }, icon(p.glyph, 18), h('label', { className: 'grow', htmlFor: 'perm-' + p.id }, h('span', { textContent: p.title }), h('small', { textContent: p.why }),
    real === 'denied' ? h('small', { textContent: 'To change it: ' + settingsSteps[platform()] + '.' }) : ''), pill(state), has ? pick : '')
}
// Permissions that live on a device OCADE controls. Its own settings page is one press away.
const DEVICE = {
  screen: ['monitor', 'Screen', 'Reads window text and buttons so OCADE can find them. A picture is taken only as the last resort, after asking you.'],
  accessibility: ['control', 'Accessibility', 'Presses buttons and fills fields by their name, without your mouse.'],
  files: ['files', 'Files', 'Works in your OCADE folder. Other folders are read only when you ask.'],
  notifications: ['bell', 'Notifications', 'Shows that OCADE is working on this device, with Stop.'],
  startup: ['refresh', 'Start with this device', 'Keeps OCADE ready for tasks after a restart.'],
  restricted: ['shield', 'Restricted settings', 'Android asks for this when an app does not come from the Play Store.'],
  battery: ['offline', 'Run in the background', 'Lets the phone answer tasks while its screen is off.']
}
function deviceRows(d) {
  const states = d.state?.permissions || {}
  const known = Object.keys(DEVICE).filter(k => k in states)
  if (!known.length) return h('p', { className: 'muted', textContent: 'This device has not reported its permissions yet. Update OCADE on it, then open it once.' })
  return rows(...known.map(k => {
    const [glyph, title, why] = DEVICE[k]
    const open = working('Open settings', async () => c.say(await run(c, d.id, 'settings', { name: k })), 'btn small', { ariaLabel: `Open settings: ${title} on ${d.name}`, disabled: !c.deviceOnline(d) })
    return h('div', { className: 'permission' }, icon(glyph, 18), h('div', { className: 'grow' }, h('span', { textContent: title }), h('small', { textContent: why })), pill(states[k]), states[k] === 'not needed' ? '' : open)
  }))
}
const RULES = { always: 'Always allow', deny: 'Deny' }
function appRules(box) {
  const draw = (data, again) => {
    const save = async (app, rule) => {
      const { error: bad } = await c.sb.from('ocade_app_rules').upsert({ app, rule })
      if (bad) return c.say('That was not saved. Check your connection and try again.')
      return again()
    }
    const name = h('input', { id: 'rule-app', maxLength: 80, placeholder: 'For example: outlook, or bank.example', required: true })
    const rule = h('select', { id: 'rule-rule', ariaLabel: 'Rule' }, ...Object.entries(RULES).map(([value, textContent]) => h('option', { value, textContent })))
    return [
      data.length ? rows(...data.map(r => {
        const pick = h('select', { ariaLabel: 'Rule for ' + r.app, onchange: () => save(r.app, pick.value) }, ...Object.entries(RULES).map(([value, textContent]) => h('option', { value, textContent, selected: value === r.rule })))
        return line(r.app, '', pick, button('Ask me again', async () => { await c.sb.from('ocade_app_rules').delete().eq('app', r.app); await again() }, 'btn small', { ariaLabel: `Ask me again about ${r.app}` }))
      })) : empty('No app rules yet', 'OCADE asks the first time a task needs an app. Your “Always allow” answers appear here.'),
      h('form', { className: 'toolbar', onsubmit: e => { e.preventDefault(); save(name.value.trim().toLowerCase(), rule.value) } }, h('label', { htmlFor: 'rule-app', textContent: 'App or site' }), name, rule, h('button', { className: 'btn small', textContent: 'Add rule' }))]
  }
  return load(box, { key: 'rules', what: 'Reading your app rules…', size: data => data.length, get: () => answer(c.sb.from('ocade_app_rules').select('app,rule').order('app')), draw })
}
/** What this browser lets OCADE use: a part of Settings, Privacy. */
export function browserPermissions(ctx) {
  c = ctx
  const here = h('div', { className: 'rows', id: 'permissions-here' })
  const redraw = async () => {
    const all = await Promise.all(BROWSER.map(p => browserRow(p, redraw)))
    const held = here.contains(document.activeElement) && document.activeElement.id
    here.replaceChildren(...all)
    if (held) document.getElementById(held)?.focus({ preventScroll: true })
  }
  redraw()
  return section(isInstalled() ? 'This app may use' : 'This browser may use', h('p', { className: 'muted', textContent: 'OCADE asks only when a feature needs it. Saying no to one never stops the others.' }), here)
}
export async function permissionsPage(root, ctx) {
  c = ctx
  const apps = h('div', { className: 'section' })
  root.append(h('div', { className: 'page-head' }, h('p', { className: 'muted', textContent: 'Which apps OCADE Control may use, and what each device lets it do.' })))
  const browser = section('Microphone, camera and more in this browser', rows(line('This browser', 'Notifications, microphone, camera, location, files and clipboard.', h('a', { className: 'btn small', href: '#/settings/privacy', textContent: 'Review' }))))
  if (needsNet(root)) return root.append(browser)
  root.append(section('Apps OCADE may control', h('p', { className: 'muted', textContent: 'For each app: Allow once, Always allow or Deny. OCADE always asks before paying, deleting, sending, changing a password or using administrator rights, whatever you choose here.' }), apps))
  await appRules(apps) // what stands below it comes after it, so nothing on the page is pushed down
  if (await devicesHere(root)) root.append(...c.state.devices.map(d => section(d.name, deviceRows(d))), browser)
}

// ---------- Activity ----------
const KINDS = { device_connected: ['devices', 'Device connected'], device_removed: ['devices', 'Device removed'], task_sent: ['control', 'Task sent'], task_done: ['check', 'Task finished'], task_failed: ['alert', 'Task failed'],
  task_cancelled: ['stop', 'Task stopped'], rule_always: ['shield', 'App always allowed'], rule_deny: ['shield', 'App denied'], rule_removed: ['shield', 'App rule removed'], session_ended: ['logout', 'Browser signed out'], revoked_everything: ['logout', 'Everything disconnected'] }
const readable = (kind, detail) => {
  if (!kind.startsWith('task_') || !detail.startsWith('{')) return detail
  return 'An action on the device itself'
}
export async function activityPage(root, ctx, id) {
  c = ctx
  const tabs = h('div', { className: 'seg', role: 'tablist', ariaLabel: 'Activity views' }, ...[['', 'Log'], ['time', 'Time machine']].map(([view, text]) =>
    h('a', { role: 'tab', href: '#/activity' + (view && '/' + view), textContent: text, ariaSelected: String((id || '') === view) })))
  root.append(h('div', { className: 'page-head' }, h('p', { className: 'muted', textContent: 'Everything OCADE did for you, on every device.' }), tabs))
  if (needsNet(root)) return
  if (id === 'time') return timeMachine(root)
  const box = h('div')
  root.append(box)
  return load(box, { key: 'activity', what: 'Reading your activity…', n: 5, size: data => data.length,
    get: () => answer(c.sb.from('ocade_app_activity').select('id,device,kind,detail,created_at').order('id', { ascending: false }).limit(200)),
    draw: data => (data.length ? rows(...data.map(a => {
      const [glyph, title] = KINDS[a.kind] || ['history', a.kind.replaceAll('_', ' ')]
      return h('div', {}, icon(glyph, 18), h('div', { className: 'grow' }, h('span', { textContent: title }), h('small', { textContent: [a.device, readable(a.kind, a.detail), when(a.created_at)].filter(Boolean).join(' · ') })))
    })) : empty('Nothing yet', 'Connect a device and send it a task. Each step of its life shows up here.', h('a', { className: 'btn small primary', href: '#/control', textContent: 'Send a task' }))) })
}
function picker(onpick) {
  const list = computers(c)
  const saved = localStorage.getItem('ocade.skillsDevice')
  const now = list.find(d => d.id === saved) || list.find(d => c.deviceOnline(d)) || list[0]
  const select = h('select', { id: 'computer', ariaLabel: 'Computer', onchange: () => { localStorage.setItem('ocade.skillsDevice', select.value); onpick() } },
    ...list.map(d => h('option', { value: d.id, textContent: `${d.name} · ${c.deviceOnline(d) ? 'online' : 'offline'}`, selected: d === now })))
  return { select, now: () => list.find(d => d.id === select.value) }
}
/** False when the page was left while the device list was loading. */
async function devicesHere(root) {
  if (!c.state.devicesRead) {
    const wait = h('div')
    root.append(wait)
    await new Promise(found => load(wait, { what: 'Looking for your devices…', n: 4, get: c.knowDevices, draw: () => { found(); return [] } }))
    wait.remove()
  }
  return root.isConnected
}
/** Not the same as having none: the person must not connect again what is only out of reach. */
export const devicesFailed = ctx => {
  c = ctx
  return empty('Your devices could not be loaded', 'They are still connected to your account. Check your connection and try again.',
    button('Try again', async () => { await c.loadDevices(); c.refresh() }, 'btn small primary'))
}
const noComputer = () => c.state.devicesFailed ? devicesFailed(c) : empty('No computer connected', 'Connect a computer once. Then OCADE can work on it and repeat jobs for you.', button('Connect a device', () => c.pair(), 'btn small primary'))
/** List and detail side by side on wide screens, one after the other on a phone. */
function split(items, describe, detail) {
  const pane = h('section', { className: 'split-detail', tabIndex: -1, ariaLive: 'polite' })
  const list = h('div', { className: 'split-list', role: 'list' })
  const box = h('div', { className: 'split' }, list, pane)
  const show = (item, button_, focus) => {
    for (const b of list.querySelectorAll('button')) b.ariaCurrent = String(b === button_)
    pane.replaceChildren(h('button', { type: 'button', className: 'btn small split-back', onclick: () => { box.classList.remove('open'); button_.focus() } }, icon('back', 15), 'Back to the list'), ...detail(item))
    box.classList.toggle('open', focus)
    if (focus) pane.focus()
  }
  list.append(...items.map(item => {
    const [title, note] = describe(item)
    const b = h('button', { type: 'button', className: 'split-item', onclick: () => show(item, b, true) }, h('span', { textContent: title }), h('small', { textContent: note }))
    return h('div', { role: 'listitem' }, b)
  }))
  if (items.length) show(items[0], list.querySelector('button'), false)
  return box
}
async function timeMachine(root) {
  if (!(await devicesHere(root))) return
  if (!computers(c).length) return root.append(noComputer())
  const box = h('div')
  const at = picker(() => draw())
  root.append(h('div', { className: 'toolbar' }, h('label', { htmlFor: 'computer', textContent: 'Computer' }), at.select), box)
  const draw = () => load(box, { key: 'time:' + at.now().id, what: `Asking ${at.now().name} for its history…`, kind: 'split', size: steps => steps.length,
    get: async () => JSON.parse(await run(c, at.now().id, 'timeline')), draw: history,
    error: (e, again) => empty('The history is on the computer', e.message, button('Try again', again, 'btn small primary')) })
  const history = (steps, again) => {
    const undo = (values, text) => working(text, async () => {
      if (!(await c.ask({ title: text + '?', text: 'Files go back to how they were before. Files you changed since are left alone.', ok: text }))) return
      c.say(await run(c, at.now().id, 'undo', values))
      await again()
    })
    return steps.length ? split(steps, s => [`${s.files.length ? s.files.join(', ') : s.action.replaceAll('_', ' ')}`, `${s.undone ? 'Undone · ' : ''}${when(s.at * 1000)}`], s => [
      h('h2', { textContent: s.files.length ? s.files.join(', ') : 'Step ' + s.step }),
      h('p', { className: 'muted', textContent: `${s.agent || 'OCADE'} · step ${s.step} · ${s.action.replaceAll('_', ' ')} · ${when(s.at * 1000)}` }),
      h('div', { className: 'before-after' }, h('div', {}, h('h3', { textContent: 'Before' }), h('p', { textContent: s.before || (s.files.length ? 'A copy of the old file is kept on the computer.' : 'Not recorded') })),
        h('div', {}, h('h3', { textContent: 'After' }), h('p', { textContent: s.after || (s.files.length ? 'Changed: ' + s.files.join(', ') : 'Not recorded') }))),
      s.forever ? h('p', { className: 'banner', textContent: s.forever }) : '',
      s.undone ? h('p', { className: 'muted', textContent: 'This step was undone.' }) : s.files.length ? h('div', { className: 'row' }, undo({ task: s.task, step: s.step }, 'Undo this step'), undo({ task: s.task }, 'Undo the whole task')) : ''])
      : empty('No changes yet', 'When a task changes a file, you can see it here and undo it.')
  }
  draw()
}

// ---------- Skills ----------
const JOBS = [['recipes', 'Saved jobs'], ['skills', 'Skills'], ['skills/automations', 'When this, do that'], ['skills/files', 'Ask my PC']]
/** Everything OCADE can repeat is one place with four parts. */
export const jobTabs = ({ el }, now, text) => el('div', { className: 'page-head' }, el('div', { className: 'seg', role: 'tablist', ariaLabel: 'Saved jobs' },
  ...JOBS.map(([view, title]) => el('a', { role: 'tab', href: '#/' + view, textContent: title, ariaSelected: String(view === now) }))), el('p', { className: 'muted', textContent: text }))
export async function skillsPage(root, ctx, id) {
  c = ctx
  if (id && !['automations', 'files'].includes(id)) return sharedSkill(root, id)
  root.append(jobTabs(ctx, 'skills' + (id ? '/' + id : ''), 'Jobs your computer repeats by itself, with no AI model and no internet.'))
  if (needsNet(root) || !(await devicesHere(root))) return
  if (!computers(c).length) return root.append(noComputer())
  const box = h('div')
  const at = picker(() => draw())
  const draw = () => { box.replaceChildren(); ({ '': skillList, automations, files: askMyPc })[id || ''](box, at.now()) }
  root.append(h('div', { className: 'toolbar' }, h('label', { htmlFor: 'computer', textContent: 'Computer' }), at.select), box)
  draw()
  // The computer reports its skills about every 30 seconds; redraw only when they changed and nothing is being typed.
  let drawn = JSON.stringify(at.now()?.state)
  const refresh = () => {
    if (!root.isConnected) return document.removeEventListener('ocade:devices', refresh)
    const now = JSON.stringify(at.now()?.state)
    if (now === drawn || box.contains(document.activeElement)) return
    drawn = now
    draw()
  }
  document.addEventListener('ocade:devices', refresh)
}
function skillList(box, device) {
  const skills = device?.state?.skills || []
  box.append(skills.length ? split(skills, s => [s.name, `${s.steps} ${s.steps === 1 ? 'step' : 'steps'}${s.params.length ? ` · ${s.params.length} to fill in` : ''}`], s => {
    const fields = s.params.map(p => [p.name, h('input', { id: 'sk-' + p.name, value: p.default || '', maxLength: 200 }), p.label || p.name])
    return [h('h2', { textContent: s.name }), ...fields.map(([name, input, label]) => h('div', { className: 'stack' }, h('label', { htmlFor: 'sk-' + name, textContent: label }), input)),
      actions(c, [
        { text: 'Run skill', main: true, run: async () => {
          const values = Object.fromEntries(fields.map(([name, input]) => [name, input.value.trim()]).filter(([, v]) => v))
          c.say(await run(c, device.id, 'skill', { id: s.id, values }, { wait: 15 * 60_000 }))
        } },
        { text: 'Share by link', run: () => shareSkill(device, s) },
        { text: 'Delete skill', icon: 'trash', danger: true, run: async () => {
          if (!(await c.ask({ title: `Delete “${s.name}”?`, text: 'OCADE will use the AI model again for this job.', ok: 'Delete skill', danger: true }))) return
          c.say(await run(c, device.id, 'forget', { id: s.id }))
        } }
      ]),
      h('p', { className: 'muted fine', textContent: 'If an app changed, OCADE looks for the button by its name and corrects the skill. If that fails, the AI model finishes the job from that step.' })]
  }) : empty('No saved skills yet', 'Finish a task once and OCADE saves how it was done. Or teach it yourself below.', h('a', { className: 'btn small primary', href: '#/control', textContent: 'Send a task' })), teachBox(device))
}
function teachBox(device) {
  const box = h('section', { className: 'section teach' })
  const online = c.deviceOnline(device)
  const url = h('input', { id: 'teach-url', type: 'url', placeholder: 'https://' })
  const idle = () => box.replaceChildren(h('h2', { textContent: 'Teach a new skill' }), h('p', { className: 'muted', textContent: 'Do a job yourself one time. OCADE notes the buttons and fields you use, not video or pictures, and never passwords.' }),
    online ? '' : h('p', { className: 'muted', textContent: 'This computer is not connected. Open OCADE on it to record.' }),
    h('div', {}, working('Start recording', async () => { c.say(await run(c, device.id, 'teach', { url: url.value.trim() })); recording() }, 'btn small', { disabled: !online })),
    h('details', { className: 'activity' }, h('summary', { textContent: 'On a website' }), h('div', { className: 'stack' }, h('label', { htmlFor: 'teach-url', textContent: 'Web page' }), url)))
  const recording = () => {
    const name = h('input', { id: 'teach-name', placeholder: 'Weekly report', maxLength: 80 })
    box.replaceChildren(h('h2', { textContent: 'Recording on ' + device.name }), h('p', { className: 'banner', role: 'status', textContent: 'Do the job on that computer now. Then name it and select Save skill.' }),
      h('div', { className: 'toolbar' }, h('label', { htmlFor: 'teach-name', textContent: 'Skill name' }), name,
        working('Save skill', async () => {
          if (!name.value.trim()) throw new Error('Give the skill a name first.')
          const made = JSON.parse(await run(c, device.id, 'teach', { stop: true, name: name.value.trim() }))
          c.say(`Saved “${made.name}” with ${made.steps} steps${made.params.length ? ` and ${made.params.length} blanks to fill in` : ''}.`)
          idle()
        }, 'btn small primary'),
        working('Cancel recording', async () => { c.say(await run(c, device.id, 'teach', { cancel: true })); idle() })))
  }
  idle()
  return box
}
async function shareSkill(device, s) {
  const found = JSON.parse(await run(c, device.id, 'export', { id: s.id }))
  if (found.problems.length) throw new Error('This skill cannot be shared: ' + found.problems[0])
  if (!(await c.ask({ title: `Share “${s.name}”?`, text: `Anyone with the link can see its steps. It can: ${found.permissions.join('; ')}. Text you typed is left out.`, ok: 'Create link' }))) return
  const { id } = await c.api('skill-share', { skill: found.skill })
  await c.copyLink(`${location.origin}/app#/skills/${id}`)
}
/** Opened from a link: what the skill may do in plain words, then the computer's own scan before it is added. */
async function sharedSkill(root, id) {
  if (needsNet(root)) return
  const box = h('div', { className: 'section' })
  root.append(box)
  return load(box, { key: 'shared:' + id, what: 'Opening the shared skill…', n: 3, draw: got => (got ? skillOffer(got) : empty('This skill is gone', 'Its owner deleted the link, or the link is incomplete.', h('a', { className: 'btn small', href: '#/skills', textContent: 'Your skills' }))),
    get: () => Promise.all([c.api('skill-get', { id }).catch(e => { if (e.status === 404) return null; throw e }), c.knowDevices()]).then(([got]) => got) })
}
function skillOffer(got) {
  const s = got.skill
  const does = [...new Set(s.steps.map(x => ({ run_command: 'Run commands on your computer', mcp: 'Start a program on your computer', browser: 'Open web pages in a hidden browser', invoke: 'Press buttons and fill fields in apps', launch_app: 'Open apps',
    write_file: 'Create or change files in your OCADE folder', create_spreadsheet: 'Create spreadsheets in your OCADE folder', office: 'Edit Excel or Word files in your OCADE folder' })[x.name] || 'Use ' + String(x.name).replaceAll('_', ' ')))]
  const at = computers(c).length ? picker(() => {}) : null
  return [h('h2', { textContent: s.name }), h('p', { className: 'muted', textContent: `Shared ${when(got.created_at)}. ${s.steps.length} steps. Someone else made this skill. Add it only if you trust them.` }),
    section('What it can do', h('ul', { className: 'steps' }, ...does.map(textContent => h('li', { textContent })))),
    at ? h('div', { className: 'toolbar' }, h('label', { htmlFor: 'computer', textContent: 'Add to' }), at.select, working('Scan and add', async () => { c.say(await run(c, at.now().id, 'import', { skill: s })); c.go('#/skills') }, 'btn small primary')) : noComputer(),
    h('p', { className: 'muted fine', textContent: 'Your computer scans the skill first. It refuses one whose commands delete or send data, or that reads passwords or reaches outside your OCADE folder. Sending, paying and deleting still ask you each time.' })]
}
function automations(box, device) {
  const list = device?.state?.automations || []
  const skills = device?.state?.skills || []
  const act = values => run(c, device.id, 'automation', values)
  box.append(list.length ? rows(...list.map(a => {
    const on = h('input', { type: 'checkbox', className: 'switch', checked: a.on, ariaLabel: `${a.name} on`, onchange: async () => { try { c.say(await act({ id: a.id, on: on.checked })) } catch (e) { on.checked = !on.checked; c.say(e.message) } } })
    return line(a.name, a.when, on, working('Remove', async () => c.say(await act({ remove: a.id })), 'btn small danger', { ariaLabel: 'Remove ' + a.name }))
  })) : empty('Nothing runs by itself', 'Choose a saved skill and what should start it. New ones are off until you switch them on.'))
  if (!skills.length) return box.append(h('p', { className: 'muted', textContent: 'Save a skill first. Then you can start it by time, file, email or device.' }))
  const skill = h('select', { id: 'au-skill' }, ...skills.map(s => h('option', { value: s.id, textContent: s.name })))
  const kind = h('select', { id: 'au-kind', onchange: () => draw() }, ...[['time', 'At a time'], ['every', 'Again and again'], ['file', 'A new file appears'], ['email', 'An email arrives (Outlook for Windows)'], ['device', 'A device is plugged in']].map(([value, textContent]) => h('option', { value, textContent })))
  const input = (id, label, props) => [id, label, h('input', { id: 'au-' + id, ...props })]
  const FIELDS = { time: () => [input('at', 'Time', { type: 'time', value: '09:00', required: true })], every: () => [input('every', 'Minutes between runs', { type: 'number', min: 5, max: 1440, value: 60, required: true })],
    file: () => [input('folder', 'Folder on the computer', { placeholder: '~/Downloads', required: true }), input('pattern', 'File name', { value: '*.pdf' })],
    email: () => [input('from', 'From', { placeholder: 'bank' }), input('subject', 'Subject has', { placeholder: 'statement' })], device: () => [input('name', 'Device name has', { placeholder: 'Kingston' })] }
  const days = h('div', { className: 'days', role: 'group', ariaLabel: 'Days' }, ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: true, value: d.toLowerCase() }), h('span', { textContent: d }))))
  const fields = h('div', { className: 'stack' })
  let current = []
  const draw = () => {
    current = FIELDS[kind.value]()
    fields.replaceChildren(...current.map(([id, label, node]) => h('div', { className: 'stack' }, h('label', { htmlFor: 'au-' + id, textContent: label }), node)), kind.value === 'time' ? days : '')
  }
  draw()
  const save = working('Save automation', async () => {
    const values = Object.fromEntries(current.map(([id, , node]) => [id, node.value.trim()]))
    const when_ = { ...values, kind: kind.value === 'every' ? 'time' : kind.value, ...(kind.value === 'time' ? { days: [...days.querySelectorAll('input:checked')].map(i => i.value) } : {}) }
    c.say(await act({ skill: skill.value, name: skill.selectedOptions[0].textContent, when: when_ }))
  }, 'btn small primary')
  box.append(section('New automation', h('div', { className: 'rows' }, h('div', { className: 'stack' }, h('label', { htmlFor: 'au-skill', textContent: 'Skill' }), skill, h('label', { htmlFor: 'au-kind', textContent: 'Start it when' }), kind, fields, h('div', {}, save)))))
}
function askMyPc(box, device) {
  const index = device?.state?.index
  const folders = h('input', { id: 'pc-folders', value: (index?.folders || []).join('; '), placeholder: '~/Documents; ~/Downloads' })
  const q = h('input', { id: 'pc-question', type: 'search', placeholder: 'Where is the invoice from March?', ariaLabel: 'Ask about your files' })
  const out = h('div', { ariaLive: 'polite' })
  const ask = async () => {
    const question = q.value.trim()
    if (!question) return q.focus()
    // The computer may read many files first, so this wait has no ten-second end: the line says who is at work.
    return load(out, { what: `Searching on ${device.name}…`, n: 3, limit: 0, get: () => run(c, device.id, 'ask', { question }, { wait: 5 * 60_000 }),
      error: (e, again) => empty('No answer', e.message, button('Try again', again, 'btn small primary')), draw: text => {
      const found = [...text.matchAll(/^\d+\. (.+) \(changed ([\d-]+)\)(?:\n {3}(.+))?$/gm)]
      return found.length ? rows(...found.map(([, path, day, extract]) => h('div', {}, icon('file', 18), h('div', { className: 'grow' }, h('span', { textContent: path.split(/[\\/]/).pop() }), h('small', { textContent: [day, extract].filter(Boolean).join(' · ') }), h('small', { textContent: path })),
        working('Show on computer', async () => c.say(await run(c, device.id, 'reveal', { path })))))) : empty('Nothing found', text)
    } })
  }
  box.append(index?.folders.length ? h('form', { className: 'toolbar', onsubmit: e => { e.preventDefault(); ask() } }, q, h('button', { className: 'btn small primary', textContent: 'Search files' })) : '', out,
    section('Private index', h('p', { className: 'muted', textContent: 'The index is a file on that computer. It is never uploaded. Only the few results you ask for are sent to you here. Passwords and card numbers are left out.' }),
      h('div', { className: 'toolbar' }, h('label', { htmlFor: 'pc-folders', textContent: 'Folders' }), folders,
        working(index?.folders.length ? 'Save folders' : 'Turn on', async () => c.say(await run(c, device.id, 'index', { folders: folders.value.split(';').map(f => f.trim()).filter(Boolean) }, { wait: 10 * 60_000 })), 'btn small')),
      h('p', { className: 'muted fine', textContent: index ? `${index.files} files in the index. Remove a folder and its files leave the index at once.` : '' })))
}

// ---------- Connected devices: signed-in browsers and "revoke everything" ----------
const agentName = a => {
  const os = /iPhone/.test(a) ? 'iPhone' : /iPad/.test(a) ? 'iPad' : /Android/.test(a) ? 'Android' : /Windows/.test(a) ? 'Windows' : /Mac OS/.test(a) ? 'Mac' : /Linux/.test(a) ? 'Linux' : 'Unknown device'
  const app = /Edg\//.test(a) ? 'Edge' : /Firefox/.test(a) ? 'Firefox' : /Chrome|CriOS/.test(a) ? 'Chrome' : /Safari/.test(a) ? 'Safari' : 'Browser'
  return `${app} on ${os}`
}
export function sessionsSection(ctx) {
  c = ctx
  const box = h('div')
  const draw = (data, again) => rows(...data.map(s => line(agentName(s.agent || ''), `${s.current ? 'This browser' : 'Last used ' + when(s.last_seen)} · signed in ${when(s.created_at)}`,
      s.current ? h('span', { className: 'pill ok', textContent: 'In use' }) : working('Sign out', async () => {
        const { data: gone } = await c.sb.rpc('ocade_app_end_session', { p_session: s.id })
        c.say(gone ? 'Signed out on that device.' : 'It was already signed out.')
        await again()
      }, 'btn small danger', { ariaLabel: 'Sign out ' + agentName(s.agent || '') }))))
  if (c.state.session && navigator.onLine) load(box, { key: 'sessions', what: 'Reading where you are signed in…', size: data => data.length, draw,
    get: () => answer(c.sb.rpc('ocade_app_my_sessions')).then(data => { if (!Array.isArray(data)) throw new Error('no list'); return data }) })
  else box.replaceChildren(h('p', { className: 'muted', textContent: 'Connect to the internet to see where you are signed in.' }))
  return section('Signed in to your account', h('p', { className: 'muted', textContent: 'Phones and browsers that can chat and send tasks as you. Lost one? Sign it out here.' }), box)
}
export function revokeSection(ctx) {
  c = ctx
  return section('Disconnect everything', rows(line('Disconnect and revoke everything', 'Stops every task, removes every device, app rule and notification, and signs out every browser, this one too.',
    button('Revoke everything', async () => {
      if (!(await c.ask({ title: 'Disconnect and revoke everything?', text: 'All tasks stop now. You sign in again on each device to use it. Your chats and files stay.', ok: 'Revoke everything', danger: true }))) return
      const { error } = await c.sb.rpc('ocade_app_revoke_all')
      if (error) return c.say('Nothing was changed. Check your connection and try again.')
      await c.signOutEverywhere()
    }, 'btn small danger grave', { disabled: !c.state.session || !navigator.onLine }))))
}

// ---------- the finished task's card ----------
const took = s => (s < 60 ? `${s < 10 ? s.toFixed(1) : Math.round(s)} s` : `${Math.round(s / 60)} min`)
/** The receipt, the Undo button and what cannot be undone, each on its own so the task can place them. */
export function speedCard(ctx, t, undone) {
  c = ctx
  const u = t?.usage
  if (!u?.seconds) return { receipt: '', undo: '', note: '' }
  const word = (tag, textContent) => {
    const n = h(tag, { textContent })
    n.dataset.ui = ''
    return n
  }
  // Time saved counts only for a job that was finished.
  const cells = [['Time', took(u.seconds)], ...(t.status === 'done' && u.saved_estimate >= 5 ? [['Time saved (estimate)', took(u.saved_estimate)]] : []), ['Steps', String(u.steps)], ['Model calls', String(u.calls || 0)],
    ...(u.cost_usd ? [['Model cost', '$' + u.cost_usd.toFixed(4)]] : u.input ? [['Tokens', (u.input + u.output).toLocaleString()]] : [])]
  const undo = u.undo ? working('Undo this task', async () => {
    if (!(await c.ask({ title: 'Undo this task?', text: `Puts back the files from ${u.undo} ${u.undo === 1 ? 'change' : 'changes'}. ${(u.cannot_undo || []).join(' ')}`.trim(), ok: 'Undo task' }))) return
    const text = await run(c, t.device_id, 'undo', { task: t.id })
    // Nothing put back, or files left alone because they are open or newer: the button stays, so it can be tried again.
    if (/^Put back/.test(text) && !/^Left alone/m.test(text)) undone(text)
    c.say(text)
  }) : ''
  if (undo) undo.dataset.ui = ''
  return { undo, receipt: h('dl', { className: 'speed' }, ...cells.map(([k, v]) => h('div', {}, word('dt', k), h('dd', { textContent: v })))),
    note: u.cannot_undo?.length ? h('div', { className: 'muted task-note' }, ...u.cannot_undo.map(text => word('p', text))) : '' }
}
export { pushState }
