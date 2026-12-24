// The spreadsheet formula language: A1 references, ranges, cross-sheet references ('My sheet'!A1:B3, $A$1, A:A),
// operators with Excel's precedence, ~200 functions and Excel's error values. Pure: the workbook supplies cell
// values through `ctx.get`, so evaluation is memoised and circular references are caught by the caller.

export class Err { constructor(code) { this.error = code } toString() { return this.error } }
export const ERR = Object.fromEntries(['#DIV/0!', '#REF!', '#NAME?', '#VALUE!', '#N/A', '#NUM!', '#NULL!', '#CIRCULAR!', '#SPILL!'].map(c => [c, new Err(c)]))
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
const SHEET = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!`
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})`
const TOKEN = new RegExp([
  String.raw`(?<ws>\s+)`,
  String.raw`(?<str>"(?:[^"]|"")*")`,
  String.raw`(?<err>#(?:DIV\/0!|REF!|NAME\?|VALUE!|N\/A|NUM!|NULL!|CIRCULAR!|SPILL!))`,
  `(?<ref>(?:${SHEET})?(?:${CELL}(?::${CELL})?|(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})|(\\$?)(\\d{1,7}):(\\$?)(\\d{1,7})))(?![\\w(])`,
  String.raw`(?<num>\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)`,
  String.raw`(?<bool>(?:TRUE|FALSE)(?![\w(.]))`,
  String.raw`(?<fn>[A-Za-z_][\w.]*(?=\s*\())`,
  String.raw`(?<name>[A-Za-z_][\w.]*)`,
  String.raw`(?<op><>|<=|>=|[-+*/^&=<>%(),;:{}])`
].join('|'), 'gy')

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
  // Capture groups follow TOKEN: ws str err ref | sheetQ sheet | $c c $r r | $c2 c2 $r2 r2 | $colA colA $colB colB | $rowA rowA $rowB rowB
  const g = m.slice(1)
  const sheet = g[4] != null ? g[4].replace(/''/g, "'") : g[5] ?? null
  if (g[7] != null) {
    const a = { ac: g[6] === '$', c: colIndex(g[7]), ar: g[8] === '$', r: +g[9] - 1 }
    const b = g[11] != null ? { ac: g[10] === '$', c: colIndex(g[11]), ar: g[12] === '$', r: +g[13] - 1 } : null
    return { sheet, kind: b ? 'range' : 'cell', a, b }
  }
  if (g[15] != null) return { sheet, kind: 'cols', a: { ac: g[14] === '$', c: colIndex(g[15]) }, b: { ac: g[16] === '$', c: colIndex(g[17]) } }
  return { sheet, kind: 'rows', a: { ar: g[18] === '$', r: +g[19] - 1 }, b: { ar: g[20] === '$', r: +g[21] - 1 } }
}
const quoteSheet = s => /^[A-Za-z_][\w.]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`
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
    if (t.kind === 'name') return { t: 'name', v: t.text }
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
      return { t: 'fn', name: t.text.toUpperCase().replace(/^_XLFN\./, ''), args }
    }
    if (t.text === '(') { const e = expr(0); take(')'); return e }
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
    while (peek()?.text === '%') { take(); e = { t: 'pct', a: e } }
    return e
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

// ---------- limits: a small file must not be able to freeze the page ----------
/** `until`: when the formula being calculated has to be done; `all`: when the whole recalculation has (office-book.js). */
export const clock = { until: Infinity, all: Infinity }
export const LIMITS = { formula: 1000, all: 15_000, cells: 1_000_000, text: 32_767 }
/** Not an error value, so no IFERROR and no loop of a formula goes on after it. */
export class TooSlow extends Error {}
let steps = 0
/** Called by everything that can run in a long loop; looks at the time now and then. */
const step = () => { if (!(++steps & 1023)) inTime() }
export const inTime = () => { const now = performance.now(); if (now > clock.until || now > clock.all) throw new TooSlow() }
/** Rows and columns a function was asked to make. */
const sized = (rows, cols) => { const r = num(rows), c = num(cols); if (!(r * c <= LIMITS.cells) || r < 0 || c < 0) throw ERR['#NUM!']; return [r, c] }
const make = (rows, cols, fn) => { const [r, c] = sized(rows, cols); return Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => fn(i, j))) }
/** A regular expression from a formula. One that could try an endless number of ways through its text is refused: repeats
 * inside a repeated group, or many repeats on a long text. */
const regex = (pattern, flags, text) => {
  const p = str(pattern).replace(/\\[\s\S]/g, '_').replace(/\[[^\]]*\]/g, '_')
  const repeats = (p.match(/[*+]|\{\d*,\d*\}/g) || []).length
  let ways = 1
  for (let i = 1; i <= repeats + 1; i++) ways *= text.length / i
  let nested = /\\[1-9]/.test(str(pattern)) && repeats > 1
  for (let q = p, before; q !== before && !nested;) { // from the innermost group outwards
    before = q
    q = q.replace(/\(([^()]*)\)([*+]|\{\d*,?\d*\})?/g, (_, inside, again) => { if (again && /[*+|{]/.test(inside)) nested = true; return /[*+{]/.test(inside) ? '+' : '_' })
  }
  if (nested || (repeats && ways > 1e9)) throw ERR['#VALUE!']
  try { return new RegExp(str(pattern), flags) } catch { throw ERR['#VALUE!'] }
}
/** Excel's wildcards: * any text, ? one character, ~* and ~? the signs themselves. Never slower than text times pattern. */
const ANY = Symbol('*'), ONE = Symbol('?')
const wildcards = raw => [...raw.toLowerCase().matchAll(/~([*?~])|[\s\S]/g)].map(m => m[1] ?? (m[0] === '*' ? ANY : m[0] === '?' ? ONE : m[0]))
const fits = (want, text) => {
  let i = 0, j = 0, star = -1, from = 0
  while (i < text.length) {
    step()
    if (want[j] === ANY) { star = j++; from = i } else if (want[j] === ONE || want[j] === text[i]) { i++; j++ } else if (star >= 0) { j = star + 1; i = ++from } else return false
  }
  while (want[j] === ANY) j++
  return j === want.length
}

// ---------- values ----------
export const isBlank = v => v == null || v === ''
const num = v => {
  step()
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
const str = v => { step(); if (isErr(v)) throw v; return v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? fmtNum(v) : String(v) }
const fmtNum = n => Number.isInteger(n) ? String(n) : String(+n.toPrecision(15))
const bool = v => { if (isErr(v)) throw v; if (typeof v === 'string') { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; throw ERR['#VALUE!'] } return Boolean(v) }
const flat = args => args.flatMap(a => (Array.isArray(a) ? a.flat() : [a]))
/** Numbers from arguments the way SUM reads them: numbers in ranges, coerced literals; text in ranges is skipped. */
const nums = (args, raw) => {
  const out = []
  args.forEach((a, i) => {
    if (Array.isArray(a)) for (const v of a.flat()) { if (isErr(v)) throw v; if (typeof v === 'number') out.push(v) }
    else if (!raw[i] || raw[i].t !== 'ref') out.push(num(a))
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
const parts = n => { step(); const d = toDate(Math.floor(n)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() } }

// Criteria such as ">5", "<>done", "a*", 10 for SUMIF/COUNTIF and friends.
export function criterion(c) {
  if (typeof c === 'number' || typeof c === 'boolean') return v => v === c || (typeof v === 'string' && v.trim() !== '' && Number(v) === c)
  const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(str(c))
  const op = m[1] || '='
  const raw = m[2]
  const n = raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : null
  if (n != null || op !== '=' && op !== '<>') {
    const target = n ?? raw.toLowerCase()
    return v => {
      if (isBlank(v) && op === '<>') return true
      const x = n != null ? (typeof v === 'number' ? v : Number.isNaN(Number(v)) || isBlank(v) ? null : Number(v)) : str(v).toLowerCase()
      if (x == null) return op === '<>'
      return { '=': x === target, '<>': x !== target, '<': x < target, '>': x > target, '<=': x <= target, '>=': x >= target }[op]
    }
  }
  const want = wildcards(raw)
  const like = v => fits(want, str(v).toLowerCase())
  return op === '=' ? v => (raw === '' ? isBlank(v) : like(v)) : v => !(raw === '' ? isBlank(v) : like(v))
}

// ---------- functions ----------
const stat = xs => { const n = xs.length; const mean = xs.reduce((a, b) => a + b, 0) / n; return { n, mean, ss: xs.reduce((a, b) => a + (b - mean) ** 2, 0) } }
const round = (x, d) => { const f = 10 ** d; return Math.round((x + Math.sign(x) * Number.EPSILON) * f) / f }
const pickIf = (range, crit, sum) => {
  const r = grid(range).flat()
  const s = sum ? grid(sum).flat() : r
  const test = criterion(crit)
  return r.map((v, i) => (test(v) ? s[i] : undefined)).filter(v => v !== undefined)
}
const multiIf = (pairs, values) => {
  const tests = []
  for (let i = 0; i < pairs.length; i += 2) tests.push([grid(pairs[i]).flat(), criterion(pairs[i + 1])])
  const v = values ? grid(values).flat() : tests[0][0]
  return v.filter((_, i) => tests.every(([r, t]) => t(r[i])))
}
const numsOnly = xs => xs.filter(v => typeof v === 'number')
const lookupMatch = (value, list, mode = 0) => {
  if (mode === 0) {
    const test = typeof value === 'string' && /[*?]/.test(value) ? criterion(value) : v => (typeof v === 'string' && typeof value === 'string' ? v.toLowerCase() === value.toLowerCase() : v === value)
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
    if (Math.abs(f) < 1e-10) return r
    if (d === 0) break
    r -= f / d
  }
  throw ERR['#NUM!']
}
const TEXT_FORMAT = (n, f) => {
  if (/^0(\.0+)?%$/.test(f)) return (n * 100).toFixed((f.split('.')[1] || '').length - 1 > 0 ? f.split('.')[1].length - 1 : 0) + '%'
  if (/[dmy]/i.test(f) && !/[#0]/.test(f)) {
    const d = toDate(n)
    const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    const D = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    return f.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|ss/gi, t => {
      const k = t.toLowerCase()
      return { yyyy: d.getUTCFullYear(), yy: String(d.getUTCFullYear()).slice(2), mmmm: M[d.getUTCMonth()], mmm: M[d.getUTCMonth()].slice(0, 3), mm: String(d.getUTCMonth() + 1).padStart(2, '0'), m: d.getUTCMonth() + 1,
        dddd: D[d.getUTCDay()], ddd: D[d.getUTCDay()].slice(0, 3), dd: String(d.getUTCDate()).padStart(2, '0'), d: d.getUTCDate(), hh: String(d.getUTCHours()).padStart(2, '0'), ss: String(d.getUTCSeconds()).padStart(2, '0') }[k]
    })
  }
  const dec = (f.split('.')[1] || '').replace(/[^0#]/g, '').length
  const grouped = f.includes(',')
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: (f.split('.')[1] || '').replace(/[^0]/g, '').length, maximumFractionDigits: dec, useGrouping: grouped })
  const prefix = (/^[^#0.]+/.exec(f) || [''])[0]
  return (n < 0 ? '-' : '') + prefix + s
}

/** Function table: (args, ctx, rawArgs) => value. Args are evaluated; ranges arrive as 2D arrays. */
export const FN = {
  SUM: (a, c, r) => nums(a, r).reduce((x, y) => x + y, 0),
  AVERAGE: (a, c, r) => { const x = nums(a, r); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  AVERAGEA: a => { const x = flat(a).filter(v => !isBlank(v)).map(v => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0)); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  MIN: (a, c, r) => { const x = nums(a, r); return x.length ? Math.min(...x) : 0 },
  MAX: (a, c, r) => { const x = nums(a, r); return x.length ? Math.max(...x) : 0 },
  COUNT: a => flat(a).filter(v => typeof v === 'number').length,
  COUNTA: a => flat(a).filter(v => !isBlank(v)).length,
  COUNTBLANK: a => flat(a).filter(isBlank).length,
  PRODUCT: (a, c, r) => nums(a, r).reduce((x, y) => x * y, 1),
  ROUND: ([x, d = 0]) => round(num(x), num(d)),
  ROUNDUP: ([x, d = 0]) => { const f = 10 ** num(d); const v = num(x); return Math.sign(v) * Math.ceil(Math.abs(v) * f - 1e-9) / f },
  ROUNDDOWN: ([x, d = 0]) => { const f = 10 ** num(d); const v = num(x); return Math.sign(v) * Math.floor(Math.abs(v) * f + 1e-9) / f },
  MROUND: ([x, m]) => round(num(x) / num(m), 0) * num(m),
  INT: ([x]) => Math.floor(num(x)),
  TRUNC: ([x, d = 0]) => { const f = 10 ** num(d); return Math.trunc(num(x) * f) / f },
  ABS: ([x]) => Math.abs(num(x)),
  SIGN: ([x]) => Math.sign(num(x)),
  MOD: ([x, y]) => { const b = num(y); if (b === 0) throw ERR['#DIV/0!']; const a = num(x); return a - b * Math.floor(a / b) },
  QUOTIENT: ([x, y]) => { if (num(y) === 0) throw ERR['#DIV/0!']; return Math.trunc(num(x) / num(y)) },
  POWER: ([x, y]) => num(x) ** num(y),
  SQRT: ([x]) => { const v = num(x); if (v < 0) throw ERR['#NUM!']; return Math.sqrt(v) },
  EXP: ([x]) => Math.exp(num(x)),
  LN: ([x]) => { if (num(x) <= 0) throw ERR['#NUM!']; return Math.log(num(x)) },
  LOG: ([x, b = 10]) => { if (num(x) <= 0) throw ERR['#NUM!']; return Math.log(num(x)) / Math.log(num(b)) },
  LOG10: ([x]) => Math.log10(num(x)),
  PI: () => Math.PI,
  RAND: () => Math.random(),
  RANDBETWEEN: ([a, b]) => Math.floor(Math.random() * (num(b) - num(a) + 1)) + num(a),
  CEILING: ([x, s = 1]) => Math.ceil(num(x) / num(s)) * num(s),
  'CEILING.MATH': ([x, s = 1]) => Math.ceil(num(x) / num(s)) * num(s),
  FLOOR: ([x, s = 1]) => Math.floor(num(x) / num(s)) * num(s),
  'FLOOR.MATH': ([x, s = 1]) => Math.floor(num(x) / num(s)) * num(s),
  EVEN: ([x]) => { const v = num(x); const r = Math.ceil(Math.abs(v) / 2) * 2; return v < 0 ? -r : r },
  ODD: ([x]) => { const v = num(x); let r = Math.ceil(Math.abs(v)); if (r % 2 === 0) r++; return v < 0 ? -r : r },
  FACT: ([x]) => { let f = 1; for (let i = 2; i <= num(x); i++) f *= i; return f },
  COMBIN: ([n, k]) => { let r = 1; for (let i = 1; i <= num(k); i++) r = (r * (num(n) - num(k) + i)) / i; return Math.round(r) },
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
  SUMIF: ([range, crit, sum]) => numsOnly(pickIf(range, crit, sum)).reduce((x, y) => x + y, 0),
  SUMIFS: ([sum, ...pairs]) => numsOnly(multiIf(pairs, sum)).reduce((x, y) => x + y, 0),
  COUNTIF: ([range, crit]) => pickIf(range, crit).length,
  COUNTIFS: pairs => multiIf(pairs).length,
  AVERAGEIF: ([range, crit, avg]) => { const x = numsOnly(pickIf(range, crit, avg)); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  AVERAGEIFS: ([avg, ...pairs]) => { const x = numsOnly(multiIf(pairs, avg)); if (!x.length) throw ERR['#DIV/0!']; return x.reduce((p, q) => p + q, 0) / x.length },
  MAXIFS: ([m, ...pairs]) => { const x = numsOnly(multiIf(pairs, m)); return x.length ? Math.max(...x) : 0 },
  MINIFS: ([m, ...pairs]) => { const x = numsOnly(multiIf(pairs, m)); return x.length ? Math.min(...x) : 0 },
  // Logical (IF, IFERROR and friends are lazy: see LAZY below).
  AND: a => flat(a).filter(v => !isBlank(v)).every(bool),
  OR: a => flat(a).filter(v => !isBlank(v)).some(bool),
  XOR: a => flat(a).filter(v => !isBlank(v)).filter(bool).length % 2 === 1,
  NOT: ([x]) => !bool(x),
  TRUE: () => true,
  FALSE: () => false,
  ISBLANK: ([x]) => isBlank(x), ISNUMBER: ([x]) => typeof x === 'number', ISTEXT: ([x]) => typeof x === 'string' && x !== '', ISNONTEXT: ([x]) => typeof x !== 'string' || x === '',
  ISLOGICAL: ([x]) => typeof x === 'boolean', ISERROR: ([x]) => isErr(x), ISERR: ([x]) => isErr(x) && x.error !== '#N/A', ISNA: ([x]) => isErr(x) && x.error === '#N/A',
  ISEVEN: ([x]) => Math.trunc(num(x)) % 2 === 0, ISODD: ([x]) => Math.abs(Math.trunc(num(x)) % 2) === 1,
  NA: () => { throw ERR['#N/A'] },
  CHOOSE: ([i, ...xs]) => { const v = xs[num(i) - 1]; if (v === undefined) throw ERR['#VALUE!']; return v },
  // Lookup
  VLOOKUP: ([v, table, col, approx = true]) => {
    const t = grid(table)
    const k = num(col) - 1
    if (k < 0 || k >= (t[0]?.length || 0)) throw ERR['#REF!']
    const i = lookupMatch(v, t.map(r => r[0]), bool(approx) ? 1 : 0)
    if (i < 0) throw ERR['#N/A']
    return t[i][k] ?? ''
  },
  HLOOKUP: ([v, table, row, approx = true]) => {
    const t = grid(table)
    const k = num(row) - 1
    if (k < 0 || k >= t.length) throw ERR['#REF!']
    const i = lookupMatch(v, t[0], bool(approx) ? 1 : 0)
    if (i < 0) throw ERR['#N/A']
    return t[k][i] ?? ''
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
    return r.length === 1 ? r[0][i] ?? '' : r[i]?.length > 1 ? [r[i]] : r[i]?.[0] ?? ''
  },
  MATCH: ([v, list, type = 1]) => { const i = lookupMatch(v, grid(list).flat(), num(type)); if (i < 0) throw ERR['#N/A']; return i + 1 },
  XMATCH: ([v, list]) => { const i = lookupMatch(v, grid(list).flat(), 0); if (i < 0) throw ERR['#N/A']; return i + 1 },
  INDEX: ([table, row, col]) => {
    const t = grid(table)
    let r = num(row ?? 1)
    let c = num(col ?? 1)
    if (t.length === 1 && col === undefined) { c = r; r = 1 }
    if (r < 0 || c < 0 || r > t.length || c > (t[0]?.length || 0)) throw ERR['#REF!']
    if (r === 0) return t.map(x => [x[c - 1]])
    if (c === 0) return [t[r - 1]]
    return t[r - 1][c - 1] ?? ''
  },
  LOOKUP: ([v, look, ret]) => { const l = grid(look).flat(); const i = lookupMatch(v, l, 1); if (i < 0) throw ERR['#N/A']; return (ret ? grid(ret).flat() : l)[i] },
  ROWS: ([a]) => grid(a).length,
  COLUMNS: ([a]) => grid(a)[0]?.length || 0,
  TRANSPOSE: ([a]) => { const t = grid(a); return t[0].map((_, c) => t.map(r => r[c])) },
  UNIQUE: ([a]) => { const seen = new Set(); return grid(a).filter(r => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true }) },
  SORT: ([a, idx = 1, order = 1]) => [...grid(a)].sort((x, y) => { const p = x[num(idx) - 1]; const q = y[num(idx) - 1]; return (p > q ? 1 : p < q ? -1 : 0) * num(order) }),
  FILTER: ([a, include, empty]) => { const inc = grid(include).flat(); const out = grid(a).filter((_, i) => bool(inc[i])); if (!out.length) { if (empty !== undefined) return empty; throw ERR['#N/A'] } return out },
  SEQUENCE: ([rows, cols = 1, start = 1, by = 1]) => make(rows, cols, (r, c) => num(start) + (r * num(cols) + c) * num(by)),
  // Text
  CONCAT: a => flat(a).map(str).join(''),
  CONCATENATE: a => a.map(str).join(''),
  TEXTJOIN: ([sep, skip, ...xs]) => flat(xs).filter(v => !(bool(skip) && isBlank(v))).map(str).join(str(sep)),
  LEFT: ([s, n = 1]) => str(s).slice(0, num(n)),
  RIGHT: ([s, n = 1]) => (num(n) ? str(s).slice(-num(n)) : ''),
  MID: ([s, start, n]) => str(s).substr(num(start) - 1, num(n)),
  LEN: ([s]) => str(s).length,
  UPPER: ([s]) => str(s).toUpperCase(),
  LOWER: ([s]) => str(s).toLowerCase(),
  PROPER: ([s]) => str(s).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()),
  TRIM: ([s]) => str(s).trim().replace(/ {2,}/g, ' '),
  CLEAN: ([s]) => str(s).replace(/[\u0000-\u001f]/g, ''),
  SUBSTITUTE: ([s, from, to, which]) => { const t = str(s); const f = str(from); if (!f) return t; if (which === undefined) return t.split(f).join(str(to)); let n = 0; return t.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), m => (++n === num(which) ? str(to) : m)) },
  REPLACE: ([s, start, n, t]) => { const x = str(s); return x.slice(0, num(start) - 1) + str(t) + x.slice(num(start) - 1 + num(n)) },
  FIND: ([f, s, start = 1]) => { const i = str(s).indexOf(str(f), num(start) - 1); if (i < 0) throw ERR['#VALUE!']; return i + 1 },
  SEARCH: ([f, s, start = 1]) => { const t = str(s).toLowerCase(), want = [...wildcards(str(f)), ANY]; let i = 0; while (i <= t.length && !fits(want, t.slice(i))) i++; if (i > t.length) i = -1; if (i < num(start) - 1 || i < 0) throw ERR['#VALUE!']; return i + 1 },
  REPT: ([s, n]) => { const t = str(s), times = Math.max(0, num(n)); if (t.length * times > LIMITS.text) throw ERR['#VALUE!']; return t.repeat(times) },
  EXACT: ([a, b]) => str(a) === str(b),
  CHAR: ([n]) => String.fromCharCode(num(n)),
  CODE: ([s]) => str(s).charCodeAt(0),
  UNICHAR: ([n]) => String.fromCodePoint(num(n)),
  T: ([x]) => (typeof x === 'string' ? x : ''),
  N: ([x]) => (typeof x === 'number' ? x : typeof x === 'boolean' ? +x : 0),
  VALUE: ([s]) => num(s),
  NUMBERVALUE: ([s]) => num(s),
  TEXT: ([v, f]) => TEXT_FORMAT(num(v), str(f)),
  FIXED: ([v, d = 2, noCommas = false]) => num(v).toLocaleString('en-US', { minimumFractionDigits: num(d), maximumFractionDigits: num(d), useGrouping: !bool(noCommas) }),
  DOLLAR: ([v, d = 2]) => '$' + num(v).toLocaleString('en-US', { minimumFractionDigits: num(d), maximumFractionDigits: num(d) }),
  TEXTBEFORE: ([s, d]) => { const t = str(s); const i = t.indexOf(str(d)); if (i < 0) throw ERR['#N/A']; return t.slice(0, i) },
  TEXTAFTER: ([s, d]) => { const t = str(s); const i = t.indexOf(str(d)); if (i < 0) throw ERR['#N/A']; return t.slice(i + str(d).length) },
  // Dates
  DATE: ([y, m, d]) => ymd(num(y), num(m), num(d)),
  TIME: ([h, m, s]) => (num(h) * 3600 + num(m) * 60 + num(s)) / 86400,
  TODAY: () => Math.floor(fromDate(new Date())),
  NOW: () => fromDate(new Date()),
  YEAR: ([n]) => parts(num(n)).y, MONTH: ([n]) => parts(num(n)).m, DAY: ([n]) => parts(num(n)).d,
  HOUR: ([n]) => Math.floor(((num(n) % 1) * 24) + 1e-9), MINUTE: ([n]) => Math.floor((((num(n) % 1) * 1440) + 1e-9) % 60), SECOND: ([n]) => Math.round(((num(n) % 1) * 86400) % 60),
  WEEKDAY: ([n, type = 1]) => { const d = parts(num(n)).dow; return num(type) === 2 ? ((d + 6) % 7) + 1 : num(type) === 3 ? (d + 6) % 7 : d + 1 },
  WEEKNUM: ([n]) => { const p = parts(num(n)); const jan1 = ymd(p.y, 1, 1); return Math.floor((Math.floor(num(n)) - jan1 + parts(jan1).dow) / 7) + 1 },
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
  WORKDAY: ([s, days, holidays]) => { const h = new Set(holidays ? grid(holidays).flat().map(v => Math.floor(num(v))) : []); let d = Math.floor(num(s)); let left = Math.trunc(num(days)); const day = Math.sign(left) || 1; while (left) { d += day; const w = parts(d).dow; if (w && w !== 6 && !h.has(d)) left -= day } return d },
  YEARFRAC: ([s, e]) => Math.abs(num(e) - num(s)) / 365,
  // Financial
  PMT: ([r, n, pv, fv = 0, t = 0]) => pmt(num(r), num(n), num(pv), num(fv), num(t)),
  FV: ([r, n, p, pv = 0, t = 0]) => fvf(num(r), num(n), num(p), num(pv), num(t)),
  PV: ([r, n, p, fv = 0, t = 0]) => { const rate = num(r); return rate === 0 ? -(num(fv) + num(p) * num(n)) : -(num(fv) + num(p) * (1 + rate * num(t)) * ((1 + rate) ** num(n) - 1) / rate) / (1 + rate) ** num(n) },
  NPER: ([r, p, pv, fv = 0, t = 0]) => { const rate = num(r); if (rate === 0) return -(num(pv) + num(fv)) / num(p); const z = num(p) * (1 + rate * num(t)) / rate; return Math.log((z - num(fv)) / (z + num(pv))) / Math.log(1 + rate) },
  RATE: ([n, p, pv, fv = 0, t = 0, guess = 0.1]) => { let r = num(guess); for (let k = 0; k < 100; k++) { const f = fvf(r, num(n), num(p), num(pv), num(t)) - num(fv) * -1; const d = (fvf(r + 1e-6, num(n), num(p), num(pv), num(t)) - fvf(r, num(n), num(p), num(pv), num(t))) / 1e-6; if (Math.abs(f) < 1e-9) return r; r -= f / d } throw ERR['#NUM!'] },
  NPV: ([r, ...flows], c, raw) => npv(num(r), nums(flows, raw.slice(1))),
  IRR: ([flows, guess = 0.1]) => irr(numsOnly(grid(flows).flat()), num(guess)),
  IPMT: ([r, per, n, pv, fv = 0, t = 0]) => { const p = pmt(num(r), num(n), num(pv), num(fv), num(t)); const before = fvf(num(r), num(per) - 1, p, num(pv), num(t)); return before * num(r) },
  PPMT: ([r, per, n, pv, fv = 0, t = 0]) => { const p = pmt(num(r), num(n), num(pv), num(fv), num(t)); return p - FN.IPMT([r, per, n, pv, fv, t]) },
  SLN: ([cost, salvage, life]) => (num(cost) - num(salvage)) / num(life),
  DDB: ([cost, salvage, life, period, factor = 2]) => { let book = num(cost); let dep = 0; for (let i = 1; i <= num(period); i++) { dep = Math.min(book * num(factor) / num(life), book - num(salvage)); book -= dep } return dep },
  // Information
  ROW: (a, c, raw) => (raw[0] ? raw[0].a.r + 1 : c.here.r + 1),
  COLUMN: (a, c, raw) => (raw[0] ? raw[0].a.c + 1 : c.here.c + 1),
  TYPE: ([x]) => (typeof x === 'number' ? 1 : typeof x === 'string' ? 2 : typeof x === 'boolean' ? 4 : isErr(x) ? 16 : 64),
  HYPERLINK: ([url, label]) => str(label ?? url),
  ADDRESS: ([r, c, abs = 1]) => { const a = num(abs); return (a === 1 || a === 3 ? '$' : '') + colName(num(c) - 1) + (a === 1 || a === 2 ? '$' : '') + num(r) },
  INDIRECT: ([text], c) => { const g = parseRange(str(text).replace(/^.*!/, '')); if (!g) throw ERR['#REF!']; const sheet = str(text).includes('!') ? str(text).split('!')[0].replace(/^'|'$/g, '') : c.sheet; return g.r1 === g.r2 && g.c1 === g.c2 ? c.get(sheet, g.r1, g.c1) : c.range(sheet, g) },
  OFFSET: (a, c, raw) => { const ref = raw[0]; if (!ref || ref.t !== 'ref') throw ERR['#VALUE!']; const r = ref.a.r + num(a[1]); const col = ref.a.c + num(a[2]); const h = a[3] !== undefined ? num(a[3]) : (ref.b ? ref.b.r - ref.a.r + 1 : 1); const w = a[4] !== undefined ? num(a[4]) : (ref.b ? ref.b.c - ref.a.c + 1 : 1); if (r < 0 || col < 0) throw ERR['#REF!']; const g = { r1: r, c1: col, r2: r + h - 1, c2: col + w - 1 }; return h === 1 && w === 1 ? c.get(ref.sheet ?? c.sheet, r, col) : c.range(ref.sheet ?? c.sheet, g) }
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
const lgamma = z => { step(); const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lgamma(1 - z); z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x) }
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
  const free = d => (inTime(), off)[(toDate(d).getUTCDay() + 6) % 7] || holidays.includes(d)
  let d = Math.floor(start), n = Math.abs(days), step = Math.sign(days) || 1
  while (n > 0) { d += step; if (!free(d)) n-- }
  return { d, free }
}
Object.assign(FN, {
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
  PERMUT: ([n, k]) => Math.round(Math.exp(lgamma(num(n) + 1) - lgamma(num(n) - num(k) + 1))),
  COMBINA: ([n, k]) => combin(num(n) + num(k) - 1, num(k)),
  SUMX2MY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + v * v - y[i] * y[i], 0) },
  SUMX2PY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + v * v + y[i] * y[i], 0) },
  SUMXMY2: ([a, b]) => { const [x, y] = pairs(a, b); return x.reduce((p, v, i) => p + (v - y[i]) ** 2, 0) },
  MMULT: ([a, b]) => { const A = matrix(a), B = matrix(b); if (A[0].length !== B.length) throw ERR['#VALUE!']; return A.map(r => B[0].map((_, j) => (inTime(), r).reduce((s, v, k) => s + v * B[k][j], 0))) },
  MDETERM: ([a]) => det(matrix(a)),
  MINVERSE: ([a]) => inverse(matrix(a)),
  MUNIT: ([n]) => make(n, n, (i, j) => +(i === j)),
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
  SUBTOTAL: (a, c, r) => { const code = num(a[0]) % 100; const f = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV.S', 8: 'STDEV.P', 9: 'SUM', 10: 'VAR.S', 11: 'VAR.P' }[code]; if (!f) throw ERR['#VALUE!']; return FN[f](a.slice(1), c, r.slice(1)) },
  AGGREGATE: (a, c, r) => { const code = num(a[0]); const f = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV.S', 8: 'STDEV.P', 9: 'SUM', 10: 'VAR.S', 11: 'VAR.P', 12: 'MEDIAN', 13: 'MODE', 14: 'LARGE', 15: 'SMALL' }[code]; if (!f) throw ERR['#VALUE!']; const vals = grid(a[2]).map(row => row.filter(v => !isErr(v))); return code >= 14 ? FN[f]([vals, a[3]], c, r.slice(2)) : FN[f]([vals], c, [r[2]]) },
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
  DB: ([c, s, l, p, m = 12]) => { const rate = Math.round((1 - (num(s) / num(c)) ** (1 / num(l))) * 1000) / 1000; let total = 0, dep = 0; for (let i = 1; i <= num(p); i++) { dep = i === 1 ? num(c) * rate * num(m) / 12 : (num(c) - total) * rate; total += dep } return dep },
  CUMIPMT: ([r, n, pv, s, e, t]) => { let sum = 0; for (let p = num(s); p <= num(e); p++) sum += FN.IPMT([r, p, n, pv, 0, t]); return sum },
  CUMPRINC: ([r, n, pv, s, e, t]) => { let sum = 0; for (let p = num(s); p <= num(e); p++) sum += FN.PPMT([r, p, n, pv, 0, t]); return sum },
  PDURATION: ([r, pv, fv]) => (Math.log(num(fv)) - Math.log(num(pv))) / Math.log(1 + num(r)),
  RRI: ([n, pv, fv]) => (num(fv) / num(pv)) ** (1 / num(n)) - 1,
  // Text
  TEXTSPLIT: ([t, col, row, ignore = false]) => { const rows = row != null && str(row) ? str(t).split(str(row)) : [str(t)]; return pad2(rows.map(r => (col != null && str(col) ? r.split(str(col)) : [r]).filter(x => !bool(ignore) || x !== '')), ERR['#N/A']) },
  REGEXTEST: ([t, p, cs = 0]) => regex(p, num(cs) ? 'i' : '', str(t)).test(str(t)),
  REGEXEXTRACT: ([t, p, mode = 0, cs = 0]) => { const re = regex(p, (num(cs) ? 'i' : '') + (num(mode) === 1 ? 'g' : ''), str(t)); if (num(mode) === 1) { const all = str(t).match(re); if (!all) throw ERR['#N/A']; return all.map(x => [x]) } const m = re.exec(str(t)); if (!m) throw ERR['#N/A']; return num(mode) === 2 ? [m.slice(1)] : m[0] },
  REGEXREPLACE: ([t, p, rep, occ = 0, cs = 0]) => { let i = 0; return str(t).replace(regex(p, 'g' + (num(cs) ? 'i' : ''), str(t)), m => (++i === num(occ) || !num(occ) ? str(rep) : m)) },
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
  DROP: ([a, r, c]) => { let g = grid(a); if (r != null) g = num(r) >= 0 ? g.slice(num(r)) : g.slice(0, num(r)); if (c != null) g = g.map(x => (num(c) >= 0 ? x.slice(num(c)) : x.slice(0, num(c)))); if (!g.length || !g[0].length) throw ERR['#CALC!'] ?? ERR['#VALUE!']; return g },
  CHOOSECOLS: ([a, ...cols]) => { const g = grid(a); return g.map(r => cols.map(c => { const i = num(c); const v = r[i > 0 ? i - 1 : r.length + i]; if (v === undefined) throw ERR['#VALUE!']; return v })) },
  CHOOSEROWS: ([a, ...rows]) => { const g = grid(a); return rows.map(c => { const i = num(c); const v = g[i > 0 ? i - 1 : g.length + i]; if (!v) throw ERR['#VALUE!']; return v }) },
  TOCOL: ([a, ignore = 0, byCol = false]) => { let g = grid(a); if (bool(byCol)) g = g[0].map((_, j) => g.map(r => r[j])); return g.flat().filter(v => !(num(ignore) & 1 && isBlank(v)) && !(num(ignore) & 2 && isErr(v))).map(v => [v]) },
  TOROW: ([a, ignore = 0, byCol = false]) => [FN.TOCOL([a, ignore, byCol]).map(r => r[0])],
  WRAPROWS: ([a, n, padv]) => { const v = grid(a).flat(), w = Math.floor(num(n)), out = []; if (w < 1) throw ERR['#NUM!']; for (let i = 0; i < v.length; i += w) out.push(v.slice(i, i + w)); return pad2(out, padv ?? ERR['#N/A']) },
  WRAPCOLS: ([a, n, padv]) => { const rows = FN.WRAPROWS([a, n, padv]); return rows[0].map((_, j) => rows.map(r => r[j])) },
  EXPAND: ([a, r, c, padv]) => { const g = grid(a); const R = r != null ? num(r) : g.length, C = c != null ? num(c) : g[0].length; return make(R, C, (i, j) => g[i]?.[j] ?? padv ?? ERR['#N/A']) },
  // Information
  ISREF: (a, c, raw) => raw[0]?.t === 'ref',
  'ERROR.TYPE': ([e]) => { if (!isErr(e)) throw ERR['#N/A']; return ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'].indexOf(e.error) + 1 || 8 },
  ISFORMULA: (a, c, raw) => { const n = raw[0]; return !!(n?.t === 'ref' && c.formula?.(n.sheet ?? c.sheet, n.a.r, n.a.c)) },
  FORMULATEXT: (a, c, raw) => { const n = raw[0]; const f = n?.t === 'ref' && c.formula?.(n.sheet ?? c.sheet, n.a.r, n.a.c); if (!f) throw ERR['#N/A']; return f },
  SHEET: (a, c) => (c.sheetIndex ? c.sheetIndex(c.sheet) : 1),
  SHEETS: (a, c) => (c.sheets ? c.sheets.size : 1)
})
FN['FORECAST.LINEAR'] = FN.FORECAST; FN.STDEVA = FN['STDEV.S']; FN['PERCENTRANK.INC'] = FN.PERCENTRANK
FN.CONFIDENCE = FN['CONFIDENCE.NORM'] = ([alpha, sd, n]) => normInv(1 - num(alpha) / 2) * num(sd) / Math.sqrt(num(n))
FN.NORMDIST = FN['NORM.DIST']; FN.NORMINV = FN['NORM.INV']; FN.NORMSDIST = ([z]) => normCdf(num(z)); FN.NORMSINV = FN['NORM.S.INV']
FN.BINOMDIST = FN['BINOM.DIST']; FN.POISSON = FN['POISSON.DIST']; FN.EXPONDIST = FN['EXPON.DIST']; FN.COVAR = FN['COVARIANCE.P']

// Functions that must not evaluate every argument first.
const LAZY = {
  IF: (args, run) => { const t = bool(run(args[0])); return t ? (args[1] ? run(args[1]) : true) : args[2] ? run(args[2]) : false },
  IFS: (args, run) => { for (let i = 0; i < args.length; i += 2) if (bool(run(args[i]))) return run(args[i + 1]); throw ERR['#N/A'] },
  IFERROR: (args, run) => { try { const v = run(args[0]); if (isErr(v)) throw v; return v } catch (e) { if (isErr(e)) return run(args[1]); throw e } },
  IFNA: (args, run) => { try { const v = run(args[0]); if (isErr(v) && v.error === '#N/A') throw v; return v } catch (e) { if (isErr(e) && e.error === '#N/A') return run(args[1]); throw e } },
  SWITCH: (args, run) => { const v = run(args[0]); for (let i = 1; i + 1 < args.length; i += 2) if (run(args[i]) === v) return run(args[i + 1]); if (args.length % 2 === 0) return run(args.at(-1)); throw ERR['#N/A'] },
  LAMBDA: (args, run, ctx) => {
    const params = args.slice(0, -1).map(a => { if (a.t !== 'name') throw ERR['#VALUE!']; return a.v.toUpperCase() })
    const body = args.at(-1)
    return { lambda: vals => { const scope = { ...(ctx.names || {}) }; params.forEach((p, i) => { scope[p] = vals[i] }); return evaluate(body, { ...ctx, names: scope }) }, toString: () => '#LAMBDA' }
  },
  MAP: (args, run) => { const f = run(args.at(-1)); const arrays = args.slice(0, -1).map(a => grid(run(a))); return arrays[0].map((row, i) => row.map((_, j) => cellOf(call(f, arrays.map(g => g[i]?.[j]))))) },
  REDUCE: (args, run) => { let acc = run(args[0]); const f = run(args[2]); for (const v of grid(run(args[1])).flat()) acc = call(f, [acc, v]); return acc },
  SCAN: (args, run) => { let acc = run(args[0]); const f = run(args[2]); return grid(run(args[1])).map(row => row.map(v => (acc = cellOf(call(f, [acc, v]))))) },
  BYROW: (args, run) => { const f = run(args[1]); return grid(run(args[0])).map(row => [cellOf(call(f, [[row]]))]) },
  BYCOL: (args, run) => { const f = run(args[1]); const g = grid(run(args[0])); return [g[0].map((_, j) => cellOf(call(f, [g.map(r => [r[j]])])))] },
  MAKEARRAY: (args, run) => { const f = run(args[2]); return make(run(args[0]), run(args[1]), (i, j) => cellOf(call(f, [i + 1, j + 1]))) },
  ISOMITTED: (args, run) => { try { return run(args[0]) === undefined } catch { return true } },
  LET: (args, run, ctx) => { const scope = { ...(ctx.names || {}) }; for (let i = 0; i + 1 < args.length - 1; i += 2) scope[args[i].v.toUpperCase()] = evaluate(args[i + 1], { ...ctx, names: scope }); return evaluate(args.at(-1), { ...ctx, names: scope }) }
}
export const FUNCTIONS = [...Object.keys(FN), ...Object.keys(LAZY)].sort()

const compare = (a, b) => {
  step()
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0
  if (isBlank(a)) a = typeof b === 'string' ? '' : 0
  if (isBlank(b)) b = typeof a === 'string' ? '' : 0
  const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  return a < b ? -1 : a > b ? 1 : 0
}
const arith = (op, x, y) => {
  if (Array.isArray(x) || Array.isArray(y)) {
    const a = grid(x); const b = grid(y)
    return (a.length >= b.length ? a : b).map((row, i) => row.map((_, j) => arith(op, (a[i] ?? a[0])[j] ?? (a[i] ?? a[0])[0], (b[i] ?? b[0])[j] ?? (b[i] ?? b[0])[0])))
  }
  if (isErr(x)) throw x
  if (isErr(y)) throw y
  switch (op) {
    case '+': return num(x) + num(y)
    case '-': return num(x) - num(y)
    case '*': return num(x) * num(y)
    case '/': if (num(y) === 0) throw ERR['#DIV/0!']; return num(x) / num(y)
    case '^': return num(x) ** num(y)
    case '&': { const s = str(x) + str(y); if (s.length > LIMITS.text) throw ERR['#VALUE!']; return s }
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
  const v = work(node, ctx)
  return Array.isArray(v) && v.length * (v[0]?.length || 0) > LIMITS.cells * 2 ? ERR['#NUM!'] : v
}
function work(node, ctx) {
  const run = n => evaluate(n, ctx)
  try {
    step()
    switch (node.t) {
      case 'num': case 'str': case 'bool': return node.v
      case 'blank': return null
      case 'err': return node.v
      case 'array': return node.v
      case 'name': if (ctx.names && node.v.toUpperCase() in ctx.names) return ctx.names[node.v.toUpperCase()]; return ERR['#NAME?']
      case 'neg': { const v = run(node.a); return Array.isArray(v) ? arith('*', v, -1) : -num(v) }
      case 'pct': return num(run(node.a)) / 100
      case 'bin': return arith(node.op, run(node.a), run(node.b))
      case 'ref': {
        const sheet = node.sheet ?? ctx.sheet
        if (ctx.sheets && !ctx.sheets.has(sheet)) return ERR['#REF!']
        if (node.kind === 'cell') return ctx.get(sheet, node.a.r, node.a.c) ?? null
        const b = ctx.bounds(sheet)
        const g = node.kind === 'range' ? { r1: Math.min(node.a.r, node.b.r), c1: Math.min(node.a.c, node.b.c), r2: Math.max(node.a.r, node.b.r), c2: Math.max(node.a.c, node.b.c) }
          : node.kind === 'cols' ? { r1: 0, r2: b.rows - 1, c1: Math.min(node.a.c, node.b.c), c2: Math.max(node.a.c, node.b.c) }
            : { c1: 0, c2: b.cols - 1, r1: Math.min(node.a.r, node.b.r), r2: Math.max(node.a.r, node.b.r) }
        return ctx.range(sheet, g)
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
        if (!/^IS|^TYPE$|^COUNT|^IFERROR$/.test(node.name)) for (const a of args) if (isErr(a) && !Array.isArray(a)) throw a
        return f(args, ctx, node.args)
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
