// Error reports, sent only by people who turned them on. The text is cut down to the error and its place in OCADE's
// own code: no address, chat text, account or file name goes along.
import { prefs } from './store.js'

let sent = 0
export function watchCrashes(base, key, version) {
  const report = error => {
    if (!prefs().crashReports || sent >= 5 || !navigator.onLine) return
    sent++
    const message = `${error?.name || 'Error'}: ${String(error?.message || error).replace(/https?:\/\/\S+|\S+@\S+|"[^"]*"|“[^”]*”|'[^']*'/g, '…')}`.slice(0, 300)
    const place = String(error?.stack || '').split('\n').map(l => /(app[\w-]*\.js)\S*?:(\d+:\d+)/.exec(l)).filter(Boolean).slice(0, 8).map(m => `${m[1]}:${m[2]}`).join(' ')
    fetch(`${base}/functions/v1/ocade-app/crash`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: key },
      body: JSON.stringify({ consent: true, source: 'web', version, message: `${message}\n${place}` }) }).catch(() => {})
  }
  addEventListener('error', e => e.error && report(e.error))
  addEventListener('unhandledrejection', e => report(e.reason))
}
