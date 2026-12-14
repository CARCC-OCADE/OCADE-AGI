const $ = selector => document.querySelector(selector)
const modal = $('dialog')
let scroller
$('#continue-btn').onclick = () => {
  scroller?.stop()
  modal.showModal()
}
modal.querySelector('button').onclick = () => modal.close()
modal.onclose = () => scroller?.start()
if (new URLSearchParams(location.search).get('desktop') === 'updating') {
  history.replaceState(null, '', '/')
  modal.showModal()
}
let toast
$('#copy').onclick = async () => {
  const out = $('output')
  try {
    await navigator.clipboard.writeText($('#address').textContent)
    out.textContent = 'Email copied'
  } catch {
    const range = document.createRange()
    range.selectNodeContents($('#address'))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    out.textContent = 'Address selected. Use Copy.'
  }
  clearTimeout(toast)
  toast = setTimeout(() => (out.textContent = ''), 3200)
}
const code = `async function discover(goal) {
  const context = await understand(goal)
  for (const idea of explore(context)) {
    const trial = await test(idea)
    if (verify(trial)) {
      await learn(trial)
      return trial.evidence
    }
  }
  return revise(context)
}

`
$('pre').innerHTML = code.repeat(4).replace(/async|await|for|return|const|function|if/g, '<b>$&</b>')
const sections = [...document.querySelectorAll('section')]
const meter = $('.meter')
const cue = $('.cue')
const footer = $('footer')
function progress() {
  cue.hidden = footer.getBoundingClientRect().top <= innerHeight
  const at = sections.findLastIndex(s => s.getBoundingClientRect().top <= innerHeight * 0.5) + 1
  meter.firstElementChild.textContent = String(at).padStart(2, '0')
  meter.style.setProperty('--read', at / sections.length)
}
addEventListener('resize', progress)
addEventListener('scroll', progress, { passive: true })
progress()
const preference = matchMedia('(prefers-reduced-motion: reduce)')
preference.onchange = () => location.reload()
if (!preference.matches) {
  import('/investor-assets/motion.js').then(({ start }) => {
    scroller = start(sections)
    if (modal.open) scroller.stop()
  })
}
