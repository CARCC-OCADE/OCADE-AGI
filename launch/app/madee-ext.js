// MADEE's extension marketplace: a built-in catalog (everything runs offline, nothing is downloaded) and which
// extensions this device has installed and enabled. The editor halves live in code-addons.js; commands that need
// the workspace are wired in madee.js by id.
const KEY = 'ocade.madee.extensions'

export const CATALOG = [
  { id: 'prettier', name: 'Prettier Lite', publisher: 'madee', category: 'Formatters', description: 'Formats the document every time you save (Ctrl+S): indentation for code, pretty JSON.',
    commands: [['prettier.formatOnSave', 'Prettier: Toggle format on save']] },
  { id: 'eslint', name: 'ESLint Lite', publisher: 'madee', category: 'Linters', description: 'Adds style warnings to Problems: var, loose equality (==), debugger statements, alert() and empty catch blocks.',
    commands: [['eslint.fixAll', 'ESLint: Fix all auto-fixable problems']] },
  { id: 'dracula', name: 'Dracula Theme', publisher: 'dracula', category: 'Themes', theme: 'dracula', description: 'A dark theme with vivid pinks, purples and greens.' },
  { id: 'monokai', name: 'Monokai', publisher: 'monokai', category: 'Themes', theme: 'monokai', description: 'The classic warm dark theme.' },
  { id: 'solarized-light', name: 'Solarized Light', publisher: 'solarized', category: 'Themes', theme: 'solarized-light', description: 'A calm low-contrast light theme.' },
  { id: 'github-light', name: 'GitHub Light', publisher: 'github', category: 'Themes', theme: 'github-light', description: 'The light theme of github.com.' },
  { id: 'snippets-react', name: 'React Snippets', publisher: 'madee', category: 'Snippets', description: 'rfc, useState, useEffect, useRef and useMemo snippets in completions (Ctrl+Space).',
    commands: [['snippets.insert', 'Snippets: Insert snippet…']] },
  { id: 'snippets-html', name: 'HTML5 Snippets', publisher: 'madee', category: 'Snippets', description: 'html5 page, labelled form, nav and img-with-alt snippets in completions.',
    commands: [['snippets.insert', 'Snippets: Insert snippet…']] },
  { id: 'snippets-three', name: 'three.js Snippets', publisher: 'madee', category: 'Snippets', description: 'Scene, mesh, light and orbit-control snippets for 3D sites.',
    commands: [['snippets.insert', 'Snippets: Insert snippet…']] },
  { id: 'emmet', name: 'Emmet', publisher: 'emmet', category: 'Languages', description: 'Type ul>li.item*3 in an HTML file and press Tab (or Ctrl+E) to expand it into markup.',
    commands: [['emmet.expand', 'Emmet: Expand abbreviation']] },
  { id: 'bracket-colors', name: 'Bracket Pair Colorizer', publisher: 'madee', category: 'Visual', description: 'Colours (), [] and {} by nesting depth so matching pairs are easy to see.' },
  { id: 'todo-highlight', name: 'TODO Highlight', publisher: 'madee', category: 'Visual', description: 'Highlights TODO, FIXME, HACK, BUG and NOTE, and lists them across the project.',
    commands: [['todo.list', 'TODO: List all in project']] },
  { id: 'color-picker', name: 'Color Picker', publisher: 'madee', category: 'Visual', description: 'Shows a swatch before every #hex colour; click it to pick a new colour.' },
  { id: 'error-lens', name: 'Error Lens', publisher: 'madee', category: 'Linters', description: 'Prints each problem at the end of its line, so you see errors without hovering.' },
  { id: 'markdown-preview', name: 'Markdown Preview', publisher: 'madee', category: 'Languages', description: 'Opens a rendered preview of the active Markdown file.',
    commands: [['markdown.preview', 'Markdown: Open preview']] },
  { id: 'gitlens', name: 'GitLens Lite', publisher: 'madee', category: 'SCM', description: 'Shows which commit last changed the current line in the status bar, and the history of the file.',
    commands: [['gitlens.history', 'GitLens: File history']] },
  { id: 'path-intellisense', name: 'Path IntelliSense', publisher: 'madee', category: 'Languages', description: 'Completes project file names inside quotes, for src, href and import paths.' }
]

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
const write = s => localStorage.setItem(KEY, JSON.stringify(s))
export const installed = () => read()
/** Ids of installed and enabled extensions. */
export const active = () => Object.entries(read()).filter(([, v]) => v.enabled).map(([k]) => k)
export const install = id => { const s = read(); s[id] = { enabled: true, at: Date.now() }; write(s) }
export const uninstall = id => { const s = read(); delete s[id]; write(s) }
export const setEnabled = (id, enabled) => { const s = read(); if (s[id]) { s[id].enabled = enabled; write(s) } }
export const search = q => { q = q.trim().toLowerCase(); return CATALOG.filter(e => !q || (e.name + ' ' + e.description + ' ' + e.category + ' ' + e.publisher).toLowerCase().includes(q.replace(/^@\w+\s*/, ''))) }

/** ESLint Lite: style problems as { line, col, message, severity, fix? }. */
export function style(path, text) {
  if (!/\.(m?js|jsx|ts|tsx)$/.test(path)) return []
  const out = []
  const RULES = [
    [/\bvar\s+/g, 'no-var: use let or const instead of var', m => m.replace('var', 'let')],
    [/[^=!<>]==(?!=)/g, 'eqeqeq: use === instead of ==', m => m.replace('==', '===')],
    [/!=(?!=)/g, 'eqeqeq: use !== instead of !=', m => m.replace('!=', '!==')],
    [/\bdebugger\s*;?/g, 'no-debugger: remove debugger statements', () => ''],
    [/\balert\(/g, 'no-alert: alert() blocks the page'],
    [/catch\s*(\([^)]*\))?\s*\{\s*\}/g, 'no-empty: empty catch block']
  ]
  text.split('\n').forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/(["'`])(?:\\.|(?!\1).)*\1/g, s => ' '.repeat(s.length))
    for (const [re, message, fix] of RULES) for (const m of code.matchAll(re)) out.push({ line: i + 1, col: m.index + 1, message, severity: 'warning', fix: fix && { from: m.index, to: m.index + m[0].length, text: fix(line.slice(m.index, m.index + m[0].length)) } })
  })
  return out
}
/** Applies every auto-fix ESLint Lite knows; returns the new text. */
export function fixAll(path, text) {
  const lines = text.split('\n')
  const by = Map.groupBy ? Map.groupBy(style(path, text).filter(p => p.fix), p => p.line) : style(path, text).filter(p => p.fix).reduce((m, p) => m.set(p.line, [...(m.get(p.line) || []), p]), new Map())
  for (const [line, ps] of by) for (const p of ps.sort((a, b) => b.fix.from - a.fix.from)) { const l = lines[line - 1]; lines[line - 1] = l.slice(0, p.fix.from) + p.fix.text + l.slice(p.fix.to) }
  return lines.join('\n')
}

/** GitLens Lite: the oldest commit, walking back from HEAD, that already had this exact line. */
export function blame(commits, path, lineText) {
  let found = null
  for (const c of commits) {
    if (!(c.files?.[path] ?? '').split('\n').includes(lineText)) break
    found = c
  }
  return found
}
