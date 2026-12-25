// Auto-scroll: the page plays itself, slowing down while a chapter is centred and speeding up between chapters.
// It starts by itself once the visitor has left the first screen untouched for a while, and any input (wheel,
// touch, key, click, focus in a field, dragging the scrollbar) stops it at once. The button always shows the state.
// Phones wait longer: reading the first screen and its form takes more time there.
const IDLE_START = matchMedia('(pointer: coarse)').matches ? 10000 : 4500
const READING = 0.16 // screens per second while a chapter is centred
const TRAVEL = 0.9 // and between chapters

export function createTour(sections, ticker) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'tour'
  button.innerHTML =
    '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><circle class="track" cx="12" cy="12" r="10.5"/><circle class="fill" pathLength="1" cx="12" cy="12" r="10.5"/><path class="play" d="M10 8.2v7.6l6-3.8z"/><path class="hold" d="M9.4 8.4v7.2M14.6 8.4v7.2"/></svg><span></span>'
  const label = button.querySelector('span')
  const fill = button.querySelector('.fill')
  let playing = false,
    y = 0,
    pace = 0,
    before = 0,
    range = 1,
    centres = []

  const measure = () => {
    range = document.documentElement.scrollHeight - innerHeight
    centres = sections.map(s => [s.offsetTop, s.offsetTop + s.offsetHeight - innerHeight])
  }
  const ended = () => scrollY >= range - 2
  const show = () => {
    button.classList.toggle('playing', playing)
    label.textContent = playing ? 'Pause' : ended() ? 'Replay' : 'Auto-scroll'
    button.setAttribute('aria-label', playing ? 'Pause auto-scroll' : ended() ? 'Replay from the top' : 'Start auto-scroll')
  }
  const progress = () => {
    fill.style.strokeDashoffset = String(1 - Math.min(1, scrollY / range))
    button.classList.toggle('first', scrollY < innerHeight * 0.4)
  }

  // How far the view is from resting on a chapter: 0 while one fills the screen, 1 half way between two.
  function between() {
    let nearest = Infinity
    for (const [top, bottom] of centres) nearest = Math.min(nearest, y < top ? top - y : y > bottom ? y - bottom : 0)
    const t = Math.min(1, nearest / (innerHeight * 0.5))
    return t * t * (3 - 2 * t)
  }
  function tick() {
    if (document.hidden) return
    // The page moved without us (scrollbar, find in page, a script): the visitor is driving.
    if (Math.abs(scrollY - y) > 60) return stop()
    // Real time, not frames, so a slow computer scrolls at the same speed.
    const now = performance.now()
    const step = Math.min(now - before, 250) / 1000
    before = now
    pace += (READING + (TRAVEL - READING) * between() - pace) * Math.min(1, step * 3)
    y = Math.min(range, y + pace * innerHeight * step)
    scrollTo({ top: y, behavior: 'instant' })
    if (y >= range - 1) stop()
  }
  function play() {
    clearTimeout(idle)
    if (playing) return
    measure()
    playing = true
    if (ended()) scrollTo({ top: 0, behavior: 'instant' })
    y = scrollY
    pace = 0
    before = performance.now()
    ticker.add(tick)
    show()
  }
  function stop() {
    clearTimeout(idle)
    if (!playing) return
    playing = false
    ticker.remove(tick)
    show()
  }
  button.onclick = () => (playing ? stop() : play())
  const input = event => {
    if (!event.target.closest?.('.tour')) stop()
  }
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin']) addEventListener(type, input, { passive: true })
  addEventListener('resize', measure)
  // On a phone the control lies over the text, so it steps aside while the page rests and returns with the next scroll.
  let rest
  addEventListener('scroll', () => {
    progress()
    button.classList.remove('resting')
    clearTimeout(rest)
    rest = setTimeout(() => button.classList.add('resting'), 2500)
    if (!playing) show()
  }, { passive: true })
  // Only a visitor still on the untouched first screen gets the automatic start, and never before the opening (planet.js) is over.
  const opening = () => document.querySelector('.opening')
  let idle
  const wait = time => (idle = setTimeout(() => {
    if (opening()) return wait(1000)
    if (scrollY < 4 && !document.hidden && !document.querySelector('dialog[open]')) play()
  }, time))
  wait(IDLE_START + (opening() ? 3000 : 0))
  // Chapters change their height when fonts arrive or the window turns; the way is measured again, so it never ends early.
  new ResizeObserver(measure).observe(document.body)
  measure()
  progress()
  show()
  document.body.append(button)
  return { play, stop }
}
