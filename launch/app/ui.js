// Shared parts for every section, so a screen shows few buttons and still offers every action. launch/DESIGN.md says when.
// An action is { text, run, icon, keys: 'Ctrl+Shift+E', main, danger, disabled }; `run` may return a promise.
import { icon } from './icons.js'

const MAC = /Mac|iPhone|iPad/.test(navigator.platform)
/** 'Ctrl+Shift+E' as this computer writes it. */
export const keyLabel = keys => (MAC ? keys.replace('Ctrl', '⌘').replace('Shift', '⇧').replace('Alt', '⌥').replaceAll('+', '') : keys)
function pressed(e, keys) {
  const parts = keys.toLowerCase().split('+')
  return e.key?.toLowerCase() === parts.at(-1) && (e.ctrlKey || e.metaKey) === parts.includes('ctrl') && e.shiftKey === parts.includes('shift') && e.altKey === parts.includes('alt')
}

/** A row of actions: the main one, the first two others, and "More" with the rest. On a phone the others go to More too. */
export function actions(ctx, list) {
  const { el, iconButton } = ctx
  const all = list.filter(Boolean)
  const main = all.find(a => a.main)
  const rest = all.filter(a => a !== main)
  // Deleting is never one slip away from the main button.
  const beside = rest.filter(a => !a.danger).slice(0, 2)
  const start = async (a, button) => {
    if (a.disabled || button?.ariaBusy === 'true') return
    if (button) button.ariaBusy = 'true'
    try { await a.run() } catch (e) { ctx.say(e.message) } finally { if (button) button.ariaBusy = 'false' }
  }
  const draw = (a, cls) => {
    const b = el('button', { type: 'button', className: 'btn ' + cls, disabled: Boolean(a.disabled), title: a.keys ? `${a.text} (${keyLabel(a.keys)})` : undefined, onclick: () => start(a, b) }, a.icon ? icon(a.icon, 16) : '', a.text)
    a.button = b
    return b
  }
  const more = iconButton('more', 'More actions', e => ctx.openMenu(e.currentTarget, rest.filter(a => !a.button?.checkVisibility()).map(a => ({ ...a, run: () => start(a) }))), { ariaHasPopup: 'menu' })
  const bar = el('div', { className: 'act' + (rest.length > beside.length ? ' has-more' : '') }, main ? draw(main, 'primary') : '', ...beside.map(a => draw(a, 'other')), rest.length ? more : '')
  const onkey = e => {
    if (!bar.isConnected) return removeEventListener('keydown', onkey)
    const hit = !e.defaultPrevented && !document.querySelector('dialog[open]') && all.find(a => a.keys && pressed(e, a.keys))
    if (hit) { e.preventDefault(); start(hit, hit.button) }
  }
  if (all.some(a => a.keys)) addEventListener('keydown', onkey)
  return bar
}

/** The menu of one thing: right click, long press, the menu key or Shift+F10. `list` is called each time. Selected text and
    what matches `except` keep the browser's own menu. */
export function contextMenu(ctx, node, list, except) {
  let timer
  node.classList.add('has-menu')
  const own = e => (except && e.target.closest(except)) || (except && String(getSelection()))
  const open = at => ctx.openMenu(node.matches('a, button') ? node : node.querySelector('a, button') || node, list(), at)
  node.addEventListener('contextmenu', e => {
    if (own(e)) return
    e.preventDefault()
    open(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : null) // no place: it came from the keyboard
  })
  // iPhones send no contextmenu event for a long press.
  const stop = () => clearTimeout(timer)
  node.addEventListener('touchstart', e => {
    const { clientX: x, clientY: y } = e.touches[0]
    stop()
    if (own(e)) return
    timer = setTimeout(() => {
      addEventListener('click', c => { c.preventDefault(); c.stopPropagation() }, { capture: true, once: true, signal: AbortSignal.timeout(800) }) // the tap that ends the press opens nothing
      open({ x, y })
    }, 500)
  }, { passive: true })
  for (const type of ['touchend', 'touchmove', 'touchcancel']) node.addEventListener(type, stop, { passive: true })
  return node
}
