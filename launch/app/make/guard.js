// Reads a scene before it runs: which libraries it imports, where it does not parse, and a check in every loop, so that a
// loop that never ends is stopped instead of freezing the page. This catches mistakes; the walls are the sandbox's.
import { parser } from '@lezer/javascript'

/** { code, imports, broken }: the scene with its loops guarded (line numbers stay), the names it imports, and the first line
 * that is not JavaScript (0 when all is well). */
export function guard(code) {
  const tree = parser.parse(code), cuts = [], imports = new Set()
  let broken = 0
  tree.iterate({ enter: ({ name, type, from, to, node }) => {
    if (type.isError && !broken) broken = code.slice(0, from).split('\n').length
    if (name === 'ImportDeclaration' || name === 'ExportDeclaration') { const s = node.getChild('String'); if (s) imports.add(code.slice(s.from + 1, s.to - 1)) }
    if (name === 'DynamicImport' || name === 'import') { const s = /^import\s*\(\s*(['"])(.*?)\1/.exec(code.slice(from, from + 200)); if (s) imports.add(s[2]) }
    if (!['ForStatement', 'WhileStatement', 'DoStatement'].includes(name)) return
    // The body: the last part of for and while, the part after the word in do … while.
    const body = name === 'DoStatement' ? node.firstChild?.nextSibling : node.lastChild
    if (body && body.from < body.to && !body.type.isError && body.from > from && to >= body.to) cuts.push([body.from, 1, '{$$loop();'], [body.to, 0, '}'])
  } })
  if (broken) return { code, imports: [...imports], broken }
  let out = '', at = 0
  // Where one body ends and another begins, the end comes first.
  for (const [pos, , text] of cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { out += code.slice(at, pos) + text; at = pos }
  return { code: out + code.slice(at), imports: [...imports], broken }
}

/** A scene is JavaScript, or a page: its markup without scripts, and the scripts in order. */
export function parts(text) {
  if (!/^\s*(<!doctype|<html|<head|<body|<svg|<canvas|<style|<script|<div|<!--)/i.test(text)) return { markup: '', scripts: text.trim() ? [text] : [] }
  const doc = new DOMParser().parseFromString(text, 'text/html')
  const scripts = [...doc.querySelectorAll('script')].filter(s => !s.type || /module|javascript/.test(s.type)).map(s => { s.remove(); return s.textContent }).filter(s => s.trim())
  return { markup: [...doc.head.querySelectorAll('style')].map(s => s.outerHTML).join('') + doc.body.innerHTML, scripts }
}
