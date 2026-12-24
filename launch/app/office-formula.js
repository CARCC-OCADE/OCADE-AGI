// The spreadsheet formula language: A1 references, ranges, cross-sheet references ('My sheet'!A1:B3, $A$1, A:A),
// operators with Excel's precedence, ~200 functions and Excel's error values. Pure: the workbook supplies cell
// values through `ctx.get`, so evaluation is memoised and circular references are caught by the caller.
import { format, roundTo } from './office-format.js'

export class Err { constructor(code) { this.error = code } toString() { return this.error } }
export const ERR = Object.fromEntries(['#DIV/0!', '#REF!', '#NAME?', '#VALUE!', '#N/A', '#NUM!', '#NULL!', '#CIRCULAR!', '#SPILL!', '#CALC!'].map(c => [c, new Err(c)]))
export const isErr = v => v instanceof Err

// ---------- addresses ----------
export const colName = c => { let s = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s; return s }
export const colIndex = s => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
export const addr = (r, c) => colName(c) + (r + 1)
/** "B3" -> { r: 2, c: 1 } (0-based), or null. */
export function parseAddr(a) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(String(a).trim())
  return m ? { r: +m[2] - 1, c: colIndex(m[1]) } : null
}
/** "A1:C4" -> { r1, c1, r2, c2 } normalised, or null. */
export function parseRange(a) {
  const [x, y = x] = String(a).split(':')
  const p = parseAddr(x)
  const q = parseAddr(y)
  return p && q ? { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) } : null
}
export const rangeName = ({ r1, c1, r2, c2 }) => r1 === r2 && c1 === c2 ? addr(r1, c1) : addr(r1, c1) + ':' + addr(r2, c2)

// ---------- tokens ----------
const SHEET = String.raw`(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\w.]*))!`
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})`
const TOKEN = new RegExp([
  String.raw`(?<ws>\s+)`,
  String.raw`(?<str>"(?:[^"]|"")*")`,
  String.raw`(?<err>#(?:DIV\/0!|REF!|NAME\?|VALUE!|N\/A|NUM!|NULL!|CIRCULAR!|SPILL!|CALC!))`,
  String.raw`(?<struct>(?:[\p{L}_][\p{L}\p{M}\w.]*)?\[(?:[^\[\]]|\[[^\[\]]*\])*\])`,
  `(?<ref>(?:${SHEET})?(?:${CELL}(?::${CELL})?|(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})|(\\$?)(\\d{1,7}):(\\$?)(\\d{1,7})))(?![\\w(])`,
  String.raw`(?<num>\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)`,
  String.raw`(?<bool>(?:[Tt][Rr][Uu][Ee]|[Ff][Aa][Ll][Ss][Ee])(?![\w(.]))`,
  String.raw`(?<fn>[A-Za-z_][\w.]*(?=\s*\())`,
  String.raw`(?<name>[\p{L}_][\p{L}\p{M}\w.]*)`,
  String.raw`(?<op><>|<=|>=|[-+*/^&=<>%(),;:{}@#])`
].join('|'), 'gyu')

/** Tokens with their text spans, so references can be rewritten in place (fill, insert/delete rows). */
export function tokenize(src) {
  const out = []
  TOKEN.lastIndex = 0
  let at = 0
  while (at < src.length) {
    TOKEN.lastIndex = at
    const m = TOKEN.exec(src)
    if (!m) throw ERR['#NAME?']
    const kind = Object.keys(m.groups).find(k => m.groups[k] != null)
    if (kind !== 'ws') out.push({ kind, text: m[0], from: at, to: at + m[0].length, m })
    at += m[0].length
  }
  return out
}

/** The parts of a reference token: sheet, then either cell(s), whole columns or whole rows, with $ flags. */
function refParts(m) {
  // Capture groups follow TOKEN: ws str err struct ref | sheetQ sheet | $c c $r r | $c2 c2 $r2 r2 | $colA colA $colB colB | $rowA rowA $rowB rowB
  const g = m.slice(2)
  const sheet = g[4] != null ? g[4].replace(/''/g, "'") : g[5] ?? null
  if (g[7] != null) {
    const a = { ac: g[6] === '$', c: colIndex(g[7]), ar: g[8] === '$', r: +g[9] - 1 }
    const b = g[11] != null ? { ac: g[10] === '$', c: colIndex(g[11]), ar: g[12] === '$', r: +g[13] - 1 } : null
    return { sheet, kind: b ? 'range' : 'cell', a, b }
  }
  if (g[15] != null) return { sheet, kind: 'cols', a: { ac: g[14] === '$', c: colIndex(g[15]) }, b: { ac: g[16] === '$', c: colIndex(g[17]) } }
  return { sheet, kind: 'rows', a: { ar: g[18] === '$', r: +g[19] - 1 }, b: { ar: g[20] === '$', r: +g[21] - 1 } }
}
export const quoteSheet = s => /^[A-Za-z_][\w.]*$/.test(s) && !/^[A-Za-z]{1,3}\d+$|^R\d*C\d*$/i.test(s) ? s : `'${s.replace(/'/g, "''")}'`
function refText(p) {
  const pre = p.sheet != null ? quoteSheet(p.sheet) + '!' : ''
  const cell = x => (x.ac ? '$' : '') + colName(x.c) + (x.ar ? '$' : '') + (x.r + 1)
  if (p.kind === 'cell') return pre + cell(p.a)
  if (p.kind === 'range') return pre + cell(p.a) + ':' + cell(p.b)
  if (p.kind === 'cols') return pre + (p.a.ac ? '$' : '') + colName(p.a.c) + ':' + (p.b.ac ? '$' : '') + colName(p.b.c)
  return pre + (p.a.ar ? '$' : '') + (p.a.r + 1) + ':' + (p.b.ar ? '$' : '') + (p.b.r + 1)
}

/**
 * Rewrites every reference in a formula. `fn(part, sheetOfRef)` returns the new part, or null for #REF!.
 * Used for copy/fill (shift relative refs), inserting/deleting rows and columns, and renaming sheets.
 */
export function rewrite(formula, fn) {
  if (!String(formula).startsWith('=')) return formula
  let tokens
  try { tokens = tokenize(formula.slice(1)) } catch { return formula }
  let out = ''
  let at = 0
  const src = formula.slice(1)
  for (const t of tokens) {
    if (t.kind !== 'ref') continue
    const next = fn(refParts(t.m))
    out += src.slice(at, t.from) + (next ? refText(next) : '#REF!')
    at = t.to
  }
  return '=' + out + src.slice(at)
}
/** Copying a formula by (dr, dc) moves its relative references, as Excel does. */
export function shift(formula, dr, dc) {
  return rewrite(formula, p => {
    const move = x => ({ ...x, ...(x.r != null && !x.ar ? { r: x.r + dr } : {}), ...(x.c != null && !x.ac ? { c: x.c + dc } : {}) })
    const q = { ...p, a: move(p.a), b: p.b && move(p.b) }
    const bad = [q.a, q.b].filter(Boolean).some(x => x.r < 0 || x.c < 0)
    return bad ? null : q
  })
}

// ---------- parser ----------
const REFISH = new Set(['ref', 'struct', 'span', 'cross'])
/** Table1[Amount], Table1[[#Headers],[Qty]:[Total]], [@Amount] -> { table, area, from, to, row }. */
function structParts(text) {
  const at = text.indexOf('[')
  const out = { table: text.slice(0, at) || null, area: 'data', from: null, to: null }
  let inner = text.slice(at + 1, -1).trim()
  if (inner.startsWith('@')) { out.area = 'row'; inner = inner.slice(1) }
  const parts = inner.startsWith('[') ? [...inner.matchAll(/\[([^\]]*)\]|:/g)].map(m => m[1] ?? ':') : inner ? [inner] : []
  for (const p of parts) {
    const a = { '#all': 'all', '#data': 'data', '#headers': 'headers', '#totals': 'totals', '#this row': 'row' }[p.trim().toLowerCase()]
    if (a) out.area = a
    else if (p !== ':') { if (out.from == null) out.from = p.replace(/'(.)/g, '$1'); else out.to = p.replace(/'(.)/g, '$1') }
  }
  return out
}
const PREC = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 }
export function parse(src) {
  const tokens = tokenize(src)
  let i = 0
  const peek = () => tokens[i]
  const take = text => { const t = tokens[i]; if (!t || (text && t.text !== text)) throw ERR['#VALUE!']; i++; return t }
  const primary = () => {
    const t = take()
    if (t.kind === 'num') return { t: 'num', v: +t.text }
    if (t.kind === 'str') return { t: 'str', v: t.text.slice(1, -1).replace(/""/g, '"') }
    if (t.kind === 'bool') return { t: 'bool', v: t.text.toUpperCase() === 'TRUE' }
    if (t.kind === 'err') return { t: 'err', v: ERR[t.text] }
    if (t.kind === 'ref') return { t: 'ref', ...refParts(t.m) }
    if (t.kind === 'struct') return { t: 'struct', ...structParts(t.text) }
    if (t.kind === 'name') return { t: 'name', v: t.text.replace(/^_xlpm\./i, '') }
    if (t.kind === 'fn') {
      take('(')
      const args = []
      if (peek()?.text !== ')') {
        do {
          if (peek()?.text === ',' || peek()?.text === ')') args.push({ t: 'blank' })
          else args.push(expr(0))
        } while ((peek()?.text === ',' || peek()?.text === ';') && take())
      }
      take(')')
      return { t: 'fn', name: t.text.toUpperCase().replace(/^(_XLFN\.|_XLWS\.|_XLUDF\.)+/, ''), args }
    }
    if (t.text === '@') return { t: 'fn', name: 'SINGLE', args: [primary()] }
    if (t.text === '(') {
      const list = [expr(0)]
      while (peek()?.text === ',') { take(); list.push(expr(0)) }
      take(')')
      return list.length > 1 ? { t: 'union', list } : list[0]
    }
    if (t.text === '{') {
      // Array constant {1,2;3,4}
      const rows = [[]]
      while (peek() && peek().text !== '}') {
        const n = peek()
        if (n.text === ',') { take(); continue }
        if (n.text === ';') { take(); rows.push([]); continue }
        rows.at(-1).push(evaluate(unary(), {}))
      }
      take('}')
      return { t: 'array', v: rows }
    }
    throw ERR['#VALUE!']
  }
  const unary = () => {
    if (peek()?.text === '-') { take(); return { t: 'neg', a: unary() } }
    if (peek()?.text === '+') { take(); return unary() }
    let e = primary()
    for (;;) {
      const n = peek()
      if (n?.text === '%') { take(); e = { t: 'pct', a: e } }
      else if (n?.text === '#') { take(); e = { t: 'fn', name: 'ANCHORARRAY', args: [e] } }
      else if (n?.text === ':') { take(); e = { t: 'span', a: e, b: primary() } } // C2:INDEX(C:C,5)
      else if (n && REFISH.has(e.t) && (REFISH.has(n.kind) || n.text === '(')) e = { t: 'cross', a: e, b: primary() } // a space between ranges: where they meet
      else return e
    }
  }
  // Precedence climbing; every binary operator is left-associative, as in Excel (2^3^2 = 64).
  const expr = min => {
    let left = unary()
    for (;;) {
      const op = peek()?.text
      const p = PREC[op]
      if (!p || p < min) return left
      take()
      left = { t: 'bin', op, a: left, b: expr(p + 1) }
    }
  }
  const tree = expr(0)
  if (i < tokens.length) throw ERR['#VALUE!']
  return tree
}

// ---------- values ----------
export const isBlank = v => v == null || v === ''
const num = v => {
  if (isErr(v)) throw v
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return +v
  if (isBlank(v)) return 0
  const s = String(v).trim()
  const pct = /%$/.test(s)
  const n = Number(s.replace(/[,$₹€£%]/g, ''))
  if (s === '' || Number.isNaN(n)) { const d = toSerial(s); if (d != null) return d; throw ERR['#VALUE!'] }
  return pct ? n / 100 : n
}
const str = v => { if (isErr(v)) throw v; return v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? fmtNum(v) : String(v) }
const fmtNum = n => Number.isInteger(n) ? String(n) : String(+n.toPrecision(15))
const bool = v => { if (isErr(v)) throw v; if (typeof v === 'string') { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; throw ERR['#VALUE!'] } return Boolean(v) }
/** Whether an argument was written as a reference: text and TRUE/FALSE inside references are skipped, typed ones count. */
const isRef = n => !!n && (REFISH.has(n.t) || n.t === 'union' || n.t === 'name' || (n.t === 'fn' && /^(INDEX|OFFSET|INDIRECT)$/.test(n.name)))
const least = x => { let m = Infinity; for (const v of x) if (v < m) m = v; return m }
const most = x => { let m = -Infinity; for (const v of x) if (v > m) m = v; return m }
const flat = args => args.flatMap(a => (Array.isArray(a) ? a.flat() : [a]))
/** Numbers from arguments the way SUM reads them: numbers in ranges, coerced literals; text in ranges is skipped. */
const nums = (args, raw = []) => {
  const out = []
  args.forEach((a, i) => {
    if (Array.isArray(a)) for (const row of a) for (const v of row) { if (typeof v === 'number') out.push(v); else if (isErr(v)) throw v }
    else if (!isRef(raw[i])) out.push(num(a))
    else { if (isErr(a)) throw a; if (typeof a === 'number') out.push(a) }
  })
  return out
}
const grid = v => (Array.isArray(v) ? v : [[v]])

// Dates are Excel serial numbers: days since 1899-12-30, fraction = time of day.
const EPOCH = Date.UTC(1899, 11, 30)
export const fromDate = d => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - EPOCH) / 86_400_000
export const toDate = n => { const d = new Date(EPOCH + Math.round(n * 86_400_000)); return d }
const ymd = (y, m, d) => (Date.UTC(y, m - 1, d) - EPOCH) / 86_400_000
/** "2026-03-05", "05/03/2026" (day first unless the first part is over 12... US order m/d/y), "5 Mar 2026". */
export function toSerial(s) {
  s = String(s).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s)
  if (m) return ymd(+m[1], +m[2], +m[3]) + ((+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) / 86400
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (m) return +m[1] > 12 ? ymd(+m[3], +m[2], +m[1]) : ymd(+m[3], +m[1], +m[2])
  m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(s)
  const months = 'janfebmaraprmayjunjulaugsepoctnovdec'
  if (m && months.includes(m[2].toLowerCase())) return ymd(+m[3], months.indexOf(m[2].toLowerCase()) / 3 + 1, +m[1])
  return null
}
const parts = n => { const d = toDate(Math.floor(n)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() } }

// Criteria such as ">5", "<>done", "a*", 10 for SUMIF/COUNTIF and friends.
export function criterion(c) {
  if (isErr(c)) return v => isErr(v) && v.error === c.error
  if (c == null) c = 0
  if (typeof c === 'number') return v => v === c || (typeof v === 'string' && v.trim() !== '' && Number(v) === c)
  if (typeof c === 'boolean') return v => v === c
  const [, op = '=', raw] = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(str(c))
  const wanted = /^(true|false)$/i.test(raw.trim()) ? /^true$/i.test(raw.trim()) : null
  if (wanted != null && (op === '=' || op === '<>')) return v => (v === wanted) === (op === '=')
  const n = asNumber(raw)
  const by = { '=': (x, y) => x === y, '<>': (x, y) => x !== y, '<': (x, y) => x < y, '>': (x, y) => x > y, '<=': (x, y) => x <= y, '>=': (x, y) => x >= y }[op]
  if (n != null) {
    const ordered = op !== '=' && op !== '<>'
    return v => (typeof v === 'number' ? by(v, n) : !ordered && typeof v === 'string' && v.trim() !== '' && Number(v) === n ? op === '=' : op === '<>')
  }
  if (op !== '=' && op !== '<>') { const target = raw.toLowerCase(); return v => typeof v === 'string' && v !== '' && by(v.toLowerCase(), target) }
  if (raw === '') return op === '=' ? v => (str(c) === '=' ? v == null : isBlank(v)) : v => (str(c) === '<>' ? v != null : !isBlank(v))
  const re = wildcard(raw, true)
  return v => (typeof v === 'string' && re.test(v)) === (op === '=')
}
/** A number, percentage, money or date typed as text ("12%", "2026-03-01"), or null. */
function asNumber(s) {
  s = s.trim()
  if (s === '') return null
  if (!Number.isNaN(Number(s))) return Number(s)
  if (/^-?[$₹€£]?[\d,]+(\.\d+)?%?$/.test(s)) { const x = Number(s.replace(/[$₹€£,%]/g, '')); return Number.isNaN(x) ? null : s.endsWith('%') ? x / 100 : x }
  return toSerial(s)
}
/** Excel's wildcards (* ? and ~ before either) as a regular expression. */
const wildcard = (s, whole) => new RegExp((whole ? '^' : '') + s.replace(/~([*?~])|([*?])|([.+^${}()|[\]\\])/g, (m, esc, wild, special) => (esc ? '\\' + esc : wild === '*' ? '[\\s\\S]*' : wild ? '[\\s\\S]' : '\\' + special)).replace(/\\~/g, '~') + (whole ? '$' : ''), 'i')

// ---------- functions ----------
const stat = xs => { const n = xs.length; const mean = xs.reduce((a, b) => a + b, 0) / n; return { n, mean, ss: xs.reduce((a, b) => a + (b - mean) ** 2, 0) } }
const round = (x, d) => roundTo(x, Math.trunc(d))
/** Counts steps of `s` in `x` without the last-digit noise of binary fractions (0.3 / 0.1 is 3). */
const steps = (x, s) => Number((x / s).toPrecision(15))
const whole = v => Math.trunc(num(v))
const pickIf = (range, crit, sum) => {
  const r = grid(range).flat()
  const s = sum ? grid(sum).flat() : r
  const test = criterion(crit)
  const out = []
  for (let i = 0; i < r.length; i++) if (test(r[i])) out.push(s[i])
  return out
}
const multiIf = (pairs, values) => {
  const tests = []
  for (let i = 0; i < pairs.length; i += 2) tests.push([grid(pairs[i]).flat(), criterion(pairs[i + 1])])
  const v = values ? grid(values).flat() : tests[0][0]
  if (tests.some(([r]) => r.length !== v.length)) throw ERR['#VALUE!']
  return v.filter((_, i) => tests.every(([r, t]) => t(r[i])))
}
const numsOnly = xs => xs.filter(v => typeof v === 'number')
/** What SUMIF adds up: errors among the matches are errors, text is skipped. */
const numsOrErr = xs => { const e = xs.find(isErr); if (e) throw e; return numsOnly(xs) }
/** SUMIF(A2:A9, x, C2) adds from C2 in the shape of A2:A9, as Excel does. */
const sumLike = (a, c, raw) => {
  const [rg, , sm] = raw
  if (!a[2] || sm?.t !== 'ref' || rg?.t !== 'ref' || !rg.b || rg.kind !== 'range' || (sm.kind !== 'cell' && sm.kind !== 'range')) return a[2] ?? null
  const h = Math.abs(rg.b.r - rg.a.r); const w = Math.abs(rg.b.c - rg.a.c); const r1 = Math.min(sm.a.r, sm.b?.r ?? sm.a.r); const c1 = Math.min(sm.a.c, sm.b?.c ?? sm.a.c)
  return c.range(sm.sheet ?? c.sheet, { r1, c1, r2: r1 + h, c2: c1 + w })
}
const lookupMatch = (value, list, mode = 0) => {
  if (mode === 0) {
    if (value == null) value = 0
    const test = typeof value === 'string' && /[*?~]/.test(value) ? criterion(value) : v => (typeof v === 'string' && typeof value === 'string' ? v.toLowerCase() === value.toLowerCase() : v === value)
    return list.findIndex(test)
  }
  // Approximate: the largest value <= target (mode 1) in sorted data, or the smallest >= (mode -1).
  let best = -1
  list.forEach((v, i) => {
    if (isBlank(v) || typeof v !== typeof value) return
    if (mode === 1 ? v <= value : v >= value) { if (best < 0 || (mode === 1 ? v >= list[best] : v <= list[best])) best = i }
  })
  return best
}
const pmt = (rate, n, pv, fv = 0, type = 0) => rate === 0 ? -(pv + fv) / n : -(rate * (fv + pv * (1 + rate) ** n)) / ((1 + rate * type) * ((1 + rate) ** n - 1))
const fvf = (rate, n, payment, pv = 0, type = 0) => rate === 0 ? -(pv + payment * n) : -(pv * (1 + rate) ** n + payment * (1 + rate * type) * ((1 + rate) ** n - 1) / rate)
const npv = (rate, flows) => flows.reduce((a, f, i) => a + f / (1 + rate) ** (i + 1), 0)
const irr = (flows, guess = 0.1) => {
  let r = guess
  for (let k = 0; k < 100; k++) {
    let f = 0
    let d = 0
    flows.forEach((c, i) => { f += c / (1 + r) ** i; d -= (i * c) / (1 + r) ** (i + 1) })
    if (d === 0 || !Number.isFinite(f)) break
    const next = r - f / d
    if (Math.abs(next - r) < 1e-12) return next
    r = next
  }
  // Newton's steps ran away: look for a change of sign and halve.
  const f = x => flows.reduce((a, c, i) => a + c / (1 + x) ** i, 0)
  for (let lo = -0.99; lo < 10; lo += 0.05) { let a = lo; let b = lo + 0.05; if (f(a) * f(b) > 0) continue; for (let k = 0; k < 200; k++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m } return (a + b) / 2 }
  throw ERR['#NUM!']
}
/** TRUE/FALSE values as AND and OR read them: text and blanks inside ranges are skipped. */
const truths = (args, raw) => {
  const out = []
  args.forEach((a, i) => {
    if (Array.isArray(a) || isRef(raw[i])) { for (const v of grid(a).flat()) { if (isErr(v)) throw v; if (typeof v === 'number' || typeof v === 'boolean') out.push(!!v) } } else if (a != null) out.push(bool(a))
  })
  if (!out.length) throw ERR['#VALUE!']
  return out
}
/** Seconds since midnight of a date and time, rounded to whole seconds. */
const clock = n => { const v = num(n); if (v < 0) throw ERR['#NUM!']; return Math.round((v % 1) * 86400) % 86400 }

/** The cells an expression points at, for functions that need a place and not values: { sheet, r1, c1, r2, c2 }. */
function areaOf(n, c) {
  const one = v => { v = cellOf(v); return Math.trunc(num(v)) }
  if (n?.t === 'ref') {
    const sheet = n.sheet ?? c.sheet
    if (c.sheets && !c.sheets.has(sheet)) throw ERR['#REF!']
    if (n.kind === 'cols') return { sheet, r1: 0, r2: 1_048_575, c1: Math.min(n.a.c, n.b.c), c2: Math.max(n.a.c, n.b.c) }
    if (n.kind === 'rows') return { sheet, c1: 0, c2: 16_383, r1: Math.min(n.a.r, n.b.r), r2: Math.max(n.a.r, n.b.r) }
    const b = n.b || n.a
    return { sheet, r1: Math.min(n.a.r, b.r), c1: Math.min(n.a.c, b.c), r2: Math.max(n.a.r, b.r), c2: Math.max(n.a.c, b.c) }
  }
  if (n?.t === 'struct') { const g = c.table?.(n); if (!g) throw ERR['#REF!']; return g }
  if (n?.t === 'name') { const def = c.nameNode?.(n.v); if (def) return areaOf(def, c) }
  if (n?.t === 'span') { const a = areaOf(n.a, c); const b = areaOf(n.b, c); return { sheet: a.sheet, r1: Math.min(a.r1, b.r1), c1: Math.min(a.c1, b.c1), r2: Math.max(a.r2, b.r2), c2: Math.max(a.c2, b.c2) } }
  if (n?.t === 'cross') {
    const a = areaOf(n.a, c); const b = areaOf(n.b, c)
    const g = { sheet: a.sheet, r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1), r2: Math.min(a.r2, b.r2), c2: Math.min(a.c2, b.c2) }
    if (a.sheet !== b.sheet || g.r1 > g.r2 || g.c1 > g.c2) throw ERR['#NULL!']
    return g
  }
  if (n?.t === 'fn') {
    const arg = i => (n.args[i] ? evaluate(n.args[i], c) : undefined)
    if (n.name === 'INDIRECT') {
      const text = str(cellOf(arg(0))).trim()
      let node
      try { node = parse(text) } catch { throw ERR['#REF!'] }
      if (!['ref', 'name', 'struct'].includes(node.t)) throw ERR['#REF!']
      return areaOf(node, c)
    }
    if (n.name === 'OFFSET') {
      const g = areaOf(n.args[0], c)
      const h = n.args[3] && n.args[3].t !== 'blank' ? one(arg(3)) : g.r2 - g.r1 + 1
      const w = n.args[4] && n.args[4].t !== 'blank' ? one(arg(4)) : g.c2 - g.c1 + 1
      const r = g.r1 + one(arg(1) ?? 0) + (h < 0 ? h + 1 : 0); const col = g.c1 + one(arg(2) ?? 0) + (w < 0 ? w + 1 : 0)
      if (r < 0 || col < 0 || !h || !w) throw ERR['#REF!']
      return { sheet: g.sheet, r1: r, c1: col, r2: r + Math.abs(h) - 1, c2: col + Math.abs(w) - 1 }
    }
    if (n.name === 'INDEX') {
      const g = areaOf(n.args[0], c)
      let r = one(arg(1) ?? 0); let k = one(arg(2) ?? 0)
      if (g.r1 === g.r2 && !n.args[2]) { k = r; r = 1 }
      if (r < 0 || k < 0 || r > g.r2 - g.r1 + 1 || k > g.c2 - g.c1 + 1) throw ERR['#REF!']
      return { sheet: g.sheet, r1: r ? g.r1 + r - 1 : g.r1, r2: r ? g.r1 + r - 1 : g.r2, c1: k ? g.c1 + k - 1 : g.c1, c2: k ? g.c1 + k - 1 : g.c2 }
    }
    if (n.name === 'IF') return areaOf(bool(cellOf(arg(0))) ? n.args[1] : n.args[2], c)
    if (n.name === 'CHOOSE') return areaOf(n.args[one(arg(0))], c)
  }
  throw ERR['#VALUE!']
}
const readArea = (g, c) => (g.r1 === g.r2 && g.c1 === g.c2 ? c.get(g.sheet, g.r1, g.c1) ?? null : c.range(g.sheet, g, g.r2 >= 1_048_575 || g.c2 >= 16_383))

/** Function table: (args, ctx, rawArgs) => value. Args are evaluated; ranges arrive as 2D arrays. */
export const FN = {
  SUM: (a, c, r) => nums(a, r).reduce((x, y) => x + y, 0),
  AVERAGE: (a, c, r) => { const x = nums(a, r); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  AVERAGEA: a => { const x = flat(a).filter(v => !isBlank(v)).map(v => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0)); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  MIN: (a, c, r) => { const x = nums(a, r); return x.length ? least(x) : 0 },
  MAX: (a, c, r) => { const x = nums(a, r); return x.length ? most(x) : 0 },
  COUNT: (a, c, raw) => a.reduce((n, v, i) => { if (!Array.isArray(v)) return n + (typeof v === 'number' || (!isRef(raw[i]) && !isErr(v) && (typeof v === 'boolean' || (typeof v === 'string' && asNumber(v) != null))) ? 1 : 0); for (const row of v) for (const x of row) if (typeof x === 'number') n++; return n }, 0),
  COUNTA: a => flat(a).filter(v => v != null).length,
  COUNTBLANK: (a, c, raw) => { const n = raw[0]; const g = grid(a[0]); const here = g.flat().filter(isBlank).length; return n?.t === 'ref' && n.kind === 'cols' ? here + (1_048_576 - g.length) * g[0].length : here },
  PRODUCT: (a, c, r) => nums(a, r).reduce((x, y) => x * y, 1),
  ROUND: ([x, d = 0]) => round(num(x), num(d)),
  ROUNDUP: ([x, d = 0]) => { const v = num(x); const p = whole(d); return Math.sign(v) * roundTo(Math.ceil(steps(Math.abs(v), 10 ** -p)) * 10 ** -p, Math.max(0, p)) },
  ROUNDDOWN: ([x, d = 0]) => { const v = num(x); const p = whole(d); return Math.sign(v) * roundTo(Math.floor(steps(Math.abs(v), 10 ** -p)) * 10 ** -p, Math.max(0, p)) },
  MROUND: ([x, m]) => { const a = num(x); const b = num(m); if (!b || !a) return 0; if (a * b < 0) throw ERR['#NUM!']; return Number((round(steps(a, b), 0) * b).toPrecision(15)) },
  INT: ([x]) => Math.floor(num(x)),
  TRUNC: a => FN.ROUNDDOWN(a),
  ABS: ([x]) => Math.abs(num(x)),
  SIGN: ([x]) => Math.sign(num(x)),
  MOD: ([x, y]) => { const b = num(y); if (b === 0) throw ERR['#DIV/0!']; const a = num(x); return a - b * Math.floor(a / b) },
  QUOTIENT: ([x, y]) => { if (num(y) === 0) throw ERR['#DIV/0!']; return Math.trunc(num(x) / num(y)) },
  POWER: ([x, y]) => arith('^', x, y),
  SQRT: ([x]) => { const v = num(x); if (v < 0) throw ERR['#NUM!']; return Math.sqrt(v) },
  EXP: ([x]) => Math.exp(num(x)),
  LN: ([x]) => { if (num(x) <= 0) throw ERR['#NUM!']; return Math.log(num(x)) },
  LOG: ([x, b = 10]) => { if (num(x) <= 0 || num(b) <= 0) throw ERR['#NUM!']; if (num(b) === 1) throw ERR['#DIV/0!']; return num(b) === 10 ? Math.log10(num(x)) : num(b) === 2 ? Math.log2(num(x)) : Math.log(num(x)) / Math.log(num(b)) },
  LOG10: ([x]) => { if (num(x) <= 0) throw ERR['#NUM!']; return Math.log10(num(x)) },
  PI: () => Math.PI,
  RAND: () => Math.random(),
  RANDBETWEEN: ([a, b]) => Math.floor(Math.random() * (num(b) - num(a) + 1)) + num(a),
  CEILING: ([x, s = 1]) => { const a = num(x); const b = num(s); if (!a || !b) return 0; if (a > 0 && b < 0) throw ERR['#NUM!']; return Number((Math.ceil(steps(a, b)) * b).toPrecision(15)) },
  'CEILING.MATH': ([x, s = 1, m = 0]) => { const a = num(x); const b = Math.abs(num(s)); if (!b) return 0; return Number(((a < 0 && num(m) ? Math.floor(steps(a, b)) : Math.ceil(steps(a, b))) * b).toPrecision(15)) },
  FLOOR: ([x, s = 1]) => { const a = num(x); const b = num(s); if (!a) return 0; if (!b) throw ERR['#DIV/0!']; if (a > 0 && b < 0) throw ERR['#NUM!']; return Number((Math.floor(steps(a, b)) * b).toPrecision(15)) },
  'FLOOR.MATH': ([x, s = 1, m = 0]) => { const a = num(x); const b = Math.abs(num(s)); if (!b) return 0; return Number(((a < 0 && num(m) ? Math.ceil(steps(a, b)) : Math.floor(steps(a, b))) * b).toPrecision(15)) },
  EVEN: ([x]) => { const v = num(x); const r = Math.ceil(Math.abs(v) / 2) * 2; return v < 0 ? -r : r },
  ODD: ([x]) => { const v = num(x); let r = Math.ceil(Math.abs(v)); if (r % 2 === 0) r++; return v < 0 ? -r : r },
  FACT: ([x]) => { if (num(x) < 0) throw ERR['#NUM!']; let f = 1; for (let i = 2; i <= num(x); i++) f *= i; return f },
  COMBIN: ([n, k]) => { n = whole(n); k = whole(k); if (k < 0 || n < k) throw ERR['#NUM!']; let r = 1; for (let i = 1; i <= num(k); i++) r = (r * (num(n) - num(k) + i)) / i; return Math.round(r) },
  GCD: (a, c, r) => nums(a, r).reduce((x, y) => { x = Math.abs(x); y = Math.abs(y); while (y) [x, y] = [y, x % y]; return x }),
  LCM: (a, c, r) => nums(a, r).reduce((x, y) => { let g = x; let h = y; while (h) [g, h] = [h, g % h]; return Math.abs(x * y) / g }),
  SIN: ([x]) => Math.sin(num(x)), COS: ([x]) => Math.cos(num(x)), TAN: ([x]) => Math.tan(num(x)),
  ASIN: ([x]) => Math.asin(num(x)), ACOS: ([x]) => Math.acos(num(x)), ATAN: ([x]) => Math.atan(num(x)), ATAN2: ([x, y]) => Math.atan2(num(y), num(x)),
  DEGREES: ([x]) => (num(x) * 180) / Math.PI, RADIANS: ([x]) => (num(x) * Math.PI) / 180,
  SUMSQ: (a, c, r) => nums(a, r).reduce((x, y) => x + y * y, 0),
  SUMPRODUCT: a => { const arrays = a.map(x => grid(x).flat()); return arrays[0].reduce((s, _, i) => s + arrays.reduce((p, arr) => p * (typeof arr[i] === 'number' ? arr[i] : 0), 1), 0) },
  MEDIAN: (a, c, r) => { const x = nums(a, r).sort((p, q) => p - q); if (!x.length) throw ERR['#NUM!']; const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2 },
  MODE: (a, c, r) => { const counts = new Map(); for (const v of nums(a, r)) counts.set(v, (counts.get(v) || 0) + 1); let best = null; let n = 1; for (const [v, k] of counts) if (k > n) { best = v; n = k } if (best == null) throw ERR['#N/A']; return best },
  'STDEV.S': (a, c, r) => { const s = stat(nums(a, r)); if (s.n < 2) throw ERR['#DIV/0!']; return Math.sqrt(s.ss / (s.n - 1)) },
  'STDEV.P': (a, c, r) => { const s = stat(nums(a, r)); if (!s.n) throw ERR['#DIV/0!']; return Math.sqrt(s.ss / s.n) },
  'VAR.S': (a, c, r) => { const s = stat(nums(a, r)); if (s.n < 2) throw ERR['#DIV/0!']; return s.ss / (s.n - 1) },
  'VAR.P': (a, c, r) => { const s = stat(nums(a, r)); if (!s.n) throw ERR['#DIV/0!']; return s.ss / s.n },
  LARGE: ([a, k]) => { const x = numsOnly(grid(a).flat()).sort((p, q) => q - p); const v = x[num(k) - 1]; if (v == null) throw ERR['#NUM!']; return v },
  SMALL: ([a, k]) => { const x = numsOnly(grid(a).flat()).sort((p, q) => p - q); const v = x[num(k) - 1]; if (v == null) throw ERR['#NUM!']; return v },
  RANK: ([v, a, order = 0]) => { const x = numsOnly(grid(a).flat()); const t = num(v); if (!x.includes(t)) throw ERR['#N/A']; return 1 + x.filter(y => (num(order) ? y < t : y > t)).length },
  PERCENTILE: ([a, k]) => { const x = numsOnly(grid(a).flat()).sort((p, q) => p - q); const p = num(k) * (x.length - 1); const lo = Math.floor(p); return x[lo] + (x[Math.min(lo + 1, x.length - 1)] - x[lo]) * (p - lo) },
  QUARTILE: ([a, q]) => FN.PERCENTILE([a, num(q) / 4]),
  CORREL: ([a, b]) => { const x = grid(a).flat(); const y = grid(b).flat(); const p = x.map((v, i) => [v, y[i]]).filter(([u, w]) => typeof u === 'number' && typeof w === 'number'); const sx = stat(p.map(q => q[0])); const sy = stat(p.map(q => q[1])); const cov = p.reduce((s, [u, w]) => s + (u - sx.mean) * (w - sy.mean), 0); return cov / Math.sqrt(sx.ss * sy.ss) },
  SUMIF: (a, c, raw) => numsOrErr(pickIf(a[0], a[1], sumLike(a, c, raw))).reduce((x, y) => x + y, 0),
  SUMIFS: ([sum, ...pairs]) => numsOrErr(multiIf(pairs, sum)).reduce((x, y) => x + y, 0),
  COUNTIF: ([range, crit]) => pickIf(range, crit).length,
  COUNTIFS: pairs => multiIf(pairs).length,
  AVERAGEIF: (a, c, raw) => { const x = numsOrErr(pickIf(a[0], a[1], sumLike(a, c, raw))); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  AVERAGEIFS: ([avg, ...pairs]) => { const x = numsOrErr(multiIf(pairs, avg)); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  MAXIFS: ([m, ...pairs]) => { const x = numsOnly(multiIf(pairs, m)); return x.length ? most(x) : 0 },
  MINIFS: ([m, ...pairs]) => { const x = numsOnly(multiIf(pairs, m)); return x.length ? least(x) : 0 },
  // Logical (IF, IFERROR and friends are lazy: see LAZY below).
  AND: (a, c, raw) => truths(a, raw).every(Boolean),
  OR: (a, c, raw) => truths(a, raw).some(Boolean),
  XOR: (a, c, raw) => truths(a, raw).filter(Boolean).length % 2 === 1,
  NOT: ([x]) => !bool(x),
  TRUE: () => true,
  FALSE: () => false,
  ISBLANK: ([x]) => x == null, ISNUMBER: ([x]) => typeof x === 'number', ISTEXT: ([x]) => typeof x === 'string', ISNONTEXT: ([x]) => typeof x !== 'string',
  ISLOGICAL: ([x]) => typeof x === 'boolean', ISERROR: ([x]) => isErr(x), ISERR: ([x]) => isErr(x) && x.error !== '#N/A', ISNA: ([x]) => isErr(x) && x.error === '#N/A',
  ISEVEN: ([x]) => Math.trunc(num(x)) % 2 === 0, ISODD: ([x]) => Math.abs(Math.trunc(num(x)) % 2) === 1,
  NA: () => { throw ERR['#N/A'] },
  CHOOSE: ([i, ...xs]) => { const v = xs[whole(i) - 1]; if (v === undefined) throw ERR['#VALUE!']; return v },
  // Lookup
  VLOOKUP: ([v, table, col, approx = true]) => {
    const t = grid(table)
    const k = whole(col) - 1
    if (k < 0) throw ERR['#VALUE!']
    if (k >= (t[0]?.length || 0)) throw ERR['#REF!']
    const i = lookupMatch(v, t.map(r => r[0]), bool(approx) ? 1 : 0)
    if (i < 0) throw ERR['#N/A']
    return t[i][k] ?? null
  },
  HLOOKUP: ([v, table, row, approx = true]) => {
    const t = grid(table)
    const k = whole(row) - 1
    if (k < 0) throw ERR['#VALUE!']
    if (k >= t.length) throw ERR['#REF!']
    const i = lookupMatch(v, t[0], bool(approx) ? 1 : 0)
    if (i < 0) throw ERR['#N/A']
    return t[k][i] ?? null
  },
  XLOOKUP: ([v, look, ret, notFound, mode = 0]) => {
    const l = grid(look).flat()
    const r = grid(ret)
    const m = num(mode)
    let i = m === 0 ? lookupMatch(v, l, 0) : -1
    if (m === -1 || m === 1) {
      i = lookupMatch(v, l, 0)
      if (i < 0) { let best = -1; l.forEach((x, j) => { if (typeof x !== typeof v) return; if (m === -1 ? x < v && (best < 0 || x > l[best]) : x > v && (best < 0 || x < l[best])) best = j }); i = best }
    }
    if (i < 0) { if (notFound !== undefined && notFound !== null) return notFound; throw ERR['#N/A'] }
    return grid(look).length === 1 && l.length > 1 ? (r.length > 1 ? r.map(row => [row[i]]) : r[0][i] ?? null) : r[i]?.length > 1 ? [r[i]] : r[i]?.[0] ?? null
  },
  MATCH: ([v, list, type = 1]) => { const i = lookupMatch(v, grid(list).flat(), num(type)); if (i < 0) throw ERR['#N/A']; return i + 1 },
  XMATCH: ([v, list]) => { const i = lookupMatch(v, grid(list).flat(), 0); if (i < 0) throw ERR['#N/A']; return i + 1 },
  INDEX: ([table, row, col]) => {
    const t = grid(table)
    let r = row == null ? 0 : whole(row)
    let c = col == null ? (t[0]?.length > 1 ? 0 : 1) : whole(col)
    if (t.length === 1 && col === undefined) { c = r; r = 1 }
    if (t.length === 1 && r === 0) r = 1
    if (r < 0 || c < 0 || r > t.length || c > (t[0]?.length || 0)) throw ERR['#REF!']
    if (r === 0) return t.map(x => [x[c - 1]])
    if (c === 0) return [t[r - 1]]
    return t[r - 1][c - 1] ?? null
  },
  LOOKUP: ([v, look, ret]) => { const l = grid(look).flat(); const i = lookupMatch(v, l, 1); if (i < 0) throw ERR['#N/A']; return (ret ? grid(ret).flat() : l)[i] },
  ROWS: ([a], c, raw) => (raw[0]?.t === 'ref' && raw[0].kind === 'cols' ? 1_048_576 : grid(a).length),
  COLUMNS: ([a], c, raw) => (raw[0]?.t === 'ref' && raw[0].kind === 'rows' ? 16_384 : grid(a)[0]?.length || 0),
  TRANSPOSE: ([a]) => { const t = grid(a); return t[0].map((_, c) => t.map(r => r[c])) },
  UNIQUE: ([a, byCol = false, once = false]) => { const flip = g => g[0].map((_, j) => g.map(r => r[j])); const g = bool(byCol) ? flip(grid(a)) : grid(a); const seen = new Map(); const id = r => JSON.stringify(r.map(v => (typeof v === 'string' ? v.toLowerCase() : isErr(v) ? { e: v.error } : v))); for (const r of g) { const k = id(r); if (seen.has(k)) seen.get(k).n++; else seen.set(k, { r, n: 1 }) } const out = [...seen.values()].filter(x => !bool(once) || x.n === 1).map(x => x.r); if (!out.length) throw ERR['#CALC!']; return bool(byCol) ? flip(out) : out },
  SORT: ([a, idx = 1, order = 1, byCol = false]) => { const flip = g => g[0].map((_, j) => g.map(r => r[j])); const g = bool(byCol) ? flip(grid(a)) : [...grid(a)]; const keys = grid(idx ?? 1).flat(); const dirs = grid(order ?? 1).flat(); g.sort((x, y) => { for (let k = 0; k < keys.length; k++) { const p = x[num(keys[k]) - 1]; const q = y[num(keys[k]) - 1]; if (p == null || q == null) { if (p == null && q == null) continue; return p == null ? 1 : -1 } const d = compare(p, q); if (d) return d * num(dirs[k] ?? dirs[0]) } return 0 }); return bool(byCol) ? flip(g) : g },
  FILTER: ([a, include, empty]) => { const inc = grid(include).flat(); if (grid(include).length === 1 && grid(a).length > 1) { const cut = grid(a).map(r => r.filter((_, j) => bool(inc[j]))); if (cut[0].length) return cut; if (empty !== undefined) return empty; throw ERR['#CALC!'] } const out = grid(a).filter((_, i) => bool(inc[i])); if (!out.length) { if (empty !== undefined) return empty; throw ERR['#CALC!'] } return out },
  SEQUENCE: ([rows, cols = 1, start = 1, step = 1]) => Array.from({ length: num(rows) }, (_, r) => Array.from({ length: num(cols) }, (_, c) => num(start) + (r * num(cols) + c) * num(step))),
  // Text
  CONCAT: a => flat(a).map(str).join(''),
  CONCATENATE: a => a.map(str).join(''),
  TEXTJOIN: ([sep, skip, ...xs]) => flat(xs).filter(v => !(bool(skip) && isBlank(v))).map(str).join(str(sep)),
  LEFT: ([s, n = 1]) => { if (num(n) < 0) throw ERR['#VALUE!']; return str(s).slice(0, whole(n)) },
  RIGHT: ([s, n = 1]) => { if (num(n) < 0) throw ERR['#VALUE!']; return whole(n) ? str(s).slice(-whole(n)) : '' },
  MID: ([s, start, n]) => { if (num(start) < 1 || num(n) < 0) throw ERR['#VALUE!']; return str(s).slice(whole(start) - 1, whole(start) - 1 + whole(n)) },
  LEN: ([s]) => str(s).length,
  UPPER: ([s]) => str(s).toUpperCase(),
  LOWER: ([s]) => str(s).toLowerCase(),
  PROPER: ([s]) => str(s).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()),
  TRIM: ([s]) => str(s).replace(/^ +| +$/g, '').replace(/ {2,}/g, ' '),
  CLEAN: ([s]) => str(s).replace(/[\u0000-\u001f]/g, ''),
  SUBSTITUTE: ([s, from, to, which]) => { const t = str(s); const f = str(from); if (!f) return t; if (which === undefined) return t.split(f).join(str(to)); let n = 0; return t.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), m => (++n === num(which) ? str(to) : m)) },
  REPLACE: ([s, start, n, t]) => { const x = str(s); return x.slice(0, num(start) - 1) + str(t) + x.slice(num(start) - 1 + num(n)) },
  FIND: ([f, s, start = 1]) => { const i = str(s).indexOf(str(f), num(start) - 1); if (i < 0) throw ERR['#VALUE!']; return i + 1 },
  SEARCH: ([f, s, start = 1]) => { const at = whole(start) - 1; const text = str(s); if (at < 0 || at > text.length) throw ERR['#VALUE!']; const i = text.slice(at).search(wildcard(str(f), false)); if (i < 0) throw ERR['#VALUE!']; return i + at + 1 },
  REPT: ([s, n]) => str(s).repeat(Math.max(0, num(n))),
  EXACT: ([a, b]) => str(a) === str(b),
  CHAR: ([n]) => String.fromCharCode(num(n)),
  CODE: ([s]) => str(s).charCodeAt(0),
  UNICHAR: ([n]) => String.fromCodePoint(num(n)),
  T: ([x]) => (typeof x === 'string' ? x : ''),
  N: ([x]) => (typeof x === 'number' ? x : typeof x === 'boolean' ? +x : 0),
  VALUE: ([s]) => num(s),
  NUMBERVALUE: ([s]) => num(s),
  TEXT: ([v, f]) => { if (typeof v === 'boolean') return str(v); const n = v == null ? 0 : typeof v === 'string' ? asNumber(v) : v; if (n == null) return format(v, str(f)).text; const out = format(n, str(f)).text; if (/^#{8}$/.test(out)) throw ERR['#VALUE!']; return str(f) === '' ? '' : out },
  FIXED: ([v, d = 2, noCommas = false]) => { const p = whole(d); return format(round(num(v), p), (bool(noCommas) ? '0' : '#,##0') + (p > 0 ? '.' + '0'.repeat(p) : '')).text },
  DOLLAR: ([v, d = 2]) => { const p = whole(d); return format(round(num(v), p), '$#,##0' + (p > 0 ? '.' + '0'.repeat(p) : '')).text },
  TEXTBEFORE: ([s, d]) => { const t = str(s); const i = t.indexOf(str(d)); if (i < 0) throw ERR['#N/A']; return t.slice(0, i) },
  TEXTAFTER: ([s, d]) => { const t = str(s); const i = t.indexOf(str(d)); if (i < 0) throw ERR['#N/A']; return t.slice(i + str(d).length) },
  // Dates
  DATE: ([y, m, d]) => { const Y = whole(y); if (Y < 0 || Y > 9999) throw ERR['#NUM!']; const n = ymd(Y < 1900 ? Y + 1900 : Y, whole(m), whole(d)); if (n < 0) throw ERR['#NUM!']; return n },
  TIME: ([h, m, s]) => { const t = (num(h) * 3600 + num(m) * 60 + num(s)) / 86400; if (t < 0) throw ERR['#NUM!']; return t % 1 },
  TODAY: () => Math.floor(fromDate(new Date())),
  NOW: () => fromDate(new Date()),
  YEAR: ([n]) => parts(num(n)).y, MONTH: ([n]) => parts(num(n)).m, DAY: ([n]) => parts(num(n)).d,
  HOUR: ([n]) => Math.floor(clock(n) / 3600), MINUTE: ([n]) => Math.floor(clock(n) / 60) % 60, SECOND: ([n]) => clock(n) % 60,
  WEEKDAY: ([n, type = 1]) => { const d = parts(num(n)).dow; return num(type) === 2 ? ((d + 6) % 7) + 1 : num(type) === 3 ? (d + 6) % 7 : d + 1 },
  WEEKNUM: ([n, type = 1]) => { const t = num(type); if (t === 21) return FN.ISOWEEKNUM([n]); const first = t === 1 || t === 17 ? 0 : t === 2 || t === 11 ? 1 : t >= 12 && t <= 16 ? t - 10 : null; if (first == null) throw ERR['#NUM!']; const p = parts(num(n)); const jan1 = ymd(p.y, 1, 1); return Math.floor((Math.floor(num(n)) - jan1 + ((parts(jan1).dow - first + 7) % 7)) / 7) + 1 },
  DATEVALUE: ([s]) => { const v = toSerial(str(s)); if (v == null) throw ERR['#VALUE!']; return Math.floor(v) },
  EDATE: ([n, months]) => { const p = parts(num(n)); const last = new Date(Date.UTC(p.y, p.m - 1 + num(months) + 1, 0)).getUTCDate(); return ymd(p.y, p.m + num(months), Math.min(p.d, last)) },
  EOMONTH: ([n, months]) => { const p = parts(num(n)); return ymd(p.y, p.m + num(months) + 1, 0) },
  DAYS: ([end, start]) => Math.floor(num(end)) - Math.floor(num(start)),
  DATEDIF: ([s, e, unit]) => {
    const a = parts(num(s)); const b = parts(num(e)); const u = str(unit).toUpperCase()
    if (num(e) < num(s)) throw ERR['#NUM!']
    const months = (b.y - a.y) * 12 + b.m - a.m - (b.d < a.d ? 1 : 0)
    return { D: Math.floor(num(e)) - Math.floor(num(s)), M: months, Y: Math.floor(months / 12), YM: months % 12, MD: b.d >= a.d ? b.d - a.d : b.d + new Date(Date.UTC(b.y, b.m - 1, 0)).getUTCDate() - a.d }[u] ?? (() => { throw ERR['#NUM!'] })()
  },
  NETWORKDAYS: ([s, e, holidays]) => { const h = new Set(holidays ? grid(holidays).flat().map(v => Math.floor(num(v))) : []); let n = 0; const a = Math.floor(num(s)); const b = Math.floor(num(e)); for (let d = Math.min(a, b); d <= Math.max(a, b); d++) { const w = parts(d).dow; if (w && w !== 6 && !h.has(d)) n++ } return a <= b ? n : -n },
  WORKDAY: ([s, days, holidays]) => { const h = new Set(holidays ? grid(holidays).flat().map(v => Math.floor(num(v))) : []); let d = Math.floor(num(s)); let left = num(days); const step = Math.sign(left) || 1; while (left) { d += step; const w = parts(d).dow; if (w && w !== 6 && !h.has(d)) left -= step } return d },
  YEARFRAC: ([s, e, basis = 0]) => { let a = Math.floor(num(s)); let b = Math.floor(num(e)); if (a > b) [a, b] = [b, a]; const k = whole(basis); if (k === 0 || k === 4) return FN.DAYS360([a, b, k === 4]) / 360; if (k === 2) return (b - a) / 360; if (k === 3) return (b - a) / 365; if (k !== 1) throw ERR['#NUM!']; const y1 = parts(a).y; const y2 = parts(b).y; if (y1 === y2 || (y2 === y1 + 1 && b <= FN.EDATE([a, 12]))) { const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; const days = y1 === y2 ? (leap(y1) ? 366 : 365) : (leap(y1) && a <= ymd(y1, 2, 29)) || (leap(y2) && b >= ymd(y2, 2, 29)) ? 366 : 365; return (b - a) / days } return (b - a) / ((ymd(y2 + 1, 1, 1) - ymd(y1, 1, 1)) / (y2 - y1 + 1)) },
  // Financial
  PMT: ([r, n, pv, fv = 0, t = 0]) => pmt(num(r), num(n), num(pv), num(fv), num(t)),
  FV: ([r, n, p, pv = 0, t = 0]) => fvf(num(r), num(n), num(p), num(pv), num(t)),
  PV: ([r, n, p, fv = 0, t = 0]) => { const rate = num(r); return rate === 0 ? -(num(fv) + num(p) * num(n)) : -(num(fv) + num(p) * (1 + rate * num(t)) * ((1 + rate) ** num(n) - 1) / rate) / (1 + rate) ** num(n) },
  NPER: ([r, p, pv, fv = 0, t = 0]) => { const rate = num(r); if (rate === 0) return -(num(pv) + num(fv)) / num(p); const z = num(p) * (1 + rate * num(t)) / rate; return Math.log((z - num(fv)) / (z + num(pv))) / Math.log(1 + rate) },
  RATE: ([n, p, pv, fv = 0, t = 0, guess = 0.1]) => { let r = num(guess); for (let k = 0; k < 100; k++) { const f = fvf(r, num(n), num(p), num(pv), num(t)) - num(fv) * -1; const d = (fvf(r + 1e-6, num(n), num(p), num(pv), num(t)) - fvf(r, num(n), num(p), num(pv), num(t))) / 1e-6; if (Math.abs(f) < 1e-9) return r; r -= f / d } throw ERR['#NUM!'] },
  NPV: ([r, ...flows], c, raw) => npv(num(r), nums(flows, raw.slice(1))),
  IRR: ([flows, guess = 0.1]) => irr(numsOnly(grid(flows).flat()), num(guess)),
  IPMT: ([r, per, n, pv, fv = 0, t = 0]) => { const p = pmt(num(r), num(n), num(pv), num(fv), num(t)); if (num(per) < 1 || num(per) > num(n)) throw ERR['#NUM!']; if (num(t) && num(per) === 1) return 0; const before = fvf(num(r), num(per) - 1, p, num(pv), num(t)); return before * num(r) / (num(t) ? 1 + num(r) : 1) },
  PPMT: ([r, per, n, pv, fv = 0, t = 0]) => { const p = pmt(num(r), num(n), num(pv), num(fv), num(t)); return p - FN.IPMT([r, per, n, pv, fv, t]) },
  SLN: ([cost, salvage, life]) => (num(cost) - num(salvage)) / num(life),
  DDB: ([cost, salvage, life, period, factor = 2]) => { let book = num(cost); let dep = 0; for (let i = 1; i <= num(period); i++) { dep = Math.min(book * num(factor) / num(life), book - num(salvage)); book -= dep } return dep },
  // Information
  ROW: (a, c, raw) => { if (!raw[0]) return c.here.r + 1; const g = areaOf(raw[0], c); return g.r1 === g.r2 ? g.r1 + 1 : Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => [g.r1 + i + 1]) },
  COLUMN: (a, c, raw) => { if (!raw[0]) return c.here.c + 1; const g = areaOf(raw[0], c); return g.c1 === g.c2 ? g.c1 + 1 : [Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i + 1)] },
  TYPE: ([x]) => (typeof x === 'number' ? 1 : typeof x === 'string' ? 2 : typeof x === 'boolean' ? 4 : isErr(x) ? 16 : 64),
  HYPERLINK: ([url, label]) => str(label ?? url),
  ADDRESS: ([r, c, abs = 1, a1 = true, sh]) => { const a = num(abs ?? 1); const pre = sh != null ? quoteSheet(str(sh)) + '!' : ''; if (a1 != null && !bool(a1)) return pre + (a === 1 || a === 2 ? `R${num(r)}` : `R[${num(r)}]`) + (a === 1 || a === 3 ? `C${num(c)}` : `C[${num(c)}]`); return pre + (a === 1 || a === 3 ? '$' : '') + colName(num(c) - 1) + (a === 1 || a === 2 ? '$' : '') + num(r) },
  INDIRECT: (a, c, raw) => readArea(areaOf({ t: 'fn', name: 'INDIRECT', args: raw }, c), c),
  OFFSET: (a, c, raw) => readArea(areaOf({ t: 'fn', name: 'OFFSET', args: raw }, c), c),
  SINGLE: ([v], c, raw) => { if (!Array.isArray(v)) return v; const g = isRef(raw[0]) ? areaOf(raw[0], c) : null; const i = g && v.length > 1 ? c.here.r - g.r1 : 0; const j = g && v[0].length > 1 ? c.here.c - g.c1 : 0; if (i < 0 || j < 0 || i >= v.length || j >= v[0].length) throw ERR['#VALUE!']; return v[i][j] },
  ANCHORARRAY: (a, c, raw) => { const g = areaOf(raw[0], c); c.get(g.sheet, g.r1, g.c1); const s = c.spill?.(g.sheet, g.r1, g.c1); if (!s) throw ERR['#REF!']; return s }
}
FN.STDEV = FN['STDEV.S']; FN.STDEVP = FN['STDEV.P']; FN.VAR = FN['VAR.S']; FN.VARP = FN['VAR.P']; FN['MODE.SNGL'] = FN.MODE; FN.AVG = FN.AVERAGE
FN['PERCENTILE.INC'] = FN.PERCENTILE; FN['QUARTILE.INC'] = FN.QUARTILE; FN['RANK.EQ'] = FN.RANK

// ---------- statistics, engineering, finance, dynamic arrays, text and lambdas ----------
const xs = (a, r) => nums(a, r)
const sorted = a => [...a].sort((p, q) => p - q)
const pctl = (v, k) => { const n = v.length; const h = (n - 1) * k; const lo = Math.floor(h); return v[lo] + (h - lo) * ((v[lo + 1] ?? v[lo]) - v[lo]) }
const pctlExc = (v, k) => { const n = v.length; const h = (n + 1) * k - 1; if (h < 0 || h > n - 1) throw ERR['#NUM!']; const lo = Math.floor(h); return v[lo] + (h - lo) * ((v[lo + 1] ?? v[lo]) - v[lo]) }
const pairs = (a, b) => { const x = grid(a).flat(), y = grid(b).flat(); if (x.length !== y.length) throw ERR['#N/A']; const p = x.map((v, i) => [v, y[i]]).filter(([u, w]) => typeof u === 'number' && typeof w === 'number'); return [p.map(q => q[0]), p.map(q => q[1])] }
const fit = (ys, xsv) => { const [y, x] = pairs(ys, xsv); const n = x.length; const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2 } if (!sxx) throw ERR['#DIV/0!']; const slope = sxy / sxx; return { slope, icpt: my - slope * mx, sxy, sxx, syy, n } }
const erf = x => {
  // Taylor series near zero (exact to ~1e-15), continued fraction for erfc in the tails.
  if (Math.abs(x) < 3) { let sum = 0, term = x, n = 0; while (Math.abs(term) > 1e-17 * Math.abs(sum) || n < 3) { sum += term / (2 * n + 1); n++; term *= -x * x / n; if (n > 200) break } return 2 / Math.sqrt(Math.PI) * sum }
  const z = Math.abs(x); let f = 0; for (let k = 60; k >= 1; k--) f = k / 2 / (z + f)
  const erfc = Math.exp(-z * z) / Math.sqrt(Math.PI) / (z + f)
  return x > 0 ? 1 - erfc : erfc - 1
}
const normCdf = z => 0.5 * (1 + erf(z / Math.SQRT2))
const normInv = p => { if (p <= 0 || p >= 1) throw ERR['#NUM!']; let lo = -40, hi = 40; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (normCdf(m) < p) lo = m; else hi = m } return (lo + hi) / 2 }
const lgamma = z => { const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lgamma(1 - z); z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x) }
const combin = (n, k) => Math.round(Math.exp(lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1)))
const toBase = (n, base, places) => { const v = Math.trunc(num(n)); const s = (v < 0 ? (base ** 10 + v) : v).toString(base).toUpperCase(); return places != null ? s.padStart(num(places), '0') : s }
const fromBase = (t, base) => { const s = str(t).trim(); const v = parseInt(s, base); if (Number.isNaN(v)) throw ERR['#NUM!']; return s.length === 10 && v >= base ** 10 / 2 ? v - base ** 10 : v }
const matrix = a => grid(a).map(r => r.map(num))
const det = m => { const n = m.length; if (m.some(r => r.length !== n)) throw ERR['#VALUE!']; const a = m.map(r => [...r]); let d = 1; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; if (!a[p][i]) return 0; if (p !== i) { [a[p], a[i]] = [a[i], a[p]]; d = -d } d *= a[i][i]; for (let r = i + 1; r < n; r++) { const f = a[r][i] / a[i][i]; for (let c = i; c < n; c++) a[r][c] -= f * a[i][c] } } return d }
const inverse = m => { const n = m.length; if (m.some(r => r.length !== n)) throw ERR['#VALUE!']; const a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => +(i === j))]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; if (Math.abs(a[p][i]) < 1e-12) throw ERR['#NUM!']; [a[p], a[i]] = [a[i], a[p]]; const d = a[i][i]; for (let c = 0; c < 2 * n; c++) a[i][c] /= d; for (let r = 0; r < n; r++) if (r !== i) { const f = a[r][i]; for (let c = 0; c < 2 * n; c++) a[r][c] -= f * a[i][c] } } return a.map(r => r.slice(n)) }
const call = (f, vals) => { if (!f || typeof f.lambda !== 'function') throw ERR['#VALUE!']; return f.lambda(vals) }
const cellOf = v => (Array.isArray(v) ? v[0]?.[0] ?? null : v)
const pad2 = (rows, fill) => { const w = Math.max(...rows.map(r => r.length)); return rows.map(r => [...r, ...Array(w - r.length).fill(fill)]) }
const xnpv = (rate, v, d) => v.reduce((a, c, i) => a + c / (1 + rate) ** ((d[i] - d[0]) / 365), 0)
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
const workdayIntl = (start, days, weekend = 1, holidays = []) => {
  const off = typeof weekend === 'string' ? [...weekend].map(c => c === '1') : { 1: [0, 0, 0, 0, 0, 1, 1], 2: [1, 0, 0, 0, 0, 0, 1], 11: [0, 0, 0, 0, 0, 0, 1], 12: [1, 0, 0, 0, 0, 0, 0], 7: [0, 0, 0, 0, 1, 1, 0] }[weekend] || [0, 0, 0, 0, 0, 1, 1]
  const free = d => off[(toDate(d).getUTCDay() + 6) % 7] || holidays.includes(d)
  let d = Math.floor(start), n = Math.abs(days), step = Math.sign(days) || 1
  while (n > 0) { d += step; if (!free(d)) n-- }
  return { d, free }
}
const AGG = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV.S', 8: 'STDEV.P', 9: 'SUM', 10: 'VAR.S', 11: 'VAR.P', 12: 'MEDIAN', 13: 'MODE', 14: 'LARGE', 15: 'SMALL', 16: 'PERCENTILE', 17: 'QUARTILE', 18: 'PERCENTILE.EXC', 19: 'QUARTILE.EXC' }
/** The values of a reference without the rows a filter (or a person) hid and without other subtotals. */
const visible = (v, node, c, byHand, nested = false) => {
  if (!isRef(node) || !c.hidden) return v
  const g = areaOf(node, c)
  return grid(v).map((row, i) => (c.hidden(g.sheet, g.r1 + i, byHand) ? [] : row.map((x, j) => (x != null && !nested && /\b(SUBTOTAL|AGGREGATE)\(/i.test(c.formula?.(g.sheet, g.r1 + i, g.c1 + j) || '') ? null : x))))
}
/** The regularised incomplete gamma and beta functions behind the chi-squared, t and F distributions. */
const gammaP = (a, x) => {
  if (x <= 0) return 0
  const front = Math.exp(-x + a * Math.log(x) - lgamma(a))
  if (x < a + 1) { let sum = 1 / a; let term = sum; for (let n = 1; n < 1000 && Math.abs(term) > Math.abs(sum) * 1e-16; n++) { term *= x / (a + n); sum += term } return sum * front }
  let b = x + 1 - a; let c = 1e300; let d = 1 / b; let h = d
  for (let i = 1; i < 1000; i++) { const an = -i * (i - a); b += 2; d = 1 / (an * d + b); c = b + an / c; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-16) break }
  return 1 - front * h
}
const betaI = (x, a, b) => {
  if (x <= 0) return 0
  if (x >= 1) return 1
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(1 - x, b, a)
  let c = 1; let d = 1 / (1 - (a + b) * x / (a + 1)); let h = d
  for (let m = 1; m < 1000; m++) {
    let k = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)); d = 1 / (1 + k * d); c = 1 + k / c; h *= d * c
    k = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1)); d = 1 / (1 + k * d); c = 1 + k / c; const del = d * c; h *= del
    if (Math.abs(del - 1) < 1e-16) break
  }
  return Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x)) * h / a
}
const tCdf = (x, n) => { const p = betaI(n / (n + x * x), n / 2, 0.5) / 2; return x > 0 ? 1 - p : p }
const fCdf = (x, m, n) => (x <= 0 ? 0 : betaI(m * x / (m * x + n), m / 2, n / 2))
/** The x where a rising distribution reaches p. */
const inverseOf = (cdf, p, lo, hi) => { if (!(p > 0 && p < 1)) throw ERR['#NUM!']; while (cdf(hi) < p && hi < 1e12) hi *= 2; while (lo < 0 && cdf(lo) > p && lo > -1e12) lo *= 2; for (let i = 0; i < 300; i++) { const m = (lo + hi) / 2; if (cdf(m) < p) lo = m; else hi = m } return (lo + hi) / 2 }
Object.assign(FN, {
  TRIMMEAN: ([a, p]) => { const v = sorted(numsOnly(grid(a).flat())); const cut = Math.floor(v.length * num(p) / 2 + 1e-9); const x = v.slice(cut, v.length - cut); if (!x.length || num(p) < 0 || num(p) >= 1) throw ERR['#NUM!']; return x.reduce((s, y) => s + y, 0) / x.length },
  MAXA: a => { const x = flat(a).filter(v => v != null).map(v => { if (isErr(v)) throw v; return typeof v === 'string' ? 0 : +v }); return x.length ? most(x) : 0 },
  MINA: a => { const x = flat(a).filter(v => v != null).map(v => { if (isErr(v)) throw v; return typeof v === 'string' ? 0 : +v }); return x.length ? least(x) : 0 },
  MIRR: ([v, fin, re]) => { const x = numsOnly(grid(v).flat()); const n = x.length; const neg = x.reduce((s, y, i) => s + (y < 0 ? y / (1 + num(fin)) ** i : 0), 0); const pos = x.reduce((s, y, i) => s + (y > 0 ? y * (1 + num(re)) ** (n - 1 - i) : 0), 0); if (!neg || !pos) throw ERR['#DIV/0!']; return (pos / -neg) ** (1 / (n - 1)) - 1 },
  ISPMT: ([r, per, n, pv]) => num(pv) * num(r) * (num(per) / num(n) - 1),
  PERCENTOF: ([a, all]) => FN.SUM([a], null, []) / FN.SUM([all], null, []),
  'T.DIST': ([x, n, cum]) => (bool(cum) ? tCdf(num(x), num(n)) : Math.exp(lgamma((num(n) + 1) / 2) - lgamma(num(n) / 2)) / Math.sqrt(num(n) * Math.PI) * (1 + num(x) ** 2 / num(n)) ** (-(num(n) + 1) / 2)),
  'T.DIST.2T': ([x, n]) => 2 * (1 - tCdf(num(x), num(n))), 'T.DIST.RT': ([x, n]) => 1 - tCdf(num(x), num(n)),
  TDIST: ([x, n, tails]) => num(tails) * (1 - tCdf(num(x), num(n))),
  'T.INV': ([p, n]) => inverseOf(x => tCdf(x, num(n)), num(p), -10, 10), 'T.INV.2T': ([p, n]) => inverseOf(x => tCdf(x, num(n)), 1 - num(p) / 2, -10, 10),
  'CHISQ.DIST': ([x, n, cum]) => (bool(cum) ? gammaP(num(n) / 2, num(x) / 2) : Math.exp((num(n) / 2 - 1) * Math.log(num(x)) - num(x) / 2 - num(n) / 2 * Math.LN2 - lgamma(num(n) / 2))),
  'CHISQ.DIST.RT': ([x, n]) => 1 - gammaP(num(n) / 2, num(x) / 2), 'CHISQ.INV': ([p, n]) => inverseOf(x => gammaP(num(n) / 2, x / 2), num(p), 0, 100), 'CHISQ.INV.RT': ([p, n]) => inverseOf(x => gammaP(num(n) / 2, x / 2), 1 - num(p), 0, 100),
  'CHISQ.TEST': ([a, e]) => { const A = matrix(a); const E = matrix(e); let x = 0; A.forEach((r, i) => r.forEach((v, j) => { x += (v - E[i][j]) ** 2 / E[i][j] })); const R = A.length; const C = A[0].length; return 1 - gammaP((R > 1 && C > 1 ? (R - 1) * (C - 1) : R * C - 1) / 2, x / 2) },
  'F.DIST': ([x, m, n, cum]) => { if (bool(cum)) return fCdf(num(x), num(m), num(n)); const h = 1e-6 * Math.max(1, num(x)); return (fCdf(num(x) + h, num(m), num(n)) - fCdf(num(x) - h, num(m), num(n))) / (2 * h) },
  'F.DIST.RT': ([x, m, n]) => 1 - fCdf(num(x), num(m), num(n)), 'F.INV': ([p, m, n]) => inverseOf(x => fCdf(x, num(m), num(n)), num(p), 0, 100), 'F.INV.RT': ([p, m, n]) => inverseOf(x => fCdf(x, num(m), num(n)), 1 - num(p), 0, 100),
  'T.TEST': ([a, b, tails, type]) => {
    const x = numsOnly(grid(a).flat()); const y = numsOnly(grid(b).flat()); const k = num(type); let t; let df
    if (k === 1) { const s = stat(x.map((v, i) => v - y[i])); t = s.mean / Math.sqrt(s.ss / (s.n - 1) / s.n); df = s.n - 1 } else {
      const p = stat(x); const q = stat(y); const vp = p.ss / (p.n - 1); const vq = q.ss / (q.n - 1)
      if (k === 2) { df = p.n + q.n - 2; t = (p.mean - q.mean) / Math.sqrt((p.ss + q.ss) / df * (1 / p.n + 1 / q.n)) } else { const e = vp / p.n + vq / q.n; t = (p.mean - q.mean) / Math.sqrt(e); df = e ** 2 / ((vp / p.n) ** 2 / (p.n - 1) + (vq / q.n) ** 2 / (q.n - 1)) }
    }
    return num(tails) * (1 - tCdf(Math.abs(t), df))
  },
  CELL: ([kind], c, raw) => { const g = raw[1] ? areaOf(raw[1], c) : { sheet: c.sheet, r1: c.here.r, c1: c.here.c }; const v = c.get(g.sheet, g.r1, g.c1); const k = str(kind).toLowerCase(); const out = { row: g.r1 + 1, col: g.c1 + 1, address: `$${colName(g.c1)}$${g.r1 + 1}`, contents: v ?? 0, type: v == null ? 'b' : typeof v === 'string' ? 'l' : 'v' }[k]; if (out === undefined) throw ERR['#VALUE!']; return out },
  // Statistics
  AVEDEV: (a, c, r) => { const x = xs(a, r); const m = x.reduce((p, q) => p + q, 0) / x.length; return x.reduce((p, q) => p + Math.abs(q - m), 0) / x.length },
  DEVSQ: (a, c, r) => stat(xs(a, r)).ss,
  GEOMEAN: (a, c, r) => { const x = xs(a, r); if (x.some(v => v <= 0)) throw ERR['#NUM!']; return Math.exp(x.reduce((p, q) => p + Math.log(q), 0) / x.length) },
  HARMEAN: (a, c, r) => { const x = xs(a, r); if (x.some(v => v <= 0)) throw ERR['#NUM!']; return x.length / x.reduce((p, q) => p + 1 / q, 0) },
  SKEW: (a, c, r) => { const x = xs(a, r), { n, mean, ss } = stat(x), sd = Math.sqrt(ss / (n - 1)); if (n < 3 || !sd) throw ERR['#DIV/0!']; return n / ((n - 1) * (n - 2)) * x.reduce((p, q) => p + ((q - mean) / sd) ** 3, 0) },
  KURT: (a, c, r) => { const x = xs(a, r), { n, mean, ss } = stat(x), sd = Math.sqrt(ss / (n - 1)); if (n < 4 || !sd) throw ERR['#DIV/0!']; return n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * x.reduce((p, q) => p + ((q - mean) / sd) ** 4, 0) - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3)) },
  STANDARDIZE: ([x, m, sd]) => { if (num(sd) <= 0) throw ERR['#NUM!']; return (num(x) - num(m)) / num(sd) },
  'PERCENTILE.EXC': ([a, k]) => pctlExc(sorted(numsOnly(grid(a).flat())), num(k)),
  'QUARTILE.EXC': ([a, q]) => pctlExc(sorted(numsOnly(grid(a).flat())), num(q) / 4),
  PERCENTRANK: ([a, x, sig = 3]) => { const v = sorted(numsOnly(grid(a).flat())); const t = num(x); const i = v.findIndex(u => u >= t); if (i < 0 || t < v[0]) throw ERR['#N/A']; const exact = v[i] === t ? i : i - 1 + (t - v[i - 1]) / (v[i] - v[i - 1]); return Math.floor(exact / (v.length - 1) * 10 ** num(sig)) / 10 ** num(sig) },
  'RANK.AVG': ([x, a, order = 0]) => { const v = numsOnly(grid(a).flat()), t = num(x); const better = v.filter(u => (num(order) ? u < t : u > t)).length, same = v.filter(u => u === t).length; if (!same) throw ERR['#N/A']; return better + (same + 1) / 2 },
  SLOPE: ([y, x]) => fit(y, x).slope,
  INTERCEPT: ([y, x]) => fit(y, x).icpt,
  RSQ: ([y, x]) => { const f = fit(y, x); return f.sxy ** 2 / (f.sxx * f.syy) },
  PEARSON: ([y, x]) => { const f = fit(y, x); return f.sxy / Math.sqrt(f.sxx * f.syy) },
  STEYX: ([y, x]) => { const f = fit(y, x); return Math.sqrt((f.syy - f.sxy ** 2 / f.sxx) / (f.n - 2)) },
  'COVARIANCE.P': ([y, x]) => { const f = fit(y, x); return f.sxy / f.n },
  'COVARIANCE.S': ([y, x]) => { const f = fit(y, x); return f.sxy / (f.n - 1) },
  FORECAST: ([t, y, x]) => { const f = fit(y, x); return f.icpt + f.slope * num(t) },
  TREND: ([y, x, nx]) => { const f = fit(y, x); return grid(nx ?? x).map(r => r.map(v => f.icpt + f.slope * num(v))) },
  GROWTH: ([y, x, nx]) => { const ly = grid(y).map(r => r.map(v => Math.log(num(v)))); const f = fit(ly, x); return grid(nx ?? x).map(r => r.map(v => Math.exp(f.icpt + f.slope * num(v)))) },
  LINEST: ([y, x]) => { const f = fit(y, x); return [[f.slope, f.icpt]] },
  FREQUENCY: ([data, bins]) => { const d = numsOnly(grid(data).flat()), b = sorted(numsOnly(grid(bins).flat())); const out = b.map(() => 0).concat(0); for (const v of d) { const i = b.findIndex(u => v <= u); out[i < 0 ? b.length : i]++ } return out.map(v => [v]) },
  'MODE.MULT': ([a]) => { const counts = new Map(); for (const v of numsOnly(grid(a).flat())) counts.set(v, (counts.get(v) || 0) + 1); const top = Math.max(...counts.values()); if (top < 2) throw ERR['#N/A']; return [...counts].filter(([, n]) => n === top).map(([v]) => [v]) },
  'NORM.DIST': ([x, m, sd, cum]) => { const z = (num(x) - num(m)) / num(sd); return bool(cum) ? normCdf(z) : Math.exp(-z * z / 2) / (num(sd) * Math.sqrt(2 * Math.PI)) },
  'NORM.S.DIST': ([z, cum = true]) => (bool(cum) ? normCdf(num(z)) : Math.exp(-(num(z) ** 2) / 2) / Math.sqrt(2 * Math.PI)),
  'NORM.INV': ([p, m, sd]) => num(m) + num(sd) * normInv(num(p)),
  'NORM.S.INV': ([p]) => normInv(num(p)),
  'BINOM.DIST': ([k, n, p, cum]) => { const K = Math.floor(num(k)), N = num(n), P = num(p); const pmf = i => combin(N, i) * P ** i * (1 - P) ** (N - i); if (!bool(cum)) return pmf(K); let s = 0; for (let i = 0; i <= K; i++) s += pmf(i); return s },
  'POISSON.DIST': ([k, l, cum]) => { const K = Math.floor(num(k)), L = num(l); const pmf = i => Math.exp(-L + i * Math.log(L) - lgamma(i + 1)); if (!bool(cum)) return pmf(K); let s = 0; for (let i = 0; i <= K; i++) s += pmf(i); return s },
  'EXPON.DIST': ([x, l, cum]) => (bool(cum) ? 1 - Math.exp(-num(l) * num(x)) : num(l) * Math.exp(-num(l) * num(x))),
  GAMMALN: ([x]) => lgamma(num(x)),
  GAMMA: ([x]) => Math.exp(lgamma(num(x))) * (num(x) < 0 && Math.floor(-num(x)) % 2 === 0 ? -1 : 1),
  // Maths and engineering
  SINH: ([x]) => Math.sinh(num(x)), COSH: ([x]) => Math.cosh(num(x)), TANH: ([x]) => Math.tanh(num(x)),
  ASINH: ([x]) => Math.asinh(num(x)), ACOSH: ([x]) => Math.acosh(num(x)), ATANH: ([x]) => Math.atanh(num(x)),
  SEC: ([x]) => 1 / Math.cos(num(x)), CSC: ([x]) => 1 / Math.sin(num(x)), COT: ([x]) => 1 / Math.tan(num(x)), ACOT: ([x]) => Math.PI / 2 - Math.atan(num(x)),
  SQRTPI: ([x]) => Math.sqrt(num(x) * Math.PI),
  FACTDOUBLE: ([x]) => { let r = 1; for (let i = Math.floor(num(x)); i > 1; i -= 2) r *= i; return r },
  MULTINOMIAL: (a, c, r) => { const x = xs(a, r); const t = x.reduce((p, q) => p + q, 0); return Math.round(Math.exp(lgamma(t + 1) - x.reduce((p, q) => p + lgamma(q + 1), 0))) },
  PERMUT: ([n, k]) => num(k) < 0 || num(n) < num(k) ? ERR['#NUM!'] : Math.round(Math.exp(lgamma(num(n) + 1) - lgamma(num(n) - num(k) + 1))),
  COMBINA: ([n, k]) => combin(num(n) + num(k) - 1, num(k)),
  SUMX2MY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + v * v - y[i] * y[i], 0) },
  SUMX2PY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + v * v + y[i] * y[i], 0) },
  SUMXMY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + (v - y[i]) ** 2, 0) },
  MMULT: ([a, b]) => { const A = matrix(a), B = matrix(b); if (A[0].length !== B.length) throw ERR['#VALUE!']; return A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0))) },
  MDETERM: ([a]) => det(matrix(a)),
  MINVERSE: ([a]) => inverse(matrix(a)),
  MUNIT: ([n]) => Array.from({ length: num(n) }, (_, i) => Array.from({ length: num(n) }, (_, j) => +(i === j))),
  RANDARRAY: ([rows = 1, cols = 1, lo = 0, hi = 1, whole = false]) => Array.from({ length: num(rows) }, () => Array.from({ length: num(cols) }, () => { const v = num(lo) + Math.random() * (num(hi) - num(lo)); return bool(whole) ? Math.floor(num(lo) + Math.random() * (num(hi) - num(lo) + 1)) : v })),
  ROMAN: ([x]) => { let n = Math.floor(num(x)); if (n < 0 || n > 3999) throw ERR['#VALUE!']; let s = ''; for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v } return s },
  ARABIC: ([t]) => { const m = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }; const s = str(t).toUpperCase(); let n = 0; for (let i = 0; i < s.length; i++) { const v = m[s[i]]; if (!v) throw ERR['#VALUE!']; n += v < (m[s[i + 1]] || 0) ? -v : v } return n },
  BASE: ([n, b, len]) => toBase(n, num(b), len),
  DECIMAL: ([t, b]) => fromBase(t, num(b)),
  DEC2BIN: ([n, p]) => toBase(n, 2, p), BIN2DEC: ([t]) => fromBase(t, 2), DEC2HEX: ([n, p]) => toBase(n, 16, p), HEX2DEC: ([t]) => fromBase(t, 16),
  DEC2OCT: ([n, p]) => toBase(n, 8, p), OCT2DEC: ([t]) => fromBase(t, 8), BIN2HEX: ([t, p]) => toBase(fromBase(t, 2), 16, p), HEX2BIN: ([t, p]) => toBase(fromBase(t, 16), 2, p),
  BITAND: ([a, b]) => num(a) & num(b), BITOR: ([a, b]) => num(a) | num(b), BITXOR: ([a, b]) => num(a) ^ num(b), BITLSHIFT: ([a, b]) => num(a) * 2 ** num(b), BITRSHIFT: ([a, b]) => Math.floor(num(a) / 2 ** num(b)),
  DELTA: ([a, b = 0]) => +(num(a) === num(b)), GESTEP: ([a, b = 0]) => +(num(a) >= num(b)),
  CONVERT: ([v, from, to]) => {
    const U = { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, g: 1, kg: 1000, lbm: 453.59237, ozm: 28.349523125, l: 1, ml: 0.001, gal: 3.785411784, s: 1, mn: 60, hr: 3600, day: 86400 }
    const K = { m: 'len', km: 'len', cm: 'len', mm: 'len', mi: 'len', yd: 'len', ft: 'len', in: 'len', g: 'mass', kg: 'mass', lbm: 'mass', ozm: 'mass', l: 'vol', ml: 'vol', gal: 'vol', s: 't', mn: 't', hr: 't', day: 't' }
    const f = str(from), t = str(to), x = num(v)
    const temp = { C: [1, 0], F: [5 / 9, -32 * 5 / 9], K: [1, -273.15] }
    if (temp[f] && temp[t]) { const c = x * temp[f][0] + temp[f][1]; return (c - temp[t][1]) / temp[t][0] }
    if (!U[f] || !U[t] || K[f] !== K[t]) throw ERR['#N/A']
    return x * U[f] / U[t]
  },
  // Rows hidden by a filter never count; 101 to 111 also skip rows hidden by hand. Subtotals inside the range are skipped.
  SUBTOTAL: (a, c, r) => { const code = num(a[0]); const f = AGG[code % 100]; if (!f || (code > 11 && code < 101) || code % 100 > 11) throw ERR['#VALUE!']; const vals = a.slice(1).map((v, i) => visible(v, r[i + 1], c, code > 100)); return FN[f](vals, c, r.slice(1)) },
  AGGREGATE: (a, c, r) => { const code = num(a[0]); const f = AGG[code]; if (!f) throw ERR['#VALUE!']; const opt = num(a[1] ?? 0); let vals = a.slice(2, code >= 14 ? 3 : undefined).map((v, i) => (opt < 4 || opt === 5 || opt === 7 ? visible(v, r[i + 2], c, opt % 2 === 1, opt > 3) : v)); if ([2, 3, 6, 7].includes(opt)) vals = vals.map(v => grid(v).map(row => row.filter(x => !isErr(x)))); return code >= 14 ? FN[f]([vals[0], a[3]], c, r.slice(2)) : FN[f](vals, c, r.slice(2)) },
  // Dates
  DAYS360: ([s, e, eu = false]) => { const a = toDate(num(s)), b = toDate(num(e)); let d1 = a.getUTCDate(), d2 = b.getUTCDate(); if (bool(eu)) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30) } else { if (d1 === 31) d1 = 30; if (d2 === 31 && d1 >= 30) d2 = 30 } return (b.getUTCFullYear() - a.getUTCFullYear()) * 360 + (b.getUTCMonth() - a.getUTCMonth()) * 30 + d2 - d1 },
  ISOWEEKNUM: ([d]) => { const t = toDate(num(d)); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3); const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7) },
  TIMEVALUE: ([t]) => { const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(str(t)); if (!m) throw ERR['#VALUE!']; let h = +m[1] % (m[4] ? 12 : 24); if (/pm/i.test(m[4] || '')) h += 12; return (h * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400 },
  'WORKDAY.INTL': ([s, d, w = 1, h]) => workdayIntl(num(s), num(d), typeof w === 'string' ? w : num(w), h ? numsOnly(grid(h).flat()) : []).d,
  'NETWORKDAYS.INTL': ([s, e, w = 1, h]) => { const a = Math.floor(num(s)), b = Math.floor(num(e)); const { free } = workdayIntl(a, 0, typeof w === 'string' ? w : num(w), h ? numsOnly(grid(h).flat()) : []); let n = 0; for (let d = Math.min(a, b); d <= Math.max(a, b); d++) if (!free(d)) n++; return a <= b ? n : -n },
  // Finance
  XNPV: ([rate, v, d]) => xnpv(num(rate), numsOnly(grid(v).flat()), numsOnly(grid(d).flat())),
  XIRR: ([v, d, guess = 0.1]) => { const vals = numsOnly(grid(v).flat()), ds = numsOnly(grid(d).flat()); let r = num(guess); for (let k = 0; k < 100; k++) { const f = xnpv(r, vals, ds), h = 1e-6, df = (xnpv(r + h, vals, ds) - f) / h; if (Math.abs(f) < 1e-7) return r; r -= f / df } throw ERR['#NUM!'] },
  EFFECT: ([r, n]) => (1 + num(r) / num(n)) ** num(n) - 1,
  NOMINAL: ([r, n]) => num(n) * ((1 + num(r)) ** (1 / num(n)) - 1),
  SYD: ([c, s, l, p]) => (num(c) - num(s)) * (num(l) - num(p) + 1) * 2 / (num(l) * (num(l) + 1)),
  DB: ([c, s, l, p, m = 12]) => { const rate = Math.round((1 - (num(s) / num(c)) ** (1 / num(l))) * 1000) / 1000; let total = 0, dep = 0; for (let i = 1; i <= num(p); i++) { dep = i === 1 ? num(c) * rate * num(m) / 12 : i > num(l) ? (num(c) - total) * rate * (12 - num(m)) / 12 : (num(c) - total) * rate; total += dep } return dep },
  CUMIPMT: ([r, n, pv, s, e, t]) => { let sum = 0; for (let p = num(s); p <= num(e); p++) sum += FN.IPMT([r, p, n, pv, 0, t]); return sum },
  CUMPRINC: ([r, n, pv, s, e, t]) => { let sum = 0; for (let p = num(s); p <= num(e); p++) sum += FN.PPMT([r, p, n, pv, 0, t]); return sum },
  PDURATION: ([r, pv, fv]) => (Math.log(num(fv)) - Math.log(num(pv))) / Math.log(1 + num(r)),
  RRI: ([n, pv, fv]) => (num(fv) / num(pv)) ** (1 / num(n)) - 1,
  // Text
  TEXTSPLIT: ([t, col, row, ignore = false]) => { const rows = row != null && str(row) ? str(t).split(str(row)) : [str(t)]; return pad2(rows.map(r => (col != null && str(col) ? r.split(str(col)) : [r]).filter(x => !bool(ignore) || x !== '')), ERR['#N/A']) },
  REGEXTEST: ([t, p, cs = 0]) => new RegExp(str(p), num(cs) ? 'i' : '').test(str(t)),
  REGEXEXTRACT: ([t, p, mode = 0, cs = 0]) => { const re = new RegExp(str(p), (num(cs) ? 'i' : '') + (num(mode) === 1 ? 'g' : '')); if (num(mode) === 1) { const all = str(t).match(re); if (!all) throw ERR['#N/A']; return all.map(x => [x]) } const m = re.exec(str(t)); if (!m) throw ERR['#N/A']; return num(mode) === 2 ? [m.slice(1)] : m[0] },
  REGEXREPLACE: ([t, p, rep, occ = 0, cs = 0]) => { let i = 0; return str(t).replace(new RegExp(str(p), 'g' + (num(cs) ? 'i' : '')), m => (++i === num(occ) || !num(occ) ? str(rep) : m)) },
  UNICODE: ([t]) => str(t).codePointAt(0) ?? (() => { throw ERR['#VALUE!'] })(),
  VALUETOTEXT: ([v]) => str(v),
  ARRAYTOTEXT: ([a, f = 0]) => (num(f) ? '{' + grid(a).map(r => r.map(v => (typeof v === 'string' ? `"${v}"` : str(v))).join(',')).join(';') + '}' : grid(a).flat().map(str).join(', ')),
  ENCODEURL: ([t]) => encodeURIComponent(str(t)),
  LEFTB: ([t, n = 1]) => str(t).slice(0, num(n)), RIGHTB: ([t, n = 1]) => str(t).slice(-num(n) || undefined), LENB: ([t]) => new TextEncoder().encode(str(t)).length,
  // Dynamic arrays
  SORTBY: (a) => { const rows = grid(a[0]); const keys = []; for (let i = 1; i < a.length; i += 2) keys.push([grid(a[i]).flat(), a[i + 1] != null ? num(a[i + 1]) : 1]); return rows.map((r, i) => [r, i]).sort(([, i], [, j]) => { for (const [k, o] of keys) { const d = compare(k[i], k[j]); if (d) return d * o } return i - j }).map(([r]) => r) },
  VSTACK: a => pad2(a.flatMap(x => grid(x)), ERR['#N/A']),
  HSTACK: a => { const parts = a.map(grid); const h = Math.max(...parts.map(p => p.length)); return Array.from({ length: h }, (_, i) => parts.flatMap(p => p[i] ?? Array(p[0].length).fill(ERR['#N/A']))) },
  TAKE: ([a, r, c]) => { let g = grid(a); if (r != null) g = num(r) >= 0 ? g.slice(0, num(r)) : g.slice(num(r)); if (c != null) g = g.map(x => (num(c) >= 0 ? x.slice(0, num(c)) : x.slice(num(c)))); return g },
  DROP: ([a, r, c]) => { let g = grid(a); if (r != null) g = num(r) >= 0 ? g.slice(num(r)) : g.slice(0, num(r)); if (c != null) g = g.map(x => (num(c) >= 0 ? x.slice(num(c)) : x.slice(0, num(c)))); if (!g.length || !g[0].length) throw ERR['#CALC!']; return g },
  CHOOSECOLS: ([a, ...cols]) => { const g = grid(a); return g.map(r => cols.map(c => { const i = num(c); const v = r[i > 0 ? i - 1 : r.length + i]; if (v === undefined) throw ERR['#VALUE!']; return v })) },
  CHOOSEROWS: ([a, ...rows]) => { const g = grid(a); return rows.map(c => { const i = num(c); const v = g[i > 0 ? i - 1 : g.length + i]; if (!v) throw ERR['#VALUE!']; return v }) },
  TOCOL: ([a, ignore = 0, byCol = false]) => { let g = grid(a); if (bool(byCol)) g = g[0].map((_, j) => g.map(r => r[j])); return g.flat().filter(v => !(num(ignore) & 1 && isBlank(v)) && !(num(ignore) & 2 && isErr(v))).map(v => [v]) },
  TOROW: ([a, ignore = 0, byCol = false]) => [FN.TOCOL([a, ignore, byCol]).map(r => r[0])],
  WRAPROWS: ([a, n, padv]) => { const v = grid(a).flat(), w = num(n), out = []; for (let i = 0; i < v.length; i += w) out.push(v.slice(i, i + w)); return pad2(out, padv ?? ERR['#N/A']) },
  WRAPCOLS: ([a, n, padv]) => { const rows = FN.WRAPROWS([a, n, padv]); return rows[0].map((_, j) => rows.map(r => r[j])) },
  EXPAND: ([a, r, c, padv]) => { const g = grid(a); const R = r != null ? num(r) : g.length, C = c != null ? num(c) : g[0].length; return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => g[i]?.[j] ?? padv ?? ERR['#N/A'])) },
  // Information
  ISREF: (a, c, raw) => raw[0]?.t === 'ref',
  'ERROR.TYPE': ([e]) => { if (!isErr(e)) throw ERR['#N/A']; return ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'].indexOf(e.error) + 1 || 8 },
  ISFORMULA: (a, c, raw) => { const n = raw[0]; return !!(n?.t === 'ref' && c.formula?.(n.sheet ?? c.sheet, n.a.r, n.a.c)) },
  FORMULATEXT: (a, c, raw) => { const n = raw[0]; const f = n?.t === 'ref' && c.formula?.(n.sheet ?? c.sheet, n.a.r, n.a.c); if (!f) throw ERR['#N/A']; return f },
  SHEET: (a, c) => (c.sheetIndex ? c.sheetIndex(c.sheet) : 1),
  SHEETS: (a, c) => (c.sheets ? c.sheets.size : 1)
})
FN.TINV = FN['T.INV.2T']; FN.TTEST = FN['T.TEST']; FN.CHIDIST = FN['CHISQ.DIST.RT']; FN.CHIINV = FN['CHISQ.INV.RT']; FN.CHITEST = FN['CHISQ.TEST']; FN.FDIST = FN['F.DIST.RT']; FN.FINV = FN['F.INV.RT']
FN['FORECAST.LINEAR'] = FN.FORECAST; FN.STDEVA = FN['STDEV.S']; FN['PERCENTRANK.INC'] = FN.PERCENTRANK
FN.CONFIDENCE = FN['CONFIDENCE.NORM'] = ([alpha, sd, n]) => normInv(1 - num(alpha) / 2) * num(sd) / Math.sqrt(num(n))
FN.NORMDIST = FN['NORM.DIST']; FN.NORMINV = FN['NORM.INV']; FN.NORMSDIST = ([z]) => normCdf(num(z)); FN.NORMSINV = FN['NORM.S.INV']
FN.BINOMDIST = FN['BINOM.DIST']; FN.POISSON = FN['POISSON.DIST']; FN.EXPONDIST = FN['EXPON.DIST']; FN.COVAR = FN['COVARIANCE.P']

/** Applies `fn` cell by cell over arrays and single values, stretching rows, columns and single cells to fit. */
function each(list, fn, keepErrors = false) {
  const gs = list.map(grid)
  const R = most(gs.map(g => g.length)); const C = most(gs.map(g => g[0]?.length || 1))
  return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => {
    const xs = gs.map(g => { const row = g[g.length === 1 ? 0 : i]; const k = row && row.length === 1 ? 0 : j; return !row || k >= row.length ? ERR['#N/A'] : row[k] })
    try { if (!keepErrors) { const e = xs[0]; if (isErr(e)) return e } return fn(...xs) } catch (e) { if (isErr(e)) return e; throw e }
  }))
}
const evaluateRest = (args, run) => { try { return LAZY.IFS(args, run) } catch (e) { if (isErr(e)) return e; throw e } }
// Functions of single values: given a range or array they answer cell by cell, as in Excel 365.
const PER_CELL = new Set(('ROUND ROUNDUP ROUNDDOWN MROUND INT TRUNC ABS SIGN MOD QUOTIENT POWER SQRT EXP LN LOG LOG10 CEILING CEILING.MATH FLOOR FLOOR.MATH EVEN ODD FACT COMBIN SIN COS TAN ASIN ACOS ATAN ATAN2 SINH COSH TANH DEGREES RADIANS NOT ISBLANK ISNUMBER ISTEXT ISNONTEXT ISLOGICAL ISERROR ISERR ISNA ISEVEN ISODD '
  + 'LEFT RIGHT MID LEN UPPER LOWER PROPER TRIM CLEAN SUBSTITUTE REPLACE FIND SEARCH REPT EXACT CHAR CODE UNICHAR UNICODE VALUE NUMBERVALUE TEXT FIXED DOLLAR TEXTBEFORE TEXTAFTER DATE TIME YEAR MONTH DAY HOUR MINUTE SECOND WEEKDAY WEEKNUM ISOWEEKNUM DATEVALUE TIMEVALUE EDATE EOMONTH DAYS DATEDIF YEARFRAC DAYS360 '
  + 'PMT FV PV IPMT PPMT CONVERT DEC2BIN BIN2DEC DEC2HEX HEX2DEC BITAND BITOR BITXOR ROMAN ARABIC REGEXTEST REGEXREPLACE ERROR.TYPE N T HYPERLINK NORM.DIST NORM.S.DIST NORM.S.INV NORM.INV').split(' '))
// These look up or count once for each value of the argument named here (its position), so arrays of values work.
const PER_KEY = { VLOOKUP: 0, HLOOKUP: 0, XLOOKUP: 0, MATCH: 0, XMATCH: 0, COUNTIF: 1, SUMIF: 1, AVERAGEIF: 1, LOOKUP: 0, LARGE: 1, SMALL: 1, RANK: 0 }

// Functions that must not evaluate every argument first.
const LAZY = {
  IF: (args, run) => { const test = run(args[0]); if (Array.isArray(test)) return each([test, args[1] ? run(args[1]) : true, args[2] ? run(args[2]) : false], (t, a, b) => (bool(t) ? a : b)); const t = bool(test); return t ? (args[1] ? run(args[1]) : true) : args[2] ? run(args[2]) : false },
  IFS: (args, run) => { for (let i = 0; i < args.length; i += 2) { const t = run(args[i]); if (Array.isArray(t)) return each([t, run(args[i + 1]), args.length > i + 2 ? evaluateRest(args.slice(i + 2), run) : ERR['#N/A']], (x, a, b) => (bool(x) ? a : b), true); if (bool(t)) return run(args[i + 1]) } throw ERR['#N/A'] },
  IFERROR: (args, run) => { try { const v = run(args[0]); if (isErr(v)) throw v; if (Array.isArray(v)) return v.flat().some(isErr) ? each([v, args[1] ? run(args[1]) : null], (x, e) => (isErr(x) ? e : x), true) : v; return v } catch (e) { if (isErr(e)) return run(args[1]); throw e } },
  IFNA: (args, run) => { try { const v = run(args[0]); if (Array.isArray(v)) return each([v, args[1] ? run(args[1]) : null], (x, e) => (isErr(x) && x.error === '#N/A' ? e : x), true); if (isErr(v) && v.error === '#N/A') throw v; return v } catch (e) { if (isErr(e) && e.error === '#N/A') return run(args[1]); throw e } },
  SWITCH: (args, run) => { const v = run(args[0]); if (isErr(v)) throw v; if (Array.isArray(v)) return v.map(row => row.map(x => LAZY.SWITCH([{ t: 'value', v: x }, ...args.slice(1)], run))); for (let i = 1; i + 1 < args.length; i += 2) if (compare(run(args[i]), v) === 0) return run(args[i + 1]); if (args.length % 2 === 0) return run(args.at(-1)); throw ERR['#N/A'] },
  LAMBDA: (args, run, ctx) => {
    const params = args.slice(0, -1).map(a => { if (a.t !== 'name') throw ERR['#VALUE!']; return a.v.toUpperCase() })
    const body = args.at(-1)
    return { lambda: vals => { const scope = { ...(ctx.names || {}) }; params.forEach((p, i) => { scope[p] = vals[i] === undefined ? null : vals[i] }); return evaluate(body, { ...ctx, names: scope }) }, toString: () => '#LAMBDA' }
  },
  MAP: (args, run) => { const f = run(args.at(-1)); const arrays = args.slice(0, -1).map(a => grid(run(a))); return arrays[0].map((row, i) => row.map((_, j) => cellOf(call(f, arrays.map(g => g[i]?.[j]))))) },
  REDUCE: (args, run) => { let acc = run(args[0]); const f = run(args[2]); for (const v of grid(run(args[1])).flat()) acc = call(f, [acc, v]); return acc },
  SCAN: (args, run) => { let acc = run(args[0]); const f = run(args[2]); return grid(run(args[1])).map(row => row.map(v => (acc = cellOf(call(f, [acc, v]))))) },
  BYROW: (args, run) => { const f = run(args[1]); return grid(run(args[0])).map(row => [cellOf(call(f, [[row]]))]) },
  BYCOL: (args, run) => { const f = run(args[1]); const g = grid(run(args[0])); return [g[0].map((_, j) => cellOf(call(f, [g.map(r => [r[j]])])))] },
  MAKEARRAY: (args, run) => { const f = run(args[2]); return Array.from({ length: num(run(args[0])) }, (_, i) => Array.from({ length: num(run(args[1])) }, (_, j) => cellOf(call(f, [i + 1, j + 1])))) },
  ISOMITTED: (args, run) => { try { return run(args[0]) === undefined } catch { return true } },
  LET: (args, run, ctx) => { const scope = { ...(ctx.names || {}) }; for (let i = 0; i + 1 < args.length - 1; i += 2) scope[args[i].v.toUpperCase()] = evaluate(args[i + 1], { ...ctx, names: scope }); return evaluate(args.at(-1), { ...ctx, names: scope }) }
}
export const FUNCTIONS = [...Object.keys(FN), ...Object.keys(LAZY)].sort()

const compare = (a, b) => {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0
  if (isBlank(a)) a = typeof b === 'string' ? '' : 0
  if (isBlank(b)) b = typeof a === 'string' ? '' : 0
  const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  // Fifteen digits, as Excel compares: 0.1 + 0.2 equals 0.3.
  if (typeof a === 'number' && a !== b && Math.abs(a - b) <= Math.abs(a) * 1e-14 && Number(a.toPrecision(15)) === Number(b.toPrecision(15))) return 0
  return a < b ? -1 : a > b ? 1 : 0
}
const finite = v => { if (typeof v === 'number' && !Number.isFinite(v)) throw ERR['#NUM!']; return v }
const arith = (op, x, y) => {
  if (Array.isArray(x) || Array.isArray(y)) return each([x, y], (p, q) => arith(op, p, q))
  if (isErr(x)) throw x
  if (isErr(y)) throw y
  switch (op) {
    // What is left of two nearly equal numbers after the fifteenth digit is noise: 1.1 - 1 - 0.1 is 0.
    case '+': case '-': { const a = num(x); const b = op === '+' ? num(y) : -num(y); const s = a + b; return Math.abs(s) < Math.abs(a) * 1.8e-15 ? 0 : s }
    case '*': return finite(num(x) * num(y))
    case '/': if (num(y) === 0) throw ERR['#DIV/0!']; return finite(num(x) / num(y))
    case '^': if (num(x) === 0 && num(y) <= 0) throw ERR[num(y) ? '#DIV/0!' : '#NUM!']; return finite(num(x) ** num(y))
    case '&': return str(x) + str(y)
    case '=': return compare(x, y) === 0
    case '<>': return compare(x, y) !== 0
    case '<': return compare(x, y) < 0
    case '>': return compare(x, y) > 0
    case '<=': return compare(x, y) <= 0
    case '>=': return compare(x, y) >= 0
  }
  throw ERR['#VALUE!']
}

/**
 * Evaluates a parsed formula. ctx: { sheet, here: {r,c}, get(sheet, r, c), range(sheet, {r1,c1,r2,c2}), bounds(sheet), sheets: Set }.
 * Returns a value, an Err, or a 2D array (spilled results).
 */
export function evaluate(node, ctx) {
  const run = n => evaluate(n, ctx)
  try {
    switch (node.t) {
      case 'num': case 'str': case 'bool': return node.v
      case 'blank': return null
      case 'err': return node.v
      case 'array': case 'value': return node.v
      case 'struct': return ctx.table ? readArea(areaOf(node, ctx), ctx) : ERR['#REF!']
      case 'span': case 'cross': return readArea(areaOf(node, ctx), ctx)
      case 'union': return [node.list.flatMap(n => grid(run(n)).flat())]
      case 'name': if (ctx.names && node.v.toUpperCase() in ctx.names) return ctx.names[node.v.toUpperCase()]; return ERR['#NAME?']
      case 'neg': { const v = run(node.a); return Array.isArray(v) ? arith('*', v, -1) : 0 - num(v) }
      case 'pct': return arith('/', run(node.a), 100)
      case 'bin': return arith(node.op, run(node.a), run(node.b))
      case 'ref': {
        const sheet = node.sheet ?? ctx.sheet
        if (ctx.sheets && !ctx.sheets.has(sheet)) return ERR['#REF!']
        if (node.kind === 'cell') return ctx.get(sheet, node.a.r, node.a.c) ?? null
        const b = ctx.bounds(sheet)
        const g = node.kind === 'range' ? { r1: Math.min(node.a.r, node.b.r), c1: Math.min(node.a.c, node.b.c), r2: Math.max(node.a.r, node.b.r), c2: Math.max(node.a.c, node.b.c) }
          : node.kind === 'cols' ? { r1: 0, r2: b.rows - 1, c1: Math.min(node.a.c, node.b.c), c2: Math.max(node.a.c, node.b.c) }
            : { c1: 0, c2: b.cols - 1, r1: Math.min(node.a.r, node.b.r), r2: Math.max(node.a.r, node.b.r) }
        return ctx.range(sheet, g, node.kind !== 'range')
      }
      case 'fn': {
        if (LAZY[node.name]) return LAZY[node.name](node.args, run, ctx)
        const f = FN[node.name]
        if (!f && ctx.names?.[node.name]?.lambda) return call(ctx.names[node.name], node.args.map(run))
        if (!f) return ERR['#NAME?']
        const args = node.args.map(a => {
          // Errors in arguments pass through to functions that test for them (ISERROR); others rethrow on use.
          try { return run(a) } catch (e) { if (isErr(e)) return e; throw e }
        })
        if (!/^IS|^TYPE$|^COUNT|^AGGREGATE$|^ERROR\.TYPE$|^IFERROR$/.test(node.name)) for (const a of args) if (isErr(a)) throw a
        if (PER_CELL.has(node.name) && args.some(a => Array.isArray(a))) return each(args, (...v) => finite(f(v, ctx, node.args)), true)
        const at = PER_KEY[node.name]
        if (at != null && Array.isArray(args[at])) return each([args[at]], v => { const one = [...args]; one[at] = v; const out = f(one, ctx, node.args); return cellOf(out) })
        return finite(f(args, ctx, node.args))
      }
    }
  } catch (e) {
    if (isErr(e)) return e
    if (e instanceof RangeError) return ERR['#NUM!']
    throw e
  }
  return ERR['#VALUE!']
}

/** Every cell a formula reads (for dependency display and recalculation order): ['Sheet!r,c', ...]. */
export function references(src, sheet) {
  const out = []
  let tokens
  try { tokens = tokenize(src) } catch { return out }
  for (const t of tokens) if (t.kind === 'ref') { const p = refParts(t.m); out.push({ sheet: p.sheet ?? sheet, ...p }) }
  return out
}
