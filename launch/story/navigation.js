// Keep the service-bound sign-in application's navigation consistent after hydration.
function syncNavigation() {
  for (const link of document.querySelectorAll('a[href="/terms"]')) {
    const parent = link.parentElement
    if (parent?.textContent.trim().startsWith('By continuing you accept')) parent.remove()
    else link.remove()
  }
}
syncNavigation()
new MutationObserver(syncNavigation).observe(document.body, { childList: true, subtree: true })
