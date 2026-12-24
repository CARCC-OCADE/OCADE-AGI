// OCADE Board: an endless whiteboard, loaded only when it is opened (/app-board.js, through board-open.js). This file is the
// page: the list of boards, the tools, what fingers, mouse, pen and keyboard do, undo and saving. How things look and are
// measured is in board-core.js, drawing in board-view.js, files and exports in board-io.js.
import { icon } from './icons.js'
import { files } from './store.js'
import { slug } from './docs.js'
import { COLORS, LINKS, PAPER, SHAPES, THEMES, bounds, centre, corners, describe, hits, inOrder, look, meets, penThing, route, shapePath, sizeText, snap, strokePath, toLocal, turn, uid, union } from './board-core.js'
import { createView, paint, pictureLoaded, toCanvas } from './board-view.js'
import { blank, clearUnsaved, createBoard, keepUnsaved, listBoards, merge, onTabs, openBoard, removeBoard, renameBoard, syncBoard, tellTabs, toPdf, toSvg } from './board-io.js'
import { cleaned, joined, onBoard } from './board-tidy.js'
import { boardActions } from './board-actions.js'
import { READY } from './board-ready.js'
import { counted, words } from './board-words.js'
import { turnDialog } from './board-turn.js'
import css from './board.css'

const G = {
  select: 'M5 3l14 8-6 2-3 6z', pen: 'M4 20c3-8 6-13 9-13s2 5 0 7 1 4 7-1', eraser: 'M9 19 4 14 14 4l6 6-9 9zM9 9l6 6M8 19h12', note: 'M4 4h16v10l-6 6H4zM14 20v-6h6',
  shape: 'M3 9h10v11H3zM16 3a5 5 0 1 1-2 9.6', link: 'M4 5h5v5H4zM15 14h5v5h-5zM9 7.500h4a2 2 0 0 1 2 2V12', text: 'M5 6V4h14v2M12 4v16M9 20h6', section: 'M7 3v18M17 3v18M3 7h18M3 17h18',
  undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6', minus: 'M5 12h14', align: 'M4 3v18M8 6h12v4H8zM8 14h7v4H8z', group: 'M4 4h10v10H4zM10 14v6h10V10h-6',
  fill: 'M5 5h14v14H5zM5 14 14 5M8 19 19 8', width: 'M4 6h16M4 12h16M4 18h16', tidy: 'M3 12h9v8H3zM16 3l1.500 4L21 8.500 17.500 10 16 14l-1.500-4L11 8.500 14.500 7z', size: 'M3 19 9 5l6 14M5 14h8M17 19v-7M14 12h6', marker: 'M4 20h16M7 16l8-12 4 3-8 11H7z', curve: 'M4 18C14 18 10 6 20 6', heads: 'M4 12h15M14 7l5 5-5 5'
}
const NS = 'http://www.w3.org/2000/svg'
const glyph = (name, size = 20) => {
  if (!G[name]) return icon(name, size)
  const svg = icon('more', size)
  svg.firstChild.setAttribute('d', G[name])
  return svg
}
// Seven tools stand in the bar; `more` ones are behind the plus button, `wide` ones too on a phone.
const TOOLS = [['select', 'Select', 'V'], ['pen', 'Pen', 'P'], ['note', 'Sticky note', 'N'], ['shape', 'Shape', 'S'], ['link', 'Connector', 'L'], ['text', 'Text', 'T'], ['image', 'Picture', 'I', 'wide'],
  ['section', 'Section', 'F', 'more'], ['eraser', 'Eraser', 'E', 'more'], ['hand', 'Move the board', 'H', 'more']]
const FILLS = { none: 'No fill', soft: 'Light fill', solid: 'Full colour' }
const WIDTHS = { 2: 'Thin', 4: 'Medium', 8: 'Thick', 16: 'Extra thick' }
const SIZES = { 14: 'Small', 18: 'Medium', 28: 'Large', 48: 'Extra large', 80: 'Huge' }
const ENDS = { end: 'Arrow at the end', both: 'Arrows at both ends', none: 'No arrows' }
const HAS = { c: ['pen', 'shape', 'note', 'text', 'section', 'link'], f: ['shape'], sw: ['pen', 'shape', 'link'], s: ['shape', 'note', 'text', 'link'], k: [] }
const WRITES = ['shape', 'note', 'text', 'section', 'link']
const SOLID = ['shape', 'note', 'text', 'image', 'section']
const KEYS = [['Tools', 'V H P E N S L T F I'], ['Add at the middle of the screen, with a tool chosen', 'Enter'], ['Select the next or previous item', 'Tab · Shift Tab'], ['Write in the selected item', 'Enter'],
  ['Move the selected items, or the board', '← ↑ → ↓'], ['Move in larger steps', 'Shift ←'], ['Make larger or smaller', 'Alt →'], ['Turn', '< >'], ['Add a connected copy beside it', 'Ctrl →'], ['Connect the selected items', 'C'], ['Turn a drawing into a clean shape', 'K'],
  ['Group and ungroup', 'Ctrl G · Ctrl Shift G'], ['Duplicate', 'Ctrl D'], ['To the front or back', '] ['], ['Undo and redo', 'Ctrl Z · Ctrl Shift Z'], ['Zoom', '+ −'], ['Show everything', '1'], ['Full size', '0'], ['Search the items', 'Ctrl F'], ['Move the board while held', 'Space']]
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
/** Cuts a text into parts of at most `max` characters, at the end of a line or word where there is one. */
function pieces(text, max) {
  const out = []
  while (text.length > max) {
    const near = text.slice(0, max), at = [near.lastIndexOf('\n'), near.lastIndexOf(' ')].find(i => i > max / 2) ?? max - (/[\uD800-\uDBFF]$/.test(near) ? 1 : 0)
    out.push(text.slice(0, at))
    text = text.slice(at).replace(/^\s/, '')
  }
  return [...out, text]
}
const calm = () => { const m = document.documentElement.dataset.motion; return m === 'reduce' || (m !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches) }
const themeNow = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

let clip = null // copied things, shared by all boards
let active = null // the open board: it survives a redraw of the page (going offline redraws it)
const styles = { pen: { c: 'ink', sw: 4, hl: false }, shape: { k: 'round', c: 'ink', f: 'soft', sw: 2, s: 18 }, note: { c: 'amber', s: 18 }, link: { k: 'curve', c: 'ink', sw: 2, ends: 'end' }, text: { c: 'ink', s: 28 }, section: { c: 'grey', s: 18 } }

/** For OCADE's assistant: see board-actions.js. */
export const actions = boardActions(id => (active?.id === id ? { ...active.node.board, name: active.name } : null))

export async function boardPage(root, ctx, office) {
  const { id } = ctx.state.route, account = ctx.state.account.id
  if (!document.getElementById('board-css')) document.head.append(ctx.el('style', { id: 'board-css', textContent: css }))
  if (active && (active.id !== id || active.account !== account)) active.close()
  if (active) return void root.append(active.node)
  if (!id) return home(root, ctx, account)
  const here = ctx.state.route
  let opened = null
  try { opened = await openBoard(id, account) } catch (e) { ctx.say(e.message) }
  if (ctx.state.route !== here) return
  if (!opened) {
    return root.append(ctx.el('div', { className: 'page-in b-home' }, ctx.el('div', { className: 'empty-state' }, ctx.el('strong', { textContent: 'This board is not on this device' }),
      ctx.el('p', { textContent: 'Boards stay in the browser where they were made. It may also have been deleted.' }), ctx.el('a', { className: 'btn primary', href: '#/board', textContent: 'See your boards' }))))
  }
  active = editor(root, ctx, office, account, opened.record, opened.data)
  if (opened.missing) ctx.say('The page closed before a new picture was saved. Add it again.')
}
addEventListener('hashchange', () => queueMicrotask(() => { if (active && !active.node.isConnected) active.close() }))

// ---------- the list of boards ----------
async function home(root, ctx, account) {
  const { el } = ctx, here = ctx.state.route
  const make = async (name, data) => {
    try { ctx.go('#/board/' + (await createBoard(account, name, data)).id) } catch { ctx.say('The board could not be saved. This browser may be out of space, or blocks storage in private windows.') }
  }
  const page = el('div', { className: 'page-in b-home' })
  /** Draws a small picture of a board into `canvas`. */
  const small = async (canvas, objects) => {
    if (!objects.length) return
    const cv = await toCanvas(objects, new Map(objects.map(o => [o.id, o])), { max: 520, theme: themeNow(), clear: true })
    canvas.width = cv.width; canvas.height = cv.height
    canvas.getContext('2d').drawImage(cv, 0, 0)
  }
  const picture = () => el('canvas', { className: 'b-thumb', width: 1, height: 1, ariaHidden: 'true' })
  const narrow = innerWidth < 700
  const ready = el('div', { className: 'b-cards b-ready' }, ...Object.values(READY).map(t => {
    const thumb = picture()
    small(thumb, t.make(narrow))
    return el('button', { type: 'button', className: 'b-card', onclick: () => make(t.name, { ...blank(), objects: t.make(narrow) }) }, thumb, el('strong', { textContent: t.name }))
  }))
  const draw = async () => {
    let boards
    try { boards = await listBoards(account) } catch {
      return page.replaceChildren(el('div', { className: 'empty-state' }, el('strong', { textContent: 'Boards could not be opened' }), el('p', { textContent: 'This browser blocked local storage. Private windows often do this.' }),
        el('button', { type: 'button', className: 'btn', textContent: 'Try again', onclick: draw })))
    }
    if (ctx.state.route !== here) return
    const fresh = el('button', { type: 'button', className: 'btn primary', onclick: () => make('Board ' + (boards.length + 1)) }, icon('plus', 18), 'New board')
    page.replaceChildren(el('div', { className: 'page-head' }, el('p', { className: 'muted', textContent: 'Draw, plan and think on an endless board. Boards are saved on this device and work without internet.' }), boards.length ? fresh : ''),
      ...(boards.length ? [el('ul', { className: 'b-cards', ariaLabel: 'Your boards' }, ...boards.map(card)), el('h2', { textContent: 'Start with a ready board' })]
        : [el('div', { className: 'empty-state b-first' }, el('strong', { textContent: 'Put your first idea on a board' }), el('p', { textContent: 'Write notes, draw, and join them with arrows. When you are done, OCADE turns the board into a document, slides or tasks.' }), fresh), el('h2', { textContent: 'Or start with a ready board' })]),
      ready)
  }
  const card = f => {
    const thumb = picture()
    const seen = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      seen.disconnect()
      try {
        await small(thumb, JSON.parse(await f.blob.text()).objects)
      } catch { /* a damaged board keeps an empty picture and says so when it is opened */ }
    })
    seen.observe(thumb)
    return el('li', { className: 'b-card' }, el('a', { href: '#/board/' + f.id }, thumb, el('strong', { className: 'file-name', textContent: f.name }), el('small', { className: 'muted', textContent: new Date(f.updated || f.added).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) })),
      ctx.iconButton('more', 'Options for ' + f.name, e => ctx.openMenu(e.currentTarget, [
        { text: 'Rename', icon: 'edit', run: async () => { const name = await ctx.ask({ title: 'Rename board', input: 'Name', value: f.name, ok: 'Save' }); if (name) { await renameBoard(f.id, name); draw() } } },
        { text: 'Duplicate', icon: 'copy', run: async () => { await createBoard(account, (f.name + ' (copy)').slice(0, 120), JSON.parse(await f.blob.text())); draw() } },
        '-', { text: 'Delete', icon: 'trash', danger: true, run: async () => {
          if (!(await ctx.ask({ title: 'Delete this board?', text: `“${f.name}” is removed from this device. This cannot be undone.`, ok: 'Delete', danger: true }))) return
          await removeBoard(f.id)
          ctx.say('Board deleted')
          draw()
        } }]), { ariaHasPopup: 'menu' }))
  }
  root.append(page)
  await draw()
}

// ---------- one open board ----------
function editor(root, ctx, office, account, record, data) {
  const { el, say } = ctx, id = record.id
  const S = { objects: [], map: new Map(), hidden: new Set(), live: null, liveMap: null, move: null, cam: data.cam || { x: -200, y: -200, z: 1 }, theme: themeNow(), sel: new Set() }
  const none = S.hidden
  let tool = 'select', gesture = null, editing = null, marquee = null, guides = [], over = null, space = false, penSeen = false, name = record.name
  const past = [], future = []

  // ---------- things and undo ----------
  const setObjects = list => { S.objects = list; S.map = new Map(list.map(o => [o.id, o])) }
  setObjects(data.objects)
  const seen = o => S.live?.get(o.id) || o
  const lookup = { get: i => S.live?.get(i) || S.map.get(i) }
  S.liveMap = lookup
  /** Every change goes through here: one undo step, a save and a redraw. `merge` adds it to the step before. */
  function commit(label, list, { sel, merge } = {}) {
    abort() // a button or key pressed during a drag: the drag ends first
    drop()
    if (list !== S.objects) {
      if (!merge) { past.push({ list: S.objects, label }); if (past.length > 300) past.shift() }
      future.length = 0
      setObjects(list)
      save(list.some(o => o.src && !data.objects.includes(o)))
    }
    if (sel) S.sel = new Set(sel)
    refresh()
  }
  const change = (label, ids, fn, opt) => commit(label, S.objects.map(o => (ids.has(o.id) ? fn(o) : o)), opt)
  /** Sections lie under everything else, so what is put on them stays visible. */
  const added = list => [...list.filter(o => o.type === 'section'), ...S.objects, ...list.filter(o => o.type !== 'section')]
  function step(from, to, word) {
    abort()
    finish()
    const s = from.pop()
    if (!s) return tell(words('Nothing to ' + word.toLowerCase()))
    to.push({ list: S.objects, label: s.label })
    drop()
    setObjects(s.list)
    S.sel = new Set([...S.sel].filter(i => S.map.has(i)))
    save()
    refresh()
    tell(words(word + ': {0}', words(s.label.startsWith('Add ') && s.label !== 'Add connected item' ? 'Add' : s.label)))
  }
  const undo = () => step(past, future, 'Undo'), redo = () => step(future, past, 'Redo')

  /** Starts showing changed versions of things without storing them; connectors that hang on them follow. */
  function lift(ids) {
    const all = new Set(ids)
    for (const o of S.objects) if (o.type === 'link' && (all.has(o.a.id) || all.has(o.b.id))) all.add(o.id)
    S.hidden = all
    S.live = new Map([...all].map(i => [i, S.map.get(i)]))
  }
  function drop() { S.live = S.move = null; S.hidden = none; guides = []; marquee = null }

  // ---------- saving ----------
  // `base` is the board as this tab last read or wrote it, `rev` the name of that version. What another tab stored since then
  // is joined with what was done here, so neither overwrites the other.
  let timer, dirty = false, busy = 0, chain = Promise.resolve(), base = S.objects, rev = record.rev, coming, behind = false, gone = false
  const now = () => ({ v: 1, objects: S.objects, cam: S.cam })
  const state = el('small', { className: 'b-saved muted', textContent: 'Saved on this device' })
  function save(atOnce) {
    if (gone) return
    dirty = true
    state.textContent = 'Saving…'
    clearTimeout(timer)
    timer = setTimeout(flush, atOnce ? 0 : 200)
  }
  function flush() {
    clearTimeout(timer)
    if (gone || !(dirty || behind)) return chain
    const next = dirty ? (coming = uid()) : ''
    dirty = behind = false
    busy++
    return (chain = chain.then(async () => {
      const mine = S.objects, got = gone ? null : await syncBoard(id, { base, rev, mine, next, cam: S.cam })
      busy--
      if (!got) return lost()
      if (got.list !== mine && (gesture || editing)) { base = mine; rev = null; behind = true } // joined once the hand is free
      else {
        base = got.list; rev = got.rev
        if (got.list !== mine) {
          const join = list => merge(mine, list, got.list)
          for (const s of [...past, ...future]) s.list = join(s.list) // undo takes back only what was done here
          setObjects(join(S.objects))
          S.sel = new Set([...S.sel].filter(i => S.map.has(i)))
          refresh()
        }
      }
      if (next) tellTabs(id)
      if (dirty || busy) return
      clearUnsaved(account, id)
      state.textContent = 'Saved on this device'
    }).catch(e => {
      busy--
      dirty = true
      state.textContent = 'Not saved'
      say(e?.name === 'QuotaExceededError' ? 'This browser is out of space, so the board is not saved. Delete old files, then try again.' : 'The board could not be saved.', { label: 'Try again', run: flush })
    }))
  }
  /** The board was deleted elsewhere: it stays on screen, and one press keeps it. */
  function lost() {
    if (gone) return
    gone = true
    dirty = false
    clearTimeout(timer)
    clearUnsaved(account, id)
    state.replaceChildren('Deleted in another tab. ', el('button', { type: 'button', className: 'link-btn', textContent: 'Keep this board', onclick: async () => {
      finish()
      try { ctx.go('#/board/' + (await createBoard(account, name, now())).id) } catch { say('The board could not be saved. This browser may be out of space, or blocks storage in private windows.') }
    } }))
  }
  const checkOthers = () => { behind = true; settle() }
  const settle = () => { if (behind && !gesture && !editing) flush() }
  const leaving = () => {
    finish()
    flush()
    if (busy && !gone) keepUnsaved(account, id, now(), { rev, next: coming, stored: new Set(base.filter(o => o.src).map(o => o.id)) })
  }
  const seenOrHidden = () => (document.visibilityState === 'hidden' ? leaving() : checkOthers())
  const deaf = onTabs(other => { if (other === id) checkOthers() })

  // ---------- page parts ----------
  const canvas = el('canvas', { className: 'b-canvas', tabIndex: 0, role: 'application' })
  canvas.setAttribute('aria-describedby', 'b-help')
  const live = el('p', { className: 'sr', ariaLive: 'polite' })
  const tell = text => { live.textContent = live.textContent === text ? text + '\u00a0' : text }
  const field = el('textarea', { className: 'b-edit', ariaLabel: 'Text of the item', hidden: true, spellcheck: true })
  const button = (g, label, run, extra = {}) => { const b = el('button', { type: 'button', className: 'icon-btn', title: label, ariaLabel: label.replace(/ \([^()]*\)$/, ''), onclick: run, ...extra }, glyph(g)); return b }
  const undoB = button('undo', 'Undo (Ctrl+Z)', undo), redoB = button('redo', 'Redo (Ctrl+Shift+Z)', redo)
  const zoomB = el('button', { type: 'button', className: 'b-zoom', title: 'Full size (0)', onclick: () => zoomTo(1) })
  const nameB = el('button', { type: 'button', className: 'b-name file-name', title: 'Rename', textContent: name, onclick: async () => {
    const next = await ctx.ask({ title: 'Rename board', input: 'Name', value: name, ok: 'Save' })
    if (next) { name = next; nameB.textContent = name; nameB.ariaLabel = `Rename board ${name}`; await flush(); await renameBoard(id, name); label() }
  } })
  nameB.ariaLabel = `Rename board ${name}`
  const moreB = button('more', 'Board menu', () => boardMenu(moreB), { ariaHasPopup: 'menu' })
  const turnB = el('button', { type: 'button', className: 'btn primary b-turn-btn', textContent: 'Turn into…', title: 'Make a document, slides, tasks or a job for OCADE Control', onclick: () => {
    finish()
    const list = S.sel.size ? S.objects.filter(o => movers(S.sel).has(o.id) || (o.type === 'link' && S.sel.has(o.a.id) && S.sel.has(o.b.id))) : S.objects
    turnDialog(ctx, office, { name, objects: list, map: new Map(list.map(o => [o.id, o])), back: '#/board/' + id })
  } })
  const corner = el('div', { className: 'b-actions b-float' }, turnB, moreB)
  const toolB = Object.fromEntries(TOOLS.map(([t, label, key, wide]) => [t, button(t, `${label} (${key})`, () => (t === 'image' ? pick.click() : setTool(t)), { className: 'icon-btn' + (wide ? ' b-wide' : '') })]))
  const plusB = button('plus', 'More tools', () => ctx.openMenu(plusB, [{ text: 'Picture', icon: 'image', run: () => pick.click() }, { text: 'Section', icon: 'grid', run: () => setTool('section') }, { text: 'Eraser', icon: 'eraser', run: () => setTool('eraser') },
    { text: 'Move the board', icon: 'hand', run: () => setTool('hand') }, '-', { text: 'Paste', icon: 'copy', disabled: !clip, run: () => paste() }]), { ariaHasPopup: 'menu' })
  const bar = el('div', { className: 'b-tools b-float', role: 'toolbar', ariaLabel: 'Tools' }, ...TOOLS.filter(x => x[3] !== 'more').map(([t]) => toolB[t]), plusB)
  const props = el('div', { className: 'b-props b-float', role: 'toolbar', ariaLabel: 'Options', hidden: true })
  const hint = el('p', { className: 'b-hint muted', textContent: 'Pick a tool below, or double-click to write.' })
  const pick = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, ariaLabel: 'Add pictures', onchange: () => { pictures([...pick.files]); pick.value = '' } })
  const node = el('div', { className: 'board' }, canvas, field, hint,
    el('div', { className: 'b-title b-float' }, el('a', { className: 'icon-btn', href: '#/board', title: 'All boards', ariaLabel: 'All boards' }, icon('back', 20)), el('div', { className: 'b-names' }, nameB, state)), corner,
    el('div', { className: 'b-dock' }, props, bar),
    el('div', { className: 'b-history b-float' }, undoB, redoB),
    el('div', { className: 'b-view b-float' }, button('minus', 'Zoom out (-)', () => zoomBy(1 / 1.25), { className: 'icon-btn b-wide' }), zoomB, button('plus', 'Zoom in (+)', () => zoomBy(1.25), { className: 'icon-btn b-wide' }), button('maximize', 'Show everything (1)', () => fit())),
    pick, live, el('p', { className: 'sr', id: 'b-help', textContent: 'Press a letter to choose a tool and Enter to add. Press Enter to select an item, Tab for the next, arrow keys to move it, Escape to leave it. Press ? for all keys.' }))
  // What people write must never reach the translator.
  for (const n of [canvas, live, nameB]) n.dataset.noTranslate = ''
  root.append(node)

  function label() { canvas.ariaLabel = counted(S.objects.length, 'Board {0}, 1 item', 'Board {0}, {1} items', name) }
  const chosen = () => S.objects.filter(o => S.sel.has(o.id))
  const wide = matchMedia('(min-width: 901px) and (pointer: fine)')

  // ---------- where the person looks ----------
  function setCam(c) {
    const k = c.z * view.dpr
    S.cam = { x: Math.round(c.x * k) / k, y: Math.round(c.y * k) / k, z: c.z }
    zoomB.textContent = Math.round(c.z * 100) + '%'
    zoomB.ariaLabel = `Zoom ${Math.round(c.z * 100)}%. Go to full size`
    if (editing) placeField()
    floatProps()
    view.request()
  }
  const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight })
  const world = p => ({ x: S.cam.x + p.sx / S.cam.z, y: S.cam.y + p.sy / S.cam.z })
  const screen = p => ({ x: (p.x - S.cam.x) * S.cam.z, y: (p.y - S.cam.y) * S.cam.z })
  const middleOf = () => { const { w, h } = size(); return world({ sx: w / 2, sy: h / 2 }) }
  let glide = 0
  const halt = () => { cancelAnimationFrame(glide); glide = 0 }
  function flyTo(to) {
    halt()
    if (calm()) return setCam(to)
    const from = { ...S.cam }, t0 = performance.now(), { w, h } = size()
    const mid = c => ({ x: c.x + w / 2 / c.z, y: c.y + h / 2 / c.z }), a = mid(from), b = mid(to)
    const tick = t => {
      const p = clamp((t - t0) / 220, 0, 1), e = 1 - (1 - p) ** 3, z = p === 1 ? to.z : from.z * (to.z / from.z) ** e
      setCam({ x: a.x + (b.x - a.x) * e - w / 2 / z, y: a.y + (b.y - a.y) * e - h / 2 / z, z })
      glide = p < 1 ? requestAnimationFrame(tick) : 0
    }
    glide = requestAnimationFrame(tick)
  }
  const zoomAt = (sx, sy, z) => { z = clamp(z, 0.05, 8); const p = world({ sx, sy }); setCam({ x: p.x - sx / z, y: p.y - sy / z, z }) }
  const zoomTo = z => { const { w, h } = size(), m = middleOf(); z = clamp(z, 0.05, 8); flyTo({ x: m.x - w / 2 / z, y: m.y - h / 2 / z, z }) }
  const zoomBy = f => zoomTo(S.cam.z * f)
  function fit(list = S.objects, max = 1.5, atOnce = false) {
    const b = union(list.map(o => bounds(o, S.map)))
    if (!b) return zoomTo(1)
    const { w, h } = size(), top = 64, low = w < 900 ? 200 : 84, z = clamp(Math.min((w - 48) / (b.x2 - b.x || 1), (h - top - low) / (b.y2 - b.y || 1)), 0.05, max)
    ;(atOnce ? setCam : flyTo)({ x: (b.x + b.x2) / 2 - w / 2 / z, y: (b.y + b.y2) / 2 - (top + (h - top - low) / 2) / z, z })
  }
  /** Moves the board just enough to show a thing. */
  function reveal(o) {
    const b = bounds(o, S.map), { w, h } = size(), z = S.cam.z, a = screen(b), e = screen({ x: b.x2, y: b.y2 })
    const dx = a.x < 24 ? a.x - 24 : e.x > w - 24 ? Math.min(a.x - 24, e.x - w + 24) : 0, dy = a.y < 72 ? a.y - 72 : e.y > h - 100 ? Math.min(a.y - 72, e.y - h + 100) : 0
    if (dx || dy) flyTo({ x: S.cam.x + dx / z, y: S.cam.y + dy / z, z })
  }

  // ---------- selection ----------
  const withGroup = o => (o.g ? S.objects.filter(x => x.g === o.g).map(x => x.id) : [o.id])
  function select(ids, quiet) {
    S.sel = new Set(ids)
    refresh()
    if (quiet) return
    const list = chosen()
    if (list.length === 1) tell(words('{0}, selected', describe(list[0], S.map)))
    else if (list.length) tell(words('{0} items selected', list.length))
  }
  const top = (p, tol, test = () => true) => { for (let i = S.objects.length - 1; i >= 0; i--) { const o = S.objects[i]; if (test(o) && hits(o, p.x, p.y, tol, S.map)) return o } return null }
  /** The frame around the selection, in board points. */
  function frame() {
    const list = chosen().map(seen)
    if (!list.length || (list.length === 1 && list[0].type === 'link')) return null
    if (list.length === 1) { const o = list[0]; return { ...centre(o), w: o.w, h: o.h, r: o.r || 0, one: o } }
    const b = union(list.map(o => bounds(o, lookup)))
    return { x: (b.x + b.x2) / 2, y: (b.y + b.y2) / 2, w: b.x2 - b.x, h: b.y2 - b.y, r: 0 }
  }
  const OUT = 6 // the frame stands this many pixels outside the thing
  /** Handles of the frame on the screen: corners, the turning knob and, for one thing, four dots that start a connector. */
  function handles(f) {
    const z = S.cam.z, hw = (f.w / 2) * z + OUT, hh = (f.h / 2) * z + OUT, c = screen(f)
    const spot = (kind, x, y, extra) => { const p = turn(x, y, f.r); return { kind, x: c.x + p.x, y: c.y + p.y, ...extra } }
    const out = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([hx, hy]) => spot('size', hx * hw, hy * hh, { hx, hy }))
    out.push(spot('turn', hw + 18, -hh - 18))
    if (f.one && ['shape', 'note', 'text', 'image'].includes(f.one.type)) for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) out.push(spot('dot', nx * (hw + 20), ny * (hh + 20), { nx, ny }))
    return out
  }
  function handleAt(p, touch) {
    if (tool !== 'select' || !S.sel.size) return null
    const list = chosen()
    if (list.length === 1 && list[0].type === 'link') {
      const r = route(list[0], S.map)
      for (const end of ['b', 'a']) { const q = screen(end === 'a' ? r.from : r.to); if (Math.hypot(q.x - p.sx, q.y - p.sy) < (touch ? 22 : 10)) return { kind: 'end', end } }
      return null
    }
    const f = frame()
    let best = null, near = touch ? 22 : 11
    for (const h of handles(f)) { const d = Math.hypot(h.x - p.sx, h.y - p.sy); if (d < near) { near = d; best = h } }
    if (best || touch) return best
    // The four edges can be dragged too; nothing is drawn for them, the pointer changes.
    if (f.one && ['pen', 'image'].includes(f.one.type)) return null
    if (!f.one) return null
    const z = S.cam.z, q = turn(p.sx - screen(f).x, p.sy - screen(f).y, -f.r), hw = (f.w / 2) * z + OUT, hh = (f.h / 2) * z + OUT
    if (Math.abs(Math.abs(q.x) - hw) < 5 && Math.abs(q.y) < hh) return { kind: 'size', hx: Math.sign(q.x), hy: 0 }
    if (f.one.type !== 'text' && Math.abs(Math.abs(q.y) - hh) < 5 && Math.abs(q.x) < hw) return { kind: 'size', hx: 0, hy: Math.sign(q.y) }
    return null
  }

  // ---------- drawn on top: selection, handles, guides, the stroke being drawn ----------
  function overlay(c) {
    const accent = S.theme === 'dark' ? '#7aa7f0' : '#2c67c5', paper = THEMES[S.theme].bg, z = S.cam.z
    c.strokeStyle = accent
    c.lineWidth = 1.5
    const outline = o => {
      c.beginPath()
      if (o.type === 'link') route(o, lookup).points.forEach((q, i) => { const s = screen(q); i ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y) })
      else { corners(o).forEach((q, i) => { const s = screen(q); i ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y) }); c.closePath() }
      c.stroke()
    }
    if (over) { c.lineWidth = 3; outline(over); c.lineWidth = 1.5 }
    const f = S.sel.size && !editing ? frame() : null
    if (S.sel.size > 1 && S.sel.size <= 200) { c.globalAlpha = 0.6; for (const o of chosen()) outline(seen(o)); c.globalAlpha = 1 }
    const circle = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); c.stroke() }
    if (f) {
      const hw = (f.w / 2) * z + OUT, hh = (f.h / 2) * z + OUT, m = screen(f)
      c.beginPath()
      for (const [i, [a, b]] of [[-1, -1], [1, -1], [1, 1], [-1, 1]].entries()) { const q = turn(a * hw, b * hh, f.r); i ? c.lineTo(m.x + q.x, m.y + q.y) : c.moveTo(m.x + q.x, m.y + q.y) }
      c.closePath(); c.stroke()
      if (!gesture?.drags && tool === 'select') for (const h of handles(f)) {
        if (h.kind === 'dot') circle(h.x, h.y, 4, accent)
        else if (h.kind === 'turn') { c.beginPath(); c.arc(h.x, h.y, 5.5, -0.4, 4.3); c.moveTo(h.x - 5.5, h.y - 8.5); c.lineTo(h.x - 2, h.y - 5.2); c.lineTo(h.x - 6, h.y - 2.6); c.stroke() }
        else circle(h.x, h.y, 5, paper)
      }
    } else if (S.sel.size === 1 && !editing) {
      const l = seen(chosen()[0])
      if (l?.type === 'link') { const r = route(l, lookup); for (const q of [r.from, r.to]) { const s = screen(q); circle(s.x, s.y, 6, paper) } }
    }
    c.lineWidth = 1
    c.strokeStyle = '#e0457b'
    for (const [x, y, x2, y2] of guides) { const a = screen({ x, y }), b = screen({ x: x2, y: y2 }); c.beginPath(); c.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5); c.lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5); c.stroke() }
    if (marquee) {
      c.strokeStyle = accent
      const a = screen(marquee), b = screen({ x: marquee.x2, y: marquee.y2 })
      c.fillStyle = accent; c.globalAlpha = 0.1; c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); c.globalAlpha = 1
      c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
    }
    gesture?.draw?.(c)
  }
  const view = createView(canvas, S, overlay)

  // ---------- fingers, mouse and pen ----------
  let rect = canvas.getBoundingClientRect()
  const fingers = new Map()
  const at = e => ({ sx: e.clientX - rect.left, sy: e.clientY - rect.top })
  const isTouch = e => e.pointerType === 'touch'

  const panning = (p, e) => {
    const from = { ...S.cam }
    let last = [], tapped = true
    return { drags: true,
      move(q) { if (Math.hypot(q.sx - p.sx, q.sy - p.sy) > 6) tapped = false; setCam({ ...from, x: from.x - (q.sx - p.sx) / from.z, y: from.y - (q.sy - p.sy) / from.z }); last = [...last.slice(-4), { ...q, t: performance.now() }] },
      up(q) {
        if (tapped && isTouch(e) && tool === 'select') return tap(q, e)
        const a = last[0], b = last.at(-1)
        if (!isTouch(e) || calm() || !a || b.t - a.t < 8 || performance.now() - b.t > 60) return
        // The board keeps gliding after a flick, as a page does.
        let vx = (b.sx - a.sx) / (b.t - a.t), vy = (b.sy - a.sy) / (b.t - a.t), t0 = performance.now()
        const tick = t => {
          const dt = Math.min(40, t - t0); t0 = t
          setCam({ ...S.cam, x: S.cam.x - (vx * dt) / S.cam.z, y: S.cam.y - (vy * dt) / S.cam.z })
          vx *= 0.995 ** dt; vy *= 0.995 ** dt
          glide = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(tick) : 0
        }
        glide = requestAnimationFrame(tick)
      } }
  }
  function pinching() {
    const [a, b] = [...fingers.values()], from = { ...S.cam }
    const d0 = Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, m0 = { x: from.x + (a.sx + b.sx) / 2 / from.z, y: from.y + (a.sy + b.sy) / 2 / from.z }
    return { drags: true, pinch: true, move() {
      const [p, q] = [...fingers.values()]
      if (!q) return
      const z = clamp((from.z * Math.hypot(p.sx - q.sx, p.sy - q.sy)) / d0, 0.05, 8)
      setCam({ x: m0.x - (p.sx + q.sx) / 2 / z, y: m0.y - (p.sy + q.sy) / 2 / z, z })
    }, up() {} }
  }
  const selecting = (p, add) => {
    const a = world(p), before = add ? new Set(S.sel) : new Set()
    return { drags: true, move(q) {
      const b = world(q)
      marquee = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) }
      const inside = S.objects.filter(o => { const k = bounds(o, S.map); return o.type === 'section' ? k.x >= marquee.x && k.y >= marquee.y && k.x2 <= marquee.x2 && k.y2 <= marquee.y2 : meets(k, marquee) })
      S.sel = new Set([...before, ...inside.flatMap(withGroup)])
      view.request()
    }, up() { marquee = null; select(S.sel) }, cancel() { S.sel = before } }
  }
  const shift = (o, dx, dy) => (o.type === 'link' ? { ...o, a: o.a.id ? o.a : { x: o.a.x + dx, y: o.a.y + dy }, b: o.b.id ? o.b : { x: o.b.x + dx, y: o.b.y + dy } } : { ...o, x: o.x + dx, y: o.y + dy })
  /** What moves along: the selection and everything that lies in a selected section. */
  function movers(ids) {
    const all = new Set(ids)
    for (const s of S.objects) if (s.type === 'section' && all.has(s.id)) for (const o of S.objects) {
      if (o.type === 'link' || all.has(o.id)) continue
      const c = centre(o)
      if (c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h) all.add(o.id)
    }
    return all
  }
  /** Boxes on the screen that a moving thing can line up with. */
  function neighbours(skip) {
    const { w, h } = size(), a = world({ sx: 0, sy: 0 }), b = world({ sx: w, sy: h }), v = { x: a.x, y: a.y, x2: b.x, y2: b.y }
    return S.objects.filter(o => SOLID.includes(o.type) && !skip.has(o.id)).map(o => bounds(o)).filter(k => meets(k, v))
  }
  const moving = (p, e, tapped) => {
    const a = world(p)
    let ids, box, others, copy = null
    return { get drags() { return Boolean(ids) },
      move(q, ev) {
        const slop = isTouch(e) ? 8 : 3
        if (!ids) {
          if (Math.hypot(q.sx - p.sx, q.sy - p.sy) < slop) return
          if (ev.altKey) { copy = copies(chosen(), 0); S.sel = new Set(copy.map(o => o.id)); setObjects(added(copy)) }
          ids = movers(S.sel)
          lift(ids)
          for (const o of S.live.values()) if (o.type === 'link' && ids.has(o.a.id) && ids.has(o.b.id)) ids.add(o.id)
          box = union(S.objects.filter(o => ids.has(o.id)).map(o => bounds(o, S.map)))
          others = neighbours(S.hidden)
        }
        const b = world(q)
        let dx = b.x - a.x, dy = b.y - a.y
        if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
        guides = []
        if (!(ev.ctrlKey || ev.metaKey)) {
          const s = snap({ x: box.x + dx, y: box.y + dy, x2: box.x2 + dx, y2: box.y2 + dy }, others, 6 / S.cam.z)
          dx += s.dx; dy += s.dy; guides = s.guides
        }
        S.move = { ids, dx, dy }
        for (const i of ids) S.live.set(i, shift(S.map.get(i), dx, dy))
        view.request()
      },
      up(q) {
        if (!ids) return tapped(q)
        const { live } = S
        if (copy) { const all = S.objects.map(o => live.get(o.id) || o); setObjects(S.objects.filter(o => !S.sel.has(o.id))); return commit('Duplicate', all) }
        commit('Move', S.objects.map(o => (ids.has(o.id) ? live.get(o.id) : o)))
      },
      cancel() { if (copy) { setObjects(S.objects.filter(o => !S.sel.has(o.id))); S.sel.clear() } } }
  }
  const least = o => (o.type === 'pen' ? 4 : o.type === 'text' ? 20 : 24)
  const scaled = (o, f, x, y) => {
    if (o.type === 'link') return { ...o, a: o.a.id ? o.a : { x: x + (o.a.x - x) * f, y: y + (o.a.y - y) * f }, b: o.b.id ? o.b : { x: x + (o.b.x - x) * f, y: y + (o.b.y - y) * f } }
    const out = { ...o, x: x + (o.x - x) * f, y: y + (o.y - y) * f, w: o.w * f, h: o.h * f }
    if (o.s) out.s = o.s * f
    return out
  }
  /** One thing resized by a handle to a new local corner. */
  function resized(o, hx, hy, p, keep) {
    const c = centre(o), min = least(o)
    let w = hx ? Math.max(min, hx * p.x + o.w / 2) : o.w, h = hy ? Math.max(min, hy * p.y + o.h / 2) : o.h
    if (keep) { const f = Math.max(hx ? w / o.w : 0, hy ? h / o.h : 0); w = o.w * f; h = o.h * f }
    const m = turn((hx * (w - o.w)) / 2, (hy * (h - o.h)) / 2, o.r || 0)
    let out = { ...o, w, h, x: c.x + m.x - w / 2, y: c.y + m.y - h / 2 }
    if (o.type === 'text') {
      if (hy) { const f = w / o.w; out.s = o.s * f }
      else { out = sizeText({ ...out, fixed: true }); if (o.r) { const n = turn(0, (out.h - o.h) / 2, o.r); out.y = c.y + m.y + n.y - out.h / 2; out.x = c.x + m.x + n.x - out.w / 2 } else out.y = o.y }
    }
    return out
  }
  const sizing = (p, h) => {
    const f = frame(), o = f.one, ids = movers(S.sel), a = world(p), corner = turn((h.hx * f.w) / 2, (h.hy * f.h) / 2, f.r)
    const off = { x: f.x + corner.x - a.x, y: f.y + corner.y - a.y }, only = o ? new Set([o.id]) : ids
    let others = null, live
    return { drags: true, move(q, e) {
      if (!live) { lift(only); others = neighbours(S.hidden) }
      let b = world(q)
      b = { x: b.x + off.x, y: b.y + off.y }
      guides = []
      if (!f.r && !(e.ctrlKey || e.metaKey) && (!o || !['pen', 'image', 'text'].includes(o.type))) {
        const s = snap({ x: b.x, x2: b.x, y: b.y, y2: b.y }, others, 6 / S.cam.z, { x: h.hx !== 0, y: h.hy !== 0 })
        b = { x: b.x + s.dx, y: b.y + s.dy }; guides = s.guides
      }
      const n = turn(b.x - f.x, b.y - f.y, -f.r)
      live = new Map()
      if (o) live.set(o.id, resized(o, h.hx, h.hy, n, e.shiftKey || ['pen', 'image', 'text'].includes(o.type)))
      else {
        const k = clamp(Math.max((h.hx * n.x + f.w / 2) / f.w, (h.hy * n.y + f.h / 2) / f.h), 0.05, 40), x = f.x - (h.hx * f.w) / 2, y = f.y - (h.hy * f.h) / 2
        for (const i of ids) live.set(i, scaled(S.map.get(i), k, x, y))
      }
      for (const [i, v] of live) S.live.set(i, v)
      view.request()
    }, up() { if (live) commit('Resize', S.objects.map(x => live.get(x.id) || x)) } }
  }
  const turned = (o, deg, c) => {
    if (o.type === 'link') { const spin = e => { if (e.id) return e; const q = turn(e.x - c.x, e.y - c.y, deg); return { x: c.x + q.x, y: c.y + q.y } }; return { ...o, a: spin(o.a), b: spin(o.b) } }
    const m = centre(o), q = turn(m.x - c.x, m.y - c.y, deg)
    return { ...o, x: c.x + q.x - o.w / 2, y: c.y + q.y - o.h / 2, r: (((Math.round(((o.r || 0) + deg) * 10) / 10) % 360) + 360) % 360 }
  }
  const turning = p => {
    const f = frame(), ids = new Set(S.sel), angle = q => { const b = world(q); return (Math.atan2(b.y - f.y, b.x - f.x) * 180) / Math.PI }, from = angle(p)
    let live
    return { drags: true, move(q, e) {
      if (!live) lift(ids)
      let deg = angle(q) - from
      const total = f.r + deg, stop = Math.round(total / 15) * 15
      if (e.shiftKey || Math.abs(total - Math.round(total / 90) * 90) < 3) deg = (e.shiftKey ? stop : Math.round(total / 90) * 90) - f.r
      live = new Map([...ids].map(i => [i, turned(S.map.get(i), deg, f)]))
      for (const [i, v] of live) S.live.set(i, v)
      view.request()
    }, up() { if (live) commit('Turn', S.objects.map(x => live.get(x.id) || x)) } }
  }
  const joins = o => o.type !== 'link' && o.type !== 'pen'
  /** Drags one end of a connector, new or old. It holds on to whatever it is dropped on. */
  const linking = (p, l, end, fresh, onTap) => {
    let now = l, moved = false
    const temp = o => { S.live = new Map(S.live || []); S.live.set(o.id, o); if (!fresh) S.hidden = new Set([o.id]) }
    return { drags: true, move(q) {
      if (!moved && Math.hypot(q.sx - p.sx, q.sy - p.sy) < 6) return
      moved = true
      const w = world(q), other = l[end === 'a' ? 'b' : 'a']
      over = top(w, 14 / S.cam.z, o => joins(o) && o.id !== other.id)
      now = { ...l, [end]: over ? { id: over.id, x: w.x, y: w.y } : w }
      temp(now)
      view.request()
    }, up() {
      over = null
      if (!moved) return onTap ? onTap() : undefined
      commit(fresh ? 'Connect' : 'Move connector', fresh ? added([now]) : S.objects.map(o => (o.id === l.id ? now : o)), { sel: [now.id] })
      if (fresh) { setTool('select'); tell(describe(now, S.map)) }
    }, cancel() { over = null } }
  }
  const newLink = (a, b) => ({ id: uid(), type: 'link', ...styles.link, a, b })
  const drawing = (p, e) => {
    const st = { ...styles.pen }, mouse = e.pointerType !== 'pen'
    const a = world(p), points = [{ x: a.x, y: a.y, p: mouse ? 0.5 : e.pressure || 0.3 }]
    let speed = 0, raw = { ...points[0] }, t = e.timeStamp, neat = null, held = 0, still = p
    // Held still at the end, a rough shape becomes a clean one before the finger is up.
    const hold = () => {
      neat = st.hl ? null : cleaned(points, st, near)
      if (!neat) return
      navigator.vibrate?.(10)
      S.live = new Map([[neat.id, neat]])
      view.request()
    }
    const add = (q, ev) => {
      const w = world(q), was = raw
      if (Math.hypot(w.x - raw.x, w.y - raw.y) * S.cam.z < 1.2) return
      const dt = Math.max(1, ev.timeStamp - t); t = ev.timeStamp
      speed += ((Math.hypot(w.x - raw.x, w.y - raw.y) * S.cam.z) / dt - speed) * 0.2
      raw = w
      // A pen gives its real pressure. For a mouse or finger a quick line gets a little thinner, as ink does.
      const want = mouse ? clamp(0.62 - speed * 0.12, 0.3, 0.6) : ev.pressure
      // A fast hand gives few points far apart: small steps between them keep its corners while the line is smoothed.
      const n = Math.max(1, Math.ceil((Math.hypot(w.x - was.x, w.y - was.y) * S.cam.z) / 5))
      for (let i = 1, prev = points.at(-1); i <= n; i++, prev = points.at(-1)) {
        const x = was.x + ((w.x - was.x) * i) / n, y = was.y + ((w.y - was.y) * i) / n
        points.push({ x: prev.x + (x - prev.x) * 0.55, y: prev.y + (y - prev.y) * 0.55, p: st.hl ? 0.5 : prev.p + (want - prev.p) * 0.2 })
      }
    }
    return { drags: true, points,
      move(q, ev) {
        if (neat) return
        if (Math.hypot(q.sx - still.sx, q.sy - still.sy) > 4) { still = q; clearTimeout(held); held = setTimeout(hold, 480) }
        for (const k of ev.getCoalescedEvents?.() || []) add(at(k), k)
        add(q, ev)
        view.request()
      },
      cancel() { clearTimeout(held) },
      draw(c) {
        if (neat) return
        const z = S.cam.z
        c.save()
        c.translate(-S.cam.x * z, -S.cam.y * z); c.scale(z, z)
        c.fillStyle = THEMES[S.theme][st.c][0]
        c.globalAlpha = st.hl ? 0.35 : 1
        c.fill(new Path2D(strokePath(points, st.sw)))
        c.restore()
      },
      up() {
        clearTimeout(held)
        if (points.length > 1) points.push({ ...raw, p: points.at(-1).p })
        const o = penThing(points, { c: st.c, sw: st.sw, ...(st.hl ? { hl: true } : {}) })
        commit('Draw', st.hl ? [...S.objects.filter(x => x.type === 'section'), o, ...S.objects.filter(x => x.type !== 'section')] : added([o]))
        // Two steps: undo once gives the drawing back.
        if (neat) { commit('Make it clean', S.objects.map(x => (x.id === o.id ? neat : x))); tell(words('{0}, made clean', describe(neat, S.map))) }
      } }
  }
  const erasing = p => {
    const gone = new Set()
    let last = world(p)
    const rub = w => {
      const n = Math.max(1, Math.ceil((Math.hypot(w.x - last.x, w.y - last.y) * S.cam.z) / 6))
      for (let i = 1; i <= n; i++) { const o = top({ x: last.x + ((w.x - last.x) * i) / n, y: last.y + ((w.y - last.y) * i) / n }, 8 / S.cam.z, x => !gone.has(x.id) && x.type !== 'section'); if (o) gone.add(o.id) }
      last = w
      if (gone.size !== S.hidden.size) { S.hidden = new Set(gone); S.live = new Map() }
      view.request()
    }
    rub(last)
    return { drags: true, move: q => rub(world(q)), up() { if (gone.size) erase(gone, 'Erase') } }
  }
  const SIZE = { shape: [160, 110], note: [170, 170], section: [520, 380], text: [0, 0] }
  const thing = (type, x, y, w, h) => {
    const [dw, dh] = SIZE[type], small = !w
    const o = { id: uid(), type, t: '', ...styles[type], x: small ? x - dw / 2 : x, y: small ? y - dh / 2 : y, w: w || dw, h: h || dh }
    if (type !== 'text') return o
    return w > 60 ? sizeText({ ...o, fixed: true }) : sizeText({ ...o, x, y: y - o.s * 0.65, w: 0 })
  }
  function put(o) {
    if (o.type === 'text') return write(o, true)
    commit('Add ' + (o.type === 'shape' ? SHAPES[o.k] : { note: 'sticky note', section: 'section' }[o.type]).toLowerCase(), added([o]), { sel: [o.id] })
    setTool('select')
    tell(words('{0} added', describe(o, S.map)))
    if (o.type !== 'shape') write(o)
  }
  const placing = p => {
    const a = world(p), type = tool
    let o = null, others
    return { drags: true, move(q, e) {
      if (!o && Math.hypot(q.sx - p.sx, q.sy - p.sy) < 8) return
      others ??= neighbours(new Set())
      let b = world(q)
      const s = snap({ x: b.x, x2: b.x, y: b.y, y2: b.y }, others, 6 / S.cam.z)
      b = { x: b.x + s.dx, y: b.y + s.dy }; guides = s.guides
      let w = Math.max(8, Math.abs(b.x - a.x)), h = Math.max(8, Math.abs(b.y - a.y))
      if (e.shiftKey || type === 'note') w = h = Math.max(w, h)
      o = { ...thing(type, 0, 0), ...(o ? { id: o.id } : {}), x: b.x < a.x ? a.x - w : a.x, y: b.y < a.y ? a.y - h : a.y, w, h }
      if (type === 'text') { marquee = { x: o.x, y: o.y, x2: o.x + w, y2: o.y + h } } else S.live = new Map([[o.id, o]])
      view.request()
    }, up() {
      const big = o && o.w >= 24 && o.h >= 16
      drop()
      put(big ? (type === 'text' ? thing('text', o.x, o.y, o.w, o.h) : o) : thing(type, a.x, a.y))
    } }
  }

  let lastTap = { t: 0 }
  function tap(q, e) {
    const w = world(q), o = top(w, (isTouch(e) ? 10 : 4) / S.cam.z), twice = performance.now() - lastTap.t < 400 && Math.hypot(q.sx - lastTap.sx, q.sy - lastTap.sy) < 16
    lastTap = twice ? { t: 0 } : { ...q, t: performance.now() }
    if (twice) { if (o && WRITES.includes(o.type)) return write(o); if (!o) return write(thing('text', w.x, w.y), true) }
    if (!o) return S.sel.size && !e.shiftKey ? select([]) : undefined
    if (e.shiftKey) { const ids = withGroup(o), next = new Set(S.sel); ids.every(i => next.has(i)) ? ids.forEach(i => next.delete(i)) : ids.forEach(i => next.add(i)); return select(next) }
    select(withGroup(o))
  }
  function begin(p, e) {
    if (e.button === 1 || space || tool === 'hand') return panning(p, e)
    if (tool === 'pen') return penSeen && isTouch(e) ? panning(p, e) : drawing(p, e)
    if (tool === 'eraser') return erasing(p)
    const w = world(p), tol = (isTouch(e) ? 10 : 4) / S.cam.z
    if (tool === 'link') {
      const o = top(w, tol, joins)
      return linking(p, newLink(o ? { id: o.id, x: w.x, y: w.y } : w, w), 'b', true, () => { tell(words('Drag from one item to another to connect them')); say('Drag from one item to another to connect them.') })
    }
    if (tool !== 'select') return placing(p)
    const h = handleAt(p, isTouch(e))
    if (h?.kind === 'size') return sizing(p, h)
    if (h?.kind === 'turn') return turning(p)
    if (h?.kind === 'end') return linking(p, chosen()[0], h.end, false)
    if (h?.kind === 'dot') { const o = chosen()[0]; return linking(p, newLink({ id: o.id, x: w.x, y: w.y }, w), 'b', true, () => beside(o, h.nx, h.ny)) }
    const o = top(w, tol)
    if (isTouch(e)) {
      // One finger moves what is selected and otherwise the board. Held still it adds a thing to the selection, or
      // starts a selection box on empty space.
      const held = setTimeout(() => {
        if (gesture?.drags && gesture.moved) return
        navigator.vibrate?.(10)
        if (o) { gesture = { move() {}, up() {} }; select([...S.sel, ...withGroup(o)]) } else gesture = selecting(p, true)
      }, 450)
      const inner = o && S.sel.has(o.id) ? moving(p, e, q => tap(q, e)) : panning(p, e)
      const own = { get drags() { return inner.drags }, moved: false, stop: () => clearTimeout(held),
        move(q, ev) { if (Math.hypot(q.sx - p.sx, q.sy - p.sy) > 8) { own.moved = true; clearTimeout(held) } if (own.moved) inner.move(q, ev) },
        up(q, ev) { clearTimeout(held); inner.up(q, ev) }, cancel() { clearTimeout(held); inner.cancel?.() } }
      return own
    }
    if (!o) {
      const box = selecting(p, e.shiftKey)
      let moved = false
      return { get drags() { return moved }, move(q) { if (moved ||= Math.hypot(q.sx - p.sx, q.sy - p.sy) > 3) box.move(q) }, up(q) { moved ? box.up() : tap(q, e) }, cancel: box.cancel }
    }
    if (!S.sel.has(o.id) && !e.shiftKey) { S.sel = new Set(withGroup(o)); refresh() }
    return moving(p, e, q => tap(q, e))
  }
  function abort() { if (!gesture) return; const g = gesture; gesture = null; g.cancel?.(); drop(); over = null; view.request(); settle() }
  canvas.onpointerdown = e => {
    if (e.button === 2) return
    halt()
    rect = canvas.getBoundingClientRect()
    if (e.pointerType === 'pen') penSeen = true
    if (e.button === 1) e.preventDefault()
    finish()
    pop(null)
    canvas.focus({ preventScroll: true })
    try { canvas.setPointerCapture(e.pointerId) } catch { /* the finger is already up */ }
    fingers.set(e.pointerId, at(e))
    if (fingers.size === 2) { abort(); gesture = pinching(); return }
    if (fingers.size > 2 || gesture) return
    gesture = begin(at(e), e)
    view.request()
  }
  canvas.onpointermove = e => {
    if (!fingers.has(e.pointerId)) { if (!isTouch(e)) hover(e); return }
    fingers.set(e.pointerId, at(e))
    gesture?.move(at(e), e)
  }
  const up = e => {
    if (!fingers.delete(e.pointerId) || !gesture) return
    if (gesture.pinch) { if (!fingers.size) { gesture = null; settle() } return }
    const g = gesture
    if (e.type === 'pointercancel') return abort()
    gesture = null
    g.up(at(e), e)
    if (S.live && !editing) drop()
    view.request()
    refresh()
  }
  canvas.onpointerup = canvas.onpointercancel = up
  const CURSOR = { select: 'default', hand: 'grab', text: 'text', eraser: 'cell' }
  function hover(e) {
    rect = canvas.getBoundingClientRect()
    const p = at(e), h = handleAt(p)
    let cursor = space ? 'grab' : CURSOR[tool] || 'crosshair'
    if (h) {
      const f = frame(), axis = h.hx != null && ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round((Math.atan2(h.hy, h.hx) * 180 / Math.PI + (f?.r || 0)) / 45) % 4) + 4) % 4]
      cursor = h.kind === 'size' ? axis : h.kind === 'turn' ? 'grab' : 'crosshair'
    } else if (tool === 'select' && top(world(p), 4 / S.cam.z)) cursor = 'move'
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor
    const target = tool === 'link' ? top(world(p), 4 / S.cam.z, joins) : null
    if (target !== over) { over = target; view.request() }
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    halt()
    rect = canvas.getBoundingClientRect()
    const u = e.deltaMode ? 16 : 1, p = at(e)
    if (e.ctrlKey || e.metaKey) return zoomAt(p.sx, p.sy, S.cam.z * Math.exp(-clamp(e.deltaY * u, -60, 60) * 0.01))
    const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
    setCam({ ...S.cam, x: S.cam.x + (dx * u) / S.cam.z, y: S.cam.y + (dy * u) / S.cam.z })
  }, { passive: false })
  // Safari reports a trackpad pinch with its own events.
  let pinchZ = 1
  canvas.addEventListener('gesturestart', e => { e.preventDefault(); pinchZ = S.cam.z })
  canvas.addEventListener('gesturechange', e => { e.preventDefault(); if (!fingers.size) { rect = canvas.getBoundingClientRect(); const p = at(e); zoomAt(p.sx, p.sy, pinchZ * e.scale) } })
  canvas.oncontextmenu = e => {
    e.preventDefault()
    if (e.pointerType === 'touch' || gesture) return
    rect = canvas.getBoundingClientRect()
    const o = top(world(at(e)), 4 / S.cam.z)
    if (o && !S.sel.has(o.id)) select(withGroup(o))
    else if (!o) select([])
    const spot = { left: e.clientX, top: e.clientY, bottom: e.clientY, right: e.clientX }
    ctx.openMenu({ getBoundingClientRect: () => spot, setAttribute() {}, contains: () => false, focus: () => canvas.focus({ preventScroll: true }) }, o ? itemMenu() : [{ text: 'Paste', icon: 'copy', disabled: !clip, run: () => paste(world(at(e))) }, { text: 'Select everything', icon: 'check', run: all }, { text: 'Show everything', icon: 'maximize', run: () => fit() }])
  }
  canvas.ondragover = e => e.preventDefault()
  canvas.ondrop = e => { e.preventDefault(); rect = canvas.getBoundingClientRect(); const list = [...e.dataTransfer.files]; if (list.length) pictures(list, world(at(e))) }

  // ---------- writing ----------
  /** Opens the text of a thing for typing, right where it is. */
  function write(o, fresh) {
    if (!WRITES.includes(o.type)) return
    finish()
    halt()
    if (tool !== 'select') setTool('select')
    const s = o.s || 14
    // Safari on phones zooms the whole page into any field with small letters.
    if (matchMedia('(pointer: coarse)').matches && s * S.cam.z < 16) { const c = o.type === 'link' ? route(o, S.map).at : centre(o), z = 16 / s, { w, h } = size(); setCam({ x: c.x - w / 2 / z, y: c.y - h * 0.35 / z, z }) }
    if (fresh) { S.live = new Map(); S.sel = new Set() }
    else { S.sel = new Set([o.id]); lift([o.id]); S.live.set(o.id, { ...o, t: '' }) }
    editing = { o, fresh, before: o.t || '' }
    field.value = o.t || ''
    field.hidden = false
    placeField()
    refresh()
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }
  function placeField() {
    const { o } = editing, z = S.cam.z, t = field.value, T = THEMES[S.theme]
    let x, y, w, h, s, color, align = 'center', r = o.r || 0
    if (o.type === 'link') { const m = route(o, S.map).at; s = o.s || 14; w = 200; h = (t.split('\n').length + 0.2) * s * 1.3; x = m.x - 100; y = m.y - h / 2; color = T.ink[0] }
    else if (o.type === 'text') { const n = sizeText({ ...o, t }); s = o.s; x = n.x; y = n.y; w = Math.max(n.w + s, 40); h = n.h; color = T[o.c][0]; align = 'left'; r = 0; if (o.r) { r = o.r; w = n.w + s } }
    else if (o.type === 'section') { s = o.s; x = o.x + 16; y = o.y + 10; w = o.w - 32; h = s * 1.3; color = T[o.c][0]; align = 'left' }
    else {
      const lines = look({ ...o, t: t || ' ' }, S.map, S.theme).text
      s = lines[0].s; color = lines[0].color
      w = o.w * (o.type === 'note' ? 1 - 2 * Math.min(0.2, 12 / o.w) : { ellipse: 0.7, diamond: 0.5, triangle: 0.5, star: 0.4, hexagon: 0.7 }[o.k] || 1 - 2 * Math.min(0.2, 10 / o.w))
      h = lines.length * s * 1.3
      x = o.x + (o.w - w) / 2; y = o.y + lines[0].y - s * 0.65
    }
    const p = screen({ x, y }), c = o.type === 'link' ? null : screen(centre(o))
    Object.assign(field.style, { left: p.x + 'px', top: p.y + 'px', width: w * z + 'px', height: Math.max(h, s * 1.3) * z + 4 + 'px', fontSize: s * z + 'px', color, textAlign: align, fontWeight: o.type === 'section' ? 600 : 400,
      transform: r ? `rotate(${r}deg)` : '', transformOrigin: r ? `${c.x - p.x}px ${c.y - p.y}px` : '' })
    field.classList.toggle('on-board', o.type === 'link')
  }
  field.oninput = () => placeField()
  field.onkeydown = e => {
    e.stopPropagation()
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || editing?.o.type === 'section'))) { e.preventDefault(); finish(); canvas.focus({ preventScroll: true }) }
    else if (e.key === 'Tab' && editing && ['note', 'shape'].includes(editing.o.type)) { e.preventDefault(); const i = editing.o.id; finish(); beside(S.map.get(i), 1, 0) }
  }
  field.onblur = () => { if (document.hasFocus()) finish() }
  function finish() {
    if (!editing) return
    const { o, fresh, before } = editing, t = field.value.replace(/\s+$/, '')
    editing = null
    field.hidden = true
    drop()
    if (o.type === 'text') {
      if (!t && fresh) return refresh()
      if (!t) return erase(new Set([o.id]), 'Delete')
      const n = sizeText({ ...o, t })
      return fresh ? commit('Add text', added([n]), { sel: [n.id] }) : t === before ? refresh() : change('Edit text', new Set([o.id]), () => n)
    }
    if (t === before) return refresh()
    // The words belong to the step that added the thing: one undo takes back both.
    change('Edit text', new Set([o.id]), x => ({ ...x, t }), { merge: !before && past.at(-1)?.label.startsWith('Add') && !past.at(-1).list.some(x => x.id === o.id) })
  }
  /** Typing on a phone: the thing stays above the keyboard. */
  const keyboard = () => {
    if (!editing) return
    const v = visualViewport, b = field.getBoundingClientRect(), low = v.offsetTop + v.height - 60
    if (b.bottom > low) setCam({ ...S.cam, y: S.cam.y + (b.bottom - low) / S.cam.z })
  }
  globalThis.visualViewport?.addEventListener('resize', keyboard)

  // ---------- commands ----------
  function erase(ids, word) {
    const gone = new Set(ids)
    for (const o of S.objects) if (o.type === 'link' && (gone.has(o.a.id) || gone.has(o.b.id))) gone.add(o.id)
    commit(word, S.objects.filter(o => !gone.has(o.id)), { sel: [...S.sel].filter(i => !gone.has(i)) })
    tell(counted(ids.size, '1 item deleted', '{0} items deleted'))
  }
  const remove = () => S.sel.size && erase(new Set(S.sel), 'Delete')
  const all = () => select(S.objects.map(o => o.id))
  /** New things with new names; connectors between them stay attached, others end where they were. */
  function copies(list, by = 24) {
    const ids = new Map(list.map(o => [o.id, uid()])), groups = new Map()
    return list.map(o => {
      const n = { ...o, id: ids.get(o.id) }
      if (o.g) { if (!groups.has(o.g)) groups.set(o.g, uid()); n.g = groups.get(o.g) }
      if (o.type === 'link') { for (const e of ['a', 'b']) n[e] = ids.has(o[e].id) ? { ...o[e], id: ids.get(o[e].id) } : { x: o[e].x, y: o[e].y }; return shift(n, by, by) }
      return { ...n, x: o.x + by, y: o.y + by }
    })
  }
  /** Copied connectors remember where their ends are, for when the thing they hold is not copied. */
  const loose = list => list.map(o => { if (o.type !== 'link') return o; const r = route(o, S.map); return { ...o, a: { ...o.a, x: r.from.x, y: r.from.y }, b: { ...o.b, x: r.to.x, y: r.to.y } } })
  const wording = list => inOrder(list.filter(o => o.t), S.map).map(o => o.t).join('\n')
  function copy() {
    if (!S.sel.size) return false
    const list = loose(S.objects.filter(o => movers(S.sel).has(o.id)))
    clip = { list, text: wording(list) || 'OCADE board', times: 0 }
    tell(counted(list.length, '1 item copied', '{0} items copied'))
    return true
  }
  function paste(where) {
    if (!clip) return
    clip.times++
    let list = copies(clip.list, 24 * clip.times)
    const b = union(list.map(o => bounds(o, new Map(list.map(x => [x.id, x]))))), a = world({ sx: 0, sy: 0 }), { w, h } = size(), z = world({ sx: w, sy: h })
    const m = where || (meets(b, { x: a.x, y: a.y, x2: z.x, y2: z.y }) ? null : middleOf())
    if (m) list = list.map(o => shift(o, m.x - (b.x + b.x2) / 2, m.y - (b.y + b.y2) / 2))
    commit('Paste', added(list), { sel: list.map(o => o.id) })
    tell(counted(list.length, '1 item pasted', '{0} items pasted'))
  }
  const duplicate = () => { if (!S.sel.size) return; const list = copies(loose(S.objects.filter(o => movers(S.sel).has(o.id)))); commit('Duplicate', added(list), { sel: list.map(o => o.id) }) }
  function group() { if (S.sel.size < 2) return; const g = uid(); change('Group', S.sel, o => ({ ...o, g })); tell(words('Grouped')) }
  function ungroup() { if (!chosen().some(o => o.g)) return; change('Ungroup', S.sel, o => ({ ...o, g: undefined })); tell(words('Ungrouped')) }
  const order = front => { if (!S.sel.size) return; const mine = chosen(), rest = S.objects.filter(o => !S.sel.has(o.id)); commit(front ? 'To the front' : 'To the back', front ? [...rest, ...mine] : [...mine, ...rest]) }
  /** Groups line up as one thing. */
  const units = () => { const m = new Map(); for (const o of chosen()) if (o.type !== 'link') m.set(o.g || o.id, [...(m.get(o.g || o.id) || []), o]); return [...m.values()].map(list => ({ list, b: union(list.map(o => bounds(o, S.map))) })) }
  function place(word, fn) {
    const list = units(), by = new Map()
    if (list.length < 2) return
    for (const [u, dx, dy] of fn(list, union(list.map(u => u.b)))) for (const i of movers(u.list.map(o => o.id))) by.set(i, [dx, dy])
    commit(word, S.objects.map(o => (by.has(o.id) ? shift(o, ...by.get(o.id)) : o)))
  }
  const ALIGN = { 'Align left': (u, b) => [b.x - u.x, 0], 'Align centre': (u, b) => [(b.x + b.x2 - u.x - u.x2) / 2, 0], 'Align right': (u, b) => [b.x2 - u.x2, 0],
    'Align top': (u, b) => [0, b.y - u.y], 'Align middle': (u, b) => [0, (b.y + b.y2 - u.y - u.y2) / 2], 'Align bottom': (u, b) => [0, b.y2 - u.y2] }
  const spread = (lo, hi) => (list, b) => {
    const s = [...list].sort((p, q) => p.b[lo] - q.b[lo]), gap = (b[hi] - b[lo] - s.reduce((n, u) => n + u.b[hi] - u.b[lo], 0)) / (s.length - 1)
    let at = b[lo]
    return s.map(u => { const d = at - u.b[lo]; at += u.b[hi] - u.b[lo] + gap; return lo === 'x' ? [u, d, 0] : [u, 0, d] })
  }
  const tidy = (list, b) => {
    const s = [...list].sort((p, q) => Math.round((p.b.y - q.b.y) / 60) || p.b.x - q.b.x), n = Math.ceil(Math.sqrt(s.length))
    const w = Math.max(...s.map(u => u.b.x2 - u.b.x)) + 24, h = Math.max(...s.map(u => u.b.y2 - u.b.y)) + 24
    return s.map((u, i) => [u, b.x + (i % n) * w - u.b.x, b.y + Math.floor(i / n) * h - u.b.y])
  }
  const alignMenu = a => ctx.openMenu(a, [...Object.entries(ALIGN).map(([t, fn]) => ({ text: t, run: () => place('Line up', (l, b) => l.map(u => [u, ...fn(u.b, b)])) })), '-',
    { text: 'Space out sideways', run: () => place('Line up', spread('x', 'x2')) }, { text: 'Space out downwards', run: () => place('Line up', spread('y', 'y2')) }, { text: 'Arrange in a grid', icon: 'grid', run: () => place('Line up', tidy) }])
  function connect() {
    const list = chosen().filter(joins)
    if (list.length < 2) return say('Select two or more items to connect them.')
    const links = list.slice(1).map((o, i) => newLink({ id: list[i].id, x: 0, y: 0 }, { id: o.id, x: 0, y: 0 }))
    commit('Connect', added(links))
    tell(counted(links.length, '1 connector added', '{0} connectors added'))
  }
  /** A new thing of the same kind beside this one, connected to it, ready to write in. */
  function beside(o, nx, ny) {
    const n = { ...o, id: uid(), t: '', g: undefined, r: 0, x: o.x + nx * (o.w + 90), y: o.y + ny * (o.h + 90) }
    if (o.type === 'image') return
    if (o.type === 'text') Object.assign(n, { t: 'Text' })
    const taken = () => S.objects.some(x => x.type !== 'section' && x.type !== 'link' && meets(bounds(x), { x: n.x, y: n.y, x2: n.x + n.w, y2: n.y + n.h }))
    for (let i = 1; taken() && i < 200; i++) { const off = Math.ceil(i / 2) * (i % 2 ? 1 : -1); if (nx) n.y = o.y + off * (o.h + 24); else n.x = o.x + off * (o.w + 24) }
    commit('Add connected item', added([n, newLink({ id: o.id, x: 0, y: 0 }, { id: n.id, x: 0, y: 0 })]), { sel: [n.id] })
    reveal(n)
    write(n)
  }
  const near = p => top(p, 18 / S.cam.z, joins)
  function tidyUp() {
    finish()
    const pens = chosen().filter(o => o.type === 'pen' && !o.hl)
    if (!pens.length) return
    const swap = new Map()
    // A box drawn in several strokes: together they may be one shape.
    const one = pens.length > 1 && pens.length < 6 && cleaned(joined(pens.map(onBoard)), pens[0], near)
    if (one?.type === 'shape') pens.forEach((o, i) => swap.set(o.id, i ? null : one))
    else for (const o of pens) { const n = cleaned(onBoard(o), o, near); if (n) swap.set(o.id, n) }
    if (!swap.size) return say('No clear shape was found. Try a line, arrow, box, circle, diamond or triangle.')
    commit('Make it clean', S.objects.flatMap(o => (swap.has(o.id) ? swap.get(o.id) || [] : [o])), { sel: [...swap.values()].filter(Boolean).map(o => o.id) })
    tell([...swap.values()].filter(Boolean).map(o => describe(o, S.map)).join(', '))
  }
  const nudge = (dx, dy) => { const ids = movers(S.sel); change('Move', ids, o => shift(o, dx, dy), { merge: past.at(-1)?.label === 'Move' && performance.now() - nudged < 800 }); nudged = performance.now(); reveal(chosen()[0]) }
  let nudged = 0

  async function pictures(list, where) {
    const out = []
    let m = where || middleOf()
    for (const f of list) {
      if (!f.type.startsWith('image/')) { say(`${f.name} is not a picture.`); continue }
      const url = URL.createObjectURL(f)
      try {
        const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url })
        const w = img.naturalWidth || 400, h = img.naturalHeight || 300, k = Math.min(1, 1600 / Math.max(w, h))
        const c = document.createElement('canvas')
        c.width = Math.round(w * k); c.height = Math.round(h * k)
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        const src = f.type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.86) : c.toDataURL('image/webp', 0.9)
        await pictureLoaded(src)
        const q = Math.min(1, 420 / Math.max(w, h))
        out.push({ id: uid(), type: 'image', name: f.name.replace(/\.\w+$/, '').slice(0, 80), src, x: m.x - (w * q) / 2, y: m.y - (h * q) / 2, w: w * q, h: h * q })
        m = { x: m.x + 40, y: m.y + 40 }
      } catch { say(`${f.name} could not be read as a picture.`) } finally { URL.revokeObjectURL(url) }
    }
    if (out.length) { commit(out.length > 1 ? 'Add pictures' : 'Add picture', added(out), { sel: out.map(o => o.id) }); setTool('select'); reveal(out[0]) }
  }

  // ---------- exports and lists ----------
  async function exported(kind) {
    finish()
    if (!S.objects.length) return say('The board is empty.')
    const only = S.sel.size ? S.objects.filter(o => movers(S.sel).has(o.id)) : S.objects, file = slug(name)
    try {
      if (kind === 'svg') return ctx.download(file + '.svg', new Blob([toSvg(S.objects, S.map, { only })], { type: 'image/svg+xml' }))
      const cv = await toCanvas(S.objects, S.map, { only })
      const blob = kind === 'pdf' ? await toPdf(cv) : await new Promise(r => cv.toBlob(r, 'image/png'))
      if (!blob) throw Error('empty')
      ctx.download(`${file}.${kind}`, blob)
    } catch { say('The board could not be exported. Try again with fewer items selected.') }
  }
  function dialog(title, ...kids) {
    const d = el('dialog', { className: 'dialog sheet b-dialog', ariaLabel: title }, el('form', { method: 'dialog' }, el('h2', { textContent: title }), ...kids, el('div', { className: 'row end' }, el('button', { className: 'btn', textContent: 'Close' }))))
    d.addEventListener('close', () => { d.remove(); if (d.contains(document.activeElement) || document.activeElement === document.body) canvas.focus({ preventScroll: true }) })
    document.body.append(d)
    d.showModal()
    return d
  }
  const keysDialog = () => dialog('Keys for the board', el('div', { className: 'shortcuts' }, ...KEYS.flatMap(([t, k]) => [el('span', { textContent: t }), el('span', {}, ...k.split(' ').map(x => (x === '·' ? ' ' : el('kbd', { textContent: x }))))])), el('p', { className: 'muted', textContent: 'On a Mac, use ⌘ instead of Ctrl.' }))
  /** Everything on the board as a list: to search it, and to reach it without seeing it. */
  function contents() {
    finish()
    const list = el('div', { className: 'b-list' }), search = el('input', { type: 'search', placeholder: 'Search', ariaLabel: 'Search the items' })
    const rows = inOrder(S.objects, S.map).map(o => [o, describe(o, S.map)])
    const draw = () => {
      const q = search.value.trim().toLowerCase(), hit = rows.filter(([, t]) => t.toLowerCase().includes(q))
      list.replaceChildren(...(hit.length ? hit.slice(0, 500).map(([o, t]) => el('button', { type: 'button', className: 'b-row', textContent: t, onclick: () => { d.close(); select(withGroup(o)); fit([o], S.cam.z); canvas.focus({ preventScroll: true }) } }))
        : [el('p', { className: 'muted', textContent: rows.length ? 'Nothing matches. Try other words.' : 'The board is empty.' })]))
    }
    search.oninput = draw
    list.dataset.noTranslate = ''
    const d = dialog('Items on this board', search, list)
    search.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click() } }
    draw()
    search.focus()
  }
  const boardMenu = a => ctx.openMenu(a, [{ text: 'Find an item', icon: 'search', run: contents }, { text: 'Select everything', icon: 'check', run: all }, '-', { label: S.sel.size ? 'Download the selection' : 'Download the board' },
    { text: 'Picture (PNG)', icon: 'image', run: () => exported('png') }, { text: 'Drawing (SVG)', icon: 'edit', run: () => exported('svg') }, { text: 'Document (PDF)', icon: 'file', run: () => exported('pdf') }, '-', { text: 'Keyboard shortcuts', icon: 'apps', run: keysDialog }])
  const itemMenu = () => { const n = S.sel.size; return [n === 1 && WRITES.includes(chosen()[0].type) && { text: 'Write', icon: 'edit', run: () => write(chosen()[0]) }, { text: 'Copy', icon: 'copy', run: () => { copy(); navigator.clipboard?.writeText(clip.text).catch(() => {}) } }, { text: 'Paste', icon: 'copy', disabled: !clip, run: () => paste() }, { text: 'Duplicate', icon: 'plus', run: duplicate },
    n > 1 && { text: 'Connect', icon: 'link', run: connect }, n > 1 && { text: 'Group', icon: 'folder', run: group }, chosen().some(o => o.g) && { text: 'Ungroup', icon: 'folder', run: ungroup },
    '-', { text: 'To the front', icon: 'send', run: () => order(true) }, { text: 'To the back', icon: 'expand', run: () => order(false) }, '-', { text: 'Delete', icon: 'trash', danger: true, run: remove }] }

  // ---------- options of the tool or the selection ----------
  let popped = null
  /** A small panel of choices above its button. */
  function pop(anchor, title, entries, draw) {
    popped?.node.remove()
    popped?.anchor.setAttribute('aria-expanded', 'false')
    const same = popped?.anchor === anchor
    popped = null
    if (!anchor || same) return
    const box = el('div', { className: 'b-pop b-float', role: 'group', ariaLabel: title }, ...entries.map(([value, text, on, run]) => {
      const b = el('button', { type: 'button', className: 'icon-btn b-choice', title: text, ariaLabel: text, ariaPressed: String(on), onclick: () => { pop(null); run(value); (props.querySelector(`[data-k="${key}"]`) || canvas).focus({ preventScroll: true }) } }, draw(value, text))
      return b
    })), key = anchor.dataset.k
    node.append(box)
    const a = anchor.getBoundingClientRect(), n = node.getBoundingClientRect(), b = box.getBoundingClientRect()
    box.style.left = clamp(a.left - n.left + a.width / 2 - b.width / 2, 8, n.width - b.width - 8) + 'px'
    box.style.top = (a.top - n.top - b.height - 8 > 8 ? a.top - n.top - b.height - 8 : a.bottom - n.top + 8) + 'px'
    anchor.setAttribute('aria-expanded', 'true')
    popped = { node: box, anchor }
    ;(box.querySelector('[aria-pressed=true]') || box.firstChild).focus({ preventScroll: true })
    box.onkeydown = e => {
      const list = [...box.children], i = list.indexOf(document.activeElement)
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pop(null); anchor.focus() }
      if (e.key.startsWith('Arrow')) { e.preventDefault(); e.stopPropagation(); list[(i + (/Right|Down/.test(e.key) ? 1 : list.length - 1)) % list.length].focus() }
    }
  }
  const drawn = (d, extra = {}) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '-3 -3 30 30'); s.setAttribute('width', 24); s.setAttribute('height', 24); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); for (const [k, v] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...extra })) p.setAttribute(k, v); s.append(p); return s }
  const swatch = (c, paper) => { const s = el('span', { className: 'b-swatch' }); s.style.background = paper ? PAPER[c] : THEMES[S.theme][c][0]; return s }
  let shownFor = ''
  function options() {
    const list = chosen(), type = list.length ? null : tool
    const of = key => (list.length ? list.filter(o => HAS[key].includes(o.type)) : HAS[key].includes(type) ? [styles[type]] : [])
    const set = (key, v) => {
      if (!list.length) { styles[type][key] = v; return refresh() }
      for (const o of list) if (styles[o.type] && key in styles[o.type] && key !== 's') styles[o.type][key] = v
      change({ c: 'Colour', f: 'Fill', sw: 'Line width', s: 'Text size', k: 'Shape', ends: 'Arrows' }[key], S.sel, o => { if (!(key === 'k' || key === 'ends' ? o.type === (key === 'ends' || LINKS[v] ? 'link' : 'shape') : HAS[key].includes(o.type))) return o; const n = { ...o, [key]: v }; return key === 's' && o.type === 'text' ? sizeText(n) : n })
    }
    const out = []
    const choice = (key, label, g, names, draw, value) => out.push(button(g, label, e => pop(e.currentTarget, label, Object.entries(names).map(([v, t]) => [v, t, String(value) === v, x => set(key, key === 'sw' || key === 's' ? +x : x)]), draw)))
    const last = (k, icon2) => { out.at(-1).dataset.k = k; out.at(-1).setAttribute('aria-expanded', 'false'); if (icon2) out.at(-1).replaceChildren(icon2) }
    const kinds = list.length ? list.filter(o => o.type === 'shape') : type === 'shape' ? [styles.shape] : []
    if (kinds.length) { choice('k', 'Shape', 'shape', SHAPES, k => drawn(shapePath(k, 24, 24)), kinds[0].k); last('k', drawn(shapePath(kinds[0].k, 24, 24))) }
    const lines = list.length ? list.filter(o => o.type === 'link') : type === 'link' ? [styles.link] : []
    if (lines.length) {
      choice('k', 'Connector line', 'curve', LINKS, k => drawn({ curve: G.curve, straight: 'M4 18 20 6', elbow: 'M4 18h8V6h8' }[k]), lines[0].k); last('lk')
      choice('ends', 'Arrows', 'heads', ENDS, k => drawn({ end: G.heads, both: 'M5 12h14M14 7l5 5-5 5M10 7l-5 5 5 5', none: 'M4 12h16' }[k]), lines[0].ends); last('ends')
    }
    const c = of('c'), papers = list.length ? list.every(o => o.type === 'note') : type === 'note'
    if (c.length) { choice('c', 'Colour', 'more', COLORS, k => swatch(k, papers), c[0].c); last('c', swatch(c[0].c, papers)) }
    if (of('f').length) { choice('f', 'Fill', 'fill', FILLS, k => drawn('M2 2h20v20H2z', { fill: k === 'none' ? 'none' : 'currentColor', 'fill-opacity': k === 'soft' ? 0.2 : 1 }), of('f')[0].f); last('f') }
    if (of('sw').length) { choice('sw', 'Line width', 'width', WIDTHS, k => drawn('M3 12h18', { 'stroke-width': { 2: 1.5, 4: 3, 8: 6, 16: 11 }[k] }), of('sw')[0].sw); last('sw') }
    if (list.length && of('s').length) { choice('s', 'Text size', 'size', SIZES, k => { const s = el('span', { textContent: 'A', ariaHidden: 'true' }); s.style.fontSize = { 14: 12, 18: 15, 28: 19, 48: 24, 80: 30 }[k] + 'px'; return s }, of('s')[0].s); last('s') }
    if (type === 'pen') out.push(button('marker', 'Highlighter', () => { const p = styles.pen; p.hl = !p.hl; p.sw = p.hl ? 16 : 4; if (p.hl && p.c === 'ink') p.c = 'amber'; refresh() }, { ariaPressed: String(styles.pen.hl) }), button('eraser', 'Eraser (E)', () => setTool('eraser')))
    if (list.some(o => o.type === 'pen' && !o.hl)) out.push(button('tidy', 'Make it clean (K)', tidyUp))
    if (type === 'eraser') out.push(button('pen', 'Back to the pen (P)', () => setTool('pen')))
    if (list.length === 1 && WRITES.includes(list[0].type)) out.push(button('edit', 'Write (Enter)', () => write(list[0])))
    if (list.length > 1) out.push(button('align', 'Line up', e => alignMenu(e.currentTarget), { ariaHasPopup: 'menu' }), list.every(o => o.g && o.g === list[0].g) ? button('group', 'Ungroup (Ctrl+Shift+G)', ungroup, { ariaPressed: 'true' }) : button('group', 'Group (Ctrl+G)', group))
    if (list.length) out.push(button('copy', 'Duplicate (Ctrl+D)', duplicate), button('trash', 'Delete (Del)', remove))
    for (const b of out) b.dataset.k ||= 'b' + b.ariaLabel
    if (!list.length) return out
    // Five choices, the most used for this kind of thing, and one menu with the rest.
    const rank = ['k', 'lk', 'ends', 'bMake it clean', 'c', 'f', 'bLine up', 'bGroup', 'bUngroup', 'bWrite', 'sw', 's', 'bDuplicate']
    const keep = out.filter(b => b.dataset.k !== 'bDelete').sort((a, b) => rank.indexOf(a.dataset.k) - rank.indexOf(b.dataset.k)), rest = keep.splice(4)
    const ICONS = { f: 'grid', sw: 'menu', s: 'form', c: 'spark', ends: 'link', k: 'apps', 'bMake it clean': 'spark' }
    const more = button('more', 'More options', () => ctx.openMenu(more, [...rest.filter(b => ICONS[b.dataset.k]).map(b => ({ text: b.ariaLabel, icon: ICONS[b.dataset.k], run: () => { more.choose = b; b.onclick({ currentTarget: more }) } })), '-', ...itemMenu()]), { ariaHasPopup: 'menu' })
    more.dataset.k = 'more'
    return [...keep, out.at(-1), more]
  }
  function refresh() {
    settle()
    const held = props.contains(document.activeElement) ? document.activeElement.dataset.k : null
    const list = options()
    if (popped && props.contains(popped.anchor)) pop(null)
    props.replaceChildren(...list)
    props.hidden = !list.length || Boolean(editing) || Boolean(gesture?.drags)
    if (held) (props.querySelector(`[data-k="${CSS.escape(held)}"]`) || canvas).focus({ preventScroll: true })
    undoB.disabled = !past.length; redoB.disabled = !future.length
    turnB.hidden = !S.objects.length
    hint.hidden = S.objects.length > 0 || Boolean(editing)
    for (const [t] of TOOLS) toolB[t].ariaPressed = String(t === tool)
    const hidden = TOOLS.find(x => x[0] === tool)[3] === 'more'
    plusB.replaceChildren(glyph(hidden ? tool : 'plus'))
    plusB.ariaPressed = String(hidden)
    label()
    floatProps()
    view.request()
  }
  /** With a mouse the options stand over the selection; on a phone they stay above the tools, near the thumb. */
  function floatProps() {
    const f = wide.matches && S.sel.size && !props.hidden ? frame() || (() => { const l = chosen()[0], b = l && bounds(l, lookup); return b && { x: (b.x + b.x2) / 2, y: (b.y + b.y2) / 2, w: b.x2 - b.x, h: b.y2 - b.y } })() : null
    props.classList.toggle('over', Boolean(f))
    if (!f) return void (props.style.transform = '')
    const box = f.one ? bounds(f.one) : { x: f.x - f.w / 2, y: f.y - f.h / 2, x2: f.x + f.w / 2, y2: f.y + f.h / 2 }
    const a = screen(box), b = screen({ x: box.x2, y: box.y2 }), { w, h } = size(), pw = props.offsetWidth, ph = props.offsetHeight
    // Above, below, right or left of the selection: where it hides the least of the other things.
    const cx = clamp((a.x + b.x) / 2 - pw / 2, 8, Math.max(8, w - pw - 8)), cy = clamp((a.y + b.y) / 2 - ph / 2, 68, h - ph - 80)
    const spots = [[cx, a.y - ph - 40], [cx, b.y + 40], [b.x + 44, cy], [a.x - pw - 44, cy]].filter(([x, y]) => x >= 8 && x + pw <= w - 8 && y >= 64 && y + ph <= h - 72)
    const p0 = world({ sx: 0, sy: 0 }), p1 = world({ sx: w, sy: h }), v = { x: p0.x, y: p0.y, x2: p1.x, y2: p1.y }
    const others = spots.length > 1 ? S.objects.filter(o => o.type !== 'section' && !S.sel.has(o.id)).map(o => [bounds(o, S.map), o.type === 'link' ? 0.15 : 1]).filter(([k]) => meets(k, v)).map(([k, n]) => [screen(k), screen({ x: k.x2, y: k.y2 }), n]) : []
    const hides = ([x, y]) => others.reduce((n, [q, r, f]) => n + f * Math.max(0, Math.min(x + pw, r.x) - Math.max(x, q.x)) * Math.max(0, Math.min(y + ph, r.y) - Math.max(y, q.y)), 0)
    const [x, y] = spots.map(s => [s, hides(s)]).sort((p, q) => p[1] - q[1])[0]?.[0] || [cx, 68]
    props.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  }
  function setTool(t) {
    finish()
    tool = t
    if (t !== 'select') S.sel = new Set()
    over = null
    canvas.style.cursor = CURSOR[t] || 'crosshair'
    refresh()
    if (t !== 'select') tell(words('{0} tool', words(TOOLS.find(x => x[0] === t)[1])))
  }

  // ---------- keyboard ----------
  const walk = by => {
    const list = inOrder(S.objects, S.map)
    if (!list.length) return tell(words('The board is empty'))
    const i = list.findIndex(o => S.sel.has(o.id)), o = list[(i + by + list.length) % list.length]
    select([o.id])
    reveal(o)
  }
  const DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  function keydown(e) {
    const t = e.target
    if (!node.isConnected || document.querySelector('dialog[open]') || !document.getElementById('menu').hidden || (t !== document.body && !node.contains(t)) || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), onBoard = t === canvas || t === document.body
    const run = fn => { e.preventDefault(); e.stopPropagation(); if (e.key !== ' ') abort(); fn() }
    if (mod && !e.altKey) {
      const m = { z: e.shiftKey ? redo : undo, y: redo, a: all, d: duplicate, g: e.shiftKey ? ungroup : group, f: contents, 0: () => zoomTo(1), '=': () => zoomBy(1.25), '+': () => zoomBy(1.25), '-': () => zoomBy(0.8) }[k]
      if (m) return run(m)
      if (DIR[e.key] && onBoard && S.sel.size === 1 && joins(chosen()[0]) && chosen()[0].type !== 'section') return run(() => beside(chosen()[0], ...DIR[e.key]))
      return
    }
    if (e.key === 'Escape') { if (gesture) return run(abort); if (popped) return run(() => pop(null)); if (tool !== 'select') return run(() => setTool('select')); if (S.sel.size) return run(() => { select([]); tell(words('Nothing selected')) }); return }
    if (e.key === '?') return run(keysDialog)
    if (k === 'delete' || k === 'backspace') return run(remove)
    if (onBoard) {
      if (e.key === ' ') return run(() => { if (!space) { space = true; canvas.style.cursor = 'grab' } })
      if (e.key === 'Tab' && S.sel.size && !e.altKey) return run(() => walk(e.shiftKey ? -1 : 1))
      if (e.key === 'Enter') return run(() => {
        if (tool === 'image') return pick.click()
        if (SIZE[tool]) { const m = middleOf(); return put(thing(tool, m.x, m.y)) }
        const [o] = chosen()
        if (!o) return walk(1)
        if (WRITES.includes(o.type)) write(o)
      })
      if (DIR[e.key]) return run(() => {
        const [x, y] = DIR[e.key], n = e.shiftKey ? 24 : 4
        if (!S.sel.size) return setCam({ ...S.cam, x: S.cam.x + (x * (e.shiftKey ? 300 : 60)) / S.cam.z, y: S.cam.y + (y * (e.shiftKey ? 300 : 60)) / S.cam.z })
        if (e.altKey) return change('Resize', S.sel, o => (o.type === 'link' ? o : resized(o, x ? 1 : 0, y ? 1 : 0, { x: o.w / 2 + x * 10, y: o.h / 2 + y * 10 }, ['pen', 'image'].includes(o.type))))
        nudge(x * n, y * n)
      })
    }
    if (e.altKey) return
    if (k === '<' || k === '>') return S.sel.size && run(() => { const f = frame(); if (f) change('Turn', S.sel, o => turned(o, k === '>' ? 15 : -15, f)) })
    const m = { ']': () => order(true), '[': () => order(false), c: connect, k: tidyUp, 1: () => fit(), 0: () => zoomTo(1), '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(0.8), i: () => pick.click() }[k]
    if (m) return run(m)
    const found = !e.shiftKey && TOOLS.find(x => x[2].toLowerCase() === k)
    if (found) run(() => { setTool(found[0]); canvas.focus({ preventScroll: true }) })
  }
  const keyup = e => { if (e.key === ' ' && space) { space = false; canvas.style.cursor = CURSOR[tool] || 'crosshair' } }
  const mine = e => node.isConnected && !document.querySelector('dialog[open]') && (e.target === document.body || node.contains(e.target)) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)
  const oncopy = e => { if (!mine(e) || !copy()) return; e.preventDefault(); e.clipboardData.setData('text/plain', clip.text); if (e.type === 'cut') remove() }
  const onpaste = e => {
    if (!mine(e)) return
    e.preventDefault()
    const pics = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')), text = e.clipboardData.getData('text/plain')
    if (pics.length) return pictures(pics)
    if (clip && (!text || text.replace(/\r/g, '') === clip.text)) return paste()
    if (!text.trim()) return
    // A long text becomes several notes side by side: nothing is cut without a word.
    const m = middleOf(), parts = pieces(text.trim(), 4000), notes = parts.slice(0, 50).map((t, i) => ({ ...thing('note', m.x + (i % 5) * 190, m.y + Math.floor(i / 5) * 190), t }))
    commit('Paste', added(notes), { sel: notes.map(o => o.id) })
    if (parts.length > 1) fit(notes)
    if (parts.length > 50) say('This text is too long for one board. The first 50 notes were added, the rest was left out.')
    else if (parts.length > 1) say('The long text was split into several notes.')
  }
  // Held down with a finger, a button shows its name instead of being pressed.
  let tip = null, tipTimer, tipEnd
  const untip = () => { clearTimeout(tipTimer); clearTimeout(tipEnd); tip?.remove(); tip = null }
  node.addEventListener('pointerdown', e => {
    untip()
    const b = e.target.closest('button[title], a[title]')
    if (!b || e.pointerType === 'mouse') return
    tipTimer = setTimeout(() => {
      tip = el('span', { className: 'b-tip', textContent: b.title.replace(/ \([^()]*\)$/, ''), ariaHidden: 'true' })
      node.append(tip)
      const r = b.getBoundingClientRect(), n = node.getBoundingClientRect()
      tip.style.left = clamp(r.left - n.left + r.width / 2 - tip.offsetWidth / 2, 8, n.width - tip.offsetWidth - 8) + 'px'
      tip.style.top = (r.top - n.top > 48 ? r.top - n.top - tip.offsetHeight - 8 : r.bottom - n.top + 8) + 'px'
      addEventListener('click', c => { c.preventDefault(); c.stopPropagation() }, { capture: true, once: true, signal: AbortSignal.timeout(4000) })
    }, 450)
  })
  for (const t of ['pointerup', 'pointercancel']) node.addEventListener(t, () => { clearTimeout(tipTimer); tipEnd = setTimeout(untip, 700) })
  bar.oncontextmenu = props.oncontextmenu = e => e.preventDefault()
  const away = e => { if (popped && !popped.node.contains(e.target) && !popped.anchor.contains(e.target)) pop(null) }
  const paintTheme = () => { S.theme = themeNow(); refresh() }
  const watch = new MutationObserver(paintTheme), night = matchMedia('(prefers-color-scheme: dark)')
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  const on = [[window, 'keydown', keydown, true], [window, 'keyup', keyup], [document, 'copy', oncopy], [document, 'cut', oncopy], [document, 'paste', onpaste], [document, 'pointerdown', away, true], [window, 'pagehide', leaving], [document, 'visibilitychange', seenOrHidden], [night, 'change', paintTheme], [wide, 'change', refresh]]
  for (const [t, ...a] of on) t.addEventListener(...a)

  if (data.cam) setCam(data.cam)
  else { view.resize(); setCam(S.cam); if (S.objects.length) fit(S.objects, 1, true) }
  setTool('select')
  canvas.focus({ preventScroll: true })
  const api = { id, account, node, get name() { return name }, close() {
    finish()
    if (S.cam !== data.cam) dirty = true
    flush()
    for (const [t, ...a] of on) t.removeEventListener(...a)
    globalThis.visualViewport?.removeEventListener('resize', keyboard)
    watch.disconnect(); view.destroy(); halt()
    deaf()
    node.remove()
    if (active === api) active = null
  } }
  node.board = { S, view, commit, setCam, flush, actions, on: { ctx, office } } // for tests, as Image Studio does
  return api
}
