// The door to the whiteboard: its code (/app-board.js) is fetched the first time a board is opened, then stays loaded.
import { make, store } from './office-home.js'
import { THEMES, layoutSlide, newDeck, renderSlide } from './office-slides.js'
import { sanitize, setHtml } from './office-doc.js'

// What the board needs from Docs and Slides, which the app already has.
const office = { make, store, THEMES, layoutSlide, newDeck, renderSlide, sanitize, setHtml }
let module
export async function boardPage(root, ctx) {
  const here = ctx.state.route, { el } = ctx
  const wait = el('div', { className: 'page-in', ariaLabel: 'Opening the board' }, el('div', { className: 'skeleton' }), el('div', { className: 'skeleton' }))
  root.append(wait)
  try {
    const { boardPage: open } = await (module ??= import(new URL('/app-board.js' + new URL(import.meta.url).search, location.origin).href))
    if (ctx.state.route !== here) return
    wait.remove()
    await open(root, ctx, office)
  } catch (e) {
    module = null
    console.warn('Board', e)
    if (ctx.state.route !== here) return
    root.replaceChildren(el('div', { className: 'page-in' }, el('div', { className: 'empty-state' }, el('strong', { textContent: 'The board could not be opened' }), el('p', { textContent: 'Check your connection, then try again. Your boards are safe on this device.' }),
      el('button', { type: 'button', className: 'btn primary', textContent: 'Try again', onclick: () => ctx.refresh() }))))
  }
}
