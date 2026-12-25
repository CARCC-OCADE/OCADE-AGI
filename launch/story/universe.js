// "Invent a law of nature": the visitor draws how things push and pull each other at every distance, a law that has never
// existed. A small universe obeys it. A second program sees only where the dots are, never the law; it works the law out from
// how they move, then says where every dot will be next, and is measured against what happens. Nothing here is acted.
const KNOTS = 24 // points of the visitor's curve
const HATS = 24 // points of the curve the watcher can form, all of them unknown to it at the start
const REACH = 0.25 // how far two dots feel each other; the universe is 1 high
const FORCE = 0.8, DRAG = 0.55, DT = 1 / 60
const AHEAD = 60 // steps of a prediction: one second
const NOISE = 0.1 // the watcher's eyes are not perfect
const tent = (values, u) => {
  const at = Math.min(values.length - 1.0001, Math.max(0, u * (values.length - 1))), i = Math.floor(at)
  return values[i] + (values[i + 1] - values[i]) * (at - i)
}
const curve = f => Float64Array.from({ length: KNOTS }, (_, i) => f(i / (KNOTS - 1)))
// The first is always a push at no distance at all, or everything would fall into one point; at the far end the law fades out.
const tidy = values => {
  values[0] = 1
  values[1] = Math.max(values[1], 0.35)
  values[KNOTS - 1] = 0
  return values.map(v => Math.max(-1, Math.min(1, v)))
}
const wave = (u, a, b) => Math.exp(-(((u - a) / b) ** 2))
export const laws = {
  crystal: () => tidy(curve(u => (1 - u) ** 1.4)),
  cells: () => tidy(curve(u => 1.2 * wave(u, 0, 0.17) - 0.55 * wave(u, 0.42, 0.17) + 0.5 * wave(u, 0.82, 0.13))),
  threads: () => tidy(curve(u => 1.2 * wave(u, 0, 0.12) - 0.75 * wave(u, 0.3, 0.1) + 0.6 * wave(u, 0.55, 0.12) - 0.3 * wave(u, 0.82, 0.1))),
  surprise() {
    const parts = Array.from({ length: 3 }, (_, i) => [0.2 + 0.24 * i + Math.random() * 0.16, 0.08 + Math.random() * 0.1, (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.6)])
    return tidy(curve(u => 1.1 * wave(u, 0, 0.13) + parts.reduce((sum, [a, b, c]) => sum + c * wave(u, a, b), 0)))
  }
}

/** The universe: `count` dots in a space `wide` × 1 whose edges meet. */
export function createUniverse(count, wide) {
  const x = new Float64Array(count * 2), v = new Float64Array(count * 2), a = new Float64Array(count * 2)
  const wrap = (d, size) => (d > size / 2 ? d - size : d < -size / 2 ? d + size : d)
  const scatter = () => {
    for (let i = 0; i < count; i++) {
      x[2 * i] = Math.random() * wide
      x[2 * i + 1] = Math.random()
      v[2 * i] = v[2 * i + 1] = 0
    }
  }
  scatter()
  // One step under `law`, on any set of places and speeds, so the watcher can run its own copy ahead of time.
  function step(law, x, v) {
    a.fill(0)
    for (let i = 0; i < count; i++)
      for (let j = i + 1; j < count; j++) {
        const dx = wrap(x[2 * i] - x[2 * j], wide), dy = wrap(x[2 * i + 1] - x[2 * j + 1], 1), d2 = dx * dx + dy * dy
        if (d2 >= REACH * REACH || d2 < 1e-9) continue
        const d = Math.sqrt(d2), f = (tent(law, d / REACH) * FORCE) / d
        a[2 * i] += f * dx
        a[2 * i + 1] += f * dy
        a[2 * j] -= f * dx
        a[2 * j + 1] -= f * dy
      }
    for (let k = 0; k < count * 2; k++) {
      v[k] += DT * (a[k] - DRAG * v[k])
      const size = k % 2 ? 1 : wide
      x[k] = (x[k] + DT * v[k] + size) % size
    }
  }
  return { count, wide, x, v, wrap, scatter, step }
}

/** The watcher: gets the places of the dots, step by step, and nothing else. */
export function createWatcher({ count, wide, wrap }) {
  const n = HATS + 1 // the law, and how much the space itself slows things down
  let normal, right, seen, past
  const law = new Float64Array(HATS)
  let drag = 0
  const forget = () => {
    normal = new Float64Array(n * n)
    right = new Float64Array(n)
    seen = new Float64Array(HATS)
    past = []
    law.fill(0)
    drag = 0
  }
  forget()
  const row = [new Float64Array(n), new Float64Array(n)]
  return {
    law, forget,
    drag: () => drag,
    blink: () => (past = []), // it looked away: the places before no longer lead to the ones after
    trust: k => 1 - Math.exp(-seen[k] / 26),
    seen: k => seen[k],
    look(x, sample) {
      past.push(Float64Array.from(x))
      if (past.length < 3) return
      const [p0, p1, p2] = past
      past.shift()
      for (let s = 0; s < sample; s++) {
        const i = Math.floor(Math.random() * count)
        row[0].fill(0)
        row[1].fill(0)
        for (let j = 0; j < count; j++) {
          if (j === i) continue
          const dx = wrap(p1[2 * i] - p1[2 * j], wide), dy = wrap(p1[2 * i + 1] - p1[2 * j + 1], 1), d2 = dx * dx + dy * dy
          if (d2 >= REACH * REACH || d2 < 1e-9) continue
          const d = Math.sqrt(d2), at = (d / REACH) * (HATS - 1), k = Math.min(HATS - 2, Math.floor(at)), t = at - k
          for (const [axis, part] of [[0, dx / d], [1, dy / d]]) {
            row[axis][k] += part * (1 - t)
            row[axis][k + 1] += part * t
          }
          seen[k] += 1 - t
          seen[k + 1] += t
        }
        for (const axis of [0, 1]) {
          const size = axis ? 1 : wide
          const before = wrap(p1[2 * i + axis] - p0[2 * i + axis], size) / DT, after = wrap(p2[2 * i + axis] - p1[2 * i + axis], size) / DT
          const change = (after - before) / DT + (Math.random() + Math.random() - 1) * NOISE
          const r = row[axis]
          r[HATS] = -before
          for (let p = 0; p < n; p++) {
            if (!r[p]) continue
            right[p] += r[p] * change
            for (let q = 0; q < n; q++) normal[p * n + q] += r[p] * r[q]
          }
        }
      }
    },
    // Least squares: the one law that explains everything seen so far best.
    think() {
      const m = Float64Array.from(normal), b = Float64Array.from(right)
      for (let k = 0; k < n; k++) m[k * n + k] += 0.5
      for (let c = 0; c < n; c++)
        for (let r = c + 1; r < n; r++) {
          const f = m[r * n + c] / m[c * n + c]
          if (!f) continue
          for (let k = c; k < n; k++) m[r * n + k] -= f * m[c * n + k]
          b[r] -= f * b[c]
        }
      for (let r = n - 1; r >= 0; r--) {
        for (let k = r + 1; k < n; k++) b[r] -= m[r * n + k] * b[k]
        b[r] /= m[r * n + r]
      }
      for (let k = 0; k < HATS; k++) law[k] = b[k] / FORCE
      drag = b[HATS]
    },
    /** How close its law is to the real one, at the distances it has seen, 0–1. */
    match(real) {
      let wrong = 0, all = 0
      for (let i = 0; i <= 60; i++) {
        const u = i / 60, k = Math.min(HATS - 1, Math.round(u * (HATS - 1))), w = Math.min(1, seen[k] / 30), f = tent(real, u)
        wrong += w * (f - tent(law, u)) ** 2
        all += w * f * f
      }
      return all ? Math.max(0, 1 - Math.sqrt(wrong / all)) : 0
    }
  }
}

/** How many dots the watcher follows at a step: few at first, more once it knows what to look for. */
export const attention = step => (step < 130 ? +(step % 3 === 0) : 6)

export function mountUniverse(ticker) {
  const root = document.querySelector('#universe')
  const space = root.querySelector('.space'), pad = root.querySelector('.pad'), said = root.querySelector('.said'), score = root.querySelector('.score')
  const style = getComputedStyle(root.querySelector('.lab'))
  const ink = Object.fromEntries(['main', 'second', 'dim', 'text'].map(k => [k, style.getPropertyValue('--live-' + k).trim()]))
  const screens = [space, pad].map(host => {
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), screen = { g, w: 0, h: 0 }
    host.append(canvas)
    new ResizeObserver(([entry]) => {
      screen.w = entry.contentRect.width
      screen.h = entry.contentRect.height
      const ratio = Math.min(devicePixelRatio, 1.5)
      canvas.width = Math.round(screen.w * ratio)
      canvas.height = Math.round(screen.h * ratio)
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
    }).observe(host)
    return screen
  })
  let visible = false
  new IntersectionObserver(entries => (visible = entries.at(-1).isIntersecting)).observe(root.querySelector('.lab'))
  let world, watcher, law = laws.cells(), touched = false, phase = 'watch', since = 0, thought = 0, match = 0, future, left = 0, drawn = 0, kick = 0, steps = 0, words = '', runs = 0
  const order = ['cells', 'crystal', 'surprise', 'threads', 'surprise']
  const speak = (step, level) => document.dispatchEvent(new CustomEvent('sound', { detail: { step, level } }))
  const tell = text => text !== words && (said.textContent = words = text)

  function change(next, now) {
    law = next
    watcher?.forget()
    match = 0
    phase = 'watch'
    since = now
    steps = 0
    future = null
    kick = 1
  }
  const buttons = [...root.querySelectorAll('button[data-law]')]
  for (const button of buttons)
    button.addEventListener('click', () => {
      touched = true
      change(laws[button.dataset.law](), performance.now())
    })
  // Drawing on the pad: the curve follows the pointer, also between two events.
  let last = null
  const draw = event => {
    const box = pad.getBoundingClientRect()
    const u = Math.max(0, Math.min(1, (event.clientX - box.left - 14) / (box.width - 28))), y = Math.max(-1, Math.min(1, (0.5 - (event.clientY - box.top) / box.height) * 2.3))
    const from = last ?? [u, y], next = Float64Array.from(law)
    const low = Math.round(Math.min(from[0], u) * (KNOTS - 1)), high = Math.round(Math.max(from[0], u) * (KNOTS - 1))
    for (let k = low; k <= high; k++) {
      const t = u === from[0] ? 1 : (k / (KNOTS - 1) - from[0]) / (u - from[0])
      next[k] = from[1] + (y - from[1]) * Math.max(0, Math.min(1, t))
    }
    last = [u, y]
    touched = true
    change(tidy(next), performance.now())
  }
  pad.addEventListener('pointerdown', event => {
    pad.setPointerCapture(event.pointerId)
    last = null
    draw(event)
    event.stopPropagation() // the world behind the page is not being touched
  })
  pad.addEventListener('pointermove', event => pad.hasPointerCapture(event.pointerId) && draw(event))
  pad.addEventListener('pointerup', () => (last = null))

  // Shaken now and then: a universe at rest shows nothing about its law.
  const shake = size => {
    for (let k = 0; k < world.v.length; k++) world.v[k] += (Math.random() + Math.random() - 1) * size
  }
  const RING = 0.018 // of the height
  const home = i => Math.hypot(world.wrap(world.x[2 * i] - future.x[2 * i], world.wide), world.wrap(world.x[2 * i + 1] - future.x[2 * i + 1], 1)) < RING
  const energy = () => world.v.reduce((sum, v) => sum + v * v, 0) / world.count

  function advance(now) {
    if (kick) {
      if (phase === 'watch') shake(0.3 * kick)
      kick = 0
      watcher.blink()
    }
    if (phase === 'watch') {
      world.step(law, world.x, world.v)
      // One dot at a time and not at every step, so that the law can be seen taking shape.
      // Later it looks closer, which makes the law exact.
      watcher.look(world.x, attention(steps++))
      const age = (steps * 1000) / 60 // of its own steps: a slow computer gets the same thinking time
      if (now - thought > 160) {
        thought = now
        watcher.think()
        match = watcher.match(law)
        if (energy() < 0.0012) kick = 1
      }
      tell(match < 0.5 || age < 700 ? 'It sees only moving dots. Looking for the law…' : `It has worked out ${Math.floor(match * 100)}% of the law`)
      if (age > 3800 && (match > 0.96 || age > 6000)) {
        shake(0.6)
        phase = 'foresee'
        future = { x: Float64Array.from(world.x), v: Float64Array.from(world.v), path: [Float64Array.from(world.x)] }
        left = AHEAD
        speak(2)
      }
    } else if (phase === 'foresee') {
      // Time stands still in the universe while the watcher runs its own copy, with its own law.
      tell('It stops time and works out where every dot will be next')
      world.step(watcher.law, future.x, future.v)
      if (--left % 3 === 0) future.path.push(Float64Array.from(future.x))
      if (!left) {
        phase = 'prove'
        left = AHEAD
        since = now
        speak(4)
      }
    } else if (phase === 'prove') {
      if (now - since < 450) return
      tell('Rings: what it said would happen. Dots: what happens')
      world.step(law, world.x, world.v)
      if (--left) return
      const caught = Array.from({ length: world.count }, (_, i) => +home(i)).reduce((a, b) => a + b)
      phase = 'rest'
      since = now
      runs++
      speak(7, 0.06)
      tell(`It foresaw a universe that never existed: ${caught} of ${world.count} dots came down in their rings`)
    } else if (now - since > 3000) {
      if (touched) {
        phase = 'watch'
        steps = 130
        future = null
        kick = 1
      } else change(laws[order[runs % order.length]](), now)
    }
  }

  function paint() {
    const [{ g, w, h }, p] = screens
    const r = Math.max(1.6, h * 0.0062)
    if (future) g.clearRect(0, 0, w, h)
    else {
      // What was drawn before fades, so every dot has a tail.
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = 0.16
      g.fillRect(0, 0, w, h)
      g.globalCompositeOperation = 'source-over'
    }
    if (future) {
      // The ways it foresees, and a ring where each ends. A ring that has its dot lights up.
      g.strokeStyle = ink.main
      g.lineWidth = 1
      g.globalAlpha = phase === 'rest' ? 0.16 : 0.36
      g.beginPath()
      for (let i = 0; i < world.count; i++) {
        let far = true
        for (const [n, at] of future.path.entries()) {
          const x = at[2 * i], y = at[2 * i + 1], before = n && future.path[n - 1]
          far = !n || Math.abs(x - before[2 * i]) > 0.3 || Math.abs(y - before[2 * i + 1]) > 0.3
          g[far ? 'moveTo' : 'lineTo'](x * h, y * h)
        }
      }
      g.stroke()
      if (phase !== 'foresee')
        for (const full of [false, true]) {
          g.globalAlpha = full ? 1 : 0.6
          g.lineWidth = full ? 2 : 1.1
          g.beginPath()
          for (let i = 0; i < world.count; i++) {
            if (home(i) !== full) continue
            const x = future.x[2 * i] * h, y = future.x[2 * i + 1] * h
            g.moveTo(x + RING * h, y)
            g.arc(x, y, RING * h, 0, 7)
          }
          g.stroke()
        }
    }
    g.globalAlpha = 1
    // Fast dots glow, slow ones are white.
    for (const fast of [0, 1]) {
      g.fillStyle = fast ? ink.second : ink.text
      g.beginPath()
      for (let i = 0; i < world.count; i++) {
        if (+(Math.hypot(world.v[2 * i], world.v[2 * i + 1]) > 0.09) !== fast) continue
        const x = world.x[2 * i] * h, y = world.x[2 * i + 1] * h
        g.moveTo(x + r, y)
        g.arc(x, y, r, 0, 7)
      }
      g.fill()
    }
    // The pad: the visitor's law, and what the watcher believes, as solid as it has reason to be.
    const c = p.g, W = p.w - 28, y = v => p.h / 2 - (v * p.h) / 2.3
    c.clearRect(0, 0, p.w, p.h)
    c.strokeStyle = ink.dim
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(14, p.h / 2)
    c.lineTo(14 + W, p.h / 2)
    c.stroke()
    c.setLineDash([5, 5])
    c.strokeStyle = ink.text
    c.lineWidth = 1.6
    c.beginPath()
    for (let i = 0; i < KNOTS; i++) c[i ? 'lineTo' : 'moveTo'](14 + (i / (KNOTS - 1)) * W, y(law[i]))
    c.stroke()
    c.setLineDash([])
    c.lineCap = 'round'
    c.strokeStyle = ink.main
    c.lineWidth = 3.2
    for (let k = 0; k < HATS - 1; k++) {
      c.globalAlpha = Math.min(watcher.trust(k), watcher.trust(k + 1))
      c.beginPath()
      c.moveTo(14 + (k / (HATS - 1)) * W, y(Math.max(-1.1, Math.min(1.1, watcher.law[k]))))
      c.lineTo(14 + ((k + 1) / (HATS - 1)) * W, y(Math.max(-1.1, Math.min(1.1, watcher.law[k + 1]))))
      c.stroke()
    }
    c.globalAlpha = 1
    score.style.setProperty('--match', match.toFixed(3))
  }

  let due = 0
  ticker.add(() => {
    const [a, b] = screens
    if (!visible || !a.w || !b.w || document.hidden) return
    const now = performance.now()
    const wide = a.w / a.h
    if (!world || Math.abs(world.wide - wide) > 0.02) {
      world = createUniverse(innerWidth < 800 ? 120 : 210, wide)
      watcher = createWatcher(world)
      change(law, now)
    }
    if (now - due > 400) due = now - 17 // it was off the screen
    // Its own clock: sixty steps a second on any screen, and never a burst after a pause.
    for (let k = 0; k < 2 && now >= due; k++, due += 1000 / 60) advance(now)
    if (now >= due) due = now
    if (now - drawn < 15) return
    drawn = now
    paint()
  })
}
