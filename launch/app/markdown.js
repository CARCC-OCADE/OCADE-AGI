// Markdown to DOM for model answers. Builds nodes with textContent only, never HTML strings, so an
// answer can contain any text without becoming markup. Links are limited to http(s) and mailto.
const h = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}
const SAFE_URL = /^(https?:|mailto:)/i

/** Bold, italic, inline code, inline math, links and bare URLs inside one line. */
export function inline(text, parent) {
  const re = /(`[^`]+`)|(\$[^$\n]+\$)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))|(https?:\/\/[^\s)<]+)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) parent.append(text.slice(last, m.index))
    const t = m[0]
    if (m[1]) parent.append(h('code', '', t.slice(1, -1)))
    else if (m[2]) parent.append(h('span', 'math', t.slice(1, -1)))
    else if (m[3]) inline(t.slice(2, -2), parent.appendChild(h('strong')))
    else if (m[4]) inline(t.slice(1, -1), parent.appendChild(h('em')))
    else {
      const [label, href] = m[5] ? [t.slice(1, t.indexOf('](')), t.slice(t.indexOf('](') + 2, -1)] : [t, t]
      if (!SAFE_URL.test(href)) parent.append(label)
      else {
        const a = h('a', '', label)
        a.href = href
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        parent.append(a)
      }
    }
    last = m.index + t.length
  }
  if (last < text.length) parent.append(text.slice(last))
  return parent
}

const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

// Code that can be seen, not just read: these blocks get an "Open in canvas" button.
const VISUAL = new Set(['html', 'svg', 'xml'])

/** Renders markdown into a fragment. `onCopy(text)` backs each code block's copy button; `onOpen(code, lang)`,
 * when given, opens HTML and SVG blocks in the canvas beside the chat. */
/** The words of a text without its Markdown signs, on one line. */
export function plain(src) {
  const box = document.createElement('div')
  box.append(render(src))
  for (const bar of box.querySelectorAll('figcaption')) bar.remove()
  for (const block of box.querySelectorAll('p, li, h3, h4, h5, h6, td, th, pre, blockquote')) block.append(' ')
  return box.textContent.replace(/\s+/g, ' ').trim()
}
export function render(src, onCopy, onOpen) {
  const out = document.createDocumentFragment()
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  let para = []
  const flush = () => {
    if (para.length) out.append(inline(para.join('\n'), h('p')))
    para = []
  }
  while (i < lines.length) {
    const line = lines[i]
    const fence = /^\s*```\s*([\w+#.-]*)/.exec(line)
    if (fence) {
      flush()
      const body = []
      i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++])
      i++
      const code = body.join('\n')
      const box = h('figure', 'codeblock')
      const bar = h('figcaption', '', fence[1] || 'code')
      const copy = h('button', 'link-btn', 'Copy code')
      copy.type = 'button'
      copy.onclick = () => onCopy?.(code, copy)
      const lang = (fence[1] || '').toLowerCase()
      if (onOpen && (VISUAL.has(lang) || (!lang && /^\s*<(!doctype|html|svg)\b/i.test(code)))) {
        const view = h('button', 'link-btn', 'Open in canvas')
        view.type = 'button'
        view.onclick = () => onOpen(code, lang || 'html')
        bar.append(view)
      }
      bar.append(copy)
      const pre = h('pre')
      pre.append(h('code', '', code))
      box.append(bar, pre)
      out.append(box)
      continue
    }
    if (/^\s*\$\$/.test(line)) {
      flush()
      const body = [line.replace(/^\s*\$\$/, '')]
      while (!/\$\$\s*$/.test(body.at(-1)) && i + 1 < lines.length) body.push(lines[++i])
      i++
      out.append(h('div', 'math block', body.join('\n').replace(/\$\$\s*$/, '').trim()))
      continue
    }
    if (/^\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    const heading = /^(#{1,4})\s+(.*)/.exec(line)
    if (heading) {
      flush()
      out.append(inline(heading[2], h('h' + Math.min(6, heading[1].length + 2))))
      i++
      continue
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flush()
      out.append(h('hr'))
      i++
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1] || '')) {
      flush()
      const wrap = h('div', 'table')
      const table = h('table')
      const head = h('tr')
      for (const c of cells(line)) head.append(inline(c, h('th')))
      table.appendChild(h('thead')).append(head)
      const body = table.appendChild(h('tbody'))
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const tr = body.appendChild(h('tr'))
        for (const c of cells(lines[i++])) tr.append(inline(c, h('td')))
      }
      wrap.append(table)
      out.append(wrap)
      continue
    }
    const item = /^\s*([-*+]|\d+[.)])\s+(.*)/.exec(line)
    if (item) {
      flush()
      const list = h(/\d/.test(item[1]) ? 'ol' : 'ul')
      while (i < lines.length) {
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)/.exec(lines[i])
        if (!m) break
        list.append(inline(m[2], h('li')))
        i++
      }
      out.append(list)
      continue
    }
    if (/^\s*>/.test(line)) {
      flush()
      const quote = []
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''))
      out.append(inline(quote.join('\n'), h('blockquote')))
      continue
    }
    para.push(line)
    i++
  }
  flush()
  return out
}
