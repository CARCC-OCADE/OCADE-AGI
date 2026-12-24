// Slash commands in the message box: type "/" to see them, arrows to choose, Tab or Enter to complete.
// The list is data; app.js supplies what each command does, so this file only draws and parses.

export const COMMANDS = [
  ['plan', 'what to plan', 'Make a step-by-step plan first'],
  ['goal', 'the goal', 'Work toward a goal until it is done'],
  ['control', 'the task', 'Hand a task to OCADE Control'],
  ['search', 'the question', 'Answer with a web search'],
  ['compact', '', 'Summarise this chat to free up context'],
  ['tone', 'friendly | professional | strict | romantic | debate | default', 'Change how OCADE talks'],
  ['lang', 'language', 'Change the app and reply language'],
  ['image', 'what it shows', 'Make a picture'],
  ['video', 'what it shows', 'Make a short video'],
  ['doc', 'what it says', 'Write a document'],
  ['sheet', 'what it holds', 'Make a spreadsheet'],
  ['slides', 'what they are about', 'Make slides'],
  ['code', 'what to build', 'Make a small app or page'],
  ['temp', '', 'Start or end a temporary chat'],
  ['new', '', 'Start a new chat'],
  ['help', '', 'Show keyboard shortcuts']
]

/** "/plan a trip" -> { name: 'plan', arg: 'a trip' }; null when the text is not a known command. */
export function parse(text) {
  const m = /^\/(\w+)(?:\s+([\s\S]*))?$/.exec(text.trim())
  if (!m || !COMMANDS.some(([n]) => n === m[1].toLowerCase())) return null
  return { name: m[1].toLowerCase(), arg: (m[2] || '').trim() }
}

/** Wires the popup to a textarea. Returns nothing; the menu shows while the box holds only "/word". */
export function slashMenu(box, anchor) {
  const menu = document.createElement('ul')
  menu.className = 'slash-menu'
  menu.id = 'slash-menu'
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', 'Commands')
  menu.hidden = true
  anchor.append(menu)
  box.setAttribute('aria-controls', 'slash-menu')
  let items = []
  let active = 0
  const close = () => {
    menu.hidden = true
    box.removeAttribute('aria-activedescendant')
  }
  const pick = i => {
    const [name, hint] = items[i]
    box.value = '/' + name + (hint ? ' ' : '')
    box.dispatchEvent(new Event('input'))
    close()
    box.focus()
  }
  const draw = () => {
    menu.replaceChildren(...items.map(([name, hint, about], i) => {
      const li = document.createElement('li')
      li.id = 'slash-' + name
      li.setAttribute('role', 'option')
      li.setAttribute('aria-selected', String(i === active))
      li.innerHTML = '<strong></strong> <span></span> <small></small>'
      li.children[0].textContent = '/' + name
      li.children[1].textContent = hint
      li.children[2].textContent = about
      li.onpointerdown = e => {
        e.preventDefault()
        pick(i)
      }
      return li
    }))
    box.setAttribute('aria-activedescendant', items[active] ? 'slash-' + items[active][0] : '')
  }
  box.addEventListener('input', () => {
    const m = /^\/(\w*)$/.exec(box.value)
    items = m ? COMMANDS.filter(([n]) => n.startsWith(m[1].toLowerCase())) : []
    if (!items.length) return close()
    active = 0
    menu.hidden = false
    draw()
  })
  box.addEventListener('keydown', e => {
    if (menu.hidden) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopImmediatePropagation()
      active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length
      draw()
    } else if (e.key === 'Enter' && box.value.toLowerCase() === '/' + items[active][0]) {
      close() // a complete command: Enter runs it
    } else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      pick(active)
    } else if (e.key === 'Escape') {
      e.stopImmediatePropagation()
      close()
    }
  }, true)
  box.addEventListener('blur', () => setTimeout(close, 100))
}
