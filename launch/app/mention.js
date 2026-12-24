// "@" in an OCADE Control task: pick the apps the agent may use, or the whole computer. The apps come from the
// chosen device, which reports its open windows while the Companion runs. Picked apps show as chips; the task is
// sent with them as its scope, and the agent must ask before using anything else.

export const WHOLE_PC = 'Entire PC'

/** Wires the @ list to the message box. `apps()` returns the device's app names; `chips` shows the picks. */
export function mentionMenu(box, anchor, chips, apps, onchange) {
  const menu = document.createElement('ul')
  menu.className = 'slash-menu mention-menu'
  menu.id = 'mention-menu'
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', 'Apps OCADE may use')
  menu.hidden = true
  anchor.append(menu)
  let picked = []
  let items = []
  let active = 0
  const draw = () => {
    chips.replaceChildren(...picked.map(name => {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'scope-chip'
      chip.textContent = '@' + name
      chip.title = 'Remove ' + name
      chip.setAttribute('aria-label', 'Remove ' + name)
      chip.onclick = () => {
        picked = picked.filter(p => p !== name)
        draw()
        onchange(picked)
      }
      return chip
    }))
    chips.hidden = !picked.length
  }
  const close = () => (menu.hidden = true)
  const pick = i => {
    const name = items[i]
    box.value = box.value.replace(/(^|\s)@[^@\s]*$/, '$1')
    picked = name === WHOLE_PC ? [WHOLE_PC] : [...picked.filter(p => p !== WHOLE_PC && p !== name), name]
    draw()
    onchange(picked)
    close()
    box.dispatchEvent(new Event('input'))
    box.focus()
  }
  const show = () => {
    menu.replaceChildren(...items.map((name, i) => {
      const li = document.createElement('li')
      li.setAttribute('role', 'option')
      li.setAttribute('aria-selected', String(i === active))
      li.textContent = name === WHOLE_PC ? `${WHOLE_PC} · every app` : name
      li.onpointerdown = e => {
        e.preventDefault()
        pick(i)
      }
      return li
    }))
  }
  box.addEventListener('input', () => {
    const m = /(?:^|\s)@([^@\s]*)$/.exec(box.value)
    if (!m || box.dataset.mentions !== 'on') return close()
    const q = m[1].toLowerCase()
    items = [WHOLE_PC, ...apps()].filter(n => n.toLowerCase().includes(q)).slice(0, 12)
    if (!items.length) return close()
    active = 0
    menu.hidden = false
    show()
  })
  box.addEventListener('keydown', e => {
    if (menu.hidden) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopImmediatePropagation()
      active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length
      show()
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
  return {
    scope: () => (picked.length && !picked.includes(WHOLE_PC) ? [...picked] : null),
    /** The picks as they are shown, to keep with a draft, and back again. */
    picked: () => [...picked],
    set: names => {
      picked = names
      draw()
    },
    reset: () => {
      picked = []
      draw()
      onchange(picked)
    }
  }
}
