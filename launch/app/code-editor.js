// MADEE's code editor (CodeMirror 6), loaded only when MADEE opens (/app-code.js). One editor view per editor
// group; each open file keeps its own EditorState so undo history, selection and folds survive tab switches.
import { EditorView, basicSetup } from 'codemirror'
import { EditorState, Compartment, EditorSelection, Prec, StateField, StateEffect, RangeSet } from '@codemirror/state'
import { keymap, gutter, GutterMarker, Decoration } from '@codemirror/view'
import { indentWithTab, toggleComment, undo, redo, selectLine, copyLineDown, moveLineUp, moveLineDown, deleteLine, indentMore, indentLess, cursorMatchingBracket } from '@codemirror/commands'
import { openSearchPanel, gotoLine, selectNextOccurrence, selectSelectionMatches, replaceAll } from '@codemirror/search'
import { foldAll, unfoldAll, foldCode, unfoldCode, indentRange, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { setDiagnostics, lintGutter } from '@codemirror/lint'
import { autocompletion, startCompletion, snippet } from '@codemirror/autocomplete'
import { addons, THEMES, expandEmmet } from './code-addons.js'
export { instrument, RUNTIME, validExpression } from './code-debug.js'
export { THEMES, SNIPPETS, emmet } from './code-addons.js'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import { tags } from '@lezer/highlight'

const LANGS = {
  js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(), jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ typescript: true, jsx: true }),
  html: () => html(), htm: () => html(), svg: () => html(), vue: () => html(),
  css: () => css(), scss: () => css(), json: () => json(), md: () => markdown(), markdown: () => markdown(), py: () => python()
}
export const language = path => LANGS[(path.split('.').pop() || '').toLowerCase()]?.() ?? []

// Breakpoints live in the document as positions, so they move with edits; the host stores them as line numbers.
const setBreak = StateEffect.define()
const clearBreaks = StateEffect.define()
const marker = cls => new class extends GutterMarker { toDOM() { const d = document.createElement('span'); d.className = cls; d.textContent = '●'; return d } }()
const dot = marker('cm-bp')
const spacer = marker('cm-bp-spacer')
const breaks = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes)
    for (const e of tr.effects) {
      if (e.is(clearBreaks)) set = RangeSet.empty
      if (e.is(setBreak)) set = e.value.on ? set.update({ add: [dot.range(e.value.pos)], sort: true }) : set.update({ filter: from => from !== e.value.pos })
    }
    return set
  }
})
const breakLines = state => { const out = new Set(); state.field(breaks, false)?.between(0, state.doc.length, from => { out.add(state.doc.lineAt(from).number) }); return [...out] }
// The line the debugger is paused on.
const setPaused = StateEffect.define()
const pausedLine = Decoration.line({ class: 'cm-paused' })
const paused = StateField.define({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes)
    for (const e of tr.effects) if (e.is(setPaused)) set = e.value == null ? Decoration.none : Decoration.set([pausedLine.range(tr.state.doc.line(Math.max(1, Math.min(e.value, tr.state.doc.lines))).from)])
    return set
  },
  provide: f => EditorView.decorations.from(f)
})

// One Dark's grey comments are too faint to read on this background.
const readable = syntaxHighlighting(HighlightStyle.define([{ tag: [tags.meta, tags.comment], color: '#a3acbb' }]))
const light = EditorView.theme({
  '&': { backgroundColor: 'var(--bg, #fff)', color: 'var(--ink, #111)' },
  '.cm-gutters': { backgroundColor: 'var(--surface, #f6f6f6)', color: 'var(--muted, #888)', border: 'none' }
})

/** An editor bound to `parent`. Files are swapped with open(path, text); edits come back via onChange(path, text). */
export function createEditor({ parent, onChange, onCursor, onBreakpoints, complete, files = () => ({}), settings = {} }) {
  const theme = new Compartment()
  const lang = new Compartment()
  const look = new Compartment()
  const extras = new Compartment()
  const themeOf = s => THEMES[s.theme]?.ext ?? (s.theme === 'light' ? light : [readable, oneDark])
  const extrasOf = s => addons(s.extensions || [], { files, path: () => path })
  const states = new Map()
  let path = null
  const lookOf = s => [
    // The editor takes its surface colours from the IDE chrome so editor and panels read as one window.
    // Extension themes bring their own surface colours; the built-in ones take the IDE chrome's.
    Prec.highest(EditorView.theme({ '&': { fontSize: (s.fontSize || 14) + 'px', height: '100%', ...(THEMES[s.theme] ? {} : { backgroundColor: 'var(--m-bg, inherit)' }) }, '.cm-gutters': { ...(THEMES[s.theme] ? {} : { backgroundColor: 'var(--m-bg, inherit)' }), borderRight: '0' },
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
  const toggleBreak = (v, pos) => {
    const line = v.state.doc.lineAt(pos)
    let on = true
    v.state.field(breaks).between(line.from, line.from, () => { on = false })
    v.dispatch({ effects: setBreak.of({ pos: line.from, on }) })
    onBreakpoints?.(path, breakLines(v.state))
    return true
  }
  const extensions = p => [
    breaks, paused,
    gutter({ class: 'cm-bp-gutter', renderEmptyElements: true, markers: v => v.state.field(breaks), initialSpacer: () => spacer, domEventHandlers: { mousedown: (v, line) => toggleBreak(v, line.from) } }),
    basicSetup,
    EditorView.contentAttributes.of({ 'aria-label': 'Code', tabindex: '0' }),
    EditorView.editorAttributes.of({ 'data-no-translate': '' }),
    keymap.of([indentWithTab, { key: 'Mod-d', run: selectNextOccurrence }, { key: 'Mod-Shift-l', run: selectSelectionMatches },
      { key: 'Alt-Shift-ArrowDown', run: copyLineDown }, { key: 'Alt-ArrowUp', run: moveLineUp }, { key: 'Alt-ArrowDown', run: moveLineDown },
      { key: 'Mod-Shift-k', run: deleteLine }, { key: 'Mod-/', run: toggleComment }, { key: 'Mod-g', run: gotoLine }, { key: 'Mod-Shift-\\', run: cursorMatchingBracket }]),
    lintGutter(),
    ...ai,
    theme.of(themeOf(current)),
    lang.of(language(p)),
    extras.of(extrasOf(current)),
    look.of(lookOf(current)),
    EditorView.updateListener.of(u => {
      if (u.docChanged) { onChange?.(p, u.state.doc.toString()); if (u.state.field(breaks).size) onBreakpoints?.(p, breakLines(u.state)) }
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
    open(p, text, lines) {
      if (path != null) states.set(path, view.state)
      path = p
      let state = states.get(p)
      if (!state || state.doc.toString() !== text) state = EditorState.create({ doc: text, extensions: extensions(p) })
      view.setState(state)
      view.dispatch({ effects: [theme.reconfigure(themeOf(current)), look.reconfigure(lookOf(current)), extras.reconfigure(extrasOf(current))] })
      if (lines) editor.breakpoints(lines)
    },
    /** Sets this file's breakpoints from saved line numbers. */
    breakpoints(lines) {
      const doc = view.state.doc
      view.dispatch({ effects: [clearBreaks.of(null), ...lines.filter(n => n >= 1 && n <= doc.lines).map(n => setBreak.of({ pos: doc.line(n).from, on: true }))] })
    },
    breakpointLines: () => breakLines(view.state),
    toggleBreakpoint() { toggleBreak(view, view.state.selection.main.head) },
    /** Highlights the paused line (null clears it) and scrolls to it. */
    pause(line) {
      view.dispatch({ effects: setPaused.of(line ?? null), ...(line ? { selection: EditorSelection.cursor(view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines))).from), scrollIntoView: true } : {}) })
    },
    emmet: () => expandEmmet(view),
    snippet(template) { const r = view.state.selection.main; snippet(template)(view, null, r.from, r.to); view.focus() },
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
    settings(s) { current = { ...current, ...s }; view.dispatch({ effects: [theme.reconfigure(themeOf(current)), look.reconfigure(lookOf(current)), extras.reconfigure(extrasOf(current))] }) },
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
  emmet: v => expandEmmet(v),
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
