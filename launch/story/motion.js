import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { mountLive } from './live.js'
import { mountUniverse } from './universe.js'
import { createTour } from './tour.js'

function split(heading, letters) {
  if (/^H\d$/.test(heading.tagName)) heading.setAttribute('aria-label', heading.innerText.replace(/\s+/g, ' ').trim())
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  const spans = []
  for (const node of nodes) {
    const parts = node.data.split(letters ? '' : /(\s+)/).map(text => {
      if (!text.trim()) return text
      const span = document.createElement('span')
      span.textContent = text
      span.setAttribute('aria-hidden', 'true')
      spans.push(span)
      return span
    })
    node.replaceWith(...parts)
  }
  return spans
}

// A short line settles out of signs, from left to right. The words are back after half a second.
function decode(node) {
  const texts = [...node.childNodes].filter(n => n.nodeType === 3).map(n => [n, n.data])
  const signs = '01<>/{}=+*#'
  const started = performance.now()
  const frame = () => {
    const done = (performance.now() - started) / 480
    for (const [n, text] of texts) {
      const at = Math.floor(done * text.length)
      n.data = done >= 1 ? text : text.slice(0, at) + [...text.slice(at)].map(c => (c === ' ' ? c : signs[Math.floor(Math.random() * signs.length)])).join('')
    }
    if (done < 1) requestAnimationFrame(frame)
  }
  frame()
}

// The world answers the hand: a click sends a wave through the particles, and dragging empty space spins the
// current shape. Drags that start on text or controls keep their normal meaning, and touch keeps scrolling.
function touchWorld(world) {
  let held = null
  addEventListener('pointerdown', event => {
    if (event.target.closest('a, button, input, label, dialog')) return
    world.pulse(event.clientX, event.clientY)
    if (event.pointerType === 'mouse' && event.button === 0 && !event.target.closest('h1, h2, h3, p, li, dl, blockquote, strong, footer'))
      held = [event.clientX, event.clientY]
  }, { passive: true })
  addEventListener('pointermove', event => {
    if (!held) return
    world.drag(event.clientX - held[0], event.clientY - held[1])
    held = [event.clientX, event.clientY]
    document.body.classList.add('turning')
  }, { passive: true })
  for (const type of ['pointerup', 'pointercancel', 'blur'])
    addEventListener(type, () => {
      held = null
      document.body.classList.remove('turning')
    })
}

export function start(sections) {
  gsap.registerPlugin(ScrollTrigger)
  document.body.classList.add('alive')
  // Native scrolling: the browser's own momentum (as on macOS and iOS) is smoother and lighter than an
  // eased scroll emulation, which lags behind the wheel and makes the page feel heavy.
  const scroller = {
    stop: () => (document.documentElement.style.overflow = 'hidden'),
    start: () => (document.documentElement.style.overflow = '')
  }
  const hero = sections[0],
    art = hero.querySelector('.art')
  const symbols = [...hero.querySelectorAll('i')]
  const pointer = { x: 0.5, y: 0.5 }

  addEventListener(
    'pointermove',
    event => {
      pointer.x = event.clientX / innerWidth
      pointer.y = event.clientY / innerHeight
      const panel = event.target.closest('.glass')
      if (panel) {
        const rect = panel.getBoundingClientRect()
        panel.style.setProperty('--x', event.clientX - rect.left + 'px')
        panel.style.setProperty('--y', event.clientY - rect.top + 'px')
      }
    },
    { passive: true }
  )
  // A click leaves a ring where it landed, the way an agent's cursor marks each click it makes.
  addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse') return
    const ring = document.createElement('span')
    ring.className = 'tap'
    ring.style.left = event.clientX + 'px'
    ring.style.top = event.clientY + 'px'
    document.body.append(ring)
    ring.addEventListener('animationend', () => ring.remove(), { once: true })
  }, { passive: true })
  // Layout values are cached from observers: reading them inside the ticker,
  // after Lenis and ScrollTrigger have written styles, forces a reflow per frame.
  let width = art.clientWidth,
    height = art.clientHeight,
    heroVisible = true
  new ResizeObserver(() => {
    width = art.clientWidth
    height = art.clientHeight
  }).observe(art)
  new IntersectionObserver(entries => (heroVisible = entries.at(-1).isIntersecting)).observe(hero)
  const shown = []
  function orbit(time) {
    symbols.forEach((symbol, i) => {
      const a = (i * Math.PI) / 6 + time * 0.18
      symbol.style.transform =
        'translate3d(' +
        Math.cos(a) * width * 0.19 +
        'px,' +
        Math.sin(a) * height * 0.04 +
        'px,' +
        Math.sin(a) * 32 +
        'px)'
      const opacity = Math.sin(a) < 0 && Math.abs(Math.cos(a)) < 0.68 ? 0 : 0.62
      if (shown[i] !== opacity) symbol.style.opacity = shown[i] = opacity
    })
  }
  for (const symbol of symbols) {
    symbol.style.left = '50%'
    symbol.style.top = '50%'
  }
  orbit(gsap.ticker.time)
  gsap.ticker.add(time => {
    if (heroVisible) orbit(time)
  })
  // Extra scroll where a chapter stands still because something in it moves instead. Everywhere else the page always moves with the hand.
  const lengths = { origin: 0.85, signal: 0.4, problem: 0.1, response: 0.5, research: 0.5, studio: 0.2 }
  // Where both card chapters fit the screen, the second lies exactly on the first and its cards turn in place.
  const [problem, response] = ['problem', 'response'].map(id => sections.find(s => s.id === id))
  let joined = false
  const pairs = [...problem.querySelectorAll('li, .note')].map((node, i) => [node, response.querySelectorAll('li, .note')[i]])
  function match() {
    for (const kind of ['LI', 'P']) {
      const same = pairs.flat().filter(node => node.tagName === kind)
      for (const node of same) node.style.minHeight = ''
      const tall = Math.max(...same.map(node => node.offsetHeight))
      for (const node of same) node.style.minHeight = tall + 'px'
    }
  }
  function size() {
    match()
    sections.forEach(s => {
      const extra = lengths[s.id] || 0
      const pin = s.firstElementChild.offsetHeight <= innerHeight + 2 && extra > 0
      s.classList.toggle('pinned', pin)
      // Sticky bounds end at the parent's content edge. Padding would leave
      // the frame with zero available travel and create blank gaps.
      s.style.minHeight = pin ? s.firstElementChild.offsetHeight + extra * innerHeight + 'px' : ''
    })
    joined = problem.classList.contains('pinned') && response.classList.contains('pinned')
    response.classList.toggle('joined', joined)
    const frame = problem.firstElementChild.offsetHeight
    // Both stay in place for a tenth of a screen, so the change of one for the other cannot show.
    if (joined) problem.style.minHeight = frame + (lengths.problem + 0.1) * innerHeight + 'px'
    response.style.marginTop = joined ? -frame - 0.1 * innerHeight + 'px' : ''
  }
  size()
  ScrollTrigger.addEventListener('refreshInit', size)
  const prepare = section => {
    const q = gsap.utils.selector(section)
    const heading = q('h2')[0]
    if (heading && section !== response)
      gsap.from(split(heading, false), {
        opacity: 0,
        yPercent: 80,
        rotationX: -75,
        transformPerspective: 800,
        transformOrigin: '50% 100% -30px',
        stagger: 0.035,
        duration: 0.7,
        ease: 'expo.out',
        scrollTrigger: { trigger: heading, start: 'top 92%', once: true }
      })
    // The small line above it is decoded, letter by letter.
    const chapter = q('.chapter')[0]
    if (chapter) ScrollTrigger.create({ trigger: chapter, start: 'top 96%', once: true, onEnter: () => decode(chapter) })
    // Body text rises in line with the scroll, a beat after its heading.
    q('p.note, p.notice, .split > div > p:not(.proof), .guard > p, .end > p:not(.alt)').forEach(p =>
      gsap.from(p, { opacity: 0, y: 16, duration: 0.55, ease: 'expo.out', scrollTrigger: { trigger: p, start: 'top 96%', once: true } })
    )
    // Lists arrive one line after another.
    const line = (selector, vars) => {
      const items = q(selector)
      if (items.length) gsap.from(items, { opacity: 0, duration: 0.55, ease: 'expo.out', stagger: 0.07, ...vars, scrollTrigger: { trigger: items[0], start: 'top 94%', once: true } })
    }
    const enter = (selector, vars) =>
      q(selector).forEach((item, i) => {
        gsap.from(item, {
          ...vars(i),
          ease: 'power2.out',
          scrollTrigger: { trigger: item, start: 'top 100%', end: 'top 74%', scrub: 0.15 }
        })
      })
    // The visitor flies on: each chapter comes closer and passes as the next one arrives out of the distance.
    // The studio is a full-bleed photograph pinned to its frame, so it stays put.
    if (section !== hero && section !== sections.at(-1) && section.id !== 'studio' && section.id !== 'answers' && section !== problem)
      gsap.to(q('.inner'), {
        scale: 1.16,
        opacity: 0,
        transformOrigin: '50% 70%',
        ease: 'power1.in',
        scrollTrigger: { trigger: section, start: 'bottom 62%', end: 'bottom 8%', scrub: 0.15 }
      })
    switch (section.id) {
      case 'origin': {
        const marks = q('.glyphs')
        // Fly into the planet: it comes to the middle and grows until it fills the view, opens, and the word behind it begins.
        // All of it happens while the first screen stands still, so nothing has to run against the scroll. Where the screen is too
        // small for that (phones), the planet only swells and opens on its way out of view.
        const still = () => section.classList.contains('pinned')
        const when = (pinned, free) => () => (still() ? pinned : free)
        const flight = { trigger: section, start: 'top top', end: when('bottom 94%', 'bottom 45%'), scrub: 0.15, invalidateOnRefresh: true }
        gsap.set(art, { transformOrigin: '64.6% 34.4%' })
        gsap.to(art, {
          scale: when(3.4, 1.35),
          x: () => !still() ? 0 : innerWidth / 2 - (art.offsetLeft + art.offsetWidth * 0.646),
          y: () => !still() ? 0 : innerHeight / 2 - (art.offsetTop + art.offsetHeight * 0.344),
          rotation: when(5, 0),
          ease: 'power1.in',
          scrollTrigger: flight
        })
        gsap.fromTo(q('.intro'), { scale: 1, opacity: 1 }, { scale: 0.84, opacity: 0, ease: 'power1.in', immediateRender: false, scrollTrigger: { ...flight, start: when('top -4%', 'top -30%'), end: when('top -46%', 'top -80%') } })
        ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: when('bottom 98%', 'top -42%'),
          onUpdate: t => {
            const p = t.progress
            art.dataset.dissolve = p
            gsap.set(marks, { opacity: Math.max(0, 1 - p * 2) })
          }
        })
        // The hand is gone by the time the planet has opened.
        ScrollTrigger.create({
          trigger: section,
          start: when('bottom 130%', 'top -22%'),
          end: when('bottom 97%', 'top -46%'),
          onUpdate: t => (art.style.opacity = art.dataset.fade = 1 - t.progress)
        })
        break
      }
      case 'signal': {
        // The plain word, for visitors without the 3D world: letters gather, and the page moves on through them.
        const word = q('.signal')[0]
        const flight = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 80%', end: 'bottom 30%', scrub: 0.15 } })
        flight.from(split(word, true), { opacity: 0, z: i => -500 - i * 130, rotationY: i => (i - 2) * 38, transformPerspective: 900, stagger: 0.12, duration: 1, ease: 'power2.out' })
        flight.to(word, { scale: 2.6, opacity: 0, duration: 1, ease: 'power2.in' }, '+=0.7')
        break
      }
      case 'problem':
        enter('li', i => ({
          rotationZ: ((i % 4) - 1.5) * 12,
          rotationX: -42,
          xPercent: (1.5 - (i % 4)) * 50,
          z: -220,
          y: 48
        }))
        break
      case 'response': {
        const words = split(q('h2')[0], false)
        const shift = gsap.fromTo(words, { opacity: 0, yPercent: 70, rotationX: -85 }, { opacity: 1, yPercent: 0, rotationX: 0, transformPerspective: 800, transformOrigin: '50% 100% -30px', stagger: 0.035, duration: 0.55, ease: 'expo.out', paused: true })
        const swap = on => {
          document.body.classList.toggle('turned', on)
          if (on) shift.restart()
        }
        ScrollTrigger.create({ trigger: section, start: () => (joined ? 'top top-=2%' : 'top 80%'), onEnter: () => swap(true), onLeaveBack: () => swap(false) })
        const top = () => section.getBoundingClientRect().top + scrollY
        q('li').forEach((li, i) =>
          gsap.from(li, {
            rotationY: 180,
            ease: 'power2.inOut',
            scrollTrigger: {
              trigger: li,
              start: () => (joined ? top() + innerHeight * (0.04 + i * 0.027) : 'top 97%'),
              end: () => (joined ? top() + innerHeight * (0.22 + i * 0.027) : 'top 80%'),
              scrub: 0.15
            }
          })
        )
        break
      }
      case 'research': {
        const items = q('li'),
          ring = q('.ring')[0]
        const turn = gsap.timeline({
          scrollTrigger: { trigger: section, start: 'top 15%', end: 'bottom 85%', scrub: 0.15 }
        })
        // Only the words dim: the dark pad behind each stays, so they read over the particles.
        const words = items.map(item => [...item.children])
        gsap.set(words.flat(), { opacity: 0.78 })
        items.forEach((item, i) => {
          turn.to(words[i], { opacity: 1, duration: 0.4 }, i - 0.2 * Math.min(i, 1)).to(words[i], { opacity: 0.78, duration: 0.4 }, i + 0.8)
          if (item.offsetWidth < section.clientWidth * 0.5) {
            turn.to(ring, { rotation: 72 * (i + 1), duration: 1, ease: 'sine.inOut' }, i)
            turn.to(items, { '--counter': -72 * (i + 1) + 'deg', duration: 1, ease: 'sine.inOut' }, i)
          }
        })
        turn.to(words.flat(), { opacity: 1, duration: 0.3 })
        // The loop opens as it arrives, and the visitor leaves through it towards the horizons.
        const zoom = { v: 0.55 }
        const put = () => {
          ring.dataset.zoom = zoom.v
          gsap.set(ring, { scale: zoom.v })
        }
        put()
        gsap.to(zoom, { v: 1, ease: 'power2.out', onUpdate: put, scrollTrigger: { trigger: section, start: 'top 90%', end: 'top 5%', scrub: 0.15 } })
        gsap.fromTo(zoom, { v: 1 }, { v: 2.1, ease: 'power2.in', immediateRender: false, onUpdate: put, scrollTrigger: { trigger: section, start: 'bottom 88%', end: 'bottom 15%', scrub: 0.15 } })
        break
      }
      case 'roadmap':
        // The planets rise one after another, then each swells while it is the one to read.
        q('.worlds li').forEach((li, i) =>
          gsap.from(li, { y: 130 + i * 110, ease: 'power2.out', scrollTrigger: { trigger: section, start: 'top 95%', end: 'top ' + (30 - i * 12) + '%', scrub: 0.15 } })
        )
        q('.orb').forEach((orb, i) =>
          gsap.fromTo(orb, { scale: 0.82, y: 9 }, {
            scale: 1.13,
            y: -8,
            yoyo: true,
            repeat: 1,
            ease: 'sine.inOut',
            scrollTrigger: { trigger: section, start: 'top ' + (30 - i * 33) + '%', end: 'top ' + (-22 - i * 33) + '%', scrub: 0.15 }
          })
        )
        break
      case 'market':
        q('.figures li').forEach(li => ScrollTrigger.create({ trigger: li, start: 'top 80%', once: true, onEnter: () => li.classList.add('grown') }))
        line('.figures li', { y: 46, rotationX: -28, transformPerspective: 900, duration: 0.7, stagger: 0.09 })
        q('.value').forEach(node => {
          const goal = Number(node.textContent.replace(',', '')), digits = (node.textContent.split('.')[1] ?? '').length, count = { v: 0 }
          ScrollTrigger.create({ trigger: node, start: 'top 92%', once: true, onEnter: () =>
            gsap.to(count, { v: goal, duration: 1.1, ease: 'expo.out', onUpdate: () => (node.textContent = count.v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })) }) })
        })
        break
      case 'now':
        ScrollTrigger.create({ trigger: q('.story')[0], start: 'top 82%', once: true, onEnter: () => q('.story')[0].classList.add('grown') })
        break
      case 'mind':
        line('.trio article', { y: 46, rotationX: -24, transformPerspective: 900, stagger: 0.12 })
        break
      case 'work':
        line('.flow li', { x: -46, stagger: 0.13 })
        break
      case 'city':
        ScrollTrigger.create({ trigger: q('.town')[0], start: 'top 80%', once: true, onEnter: () => q('.town')[0].classList.add('grown') })
        break
      case 'income':
        line('.sources article', { y: 40, stagger: 0.12 })
        line('.sources .chips li', { scale: 0.7, stagger: 0.03 })
        line('.who + .chips li', { scale: 0.7, stagger: 0.03 })
        break
      case 'universe':
        line('.desk > *:not(h2, .fine, .score)', { y: 22 })
        break
      case 'agi':
      case 'asi':
      case 'agsi':
        line('.can li', { x: -22 })
        line('.proof', { y: 14, delay: 0.2 })
        enter('.live', () => ({ rotationY: -16, y: 40 }))
        break
      case 'answers':
        line('details', { y: 22 })
        break
      case 'milestones':
      case 'safety': {
        // One step after another lights up; the line of the timeline runs ahead of them.
        const steps = q('li')
        gsap.set(steps, { opacity: 0.75 })
        const walk = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 45%', end: 'bottom 95%', scrub: 0.15 } })
        const path = q('.path')[0]
        if (path) walk.fromTo(path, { scale: 0 }, { scale: 1, ease: 'none', duration: steps.length }, 0)
        steps.forEach((step, i) => walk.to(step, { opacity: 1, duration: 0.7 }, i * 0.9))
        break
      }
      case 'team':
        line('.person', { y: 40, rotationX: -22, transformPerspective: 900, duration: 0.65 })
        break
      case 'studio': {
        enter('blockquote', () => ({ y: 90, rotationX: 35 }))
        // Settle on the night desk, then dive into the screen: its code becomes the next chapter's particles.
        const room = q('.room')
        gsap.set(room, { xPercent: -50, yPercent: -50, x: 0, y: 0, transformOrigin: '63% 63%' })
        gsap.fromTo(room, { scale: 1.16 }, { scale: 1, ease: 'power1.out', scrollTrigger: { trigger: section, start: 'top bottom', end: 'top top', scrub: 0.15 } })
        const dive = { trigger: section, start: 'bottom 112%', end: 'bottom 40%', scrub: 0.15 }
        gsap.fromTo(room, { scale: 1 }, { scale: 2.7, ease: 'power2.in', immediateRender: false, scrollTrigger: dive })
        gsap.fromTo(room, { opacity: 1 }, { opacity: 0, ease: 'power2.in', immediateRender: false, scrollTrigger: dive })
        // The words, not their container: a transform there would move the picture's anchor.
        gsap.fromTo(q('.chapter, blockquote'), { opacity: 1 }, { opacity: 0, ease: 'power1.in', immediateRender: false, scrollTrigger: { ...dive, end: 'bottom 72%' } })
        break
      }
      case 'invest':
        // The planet that came apart at the start is whole again.
        gsap.from(q('.home'), { scale: 0.2, y: 110, ease: 'power2.out', scrollTrigger: { trigger: section, start: 'top 95%', end: 'top 20%', scrub: 0.15 } })
        line('.actions, .alt', { y: 24 })
    }
  }
  // One chapter per task, so preparing a dozen of them never blocks input or the first paint.
  const queue = [...sections]
  const step = () => {
    prepare(queue.shift())
    if (queue.length) return setTimeout(step)
    document.fonts.ready.then(() => ScrollTrigger.refresh())
    document.body.dataset.motion = 'ready'
  }
  step()
  mountLive(gsap.ticker)
  mountUniverse(gsap.ticker)
  const tour = createTour(sections, gsap.ticker)
  scroller.stop = (halt => () => {
    tour.stop()
    halt()
  })(scroller.stop)
  // The 3D studio is the heaviest download (three.js). Skip it on data saver and low-end devices, and fetch
  // it only once the visitor interacts, so it never competes with the first paint.
  const lowEnd = navigator.connection?.saveData || (navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4
  const load = async () => {
    if (lowEnd) return
    const context = document.createElement('canvas').getContext('webgl2')
    if (!context) return
    context.getExtension('WEBGL_lose_context')?.loseContext()
    const { render } = await import('/investor-assets/space.js')
    const { draw, world } = await render(art, document.querySelector('.room'), pointer)
    // Prioritised: the scene reads layout before this frame's style writes.
    gsap.ticker.add(draw, false, true)
    ScrollTrigger.addEventListener('refresh', world.measure)
    touchWorld(world)
  }
  let asked = false
  const once = () => {
    if (asked) return
    asked = true
    for (const type of ['pointermove', 'scroll', 'keydown', 'touchstart']) removeEventListener(type, once)
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 1200 })
    else setTimeout(load, 300)
  }
  for (const type of ['pointermove', 'scroll', 'keydown', 'touchstart']) addEventListener(type, once, { passive: true, once: true })
  // Desktops have the bandwidth and GPU to start on their own once the page has settled.
  if (matchMedia('(pointer: fine)').matches) setTimeout(once, 900)
  return scroller
}
