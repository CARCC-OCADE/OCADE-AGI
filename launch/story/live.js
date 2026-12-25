// Three small programs that really run in the visitor's browser, one for each horizon: one learns a rule from examples, one
// searches for the best route, one finds a law of physics in noisy measurements. They stand for the idea, not for OCADE.
// Each works in slices of a millisecond or two and only while it is on the screen, so the page never waits for them.
const SLICE = 1.6
const pick = list => list[Math.floor(Math.random() * list.length)]
const noise = size => (Math.random() + Math.random() - 1) * size

// ---------- AGI: two examples of a hidden rule, then a grid it has not seen ----------
const N = 5
const at = (g, x, y) => g[y * N + x]
const make = f => Array.from({ length: N * N }, (_, i) => f(i % N, Math.floor(i / N)))
const moves = {
  'turn right': g => make((x, y) => at(g, y, N - 1 - x)),
  'turn left': g => make((x, y) => at(g, N - 1 - y, x)),
  'mirror': g => make((x, y) => at(g, N - 1 - x, y)),
  'flip': g => make((x, y) => at(g, x, N - 1 - y)),
  'slide down': g => make((x, y) => at(g, x, (y + N - 1) % N)),
  'slide right': g => make((x, y) => at(g, (x + N - 1) % N, y)),
  'swap colours': g => g.map(c => (c ? 3 - c : 0)),
  'invert': g => g.map(c => (c ? 0 : 1)),
  'outline': g => make((x, y) => (at(g, x, y) ? at(g, x, y) : [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => at(g, x + a, y + b) && x + a >= 0 && x + a < N) ? 2 : 0))
}
const names = Object.keys(moves)
const ideas = names.map(a => [a]).concat(names.flatMap(a => names.map(b => [a, b])))
const apply = (rule, g) => rule.reduce((v, name) => moves[name](v), g)
const same = (a, b) => a.every((c, i) => c === b[i])
const scatter = () => make((x, y) => (Math.random() < 0.34 ? 1 + Math.floor(Math.random() * 2) : 0))
function learner() {
  let secret, examples, unseen, order, tried, rule, wait
  const start = () => {
    secret = [pick(names), pick(names)]
    examples = Array.from({ length: 2 }, scatter).map(g => [g, apply(secret, g)])
    unseen = scatter()
    order = ideas.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1])
    tried = 0
    rule = null
    wait = 0
  }
  start()
  return {
    step(now, beat) {
      if (rule) return void (now > wait && start())
      if (!beat) return
      const idea = order[tried++]
      if (!idea) return start()
      if (examples.every(([a, b]) => same(apply(idea, a), b))) {
        rule = idea
        wait = now + 3200
      }
    },
    line: () => (rule ? 3 : tried % 2 ? 2 : 1),
    said: () => (rule ? `Rule found after ${tried} ideas: ${rule.join(', then ')}` : `Idea ${tried + 1}: ${order[tried]?.join(', then ') ?? ''}`),
    draw(g, w, h, ink) {
      const cell = Math.min(w / 23.5, h / 12.4)
      const x0 = (w - cell * 22.4) / 2, y0 = (h - cell * 11.6) / 2
      const grid = (cells, x, y, tone = 1) => {
        for (let i = 0; i < N * N; i++) {
          g.fillStyle = cells ? [ink.dim, ink.main, ink.second][cells[i]] : ink.dim
          g.globalAlpha = cells && cells[i] ? tone : 0.55
          g.fillRect(x + (i % N) * cell, y + Math.floor(i / N) * cell, cell * 0.86, cell * 0.86)
        }
        g.globalAlpha = 1
      }
      const arrow = (x, y) => {
        g.fillStyle = ink.text
        g.font = `${cell * 1.1}px ui-monospace, monospace`
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText('→', x, y)
      }
      examples.forEach(([a, b], i) => {
        grid(a, x0 + i * cell * 11.6, y0)
        grid(b, x0 + i * cell * 11.6 + cell * 5.85, y0)
      })
      arrow(x0 + cell * 5.4, y0 + cell * 2.45)
      arrow(x0 + cell * 17, y0 + cell * 2.45)
      const mid = x0 + cell * 5.8, low = y0 + cell * 6.5
      grid(unseen, mid, low)
      arrow(mid + cell * 5.4, low + cell * 2.45)
      grid(rule ? apply(rule, unseen) : order[tried] ? apply(order[tried], unseen) : null, mid + cell * 5.85, low, rule ? 1 : 0.35)
      if (rule) {
        g.strokeStyle = ink.main
        g.lineWidth = 1.5
        g.strokeRect(mid + cell * 5.85 - 5, low - 5, cell * 4.86 + 10, cell * 4.86 + 10)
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
      if (heat < 0.0006) return void (wait ? now > wait && start() : (wait = now + 3000))
      const until = performance.now() + SLICE
      while (performance.now() < until && heat >= 0.0006)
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
    line: () => (wait ? 5 : 2 + (Math.floor(performance.now() / 160) % 3)),
    said: () => `${steps.toLocaleString('en-US')} changes tried, route ${Math.max(0, (1 - bestLength / first) * 100).toFixed(1)}% shorter than the first idea`,
    draw(g, w, h, ink) {
      const scale = Math.min((w - 40) / 1.9, h - 36), x0 = (w - scale * 1.9) / 2, y0 = (h - scale) / 2
      const path = (r, colour, width, alpha) => {
        g.beginPath()
        r.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](x0 + places[p][0] * scale, y0 + places[p][1] * scale))
        g.closePath()
        g.strokeStyle = colour
        g.lineWidth = width
        g.globalAlpha = alpha
        g.stroke()
        g.globalAlpha = 1
      }
      if (!wait) path(route, ink.second, 1, 0.4)
      path(best, ink.main, 1.8, 1)
      g.fillStyle = ink.text
      for (const [x, y] of places) g.fillRect(x0 + x * scale - 1.8, y0 + y * scale - 1.8, 3.6, 3.6)
    }
  }
}

// ---------- AGSI: a law in noisy measurements ----------
// Real laws, in the units named: the program sees only the numbers.
const nature = [
  { x: 'length in metres', y: 'swing in seconds', from: 0.2, to: 3, law: x => 2.006 * Math.sqrt(x), name: 'the pendulum' },
  { x: 'distance from the Sun', y: 'year of the planet', from: 0.4, to: 9.6, law: x => x ** 1.5, name: 'Kepler’s third law' },
  { x: 'seconds', y: 'metres fallen', from: 0.3, to: 3, law: x => 4.903 * x * x, name: 'free fall' }
]
const forms = [
  ['a·x', x => x], ['a·x²', x => x * x], ['a·√x', x => Math.sqrt(x)], ['a·x³', x => x ** 3], ['a·x^1.5', x => x ** 1.5], ['a/x', x => 1 / x],
  ['a·ln(1+x)', x => Math.log(1 + x)], ['a·eˣ', x => Math.exp(x)], ['a·sin x', x => Math.sin(x)], ['a·x^2.5', x => x ** 2.5], ['a·x^0.33', x => Math.cbrt(x)], ['a/x²', x => 1 / (x * x)]
]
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
    line: () => (wait ? 5 : best === trial ? 3 : 2),
    said: () => (wait ? `y = ${best.name.replace('a', best.a.toFixed(2))}. This is ${world.name}. New measurements: ${(100 - off(best.law, fresh) * 100).toFixed(1)}% match`
      : trial ? `Trying y = ${trial.name}: ${Math.min(99, trial.error * 100).toFixed(1)}% off` : 'Measuring'),
    draw(g, w, h, ink) {
      const x0 = 46, y0 = h - 34, wide = w - 70, high = h - 58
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
      g.font = '11px ui-monospace, monospace'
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
      dots(seen, ink.text, 3)
      if (fresh) dots(fresh, ink.second, 3.6)
    }
  }
}

const programs = { agi: learner, asi: searcher, agsi: discoverer }

/** Starts the programs of the page; `ticker` is GSAP's, so they share the frame with everything else. */
export function mountLive(ticker) {
  for (const figure of document.querySelectorAll('[data-live]')) {
    const screen = figure.querySelector('.screen')
    const said = figure.querySelector('.said')
    const lines = [...figure.querySelectorAll('.source span')]
    const canvas = document.createElement('canvas')
    screen.append(canvas)
    const g = canvas.getContext('2d')
    const style = getComputedStyle(figure)
    const ink = Object.fromEntries(['main', 'second', 'dim', 'text'].map(k => [k, style.getPropertyValue('--live-' + k).trim()]))
    let program, visible = false, w = 0, h = 0, drawn = 0, lit = -1, spoken = ''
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
      program ??= programs[figure.dataset.live]()
      const now = performance.now()
      const beat = now - drawn > 66 // fifteen pictures a second show every step
      program.step(now, beat)
      if (!beat) return
      drawn = now
      g.clearRect(0, 0, w, h)
      program.draw(g, w, h, ink)
      const line = program.line(), text = program.said()
      if (line !== lit) {
        lines[lit]?.classList.remove('on')
        lines[(lit = line)]?.classList.add('on')
      }
      if (text !== spoken) said.textContent = spoken = text
    })
  }
}
