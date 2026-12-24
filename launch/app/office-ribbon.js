// The command bar of Sheets, Docs and Slides: tabs in the order people know, one calm row of commands, and "More
// commands" with whatever is rare or does not fit. On a phone it is a bar at the bottom with the commands for what is
// selected; "More commands" opens the rest above it.
const NS = 'http://www.w3.org/2000/svg'
// Line icons on a 24 px grid, drawn like icons.js; the names are the commands' own labels.
const PATHS = {
  Undo: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3', Redo: 'm15 7 4 4-4 4M19 11h-9a5 5 0 0 0 0 10h3',
  Cut: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12', Copy: 'M9 9h11v11H9zM5 15H4V4h11v1', Paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM9 12h6M9 16h4',
  'Format painter': 'M5 4h12v5H5zM17 6h3v6h-9v3M9 15h4v6H9z', 'Fill colour': 'm5 12 7-7 7 7-7 7zM8 3l4 4M5 12h14M20 16s2 2.2 2 3.5a2 2 0 0 1-4 0C18 18.200 20 16 20 16z', Borders: 'M4 4h16v16H4zM12 4v16M4 12h16',
  'Align left': 'M4 6h16M4 10h10M4 14h16M4 18h10', Center: 'M4 6h16M7 10h10M4 14h16M7 18h10', 'Align right': 'M4 6h16M10 10h10M4 14h16M10 18h10', Justify: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  Top: 'M4 4h16M12 20V9M8 12l4-4 4 4', Middle: 'M4 12h16M12 3v5M9.500 5.500 12 8l2.500-2.500M12 21v-5M9.500 18.500 12 16l2.500 2.500', Bottom: 'M4 20h16M12 4v11M8 12l4 4 4-4',
  'Wrap text': 'M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 15l-3 3 3 3M4 18h4', 'Merge & center': 'M4 5h16v14H4zM4 12h4M20 12h-4M7 9.500 9.500 12 7 14.500M17 9.500 14.500 12l2.500 2.500', Indent: 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3 3-3 3', Outdent: 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9l-3 3 3 3',
  Percent: 'M19 5 5 19M7.500 10a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM16.500 19a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', AutoSum: 'M18 7V4H6l7 8-7 8h12v-3',
  'Sort A to Z': 'M7 4v16M4 17l3 3 3-3M14 10l3-7 3 7M15 8h4M14 14h6l-6 7h6', 'Sort Z to A': 'M7 20V4M4 7l3-3 3 3M14 3h6l-6 7h6M14 21l3-7 3 7M15 19h4', Filter: 'M4 5h16l-6 8v6l-4 2v-8z', Find: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4', Replace: 'M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3',
  Column: 'M4 20h16M7 20v-7M12 20V5M17 20v-10', Bar: 'M4 4v16M4 7h7M4 12h15M4 17h10', Line: 'M4 20h16M4 15l5-5 4 3 7-8', Area: 'M4 20V14l5-5 4 3 7-7v15z', Pie: 'M12 3v9h9a9 9 0 1 1-9-9zM15 3.500A9 9 0 0 1 20.500 9H15z', Doughnut: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 3v6', Scatter: 'M4 4v16h16M9 14v.01M13 9v.01M17 12v.01M15 16v.01M8 8v.01', Chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-10',
  Table: 'M4 5h16v14H4zM4 10h16M10 5v14', 'Summary table': 'M4 5h16v14H4zM4 10h16M10 5v14M13 14.500h4', 'Format as table': 'M4 5h16v14H4zM4 9h16M4 14h16M9 5v14M4 7h16', Picture: 'M4 5h16v14H4zM8.500 11a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM4 17l5-4 3 2 4-4 4 4', Link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1',
  Note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 8h8M8 12h5', Comment: 'M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5', 'New comment': 'M4 5h16v11H10l-4 4v-4H4zM12 8v5M9.500 10.500h5', 'New note': 'M5 4h14v11l-5 5H5zM14 20v-5h5M12 8v5M9.500 10.500h5', Date: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  'Freeze panes': 'M4 4h16v16H4zM4 9h16M9 4v16M4 4l5 5', Print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', 'Insert row': 'M4 4h16v5H4zM4 15h16v5H4zM12 10.500v3', 'Insert column': 'M4 4h5v16H4zM15 4h5v16h-5zM10.500 12h3', 'Delete row': 'M4 9h16v6H4zM9 19l6 0M9 5h6', 'Delete column': 'M9 4h6v16H9zM5 9v6M19 9v6',
  Bullets: 'M9 6h11M9 12h11M9 18h11M4.500 6v.01M4.500 12v.01M4.500 18v.01', Numbering: 'M10 6h10M10 12h10M10 18h10M4 4.500 5.500 4v4M4 11h2.500L4 14h2.500M4 16.500h2.500V20H4M5 18.200h1.500', Checklist: 'M11 6h9M11 12h9M11 18h9M3.500 6l1.500 1.500L8 4.500M3.500 12l1.500 1.500L8 10.500M3.500 18l1.500 1.500L8 16.500',
  'Increase indent': 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3 3-3 3', 'Decrease indent': 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9l-3 3 3 3', 'Clear formatting': 'M6 5h12M12 5v5M4 20 20 4M12 14v6', Highlight: 'm4 20 4-1L19 8l-3-3L5 16zM13 8l3 3M12 20h8',
  'Page break': 'M6 3h12v6M6 21h12v-6M6 9V3M6 15v6M3 12h2M8 12h3M13 12h3M18 12h3', 'Text box': 'M4 5h16v14H4zM9 9h6M12 9v6', 'Duplicate slide': 'M8 8h12v9H8zM16 5H4v9', 'Delete slide': 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', Duplicate: 'M8 8h12v12H8zM16 5V4H4v12h1', Delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', 'Delete chart': 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  'Bring to front': 'M8 8h8v8H8zM4 12V4h8M20 12v8h-8', 'Send to back': 'M4 4h8v8H4zM12 12h8v8h-8zM16 8V5M8 16v3', 'From beginning': 'M7 4v16l13-8zM4 4v16', 'From current slide': 'M6 4v16l13-8z', 'Presenter view': 'M3 4h18v12H3zM12 16v4M8 20h8M10 7.500v5l4-2.500z', 'More decimals': 'M4 17v.01M8 8h2.500v9H8zM13.500 8H16v9h-2.500zM18 4h4M20 2v4', 'Fewer decimals': 'M4 17v.01M8 8h2.500v9H8zM17 4h4', 'Page numbers': 'M6 3h12v18H6zM10 17h4', Footnote: 'M5 5h9M5 9h9M5 13h6M17 12v7M15 13.500 17 12M4 20h16', 'Table of contents': 'M4 6h9M4 12h9M4 18h9M17 6h3M17 12h3M17 18h3', Rupees: 'M7 4h10M7 8h10M7 4c8 0 8 8 0 8l7 8', Fill: 'm5 12 7-7 7 7-7 7zM8 3l4 4M5 12h14M20 16s2 2.200 2 3.500a2 2 0 0 1-4 0C18 18.200 20 16 20 16z', Outline: 'M4 4h16v16H4z', 'Slide sorter': 'M4 5h6v5H4zM14 5h6v5h-6zM4 14h6v5H4zM14 14h6v5h-6z', 'More commands': 'M5 12v.01M12 12v.01M19 12v.01'
}
// Letters people know from every editor say more than a drawing.
const LETTERS = { Bold: ['B', 'font-weight:750'], Italic: ['I', 'font-style:italic;font-family:Georgia,serif'], Underline: ['U', 'text-decoration:underline'], Strikethrough: ['S', 'text-decoration:line-through'], Superscript: ['x²', ''], Subscript: ['x₂', ''], Currency: ['$', ''], Comma: [',', 'font-weight:750'], 'Insert function': ['fx', 'font-style:italic;font-family:Georgia,serif'] }

/** The picture of a command, or null when its name is the better label. */
export function commandIcon(label, size = 18) {
  if (LETTERS[label]) { const s = document.createElement('span'); s.className = 'rb-letter'; s.textContent = LETTERS[label][0]; s.style.cssText = LETTERS[label][1]; return s }
  if (!PATHS[label]) return null
  const svg = document.createElementNS(NS, 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': label === 'More commands' ? 2.6 : 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  const p = document.createElementNS(NS, 'path')
  p.setAttribute('d', PATHS[label])
  svg.append(p)
  return svg
}
/** What a command button shows: its picture, or its name. */
export const face = label => commandIcon(label) || label

/** A named set of commands. `rare` sets wait under "More commands" even when there is room. */
export const makeGroup = el => (name, ...items) => {
  const rare = items[0] === 'rare'
  if (rare) items.shift()
  return el('div', { className: 'rb-group' + (rare ? ' rare' : ''), role: 'group', ariaLabel: name }, el('div', { className: 'rb-items' }, ...items), el('div', { className: 'rb-name', textContent: name }))
}

const PHONE = '(max-width: 720px)'
/**
 * Draws the bar into `node`. `tabs` is { name: () => [group, …] }; `phone(kind)` returns the few controls for what is
 * selected. Returns { draw, context, go }: redraw, say what is selected now, open a tab.
 */
export function makeRibbon({ el, node, tabs, start = 'Home', phone }) {
  let tab = start
  let kind = null
  let open = false
  const small = matchMedia(PHONE)
  const list = el('div', { className: 'rb-tabs', role: 'tablist', ariaLabel: 'Command tabs' })
  const row = el('div', { className: 'rb-row' })
  const panel = el('div', { className: 'rb-more', hidden: true })
  const more = el('button', { type: 'button', className: 'rb rb-more-button', ariaLabel: 'More commands', title: 'More commands', ariaHasPopup: 'true', onclick: () => show(!open) }, face('More commands'))
  const body = el('div', { className: 'rb-body' }, row, more, panel)
  const show = on => { open = on; panel.hidden = !on; more.ariaExpanded = String(on); if (small.matches) list.hidden = !on }
  /** Puts the groups that fit in the row, the rest in the panel. */
  const fit = () => {
    if (!node.isConnected || small.matches) return
    const groups = [...row.children, ...panel.children].sort((a, b) => a.order - b.order)
    row.append(...groups.filter(g => !g.classList.contains('rare')))
    panel.append(...groups.filter(g => g.classList.contains('rare')))
    more.hidden = false
    while (row.scrollWidth > row.clientWidth + 1 && row.children.length > 1) panel.prepend(row.lastElementChild)
    more.hidden = !panel.children.length
    if (more.hidden) show(false)
  }
  const draw = () => {
    node.classList.toggle('phone', small.matches)
    const focused = list.contains(document.activeElement)
    list.replaceChildren(...Object.keys(tabs).map(t => el('button', { type: 'button', role: 'tab', ariaSelected: String(t === tab), tabIndex: t === tab ? 0 : -1, textContent: t, onclick: () => { tab = t; if (!small.matches) open = false; draw() } })))
    if (focused) list.querySelector('[aria-selected=true]').focus()
    const groups = tabs[tab]().flat().filter(g => g?.nodeType)
    groups.forEach((g, i) => { g.order = i })
    if (small.matches) { row.replaceChildren(...phone(kind)); panel.replaceChildren(...groups); more.hidden = false; node.replaceChildren(list, body) } else { row.replaceChildren(...groups); panel.replaceChildren(); node.replaceChildren(list, body); list.hidden = false; fit() }
    show(open)
  }
  // Arrow keys move between tabs, as in every tab list.
  list.addEventListener('keydown', e => {
    const names = Object.keys(tabs)
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    tab = names[(names.indexOf(tab) + step + names.length) % names.length]
    draw()
    list.querySelector('[aria-selected=true]').focus()
  })
  node.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { e.stopPropagation(); show(false); more.focus() } })
  const away = e => { if (!node.isConnected) return document.removeEventListener('pointerdown', away); if (open && !node.contains(e.target) && !e.target.closest('dialog, .menu')) show(false) }
  document.addEventListener('pointerdown', away)
  small.addEventListener('change', () => node.isConnected && draw())
  new ResizeObserver(fit).observe(node)
  return { draw, go: t => { tab = t; draw() }, tab: () => tab, context: k => { if (k === kind) return; kind = k; if (small.matches && node.isConnected && !open) draw() } }
}
