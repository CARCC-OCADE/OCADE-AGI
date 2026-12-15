// The service-bound account app uses a client router. Hand public destinations
// to Cloudflare even when the router uses replaceState after a successful login.
function leaveAccountApp() {
  const { pathname, search, hash } = location
  if (
    pathname === '/' ||
    pathname === '/home' ||
    pathname === '/privacy' ||
    pathname.startsWith('/docs/') ||
    pathname.startsWith('/home/desktop/')
  ) {
    location.replace((pathname === '/home' ? '/' : pathname) + search + hash)
  }
}
for (const method of ['pushState', 'replaceState']) {
  const original = history[method]
  history[method] = function (...args) {
    const result = original.apply(this, args)
    leaveAccountApp()
    return result
  }
}
addEventListener('popstate', leaveAccountApp)
addEventListener('pageshow', leaveAccountApp)
function syncNavigation() {
  for (const link of document.querySelectorAll('a[href="/terms"]')) {
    const parent = link.parentElement
    if (parent?.textContent.trim().startsWith('By continuing you accept')) parent.remove()
    else link.remove()
  }
}
new MutationObserver(syncNavigation).observe(document.documentElement, { childList: true, subtree: true })
syncNavigation()
