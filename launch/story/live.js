// Three small programs that really run in the visitor's browser, one for each horizon: one learns to throw on a world it does not know, one
// searches for the best route, one finds a law of physics in noisy measurements. They stand for the idea, not for OCADE.
// Each works in slices of a millisecond or two and only while it is on the screen, so the page never waits for them.
const SLICE = 1.6
const noise = size => (Math.random() + Math.random() - 1) * size
const say = (step, level) => document.dispatchEvent(new CustomEvent('sound', { detail: { step, level } }))

// ---------- AGI: a robot on a world nobody told it about learns to throw ----------
// It knows only how hard it threw and where the ball came down. From that it works out how strongly things fall here.
const planets = [
  { name: 'the Moon', pull: 1.62, sky: ['#05070c', '#141b22'], ground: '#5d6a69' },
  { name: 'Mars', pull: 3.71, sky: ['#1a0f0c', '#4a2a1d'], ground: '#8a4a30' },
  { name: 'Titan', pull: 1.35, sky: ['#1a1507', '#57431a'], ground: '#7a5f2a' },
  { name: 'Venus', pull: 8.87, sky: ['#1b1408', '#6a4a1d'], ground: '#94683a' },
  { name: 'Mercury', pull: 3.7, sky: ['#060606', '#1a1a1c'], ground: '#77716a' }
]
const TILT = (54 * Math.PI) / 180, FIELD = 100 // metres that fit the picture
const falls = Array.from({ length: 70 }, (_, i) => 0.7 * (40 / 0.7) ** (i / 69)) // every strength of falling it can imagine
function thrower(host) {
  let turn = Math.floor(Math.random() * planets.length), world, belief, target, ball, old, tries, hits, wait, text, mind, next = null
  const reach = (speed, pull) => (speed * speed * Math.sin(2 * TILT)) / pull
  const expect = () => Math.exp(falls.reduce((sum, f, i) => sum + Math.log(f) * belief[i], 0))
  // Its ideas of where the next throw goes: the strengths of falling that a tenth, two tenths ... of its belief lie below.
  const ideas = () => {
    const out = []
    let sum = 0, next = 0.08
    falls.forEach((f, i) => {
      sum += belief[i]
      while (sum >= next && next < 1) {
        out.push(f)
        next += 0.12
      }
    })
    return out
  }
  const aim = () => {
    const pull = expect()
    const speed = Math.sqrt((target * pull) / Math.sin(2 * TILT))
    mind = ideas()
    ball = { speed, real: speed * (1 + noise(0.022)), t: -0.55 }
  }
  const start = () => {
    world = planets[turn++ % planets.length]
    // Everyone starts from the only place they know: Earth, give or take.
    belief = falls.map(f => Math.exp(-((Math.log(f / 9.81) / 0.9) ** 2) / 2))
    const all = belief.reduce((a, b) => a + b)
    belief = belief.map(b => b / all)
    target = 42 + Math.random() * 40
    old = []
    tries = hits = wait = 0
    text = 'It has landed somewhere. Nobody told it where'
    aim()
  }
  start()
  // The visitor may put the basket somewhere else.
  host.addEventListener('pointerdown', event => {
    const box = host.getBoundingClientRect(), metres = ((event.clientX - box.left) / box.width) * (FIELD + 14) - 9
    if (metres < 18) return
    target = Math.min(94, metres)
    next = null
    hits = Math.min(hits, 1)
    wait = 0
    old = []
    aim()
    text = 'You moved the basket. It aims again with what it has learned'
  })
  let before = 0
  return {
    step(now) {
      const dt = Math.min(0.05, (now - before) / 1000)
      before = now
      if (wait) {
        if (now < wait) return
        wait = 0
        if (hits >= 3) return start()
        target = next ?? target
        next = null
        aim()
      }
      ball.t += dt
      if (ball.t < 1.15) return
      const land = reach(ball.real, world.pull), off = land - target
      tries++
      // What it saw, against what each idea would have led to.
      belief = belief.map((b, i) => b * (Math.exp(-((Math.log(land / reach(ball.speed, falls[i])) / 0.06) ** 2) / 2) + 1e-9))
      const all = belief.reduce((a, b) => a + b)
      belief = belief.map(b => b / all)
      const hit = Math.abs(off) < 3.4
      old = [...old.slice(-3), { ...ball, hit }]
      ball.t = 1.15
      wait = now + (hit ? 1300 : 800)
      if (hit) {
        hits++
        say(hits === 3 ? 7 : 4, 0.05)
        text = hits === 3 ? `It worked out ${world.name}: things fall at ${expect().toFixed(1)} m/s². Measured value: ${world.pull.toFixed(1)}` : tries === 1 ? 'Hit with the first throw' : `Throw ${tries}: hit. It knows how things fall here`
        if (hits === 3) wait = now + 3600
        else next = target > 62 ? 30 + Math.random() * 22 : 68 + Math.random() * 22 // the basket moves once the hit has been seen
      } else {
        say(0, 0.025)
        text = `Throw ${tries}: ${Math.abs(off) > 200 ? 'out of sight' : `${Math.round(Math.abs(off))} m too ${off > 0 ? 'far' : 'short'}`}. It changes its mind about this place`
      }
    },
    said: () => text,
    draw(g, w, h, ink) {
      const s = w / (FIELD + 14), x0 = 9 * s, y0 = h * 0.84
      const sky = g.createLinearGradient(0, 0, 0, y0)
      sky.addColorStop(0, world.sky[0])
      sky.addColorStop(1, world.sky[1])
      g.fillStyle = sky
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#ffffffb0'
      for (let i = 0; i < 34; i++) g.fillRect(((i * 97.3 + turn * 41) % 100) * w * 0.01, ((i * 53.7) % 62) * h * 0.01, i % 5 ? 1 : 1.8, i % 5 ? 1 : 1.8)
      // The Earth, far away: this is not home.
      g.fillStyle = ink.main
      g.beginPath()
      g.arc(w * 0.88, h * 0.17, h * 0.035, 0, 7)
      g.fill()
      g.fillStyle = world.ground
      g.beginPath()
      g.moveTo(0, h)
      g.lineTo(0, y0 + 4)
      g.quadraticCurveTo(w / 2, y0 - 6, w, y0 + 4)
      g.lineTo(w, h)
      g.fill()
      const arc = (speed, pull, upTo, colour, width, alpha, dash) => {
        const T = (2 * speed * Math.sin(TILT)) / pull
        g.beginPath()
        for (let i = 0; i <= 40 * upTo; i++) {
          const t = (i / 40) * T
          g[i ? 'lineTo' : 'moveTo'](x0 + speed * Math.cos(TILT) * t * s, y0 - 3 * s - (speed * Math.sin(TILT) * t - (pull * t * t) / 2) * s * 0.9)
        }
        g.strokeStyle = colour
        g.lineWidth = width
        g.globalAlpha = alpha
        g.setLineDash(dash ?? [])
        g.stroke()
        g.setLineDash([])
        g.globalAlpha = 1
      }
      // What it imagines: wide while it knows nothing, one line once it understands.
      for (const pull of mind) arc(ball.speed, pull, 1, ink.second, 1.4, ball.t < 0 ? 0.65 * Math.min(1, (ball.t + 0.55) * 4) : 0.4, [3, 5])
      for (const throwed of old) arc(throwed.real, world.pull, 1, throwed.hit ? ink.main : ink.text, 1, throwed.hit ? 0.5 : 0.22)
      // The basket.
      const bx = x0 + target * s, bw = 3.6 * s
      g.strokeStyle = ink.main
      g.lineWidth = 2.2
      g.beginPath()
      g.moveTo(bx - bw, y0 - 5.2 * s)
      g.lineTo(bx - bw * 0.72, y0)
      g.lineTo(bx + bw * 0.72, y0)
      g.lineTo(bx + bw, y0 - 5.2 * s)
      g.stroke()
      // The robot: a round head with one eye that looks where it wants to throw, and an arm.
      const swing = ball.t < 0 ? -1.5 - Math.max(0, ball.t + 0.3) * 2 : -1.5 - 0.6 + Math.min(1, ball.t * 9) * 2.1
      g.fillStyle = ink.text
      g.strokeStyle = ink.text
      g.lineCap = 'round'
      g.lineWidth = 1.5 * s
      g.beginPath()
      g.moveTo(x0 - 5 * s, y0)
      g.lineTo(x0 - 4 * s, y0 - 4 * s)
      g.lineTo(x0 - 3 * s, y0)
      g.moveTo(x0 - 4 * s, y0 - 5 * s)
      g.lineTo(x0 - 4 * s + Math.cos(swing) * 4.4 * s, y0 - 5 * s + Math.sin(swing) * 4.4 * s)
      g.stroke()
      g.beginPath()
      g.roundRect(x0 - 6.1 * s, y0 - 7.4 * s, 4.2 * s, 4 * s, 1.2 * s)
      g.fill()
      g.beginPath()
      g.arc(x0 - 4 * s, y0 - 9.6 * s, 2.7 * s, 0, 7)
      g.fill()
      g.fillStyle = '#08120f'
      g.beginPath()
      g.arc(x0 - 3.1 * s, y0 - 9.9 * s, 1.15 * s, 0, 7)
      g.fill()
      g.lineCap = 'butt'
      if (ball.t >= 0) {
        const f = Math.min(1, ball.t / 1.05)
        arc(ball.real, world.pull, f, ink.text, 2, 0.9)
        const T = ((2 * ball.real * Math.sin(TILT)) / world.pull) * f
        g.fillStyle = '#fff'
        g.beginPath()
        g.arc(x0 + ball.real * Math.cos(TILT) * T * s, y0 - 3 * s - (ball.real * Math.sin(TILT) * T - (world.pull * T * T) / 2) * s * 0.9, 1.5 * s, 0, 7)
        g.fill()
      }
    }
  }
}

// ---------- ASI: the shortest route through 70 places ----------
const PLACES = 70
function searcher() {
  let places, route, best, length, bestLength, first, heat, steps, wait
  const far = (a, b) => Math.hypot(places[a][0] - places[b][0], places[a][1] - places[b][1])
  const total = r => r.reduce((sum, p, i) => sum + far(p, r[(i + 1) % PLACES]), 0)
  const start = () => {
    places = Array.from({ length: PLACES }, () => [Math.random() * 1.9, Math.random()])
    // The first idea: always go to the nearest place that is left.
    const left = new Set(places.keys())
    route = [0]
    left.delete(0)
    while (left.size) {
      const here = route.at(-1)
      let next, near = Infinity
      for (const p of left) if (far(here, p) < near) { near = far(here, p); next = p }
      route.push(next)
      left.delete(next)
    }
    best = [...route]
    first = bestLength = length = total(route)
    heat = 0.12
    steps = 0
    wait = 0
  }
  start()
  return {
    step(now) {
      if (heat < 0.0006) return void (wait ? now > wait && start() : (wait = now + 6000))
      const until = performance.now() + SLICE
      // At most so much for one picture, so that the search can be watched.
      for (let part = 0; part < 12 && performance.now() < until && heat >= 0.0006; part++)
        for (let k = 0; k < 60; k++) {
          steps++
          heat *= 0.99997
          let i = Math.floor(Math.random() * PLACES), j = Math.floor(Math.random() * PLACES)
          if (i > j) [i, j] = [j, i]
          if (j - i < 1 || (i === 0 && j === PLACES - 1)) continue
          const a = route[(i + PLACES - 1) % PLACES], b = route[i], c = route[j], d = route[(j + 1) % PLACES]
          const change = far(a, c) + far(b, d) - far(a, b) - far(c, d)
          if (change < 0 || Math.random() < Math.exp(-change / heat)) {
            for (let x = i, y = j; x < y; x++, y--) [route[x], route[y]] = [route[y], route[x]]
            length += change
            if (length < bestLength - 1e-9) { bestLength = length; best = [...route] }
          }
        }
    },
    driving: () => wait > 0,
    said: () => `${steps.toLocaleString('en-US')} changes tried, route ${Math.max(0, (1 - bestLength / first) * 100).toFixed(1)}% shorter than the first idea`,
    draw(g, w, h, ink) {
      const scale = Math.min((w - 36) / 1.9, h - 36), x0 = (w - scale * 1.9) / 2, y0 = (h - scale) / 2
      const X = x => x0 + x * scale, Y = y => y0 + y * scale
      // A quiet town map: blocks, a park, a river.
      g.fillStyle = '#0d1714'
      g.fillRect(0, 0, w, h)
      const block = scale / 7
      g.fillStyle = '#13211c'
      for (let y = (y0 % block) - block; y < h; y += block) for (let x = (x0 % block) - block; x < w; x += block) g.fillRect(x + 2, y + 2, block - 4, block - 4)
      g.fillStyle = '#17382b'
      g.beginPath()
      g.ellipse(X(1.48), Y(0.26), scale * 0.25, scale * 0.16, -0.2, 0, 7)
      g.fill()
      g.strokeStyle = '#16323b'
      g.lineWidth = scale * 0.075
      g.beginPath()
      g.moveTo(-20, Y(0.72))
      g.bezierCurveTo(X(0.5), Y(0.45), X(0.9), Y(1.05), w + 20, Y(0.62))
      g.stroke()
      const path = (r, colour, width, alpha) => {
        g.beginPath()
        r.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(places[p][0]), Y(places[p][1])))
        g.closePath()
        g.strokeStyle = colour
        g.lineWidth = width
        g.lineJoin = 'round'
        g.globalAlpha = alpha
        g.stroke()
        g.globalAlpha = 1
      }
      if (!wait) path(route, ink.second, 1.2, 0.45)
      path(best, ink.main, 7, 0.16)
      path(best, ink.main, 2.2, wait ? 0.55 : 1)
      // Found: the van drives the whole trip once.
      let done = -1, van
      if (wait) {
        let rest = Math.min(1, 1 - (wait - 700 - performance.now()) / 5300) * bestLength
        for (done = 0; done < PLACES; done++) {
          const a = best[done], b = best[(done + 1) % PLACES], long = far(a, b)
          if (rest <= long || done === PLACES - 1) {
            const t = Math.min(1, rest / long)
            van = [0, 1].map(k => places[a][k] + (places[b][k] - places[a][k]) * t).concat(Math.atan2(places[b][1] - places[a][1], places[b][0] - places[a][0]))
            break
          }
          rest -= long
        }
        g.strokeStyle = '#fff'
        g.lineWidth = 2.8
        g.beginPath()
        for (let i = 0; i <= done; i++) g[i ? 'lineTo' : 'moveTo'](X(places[best[i]][0]), Y(places[best[i]][1]))
        g.lineTo(X(van[0]), Y(van[1]))
        g.stroke()
      }
      best.forEach((p, i) => {
        g.fillStyle = i <= done ? ink.main : ink.text
        g.beginPath()
        g.arc(X(places[p][0]), Y(places[p][1]), Math.max(2.4, scale * 0.0105), 0, 7)
        g.fill()
      })
      if (!van) return
      const u = Math.max(7, scale * 0.03)
      g.save()
      g.translate(X(van[0]), Y(van[1]))
      g.rotate(van[2])
      if (Math.cos(van[2]) < 0) g.scale(1, -1) // never upside down
      g.fillStyle = '#fff'
      g.beginPath()
      g.roundRect(-u * 1.25, -u * 1.15, u * 1.75, u * 1.4, u * 0.2)
      g.roundRect(u * 0.5, -u * 0.75, u * 0.85, u, u * 0.25)
      g.fill()
      g.fillStyle = '#0c1a15'
      g.fillRect(u * 0.75, -u * 0.58, u * 0.4, u * 0.36)
      for (const x of [-0.7, 0.75]) {
        g.beginPath()
        g.arc(x * u, u * 0.28, u * 0.32, 0, 7)
        g.fill()
      }
      g.restore()
    }
  }
}

// ---------- AGSI: a law in noisy measurements ----------
// Real laws, in the units named: the program sees only the numbers.
const nature = [
  { x: 'length of the string', y: 'seconds for one swing', from: 0.2, to: 3, law: x => 2.006 * Math.sqrt(x), name: 'the pendulum', shows: 'Pendulum' },
  { x: 'distance from the Sun', y: 'length of its year', from: 0.4, to: 9.6, law: x => x ** 1.5, name: 'Kepler’s third law', shows: 'Planet and Sun' },
  { x: 'seconds in the air', y: 'metres fallen', from: 0.3, to: 3, law: x => 4.903 * x * x, name: 'free fall', shows: 'Falling ball' }
]
const forms = [
  ['a·x', x => x], ['a·x²', x => x * x], ['a·√x', x => Math.sqrt(x)], ['a·x³', x => x ** 3], ['a·x^1.5', x => x ** 1.5], ['a/x', x => 1 / x],
  ['a·ln(1+x)', x => Math.log(1 + x)], ['a·eˣ', x => Math.exp(x)], ['a·sin x', x => Math.sin(x)], ['a·x^2.5', x => x ** 2.5], ['a·x^0.33', x => Math.cbrt(x)], ['a/x²', x => 1 / (x * x)]
]
// What is being measured: a pendulum, a planet or a falling ball. `share` is its length, distance or time against the largest.
function scene(g, w, h, ink, what, share, now, result) {
  const mid = w / 2 + 6, ball = (x, y, r, colour) => {
    g.fillStyle = colour
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fill()
  }
  g.fillStyle = '#ffffff08'
  g.fillRect(0, 0, w, h)
  g.fillStyle = ink.text
  g.font = '500 13px Inter, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.fillText(what, mid, h - 16)
  g.strokeStyle = ink.text
  g.lineWidth = 1.6
  if (what === 'Pendulum') {
    const long = h * (0.16 + 0.5 * share), a = 0.42 * Math.cos((now * 2 * Math.PI) / result), top = h * 0.1
    const x = mid + Math.sin(a) * long, y = top + Math.cos(a) * long
    g.beginPath()
    g.moveTo(mid - w * 0.2, top)
    g.lineTo(mid + w * 0.2, top)
    g.moveTo(mid, top)
    g.lineTo(x, y)
    g.stroke()
    ball(x, y, h * 0.036, ink.second)
  } else if (what === 'Planet and Sun') {
    const y = h * 0.44, r = Math.min(w * 0.44, h * 0.36) * (0.3 + 0.7 * share), a = (now * 9) / Math.sqrt(result * 3)
    ball(mid, y, h * 0.075, '#ffd98a26')
    ball(mid, y, h * 0.045, '#ffd98a')
    g.globalAlpha = 0.4
    g.beginPath()
    g.arc(mid, y, r, 0, 7)
    g.stroke()
    g.globalAlpha = 1
    ball(mid + Math.cos(a) * r, y + Math.sin(a) * r, h * 0.024, ink.second)
  } else {
    // The same drop again and again: it falls for as long as it was measured.
    const top = h * 0.1, t = (now % 2.4) / 1.5, deep = h * 0.66 * share * share
    g.globalAlpha = 0.4
    g.setLineDash([3, 5])
    g.beginPath()
    g.moveTo(mid, top)
    g.lineTo(mid, top + deep)
    g.moveTo(mid - w * 0.16, top + deep)
    g.lineTo(mid + w * 0.16, top + deep)
    g.stroke()
    g.setLineDash([])
    g.globalAlpha = 1
    ball(mid, top + deep * Math.min(1, t) ** 2, h * 0.032, ink.second)
  }
}
function discoverer() {
  let turn = Math.floor(Math.random() * nature.length), world, seen, fresh, order, k, best, trial, wait
  const measure = n => Array.from({ length: n }, (_, i) => {
    const x = world.from + ((i + 0.5 + noise(0.3)) / n) * (world.to - world.from)
    return [x, world.law(x) * (1 + noise(0.05))]
  })
  const fit = f => {
    let xy = 0, xx = 0
    for (const [x, y] of seen) { xy += f(x) * y; xx += f(x) ** 2 }
    const a = xy / xx
    return [a, off(x => a * f(x), seen)]
  }
  // The usual distance between a law and the measurements, as a share of what was measured.
  const off = (law, data) => Math.sqrt(data.reduce((sum, [x, y]) => sum + (law(x) - y) ** 2, 0) / data.reduce((sum, [, y]) => sum + y * y, 0))
  const start = () => {
    world = nature[turn++ % nature.length]
    seen = measure(12)
    fresh = null
    order = forms.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1])
    k = 0
    best = trial = null
    wait = 0
  }
  start()
  return {
    step(now, beat) {
      if (wait) return void (now > wait && start())
      if (!beat || Math.floor(now / 260) === this.last) return
      this.last = Math.floor(now / 260)
      if (k === order.length) {
        fresh = measure(9)
        wait = now + 4200
        return
      }
      const [name, f] = order[k++], [a, error] = fit(f)
      trial = { name, law: x => a * f(x), a, error }
      if (!best || error < best.error) best = trial
    },
    said: () => (wait ? `This is ${world.name}. New measurements: ${(100 - off(best.law, fresh) * 100).toFixed(1)}% match`
      : trial ? `Idea ${k} of ${order.length}: ${trial.error < 0.05 ? 'it fits' : trial.error > 0.9 ? 'far off' : `${(trial.error * 100).toFixed(0)}% off`}` : 'Measuring'),
    draw(g, w, h, ink) {
      // Left: the thing itself. Right: what was measured of it, and the law that is being tried.
      const side = w * 0.32, x0 = side + 26, y0 = h - 36, wide = w - x0 - 18, high = h - 70
      const now = performance.now() / 1000, shown = Math.floor(now / 2.4) % seen.length, [size, result] = seen[shown]
      scene(g, side, h, ink, world.shows, size / world.to, now, result)
      const top = Math.max(...seen.map(p => p[1])) * 1.15
      const px = x => x0 + ((x - world.from * 0.5) / (world.to * 1.04 - world.from * 0.5)) * wide, py = y => y0 - (y / top) * high
      g.strokeStyle = ink.dim
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x0, y0 - high)
      g.lineTo(x0, y0)
      g.lineTo(x0 + wide, y0)
      g.stroke()
      g.fillStyle = ink.text
      g.globalAlpha = 0.75
      g.font = '12px Inter, sans-serif'
      g.textBaseline = 'alphabetic'
      g.textAlign = 'right'
      g.fillText(world.x, x0 + wide, y0 + 20)
      g.textAlign = 'left'
      g.fillText(world.y, x0, y0 - high - 8)
      g.globalAlpha = 1
      const curve = (law, colour, width, alpha) => {
        g.save()
        g.beginPath()
        g.rect(x0, y0 - high - 4, wide, high + 4)
        g.clip()
        g.beginPath()
        for (let i = 0; i <= 48; i++) {
          const x = world.from * 0.5 + (i / 48) * (world.to * 1.04 - world.from * 0.5)
          g[i ? 'lineTo' : 'moveTo'](px(x), py(law(x)))
        }
        g.strokeStyle = colour
        g.lineWidth = width
        g.globalAlpha = alpha
        g.stroke()
        g.restore()
      }
      if (trial && !wait && trial !== best) curve(trial.law, ink.second, 1.2, 0.7)
      if (best) curve(best.law, ink.main, 2.2, 1)
      const dots = (data, colour, r) => {
        g.fillStyle = colour
        for (const [x, y] of data) {
          g.beginPath()
          g.arc(px(x), py(y), r, 0, 7)
          g.fill()
        }
      }
      dots(seen, ink.text, 3.4)
      // The measurement that the drawing on the left shows.
      g.strokeStyle = ink.second
      g.lineWidth = 2
      g.beginPath()
      g.arc(px(size), py(result), 8, 0, 7)
      g.stroke()
      if (fresh) dots(fresh, ink.second, 4.2)
    }
  }
}

const programs = { agi: thrower, asi: searcher, agsi: discoverer }

/** Starts the programs of the page; `ticker` is GSAP's, so they share the frame with everything else. */
export function mountLive(ticker) {
  for (const figure of document.querySelectorAll('[data-live]')) {
    const screen = figure.querySelector('.screen')
    const said = figure.querySelector('.said')
    const canvas = document.createElement('canvas')
    screen.append(canvas)
    const g = canvas.getContext('2d')
    const style = getComputedStyle(figure)
    const ink = Object.fromEntries(['main', 'second', 'dim', 'text'].map(k => [k, style.getPropertyValue('--live-' + k).trim()]))
    let program, visible = false, w = 0, h = 0, drawn = 0, spoken = ''
    new ResizeObserver(([entry]) => {
      w = entry.contentRect.width
      h = entry.contentRect.height
      const ratio = Math.min(devicePixelRatio, 1.5)
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
      drawn = 0
    }).observe(screen)
    new IntersectionObserver(entries => (visible = entries.at(-1).isIntersecting)).observe(screen)
    ticker.add(() => {
      if (!visible || !w || document.hidden) return
      program ??= programs[figure.dataset.live](screen)
      const now = performance.now()
      const beat = now - drawn > (figure.dataset.live === 'asi' && !program.driving?.() ? 66 : 15) // what moves, moves smoothly; a search changes step by step
      program.step(now, beat)
      if (!beat) return
      drawn = now
      g.clearRect(0, 0, w, h)
      program.draw(g, w, h, ink)
      const text = program.said()
      if (text !== spoken) said.textContent = spoken = text
    })
  }
}
