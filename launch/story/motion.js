import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

function split(heading, letters) {
  heading.setAttribute('aria-label', heading.innerText.replace(/\s+/g, ' ').trim())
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

export function start(sections) {
  gsap.registerPlugin(ScrollTrigger)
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
  gsap.from(split(hero.querySelector('h1'), true), {
    // Starts from what is already painted (motion.js loads after first paint), so the title never blinks out.
    opacity: 0.55,
    yPercent: 12,
    duration: 0.9,
    stagger: 0.012,
    ease: 'expo.out'
  })
  gsap.from(art, { y: '43vh', duration: 1.85, ease: 'power3.out' })
  // Extra scroll each pinned chapter holds; kept short so the page never feels like it drags.
  const lengths = [0.5, 0.25, 0.4, 0.8, 0.6, 0.2, 0.2, 0.2, 0.35, 0.2, 0]
  function size() {
    sections.forEach((s, i) => {
      const pin = s.firstElementChild.offsetHeight <= innerHeight + 2 && lengths[i] > 0
      s.classList.toggle('pinned', pin)
      // Sticky bounds end at the parent's content edge. Padding would leave
      // the frame with zero available travel and create blank gaps.
      s.style.minHeight = pin ? s.firstElementChild.offsetHeight + lengths[i] * innerHeight + 'px' : ''
    })
  }
  size()
  ScrollTrigger.addEventListener('refreshInit', size)
  document.fonts.ready.then(() => ScrollTrigger.refresh())
  for (const section of sections) {
    const q = gsap.utils.selector(section)
    const heading = q('h2')[0]
    if (heading)
      gsap.from(split(heading, false), {
        opacity: 0,
        yPercent: 60,
        stagger: 0.05,
        duration: 0.9,
        ease: 'expo.out',
        scrollTrigger: { trigger: heading, start: 'top 92%', once: true }
      })
    // Body text rises in line with the scroll, a beat after its heading.
    q(':scope > * > p, .inner > p').forEach(p =>
      gsap.from(p, { opacity: 0, y: 18, duration: 0.8, ease: 'expo.out', scrollTrigger: { trigger: p, start: 'top 94%', once: true } })
    )
    const enter = (selector, vars) =>
      q(selector).forEach((item, i) => {
        gsap.from(item, {
          ...vars(i),
          ease: 'power2.out',
          scrollTrigger: { trigger: item, start: 'top 100%', end: 'top 72%', scrub: 0.5 }
        })
      })
    switch (section.id) {
      case 'origin': {
        const marks = q('.glyphs,.etch')
        ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom 85%',
          onUpdate: t => {
            const p = t.progress
            art.dataset.dissolve = p
            gsap.set(marks, { opacity: 1 - p })
            art.style.opacity = art.classList.contains('live') ? 1 : 1 - 0.85 * p
          }
        })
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
      case 'response':
        q('li').forEach((li, i) =>
          gsap.from(li, {
            rotationY: 180,
            ease: 'power2.inOut',
            scrollTrigger: {
              trigger: section,
              start: () => (section.classList.contains('pinned') ? 'top ' + (42 - i * 4) + '%' : 'top 100%'),
              end: () => (section.classList.contains('pinned') ? 'top ' + (6 - i * 4) + '%' : 'top 44%'),
              scrub: 0.45
            }
          })
        )
        break
      case 'research': {
        const items = q('li')
        const turn = gsap.timeline({
          scrollTrigger: { trigger: section, start: 'top 15%', end: 'bottom 85%', scrub: 0.55 }
        })
        items.forEach((item, i) => {
          turn.to(
            item,
            { color: '#9cfcd9', textShadow: '0 0 12px #4ef2b6', duration: 0.5, yoyo: true, repeat: 1 },
            i
          )
          if (item.offsetWidth < section.clientWidth * 0.5) {
            turn.to(q('.ring'), { rotation: 72 * (i + 1), duration: 1, ease: 'sine.inOut' }, i)
            turn.to(items, { '--counter': -72 * (i + 1) + 'deg', duration: 1, ease: 'sine.inOut' }, i)
          }
        })
        break
      }
      case 'objectives':
        q('.orb').forEach((orb, i) =>
          gsap.fromTo(
            orb,
            { scale: 0.82, y: 9 },
            {
              scale: 1.13,
              y: -8,
              yoyo: true,
              repeat: 1,
              ease: 'sine.inOut',
              scrollTrigger: {
                trigger: section,
                start: 'top ' + (30 - i * 33) + '%',
                end: 'top ' + (-22 - i * 33) + '%',
                scrub: 0.6
              }
            }
          )
        )
        break
      case 'today':
        enter('.product', () => ({ rotationY: -26, z: -140 }))
        break
      case 'roadmap':
        enter('.tiles li', i => ({ rotationX: 45, z: -100 - i * 15 }))
        break
      case 'round':
        enter('.team', () => ({ rotationX: -35, y: 55 }))
        break
      case 'studio':
        enter('blockquote', () => ({ y: 90, rotationX: 35 }))
        break
      case 'invest':
        enter('.letter', () => ({ rotationX: 22, z: -160 }))
        break
      case 'continue':
        enter('footer', () => ({ z: -230, y: 80 }))
    }
  }
  document.body.dataset.motion = 'ready'
  // The 3D studio is the heaviest download (three.js). Skip it on data saver and low-end devices, and fetch
  // it only once the visitor interacts, so it never competes with the first paint.
  const lowEnd = navigator.connection?.saveData || (navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4
  const load = async () => {
    if (lowEnd) return
    const context = document.createElement('canvas').getContext('webgl2')
    if (!context) return
    context.getExtension('WEBGL_lose_context')?.loseContext()
    const { render } = await import('/investor-assets/space.js')
    const scene = await render(art, document.querySelector('.room'), pointer)
    // Prioritised: the scene reads layout before this frame's style writes.
    gsap.ticker.add(scene, false, true)
  }
  const once = () => {
    for (const type of ['pointermove', 'scroll', 'keydown', 'touchstart']) removeEventListener(type, once)
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 1200 })
    else setTimeout(load, 300)
  }
  for (const type of ['pointermove', 'scroll', 'keydown', 'touchstart']) addEventListener(type, once, { passive: true, once: true })
  return scroller
}
