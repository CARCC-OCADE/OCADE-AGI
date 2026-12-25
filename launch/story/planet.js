// The Earth of the first screen, and the opening: it lights up alone in the dark, then flies into the hand.
import { createGlobe } from './globe.js'

const LENGTH = 3000 // milliseconds of the opening
const FLIGHT = 0.7 // the part of it after which the Earth moves to its place
const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
const clamp = v => Math.min(1, Math.max(0, v))

export async function mountPlanet(url) {
  const art = document.querySelector('.art'), place = art.querySelector('.planet'), opening = document.querySelector('.opening')
  const close = () => {
    opening.remove()
    document.dispatchEvent(new Event('opened'))
  }
  // Once in a visit, from the top, and never in the way of someone who came for a certain chapter.
  let seen = true
  try {
    seen = sessionStorage.getItem('opened')
    sessionStorage.setItem('opened', '1')
  } catch {}
  const play = !seen && !location.hash && scrollY < 4 && !document.hidden && !document.querySelector('dialog[open]')
  if (!play) close()
  const late = setTimeout(() => play && opening.isConnected && close(), 2600) // the network is slow: show the page
  const globe = await createGlobe(url, Number(document.documentElement.dataset.hue) || 0).catch(() => null)
  clearTimeout(late)
  if (!globe) return void (opening.isConnected && close())
  const { canvas } = globe

  // How sharp and how often: one timed picture tells whether a graphics chip is there.
  const gl = canvas.getContext('webgl'), pixel = new Uint8Array(4)
  globe.size(420)
  let cost = Infinity
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    globe.draw(i)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    cost = Math.min(cost, performance.now() - start)
  }
  const slow = cost > 5
  const every = slow ? 1000 / 21 : 0
  const fit = width => globe.size(Math.min(slow ? 400 : 1100, width * Math.min(devicePixelRatio, slow ? 1 : 1.6)))

  let visible = true, last = 0
  new IntersectionObserver(entries => (visible = entries.at(-1).isIntersecting)).observe(art)
  const settle = () => {
    globe.open = 1
    canvas.style = ''
    place.append(canvas)
    place.classList.add('on')
    fit(place.offsetWidth)
  }
  addEventListener('resize', () => canvas.parentNode === place && fit(place.offsetWidth))

  if (opening.isConnected) {
    const size = Math.min(innerWidth * 1.25, innerHeight * 1.05)
    fit(size)
    canvas.style.width = canvas.style.height = size + 'px'
    opening.append(canvas)
    opening.classList.add('on')
    place.classList.add('on') // hides the planet of the picture, so there is never a second one
    let begun = performance.now(), landed = false
    const skip = () => (begun = Math.min(begun, performance.now() - LENGTH * FLIGHT))
    const inputs = ['pointerdown', 'wheel', 'keydown', 'touchstart']
    for (const type of inputs) addEventListener(type, skip, { passive: true })
    const step = now => {
      if (landed) return
      const t = clamp((now - begun) / LENGTH), fly = ease(clamp((t - FLIGHT) / (1 - FLIGHT)))
      const box = place.getBoundingClientRect()
      const x = innerWidth / 2 + (box.left + box.width / 2 - innerWidth / 2) * fly
      const y = innerHeight * 0.44 + (box.top + box.height / 2 - innerHeight * 0.44) * fly
      const scale = (0.82 + 0.18 * clamp(t * 2)) * (1 - fly) + (box.width / size) * fly
      canvas.style.transform = `translate(${x - size / 2}px,${y - size / 2}px) scale(${scale})`
      canvas.style.opacity = clamp(t * 6)
      globe.open = Math.max(clamp(t / 0.82), fly)
      if (t > FLIGHT) opening.classList.add('leaving')
      if (t < 1) return requestAnimationFrame(step)
      landed = true
      for (const type of inputs) removeEventListener(type, skip)
      settle()
      close()
    }
    requestAnimationFrame(step)
  } else settle()

  // Its own clock: at the first look India is in the middle.
  const zero = performance.now()
  const frame = now => {
    requestAnimationFrame(frame)
    if (!visible || document.hidden || now - last < every) return
    const gone = clamp((Number(art.dataset.dissolve || 0) - 0.42) / 0.5)
    if (gone === 1 && globe.gone === 1) return
    last = now
    globe.gone = gone
    globe.draw((now - zero) / 1000)
  }
  requestAnimationFrame(frame)

  let from = null
  addEventListener('pointermove', event => {
    globe.pointer.x = event.clientX / innerWidth
    globe.pointer.y = event.clientY / innerHeight
    if (!from) return
    globe.push(event.clientX - from[0], event.clientY - from[1])
    from = [event.clientX, event.clientY]
  }, { passive: true })
  addEventListener('pointerdown', event => {
    if (!visible || event.target.closest('a, button, input, label, dialog')) return
    const box = place.getBoundingClientRect()
    if (Math.hypot(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2) > box.width / 3) return
    from = [event.clientX, event.clientY]
    globe.held = true
  }, { passive: true })
  for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, () => {
    from = null
    globe.held = false
  })
}
