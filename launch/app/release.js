// Self-update: every installed copy finds a new release by itself (on open, on return, on a timer) and offers one
// button to load it. The draft is saved first, and nothing reloads by itself while the person is in the middle of something.
const EVERY = 5 * 60_000
export function watchRelease({ version, busy, beforeReload, el }) {
  let ready = ''
  let checking = false
  const strip = document.getElementById('update-strip')
  const apply = async () => { if (await beforeReload()) location.reload() }
  const quiet = () => document.hidden && !busy()
  async function check() {
    if (!version || checking || !navigator.onLine) return
    if (ready) return void (quiet() && apply())
    checking = true
    const html = await fetch('/app', { cache: 'no-store', credentials: 'same-origin' }).then(r => (r.ok ? r.text() : ''), () => '')
    checking = false
    const found = html.match(/\/app\.js\?v=([\w-]+)/)?.[1]
    if (!found || found === version) return
    ready = found
    // The worker takes the new release into its cache too, so the update also opens without internet.
    navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {})
    if (quiet()) return apply()
    strip.replaceChildren(el('span', { textContent: 'OCADE was updated. Your draft is kept.' }),
      el('button', { type: 'button', className: 'btn small primary', textContent: 'Updated, reload', onclick: apply }))
    strip.hidden = false
  }
  setInterval(check, EVERY)
  addEventListener('focus', check)
  addEventListener('online', check)
  addEventListener('pageshow', e => e.persisted && check())
  document.addEventListener('visibilitychange', check)
  check()
  return check
}
