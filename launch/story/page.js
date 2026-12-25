import { HUES } from './colour.mjs'
import { mountSound } from './sound.js'

const $ = selector => document.querySelector(selector)
// ?color=ocean shows the page in another colour; the published one is COLOUR in config.mjs.
const colour = new URLSearchParams(location.search).get('color')
if (Object.hasOwn(HUES, colour ?? '')) {
  document.documentElement.dataset.hue = HUES[colour]
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `/investor-assets/colour-${colour}.css` }))
}
const modal = $('dialog')
let scroller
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
    out.textContent = 'Copied'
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
$('.monitor pre').innerHTML = code.repeat(4).replace(/async|await|for|return|const|function|if/g, '<b>$&</b>')
const sections = [...document.querySelectorAll('section')]
const cue = $('.cue')
// Runs on every scroll frame: write only when a value changes so the
// fixed overlays are not restyled and repainted each frame.
const header = $('header')
let queued = false
// Scroll events can fire several times a frame; measure once per frame.
function onScroll() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    progress()
  })
}
function progress() {
  const frosted = scrollY > 8
  if (header.classList.contains('scrolled') !== frosted) header.classList.toggle('scrolled', frosted)
  // The scroll hint belongs to the first screen only: gone after the first scroll, for good.
  if (scrollY > 24 && cue.isConnected) cue.remove()
}
// The studio photograph sits nine chapters down; fetch it as the reader
// approaches so it does not compete with the hero image and fonts on load.
const room = $('.room')
const near = new IntersectionObserver(
  entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    near.disconnect()
    room.classList.add('near')
  },
  { rootMargin: '300% 0px' }
)
near.observe(room)
addEventListener('resize', progress)
addEventListener('scroll', onScroll, { passive: true })
progress()
// Endless small movements run only while their chapter is on the screen.
mountSound($('#sound'), sections)
const awake = new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle('awake', entry.isIntersecting)
})
for (const section of sections) awake.observe(section)
const preference = matchMedia('(prefers-reduced-motion: reduce)')
preference.onchange = () => location.reload()
if (preference.matches) $('.opening').remove()
else {
  import('/investor-assets/planet.js').then(({ mountPlanet }) => mountPlanet('/investor-assets/land.webp')).catch(() => $('.opening')?.remove())
  import('/investor-assets/motion.js').then(({ start }) => {
    scroller = start(sections)
    if (modal.open) scroller.stop()
  })
}

// Pointer light over the hero, and buttons that lean toward the pointer. One write per frame at most.
if (!preference.matches && matchMedia('(pointer: fine)').matches) {
  const art = $('.art')
  let frame = 0
  let last
  addEventListener(
    'pointermove',
    event => {
      last = event
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const box = art.getBoundingClientRect()
        const inside = last.clientY < box.bottom && last.clientY > box.top
        art.style.setProperty('--lit', inside ? '1' : '0')
        if (inside) {
          art.style.setProperty('--mx', last.clientX - box.left + 'px')
          art.style.setProperty('--my', last.clientY - box.top + 'px')
        }
      })
    },
    { passive: true }
  )
  // Glass cards tilt toward the pointer and carry a soft light under it.
  for (const card of document.querySelectorAll('.glass, .worlds li')) {
    card.classList.add('tilt')
    card.addEventListener('pointermove', event => {
      const box = card.getBoundingClientRect()
      const x = (event.clientX - box.left) / box.width
      const y = (event.clientY - box.top) / box.height
      card.style.setProperty('--x', x * 100 + '%')
      card.style.setProperty('--y', y * 100 + '%')
      // Axis perpendicular to the pointer offset, so the card leans toward it.
      card.style.rotate = `${0.5 - y} ${x - 0.5} 0 ${Math.hypot(x - 0.5, y - 0.5) * 12}deg`
    })
    card.addEventListener('pointerleave', () => (card.style.rotate = ''))
  }
  for (const pill of document.querySelectorAll('.pill')) {
    pill.addEventListener('pointermove', event => {
      const box = pill.getBoundingClientRect()
      const x = (event.clientX - box.left - box.width / 2) * 0.18
      const y = (event.clientY - box.top - box.height / 2) * 0.28
      pill.style.translate = `${x}px ${y}px`
    })
    pill.addEventListener('pointerleave', () => (pill.style.translate = ''))
  }
}
