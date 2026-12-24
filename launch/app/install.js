// Installing the web app: the browser's own prompt where there is one, steps with pictures where there is not. The landing
// page (story/page.js) and the app share this file, so it imports nothing.

let prompt // the browser's saved install prompt (Chrome, Edge, Samsung Internet)
let justInstalled = false
const listeners = new Set()
const changed = () => { for (const fn of listeners) fn() }
addEventListener('beforeinstallprompt', e => {
  e.preventDefault()
  prompt = e
  changed()
})
addEventListener('appinstalled', () => {
  prompt = null
  justInstalled = true
  changed()
})

/** 'ios' | 'android' | 'mac' | 'windows' | 'linux': iPadOS reports a Mac, but only an iPad has touch. */
export function platform(nav = navigator) {
  const ua = nav.userAgent
  if (/iPhone|iPod|iPad/.test(ua) || (/Mac/.test(nav.platform) && nav.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  const p = String(nav.userAgentData?.platform || nav.platform || ua).toLowerCase()
  return /mac/.test(p) ? 'mac' : /win/.test(p) ? 'windows' : 'linux'
}
/** True inside the installed app (its own window), on every platform. */
export const isInstalled = () => ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true
const onInstallChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }

function installSteps(os = platform(), ua = navigator.userAgent) {
  if (os === 'ios') return [['Tap Share. If you do not see it, tap the three dots first.', 'share'], ['Scroll down and tap Add to Home Screen.', 'add'], ['Tap Add. Open OCADE from your Home Screen.', 'home']]
  if (os === 'android') return [['Open the browser menu (three dots).'], ['Tap Install app or Add to Home screen.'], ['Open OCADE from your home screen.']]
  if (os === 'mac' && /Safari/.test(ua) && !/Chrome|Edg/.test(ua)) return [['In the menu bar choose File, then Add to Dock.'], ['Select Add. Open OCADE from the Dock.']]
  if (/Firefox/.test(ua)) return [['Firefox cannot install web apps on every computer.'], ['Open ocade.in/app in Chrome or Edge, then select Install app.']]
  return [['Open the browser menu.'], ['Select Install OCADE, or Save and share, then Install page as app.'], ['OCADE opens in its own window and stays in your taskbar.']]
}
// What the iPhone shows at each step, drawn in the page's own text colour so it fits light and dark. The words in them are
// the phone's own; the step beside each picture says the same, so screen readers skip the pictures.
const frame = inside => `<svg viewBox="0 0 220 96" width="220" height="96" aria-hidden="true" data-no-translate fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" font-family="system-ui, sans-serif"><rect x="1" y="1" width="218" height="94" rx="14" opacity=".28"/>${inside}</svg>`
const RING = 'stroke="#2f9e78" stroke-width="2.6"'
const shareMark = (x, y) => `<g transform="translate(${x} ${y})"><path d="M-5-2h-3v13H8V-2H5M0 5v-15M-4-6l4-4 4 4"/></g>`
const PICTURES = {
  share: frame(`<path d="M22 24h176M22 36h120" opacity=".22"/><path d="M1 56h218" opacity=".28"/><g opacity=".45"><path d="m30 70-6 6 6 6M66 70l6 6-6 6M146 70h8v14h-8zM158 72v12h-8"/><path d="M186 70h14v14h-14z"/></g>${shareMark(110, 76)}<circle cx="110" cy="75" r="17" ${RING}/>`),
  add: frame(`<path d="M20 20h100M20 78h80" opacity=".22"/><path d="M1 32h218M1 66h218" opacity=".28"/><text x="18" y="54" font-size="14" fill="currentColor" stroke="none">Add to Home Screen</text><path d="M184 41h16v16h-16zM192 45v8M188 49h8"/><rect x="8" y="35" width="204" height="28" rx="8" ${RING}/>`),
  home: frame(`<text x="18" y="26" font-size="12" fill="currentColor" stroke="none" opacity=".6">Cancel</text><text x="188" y="26" font-size="13" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">Add</text><rect x="168" y="10" width="40" height="24" rx="8" ${RING}/><path d="M1 42h218" opacity=".28"/><rect x="20" y="52" width="32" height="32" rx="8" fill="#070b0a" stroke="currentColor"/><circle cx="36" cy="68" r="8" stroke="#fff" stroke-width="3"/><text x="64" y="73" font-size="14" fill="currentColor" stroke="none">OCADE</text>`)
}
const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }

/** What an installed web app can and cannot do, said before the person expects more from it. */
export const LIMITS = 'The app sits in your taskbar, dock or Home Screen, not in the system tray. It cannot control other apps or browser tabs by itself: the small OCADE Companion does that on a computer, and the OCADE Android app on a phone.'

/** Installs with the browser's prompt, or shows the steps. Resolves 'accepted', 'dismissed' or 'steps'. */
export async function install() {
  if (!prompt) return showSteps()
  const p = prompt
  prompt = null // a prompt works once
  p.prompt()
  const { outcome } = await p.userChoice
  changed()
  return outcome
}
function showSteps() {
  const d = make('dialog', { className: 'dialog sheet glass', id: 'install-dialog' })
  d.setAttribute('aria-labelledby', 'install-title')
  // Chrome offers its prompt only after a tap and some seconds on the page, so it can arrive while this is open.
  const now = make('button', { type: 'button', className: 'btn pill bright primary', textContent: 'Install now' })
  const close = make('button', { className: 'btn pill', textContent: 'Close' })
  const draw = () => { now.hidden = !prompt }
  d.append(make('form', { method: 'dialog' },
    make('h2', { id: 'install-title', textContent: 'Add OCADE to this device' }),
    make('ol', { className: 'steps install-steps' }, ...installSteps().map(([text, picture]) => make('li', {}, make('span', { textContent: text }), picture ? make('div', { innerHTML: PICTURES[picture] }) : ''))),
    platform() === 'ios' ? make('p', { className: 'banner', textContent: 'Sign in once inside the new app. Notifications on iPhone and iPad work only there.' })
      : platform() === 'android' ? '' : make('p', { className: 'muted fine', textContent: LIMITS }),
    make('div', { className: 'row end' }, close, now)))
  document.body.append(d)
  draw()
  const stop = onInstallChange(draw)
  return new Promise(resolve => {
    let outcome = 'steps'
    now.onclick = async () => { outcome = await install(); d.close() }
    d.onclose = () => { stop(); d.remove(); resolve(outcome) }
    d.showModal()
  })
}

/** A button that installs OCADE: shown until OCADE runs as an installed app. */
export function mountInstallButton(node, say) {
  const draw = () => { node.hidden = justInstalled || isInstalled() }
  node.onclick = async () => {
    if ((await install()) === 'accepted') say(platform() === 'android' ? 'OCADE is installed. Open it from your home screen.' : 'OCADE is installed. Open it from your apps.')
  }
  onInstallChange(draw)
  matchMedia('(display-mode: standalone)').addEventListener?.('change', draw)
  draw()
}
