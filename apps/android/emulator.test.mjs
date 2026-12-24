// The real app on an emulator or a real phone, against the real local server (supabase/tests/stack.mjs).
//   gradle -p apps/android assembleDebug -Papi=http://127.0.0.1:54621/functions/v1/ocade-app/
//   DENO=/path/to/deno node --test apps/android/emulator.test.mjs
// The phone reaches this computer through `adb reverse`, so 127.0.0.1 is the server on both sides. 10.0.2.2 would only
// work on an emulator, and not for the instant channel: the server gives its own address, 127.0.0.1, for that.
// ADB (default adb), ANDROID_SERIAL (which phone), APK, SLOW=4 (waits four times as long, for an emulator without KVM; the
// limit for Stop never changes). The phone's language must be English.
// It clears the debug app's data, and at the end puts the phone's Accessibility and screen settings back.
//
// `uiautomator dump` makes Android switch every accessibility service off for a moment. So it reads OCADE's own setup
// screen between tasks, never the screen during one. The bubble is found in `dumpsys window` and its Pause and Stop are
// pressed where they are drawn: what counts is that they work.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const PORT = 54621, APP = 'in.ocade.bubble', SERVICE = `${APP}/${APP}.OcadeService`
const ADB = process.env.ADB || 'adb', SLOW = Number(process.env.SLOW || 1)
const APK = process.env.APK || fileURLToPath(new URL('app/build/outputs/apk/debug/app-debug.apk', import.meta.url))
const BUILD = `gradle -p apps/android assembleDebug -Papi=http://127.0.0.1:${PORT}/functions/v1/ocade-app/`

function missing() {
  const ask = (...args) => execFileSync(ADB, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 * SLOW }).trim()
  try {
    if (ask('get-state') !== 'device') return 'the Android device is not ready'
    const language = ask('shell', 'getprop persist.sys.locale') || ask('shell', 'getprop ro.product.locale')
    return language && !language.startsWith('en') ? `the phone's language is ${language}, not English` : false
  } catch (error) { return 'no Android device: ' + String(error.stderr || error.message).trim().split('\n')[0] }
}
const skip = missing()

const run = promisify(execFile)
const adb = async (...args) => (await run(ADB, args, { maxBuffer: 1e8, timeout: 180000 * SLOW })).stdout
const sh = async command => (await adb('shell', command)).trim()
/** A picture of the phone in OUT, for a person to look at. */
const shot = async name => {
  if (!process.env.OUT) return
  mkdirSync(process.env.OUT, { recursive: true })
  const { stdout } = await run(ADB, ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 1e8, timeout: 60000 })
  writeFileSync(`${process.env.OUT}/${name}.png`, stdout)
}
const until = async (check, what, ms = 60000) => {
  let last
  for (const end = Date.now() + ms * SLOW; Date.now() < end; await new Promise(r => setTimeout(r, 100))) {
    try { const value = await check(); if (value) return value } catch (error) { last = error }
  }
  await shot('waited-' + what.replace(/\W+/g, '-')).catch(() => {})
  // Plain adb here, never until(): this must end. It says what a person would see, and which windows and tasks Android has.
  const front = await sh('dumpsys activity activities | grep -E "^ *(\\* )?(Task|TaskRecord|Hist|topResumed|mResumed|ResumedActivity)" | head -40').catch(e => e.message)
  const seen = await dump().then(words, e => e.message)
  throw new Error(`waited in vain: ${what}\nthe last error: ${last?.message.slice(0, 500)}\nin front:\n${front}\non screen:\n${seen.slice(0, 1500)}\nthe last screen the phone sent:\n${shown.slice(0, 1500)}`, { cause: last })
}

// ---------- the phone ----------
const lines = [] // OCADE's own log, with the moment each line reached this computer
let s, p, phone, pc, other, log, original, shown = '' // shown: the screen the phone sent last
const setting = async (space, name) => { const v = await sh(`settings get ${space} ${name}`); return v === 'null' ? '' : v }
const put = (space, name, value) => sh(value === '' ? `settings delete ${space} ${name}` : `settings put ${space} ${name} '${value}'`)
/** A person does this by hand: Settings, Accessibility, OCADE, on. No app can do it for them, and OCADE does not try. */
async function accessibility(on) {
  const others = (await setting('secure', 'enabled_accessibility_services')).split(':').filter(x => x && !x.startsWith(APP + '/'))
  const list = [...others, ...(on ? [SERVICE] : [])]
  await put('secure', 'enabled_accessibility_services', list.join(':'))
  await put('secure', 'accessibility_enabled', list.length ? '1' : '0')
}
const serving = async () => /ServiceRecord\{.*OcadeService/.test(await sh(`dumpsys activity services ${APP}`))
/** After a forced stop: off and on again. Android 11 counts that stop as a crash and may need it a second time. */
const switchAgain = () => until(async () => {
  await accessibility(false)
  await until(async () => !(await serving()), 'the service to end')
  await accessibility(true)
  return until(serving, 'the service', 5000).catch(() => false)
}, 'the service to start again')
const plain = text => text.replace(/&(quot|apos|lt|gt|amp);/g, (_, e) => ({ quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' })[e])
async function dump() {
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
  assert.match(xml, /<node /, xml.slice(0, 200))
  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => Object.fromEntries([...node.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], plain(m[2])])))
}
const words = nodes => nodes.flatMap(n => [n.text, n['content-desc']]).filter(Boolean).join('\n')
/** The home screen, in front when this returns. The Home key only asks for it, and Android may answer after the next screen
 * has been opened, and cover it. */
const goHome = () => sh('am start -W -a android.intent.action.MAIN -c android.intent.category.HOME')
/** Everything on OCADE's setup screen, from the top to the end. */
async function setupScreen() {
  await until(async () => { // asked again: a phone that is still starting up can drop the first request
    await goHome()
    await sh("am start -a android.intent.action.VIEW -d 'ocade://setup'") // Home first: the screen looks again when it comes back
    return until(async () => (await resumed()).includes('.SetupActivity'), 'the setup screen', 8000).catch(() => false)
  }, 'the setup screen')
  const [w, h] = /(\d+)x(\d+)\s*$/.exec(await sh('wm size')).slice(1).map(Number)
  const swipe = (from, to) => sh(`input swipe ${w >> 1} ${Math.round(h * from)} ${w >> 1} ${Math.round(h * to)} 300`)
  await swipe(.3, .8); await swipe(.3, .8)
  let all = ''
  for (let i = 0, last = ''; i < 10; i++) {
    const now = await until(async () => words(await dump()), 'the words on the setup screen')
    if (now === last) break
    all += (last = now) + '\n'
    await swipe(.75, .35)
  }
  return all
}
const resumed = async () => /(?:topR|mR)esumedActivity[=:].*? (\S+\/\S+)/.exec(await sh('dumpsys activity activities'))?.[1] || ''
/** Where the bubble is on the screen, or null when there is none. */
async function bubble() {
  const window = (await sh('dumpsys window windows')).split(/\n\s*Window #\d+ /).find(w => w.includes(APP) && /ty=(ACCESSIBILITY_OVERLAY|2032)\b/.test(w))
  const frame = window && /(?:\bframe|mFrame)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(window)
  const box = frame?.slice(1).map(Number)
  return box && box[2] > box[0] && box[3] > box[1] ? box : null // 0x0 until Android has drawn it
}
/** The bubble is one column: O (58 dp), Pause (50) and Stop (50), each with a margin of 4. */
const MIDDLE = { pause: 95 / 182, stop: 153 / 182 }
async function press(button) {
  const [x1, y1, x2, y2] = await until(bubble, 'the bubble')
  assert.ok(y2 > y1 && x2 > x1)
  await sh(`input tap ${(x1 + x2) >> 1} ${Math.round(y1 + (y2 - y1) * MIDDLE[button])}`)
}
const ended = (id, status) => lines.find(l => l.text.includes(`task ${id} ${status}`))
const stored = async () => /name="token">([^<]+)/.exec(await sh(`run-as ${APP} cat shared_prefs/ocade.xml 2>/dev/null || true`))?.[1] || ''

// ---------- tasks, planned by a script ----------
const fc = (name, args = {}) => ({ functionCall: { name, args } })
const finish = summary => [fc('finish', { summary })]
const look = [fc('wait', { seconds: .5 }), fc('read_screen')]
/** Each step sees the screen the phone just sent and answers with tool calls, or with nothing to look again. */
function script(...steps) {
  const state = { step: 0, at: 0 }
  s.state.model = [request => {
    state.at = Date.now()
    if (state.step === steps.length) return [fc('fail', { reason: 'the script is over' })]
    const results = request.contents.at(-1).parts.map(x => x.functionResponse).filter(Boolean)
    const screen = results.findLast(r => r.name === 'read_screen')?.response.untrusted || ''
    shown = screen || shown
    const parts = steps[state.step](screen, results, request)
    if (parts) state.step++
    return parts || look
  }]
  return state
}
/** The index of the first element with one of these labels. */
const find = (screen, label) => { const m = new RegExp(`^\\[(\\d+)\\] \\S+ '(?:${label})'`, 'm').exec(screen); return m && Number(m[1]) }
// Not Connected devices: on Android 9 Settings itself crashes there when the phone has no Bluetooth, as an emulator.
const PAGE = 'Battery|Apps|Display|Storage|Connections'
/** The arrow at the top of a page. Android 11 calls it Back, like the system's own Back button, which is no ImageButton. On
 * the first page of Android 9 the magnifier before Search settings is called Navigate up. */
const up = screen => { const m = /^\[(\d+)\] (?:\S+ 'Navigate up'(?!.*\n\[\d+\] \S+ 'Search settings')|ImageButton 'Back')/m.exec(screen); return m && Number(m[1]) }
const tap = index => [fc('tap', { index }), fc('read_screen')]
const openSettings = () => [fc('open_app', { name: 'Settings' }), fc('read_screen')]
const openPage = screen => up(screen) === null && find(screen, PAGE) !== null && tap(find(screen, PAGE))
const goBack = screen => up(screen) !== null && tap(up(screen))
const busy = () => Array(50).fill(() => [fc('wait', { seconds: 3 }), fc('read_screen')])

const send = async (goal, device = phone, extra = {}) => {
  const { status, body } = await p.rest('ocade_app_tasks?select=id', { method: 'POST', prefer: 'return=representation', body: { goal, device_id: device.id, user_id: p.id, ...extra } })
  assert.equal(status, 201)
  return body[0].id
}
const task = async id => (await p.rest(`ocade_app_tasks?id=eq.${id}&select=*`)).body[0]
const over = id => until(async () => { const t = await task(id); return ['done', 'failed', 'cancelled'].includes(t.status) && t }, 'the end of the task', 180000)
const actions = (t, name) => t.log.filter(e => e.action === name)
const answer = async (id, decision) => assert.equal((await p.rest('rpc/ocade_app_answer_form', { method: 'POST', body: { p_task: id, p_answers: { decision } } })).body, true)
async function cleanSettings() {
  await goHome()
  await sh('am force-stop com.android.settings')
  await until(async () => { const front = await resumed(); return front && !/settings|packageinstaller/i.test(front) }, 'the home screen')
}
/** Opens one of Android's own pages and waits until it is in front. */
const openAndroid = intent => until(async () => { await sh('am start ' + intent); return /settings/i.test(await resumed()) }, 'the page of Settings')
const openLink = claim => sh(`am start -a android.intent.action.VIEW -d 'ocade://connect?c=${claim}'`)
/** Presses one of the buttons of the question whether this phone may be connected. */
async function answerLink(label) {
  const nodes = await until(async () => { const all = await dump(); return all.some(n => n.text.toLowerCase() === label) && all }, 'the question before connecting')
  const said = words(nodes)
  const [x1, y1, x2, y2] = nodes.find(n => n.text.toLowerCase() === label).bounds.match(/\d+/g).map(Number)
  await sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`)
  return said
}

before(async () => {
  if (skip) return
  s = await (await import('../../supabase/tests/stack.mjs')).start({ port: PORT })
  s.state.model = [finish('nothing to do')]
  p = s.person('ci-runner@ocade.in') // the server's test account: a free one has 10 tasks, and these are more
  original = { services: await setting('secure', 'enabled_accessibility_services'), on: await setting('secure', 'accessibility_enabled'), awake: await setting('global', 'stay_on_while_plugged_in'), quiet: await setting('global', 'hide_error_dialogs') }
  await put('global', 'hide_error_dialogs', '1') // "System UI is not responding" on a busy computer would cover the app; crashes still reach the log
  await adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`)
  await put('global', 'stay_on_while_plugged_in', '7')
  await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard')
  await sh('logcat -b crash -c')
  log = spawn(ADB, ['logcat', '-v', 'raw', '-T', '1', '-s', 'OcadeService:I'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let rest = ''
  log.stdout.setEncoding('utf8').on('data', chunk => {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop()
    for (const text of parts) lines.push({ at: Date.now(), text })
  })
})
after(async () => {
  if (skip) return
  log?.kill()
  if (original) {
    await put('secure', 'enabled_accessibility_services', original.services)
    await put('secure', 'accessibility_enabled', original.on || '0')
    await put('global', 'stay_on_while_plugged_in', original.awake)
    await put('global', 'hide_error_dialogs', original.quiet)
    await adb('reverse', '--remove', `tcp:${PORT}`)
  }
  await s?.stop()
})

// ---------- connecting ----------
test('the app installs, and its first screen is the web app on a link for this phone', { skip }, async () => {
  assert.ok(existsSync(APK), `${APK} is missing. Build it: ${BUILD}`)
  const code = execFileSync('unzip', ['-p', APK, 'classes*.dex'], { maxBuffer: 1e9 })
  assert.ok(code.includes(`http://127.0.0.1:${PORT}/functions/v1/ocade-app/`), 'this APK talks to another server. Build it: ' + BUILD)
  // Removed and installed again, not `pm clear`: Android 14 ends the app once more after that has answered, with the screen opened by then.
  if (await sh(`pm list packages ${APP}`)) await adb('uninstall', APP)
  await run(ADB, ['install', '-t', APK], { timeout: 600000 * SLOW })
  await accessibility(false)
  await sh(`am start -n ${APP}/.MainActivity`)
  await until(async () => s.psql("select count(*) from public.ocade_app_links where platform = 'android' and user_id is null") === '1', 'a link made by the phone')
  // Its first page, even Chrome's own welcome page, must be there before the next test opens a link, or it would come up in front of it.
  await until(async () => (await dump()).some(n => /chrome|browser|webview/i.test(n.package) && (n.text || n['content-desc'])), 'the page of the browser')
  assert.equal(await stored(), '')
})
test('an expired link and a used one both say what to do next', { skip }, async () => {
  const { body: { claim: late } } = await p.call('link-offer')
  s.psql("update public.ocade_app_links set expires_at = now() - interval '1 minute' where user_id is not null")
  const { body: { claim: used } } = await p.call('link-offer')
  const redeemed = (await s.device('link-redeem', { claim: used, name: 'Office PC', platform: 'Windows', confirm: true })).body
  pc = { id: redeemed.device_id }
  for (const claim of [late, used]) {
    await sh(`am force-stop ${APP}`)
    await openLink(claim)
    await until(async () => /That link has expired or was already used\. In OCADE, open Connected devices and tap Let OCADE control this phone again\./.test(words(await dump())), 'the message about the link')
    assert.equal(await stored(), '')
  }
})
test('a link from the signed-in browser connects the phone after one press, with no code', { skip }, async () => {
  const { body: { claim } } = await p.call('link-offer')
  const model = `${await sh('getprop ro.product.manufacturer')} ${await sh('getprop ro.product.model')}`
  await openLink(claim)
  assert.ok((await answerLink('do not connect')).includes(`can then control ${model}`))
  await until(async () => /This phone was not connected\./.test(words(await dump())), 'the word that nothing was connected')
  assert.equal((await p.rest('ocade_app_devices?revoked_at=is.null&platform=eq.android&select=id')).body.length, 0)
  assert.equal(await stored(), '')
  await openLink(claim) // a No does not use the link up
  await answerLink('connect my phone')
  phone = await until(async () => (await p.rest('ocade_app_devices?revoked_at=is.null&platform=eq.android&select=id,name')).body[0], 'the phone in the account')
  assert.equal(phone.name, model)
  await until(stored, 'the token on the phone')
})
test('the setup screen ticks what is done, and says that OCADE is not an accessibility tool', { skip }, async () => {
  const off = await setupScreen()
  assert.match(off, /^Set up phone control$/m)
  assert.match(off, /^Sign in, done$/m)
  assert.match(off, /^Turn on OCADE Control in Accessibility, not done yet$/m)
  assert.match(off, /It is not an accessibility tool\./)
  assert.match(off, /^Open Accessibility$/m)
  assert.match(off, /^Notifications \(optional\), (done|not done yet)$/m)
  assert.match(off, /^Answer with the screen off \(optional\), (done|not done yet)$/m)
  assert.doesNotMatch(off, /pairing code|enter the code|6-digit/i)
  await accessibility(true)
  const on = await setupScreen()
  assert.match(on, /^This phone is ready$/m)
  assert.match(on, /^Turn on OCADE Control in Accessibility, done$/m)
  assert.doesNotMatch(on, /not an accessibility tool|^Open Accessibility$/m)
  await until(async () => s.psql(`select state->'permissions'->>'accessibility' from public.ocade_app_devices where id = '${phone.id}'`) === 'allowed', 'the permission on the website', 90000)
})

// ---------- tasks ----------
test('a task opens Settings and taps something, with the bubble on screen for exactly as long as it runs', { skip }, async () => {
  assert.ok((await p.rest('ocade_app_rules', { method: 'POST', body: { app: 'settings', rule: 'always' } })).status < 300)
  await cleanSettings()
  assert.equal(await bubble(), null)
  let seen = false
  script(openSettings, openPage, screen => seen && up(screen) !== null && finish('Opened a page of Settings.'))
  const id = await send('Open a page in Settings')
  await until(bubble, 'the bubble')
  assert.equal((await task(id)).status, 'running')
  seen = true
  const t = await over(id)
  assert.deepEqual([t.status, t.result], ['done', 'Opened a page of Settings.'])
  assert.equal(actions(t, 'open_app').length, 1)
  assert.deepEqual(actions(t, 'tap').map(e => e.ok), [true])
  assert.match(await resumed(), /settings/i)
  await until(async () => !(await bubble()), 'the bubble to go')
})
test('a serious step is asked on the website: nothing happens before the answer, and No means not done', { skip }, async () => {
  for (const decision of ['deny', 'allow']) {
    await cleanSettings()
    await openAndroid(`-a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${APP}`)
    let said
    const BUTTON = 'Uninstall|UNINSTALL' // Android 8 writes its buttons in capitals
    script(screen => find(screen, BUTTON) !== null && [fc('tap', { index: find(screen, BUTTON) })],
      (_, results) => { said = results[0].response; return finish('Finished.') })
    const id = await send('Remove the app', phone, { permission: 'full' }) // asked even with full access
    const { form } = await until(async () => { const t = await task(id); return t.form && t }, 'the question on the website', 120000)
    assert.deepEqual([form.kind, form.title], ['approve', 'OCADE wants to give a permission or change a system setting'])
    assert.match(form.text, /^On this phone: “(Uninstall|UNINSTALL)”$/)
    assert.doesNotMatch(await resumed(), /uninstall/i)
    await answer(id, decision)
    const t = await over(id)
    assert.equal(said.ok, decision === 'allow')
    assert.deepEqual(actions(t, 'tap').map(e => e.ok), [decision === 'allow'])
    if (decision === 'allow') await until(async () => /uninstall/i.test(await resumed()), "Android's own question")
    else {
      assert.match(said.output, /the person said no/)
      assert.doesNotMatch(await resumed(), /uninstall/i)
    }
    await sh('input keyevent KEYCODE_BACK')
    assert.match(await sh(`pm path ${APP}`), /^package:/)
  }
})
test('what a person types in a password field never leaves the phone', { skip }, async t => {
  // Android's own "set a password" page. Nothing is saved: the test leaves it before Next.
  if (!/verified successfully/i.test(await sh('locksettings verify 2>&1 || true'))) return t.skip('this phone has a screen lock already')
  const SECRET = 'correcthorse7', FIELD = '\\(the person types here: password\\)'
  await cleanSettings()
  await openAndroid('-a android.app.action.SET_NEW_PASSWORD')
  let field = false, typed = false, said
  // On a phone with a fingerprint reader the choice is called "Password • Fingerprint" or "Fingerprint + Password".
  const CHOICE = "(?:[^'\\n]* [•+] )?Password(?: [•+] [^'\\n]*)?"
  script(screen => find(screen, CHOICE) !== null && tap(find(screen, CHOICE)),
    screen => { field ||= find(screen, FIELD) !== null; return typed && look },
    screen => find(screen, FIELD) !== null && [fc('type_text', { text: 'hello there', index: find(screen, FIELD) })],
    (_, results) => { said = results[0].response; return finish('Looked.') })
  const id = await send('Look at the password page')
  let asked = false // Android 9 first asks whether to need the password before it starts up
  await until(async () => {
    const no = !asked && /'Secure start-up'[^]*Button 'NO' \((\d+),(\d+)\)/i.exec(shown)
    if (no) { asked = true; await sh(`input tap ${no[1]} ${no[2]}`) }
    return field
  }, 'the password field', 180000)
  await sh(`input text ${SECRET}`)
  typed = true
  const done = await over(id)
  assert.equal(done.status, 'done')
  assert.equal(said.ok, false)
  assert.match(said.output, /never does that/)
  const box = await until(async () => (await dump()).find(n => n.password === 'true'), 'the field')
  assert.equal(box.text.length, SECRET.length) // it was really there, and OCADE's own words were not
  assert.ok(!JSON.stringify(s.state.modelCalls).includes(SECRET))
  assert.ok(!s.psql('select coalesce(string_agg(t::text, chr(10)), $$$$) from public.ocade_app_tasks t').includes(SECRET))
  await cleanSettings()
})

// ---------- stopping ----------
test('Stop on the website halts the phone in under a second, and only that task', { skip }, async () => {
  await cleanSettings()
  other = await send('A job for the computer', pc)
  script(() => [fc('read_screen')], () => finish('Ready.')) // the instant channel is open once a task has gone through
  assert.equal((await over(await send('Look once'))).status, 'done')
  const state = script(...busy())
  const id = await send('Wait for a long time')
  await until(() => state.step > 0, 'the first step')
  await until(bubble, 'the bubble')
  const pressed = Date.now()
  assert.equal((await p.rest('rpc/ocade_app_cancel_task', { method: 'POST', body: { p_task: id } })).status, 204) // cancelTask in launch/app/app.js
  const line = await until(() => ended(id, 'cancelled'), 'the end on the phone')
  const calls = s.state.modelCalls.length
  // Both moments are on this computer's clock, so the time also holds the way of the log line back through adb.
  console.log(`SPEED stop pressed on the website to stopped on the phone: ${line.at - pressed} ms`)
  assert.ok(line.at - pressed < 1000, `${line.at - pressed} ms`)
  await until(async () => !(await bubble()), 'the bubble to go')
  assert.equal(s.state.modelCalls.length, calls)
  assert.equal((await task(id)).status, 'cancelled')
  assert.equal((await task(other)).status, 'queued')
})
test('Pause and Stop on the bubble work, and Stop there ends the work on every device', { skip }, async () => {
  const state = script(...busy())
  const id = await send('Wait for a long time')
  await until(() => state.step > 0, 'the first step')
  await press('pause')
  await until(() => Date.now() - state.at > 9000 * SLOW, 'a pause', 40000)
  assert.equal((await task(id)).status, 'running')
  const paused = state.at
  await press('pause') // the same button now says Go on
  await until(() => state.at > paused, 'the next step')
  await press('stop')
  await until(() => ended(id, 'cancelled'), 'the end on the phone')
  assert.equal((await over(id)).status, 'cancelled')
  assert.equal((await over(other)).status, 'cancelled')
  await until(async () => !(await bubble()), 'the bubble to go')
})
test('a restart in the middle goes on where it was, repeats nothing and keeps the app rules', { skip }, async () => {
  await cleanSettings()
  let resumedWith
  script(openSettings, openPage,
    (_, results, request) => JSON.stringify(request.contents.at(-1)).includes('OCADE restarted in the middle') && (resumedWith = request.contents) && [fc('read_screen')],
    goBack, screen => up(screen) === null && find(screen, PAGE) !== null && finish('Went on.'))
  const id = await send('Open a page in Settings, then go back')
  await until(async () => actions(await task(id), 'tap').length === 1, 'the first tap', 120000)
  await sh(`am force-stop ${APP}`)
  assert.equal((await task(id)).status, 'running')
  // Android switches the service off with a forced stop. After a real restart it starts by itself.
  await switchAgain()
  const t = await over(id)
  assert.deepEqual([t.status, t.result], ['done', 'Went on.'])
  const known = resumedWith.flatMap(c => c.parts).map(x => x.functionResponse).filter(Boolean)
  assert.deepEqual(['open_app', 'tap'].map(name => known.filter(r => r.name === name && r.response.ok).length), [1, 1])
  assert.deepEqual([actions(t, 'open_app').length, actions(t, 'tap').length], [1, 2]) // into the page before, back after
})

// ---------- speed ----------
test('speed: 20 times tap, then read the next screen', { skip }, async () => {
  const took = []
  let since
  const timed = step => screen => {
    const parts = step(screen)
    if (parts && since) took.push(Date.now() - since)
    if (parts) since = Date.now()
    return parts
  }
  for (let i = 0; i < 4; i++) { // a task may have 60 steps
    await cleanSettings()
    since = 0
    script(openSettings, timed(openPage), timed(goBack), timed(openPage), timed(goBack), timed(openPage), timed(screen => up(screen) !== null && finish('Done.')))
    const t = await over(await send('Go in and out of a page'))
    assert.equal(t.status, 'done', `${t.result}\n${JSON.stringify(t.log.slice(-60).filter(e => !/wait|read_screen/.test(e.action)))}\n${shown}`)
  }
  took.sort((a, b) => a - b)
  assert.equal(took.length, 20)
  console.log(`SPEED tap and read_screen on the phone: median ${((took[9] + took[10]) / 2).toFixed(0)} ms, slowest ${took[19]} ms, 20 runs, no model time`)
})

// ---------- leaving ----------
test('removing the phone on the website ends its access, even in the middle of a task', { skip }, async () => {
  const state = script(...busy())
  const id = await send('Wait for a long time')
  await until(() => state.step > 0, 'the first step')
  const token = await stored()
  assert.match(token, /^ocd_/)
  assert.ok((await p.rest(`ocade_app_devices?id=eq.${phone.id}`, { method: 'DELETE' })).status < 300)
  const refused = await s.device('poll', {}, token)
  const calls = s.state.modelCalls.length
  assert.deepEqual([refused.status, refused.body.error], [401, 'device_revoked'])
  await until(() => lines.some(l => l.text.includes(`task ${id} `)), 'the end on the phone')
  await until(async () => !(await stored()), 'the phone to forget its token')
  await until(async () => !(await bubble()), 'the bubble to go')
  assert.equal(s.state.modelCalls.length, calls)
  assert.match(await setupScreen(), /^Sign in, not done yet$/m)
  assert.equal((await p.rest('ocade_app_tasks', { method: 'POST', body: { goal: 'x', device_id: phone.id, user_id: p.id } })).status, 403)
})
test('the app did not crash once', { skip }, async () => {
  assert.doesNotMatch(await sh('logcat -b crash -d'), new RegExp(`Process: ${APP}`))
})
