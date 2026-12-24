// Runs inside the HTML, before the first paint (the policy in routes.mjs allows exactly this text by its hash). It gives
// the frame the person's own theme, and turns to the sign-in card when nobody is signed in. When the app itself takes
// long or cannot be fetched, it says so and offers another try.
(() => {
  const root = document.documentElement
  const saved = key => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
  const p = saved('ocade.prefs') || {}
  if (p.theme && p.theme !== 'system') root.dataset.theme = p.theme
  if (p.density) root.dataset.density = p.density
  if (p.fontSize) root.dataset.font = p.fontSize
  if (p.reduceMotion && p.reduceMotion !== 'system') root.dataset.motion = p.reduceMotion
  if (p.sidebar === false) root.dataset.side = 'off'
  const returning = /[?&](code|token_hash)=/.test(location.search)
  const session = Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))
  if (!session && !returning && navigator.onLine) root.dataset.start = 'out'
  else if (location.hash && !/^#\/?(online|offline|control|shared|task|stop|$)/.test(location.hash)) root.dataset.start = 'page'
  // The Hindi text is a file of its own; fetching it now saves a round trip.
  if (p.uiLang === 'hi') document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href: 'HINDI_FILE' }))
  const hindi = p.uiLang === 'hi'
  const words = hindi ? { open: 'OCADE खुल रहा है…', back: 'साइन इन हो रहा है…', slow: 'OCADE खुलने में ज़्यादा समय लग रहा है। अपना कनेक्शन जाँचें।', failed: 'OCADE नहीं खुला। अपना कनेक्शन जाँचें, फिर कोशिश करें।', again: 'फिर कोशिश करें' }
    : { open: 'Opening OCADE…', back: 'Signing you in…', slow: 'OCADE is taking longer than usual. Check your connection.', failed: 'OCADE did not open. Check your connection, then try again.', again: 'Try again' }
  const say = (text, stop) => {
    const box = document.getElementById('boot')
    if (!box || box.classList.contains('done')) return
    const line = box.querySelector('.b-say')
    line.textContent = text
    if (!stop) return
    box.dataset.late = ''
    const again = document.createElement('button')
    again.type = 'button'
    again.textContent = words.again
    again.onclick = () => location.reload()
    line.append(again)
  }
  setTimeout(() => say(returning ? words.back : words.open), 1000)
  setTimeout(() => say(words.slow, true), 10000)
  addEventListener('error', e => { if (/^(SCRIPT|LINK)$/.test(e.target.tagName)) say(words.failed, true) }, true)
})()
