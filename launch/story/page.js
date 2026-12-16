const $ = selector => document.querySelector(selector)
const modal = $('dialog')
let scroller
$('#continue-btn').onclick = () => {
  location.href = '/app'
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
let chapter = -1
// Runs on every scroll frame: write only when the chapter changes so the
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
  const end = footer.getBoundingClientRect().top <= innerHeight
  if (cue.hidden !== end) cue.hidden = end
  const at = sections.findLastIndex(s => s.getBoundingClientRect().top <= innerHeight * 0.5) + 1
  if (at === chapter) return
  chapter = at
  meter.firstElementChild.textContent = String(at).padStart(2, '0')
  meter.style.setProperty('--read', at / sections.length)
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
const preference = matchMedia('(prefers-reduced-motion: reduce)')
preference.onchange = () => location.reload()
if (!preference.matches) {
  import('/investor-assets/motion.js').then(({ start }) => {
    scroller = start(sections)
    if (modal.open) scroller.stop()
  })
}

// Each chapter heading gets a pen stroke that draws when the heading comes into view.
const SVG = 'http://www.w3.org/2000/svg'
const seen = new IntersectionObserver(
  entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('seen')
      seen.unobserve(entry.target)
    }
  },
  { threshold: 0.6 }
)
for (const heading of document.querySelectorAll('section h2')) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'stroke')
  svg.setAttribute('viewBox', '0 0 200 14')
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('pathLength', '1')
  path.setAttribute('d', 'M3 9c30-6 70-8 110-5s60 5 84 1')
  svg.append(path)
  heading.append(svg)
  seen.observe(heading)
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
        scatter(inside ? last : null)
      })
    },
    { passive: true }
  )
  // Hero letters drift away from the pointer and spring back when it leaves: the headline is playable.
  let pushed = []
  const scatter = point => {
    for (const letter of pushed) letter.style.translate = letter.style.rotate = ''
    pushed = []
    if (!point) return
    for (const letter of document.querySelectorAll('h1 span[aria-hidden]')) {
      const box = letter.getBoundingClientRect()
      const dx = box.left + box.width / 2 - point.clientX
      const dy = box.top + box.height / 2 - point.clientY
      const near = 1 - Math.hypot(dx, dy) / 110
      if (near <= 0) continue
      const scale = (near * 22) / (Math.hypot(dx, dy) || 1)
      letter.style.translate = `${dx * scale}px ${dy * scale}px`
      letter.style.rotate = dx * near * 0.12 + 'deg'
      pushed.push(letter)
    }
  }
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
      pill.style.transform = `translate(${x}px, ${y}px)`
    })
    pill.addEventListener('pointerleave', () => (pill.style.transform = ''))
  }
}
