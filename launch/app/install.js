// Installing the web app: the browser's own prompt where there is one, plain steps where there is not. One codebase
// serves the website and the installed app, so this only decides what to say on each device.
import { icon } from './icons.js'

let prompt // the browser's saved install prompt (Chrome, Edge, Samsung Internet)
const listeners = new Set()
const changed = () => { for (const fn of listeners) fn() }
addEventListener('beforeinstallprompt', e => {
  e.preventDefault()
  prompt = e
  changed()
})
addEventListener('appinstalled', () => {
  prompt = null
  localStorage.setItem('ocade.installed', '1')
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
export const canPrompt = () => Boolean(prompt)
export const onInstallChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }

export function installSteps(os = platform(), ua = navigator.userAgent) {
  if (os === 'ios') return ['Tap the Share button (a square with an arrow).', 'Scroll down and tap Add to Home Screen.', 'Tap Add. Open OCADE from your Home Screen.']
  if (os === 'android') return ['Open the browser menu (three dots).', 'Tap Install app or Add to Home screen.', 'Open OCADE from your home screen.']
  if (os === 'mac' && /Safari/.test(ua) && !/Chrome|Edg/.test(ua)) return ['In the menu bar choose File, then Add to Dock.', 'Select Add. Open OCADE from the Dock.']
  if (/Firefox/.test(ua)) return ['Firefox cannot install web apps on every computer.', 'Open ocade.in/app in Chrome or Edge, then select Install app.']
  return ['Open the browser menu.', 'Select Install OCADE, or Save and share, then Install page as app.', 'OCADE opens in its own window and stays in your taskbar.']
}

/** What an installed web app can and cannot do, said before the person expects more from it. */
export const LIMITS = 'The app sits in your taskbar, dock or Home Screen, not in the system tray. It cannot control other apps or browser tabs by itself: the small OCADE Companion does that on a computer, and the OCADE Android app on a phone.'

/** Installs with the browser's prompt, or shows the steps. Resolves 'accepted', 'dismissed' or 'steps'. */
export async function install(ctx) {
  if (prompt) {
    const p = prompt
    prompt = null // a prompt works once
    p.prompt()
    const { outcome } = await p.userChoice
    changed()
    return outcome
  }
  const { el } = ctx
  const d = el('dialog', { className: 'dialog sheet', id: 'install-dialog' })
  d.setAttribute('aria-labelledby', 'install-title')
  d.append(el('form', { method: 'dialog' },
    el('h2', { id: 'install-title', textContent: 'Add OCADE to this device' }),
    el('ol', { className: 'steps' }, ...installSteps().map(textContent => el('li', { textContent }))),
    platform() === 'ios' ? el('p', { className: 'banner', textContent: 'Notifications on iPhone and iPad work only after you add OCADE to the Home Screen.' }) : '',
    el('p', { className: 'muted fine', textContent: LIMITS }),
    el('div', { className: 'row end' }, el('button', { className: 'btn primary', textContent: 'Close' }))))
  document.body.append(d)
  d.onclose = () => d.remove()
  d.showModal()
  return 'steps'
}

/** The sidebar button: shown until OCADE runs as an installed app. */
export function mountInstallButton(ctx, node) {
  const draw = () => { node.hidden = isInstalled() }
  node.onclick = async () => {
    if ((await install(ctx)) === 'accepted') ctx.say('OCADE is installed. Open it from your apps.')
  }
  onInstallChange(draw)
  matchMedia('(display-mode: standalone)').addEventListener?.('change', draw)
  draw()
}
export const installRow = ctx => {
  const { el } = ctx
  return el('div', {}, icon('download', 18), el('div', { className: 'grow' }, el('span', { textContent: 'OCADE web app' }),
    el('small', { textContent: isInstalled() ? 'Installed. It updates by itself.' : 'Opens in its own window, works offline and updates by itself.' })),
  isInstalled() ? '' : el('button', { type: 'button', className: 'btn small primary', textContent: 'Install app', onclick: () => install(ctx) }))
}
