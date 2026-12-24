// Documents without a screen: the sanitiser every document passes (no scripts, no event handlers, no remote content), styles
// that work under the page's security policy, printing, and Markdown in and out.
const SAFE_TAGS = new Set(['P', 'DIV', 'SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUP', 'SUB', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'HR', 'MARK', 'INS', 'DEL', 'FIGURE', 'FIGCAPTION', 'SECTION', 'NAV', 'FONT', 'SMALL', 'CAPTION'])
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TEMPLATE', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'BASE', 'FRAME', 'FRAMESET', 'AUDIO', 'VIDEO', 'SOURCE', 'TITLE', 'HEAD'])
const SAFE_CSS = ['text-shadow', 'letter-spacing', 'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'line-height', 'margin-left', 'padding-left', 'width', 'height', 'vertical-align', 'text-indent', 'margin-bottom']
const CLASSES = new Set(['page-break', 'cmt', 'checklist', 'footnote-ref', 'footnotes', 'toc', 'resolved', 'field', 'merge', 'cite', 'bibliography', 'columns-2', 'columns-3', 'dropcap', 'textbox', 'wordart', 'equation', 'caption', 'tof', 'xref', 'index-entry', 'doc-index', 'section-start', 'doc-title', 'doc-subtitle', 'float-left', 'float-right'])

/** "color: red; font-size:12pt" -> { color: 'red', 'font-size': '12pt' } (read from the attribute text, so it works
 * in inert documents and under the page's content security policy). */
export function parseCss(text) {
  const out = {}
  for (const part of String(text || '').split(';')) { const i = part.indexOf(':'); if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim() }
  return out
}
/** Camel-cased styles of an element from its style attribute: { fontWeight, color, … }. */
export const cssOf = n => Object.fromEntries(Object.entries(parseCss(n.getAttribute?.('style') || n.getAttribute?.('data-style'))).map(([k, v]) => [k.replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]))

// This page forbids inline style attributes in parsed HTML (CSP style-src 'self'), so styles travel as data-style
// and are applied through the CSS object model, which the policy allows.
/** Sanitised HTML ready for innerHTML/insertHTML on this page. */
export function live(html) {
  const doc = new DOMParser().parseFromString(`<body>${sanitize(html)}</body>`, 'text/html')
  for (const n of doc.body.querySelectorAll('[style]')) { n.setAttribute('data-style', n.getAttribute('style')); n.removeAttribute('style') }
  return doc.body.innerHTML
}
export function hydrate(root) { for (const n of root.querySelectorAll('[data-style]')) { n.style.cssText = n.dataset.style; n.removeAttribute('data-style') } }
export function setHtml(node, html) { node.innerHTML = live(html); hydrate(node) }

/** Prints HTML (Save as PDF in the dialog) from a hidden frame; styles go in through CSSOM, nothing is uploaded. */
export function printHtml(html, title, css = '') {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'
  document.body.append(frame)
  const doc = frame.contentDocument
  doc.title = title || 'OCADE'
  const sheet = new frame.contentWindow.CSSStyleSheet()
  sheet.replaceSync('body{font:11pt/1.5 Calibri,Carlito,system-ui,sans-serif;margin:0;color:#111}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 6px}img{max-width:100%}h1,h2,h3{color:#1f3864}@page{margin:16mm}' + css)
  doc.adoptedStyleSheets = [sheet]
  doc.body.innerHTML = live(html)
  hydrate(doc.body)
  frame.contentWindow.focus()
  frame.contentWindow.print()
  setTimeout(() => frame.remove(), 60_000)
}

/** Keeps only harmless markup: allowed tags, attributes and CSS; links to http(s)/mailto/#; pictures as data: or https:. */
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const clean = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 8) { n.remove(); continue }
      if (n.nodeType !== 1) continue
      if (DROP.has(n.tagName) || n.classList.contains('pg-gap')) { n.remove(); continue }
      clean(n)
      if (!SAFE_TAGS.has(n.tagName)) { n.replaceWith(...n.childNodes); continue }
      for (const a of [...n.attributes]) {
        const name = a.name.toLowerCase()
        const v = a.value
        const keep =
          name === 'href' ? /^(https?:|mailto:|#)/i.test(v.trim()) :
            name === 'src' ? /^(data:image\/(png|jpe?g|gif|webp);base64,|https:)/i.test(v.trim()) :
              name === 'style' || name === 'data-style' ? true :
                name === 'class' ? true :
                  ['alt', 'colspan', 'rowspan', 'width', 'height', 'title', 'id', 'color', 'face', 'start', 'data-comment', 'data-change', 'data-author', 'data-time', 'data-checked', 'data-note', 'data-field', 'data-source'].includes(name) ||
                  (name === 'contenteditable' && n.classList.contains('page-break'))
        if (name === 'contenteditable' && (n.classList.contains('field') || n.classList.contains('merge') || n.classList.contains('cite'))) continue
        if (!keep) { n.removeAttribute(a.name); continue }
        if (name === 'style' || name === 'data-style') {
          n.removeAttribute(a.name)
          const out = Object.entries(parseCss(v)).filter(([prop, val]) => SAFE_CSS.includes(prop) && val && !/url\(|expression|javascript:|[<>]/i.test(val)).map(([prop, val]) => `${prop}:${val}`)
          if (out.length) n.setAttribute('style', [n.getAttribute('style'), ...out].filter(Boolean).join(';'))
        }
        if (name === 'class') { const cls = v.split(/\s+/).filter(c => CLASSES.has(c)); if (cls.length) n.setAttribute('class', cls.join(' ')); else n.removeAttribute('class') }
        if (name === 'id' && !/^(fn|h)-[\w-]{1,40}$/.test(v)) n.removeAttribute('id')
      }
      if (n.tagName === 'A' && n.getAttribute('href') && !n.getAttribute('href').startsWith('#')) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer') }
    }
  }
  clean(doc.body)
  return doc.body.innerHTML
}

/** HTML to Markdown for export: headings, emphasis, links, lists, tables, quotes, code. */
export function toMarkdown(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const inline = n => [...n.childNodes].map(c => {
    if (c.nodeType === 3) return c.nodeValue.replace(/([*_`[\]])/g, '\\$1')
    if (c.nodeType !== 1) return ''
    const t = inline(c)
    switch (c.tagName) {
      case 'B': case 'STRONG': return t.trim() ? `**${t}**` : t
      case 'I': case 'EM': return t.trim() ? `*${t}*` : t
      case 'S': case 'STRIKE': case 'DEL': return `~~${t}~~`
      case 'CODE': return '`' + c.textContent + '`'
      case 'A': return `[${t}](${c.getAttribute('href') || ''})`
      case 'IMG': return `![${c.getAttribute('alt') || ''}](${(c.getAttribute('src') || '').startsWith('data:') ? 'image' : c.getAttribute('src')})`
      case 'BR': return '  \n'
      default: return t
    }
  }).join('')
  const block = (n, depth = 0) => [...n.childNodes].map(c => {
    if (c.nodeType === 3) return c.nodeValue.trim() ? c.nodeValue.trim() + '\n\n' : ''
    if (c.nodeType !== 1) return ''
    const tag = c.tagName
    if (/^H[1-6]$/.test(tag)) return '#'.repeat(+tag[1]) + ' ' + inline(c).trim() + '\n\n'
    if (tag === 'P' || tag === 'DIV' && !c.querySelector('p,div,h1,h2,h3,ul,ol,table')) return c.classList.contains('page-break') ? '\n---\n\n' : inline(c).trim() + '\n\n'
    if (tag === 'BLOCKQUOTE') return inline(c).trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n'
    if (tag === 'PRE') return '```\n' + c.textContent + '\n```\n\n'
    if (tag === 'HR') return '---\n\n'
    if (tag === 'UL' || tag === 'OL') return [...c.children].map((li, i) => '  '.repeat(depth) + (tag === 'OL' ? `${i + 1}. ` : c.classList.contains('checklist') ? `- [${li.dataset.checked === 'true' ? 'x' : ' '}] ` : '- ') + inline(Object.assign(li.cloneNode(true), {})).replace(/\n+$/, '').trim() + '\n' + [...li.children].filter(x => /^(UL|OL)$/.test(x.tagName)).map(x => block({ childNodes: [x] }, depth + 1)).join('')).join('') + (depth ? '' : '\n')
    if (tag === 'TABLE') {
      const rows = [...c.querySelectorAll('tr')].map(r => [...r.children].map(td => inline(td).replace(/\|/g, '\\|').trim()))
      if (!rows.length) return ''
      return '| ' + rows[0].join(' | ') + ' |\n|' + rows[0].map(() => ' --- |').join('') + '\n' + rows.slice(1).map(r => '| ' + r.join(' | ') + ' |').join('\n') + '\n\n'
    }
    return block(c, depth)
  }).join('')
  return block(doc.body).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
