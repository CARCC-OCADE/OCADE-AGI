// MADEE's code editor (CodeMirror 6), loaded only when MADEE opens (/app-code.js). One editor view per editor
// group; each open file keeps its own EditorState so undo history, selection and folds survive tab switches.
import { EditorView, basicSetup } from 'codemirror'
import { EditorState, Compartment, EditorSelection, Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { indentWithTab, toggleComment, undo, redo, selectLine, copyLineDown, moveLineUp, moveLineDown, deleteLine, indentMore, indentLess, cursorMatchingBracket } from '@codemirror/commands'
import { openSearchPanel, gotoLine, selectNextOccurrence, selectSelectionMatches, replaceAll } from '@codemirror/search'
import { foldAll, unfoldAll, foldCode, unfoldCode, indentRange } from '@codemirror/language'
import { setDiagnostics, lintGutter } from '@codemirror/lint'
import { autocompletion, startCompletion } from '@codemirror/autocomplete'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'

const LANGS = {
  js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(), jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ typescript: true, jsx: true }),
  html: () => html(), htm: () => html(), svg: () => html(), vue: () => html(),
  css: () => css(), scss: () => css(), json: () => json(), md: () => markdown(), markdown: () => markdown(), py: () => python()
}
export const language = path => LANGS[(path.split('.').pop() || '').toLowerCase()]?.() ?? []

const light = EditorView.theme({
  '&': { backgroundColor: 'var(--bg, #fff)', color: 'var(--ink, #111)' },
  '.cm-gutters': { backgroundColor: 'var(--surface, #f6f6f6)', color: 'var(--muted, #888)', border: 'none' }
})

/** An editor bound to `parent`. Files are swapped with open(path, text); edits come back via onChange(path, text). */
export function createEditor({ parent, onChange, onCursor, complete, settings = {} }) {
  const theme = new Compartment()
  const lang = new Compartment()
  const look = new Compartment()
  const states = new Map()
  let path = null
  const lookOf = s => [
    // The editor takes its surface colours from the IDE chrome so editor and panels read as one window.
    Prec.highest(EditorView.theme({ '&': { fontSize: (s.fontSize || 14) + 'px', height: '100%', backgroundColor: 'var(--m-bg, inherit)' }, '.cm-gutters': { backgroundColor: 'var(--m-bg, inherit)', borderRight: '0' },
      '.cm-activeLineGutter, .cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--m-ink, #888) 6%, transparent)' }, '.cm-scroller': { fontFamily: 'var(--mono, ui-monospace, monospace)', lineHeight: '1.55' } })),
    s.wrap ? EditorView.lineWrapping : [],
    EditorState.tabSize.of(s.tabSize || 2)
  ]
  let current = { ...settings }
  const ai = complete ? [autocompletion({ override: [async context => {
    if (!context.explicit) return null
    const before = context.state.sliceDoc(Math.max(0, context.pos - 4000), context.pos)
    const after = context.state.sliceDoc(context.pos, context.pos + 1000)
    const text = await complete({ path, before, after })
    return text ? { from: context.pos, options: [{ label: text.split('\n')[0].slice(0, 60) || text.slice(0, 60), detail: 'AI', apply: text }] } : null
  }] })] : []
  const extensions = p => [
    basicSetup,
    keymap.of([indentWithTab, { key: 'Mod-d', run: selectNextOccurrence }, { key: 'Mod-Shift-l', run: selectSelectionMatches },
      { key: 'Alt-Shift-ArrowDown', run: copyLineDown }, { key: 'Alt-ArrowUp', run: moveLineUp }, { key: 'Alt-ArrowDown', run: moveLineDown },
      { key: 'Mod-Shift-k', run: deleteLine }, { key: 'Mod-/', run: toggleComment }, { key: 'Mod-g', run: gotoLine }, { key: 'Mod-Shift-\\', run: cursorMatchingBracket }]),
    lintGutter(),
    ...ai,
    theme.of(current.theme === 'light' ? light : oneDark),
    lang.of(language(p)),
    look.of(lookOf(current)),
    EditorView.updateListener.of(u => {
      if (u.docChanged) onChange?.(p, u.state.doc.toString())
      if (u.selectionSet || u.docChanged) {
        const head = u.state.selection.main.head
        const line = u.state.doc.lineAt(head)
        onCursor?.({ line: line.number, col: head - line.from + 1, selected: u.state.selection.ranges.reduce((n, r) => n + r.to - r.from, 0) })
      }
    })
  ]
  const view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: extensions('') }) })
  const editor = {
    view,
    get path() { return path },
    open(p, text) {
      if (path != null) states.set(path, view.state)
      path = p
      let state = states.get(p)
      if (!state || state.doc.toString() !== text) state = EditorState.create({ doc: text, extensions: extensions(p) })
      view.setState(state)
      view.dispatch({ effects: [theme.reconfigure(current.theme === 'light' ? light : oneDark), look.reconfigure(lookOf(current))] })
    },
    /** Replaces the whole document (agent edits, replace all) keeping undo history. */
    set(text) {
      if (text === view.state.doc.toString()) return
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
    },
    forget(p) { states.delete(p); if (p === path) path = null },
    rename(from, to) { if (states.has(from)) { states.set(to, states.get(from)); states.delete(from) } if (path === from) path = to },
    text: () => view.state.doc.toString(),
    selection() {
      const r = view.state.selection.main
      return { from: r.from, to: r.to, text: view.state.sliceDoc(r.from, r.to), line: view.state.doc.lineAt(r.from).number }
    },
    replace(from, to, insert) { view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.cursor(from + insert.length) }) },
    insert(text) { const r = view.state.selection.main; editor.replace(r.from, r.to, text) },
    goto(line, col = 1) {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
      view.dispatch({ selection: EditorSelection.cursor(Math.min(l.to, l.from + col - 1)), scrollIntoView: true })
      view.focus()
    },
    settings(s) { current = { ...current, ...s }; view.dispatch({ effects: [theme.reconfigure(current.theme === 'light' ? light : oneDark), look.reconfigure(lookOf(current))] }) },
    diagnostics(list) {
      const doc = view.state.doc
      view.dispatch(setDiagnostics(view.state, list.map(d => {
        const l = doc.line(Math.max(1, Math.min(d.line, doc.lines)))
        return { from: Math.min(l.to, l.from + (d.col || 1) - 1), to: l.to, severity: d.severity || 'error', message: d.message }
      })))
    },
    focus: () => view.focus(),
    run(name) {
      const fn = COMMANDS[name]
      if (fn) { fn(view); view.focus() }
    }
  }
  return editor
}

/** Syntax errors from the language parser (and JSON.parse): [{ line, col, message }]. */
export function lint(path, text) {
  const ext = (path.split('.').pop() || '').toLowerCase()
  if (ext === 'json') {
    try { JSON.parse(text); return [] } catch (e) {
      const at = +(/position (\d+)/.exec(e.message)?.[1] ?? 0)
      const before = text.slice(0, at).split('\n')
      return [{ line: before.length, col: before.at(-1).length + 1, message: e.message }]
    }
  }
  const support = language(path)
  if (!support?.language || ['html', 'htm', 'md', 'markdown', 'svg', 'vue'].includes(ext)) return []
  const out = []
  support.language.parser.parse(text).iterate({ enter: n => {
    if (!n.type.isError || out.length >= 50) return
    const before = text.slice(0, n.from).split('\n')
    out.push({ line: before.length, col: before.at(-1).length + 1, message: n.from >= text.length ? 'Unexpected end of file' : `Syntax error near "${text.slice(n.from, n.from + 12).split('\n')[0] || text.slice(Math.max(0, n.from - 12), n.from)}"` })
  } })
  return out
}

const COMMANDS = {
  format: v => {
    const text = v.state.doc.toString()
    if (/\{|\[/.test(text[0] || '') && (() => { try { JSON.parse(text); return true } catch { return false } })()) {
      v.dispatch({ changes: { from: 0, to: text.length, insert: JSON.stringify(JSON.parse(text), null, 2) + '\n' } })
      return true
    }
    const changes = indentRange(v.state, 0, v.state.doc.length)
    if (!changes.empty) v.dispatch({ changes })
    return true
  },
  undo, redo, toggleComment, selectLine, copyLineDown, moveLineUp, moveLineDown, deleteLine, indentMore, indentLess,
  find: openSearchPanel, replace: openSearchPanel, gotoLine, selectNextOccurrence, selectAllMatches: selectSelectionMatches, replaceAll,
  foldAll, unfoldAll, fold: foldCode, unfold: unfoldCode, complete: startCompletion, matchingBracket: cursorMatchingBracket,
  selectAll: v => { v.dispatch({ selection: EditorSelection.single(0, v.state.doc.length) }); return true },
  addCursorBelow: v => {
    const r = v.state.selection.main
    const line = v.state.doc.lineAt(r.head)
    if (line.number >= v.state.doc.lines) return false
    const next = v.state.doc.line(line.number + 1)
    v.dispatch({ selection: v.state.selection.addRange(EditorSelection.cursor(Math.min(next.to, next.from + r.head - line.from))) })
    return true
  },
  addCursorAbove: v => {
    const r = v.state.selection.main
    const line = v.state.doc.lineAt(r.head)
    if (line.number <= 1) return false
    const prev = v.state.doc.line(line.number - 1)
    v.dispatch({ selection: v.state.selection.addRange(EditorSelection.cursor(Math.min(prev.to, prev.from + r.head - line.from))) })
    return true
  }
}
