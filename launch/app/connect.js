// Connect a device. Signing in is the connection: the Companion and the Android app join the account that is open in
// this browser, through an ocade:// link or by opening this page themselves. There is no code to see or type.
import { platform } from './install.js'

const DOWNLOADS = {
  windows: { href: '/download/windows', file: 'OCADE-Companion-Windows.exe', name: 'Windows' },
  mac: { href: '/download/macos', file: 'OCADE-Companion-macOS.zip', name: 'macOS' },
  linux: { href: '', file: '', name: 'Linux' },
  android: { href: '/download/android', file: 'OCADE-Android.apk', name: 'Android' }
}
const LINUX = 'pip install "ocade-companion @ git+https://github.com/CARCC-OCADE/OCADE-AGI#subdirectory=apps/companion" && ocade-companion'
/** What the system will say about a download that has no signing certificate yet, and what that means. */
const WARNINGS = {
  windows: 'Windows will show “Windows protected your PC” because this file has no paid signing certificate yet. That message means Windows does not know the publisher. It is not a virus result, and we cannot remove it. Compare the SHA-256 below before you open the file. If it differs, delete the file.',
  mac: 'macOS will say it cannot check the app for malicious software, because the app is not signed with an Apple certificate yet. Compare the SHA-256 below first. If you decide to trust it, macOS offers Open Anyway in System Settings, Privacy & Security. If the value differs, delete the file.',
  android: 'Android asks before it installs an app from a browser. After installing, Android may also ask you to allow restricted settings. The app shows each step.'
}
let sums
/** The published SHA-256 of a download, or '' while it cannot be read. */
async function checksum(file) {
  sums ||= fetch('/download/checksums.json').then(r => (r.ok ? r.json() : {}), () => ({}))
  const found = (await sums)[file]
  if (!found) sums = undefined
  return found || ''
}

export function connectFlow(ctx, { api, route, deviceJoined }) {
  const { state, say, ask, el, loadDevices } = ctx
  const $ = s => document.querySelector(s)
  const d = $('#connect-dialog')
  const phase = name => { d.dataset.phase = name }
  const here = platform()

  function drawInstall(os) {
    const get = DOWNLOADS[os]
    const sha = el('code', { className: 'sha', textContent: 'Loading…' })
    if (get.file) checksum(get.file).then(v => { sha.textContent = v || 'Not published yet. Wait for it before you open the file.' })
    $('#connect-get').replaceChildren(
      el('h2', { textContent: os === 'android' ? 'Let OCADE control this phone' : `OCADE Companion for ${get.name}` }),
      el('p', { className: 'muted', textContent: os === 'android' ? 'Download OCADE Control and open it. It signs in by itself and guides you through one Android setting.'
        : 'Download it once and open it. It sits in the tray and connects to this account by itself.' }),
      WARNINGS[os] ? el('p', { className: 'banner', textContent: WARNINGS[os] }) : '',
      get.file ? el('div', { className: 'stack' }, el('small', { textContent: 'SHA-256 of ' + get.file }), sha) : el('pre', { className: 'command' }, el('code', { textContent: LINUX })),
      el('div', { className: 'row end' }, el('button', { type: 'button', className: 'link-btn', textContent: os === 'android' ? 'I already have it' : 'Already on this computer', onclick: () => phase('opening') }), get.href
        ? el('button', { type: 'button', className: 'btn primary', textContent: os === 'android' ? 'Download OCADE Control' : 'Download Companion', onclick: () => { location.href = get.href; phase('waiting') } })
        : el('button', { type: 'button', className: 'btn primary', textContent: 'Copy command', onclick: () => { ctx.copy(LINUX); phase('waiting') } })))
    phase('install')
  }
  const account = () => state.account?.email || 'this account'
  /** Typing an address on another device is where people give up: share it through what they already use. */
  async function sendLink() {
    const url = location.origin + '/app'
    if (!navigator.share) return ctx.copyLink(url)
    await navigator.share({ title: 'OCADE', url }).catch(() => {})
  }
  /** Another device: it signs in to the same account there, and appears here by itself. */
  function drawOther() {
    const step = textContent => el('li', { textContent })
    $('#connect-other').replaceChildren(
      el('h2', { textContent: 'Connect another device' }),
      el('p', { className: 'muted', textContent: `Sign in to ${account()} on that device. Signing in is the connection.` }),
      el('h3', { textContent: 'Computer' }), el('ol', { className: 'steps' }, step('On the computer, open ocade.in/app and sign in to the same account.'), step('Select OCADE Control, then Connect a device.')),
      here === 'ios' || here === 'android' ? el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn primary', textContent: 'Send the link to my computer', onclick: sendLink })) : '',
      el('h3', { textContent: 'Android phone' }), el('ol', { className: 'steps' }, step('Open ocade.in and tap Install app.'), step('Open OCADE from your home screen and sign in once.')),
      el('h3', { textContent: 'iPhone or iPad' }), el('ol', { className: 'steps' }, step('Open ocade.in in Safari and tap Install app.'), step('Follow the pictures, then sign in once.')),
      el('p', { className: 'muted fine', textContent: 'On iPhone you can chat and send tasks to your computer. Apple does not let any web app control other iPhone apps.' }),
      el('div', { className: 'row end' }, el('a', { className: 'btn small', href: '#/usb', textContent: 'Use an Android phone by USB', onclick: () => d.close() })))
    phase('other')
  }

  /** Connect a device. A phone itself is connected by signing in, so there this adds another one. */
  async function pair() {
    if (here !== 'android') return pairThis()
    if (!navigator.onLine) return say('Connect to the internet to add a device.')
    drawOther()
    d.showModal()
    announce(await watcher(new Set(state.devices.map(x => x.id))))
  }
  const announce = dev => {
    if (!dev) return
    say(`${dev.name} is connected and ready for tasks.`)
    deviceJoined(dev)
  }
  /** This computer through the Companion, or this Android phone through OCADE Control. */
  async function pairThis() {
    if (!navigator.onLine) return say('Connect to the internet to add a device.')
    const known = new Set(state.devices.map(x => x.id))
    const link = $('#open-companion')
    link.setAttribute('aria-disabled', 'true')
    link.href = '#'
    $('#connect-this').textContent = here === 'android' ? 'Let OCADE control this phone' : 'Connect this computer'
    $('#connect-this-text').textContent = here === 'android' ? 'If OCADE Control is on this phone, open it. It joins your account by itself.' : 'If OCADE Companion is on this computer, open it. It joins your account by itself.'
    link.textContent = here === 'android' ? 'Open OCADE Control' : 'Open OCADE Companion'
    // The first computer (or phone) has nothing to open yet, so the download comes first.
    const first = !state.devices.some(x => ctx.deviceIsPhone(x) === (here === 'android'))
    if (here === 'ios') phase('iphone')
    else if (first) drawInstall(here)
    else phase('opening')
    d.showModal()
    const wait = watcher(known)
    if (here !== 'ios') {
      const claim = await api('link-offer', {}).then(r => r.claim, () => null)
      // The hand-off is a link the person presses, never automatic: a scripted ocade:// navigation that no app
      // answers leaves Chrome waiting on it, and every later link in the page then stops working.
      if (claim) {
        link.href = 'ocade://connect?c=' + encodeURIComponent(claim)
        link.removeAttribute('aria-disabled')
      } else if (d.dataset.phase === 'opening') drawInstall(here)
    }
    announce(await wait)
  }
  function watcher(known) {
    return new Promise(resolve => {
      const finish = dev => {
        clearInterval(tick)
        if (d.open) d.close()
        resolve(dev)
      }
      const tick = setInterval(async () => {
        if (!d.open) return finish(null)
        await loadDevices()
        const fresh = state.devices.find(x => !known.has(x.id))
        if (fresh) finish(fresh)
      }, 1500)
    })
  }
  /** #/connect/<claim>: a Companion or the Android app opened this page; this signed-in browser approves it. */
  async function approve(claim) {
    history.replaceState(null, '', '#/control')
    try {
      let r = await api('link-approve', { claim }).catch(e => e)
      if (r.message === 'confirm' || r.status === 409) {
        const ok = await ask({ title: `Add a device to ${account()}?`, text: `${r.data?.name || 'A device'} on another network asked to join your account. It could then receive your tasks. Continue only if you opened OCADE on it yourself just now.`, ok: 'Add my device' })
        if (!ok) return route()
        r = await api('link-approve', { claim, confirm: true })
      }
      if (r instanceof Error) throw r
      await loadDevices()
      say(`${r.device.name} is connected.`)
    } catch (e) {
      say(e.status === 404 ? 'That connect link has expired or was already used. Open OCADE on the device again to get a new one.' : 'Connecting did not finish. Open OCADE on the device to try again.')
    }
    route()
  }
  $('[data-action=need-companion]').onclick = () => drawInstall(here)
  $('[data-action=other-device]').onclick = $('[data-action=connect-computer]').onclick = drawOther
  $('#open-companion').onclick = e => {
    if (e.currentTarget.getAttribute('aria-disabled') === 'true') return e.preventDefault()
    phase('waiting')
  }
  $('[data-action=download-again]').onclick = () => drawInstall(here)
  return { pair, pairThis, approve }
}
