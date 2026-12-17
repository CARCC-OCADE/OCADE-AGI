// Editor halves of MADEE's extensions: colour themes, snippet packs, Emmet, bracket colours, TODO highlights,
// inline colour swatches, inline errors and file path completion. madee-ext.js lists them; the person installs them.
import { EditorView, Decoration, ViewPlugin, WidgetType, MatchDecorator, keymap } from '@codemirror/view'
import { Prec, RangeSetBuilder } from '@codemirror/state'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { forEachDiagnostic } from '@codemirror/lint'
import { snippetCompletion as snip } from '@codemirror/autocomplete'
import { tags as t } from '@lezer/highlight'

const theme = (dark, c) => [
  EditorView.theme({ '&': { color: c.fg, backgroundColor: c.bg }, '.cm-content': { caretColor: c.caret || c.fg }, '.cm-cursor': { borderLeftColor: c.caret || c.fg },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: c.sel }, '.cm-gutters': { color: c.gutter, backgroundColor: c.bg } }, { dark }),
  syntaxHighlighting(HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: c.keyword },
    { tag: [t.string, t.special(t.string), t.regexp], color: c.string },
    { tag: [t.number, t.bool, t.null, t.atom], color: c.number },
    { tag: [t.comment, t.lineComment, t.blockComment], color: c.comment, fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: c.fn },
    { tag: [t.typeName, t.className, t.tagName], color: c.type },
    { tag: [t.propertyName, t.attributeName], color: c.prop },
    { tag: [t.definition(t.variableName)], color: c.def || c.fg }
  ]))
]
/** Colour themes contributed by extensions: { id: { label, dark, ext } }. */
export const THEMES = {
  dracula: { label: 'Dracula', dark: true, ext: theme(true, { bg: '#282a36', fg: '#f8f8f2', sel: '#44475a', gutter: '#6272a4', keyword: '#ff79c6', string: '#f1fa8c', number: '#bd93f9', comment: '#6272a4', fn: '#50fa7b', type: '#8be9fd', prop: '#66d9ef' }) },
  monokai: { label: 'Monokai', dark: true, ext: theme(true, { bg: '#272822', fg: '#f8f8f2', sel: '#49483e', gutter: '#90908a', keyword: '#f92672', string: '#e6db74', number: '#ae81ff', comment: '#75715e', fn: '#a6e22e', type: '#66d9ef', prop: '#fd971f' }) },
  'solarized-light': { label: 'Solarized Light', dark: false, ext: theme(false, { bg: '#fdf6e3', fg: '#586e75', sel: '#eee8d5', gutter: '#93a1a1', keyword: '#859900', string: '#2aa198', number: '#d33682', comment: '#93a1a1', fn: '#268bd2', type: '#b58900', prop: '#cb4b16' }) },
  'github-light': { label: 'GitHub Light', dark: false, ext: theme(false, { bg: '#ffffff', fg: '#24292f', sel: '#b6e3ff', gutter: '#8c959f', keyword: '#cf222e', string: '#0a3069', number: '#0550ae', comment: '#6e7781', fn: '#8250df', type: '#953800', prop: '#0550ae' }) }
}

/** Snippet packs: { id: { languages, items: [[label, template, detail]] } }. */
export const SNIPPETS = {
  'snippets-react': { langs: /\.(jsx|tsx|js)$/, items: [
    ['rfc', 'export default function ${Name}() {\n\treturn (\n\t\t<div>${}</div>\n\t)\n}', 'React function component'],
    ['useState', 'const [${value}, set${Value}] = useState(${initial})', 'React state hook'],
    ['useEffect', 'useEffect(() => {\n\t${}\n\treturn () => {}\n}, [${deps}])', 'React effect hook'],
    ['useRef', 'const ${ref} = useRef(${null})', 'React ref hook'],
    ['useMemo', 'const ${value} = useMemo(() => ${compute}, [${deps}])', 'React memo hook']] },
  'snippets-html': { langs: /\.html?$/, items: [
    ['html5', '<!doctype html>\n<html lang="en">\n<head>\n\t<meta charset="utf-8">\n\t<meta name="viewport" content="width=device-width, initial-scale=1">\n\t<title>${Title}</title>\n\t<link rel="stylesheet" href="style.css">\n</head>\n<body>\n\t${}\n\t<script src="app.js"></script>\n</body>\n</html>', 'HTML5 page'],
    ['form', '<form>\n\t<label for="${id}">${Label}</label>\n\t<input id="${id}" name="${id}">\n\t<button type="submit">${Send}</button>\n</form>', 'Labelled form'],
    ['nav', '<nav aria-label="${Main}">\n\t<ul>\n\t\t<li><a href="#${}">${Home}</a></li>\n\t</ul>\n</nav>', 'Navigation'],
    ['img', '<img src="${src}" alt="${description}" width="${w}" height="${h}">', 'Image with alt text']] },
  'snippets-three': { langs: /\.(m?js|ts|html?)$/, items: [
    ['three-scene', "import * as THREE from 'three'\n\nconst renderer = new THREE.WebGLRenderer({ antialias: true })\nrenderer.setSize(innerWidth, innerHeight)\ndocument.body.append(renderer.domElement)\nconst scene = new THREE.Scene()\nconst camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100)\ncamera.position.z = ${5}\nrenderer.setAnimationLoop(() => renderer.render(scene, camera))", 'three.js scene'],
    ['three-mesh', 'const ${mesh} = new THREE.Mesh(new THREE.${BoxGeometry}(1, 1, 1), new THREE.MeshStandardMaterial({ color: ${0x4f8cff} }))\nscene.add(${mesh})', 'three.js mesh'],
    ['three-light', 'scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, ${2}))', 'three.js light'],
    ['three-orbit', "import { OrbitControls } from 'three/addons/controls/OrbitControls.js'\nconst controls = new OrbitControls(camera, renderer.domElement)\ncontrols.enableDamping = true", 'three.js orbit controls']] }
}

// Emmet: tag, .class, #id, [attr], >child, +sibling, *count, {text}, $ numbering. Enough for everyday HTML.
export function emmet(abbr) {
  const parse = s => {
    const out = []
    for (const part of s.split('+')) {
      const [head, ...rest] = splitChild(part)
      const m = /^([a-z][\w-]*)?((?:[.#][\w-]+|\[[^\]]*\])*)(?:\{([^}]*)\})?(?:\*(\d+))?$/i.exec(head)
      if (!m || (!m[1] && !m[2] && m[3] == null)) return null
      const kids = rest.length ? parse(rest.join('>')) : []
      if (kids === null) return null
      out.push({ tag: m[1] || 'div', classes: [...m[2].matchAll(/\.([\w-]+)/g)].map(x => x[1]), id: /#([\w-]+)/.exec(m[2])?.[1], attrs: [...m[2].matchAll(/\[([^\]]*)\]/g)].map(x => x[1]), text: m[3] || '', n: +(m[4] || 1), kids })
    }
    return out
  }
  const splitChild = s => { const parts = []; let depth = 0, cur = ''; for (const ch of s) { if (ch === '{') depth++; if (ch === '}') depth--; if (ch === '>' && !depth) { parts.push(cur); cur = '' } else cur += ch } parts.push(cur); return parts }
  const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link'])
  const render = (nodes, pad) => nodes.flatMap(n => Array.from({ length: n.n }, (_, i) => {
    const num = s => s.replace(/\$/g, i + 1)
    const attrs = (n.id ? ` id="${num(n.id)}"` : '') + (n.classes.length ? ` class="${num(n.classes.join(' '))}"` : '') + n.attrs.map(a => ' ' + (a.includes('=') ? a : a + '=""')).join('') + (n.tag === 'a' && !n.attrs.some(a => a.startsWith('href')) ? ' href=""' : '')
    if (VOID.has(n.tag)) return `${pad}<${n.tag}${attrs}${n.tag === 'img' ? ' alt=""' : ''}>`
    const inner = n.kids.length ? '\n' + render(n.kids, pad + '  ').join('\n') + '\n' + pad : num(n.text)
    return `${pad}<${n.tag}${attrs}>${inner}</${n.tag}>`
  })).filter(Boolean)
  const tree = parse(abbr)
  return tree ? render(tree, '').join('\n') : null
}
/** Expands the abbreviation before the cursor; false when there is none (so Tab keeps indenting). */
export function expandEmmet(view) {
  const r = view.state.selection.main
  if (!r.empty) return false
  const line = view.state.doc.lineAt(r.head)
  const abbr = /[\w.#>+*${}[\]=" -]*$/.exec(line.text.slice(0, r.head - line.from))[0].trimStart()
  if (!abbr || !/^[a-z.#]/i.test(abbr)) return false
  const html = emmet(abbr)
  if (!html) return false
  const indent = /^\s*/.exec(line.text)[0]
  const text = html.split('\n').join('\n' + indent)
  const caret = text.search(/""|><\//)
  view.dispatch({ changes: { from: r.head - abbr.length, to: r.head, insert: text }, selection: { anchor: r.head - abbr.length + (caret >= 0 ? caret + 1 : text.length) } })
  return true
}

// Bracket pairs coloured by depth.
const bracketMarks = [1, 2, 3].map(i => Decoration.mark({ class: 'cm-br' + i }))
const brackets = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v) }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view) }
  build(v) {
    const b = new RangeSetBuilder()
    const text = v.state.doc.sliceString(0, Math.min(v.state.doc.length, v.viewport.to))
    if (text.length > 300_000) return b.finish()
    let depth = 0
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch === '(' || ch === '[' || ch === '{') { if (i >= v.viewport.from) b.add(i, i + 1, bracketMarks[depth % 3]); depth++ } else if (ch === ')' || ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); if (i >= v.viewport.from) b.add(i, i + 1, bracketMarks[depth % 3]) }
    }
    return b.finish()
  }
}, { decorations: p => p.decorations })

const plugin = deco => ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = deco.createDeco(v) }
  update(u) { this.decorations = deco.updateDeco(u, this.decorations) }
}, { decorations: p => p.decorations })
const todos = plugin(new MatchDecorator({ regexp: /\b(TODO|FIXME|HACK|BUG|NOTE)\b:?/g, decoration: m => Decoration.mark({ class: 'cm-todo cm-todo-' + m[1].toLowerCase() }) }))

class Swatch extends WidgetType {
  constructor(color, from, to) { super(); this.color = color; this.from = from; this.to = to }
  eq(o) { return o.color === this.color && o.from === this.from }
  toDOM(view) {
    const s = document.createElement('input')
    s.type = 'color'; s.className = 'cm-swatch'; s.title = 'Pick a colour'; s.ariaLabel = 'Pick colour ' + this.color
    s.value = this.color.length === 4 ? '#' + [...this.color.slice(1)].map(c => c + c).join('') : this.color.slice(0, 7)
    s.oninput = () => view.dispatch({ changes: { from: this.from, to: this.to, insert: s.value } })
    return s
  }
  ignoreEvent() { return true }
}
const colors = plugin(new MatchDecorator({ regexp: /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, decoration: (m, v, pos) => Decoration.widget({ widget: new Swatch(m[0], pos, pos + m[0].length), side: -1 }) }))

// Error Lens: each problem's message at the end of its line.
class Lens extends WidgetType {
  constructor(text, severity) { super(); this.text = text; this.severity = severity }
  eq(o) { return o.text === this.text }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-lens cm-lens-' + this.severity; s.textContent = this.text; return s }
}
const lens = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v) }
  update(u) { if (u.docChanged || u.transactions.length) this.decorations = this.build(u.view) }
  build(v) {
    const seen = new Map()
    forEachDiagnostic(v.state, (d, from) => { const line = v.state.doc.lineAt(Math.min(from, v.state.doc.length)); if (!seen.has(line.number)) seen.set(line.number, [line.to, d]) })
    return Decoration.set([...seen.values()].sort((a, b) => a[0] - b[0]).map(([to, d]) => Decoration.widget({ widget: new Lens(d.message, d.severity), side: 1 }).range(to)))
  }
}, { decorations: p => p.decorations })

/** The editor extensions for the installed and enabled extension ids. */
export function addons(ids, { files, path }) {
  const on = new Set(ids)
  const out = []
  if (on.has('bracket-colors')) out.push(brackets)
  if (on.has('todo-highlight')) out.push(todos)
  if (on.has('color-picker')) out.push(colors)
  if (on.has('error-lens')) out.push(lens)
  if (on.has('emmet')) out.push(Prec.high(keymap.of([{ key: 'Tab', run: v => /\.html?$/.test(path() || '') && expandEmmet(v) }, { key: 'Mod-e', run: expandEmmet }])))
  const packs = Object.entries(SNIPPETS).filter(([id]) => on.has(id))
  if (packs.length) out.push(EditorView.languageData.of(() => [{ autocomplete: ctx => {
    const word = ctx.matchBefore(/[\w-]+/)
    if (!word && !ctx.explicit) return null
    const p = path() || ''
    return { from: word ? word.from : ctx.pos, options: packs.filter(([, s]) => s.langs.test(p)).flatMap(([, s]) => s.items.map(([label, tpl, detail]) => snip(tpl, { label, detail, type: 'keyword' }))) }
  } }]))
  if (on.has('path-intellisense')) out.push(EditorView.languageData.of(() => [{ autocomplete: ctx => {
    const m = ctx.matchBefore(/["'](\.{0,2}\/)?[\w./-]*$/)
    if (!m) return null
    const typed = m.text.slice(1).replace(/^\.\//, '')
    return { from: m.from + 1, options: Object.keys(files()).filter(f => !f.endsWith('.gitkeep') && f.startsWith(typed.replace(/^\//, ''))).map(f => ({ label: (m.text[1] === '.' ? './' : '') + f, type: 'file', detail: 'file' })), validFor: /^[\w./-]*$/ }
  } }]))
  return out
}
