// The rest of a desktop word processor's ribbon for Docs: drop caps, text boxes, shapes, WordArt, equations and charts
// (pictures, so they survive the sanitiser and .docx export), section breaks, line numbers, hyphenation, picture
// wrapping, captions, table of figures, cross-references, an index, document comparison, readability and protection.
import { chartSvg, svgToPng } from './office-chart.js'

const esc = s => String(s).replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[m])
/** An SVG drawing turned into a PNG data URL (the document keeps only raster pictures). */
async function png(svg, w, h) {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const c = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 })
  c.getContext('2d').drawImage(img, 0, 0, w * 2, h * 2)
  return c.toDataURL('image/png')
}
const SHAPES = {
  Rectangle: (f, s) => `<rect x="4" y="4" width="192" height="112" rx="2" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  'Rounded rectangle': (f, s) => `<rect x="4" y="4" width="192" height="112" rx="20" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  Oval: (f, s) => `<ellipse cx="100" cy="60" rx="95" ry="55" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  Triangle: (f, s) => `<polygon points="100,4 196,116 4,116" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  Arrow: (f, s) => `<polygon points="4,40 130,40 130,8 196,60 130,112 130,80 4,80" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  Star: (f, s) => `<polygon points="100,4 124,44 170,46 134,74 146,116 100,92 54,116 66,74 30,46 76,44" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  'Speech bubble': (f, s) => `<path d="M10 8h180v80H70l-30 28v-28H10z" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  Heart: (f, s) => `<path d="M100 112C20 60 20 8 60 8c20 0 40 20 40 30 0-10 20-30 40-30 40 0 40 52-40 104z" fill="${f}" stroke="${s}" stroke-width="3"/>`
}
const WORDART = {
  Outline: 'color:#ffffff;text-shadow:-2px -2px 0 #1e40af,2px -2px 0 #1e40af,-2px 2px 0 #1e40af,2px 2px 0 #1e40af',
  Shadow: 'color:#1e3a8a;text-shadow:4px 4px 0 #93c5fd',
  Glow: 'color:#ffffff;text-shadow:0 0 8px #f59e0b,0 0 16px #f59e0b',
  Fire: 'color:#b91c1c;text-shadow:0 -2px 4px #f59e0b,0 -6px 10px #ef4444',
  Retro: 'color:#0f766e;text-shadow:3px 3px 0 #fbbf24,6px 6px 0 #f97316'
}
/** A small LaTeX-like syntax to Unicode math: x^2, a_i, \alpha, \sum, \sqrt{x}, \frac{a}{b}. */
export function mathText(src) {
  const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ', '(': '⁽', ')': '⁾' }
  const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', i: 'ᵢ', j: 'ⱼ', n: 'ₙ', x: 'ₓ' }
  const SYM = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
    sum: '∑', prod: '∏', int: '∫', infty: '∞', pm: '±', times: '×', div: '÷', le: '≤', ge: '≥', ne: '≠', approx: '≈', cdot: '·', to: '→', in: '∈', sqrt: '√', partial: '∂', nabla: '∇' }
  const map = (t, table) => [...t].map(c => table[c] ?? c).join('')
  return src
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)⁄($2)')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\([A-Za-z]+)/g, (m, w) => SYM[w] ?? m)
    .replace(/\^\{([^}]*)\}|\^(\S)/g, (m, a, b) => map(a ?? b, SUP))
    .replace(/_\{([^}]*)\}|_(\S)/g, (m, a, b) => map(a ?? b, SUB))
}
/** Flesch reading ease and grade level of plain text. */
export function readability(text) {
  const words = text.match(/[A-Za-z']+/g) || []
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length)
  const syl = w => Math.max(1, (w.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g) || []).length)
  const s = words.reduce((a, w) => a + syl(w), 0)
  const n = Math.max(1, words.length)
  return { words: words.length, sentences, ease: Math.round((206.835 - 1.015 * (n / sentences) - 84.6 * (s / n)) * 10) / 10, grade: Math.round((0.39 * (n / sentences) + 11.8 * (s / n) - 15.59) * 10) / 10 }
}
/** Word-level difference: [['=', text] | ['+', text] | ['-', text]]. */
export function wordDiff(a, b) {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/), n = x.length, m = y.length
  if (n * m > 4e6) return [['-', a], ['+', b]]
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  let i = 0, j = 0
  const push = (k, t) => (out.at(-1)?.[0] === k ? (out.at(-1)[1] += t) : out.push([k, t]))
  while (i < n && j < m) { if (x[i] === y[j]) { push('=', x[i]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) push('-', x[i++]); else push('+', y[j++]) }
  while (i < n) push('-', x[i++])
  while (j < m) push('+', y[j++])
  return out
}

export function moreDoc(x) {
  const { el, group, insertHtml, page, data, save, say, ask, openMenu, ribbon } = x
  const btn = (label, run, opts = {}) => x.btn(label, run, { aria: label, ...opts })
  /** Adds a block after the paragraph with the cursor (insertHTML would merge it into that paragraph). */
  const addBlock = html => {
    const box = document.createElement('div')
    box.innerHTML = html
    const b = block()
    const nodes = [...box.childNodes]
    if (b && page.contains(b)) b.after(...nodes); else page.append(...nodes)
    const r = document.createRange(); r.selectNodeContents(nodes.at(-1)); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r)
    save()
  }
  const block = () => { const n = getSelection().anchorNode; const e = n?.nodeType === 1 ? n : n?.parentElement; return e?.closest('p, h1, h2, h3, h4, li, blockquote') }

  const dropCap = () => {
    const b = block()
    if (!b || !b.textContent.trim()) return say('Put the cursor in a paragraph first.')
    const t = b.firstChild
    if (b.querySelector('.dropcap')) { b.querySelector('.dropcap').replaceWith(b.querySelector('.dropcap').textContent); save(); return }
    if (t?.nodeType !== 3) return say('The paragraph must start with text.')
    const first = t.textContent.match(/^\s*(\S)/)
    if (!first) return
    t.textContent = t.textContent.replace(/^\s*\S/, '')
    b.prepend(el('span', { className: 'dropcap', textContent: first[1] }))
    save()
  }
  const textBox = async () => {
    const t = await ask({ title: 'Text box', input: 'Text', value: 'Text box', ok: 'Insert' })
    if (t != null) addBlock(`<p class="textbox">${esc(t)}</p>`)
  }
  const shape = () => openMenu(ribbon, Object.keys(SHAPES).map(name => ({ text: name, run: async () => {
    const url = await png(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120">${SHAPES[name]('#93c5fd', '#1e40af')}</svg>`, 200, 120)
    insertHtml(`<img src="${url}" alt="${esc(name)}" width="200" height="120">`)
  } })))
  const wordArt = () => openMenu(ribbon, Object.keys(WORDART).map(name => ({ text: name, run: async () => {
    const t = await ask({ title: 'WordArt', input: 'Text', value: 'Your text here', ok: 'Insert' })
    if (t != null) addBlock(`<p class="wordart" style="${WORDART[name]};font-size:40px;font-weight:900">${esc(t)}</p>`)
  } })))
  const equation = async () => {
    const t = await ask({ title: 'Equation', input: 'Equation (e.g. E = mc^2, \\sum x_i, \\frac{a}{b}, \\alpha)', value: 'E = mc^2', ok: 'Insert' })
    if (t != null) insertHtml(`<span class="equation">${esc(mathText(t))}</span>&nbsp;`)
  }
  const chart = async () => {
    const t = await ask({ title: 'Chart', input: 'Data: one "label, value" per line, or label=value separated by ;', value: 'North=12; South=19; East=8; West=15', ok: 'Next' })
    if (t == null) return
    const rows = t.split(/[;\n]/).map(s => s.split(/[=,]/).map(v => v.trim())).filter(r => r.length >= 2 && r[0] && !Number.isNaN(+r[1]))
    if (!rows.length) return say('Give at least one label and number.')
    openMenu(ribbon, [['column', 'Column'], ['bar', 'Bar'], ['line', 'Line'], ['pie', 'Pie']].map(([type, name]) => ({ text: name + ' chart', run: async () => {
      const svg = chartSvg({ labels: rows.map(r => r[0]), series: [{ name: 'Value', values: rows.map(r => +r[1]) }] }, type, 'Chart')
      insertHtml(`<img src="${await svgToPng(svg)}" alt="${name} chart" width="600" height="360">`)
    } })))
  }
  const sectionBreak = () => insertHtml('<div class="page-break" contenteditable="false"></div><p class="section-start"><br></p>')
  const toggle = (key, label) => { data.page[key] = !data.page[key]; x.applyPage(); save(); say(`${label} ${data.page[key] ? 'on' : 'off'}.`); x.drawRibbon() }
  const wrap = mode => {
    const img = x.selectedImage()
    if (!img) return say('Select a picture first.')
    img.classList.remove('float-left', 'float-right')
    if (mode !== 'inline') img.classList.add('float-' + mode)
    save()
  }

  // ---------- references ----------
  const caption = async () => {
    const kind = await ask({ title: 'Insert caption', input: 'Label (Figure, Table or Equation)', value: 'Figure', ok: 'Next' })
    if (!kind) return
    const text = await ask({ title: 'Insert caption', input: 'Caption text', value: '', ok: 'Insert' })
    if (text == null) return
    const n = page.querySelectorAll(`.caption[data-source="${CSS.escape(kind)}"]`).length + 1
    addBlock(`<p class="caption" data-source="${esc(kind)}" id="h-cap-${kind.toLowerCase()}-${n}">${esc(kind)} ${n}${text ? ': ' + esc(text) : ''}</p>`)
  }
  const tableOfFigures = () => {
    const caps = [...page.querySelectorAll('.caption')]
    if (!caps.length) return say('Insert captions first (References → Insert caption).')
    page.querySelector('.tof')?.remove()
    addBlock(`<div class="tof"><p><b>Table of figures</b></p>${caps.map(c => `<p><a href="#${c.id}">${esc(c.textContent)}</a></p>`).join('')}</div>`)
  }
  const crossRef = () => {
    const targets = [...page.querySelectorAll('h1[id], h2[id], h3[id], .caption[id]')]
    if (!targets.length) return say('Add headings (Table of contents adds their links) or captions to refer to.')
    openMenu(ribbon, targets.slice(0, 40).map(t => ({ text: t.textContent.slice(0, 60), run: () => insertHtml(`<a class="xref" href="#${t.id}">${esc(t.textContent)}</a>&nbsp;`) })))
  }
  const markEntry = () => {
    const word = getSelection().toString().trim()
    if (!word) return say('Select the word or phrase to index first.')
    const r = getSelection().getRangeAt(0)
    const span = el('span', { className: 'index-entry', title: 'Index: ' + word })
    try { r.surroundContents(span) } catch { return say('Select text inside one paragraph.') }
    save(); say(`Marked “${word}” for the index.`)
  }
  const insertIndex = () => {
    const entries = new Map()
    for (const e of page.querySelectorAll('.index-entry')) {
      const word = e.textContent.trim(), n = x.pageOf(e)
      entries.set(word, [...new Set([...(entries.get(word) || []), n])])
    }
    if (!entries.size) return say('Mark entries first (References → Mark entry).')
    page.querySelector('.doc-index')?.remove()
    const sorted = [...entries].sort((a, b) => a[0].localeCompare(b[0]))
    addBlock(`<div class="doc-index"><p><b>Index</b></p>${sorted.map(([w, pages]) => `<p>${esc(w)}, ${pages.join(', ')}</p>`).join('')}</div>`)
  }

  // ---------- review ----------
  const compare = async () => {
    const other = await ask({ title: 'Compare documents', input: 'Paste the other version of the text', value: '', ok: 'Compare' })
    if (!other) return
    const parts = wordDiff(other, page.innerText)
    const html = parts.map(([k, t]) => (k === '=' ? esc(t) : k === '+' ? `<ins>${esc(t)}</ins>` : `<del>${esc(t)}</del>`)).join('')
    const box = el('div', { className: 'doc-compare' })
    box.innerHTML = html.replace(/\n/g, '<br>')
    const d = el('dialog', { className: 'office-dialog' }, el('h3', { textContent: 'Comparison: inserted in this version, deleted from the other' }), box,
      el('div', { className: 'row end' }, el('button', { type: 'button', className: 'btn primary', textContent: 'Close', onclick: () => d.close() })))
    d.onclose = () => d.remove()
    document.body.append(d)
    d.showModal()
  }
  const stats = () => {
    const r = readability(page.innerText)
    say(`${r.words} words, ${r.sentences} sentences. Reading ease ${r.ease} (higher is easier), grade level ${r.grade}.`)
  }
  const protect = () => { data.protected = !data.protected; page.contentEditable = String(!data.protected); save(); say(data.protected ? 'The document is read-only. Review → Unprotect to edit.' : 'Editing is on.'); x.drawRibbon() }

  return {
    Insert: [group('Illustrations', btn('Shapes', shape), btn('Chart', chart), btn('Text box', textBox), btn('WordArt', wordArt), btn('Drop cap', dropCap), btn('Equation', equation))],
    Layout: [group('Breaks', btn('Section break', sectionBreak, { title: 'Section break (next page)' })),
      group('Text', btn((data.page.lineNumbers ? '✓ ' : '') + 'Line numbers', () => toggle('lineNumbers', 'Line numbers')), btn((data.page.hyphenate ? '✓ ' : '') + 'Hyphenation', () => toggle('hyphenate', 'Hyphenation'))),
      group('Wrap picture', btn('In line with text', () => wrap('inline')), btn('Square left', () => wrap('left')), btn('Square right', () => wrap('right')))],
    References: [group('Captions', btn('Insert caption', caption), btn('Table of figures', tableOfFigures), btn('Cross-reference', crossRef)),
      group('Index', btn('Mark entry', markEntry), btn('Insert index', insertIndex))],
    Review: [group('Compare', btn('Compare documents', compare)), group('Statistics', btn('Readability', stats)),
      group('Protect', btn(data.protected ? 'Unprotect' : 'Restrict editing', protect))]
  }
}
