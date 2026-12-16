// The canvas: an HTML or SVG answer opens beside the chat as a live page you can edit, like Claude's artifacts
// and ChatGPT's canvas. The page runs in /canvas inside a sandboxed frame with no origin of its own: it cannot
// read this app's storage, cookies or account, and its own CSP lets it reach nothing on the network.
const node = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props)
  n.append(...kids)
  return n
}

let panel = null

function page(code, lang) {
  return lang === 'svg' && !/^\s*<!doctype|<html/i.test(code)
    ? `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100%}</style>${code}`
    : code
}

function show(frame, html) {
  frame.onload = () => frame.contentWindow?.postMessage({ html }, '*')
  frame.src = '/canvas?' + Date.now() // a fresh document each time, so old scripts never linger
}

/** Opens `code` in the canvas; returns the panel element. */
export function openCanvas(code, lang = 'html') {
  panel?.remove()
  const frame = node('iframe', { title: 'Canvas preview', className: 'canvas-frame' })
  frame.setAttribute('sandbox', 'allow-scripts allow-modals')
  const editor = node('textarea', { className: 'canvas-code', value: code, spellcheck: false, ariaLabel: 'Canvas code' })
  editor.hidden = true
  let timer
  editor.oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(() => show(frame, page(editor.value, lang)), 350)
  }
  const tab = (label, showCode) => {
    const b = node('button', { type: 'button', role: 'tab', textContent: label })
    b.setAttribute('aria-selected', String(!showCode))
    b.onclick = () => {
      editor.hidden = !showCode
      frame.hidden = showCode
      for (const t of b.parentNode.children) t.setAttribute('aria-selected', String(t === b))
    }
    return b
  }
  const download = node('button', { type: 'button', className: 'link-btn', textContent: 'Download' })
  download.onclick = () => {
    const a = node('a', { href: URL.createObjectURL(new Blob([editor.value], { type: lang === 'svg' ? 'image/svg+xml' : 'text/html' })),
      download: 'canvas.' + (lang === 'svg' ? 'svg' : 'html') })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const close = node('button', { type: 'button', className: 'icon-btn canvas-close', ariaLabel: 'Close canvas', textContent: '×' })
  close.onclick = () => closeCanvas()
  const tabs = node('div', { className: 'canvas-tabs', role: 'tablist', ariaLabel: 'Canvas view' }, tab('Preview', false), tab('Code', true))
  panel = node('aside', { className: 'canvas', ariaLabel: 'Canvas' },
    node('header', { className: 'canvas-bar' }, node('strong', { textContent: 'Canvas' }), tabs, download, close),
    frame, editor)
  panel.onkeydown = e => e.key === 'Escape' && closeCanvas()
  document.body.append(panel)
  document.body.classList.add('with-canvas')
  show(frame, page(code, lang))
  close.focus()
  return panel
}

export function closeCanvas() {
  panel?.remove()
  panel = null
  document.body.classList.remove('with-canvas')
}
