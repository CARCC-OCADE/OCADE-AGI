// The workbook: sheets of cells, the calculation (memoised, dependency-driven, circular references caught), number
// formats, and the structural edits Excel does (insert/delete rows and columns with formula references kept right,
// sort, autofill series, find/replace, remove duplicates, pivot summaries). No DOM here.
import { clock, inTime, LIMITS, TooSlow, parse, evaluate, rewrite, shift, isErr, ERR, Err, addr, parseRange, parseAddr, toSerial, toDate, colName, isBlank } from './office-formula.js'

export const MAX_ROWS = 100_000
export const MAX_COLS = 16_384
export const key = (r, c) => r + ',' + c
export const unkey = k => { const [r, c] = k.split(','); return { r: +r, c: +c } }

export const newSheet = name => ({ name, cells: {}, cols: {}, rows: {}, freeze: { r: 0, c: 0 }, merges: [], cond: [], valid: [], filter: null, charts: [], gridlines: true })
export const newBook = (name = 'Book') => ({ kind: 'sheet', name, sheets: [newSheet('Sheet1')], active: 0 })

/** What typing produces: a number, a boolean, a date (as a serial with a date format), or text. */
export function literal(raw) {
  if (raw == null || raw === '') return null
  if (typeof raw !== 'string') return raw
  if (raw.startsWith("'")) return raw.slice(1)
  const t = raw.trim()
  if (/^[-+]?[$₹€£]?\s?\(?[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\)?%?$|^[-+]?\.\d+%?$/.test(t)) {
    let n = Number(t.replace(/[$₹€£,\s()%]/g, ''))
    if (/^\(.*\)$/.test(t.replace(/[$₹€£\s]/g, ''))) n = -Math.abs(n)
    return /%$/.test(t) ? n / 100 : n
  }
  if (/^[-+]?\d+(\.\d+)?e[-+]?\d+$/i.test(t)) return Number(t)
  if (/^true$/i.test(t)) return true
  if (/^false$/i.test(t)) return false
  return raw
}

/** Calculation for a whole workbook. values() is cached until invalidate(). */
export class Calc {
  constructor(book) { this.book = book; this.asts = new Map(); this.slow = new Set(); this.time = LIMITS.all; this.invalidate() }
  invalidate() { this.memo = new Map(); this.spills = new Map(); this.visiting = new Set(); this._defined = null; this._names = null; this._bounds = new Map(); this.dirty = true }
  sheet(name) { return this.book.sheets.find(s => s.name === name) }
  ast(src) {
    let a = this.asts.get(src)
    if (a === undefined) {
      try { a = parse(src) } catch (e) { a = { t: 'err', v: isErr(e) ? e : ERR['#VALUE!'] } }
      if (this.asts.size > 20_000) this.asts.clear()
      this.asts.set(src, a)
    }
    return a
  }
  bounds(name) {
    if (this._bounds.has(name)) return this._bounds.get(name)
    const s = this.sheet(name)
    let rows = 0
    let cols = 0
    for (const k in s?.cells || {}) { const { r, c } = unkey(k); if (r >= rows) rows = r + 1; if (c >= cols) cols = c + 1 }
    this._bounds.set(name, { rows, cols })
    return { rows, cols }
  }
  /** The value of a cell; formulas are evaluated once per recalculation. */
  get(name, r, c) {
    const k = name + '!' + r + ',' + c
    if (this.memo.has(k)) return this.memo.get(k)
    const s = this.sheet(name)
    if (!s) return ERR['#REF!']
    const raw = s.cells[key(r, c)]?.v
    if (raw == null || raw === '') return this.spills.get(k) ?? null
    if (typeof raw !== 'string' || raw[0] !== '=' || raw.length < 2) { const v = literal(raw); this.memo.set(k, v); return v }
    if (this.visiting.has(k)) return ERR['#CIRCULAR!']
    if (this.slow.has(k + raw)) return ERR['#NUM!'] // it was too slow before, and has not been changed
    this.visiting.add(k)
    let v
    // Each formula has its own time; what the cells it reads need is not counted.
    const outer = clock.until
    const began = performance.now()
    clock.until = began + LIMITS.formula
    try {
      v = evaluate(this.ast(raw.slice(1)), { sheet: name, here: { r, c }, sheets: this.names(), names: this.defined(), get: (sn, rr, cc) => this.get(sn, rr, cc), range: (sn, g) => this.range(sn, g), bounds: sn => this.bounds(sn) })
    } catch (e) {
      if (!(e instanceof TooSlow)) throw e
      if (performance.now() > clock.until) this.slow.add(k + raw)
      this.late = true
      v = ERR['#NUM!']
    } finally {
      this.visiting.delete(k)
      clock.until = outer + performance.now() - began
    }
    if (Array.isArray(v)) {
      // Dynamic arrays spill into the empty cells below and to the right, as in Excel 365.
      const rows = v
      const blocked = rows.some((row, i) => row.some((_, j) => (i || j) && !isBlank(s.cells[key(r + i, c + j)]?.v)))
      if (blocked) v = ERR['#SPILL!']
      else if (this.spills.size + rows.length * rows[0].length > LIMITS.cells * 2) v = ERR['#NUM!']
      else { rows.forEach((row, i) => row.forEach((x, j) => { if (i || j) this.spills.set(name + '!' + (r + i) + ',' + (c + j), x ?? null) })); v = rows[0]?.[0] ?? null }
    }
    if (v === undefined) v = null
    // A reference that ended in a circle marks every cell on the loop.
    if (isErr(v) && v.error === '#CIRCULAR!') this.circular = true
    this.memo.set(k, v)
    return v
  }
  range(name, { r1, c1, r2, c2 }) {
    const s = this.sheet(name)
    if (!s) throw ERR['#REF!']
    const b = this.bounds(name)
    r2 = Math.min(r2, Math.max(b.rows - 1, r1))
    c2 = Math.min(c2, Math.max(b.cols - 1, c1))
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > 2_000_000) throw ERR['#NUM!']
    const out = []
    for (let r = r1; r <= r2; r++) { inTime(); const row = []; for (let c = c1; c <= c2; c++) row.push(this.get(name, r, c)); out.push(row) }
    return out
  }
  names() { return (this._names ??= new Set(this.book.sheets.map(s => s.name))) }
  /** Defined names (Formulas → Name manager): NAME -> value, evaluated on first use in each recalculation. */
  defined() {
    if (this._defined) return this._defined
    const defs = Object.fromEntries(Object.entries(this.book.names || {}).map(([k, v]) => [k.toUpperCase(), v]))
    const cache = new Map()
    const value = k => {
      if (!cache.has(k)) {
        cache.set(k, ERR['#CIRCULAR!'])
        const sheet = this.book.sheets[0]?.name
        const out = evaluate(this.ast(String(defs[k]).replace(/^=/, '')), { sheet, here: { r: 0, c: 0 }, sheets: this.names(), names: this._defined, get: (sn, rr, cc) => this.get(sn, rr, cc), range: (sn, g) => this.range(sn, g), bounds: sn => this.bounds(sn) })
        cache.set(k, out)
      }
      return cache.get(k)
    }
    this._defined = new Proxy({}, { has: (_, k) => k in defs, get: (_, k) => (k in defs ? value(k) : undefined), ownKeys: () => Object.keys(defs), getOwnPropertyDescriptor: (_, k) => (k in defs ? { enumerable: true, configurable: true, value: value(k) } : undefined) })
    return this._defined
  }
  /** Recalculates everything (twice when arrays spill, so cells that read spilled values see them). */
  recalc() {
    clock.all = performance.now() + this.time
    this._names = null
    this._bounds = new Map()
    this._defined = null
    this.memo = new Map(); this.spills = new Map(); this.circular = false
    for (const s of this.book.sheets) for (const k in s.cells) { const { r, c } = unkey(k); this.get(s.name, r, c) }
    if (this.spills.size) {
      const spills = this.spills
      this.memo = new Map(); this.spills = spills
      for (const s of this.book.sheets) for (const k in s.cells) { const { r, c } = unkey(k); this.get(s.name, r, c) }
    }
    if (performance.now() > clock.all) this.time = 1000 // the next change must not wait that long again
    clock.all = Infinity
    this.dirty = false
  }
  value(name, r, c) { if (this.dirty) this.recalc(); const k = name + '!' + r + ',' + c; return this.memo.has(k) ? this.memo.get(k) : this.spills.get(k) ?? null }
}

// ---------- formats ----------
export const FORMATS = { general: 'General', number: 'Number', currency: 'Currency', accounting: 'Accounting', percent: 'Percent', date: 'Short date', longdate: 'Long date', time: 'Time', datetime: 'Date and time', scientific: 'Scientific', fraction: 'Fraction', text: 'Text' }
const general = n => {
  if (!Number.isFinite(n)) return '#NUM!'
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n)
  const a = Math.abs(n)
  if (a !== 0 && (a < 1e-9 || a >= 1e15)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E')
  return String(+n.toPrecision(10))
}
/** The text a cell shows for a value and its style. */
export function display(v, s = {}) {
  if (v == null) return ''
  if (isErr(v)) return v.error
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v !== 'number') return String(v)
  const dec = s.dec ?? 2
  const group = (x, d) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
  switch (s.fmt) {
    case 'number': return group(v, dec)
    case 'currency': return (v < 0 ? '-' : '') + (s.cur || '$') + group(Math.abs(v), dec)
    case 'accounting': return v < 0 ? `(${s.cur || '$'}${group(-v, dec)})` : `${s.cur || '$'}${group(v, dec)}`
    case 'percent': return (v * 100).toFixed(s.dec ?? 0) + '%'
    case 'scientific': return v.toExponential(dec).toUpperCase()
    case 'fraction': { const w = Math.trunc(v); const f = Math.abs(v - w); let best = [0, 1]; for (let d = 1; d <= 16; d++) { const n = Math.round(f * d); if (Math.abs(f - n / d) < Math.abs(f - best[0] / best[1])) best = [n, d] } return best[0] ? `${w || (v < 0 ? '-' : '')}${w ? ' ' : ''}${best[0]}/${best[1]}` : String(w) }
    case 'date': { const d = toDate(v); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}` }
    case 'longdate': return toDate(v).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
    case 'time': return toDate(v).toISOString().slice(11, 16)
    case 'datetime': { const d = toDate(v); return d.toISOString().slice(0, 16).replace('T', ' ') }
    case 'text': return general(v)
    default: return s.dec != null ? group(v, dec).replace(/,/g, '') : general(v)
  }
}

// ---------- structural edits ----------
const forEachFormula = (book, fn) => { for (const s of book.sheets) for (const k in s.cells) { const v = s.cells[k].v; if (typeof v === 'string' && v[0] === '=') s.cells[k].v = fn(v, s) } }
const moveCells = (sheet, map) => {
  const next = {}
  for (const k in sheet.cells) { const { r, c } = unkey(k); const to = map(r, c); if (to) next[key(to.r, to.c)] = sheet.cells[k] }
  sheet.cells = next
}
const moveMap = (obj, at, n, del) => { const out = {}; for (const k in obj) { const i = +k; if (del && i >= at && i < at + n) continue; out[i >= at ? i + (del ? -n : n) : i] = obj[k] } return out }

/**
 * Inserts (n > 0) or deletes (n < 0) rows or columns at `at` in one sheet. References in every sheet that point
 * at the moved area follow it; references to deleted cells become #REF!; ranges stretch or shrink.
 */
export function shiftAxis(book, sheet, axis, at, n) {
  const del = n < 0
  const count = Math.abs(n)
  const R = axis === 'row'
  moveCells(sheet, (r, c) => {
    const i = R ? r : c
    if (del && i >= at && i < at + count) return null
    const j = i >= at ? i + n : i
    return R ? { r: j, c } : { r, c: j }
  })
  if (R) sheet.rows = moveMap(sheet.rows, at, count, del); else sheet.cols = moveMap(sheet.cols, at, count, del)
  const fixRange = g => {
    const lo = R ? 'r1' : 'c1'
    const hi = R ? 'r2' : 'c2'
    const out = { ...g }
    if (del) {
      if (g[lo] >= at && g[hi] < at + count) return null
      if (g[lo] >= at + count) out[lo] -= count; else if (g[lo] >= at) out[lo] = at
      if (g[hi] >= at + count) out[hi] -= count; else if (g[hi] >= at) out[hi] = at - 1
    } else { if (g[lo] >= at) out[lo] += n; if (g[hi] >= at) out[hi] += n }
    return out
  }
  sheet.merges = sheet.merges.map(fixRange).filter(Boolean)
  // Rules, lists and charts whose whole range was deleted go with it, as in Excel.
  const fixItems = list => list.filter(item => { const g = parseRange(item.range); const f = g && fixRange(g); if (f) item.range = rangeOf(f); return !!f })
  sheet.cond = fixItems(sheet.cond)
  sheet.valid = fixItems(sheet.valid)
  sheet.charts = fixItems(sheet.charts)
  const fixPoint = p => {
    const i = R ? p.r : p.c
    if (del && i >= at && i < at + count) return null
    return i >= at ? { ...p, [R ? 'r' : 'c']: i + n } : p
  }
  for (const ch of sheet.charts) if (ch.at) ch.at = fixPoint(ch.at) || { ...ch.at, [R ? 'r' : 'c']: at }
  // A sparkline lives in its cell: it moves with the cell, dies with it, and its data range follows like a formula's.
  if (sheet.sparks) sheet.sparks = sheet.sparks.flatMap(sp => {
    const cell = parseAddr(sp.cell)
    const g = parseRange(sp.range)
    const pc = cell && fixPoint(cell)
    const pg = g && fixRange(g)
    return pc && pg ? [{ ...sp, cell: addr(pc.r, pc.c), range: rangeOf(pg) }] : []
  })
  if (sheet.filter) {
    const f = sheet.filter
    if (R) {
      const r = fixPoint({ r: f.r, c: 0 })
      sheet.filter = r ? { ...f, r: r.r } : null
    } else {
      const g = fixRange({ r1: f.r, r2: f.r, c1: f.c1, c2: f.c2 })
      sheet.filter = g ? { ...f, c1: g.c1, c2: g.c2, hide: moveMap(f.hide || {}, at, count, del) } : null
    }
  }
  forEachFormula(book, (f, owner) => rewrite(f, p => {
    if ((p.sheet ?? owner.name) !== sheet.name) return p
    const fld = R ? 'r' : 'c'
    if (p.kind === 'cell') {
      const i = p.a[fld]
      if (del && i >= at && i < at + count) return null
      return i >= at ? { ...p, a: { ...p.a, [fld]: i + n } } : p
    }
    if ((p.kind === 'cols' && R) || (p.kind === 'rows' && !R)) return p
    const g = fixRange({ r1: p.a.r ?? 0, r2: p.b.r ?? 0, c1: p.a.c ?? 0, c2: p.b.c ?? 0 })
    if (!g) return null
    return { ...p, a: { ...p.a, ...(R ? { r: g.r1 } : { c: g.c1 }) }, b: { ...p.b, ...(R ? { r: g.r2 } : { c: g.c2 }) } }
  }))
}
export const rangeOf = g => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : addr(g.r1, g.c1) + ':' + addr(g.r2, g.c2))

/** Renaming a sheet renames it inside every formula. */
export function renameSheet(book, sheet, name) {
  const old = sheet.name
  forEachFormula(book, (f, owner) => rewrite(f, p => (p.sheet === old ? { ...p, sheet: name } : p.sheet == null && owner.name === old ? p : p)))
  sheet.name = name
}

/** Sorts the rows of a range by one column (header row kept on top when `header`). */
export function sortRange(sheet, g, col, asc = true, header = false, calc) {
  const top = g.r1 + (header ? 1 : 0)
  const rows = []
  for (let r = top; r <= g.r2; r++) {
    const cells = []
    for (let c = g.c1; c <= g.c2; c++) cells.push(sheet.cells[key(r, c)])
    rows.push({ r, cells, v: calc ? calc.value(sheet.name, r, col) : literal(sheet.cells[key(r, col)]?.v) })
  }
  const rank = v => (v == null || v === '' ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
  rows.sort((a, b) => {
    const x = a.v
    const y = b.v
    if (rank(x) !== rank(y)) return rank(x) - rank(y) // blanks last either way
    const d = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : x < y ? -1 : x > y ? 1 : 0
    return asc ? d : -d
  })
  rows.forEach((row, i) => row.cells.forEach((cell, j) => {
    const k = key(top + i, g.c1 + j)
    if (!cell) delete sheet.cells[k]
    else sheet.cells[k] = { ...cell, v: typeof cell.v === 'string' && cell.v[0] === '=' ? shift(cell.v, top + i - row.r, 0) : cell.v }
  }))
}

// Lists that autofill continues (Mon -> Tue, January -> February, Q1 -> Q2).
const LISTS = [['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']]
/** The value at step `i` (0-based beyond the source) of a series learned from `src` (raw strings). */
export function series(src, i) {
  const vals = src.map(literal)
  const n = src.length
  if (vals.every(v => typeof v === 'number')) {
    if (n === 1) return src[0]
    const step = (vals[n - 1] - vals[0]) / (n - 1)
    return String(+(vals[n - 1] + step * (i + 1)).toPrecision(15))
  }
  const last = String(src[n - 1] ?? '')
  for (const list of LISTS) {
    const at = list.findIndex(x => x.toLowerCase() === last.toLowerCase())
    if (at >= 0 && src.every(s => list.some(x => x.toLowerCase() === String(s).toLowerCase()))) return list[(at + i + 1) % list.length]
  }
  const m = /^(.*?)(\d+)(\D*)$/.exec(last)
  if (m && typeof vals[n - 1] === 'string') {
    const first = /^(.*?)(\d+)(\D*)$/.exec(String(src[0]))
    const step = n > 1 && first && first[1] === m[1] ? (+m[2] - +first[2]) / (n - 1) : 1
    return m[1] + String(+m[2] + step * (i + 1)).padStart(m[2].length, '0') + m[3]
  }
  return src[(n + i) % n] // text repeats
}

/** Fills `to` from the source range `from` (which sits at one edge of it), like dragging the fill handle. */
export function autofill(sheet, from, to) {
  const down = to.r2 > from.r2 || to.r1 < from.r1
  const back = to.r1 < from.r1 || to.c1 < from.c1
  const lines = down ? [from.c1, from.c2] : [from.r1, from.r2]
  for (let line = lines[0]; line <= lines[1]; line++) {
    const srcCells = []
    const len = down ? from.r2 - from.r1 + 1 : from.c2 - from.c1 + 1
    for (let i = 0; i < len; i++) srcCells.push(down ? { r: from.r1 + i, c: line } : { r: line, c: from.c1 + i })
    const ordered = back ? [...srcCells].reverse() : srcCells
    const targets = []
    if (down) { if (back) for (let r = from.r1 - 1; r >= to.r1; r--) targets.push({ r, c: line }); else for (let r = from.r2 + 1; r <= to.r2; r++) targets.push({ r, c: line }) } else if (back) for (let c = from.c1 - 1; c >= to.c1; c--) targets.push({ r: line, c }); else for (let c = from.c2 + 1; c <= to.c2; c++) targets.push({ r: line, c })
    const raws = ordered.map(p => sheet.cells[key(p.r, p.c)]?.v ?? '')
    const formulas = raws.some(v => typeof v === 'string' && v[0] === '=')
    targets.forEach((t, i) => {
      const src = ordered[i % ordered.length]
      const cell = sheet.cells[key(src.r, src.c)]
      let v
      if (formulas) v = typeof cell?.v === 'string' && cell.v[0] === '=' ? shift(cell.v, t.r - src.r, t.c - src.c) : cell?.v ?? ''
      else {
        const natural = srcCells.map(p => sheet.cells[key(p.r, p.c)]?.v ?? '')
        const vals = natural.map(literal)
        const len = natural.length
        if (vals.every(x => typeof x === 'number')) {
          if (len > 1) {
            const step = (vals[len - 1] - vals[0]) / (len - 1)
            v = String(+(back ? vals[0] - step * (i + 1) : vals[len - 1] + step * (i + 1)).toPrecision(15))
          } else v = cell?.s?.fmt && /date/.test(cell.s.fmt) ? String(vals[0] + (back ? -(i + 1) : i + 1)) : natural[0]
        } else v = back ? natural[(len - 1 - (i % len) + len) % len] : series(natural, i)
      }
      const k = key(t.r, t.c)
      if (v === '' && !cell?.s) delete sheet.cells[k]
      else sheet.cells[k] = { ...(cell?.s ? { s: { ...cell.s } } : {}), v }
    })
  }
}

/** Removes repeated rows in a range (first one kept); returns how many were removed. */
export function removeDuplicates(sheet, g, header = true) {
  const seen = new Set()
  const keep = []
  let removed = 0
  for (let r = g.r1; r <= g.r2; r++) {
    const row = []
    for (let c = g.c1; c <= g.c2; c++) row.push(sheet.cells[key(r, c)])
    const sig = row.map(x => String(x?.v ?? '').trim().toLowerCase()).join('\u0001')
    if (r === g.r1 && header) { keep.push(row); continue }
    if (seen.has(sig)) { removed++; continue }
    seen.add(sig)
    keep.push(row)
  }
  for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
    const cell = keep[r - g.r1]?.[c - g.c1]
    if (cell) sheet.cells[key(r, c)] = cell; else delete sheet.cells[key(r, c)]
  }
  return removed
}

/** Every cell whose raw text or shown value matches: [{ r, c }]. */
export function findAll(sheet, calc, query, { matchCase = false, whole = false, formulas = false } = {}) {
  if (!query) return []
  const q = matchCase ? query : query.toLowerCase()
  const out = []
  for (const k in sheet.cells) {
    const { r, c } = unkey(k)
    let t = formulas ? String(sheet.cells[k].v ?? '') : display(calc.value(sheet.name, r, c), sheet.cells[k].s)
    if (!matchCase) t = t.toLowerCase()
    if (whole ? t === q : t.includes(q)) out.push({ r, c })
  }
  return out.sort((a, b) => a.r - b.r || a.c - b.c)
}
export function replaceAll(sheet, query, replacement, { matchCase = false } = {}) {
  if (!query) return 0
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi')
  let n = 0
  for (const k in sheet.cells) {
    const v = sheet.cells[k].v
    if (typeof v === 'string' && re.test(v)) { re.lastIndex = 0; sheet.cells[k].v = v.replace(re, replacement); n++ }
    re.lastIndex = 0
  }
  return n
}

/**
 * A summary sheet like a basic pivot table: one row per distinct value of `by`, with SUMIF/COUNTIF/AVERAGEIF
 * formulas over `value`, so it stays live when the data changes.
 */
export const AGGS = { sum: ['Sum', 'SUMIFS'], count: ['Count', 'COUNTIFS'], average: ['Average', 'AVERAGEIFS'], max: ['Max', 'MAXIFS'], min: ['Min', 'MINIFS'] }
export function pivot(book, sheet, g, by, value, agg = 'sum', calc, colsBy = null) {
  const quote = n => (/^[A-Za-z_][\w.]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`)
  const distinct = c => { const out = []; for (let r = g.r1 + 1; r <= g.r2; r++) { const v = calc.value(sheet.name, r, c); if (!isBlank(v) && !out.some(l => l === v)) out.push(v) } return out.sort((x, y) => (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }))) }
  const rows = distinct(by)
  const cols = colsBy == null ? [] : distinct(colsBy)
  const out = newSheet(uniqueName(book, 'Summary'))
  const col = c => `${quote(sheet.name)}!$${colName(c)}$${g.r1 + 2}:$${colName(c)}$${g.r2 + 1}`
  const head = calc.value(sheet.name, g.r1, by)
  const vhead = calc.value(sheet.name, g.r1, value)
  const [aggName, FN] = AGGS[agg] || AGGS.sum
  const call = crits => (agg === 'count' ? `=COUNTIFS(${crits.join(',')})` : `=${FN}(${col(value)},${crits.join(',')})`)
  const H = { b: true, fill: '#e8eefc' }
  const text = v => (typeof v === 'number' ? String(v) : "'" + v)
  out.cells[key(0, 0)] = { v: String(head ?? 'Group'), s: H }
  const width = cols.length ? cols.length + 1 : 1
  if (cols.length) { cols.forEach((c, j) => (out.cells[key(0, j + 1)] = { v: text(c), s: H })); out.cells[key(0, width)] = { v: 'Grand total', s: H } } else out.cells[key(0, 1)] = { v: `${aggName} of ${vhead ?? 'value'}`, s: H }
  rows.forEach((l, i) => {
    const r = i + 1
    out.cells[key(r, 0)] = { v: text(l) }
    const rc = `${col(by)},$A${r + 1}`
    if (cols.length) {
      cols.forEach((_, j) => (out.cells[key(r, j + 1)] = { v: call([rc, `${col(colsBy)},${colName(j + 1)}$1`]) }))
      out.cells[key(r, width)] = { v: call([rc]), s: { b: true } }
    } else out.cells[key(r, 1)] = { v: call([rc]) }
  })
  const last = rows.length + 1
  out.cells[key(last, 0)] = { v: 'Grand total', s: { b: true } }
  const all = agg === 'count' ? `=COUNTA(${col(by)})` : `=${{ sum: 'SUM', average: 'AVERAGE', max: 'MAX', min: 'MIN' }[agg] || 'SUM'}(${col(value)})`
  if (cols.length) cols.forEach((_, j) => (out.cells[key(last, j + 1)] = { v: call([`${col(colsBy)},${colName(j + 1)}$1`]), s: { b: true } }))
  out.cells[key(last, width)] = { v: all, s: { b: true } }
  out.cols = { 0: 160 }
  for (let j = 1; j <= width; j++) out.cols[j] = 120
  out.freeze = { r: 1, c: 1 }
  book.sheets.push(out)
  return out
}

/** Goal seek: the value of `input` that makes `target` equal `goal` (secant, then bisection if it diverges). */
export function goalSeek(book, sheet, target, input, goal, calc) {
  const t = target
  const k = key(input.r, input.c)
  const original = sheet.cells[k] ? { ...sheet.cells[k] } : null
  const f = x => { sheet.cells[k] = { ...(original || {}), v: String(x) }; calc.invalidate(); const y = calc.value(sheet.name, t.r, t.c); return typeof y === 'number' ? y - goal : NaN }
  let x0 = Number(literal(original?.v)) || 0
  let x1 = x0 ? x0 * 1.1 : 1
  let f0 = f(x0)
  let f1 = f(x1)
  let found = null
  for (let i = 0; i < 100 && Number.isFinite(f0) && Number.isFinite(f1); i++) {
    if (Math.abs(f1) < 1e-9) { found = x1; break }
    if (f1 === f0) break
    const x2 = x1 - (f1 * (x1 - x0)) / (f1 - f0)
    x0 = x1; f0 = f1; x1 = x2; f1 = f(x2)
  }
  if (found == null && Number.isFinite(f1) && Math.abs(f1) < 1e-6) found = x1
  if (original) sheet.cells[k] = original; else delete sheet.cells[k]
  calc.invalidate()
  return found == null ? null : +found.toPrecision(12)
}

/**
 * What-if data table. One variable: the first column of `g` (below the top row) holds inputs, the top row (right
 * of the corner) holds formulas; results fill the body. Two variables: the corner holds one formula, the top row
 * feeds `rowInput` and the first column feeds `colInput`. Results are written as values.
 */
export function dataTable(sheet, g, rowInput, colInput, calc) {
  const set = (p, v) => { sheet.cells[key(p.r, p.c)] = { ...(sheet.cells[key(p.r, p.c)] || {}), v: String(v) } }
  const saved = [rowInput, colInput].filter(Boolean).map(p => [p, sheet.cells[key(p.r, p.c)] ? { ...sheet.cells[key(p.r, p.c)] } : null])
  const results = []
  for (let r = g.r1 + 1; r <= g.r2; r++) for (let c = g.c1 + 1; c <= g.c2; c++) {
    if (rowInput && colInput) { set(rowInput, calc.value(sheet.name, g.r1, c)); set(colInput, calc.value(sheet.name, r, g.c1)) } else { const p = colInput || rowInput; set(p, colInput ? calc.value(sheet.name, r, g.c1) : calc.value(sheet.name, g.r1, c)) }
    calc.invalidate()
    const formulaAt = rowInput && colInput ? { r: g.r1, c: g.c1 } : colInput ? { r: g.r1, c } : { r, c: g.c1 }
    results.push([r, c, calc.value(sheet.name, formulaAt.r, formulaAt.c)])
  }
  for (const [p, cell] of saved) { if (cell) sheet.cells[key(p.r, p.c)] = cell; else delete sheet.cells[key(p.r, p.c)] }
  calc.invalidate()
  for (const [r, c, v] of results) sheet.cells[key(r, c)] = { ...(sheet.cells[key(r, c)] || {}), v: isErr(v) ? v.error : String(v ?? '') }
  return results.length
}
export const uniqueName = (book, base) => { let n = 1; let name = base; while (book.sheets.some(s => s.name === name)) name = base + ' ' + ++n; return name }

/** The block of filled cells around (r, c), like Ctrl+A or Excel's current region. */
export function region(sheet, r, c) {
  const filled = (rr, cc) => !isBlank(sheet.cells[key(rr, cc)]?.v)
  let g = { r1: r, c1: c, r2: r, c2: c }
  for (let grew = true; grew;) {
    grew = false
    const tryGrow = (k, d, test) => { if (test()) { g[k] += d; grew = true } }
    tryGrow('r1', -1, () => g.r1 > 0 && [...Array(g.c2 - g.c1 + 3)].some((_, i) => filled(g.r1 - 1, Math.max(0, g.c1 - 1 + i))))
    tryGrow('r2', 1, () => [...Array(g.c2 - g.c1 + 3)].some((_, i) => filled(g.r2 + 1, Math.max(0, g.c1 - 1 + i))))
    tryGrow('c1', -1, () => g.c1 > 0 && [...Array(g.r2 - g.r1 + 3)].some((_, i) => filled(Math.max(0, g.r1 - 1 + i), g.c1 - 1)))
    tryGrow('c2', 1, () => [...Array(g.r2 - g.r1 + 3)].some((_, i) => filled(Math.max(0, g.r1 - 1 + i), g.c2 + 1)))
    if (g.r2 - g.r1 > 20000 || g.c2 - g.c1 > 500) break
  }
  return g
}

/** Conditional formatting: the extra style a rule gives a value, or null. */
export function condStyle(rules, r, c, v, calc, sheet) {
  let out = null
  for (const rule of rules) {
    const g = parseRange(rule.range)
    if (!g || r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue
    const n = typeof v === 'number' ? v : null
    const a = literal(rule.a)
    const b = literal(rule.b)
    let hit = false
    switch (rule.op) {
      case '>': hit = n != null && n > a; break
      case '<': hit = n != null && n < a; break
      case '>=': hit = n != null && n >= a; break
      case '<=': hit = n != null && n <= a; break
      case '=': hit = v === a || String(v).toLowerCase() === String(a).toLowerCase(); break
      case '<>': hit = !(v === a || String(v).toLowerCase() === String(a).toLowerCase()); break
      case 'between': hit = n != null && n >= Math.min(a, b) && n <= Math.max(a, b); break
      case 'contains': hit = String(v ?? '').toLowerCase().includes(String(rule.a).toLowerCase()); break
      case 'blank': hit = isBlank(v); break
      case 'error': hit = isErr(v); break
      case 'duplicate': { let k = 0; for (let rr = g.r1; rr <= g.r2; rr++) for (let cc = g.c1; cc <= g.c2; cc++) if (calc.value(sheet.name, rr, cc) === v && !isBlank(v)) k++; hit = k > 1; break }
      case 'scale': case 'bar': {
        if (n == null) break
        let lo = Infinity
        let hi = -Infinity
        for (let rr = g.r1; rr <= g.r2; rr++) for (let cc = g.c1; cc <= g.c2; cc++) { const x = calc.value(sheet.name, rr, cc); if (typeof x === 'number') { lo = Math.min(lo, x); hi = Math.max(hi, x) } }
        const t = hi > lo ? (n - lo) / (hi - lo) : 1
        out = { ...out, ...(rule.op === 'scale' ? { fill: `hsl(${Math.round(t * 120)} 70% 82%)` } : { bar: t }) }
        continue
      }
    }
    if (hit) out = { ...out, ...(rule.fill ? { fill: rule.fill } : {}), ...(rule.color ? { color: rule.color } : {}), ...(rule.bold ? { b: true } : {}) }
  }
  return out
}

/** Values of a range for charts: { labels, series: [{ name, values }] } (first column labels, first row names). */
export function chartData(calc, sheet, g) {
  const v = (r, c) => calc.value(sheet.name, r, c)
  const headerRow = typeof v(g.r1, g.c2) !== 'number'
  const labelCol = g.c2 > g.c1 && typeof v(g.r1 + (headerRow ? 1 : 0), g.c1) !== 'number'
  const labels = []
  const series = []
  for (let c = g.c1 + (labelCol ? 1 : 0); c <= g.c2; c++) series.push({ name: headerRow ? display(v(g.r1, c)) : 'Series ' + (series.length + 1), values: [] })
  for (let r = g.r1 + (headerRow ? 1 : 0); r <= g.r2; r++) {
    labels.push(labelCol ? display(v(r, g.c1)) : String(labels.length + 1))
    series.forEach((s, i) => { const x = v(r, g.c1 + (labelCol ? 1 : 0) + i); s.values.push(typeof x === 'number' ? x : 0) })
  }
  return { labels, series }
}

/** A sheet as CSV, up to its last cell with something in it; null when that is too much. Text that another program would run
 * as a formula (it starts with = + - @) gets an apostrophe in front; numbers stay as they are. */
export function toCsv(calc, sheet, hidden = new Set()) {
  let rows = 0, cols = 0
  const count = k => { const { r, c } = unkey(k); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) }
  for (const k in sheet.cells) if (!isBlank(sheet.cells[k].v)) count(k)
  calc.value(sheet.name, 0, 0) // calculated by now, with what formulas put into the cells beside them
  for (const [k, v] of calc.spills) if (!isBlank(v) && k.startsWith(sheet.name + '!')) count(k.slice(sheet.name.length + 1))
  if (rows * cols > 5_000_000) return null
  const lines = []
  for (let r = 0; r < rows; r++) {
    if (hidden.has(r)) continue
    const line = []
    for (let c = 0; c < cols; c++) {
      const v = calc.value(sheet.name, r, c)
      const shown = display(v, sheet.cells[key(r, c)]?.s)
      const t = typeof v === 'string' && /^\s*[=+\-@]/.test(shown) ? "'" + shown : shown
      line.push(/[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t)
    }
    lines.push(line.join(','))
  }
  return lines.join('\r\n')
}

/** CSV or TSV text to rows of cells (RFC 4180 quotes). */
export function parseTable(text) {
  const sep = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ','
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && !cell) quoted = true
    else if (c === sep) { row.push(cell); cell = '' } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(x => x.trim()))
}

export { ERR, Err, isErr, toSerial, addr, parseRange, colName, shift }
