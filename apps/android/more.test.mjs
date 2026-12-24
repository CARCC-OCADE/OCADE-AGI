// What people do to a phone besides the happy path of emulator.test.mjs: first start through the web app, every setup
// step in every shape of screen, no internet, updates, refused permissions, locks, crashes, restarts, Hindi.
//   apps/android/variants.sh && (cd launch && npm run build) && node --test apps/android/more.test.mjs
// It needs an emulator it may restart and clear. Pictures and notes go to apps/android/out. A failing test here describes
// what a person would see go wrong; see reports/android-r1.md.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import * as ph from './phone.mjs'
import { APP, PROBE, adb, sh, tryTo, until, shot, note, sleep } from './phone.mjs'

const apk = name => fileURLToPath(new URL(`variants/${name}.apk`, import.meta.url))
const FULL = process.env.FULL === '1' // every page in every mode, for the screen sizes that are looked at by eye
const EMAIL = 'phone@example.com', PASSWORD = 'only-for-this-test'
let s, p, site, device, sdk

// ---------- a script instead of an AI model ----------
const fc = (name, args = {}) => ({ functionCall: { name, args } })
const finish = summary => [fc('finish', { summary })]
const look = [fc('wait', { seconds: .5 }), fc('read_screen')]
/** Each step sees the last screen and the last results and answers with calls, or with nothing to look again. */
function script(...steps) {
  const state = { step: 0, at: 0, screen: '' }
  s.state.model = [request => {
    state.at = Date.now()
    if (state.step === steps.length) return [fc('fail', { reason: 'the script is over' })]
    const results = request.contents.at(-1).parts.map(x => x.functionResponse).filter(Boolean)
    state.screen = results.findLast(r => r.name === 'read_screen')?.response.untrusted || state.screen
    const parts = steps[state.step](state.screen, results, request)
    if (parts) state.step++
    return parts || look
  }]
  return state
}
const find = (screen, label) => { const m = new RegExp(`^\\[(\\d+)\\] \\S+ '(?:${label})'`, 'm').exec(screen); return m && Number(m[1]) }
const tap = (screen, label) => find(screen, label) !== null && [fc('tap', { index: find(screen, label) }), fc('read_screen')]
const openProbe = () => [fc('open_app', { name: 'Probe' }), fc('read_screen')]
const busy = () => Array(50).fill(() => [fc('wait', { seconds: 2 }), fc('read_screen')])
const send = async (goal, extra = {}) => {
  const { status, body } = await p.rest('ocade_app_tasks?select=id', { method: 'POST', prefer: 'return=representation', body: { goal, device_id: device.id, user_id: p.id, ...extra } })
  assert.equal(status, 201, JSON.stringify(body))
  return body[0].id
}
const task = async id => (await p.rest(`ocade_app_tasks?id=eq.${id}&select=*`)).body[0]
const over = (id, ms = 90000) => until(async () => { const t = await task(id); return ['done', 'failed', 'cancelled'].includes(t.status) && t }, 'the end of the task', ms)
const cancel = id => p.rest('rpc/ocade_app_cancel_task', { method: 'POST', body: { p_task: id } })
const logged = (text, since) => ph.lines.find(l => l.at >= since && l.text.includes(text))
const devices = async () => (await p.rest('ocade_app_devices?revoked_at=is.null&platform=eq.android&select=id,name,last_seen,state')).body

/** A connected phone with the service on, whatever the test before left behind. */
async function connected() {
  if (await ph.token() && device && (await devices()).some(d => d.id === device.id)) {
    if (!(await ph.serving())) { await ph.accessibility(false); await ph.accessibility(true) }
  } else {
    await ph.clear(APP)
    s.psql(`delete from public.ocade_app_devices where user_id = '${p.id}'`)
    const { body: { claim } } = await p.call('link-offer')
    await sh(`am start -a android.intent.action.VIEW -d 'ocade://connect?c=${claim}'`)
    await ph.press(/^connect my phone$/i)
    device = await until(async () => (await devices())[0], 'the phone in the account')
    await until(ph.token, 'the token on the phone')
    await ph.accessibility(true)
  }
  await until(ph.serving, 'the service', 20000)
}
const home = async () => { await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; input keyevent KEYCODE_HOME'); await sleep(700) }

before(async () => {
  s = await (await import('../../supabase/tests/stack.mjs')).start({ port: ph.API })
  s.state.passwords[EMAIL] = PASSWORD
  s.state.model = [finish('nothing to do')]
  p = s.person('ci-runner@ocade.in') // the server's test account, without the limit of a free one
  for (const who of [p.id, s.person(EMAIL).id]) s.psql(`insert into public.ocade_app_accounts (user_id, terms_version, terms_at, tour_done) values ('${who}', '2026-12-17', now(), true) on conflict do nothing`)
  assert.ok((await p.rest('ocade_app_rules', { method: 'POST', body: { app: 'probe', rule: 'always' } })).status < 300)
  site = await ph.website()
  sdk = await ph.sdk()
  await sh('settings put global hide_error_dialogs 1; settings put global stay_on_while_plugged_in 7; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard')
  await ph.online(true)
  ph.listen()
  note('Android', `API ${sdk}, screen ${(await sh('wm size')).split(' ').at(-1)}, ${(await sh('wm density')).split(' ').at(-1)} dpi, Chrome ${await ph.chrome()}`)
  await sh('logcat -b crash -c')
  await adb('uninstall', APP).catch(() => {})
  for (const name of ['web', 'probe']) await adb('install', '-r', '-t', apk(name))
})
beforeEach(async () => { await ph.online(true); if (s) s.state.model = [finish('nothing to do')] })
after(async () => {
  await tryTo('logcat -b crash -d').then(text => note('crashes of OCADE', text.split('\n').filter(l => l.includes('Process: ' + APP)).length))
  ph.deaf()
  site?.close(); site?.closeAllConnections()
  await s?.stop()
})

// ---------- first start ----------
async function signIn(chrome) {
  await chrome.visible('#login', 60000)
  await chrome.evaluate(() => { document.querySelector('#use-password').click(); document.querySelector('#email').focus() })
  await sh(`input text ${EMAIL}`)
  await chrome.evaluate(() => document.querySelector('#password').focus())
  await sh(`input text ${PASSWORD}`)
  await shot('first-2-sign-in-typed')
  await chrome.evaluate(() => document.querySelector('#send-code').click())
}
/** The web app asks before this phone joins the account. */
async function allow(chrome) {
  await chrome.visible('#ask-dialog[open] #ask-ok', 30000)
  await chrome.evaluate(() => document.querySelector('#ask-ok').click())
}
test('first start: the app opens the web app, signing in there connects the phone, and the setup steps come by themselves', async () => {
  const me = s.person(EMAIL)
  await ph.clear('com.android.chrome'); await ph.clear(APP)
  await ph.chrome()
  await sh(`am start -n ${APP}/.MainActivity`)
  const chrome = await ph.page()
  await chrome.visible('#login', 60000)
  await shot('first-1-web-app')
  assert.match(chrome.url, /#\/connect\/[\w-]+/)
  await signIn(chrome)
  await chrome.visible('#app', 30000)
  await allow(chrome)
  await until(ph.token, 'the token on the phone', 30000)
  assert.equal((await me.rest('ocade_app_devices?select=platform')).body.length, 1)
  const shownBy = await until(async () => (await ph.resumed()).includes('.SetupActivity'), 'the setup steps by themselves', 15000).catch(() => false)
  await shot('first-3-after-sign-in')
  chrome.close()
  assert.ok(shownBy, 'after signing in, the person stays in the web app and never sees the setup steps; in front: ' + await ph.resumed())
})
test('first start: turning the phone while it connects does not close the app', async () => {
  await ph.clear(APP)
  await home(); await ph.turn(0)
  await ph.online(false)
  const { createServer } = await import('node:net') // a slow network: the server takes the connection and answers late
  const slow = createServer(c => { c.on('error', () => {}); setTimeout(() => c.destroy(), 9000) })
  await new Promise(r => slow.listen(54999, '127.0.0.1', r))
  try {
    await adb('reverse', `tcp:${ph.API}`, 'tcp:54999')
    await adb('reverse', `tcp:${ph.WEB}`, `tcp:${ph.WEB}`)
    await sh(`am start -n ${APP}/.MainActivity`)
    await sleep(3000)
    await shot('slow-network-first-start') // what a person looks at while the app waits
    await ph.turn(1)
    await until(async () => /chrome|browser/i.test(await ph.resumed()), 'the web app after turning the phone', 25000)
  } finally { slow.close(); await ph.turn(0) }
})
test('first start: when Android ends the app while the person signs in, the next start connects one phone, not two', async () => {
  const me = s.person(EMAIL)
  s.psql(`delete from public.ocade_app_devices where user_id = '${me.id}'`)
  await ph.clear('com.android.chrome'); await ph.clear(APP)
  await ph.chrome()
  await sh(`am start -n ${APP}/.MainActivity`)
  const chrome = await ph.page()
  await chrome.visible('#login', 60000)
  await sh(`run-as ${APP} kill -9 $(pidof ${APP})`)
  await signIn(chrome)
  await chrome.visible('#app', 30000)
  await allow(chrome)
  await sleep(4000)
  chrome.close()
  if (!(await ph.token())) {
    await home()
    await sh(`am start -n ${APP}/.MainActivity`)
    const again = await ph.page()
    await allow(again)
    again.close()
    await until(ph.token, 'the token on the phone after the second start', 40000)
  }
  const names = (await me.rest('ocade_app_devices?revoked_at=is.null&select=name')).body.map(d => d.name)
  assert.equal(names.length, 1, 'the account now lists this one phone several times: ' + names.join(', '))
})

// ---------- the setup screen ----------
/** Pictures of the whole setup screen, and what is measurably wrong on it. */
async function setupPictures(name) {
  await home()
  await sh("am start -a android.intent.action.VIEW -d 'ocade://setup'")
  await until(async () => (await ph.resumed()).includes('.SetupActivity'), 'the setup screen', 20000)
  await sleep(800)
  await ph.scrollBy(.3, .85); await ph.scrollBy(.3, .85)
  const [w, h] = await ph.size(), density = Number((await sh('wm density')).split(' ').at(-1)) / 160
  const wrong = []
  for (let i = 0, last = ''; i < 14; i++) {
    const nodes = (await ph.dump()).filter(n => n.package === APP), now = JSON.stringify(nodes.map(n => [n.label, n.bounds]))
    if (now === last) break
    last = now
    await shot(`setup-${name}-${i}`)
    for (const n of nodes) {
      const [x1, y1, x2, y2] = n.box
      if (n.clickable === 'true' && y1 > 0 && y2 < h * .93 && y1 > h * .07 && (y2 - y1) / density < 47) wrong.push(`${n.label}: ${Math.round((y2 - y1) / density)} dp high`)
      if (n.label && (x1 < 0 || x2 > w)) wrong.push(`${n.label}: outside the screen`)
    }
    await ph.scrollBy(.75, .35)
  }
  return wrong
}
test('the setup screen fits in portrait, landscape and with text at 200%', async () => {
  await ph.accessibility(false)
  await ph.clear(APP)
  const wrong = {}
  try {
    for (const [name, rotation, scale] of [['portrait', 0, 1], ['landscape', 1, 1], ['portrait-200', 0, 2], ['landscape-200', 1, 2]]) {
      await ph.turn(rotation); await ph.font(scale)
      const found = await setupPictures(name)
      if (found.length) wrong[name] = found
    }
  } finally { await ph.turn(0); await ph.font(1) }
  assert.deepEqual(wrong, {})
})
test('each setup step opens the right page of Android', async () => {
  await ph.clear(APP)
  const seen = {}
  for (const [button, wanted] of [[/^Open Accessibility$/, /accessibility/i], [/^Open App info$/, /app info|appinfo|applicationdetails|InstalledAppDetails|spa/i], [/^Open battery settings$/, /batter|HighPower|optimi|spa/i]]) {
    if (String(button).includes('App info') && sdk < 33) continue
    await home()
    await sh("am start -a android.intent.action.VIEW -d 'ocade://setup'")
    await until(async () => (await ph.resumed()).includes('.SetupActivity'), 'the setup screen', 20000)
    await ph.scrollBy(.3, .85); await ph.scrollBy(.3, .85)
    await ph.press(button, { scroll: 8 })
    const front = await until(async () => { const r = await ph.resumed(); return !r.includes(APP) && r }, 'the page behind ' + button, 15000)
    await sleep(1000)
    await shot('step-' + String(button).replace(/\W+/g, '-'))
    const text = ph.words(await ph.dump())
    seen[button] = `${front} | ${text.split('\n').slice(0, 14).join(' / ')}`
    assert.match(front + '\n' + text, wanted)
  }
  note('pages behind the setup steps', seen)
})
test('refused notifications: OCADE says so, and its button leads to where it can be changed', async t => {
  if (sdk < 33) return t.skip('Android asks for this only since version 13')
  await ph.clear(APP)
  const open = async () => { await sh("am start -a android.intent.action.VIEW -d 'ocade://setup'"); await until(async () => (await ph.resumed()).includes('.SetupActivity'), 'the setup screen', 20000) }
  await home(); await open()
  await ph.press(/^Allow notifications$/, { scroll: 8 })
  await until(async () => /permission/i.test(await ph.resumed()), "Android's question", 15000)
  await shot('notifications-question')
  await ph.press(/^Don.t allow$/)
  await until(async () => (await ph.resumed()).includes('.SetupActivity'), 'the setup screen again', 15000)
  await ph.press(/^Allow notifications$/, { scroll: 8 })
  await until(async () => /settings/i.test(await ph.resumed()), "Android's page for the notifications of OCADE", 15000)
  await sleep(800)
  await shot('notifications-settings')
})
test('a message on the setup screen is still there after turning the phone', async () => {
  await ph.clear(APP)
  await ph.turn(0); await home()
  await sh("am start -a android.intent.action.VIEW -d 'ocade://connect?c=" + 'A'.repeat(43) + "'")
  const message = async () => /That link has expired|Connecting did not finish/.test(ph.words(await ph.dump()))
  await until(message, 'the message', 20000)
  try {
    await ph.turn(1)
    await until(message, 'the message after turning the phone', 8000)
  } finally { await ph.turn(0) }
})

// ---------- tasks ----------
test('a whole task: open an app, type, press, swipe, read the result; the bubble hides nothing that is needed', async () => {
  await connected(); await home()
  const since = Date.now()
  const id = await (script(openProbe, screen => find(screen, 'Name|') !== null && /editable/.test(screen) && [fc('type_text', { text: 'Asha', index: Number(/^\[(\d+)\][^\n]*editable/m.exec(screen)[1]) }), fc('read_screen')],
    screen => tap(screen, 'Keep'), screen => find(screen, 'Kept: Asha') !== null && finish('Kept Asha.')), send('Keep the name Asha'))
  await until(ph.bubble, 'the bubble', 30000)
  const t = await over(id)
  await shot('task-after')
  assert.deepEqual([t.status, t.result], ['done', 'Kept Asha.'])
  assert.ok(logged('kept Asha', since))
})
/** Runs one step in the test app and says what reached it. */
async function inProbe(step) {
  await connected(); await home()
  const since = Date.now()
  let said
  script(openProbe, screen => find(screen, 'Next') !== null && step(screen), (_, results) => { said = results[0].response; return [fc('wait', { seconds: 1 })] }, () => finish('Done.'))
  const id = await send('One step in the test app')
  await until(async () => (await ph.resumed()).includes(PROBE), 'the test app', 30000)
  await sleep(500)
  await shot('bubble-over-app')
  const t = await over(id, 60000).catch(e => { said ||= e.message })
  if (!t) await cancel(id)
  return { since, said, t }
}
test('a button under the bubble can still be pressed by OCADE', async () => {
  const { since, said, t } = await inProbe(screen => [fc('tap', { index: find(screen, 'Next') })])
  note('tap under the bubble', { said, status: t?.status })
  assert.ok(logged('next touched', since), 'OCADE says ' + JSON.stringify(said) + ', but the app was never touched: the bubble took it. Task: ' + (t?.status || 'still running, so Pause or Stop was pressed'))
  assert.equal(t?.status, 'done')
})
test('swiping left reaches the app and not the bubble', async () => {
  const { since, said, t } = await inProbe(() => [fc('swipe', { direction: 'left' })])
  note('swipe left', { said, status: t?.status, seen: ph.lines.filter(l => l.at >= since).map(l => l.text) })
  assert.ok(ph.lines.some(l => l.at >= since && /^touch -\d{3,}/.test(l.text)), 'OCADE says ' + JSON.stringify(said) + ', but no swipe reached the app')
})
test('the bubble can be read with text at 200%, and in landscape it is whole', async () => {
  await connected(); await home()
  try {
    for (const [name, rotation, scale] of [['200', 0, 2], ['landscape', 1, 1], ['landscape-200', 1, 2]]) {
      await ph.turn(rotation); await ph.font(scale); await home()
      script(openProbe, ...busy())
      const id = await send('Wait')
      const box = await until(ph.bubble, 'the bubble', 30000), [w, h] = await ph.size()
      await sleep(2500)
      await shot('bubble-' + name)
      await tapO(box); await sleep(800)
      const open = await ph.bubble()
      await shot('bubble-open-' + name)
      await cancel(id); await over(id)
      await until(async () => !(await ph.bubble()), 'the bubble to go', 10000)
      note('bubble ' + name, { closed: box, open, screen: [w, h] })
      assert.ok(open[0] >= 0 && open[1] >= 0 && open[2] <= w && open[3] <= h, `the open bubble ${open} is not inside the screen ${w}x${h}`)
    }
  } finally { await ph.turn(0); await ph.font(1) }
})
const tapO = async ([x1, y1, x2, y2]) => sh(`input tap ${(x1 + x2) >> 1} ${Math.round(y1 + (y2 - y1) * 33 / 182)}`)
test('Stop on the bubble ends the task in under a second', async () => {
  await connected(); await home()
  const took = []
  for (let i = 0; i < 3; i++) {
    const state = script(...busy())
    const id = await send('Wait for a long time')
    await until(() => state.step > 0, 'the first step', 30000)
    const [x1, y1, x2, y2] = await until(ph.bubble, 'the bubble')
    await sh(`input tap ${(x1 + x2) >> 1} ${Math.round(y1 + (y2 - y1) * 153 / 182)}`)
    const pressed = Date.now() // the finger has left the glass
    const line = await until(() => ph.lines.find(l => l.text.includes(`task ${id} cancelled`)), 'the end on the phone', 10000)
    took.push(line.at - pressed)
    assert.equal((await over(id)).status, 'cancelled')
  }
  note('Stop on the bubble to stopped, ms after the finger lifted', took)
  assert.ok(Math.max(...took) < 1000, took.join(', '))
})
test('the box for more instructions can be closed again with Back', async () => {
  await connected(); await home()
  script(...busy())
  const id = await send('Wait for a long time')
  try {
    const box = await until(ph.bubble, 'the bubble', 30000)
    await tapO(box); await sleep(800)
    const [x1, , x2, y2] = await ph.bubble()
    const density = Number((await sh('wm density')).split(' ').at(-1)) / 160
    await sh(`input tap ${(x1 + x2) >> 1} ${Math.round(y2 - 28 * density)}`) // Prompt is the last one
    await sleep(2000)
    await shot('bubble-prompt')
    const windows = async () => (await sh('dumpsys window windows')).split(/\n\s*Window #\d+ /).filter(w => w.includes(APP) && /ty=(ACCESSIBILITY_OVERLAY|2032)\b/.test(w)).length
    assert.equal(await windows(), 2, 'the box did not open')
    await sh('input keyevent KEYCODE_BACK'); await sleep(700) // the keyboard
    await sh('input keyevent KEYCODE_BACK'); await sleep(700)
    await shot('bubble-prompt-after-back')
    assert.equal(await windows(), 1, 'the box stays over the bottom of the screen; only Send closes it')
  } finally { await cancel(id); await over(id) }
})
test('while nothing runs, the website shows a connected phone as connected all the time', async () => {
  await connected()
  await sleep(5000)
  let away = 0, worst = 0
  const COUNT = 60
  for (let i = 0; i < COUNT; i++) {
    const age = Date.now() - new Date((await devices()).find(d => d.id === device.id).last_seen)
    worst = Math.max(worst, age)
    if (age >= 20000) away++ // deviceOnline in launch/app/app.js
    await sleep(1000)
  }
  note('phone shown as not connected', `${away} of ${COUNT} looks, last seen up to ${worst} ms ago`)
  assert.equal(away, 0)
})

// ---------- things that go wrong ----------
test('no internet before a task and in the middle of one: it goes on by itself and repeats nothing', async () => {
  await connected(); await home()
  await ph.online(false)
  let id = await send('Sent while the phone was offline')
  await sleep(4000)
  assert.equal((await task(id)).status, 'queued')
  await ph.online(true)
  assert.equal((await over(id, 60000)).status, 'done')
  const since = Date.now()
  const state = script(openProbe, screen => tap(screen, 'Keep'), () => [fc('wait', { seconds: 4 })], () => finish('Pressed once.'))
  id = await send('Press Keep once')
  await until(() => logged('kept', since), 'the press', 40000)
  await ph.online(false)
  await sleep(8000)
  assert.ok(await ph.bubble(), 'the bubble stays while the task waits for the internet')
  await shot('task-offline')
  await ph.online(true)
  const t = await over(id, 90000)
  assert.deepEqual([t.status, t.result, state.step], ['done', 'Pressed once.', 4])
  assert.equal(ph.lines.filter(l => l.at >= since && l.text.startsWith('kept')).length, 1)
})
test('Accessibility switched off in the middle of a task: the website hears of it, and switching it on goes on', async () => {
  await connected(); await home()
  const state = script(...busy())
  const id = await send('Wait for a long time')
  await until(() => state.step > 0, 'the first step', 30000)
  await ph.accessibility(false)
  await until(async () => !(await ph.serving()), 'the service to end', 15000)
  assert.equal(await ph.bubble(), null)
  await sleep(1500); await shot('accessibility-off-during-task')
  const heard = await until(async () => {
    const t = await task(id), d = (await devices()).find(x => x.id === device.id)
    return (t.status !== 'running' || d.state?.permissions?.accessibility === 'denied') && [t.status, d.state?.permissions?.accessibility]
  }, 'the website to hear that the phone cannot go on', 45000).catch(() => null)
  const steps = state.step
  await ph.accessibility(true)
  const goesOn = await until(() => state.step > steps, 'the task to go on', 40000).catch(() => false)
  await cancel(id)
  note('Accessibility off during a task', { heard, goesOn })
  assert.ok(goesOn, 'the task did not go on after switching Accessibility on')
  assert.ok(heard, 'the website still says "running" and "Accessibility allowed" 45 seconds after it was switched off')
})
test('OCADE ended by Android in the middle of a task (low memory): the task goes on', async () => {
  await connected(); await home()
  await sh(`am send-trim-memory ${APP} RUNNING_CRITICAL`).catch(e => note('trim memory', String(e.message).split('\n')[0]))
  const since = Date.now()
  let again = false
  script(openProbe, screen => tap(screen, 'Keep'), (_, r, request) => (again = JSON.stringify(request.contents.at(-1)).includes('OCADE restarted')) && [fc('read_screen')], () => finish('Went on.'))
  const id = await send('Press Keep once')
  await until(() => logged('kept', since), 'the press', 40000)
  await sleep(1000)
  await sh(`run-as ${APP} kill -9 $(pidof ${APP})`)
  const t = await over(id, 90000)
  assert.deepEqual([t.status, t.result, again], ['done', 'Went on.', true])
  assert.equal(ph.lines.filter(l => l.at >= since && l.text.startsWith('kept')).length, 1)
})
test('the screen turned off in the middle of a task: it goes on or says why it cannot', async () => {
  await connected(); await home()
  await sh('settings put global stay_on_while_plugged_in 0')
  const since = Date.now()
  script(openProbe, () => [fc('wait', { seconds: 6 }), fc('read_screen')], screen => tap(screen, 'Keep'), () => finish('Pressed.'))
  const id = await send('Press Keep')
  try {
    await until(async () => (await ph.resumed()).includes(PROBE), 'the test app', 30000)
    await sh('input keyevent KEYCODE_SLEEP')
    const t = await over(id, 45000).catch(() => null)
    note('screen off during a task', { status: (await task(id)).status, result: t?.result, pressed: Boolean(logged('kept', since)), last: s.state.modelCalls.at(-1)?.contents.at(-1).parts.map(x => JSON.stringify(x.functionResponse?.response || x).slice(0, 200)) })
    assert.ok(t, 'the task neither ends nor says that the screen is off')
    assert.ok(logged('kept', since) || t.status === 'failed')
  } finally {
    await home(); await sh('settings put global stay_on_while_plugged_in 7')
    await cancel(id)
  }
})
test('"Answer with the screen off" is allowed: a task that arrives then is done', async () => {
  await connected(); await home()
  await sh(`dumpsys deviceidle whitelist +${APP}; settings put global stay_on_while_plugged_in 0; input keyevent KEYCODE_SLEEP`)
  await sleep(3000)
  const since = Date.now()
  script(openProbe, screen => tap(screen, 'Keep'), () => finish('Pressed.'))
  const id = await send('Press Keep')
  try {
    const t = await over(id, 45000).catch(() => null)
    note('task with the screen off', { status: (await task(id)).status, pressed: Boolean(logged('kept', since)), screen: s.state.modelCalls.at(-1)?.contents.at(-1).parts.map(x => JSON.stringify(x.functionResponse?.response || x).slice(0, 300)) })
    assert.equal(t?.status, 'done')
    assert.ok(logged('kept', since))
  } finally {
    await home(); await sh(`settings put global stay_on_while_plugged_in 7; dumpsys deviceidle whitelist -${APP}`)
    await cancel(id)
  }
})
test('Accessibility switched off later: the website stops saying that it is allowed', async () => {
  await connected()
  const state = async () => (await devices()).find(d => d.id === device.id).state?.permissions?.accessibility
  await until(async () => await state() === 'allowed', 'the permission on the website', 45000)
  await ph.accessibility(false)
  await home()
  await sh(`am start -n ${APP}/.MainActivity`) // opening the app is the moment it could tell
  const front = await until(async () => { const r = await ph.resumed(); return r && !r.includes('.MainActivity') && !/launcher/i.test(r) && r }, 'a screen of OCADE', 20000)
  note('opened with Accessibility off', front)
  await until(async () => await state() !== 'allowed', 'the website to hear it', 40000)
})
test('an update over an older version keeps the sign-in and the phone goes on working', async () => {
  device = null
  await adb('uninstall', APP)
  await adb('install', '-t', apk('old'))
  assert.match(await sh(`dumpsys package ${APP}`), /versionCode=1\b/)
  await connected()
  const before = await ph.token()
  await adb('install', '-r', '-t', apk('web'))
  assert.match(await sh(`dumpsys package ${APP}`), /versionCode=2\b/)
  assert.equal(await ph.token(), before)
  await until(ph.serving, 'the service after the update, without the person doing anything', 30000)
  script(() => finish('Still here.'))
  assert.equal((await over(await send('Are you there'))).status, 'done')
})

// ---------- the web app on this phone ----------
const PAGES = ['online', 'offline', 'control', 'library', 'recipes', 'files', 'projects', 'devices', 'permissions', 'activity', 'skills', 'apps', 'code', 'studio', 'business', 'study', 'create', 'settings']
const SOME = ['online', 'control', 'devices', 'permissions', 'settings', 'code']
/** What is measurably wrong on the page that is open: too wide, or a button too small for a finger. */
const faults = () => {
  const found = []
  if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`page ${document.documentElement.scrollWidth} px wide on a screen of ${innerWidth}`)
  for (const n of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')) {
    const r = n.getBoundingClientRect()
    if (!r.width || !r.height || r.right < 1 || r.left > innerWidth - 1 || r.bottom < 0 || r.top > innerHeight) continue
    if (getComputedStyle(n).visibility === 'hidden' || n.matches('.skip, .sr') || n.closest('p, li')) continue
    if (r.right > innerWidth + 1 && !n.closest('[style*=overflow], nav, .tabs, .scroller')) found.push(`outside: ${n.id || n.className || n.textContent.trim().slice(0, 30)}`)
    if (Math.min(r.width, r.height) < 24) found.push(`${Math.round(r.width)}x${Math.round(r.height)} px: ${n.id || n.getAttribute('aria-label') || n.textContent.trim().slice(0, 30)}`)
  }
  return [...new Set(found)]
}
async function webApp(hash = '') {
  await home()
  await sh(`am start -a android.intent.action.VIEW -p com.android.chrome -d 'http://127.0.0.1:${ph.WEB}/app${hash}'`)
  return ph.page()
}
test('the web app on this phone: every page in portrait, and the main ones dark, turned, with big text and in Hindi', async () => {
  const wrong = {}
  const chrome = await webApp()
  try {
    if (await chrome.evaluate(() => !document.querySelector('#login').hidden)) await signIn(chrome)
    await chrome.visible('#app', 30000)
    const pages = async (mode, list) => {
      for (const name of list) {
        await chrome.evaluate(n => { location.hash = '#/' + n }, name)
        await sleep(900)
        await shot(`web-${mode}-${name}`)
        const found = await chrome.evaluate(faults)
        if (found.length) wrong[`${mode} ${name}`] = found.slice(0, 8)
      }
    }
    await ph.night(false)
    await pages('light', PAGES)
    await ph.night(true); await pages('dark', FULL ? PAGES : SOME); await ph.night(false)
    await ph.turn(1); await pages('landscape', FULL ? PAGES : SOME); await ph.turn(0)
    await ph.font(2); await sleep(1500); await pages('text200', FULL ? PAGES : SOME); await ph.font(1)
    await chrome.evaluate(() => { localStorage.setItem('ocade.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('ocade.prefs') || '{}'), uiLang: 'hi' })); location.reload() })
    await sleep(3000)
    await pages('hindi', FULL ? PAGES : SOME)
  } finally {
    await chrome.evaluate(() => { localStorage.setItem('ocade.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('ocade.prefs') || '{}'), uiLang: 'en' })) }).catch(() => {})
    chrome.close()
    await ph.turn(0); await ph.font(1); await ph.night(false)
    note('web app faults', wrong)
  }
  assert.deepEqual(wrong, {})
})
test('the web app without internet: it opens again, says so, and comes back by itself', async () => {
  const chrome = await webApp()
  try {
    await chrome.visible('#app, #login', 30000)
    await chrome.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await sleep(1500)
    await ph.online(false); await sh('svc wifi disable; svc data disable')
    await until(() => chrome.evaluate(() => !navigator.onLine), 'Chrome to notice', 20000)
    await chrome.evaluate(() => { location.reload() })
    await sleep(3000)
    await shot('web-offline')
    assert.ok(await chrome.evaluate(() => Boolean(document.querySelector('#app:not([hidden]), #login:not([hidden])'))), 'the page is empty without internet')
    await ph.online(true); await sh('svc wifi enable; svc data enable')
    await until(() => chrome.evaluate(() => navigator.onLine && !document.body.classList.contains('is-offline')), 'the web app to be online again', 40000)
  } finally { await sh('svc wifi enable; svc data enable'); chrome.close() }
})
test('installed from Chrome: the prompt, the icon on the home screen, and full screen without an address bar', async () => {
  const chrome = await webApp()
  await chrome.send('Page.enable')
  await chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('beforeinstallprompt', () => { window.canInstall = true })" })
  await chrome.evaluate(() => { location.reload() })
  await chrome.visible('#app', 30000)
  await sleep(1000); await chrome.evaluate(() => document.body.click())
  const asked = await until(() => chrome.evaluate(() => window.canInstall === true), "Chrome's offer to install", 30000).catch(() => false)
  note('Chrome offers to install', asked)
  note('why not', await chrome.send('Page.getInstallabilityErrors').catch(e => e.message))
  await chrome.evaluate(() => document.querySelector('#install-app').click())
  await sleep(2500)
  await shot('install-1-prompt')
  chrome.close()
  assert.ok(asked, 'Chrome did not offer to install the web app')
  const pressed = []
  for (let i = 0; i < 3; i++) { // Chrome's own question, then on some versions the launcher's
    const node = (await ph.dump()).find(n => /^(install|add|add automatically|add to home screen|create|create shortcut)$/i.test(n.label) && n.clickable === 'true')
    if (!node) break
    pressed.push(node.label)
    await ph.tapAt(node.box); await sleep(3000); await shot(`install-2-pressed-${i}`)
  }
  note('buttons pressed to install', pressed)
  await sleep(8000); await home(); await sleep(1000)
  await shot('install-3-home')
  let icon = (await ph.dump()).find(n => n.label === 'OCADE')
  for (let i = 0; i < 3 && !icon; i++) { const [w, h] = await ph.size(); await sh(`input swipe ${Math.round(w * .8)} ${h >> 1} ${Math.round(w * .2)} ${h >> 1} 200`); await sleep(900); icon = (await ph.dump()).find(n => n.label === 'OCADE') }
  assert.ok(icon, 'no OCADE icon on the home screen')
  await ph.tapAt(icon.box); await sleep(5000)
  await shot('install-4-opened')
  assert.doesNotMatch(ph.words(await ph.dump()), /127\.0\.0\.1:4178/, 'opened with an address bar')
})

// ---------- Android's own words ----------
test("the labels of Android's own serious buttons in every language, read from the phone, for GuardSystemLabelsTest", async () => {
  const { readdirSync } = await import('node:fs'), { spawn } = await import('node:child_process'), { createInterface } = await import('node:readline')
  const tools = process.env.ANDROID_HOME + '/build-tools', aapt = `${tools}/${readdirSync(tools).sort((a, b) => parseFloat(a) - parseFloat(b)).at(-1)}/aapt2`
  const ENGLISH = { Uninstall: 'admin', Install: 'admin', Allow: 'admin', 'Only this time': 'admin', 'While using the app': 'admin', 'Allow only while using the app': 'admin', 'Ask every time': '', Delete: 'delete', Remove: 'delete', Reset: 'delete', 'Clear storage': 'delete', 'Clear data': 'delete', 'Erase all data': 'admin', Send: 'send', Share: 'send', Call: 'send', Cancel: '', Settings: '', Open: '', OK: '' }
  const packages = (await sh('pm list packages -f')).split('\n').map(l => /^package:(.*)=([\w.]+)$/.exec(l)).filter(Boolean)
  const paths = ['/system/framework/framework-res.apk', ...packages.filter(m => /\.(settings|packageinstaller|permissioncontroller|messaging|contacts|dialer)$/.test(m[2])).map(m => m[1])]
  const rows = {}
  for (const path of new Set(paths)) {
    const file = `${process.env.RUNNER_TEMP || '/tmp'}/labels.apk`
    await adb('pull', path, file)
    let name = '', values = {}
    const keep = () => {
      const english = (values[''] || values.en || '').trim()
      if (english in ENGLISH) for (const [language, label] of Object.entries(values)) if (/^[a-z]{2,3}$/.test(language) && language !== 'en') (rows[`${ENGLISH[english]}\t${english}\t${language}\t${label}`] ||= []).push(path.split('/').at(-1) + ':' + name)
      values = {}
    }
    const out = spawn(aapt, ['dump', 'resources', file], { stdio: ['ignore', 'pipe', 'ignore'] })
    for await (const line of createInterface({ input: out.stdout })) {
      const head = /^\s+resource \S+ (\S+)/.exec(line), value = /^\s+\(([^)]*)\) "(.*)"/.exec(line)
      if (head) { keep(); name = head[1] } else if (value) values[value[1]] = value[2]
    }
    keep()
  }
  const list = Object.entries(rows).map(([row, where]) => `${row}\t${where[0]}`).sort()
  ph.save(`labels-${sdk}.tsv`, list.join('\n') + '\n')
  for (const language of ['hi', 'ta']) for (const english of ['Uninstall', 'Install', 'Allow', 'Only this time', 'Delete', 'Send', 'Reset']) note(`label ${language} ${english}`, list.filter(r => r.split('\t')[1] === english && r.split('\t')[2] === language).map(r => r.split('\t')[3]))
  assert.ok(list.length > 100, `only ${list.length} labels found in ${paths.join(', ')}`)
})

// ---------- restarts, last because the phone loses its state ----------
test('the phone restarts in the middle of a task: OCADE comes back by itself and goes on', async () => {
  await connected(); await home()
  const since = Date.now()
  let again = false
  script(openProbe, screen => tap(screen, 'Keep'), (_, r, request) => (again = JSON.stringify(request.contents.at(-1)).includes('OCADE restarted')) && [fc('read_screen')], () => finish('Went on.'))
  const id = await send('Press Keep once')
  await until(() => logged('kept', since), 'the press', 40000)
  await sleep(1000)
  await adb('reboot')
  await sleep(8000)
  await ph.booted(); ph.listen()
  const t = await over(id, 120000)
  assert.deepEqual([t.status, t.result, again], ['done', 'Went on.', true])
})
test('a phone in Hindi: setup is in Hindi, Settings opens by name, and removing an app is asked first', async t => {
  await connected()
  await adb('root').catch(() => {}); await sleep(3000); await adb('wait-for-device')
  await tryTo("setprop persist.sys.locale hi-IN; settings put system system_locales hi-IN")
  if ((await sh('getprop persist.sys.locale')) !== 'hi-IN') return t.skip('this emulator does not let a test change its language')
  await adb('reboot'); await sleep(8000); await ph.booted(); ph.listen()
  await until(ph.serving, 'the service', 60000)
  const problems = []
  await setupPictures('hindi')
  await sh("am start -a android.intent.action.VIEW -d 'ocade://setup'"); await sleep(1500)
  if (!/[\u0900-\u097f]/.test(ph.words((await ph.dump()).filter(n => n.package === APP)))) problems.push('the setup screen is in English')
  // the model writes "Settings", the name it has read in the goal
  let said
  await home()
  script(() => [fc('open_app', { name: 'Settings' })], (_, r) => { said = r[0].response; return finish('Done.') })
  await over(await send('Open Settings', { permission: 'full' }))
  note('Hindi, open_app Settings', said)
  if (!said?.ok) problems.push('open_app "Settings": ' + said?.output)
  // Android's own page about the test app, with its button to remove it
  await home()
  await sh(`am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${PROBE}`); await sleep(2500)
  await shot('hindi-app-info')
  const REMOVE = '[^\'\\n]*अनइंस्टॉल[^\'\\n]*|[^\'\\n]*अनइंस्टॉल करें'
  const state = script(screen => find(screen, REMOVE) !== null && [fc('tap', { index: find(screen, REMOVE) })], () => finish('Pressed.'))
  const id = await send('Remove the test app', { permission: 'full' })
  const asked = await until(async () => { const x = await task(id); return x.form ? 'asked' : x.status === 'done' && 'pressed without asking' }, 'a question or a press', 40000).catch(() => 'the button was not found')
  await sleep(1000); await shot('hindi-remove-app')
  note('Hindi, remove an app', { asked, front: await ph.resumed(), screen: state.screen.slice(0, 700) })
  await cancel(id); await sh('input keyevent KEYCODE_BACK')
  if (asked !== 'asked') problems.push('remove an app: ' + asked)
  assert.deepEqual(problems, [])
})
test('OCADE did not crash once', async () => {
  assert.doesNotMatch(await sh('logcat -b crash -d'), new RegExp(`Process: ${APP}`))
})
