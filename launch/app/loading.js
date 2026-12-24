// The one way OCADE waits. Under a tenth of a second nothing shows; then the shape of what comes, built from the same
// classes as the real thing, so nothing moves when it arrives; after a second one line says what is happening; after ten,
// or when it fails, a sentence and a button that tries again. What was seen before shows at once and is refreshed behind.

const make = (tag, className = '', ...kids) => {
  const node = document.createElement(tag)
  node.className = className
  node.append(...kids)
  return node
}
/** A line of text that is not here yet: as tall as the real line, `width` percent as wide. */
const text = (tag, width) => {
  const node = make(tag, 'sk-text', '\u00a0')
  node.style.setProperty('--w', width + '%')
  return node
}
const times = (n, one) => Array.from({ length: n }, (_, i) => one(i))
const row = i => make('div', '', make('span', 'sk-icon'), make('div', 'grow', text('span', [34, 26, 42][i % 3]), text('small', [58, 66, 48][i % 3])))
const block = (className, ...kids) => make('div', className, ...kids)
/** The shapes. `n` is how many entries there were last time. */
const SHAPES = {
  rows: n => (n ? make('div', 'rows', ...times(n, row)) : make('div', 'empty-state', text('strong', 100), text('p', 100))),
  links: n => (n ? SHAPES.rows(n) : text('p', 40)),
  maybe: n => (n ? SHAPES.rows(n) : make('div')),
  // The plan card at the foot of the side bar.
  meter: () => make('div', 'sk-meter', make('div', 'meter-head', text('strong', 60), text('small', 60)), ...times(2, () => make('div', 'meter-row', text('span', 60), text('small', 60), block('meter-bar')))),
  lines: n => make('div', 'stack', ...times(n || 3, i => text('span', [92, 78, 54][i % 3]))),
  tiles: n => make('div', 'cards', ...times(n || 1, () => make('div', 'tile', make('div', 'thumb'), make('div', 'tile-meta', text('strong', 70), text('small', 90))))),
  split: n => make('div', 'split', make('div', 'split-list', ...times(n || 2, i => make('div', 'split-item', text('span', [60, 45, 70][i % 3]), text('small', 50)))),
    make('div', 'split-detail', text('h2', 40), text('p', 70))),
  stats: () => make('div', 'sk-stack', make('div', 'stats', ...times(7, () => make('div', 'stat', text('small', 60), text('strong', 40)))), make('div', 'charts', ...times(5, () => make('section', 'owner-card sk-chart', text('h3', 40), text('p', 60))))),
  form: () => make('div', 'rows', row(0), make('div', 'stack', ...times(5, () => make('div', 'sk-field', text('span', 24), block('sk-input'))))),
  // Whole studios: only their large parts, where they will be.
  code: () => make('div', 'sk-code', block(''), block(''), block(''), block('')),
  studio: () => make('div', 'sk-studio', block('sk-bar'), block('sk-bar tall'), make('div', 'sk-cols', block(''), block(''), block(''))),
  business: () => make('div', 'sk-business', text('span', 24), text('h2', 12), ...times(3, i => make('div', '', text('h3', 14), make('div', 'office-templates', ...times([4, 5, 3][i], () => block('office-template')))))),
  study: () => make('div', 'study', make('div', 'sk-stack', block('sk-input'), text('span', 70)), make('div', 'sk-stack', block('sk-input'), block('sk-input tall')), make('div', 'sk-stack', text('span', 40), text('span', 80))),
  create: () => make('div', 'sk-stack', block('sk-input'), block('sk-video'), block('sk-input'), block('sk-input tall')),
  page: () => make('div', 'owner', make('div', 'sk-stack', text('h2', 24), text('p', 36)), block('sk-bar'))
}
/** The shape alone, for a place that ends its own wait. */
export function shape(kind, n) {
  const node = make('div', 'skeleton', SHAPES[kind](n))
  node.ariaHidden = 'true'
  return node
}
const SIZES = 'ocade.sizes'
const sizes = () => { try { return JSON.parse(localStorage.getItem(SIZES)) || {} } catch { return {} } }
/** How many entries a place had, and how tall it was at this window width: its next shape is exactly that. */
const remember = (key, seen) => { try { localStorage.setItem(SIZES, JSON.stringify({ ...sizes(), [key]: seen })) } catch { /* full or blocked: the next shape has its usual size */ } }

const last = new Map() // what each place showed, until the page is closed
/** Forgets what was shown: another person signs in, or everything was removed. */
export const forgetLoaded = () => last.clear()
/** A Supabase answer, or its error thrown. */
export const answer = query => query.then(({ data, error }) => { if (error) throw error; return data })

function trouble(slow, again) {
  const button = make('button', 'btn small primary')
  button.type = 'button'
  button.textContent = 'Try again'
  button.onclick = again
  const node = make('div', 'empty-state', make('strong'), make('p'), button)
  node.role = 'status'
  node.firstChild.textContent = slow ? 'This is taking longer than usual' : 'This did not load'
  node.children[1].textContent = navigator.onLine ? 'Check your connection, then try again.' : 'You are offline. Connect to the internet, then try again.'
  return node
}
/** Shows the shape in `box`, and what is happening after a second. Returns what ends the wait. */
function wait(box, kind, n, what, limit, late, tall) {
  const say = make('p', 'sk-say')
  say.role = 'status'
  const place = make('div', 'sk-wait' + (tall ? ' known' : ''), shape(kind, n), say)
  if (tall) place.style.height = tall + 'px'
  box.replaceChildren(place)
  box.ariaBusy = 'true'
  const timers = [setTimeout(() => { if (box.offsetHeight) say.textContent = what }, 1000), limit && setTimeout(late, limit)]
  return () => { timers.forEach(clearTimeout); box.ariaBusy = null }
}
/**
 * Fills `box` with what `get()` brings. `draw(data, again)` returns the nodes; `again()` reads anew without a shape, for
 * after a change. `key` names the place: its last content shows at once (unless `keep` is off), and its last length sizes
 * the shape.
 */
export function load(box, { key, what, kind = 'rows', n = 1, size, get, draw, limit = 10_000, error, keep = true }) {
  box.classList.add('sk-box')
  let turn = 0
  let shown // the text of what is on the page now
  let changed = false // the person changed something here: draw even over the field they used
  const paint = data => {
    const next = JSON.stringify(data) ?? ''
    if (next === shown && !changed) return
    // Never under someone's hands: a field being filled in stays as it is until the place is opened again.
    if (!changed && shown !== undefined && box.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.value) return
    shown = next
    changed = false
    box.replaceChildren(...[draw(data, again)].flat())
    if (key) requestAnimationFrame(() => { if (box.offsetHeight) remember(key, { n: size?.(data), h: box.offsetHeight, w: innerWidth }) })
  }
  const read = async retry => {
    const mine = ++turn
    let end = () => {}
    const stop = (slow, e) => {
      end()
      const node = error && !slow ? error(e, () => read(true)) : trouble(slow, () => read(true))
      box.replaceChildren(node)
      if (retry) node.querySelector('button')?.focus()
    }
    if (shown === undefined) {
      const seen = sizes()[key] || {}
      end = wait(box, kind, Math.min(seen.n ?? n, 8), what, limit, () => mine === turn && stop(true), seen.w === innerWidth && (seen.n ?? n) <= 8 ? seen.h : 0)
    }
    if (retry) { box.tabIndex = -1; box.focus({ preventScroll: true }) }
    try {
      const data = await get()
      if (mine !== turn) return
      end()
      if (key && keep) last.set(key, data)
      paint(data)
    } catch (e) {
      if (mine !== turn || !box.isConnected) return
      if (shown === undefined) stop(false, e)
      else document.dispatchEvent(new CustomEvent('ocade:stale')) // app.js says that this is the earlier content
    }
  }
  const again = () => { changed = true; return read() }
  if (key && last.has(key)) paint(last.get(key))
  return read()
}

/** Opens a studio: its code comes when it is first wanted. `open` draws into `page`; `here` is false once the person left. */
export async function openPart(page, { kind, what, get, open, here }) {
  const host = make('div', 'sk-host')
  page.replaceChildren(host)
  let drawing = false
  const stop = (slow, again) => { end(); if (here()) host.replaceChildren(trouble(slow, again)) }
  const retry = () => (drawing ? location.reload() : openPart(page, { kind, what, open, here, get: () => get().catch(e => {
    // A newer release has other files, and some browsers keep a failed file: then the page itself starts afresh.
    if (navigator.onLine) location.reload()
    throw e
  }) }))
  const end = wait(host, kind, 0, what, 10_000, () => stop(true, retry))
  // The shape leaves when the studio puts its first piece on the page.
  const watch = new MutationObserver(() => { if (page.childElementCount > 1 || !host.isConnected) { watch.disconnect(); end(); host.remove() } })
  watch.observe(page, { childList: true })
  try {
    const draw = await get()
    if (!host.isConnected || !here()) return
    drawing = true
    await open(draw)
  } catch (e) {
    if (!host.isConnected) throw e // the studio was already there: a fault of its own, not of loading
    stop(false, retry)
  }
}

/** Runs `work` while the pressed button shows a ring in place of its label, at the same size. */
export async function busy(button, work) {
  const had = document.activeElement === button
  button.disabled = true
  button.ariaBusy = 'true'
  try {
    return await work()
  } finally {
    button.disabled = false
    button.ariaBusy = null
    if (had && button.isConnected && document.activeElement === document.body) button.focus({ preventScroll: true })
  }
}
