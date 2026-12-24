// The workbook: sheets of cells, the calculation (memoised, dependency-driven, circular references caught), number
// formats, and the structural edits Excel does (insert/delete rows and columns with formula references kept right,
// sort, autofill series, find/replace, remove duplicates, pivot summaries). No DOM here.
import { parse, evaluate, rewrite, shift, isErr, ERR, Err, addr, parseRange, parseAddr, toSerial, colName, isBlank } from './office-formula.js'
import { format, general, codeOf } from './office-format.js'

export const MAX_ROWS = 1_048_576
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
  if (/^[-+]?(\d+(\.\d*)?|\.\d+)e[-+]?\d+$/i.test(t) && Number.isFinite(Number(t))) return Number(t)
  if (t[0] === '#' && ERR[t]) return ERR[t]
  if (/^true$/i.test(t)) return true
  if (/^false$/i.test(t)) return false
  return raw
}

/** Thrown to unwind when formulas lean on each other too deeply; the cell it names is worked out first. */
class Deep { constructor(sheet, r, c) { this.at = [sheet, r, c] } }
const DEPTH = 150
const VOLATILE = /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY|INDIRECT|OFFSET|CELL|SUBTOTAL|AGGREGATE)\s*\(/i
// Functions that give one value whatever ranges they read; anything else that reads a range may spill.
const ONE_VALUE = new Set('SUM AVERAGE COUNT COUNTA COUNTBLANK MIN MAX PRODUCT SUMPRODUCT SUMSQ AND OR XOR MEDIAN MODE STDEV STDEV.S STDEV.P STDEVP VAR VAR.S VAR.P VARP CONCAT TEXTJOIN SUBTOTAL AGGREGATE ROWS COLUMNS NPV IRR XNPV XIRR CORREL SLOPE INTERCEPT GEOMEAN PERCENTILE QUARTILE'.split(' '))
// The arguments of lookups that are read as tables: only the others can make the answer an array.
const TABLES = { VLOOKUP: [1], HLOOKUP: [1], MATCH: [1], XMATCH: [1], SUMIF: [0, 2], COUNTIF: [0], AVERAGEIF: [0, 2], RANK: [1], LARGE: [0], SMALL: [0] }
// Without one of these in its text a formula has no array to spill, so it need not be read to know.
const MAKES_ARRAY = /[:[{#]|\b(SEQUENCE|RANDARRAY|MUNIT|MAKEARRAY|TEXTSPLIT|EXPAND|OFFSET|INDIRECT|LET|LAMBDA|MAP|REGEXEXTRACT)\(/i
const maySpill = (n, named = true) => {
  const go = x => maySpill(x, named)
  switch (n.t) {
    case 'name': return named
    case 'num': case 'str': case 'bool': case 'err': case 'blank': return false
    case 'ref': return n.kind !== 'cell'
    case 'neg': case 'pct': return go(n.a)
    case 'bin': return go(n.a) || go(n.b)
    case 'fn': if (ONE_VALUE.has(n.name)) return false
      if (/IFS$/.test(n.name) && n.name !== 'IFS') return n.args.some((a, i) => i % 2 === (n.name === 'COUNTIFS' ? 1 : 0) && i > 0 && go(a))
      if (TABLES[n.name]) return n.args.some((a, i) => !TABLES[n.name].includes(i) && go(a))
      return !n.args.length ? false : n.args.some(go) || /^(SEQUENCE|RANDARRAY|MUNIT|MAKEARRAY|TEXTSPLIT|EXPAND|OFFSET|INDIRECT|LAMBDA|LET|MAP|REGEXEXTRACT|ANCHORARRAY)$/.test(n.name)
    default: return true
  }
}

const PER_CELL_ARGS = /^(IF|IFS|IFERROR|IFNA|SWITCH|ROUND|ROUNDUP|ROUNDDOWN|INT|ABS|MOD|POWER|SQRT|EXP|LN|NOT|ISBLANK|ISNUMBER|ISTEXT|ISERROR|ISNA|LEFT|RIGHT|MID|LEN|UPPER|LOWER|TRIM|SUBSTITUTE|FIND|SEARCH|EXACT|VALUE|TEXT|DATE|YEAR|MONTH|DAY|HOUR|WEEKDAY|N)$/
const DYNAMIC = /^(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TRANSPOSE|VSTACK|HSTACK|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|TOCOL|TOROW|WRAPROWS|WRAPCOLS|EXPAND|TEXTSPLIT|MMULT|MINVERSE|MUNIT|FREQUENCY|TREND|GROWTH|LINEST|MAP|SCAN|BYROW|BYCOL|MAKEARRAY|REDUCE|LET)$/
/** Whether a formula works through a range cell by cell, which files must mark or Excel reads only one cell of it. */
export function needsArray(n, native = false) {
  if (!n || typeof n !== 'object') return false
  if (n.t === 'ref') return false
  if (n.t === 'bin' || n.t === 'neg' || n.t === 'pct') return (!native && maySpill(n, false)) || needsArray(n.a, native) || needsArray(n.b, native)
  if (n.t !== 'fn') return false
  if (DYNAMIC.test(n.name) || (PER_CELL_ARGS.test(n.name) && n.args.some(a => maySpill(a, false)))) return true
  return n.args.some(a => needsArray(a, native || n.name === 'SUMPRODUCT'))
}

/**
 * Calculation for a whole workbook. A formula is worked out when someone asks for its value and kept until a cell it
 * reads changes: touch() drops only what depends on the edited cells, invalidate() drops everything.
 */
export class Calc {
  constructor(book) { this.book = book; this.asts = new Map(); this.invalidate() }
  sheet(name) { let s = this._sheets.get(name); if (!s || s.name !== name) { this._sheets = new Map(this.book.sheets.map(x => [x.name, x])); s = this._sheets.get(name) } return s }
  invalidate() {
    this._sheets = new Map(this.book.sheets.map(x => [x.name, x]))
    this.memo = new Map(); this.spills = new Map(); this.arrays = new Map(); this.visiting = new Set(); this.ranges = new Map(); this.rangeCells = 0; this.sizes = new Map(); this.hides = new Map()
    this._defined = null; this._names = null; this.graph = null; this.dirty = true; this.depth = 0; this.version = (this.version || 0) + 1
  }
  ast(src) {
    let a = this.asts.get(src)
    if (a === undefined) {
      try { a = parse(src) } catch (e) { a = { t: 'err', v: isErr(e) ? e : ERR['#VALUE!'] } }
      if (this.asts.size > 200_000) this.asts.clear()
      this.asts.set(src, a)
    }
    return a
  }
  /** How far the filled cells reach: { rows, cols }. */
  bounds(name) {
    let b = this.sizes.get(name)
    if (b) return b
    const s = this.sheet(name)
    b = { rows: 0, cols: 0 }
    for (const k in s?.cells || {}) { const i = k.indexOf(','); const r = +k.slice(0, i); const c = +k.slice(i + 1); if (r >= b.rows) b.rows = r + 1; if (c >= b.cols) b.cols = c + 1 }
    this.sizes.set(name, b)
    return b
  }
  /** What a formula in this place can read and ask about. */
  ctx(name, r, c) {
    return { sheet: name, here: { r, c }, sheets: this.names(), names: this.defined(), get: (sn, rr, cc) => this.get(sn, rr, cc), range: (sn, g, whole) => this.range(sn, g, whole), bounds: sn => this.bounds(sn),
      formula: (sn, rr, cc) => { const v = this.sheet(sn)?.cells[key(rr, cc)]?.v; return isFormula(v) ? v : null }, hidden: (sn, rr, byHand) => this.hidden(sn, rr, byHand), spill: (sn, rr, cc) => this.arrays.get(sn + '!' + key(rr, cc)),
      sheetIndex: sn => this.book.sheets.findIndex(s => s.name === sn) + 1, table: n => tableArea(this.book, n, name, r, c), nameNode: n => { const d = Object.entries(this.book.names || {}).find(([k]) => k.toUpperCase() === n.toUpperCase()); return d ? this.ast(String(d[1]).replace(/^=/, '')) : null } }
  }
  memoOf(name) { let m = this.memo.get(name); if (!m) this.memo.set(name, m = new Map()); return m }
  /** The value of a cell; formulas are evaluated once until something they read changes. */
  get(name, r, c) {
    const s = this.sheet(name)
    if (!s) return ERR['#REF!']
    const k = key(r, c)
    const m = this.memoOf(name)
    if (m.has(k)) return m.get(k)
    const cell = s.cells[k]
    const raw = cell?.v
    if (raw == null || raw === '') return this.spills.size ? this.spills.get(name + '!' + k) ?? null : null
    if (!isFormula(raw)) { const v = literal(raw); m.set(k, v); return v }
    // A formula this app cannot work out (links to other files, unknown functions) keeps the value its file came with.
    if (cell.cv && cell.cv.f === raw) { m.set(k, cell.cv.v); return cell.cv.v }
    const id = name + '!' + k
    if (this.visiting.has(id)) return ERR['#CIRCULAR!']
    if (this.depth >= DEPTH) throw new Deep(name, r, c)
    this.visiting.add(id)
    this.depth++
    let v
    try { v = evaluate(this.ast(raw.slice(1)), this.ctx(name, r, c)) } finally { this.visiting.delete(id); this.depth-- }
    if (Array.isArray(v)) {
      // Dynamic arrays spill into the empty cells below and to the right, as in Excel 365.
      const rows = v
      const blocked = rows.some((row, i) => row.some((_, j) => (i || j) && !isBlank(s.cells[key(r + i, c + j)]?.v)))
      if (blocked) v = ERR['#SPILL!']
      else {
        if (rows.length > 1 || rows[0]?.length > 1) { this.arrays.set(id, rows); rows.forEach((row, i) => row.forEach((x, j) => { if (i || j) this.spills.set(name + '!' + key(r + i, c + j), x ?? 0) })) }
        v = rows[0]?.[0] ?? 0
      }
    }
    // A reference to an empty cell reads as 0; a function that found nothing to say is 0 too.
    if (v == null) v = 0
    if (v?.lambda) v = ERR['#CALC!']
    // A reference that ended in a circle marks every cell on the loop.
    if (isErr(v) && v.error === '#CIRCULAR!') this.circular = true
    m.set(k, v)
    return v
  }
  /** Runs `fn`, working out deeply nested formulas from the bottom up so that long chains never run out of stack. */
  run(fn) {
    if (this.depth) return fn()
    const todo = []
    for (;;) {
      try {
        if (!todo.length) return fn()
        this.get(...todo.at(-1))
        todo.pop()
      } catch (e) {
        this.depth = 0
        this.visiting.clear()
        if (!(e instanceof Deep)) throw e
        // Asking again for a cell that is already waiting means a circle longer than the depth.
        if (todo.some(t => t[0] === e.at[0] && t[1] === e.at[1] && t[2] === e.at[2])) { this.circular = true; for (const [n, r, c] of todo) this.memoOf(n).set(key(r, c), ERR['#CIRCULAR!']); todo.length = 0 } else todo.push(e.at)
      }
    }
  }
  range(name, { r1, c1, r2, c2 }, whole = true) {
    const s = this.sheet(name)
    if (!s) throw ERR['#REF!']
    const b = this.bounds(name)
    if (whole || (r2 - r1 + 1) * (c2 - c1 + 1) > 2_000_000) {
      r2 = Math.min(r2, Math.max(b.rows - 1, r1))
      c2 = Math.min(c2, Math.max(b.cols - 1, c1))
    }
    const size = (r2 - r1 + 1) * (c2 - c1 + 1)
    if (size > 2_000_000) throw ERR['#NUM!']
    const id = size > 60 ? `${name}!${r1},${c1},${r2},${c2}` : null
    if (id && this.ranges.has(id)) return this.ranges.get(id).out
    const out = []
    const empty = Array(c2 - c1 + 1).fill(null)
    const spilled = this.spills.size > 0
    for (let r = r1; r <= r2; r++) { if (r >= b.rows && !spilled) { out.push(empty); continue } const row = []; for (let c = c1; c <= c2; c++) row.push(this.get(name, r, c)); out.push(row) }
    if (id) {
      if (this.rangeCells > 2_000_000) { this.ranges.clear(); this.rangeCells = 0 }
      // Not kept while a circle is being unwound: its cells are not final yet.
      if (!this.circular) { this.ranges.set(id, { name, r1, c1, r2, c2, out }); this.rangeCells += size }
    }
    return out
  }
  /** Whether a filter (or, with `byHand`, a person) hid this row. */
  hidden(name, r, byHand) {
    const s = this.sheet(name)
    if (byHand && s?.rows[r] === 0) return true
    let set = this.hides.get(name)
    if (!set) { this.hides.set(name, set = new Set()); for (const x of filteredRows(s, this)) set.add(x) }
    return set.has(r)
  }
  names() { return (this._names ??= new Set(this.book.sheets.map(s => s.name))) }
  /** Defined names (Formulas → Name manager): NAME -> value, evaluated on first use in each recalculation. */
  defined() {
    if (this._defined) return this._defined
    const defs = Object.fromEntries(Object.entries(this.book.names || {}).map(([k, v]) => [k.toUpperCase(), v]))
    const cache = this._nameValues = new Map()
    const value = k => {
      if (!cache.has(k)) {
        cache.set(k, ERR['#CIRCULAR!'])
        try { cache.set(k, evaluate(this.ast(String(defs[k]).replace(/^=/, '')), this.ctx(this.book.sheets[0]?.name, 0, 0))) } catch (e) { cache.delete(k); throw e }
      }
      return cache.get(k)
    }
    this._defined = new Proxy({}, { has: (_, k) => k in defs, get: (_, k) => (k in defs ? value(k) : undefined), ownKeys: () => Object.keys(defs), getOwnPropertyDescriptor: (_, k) => (k in defs ? { enumerable: true, configurable: true, value: value(k) } : undefined) })
    return this._defined
  }
  /** Works out the formulas that may fill other cells; the rest wait until they are asked for. */
  recalc() {
    this.dirty = false
    this.circular = false
    this.arrayCells = new Map() // formulas that may spill: "Sheet!r,c" -> [sheet, r, c]
    for (const s of this.book.sheets) for (const k in s.cells) { const v = s.cells[k].v; if (isFormula(v) && this.spillsAt(v)) { const { r, c } = unkey(k); this.arrayCells.set(s.name + '!' + k, [s.name, r, c]) } }
    this.settle([...this.arrayCells.values()])
  }
  spillsAt(v) {
    if (!this.book.names && !MAKES_ARRAY.test(v)) return false
    const a = this.ast(v.slice(1)); return (a.spill ??= maySpill(a))
  }
  /** Evaluates array formulas, a second time when some spilled, so that those reading spilled cells see them. */
  settle(list) {
    for (const p of list) this.run(() => this.get(...p))
    if (!this.spills.size || !list.length) return
    for (let pass = 0; pass < 3; pass++) {
      const before = this.spills.size
      this.memo = new Map([...this.memo].map(([n, m]) => [n, new Map([...m].filter(([k]) => !isFormula(this.sheet(n)?.cells[k]?.v)))]))
      this.ranges.clear(); this.rangeCells = 0; this._defined = null
      for (const p of this.arrayCells.values()) this.run(() => this.get(...p))
      if (this.spills.size === before) break
    }
  }
  // ---------- which formulas read which cells ----------
  /** The places a formula reads: single cells as "Sheet!r,c", areas as { sheet, r1, c1, r2, c2 }. */
  reads(ast, name, r, c, out = { cells: [], areas: [] }, seen = new Set()) {
    const walk = n => {
      if (!n || typeof n !== 'object') return
      if (n.t === 'ref') {
        const sheet = n.sheet ?? name
        if (n.kind === 'cell') out.cells.push(sheet + '!' + key(n.a.r, n.a.c))
        else out.areas.push({ sheet, r1: n.kind === 'cols' ? 0 : Math.min(n.a.r, n.b.r), r2: n.kind === 'cols' ? Infinity : Math.max(n.a.r, n.b.r), c1: n.kind === 'rows' ? 0 : Math.min(n.a.c, n.b.c), c2: n.kind === 'rows' ? Infinity : Math.max(n.a.c, n.b.c) })
      } else if (n.t === 'struct') { try { out.areas.push(tableArea(this.book, n, name, r, c)) } catch { /* unknown table: #REF!, nothing to follow */ } }
      else if (n.t === 'name' && !seen.has(n.v)) { seen.add(n.v); const def = this.ctx(name, r, c).nameNode(n.v); if (def) this.reads(def, this.book.sheets[0]?.name, 0, 0, out, seen) }
      else if (n.t === 'span') { walk(n.a); walk(n.b); const a = n.a.t === 'ref' ? n.a : null; if (a) out.areas.push({ sheet: a.sheet ?? name, r1: 0, r2: Infinity, c1: 0, c2: Infinity }) }
      else { if (n.a) walk(n.a); if (n.b) walk(n.b); n.args?.forEach(walk); n.list?.forEach(walk) }
    }
    walk(ast)
    return out
  }
  link(name, k, on) {
    const g = this.graph
    const id = name + '!' + k
    const old = g.from.get(id)
    if (old) { for (const x of old.cells) g.cells.get(x)?.delete(id); for (const a of old.areas) a.ids.delete(id); g.from.delete(id); g.volatile.delete(id) }
    if (!on) return
    const v = this.sheet(name)?.cells[k]?.v
    if (!isFormula(v)) return
    const { r, c } = unkey(k)
    const reads = this.reads(this.ast(v.slice(1)), name, r, c)
    g.from.set(id, reads)
    for (const x of reads.cells) { let set = g.cells.get(x); if (!set) g.cells.set(x, set = new Set()); set.add(id) }
    // Formulas that read the same area share one entry; entries are found through the columns they cover.
    reads.areas = reads.areas.map(a => {
      const at = `${a.sheet}!${a.r1},${a.c1},${a.r2},${a.c2}`
      let one = g.rects.get(at)
      if (!one) {
        g.rects.set(at, one = { ...a, ids: new Set() })
        const cols = a.c2 - a.c1 < 64 ? Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => a.c1 + i) : ['*']
        for (const c of cols) { const list = g.areas.get(a.sheet + '!' + c); if (list) list.push(one); else g.areas.set(a.sheet + '!' + c, [one]) }
      }
      one.ids.add(id)
      return one
    })
    if (VOLATILE.test(v)) g.volatile.add(id)
  }
  links() {
    if (this.graph) return this.graph
    this.graph = { from: new Map(), cells: new Map(), areas: new Map(), rects: new Map(), volatile: new Set() }
    for (const s of this.book.sheets) for (const k in s.cells) if (isFormula(s.cells[k].v)) this.link(s.name, k, true)
    return this.graph
  }
  /** Every formula that depends on these cells ("Sheet!r,c"), directly or through others; null when following them would
   * take longer than starting over. */
  dependents(ids) {
    const g = this.links()
    const seen = new Set()
    const queue = [...ids]
    const fired = new Set()
    let work = 0
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]
      const cut = id.lastIndexOf('!')
      const comma = id.indexOf(',', cut)
      const r = +id.slice(cut + 1, comma)
      const c = +id.slice(comma + 1)
      const add = x => { if (!seen.has(x)) { seen.add(x); queue.push(x) } }
      g.cells.get(id)?.forEach(add)
      const sheet = id.slice(0, cut)
      for (const list of [g.areas.get(sheet + '!' + c), g.areas.get(sheet + '!*')]) if (list) {
        work += list.length
        for (const a of list) if (!fired.has(a) && r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2) { fired.add(a); a.ids.forEach(add) }
      }
      if (work > 3_000_000 || seen.size > 40_000) return null
      // What a formula spilled is read as cells too.
      const arr = this.arrays.get(id)
      if (arr) for (let y = 0; y < arr.length; y++) for (let x = 0; x < arr[0].length; x++) if (x || y) { const sid = id.slice(0, cut + 1) + key(r + y, c + x); if (!seen.has(sid)) { seen.add(sid); queue.push(sid) } }
    }
    return seen
  }
  /** After edits to some cells of one sheet: forgets those cells and all that depends on them, and nothing else. */
  touch(name, keys) {
    if (this.dirty || this.spills.size || keys.length > 5000) return this.invalidate()
    const s = this.sheet(name)
    this.links()
    const b = this.sizes.get(name)
    const fresh = []
    for (const k of keys) {
      this.link(name, k, true)
      const { r, c } = unkey(k)
      const v = s.cells[k]
      if (b) { if (v) { if (r >= b.rows) b.rows = r + 1; if (c >= b.cols) b.cols = c + 1 } else if (r === b.rows - 1 || c === b.cols - 1) this.sizes.delete(name) }
      const id = name + '!' + k
      if (isFormula(v?.v) && this.spillsAt(v.v)) { this.arrayCells.set(id, [name, r, c]); fresh.push([name, r, c]) } else this.arrayCells.delete(id)
    }
    const start = [...keys.map(k => name + '!' + k), ...this.graph.volatile]
    const more = this.dependents(start)
    if (!more) {
      // Most of the workbook depends on this edit: forget every value, keep what is known about its shape.
      const { graph, arrayCells, sizes } = this
      this.invalidate()
      Object.assign(this, { graph, arrayCells, sizes, dirty: false, circular: false })
      this.settle([...arrayCells.values()])
      return
    }
    const stale = new Set([...start, ...more])
    const touched = new Map()
    for (const id of stale) { const cut = id.lastIndexOf('!'); const n = id.slice(0, cut); const k = id.slice(cut + 1); this.memo.get(n)?.delete(k); if (this.arrayCells.has(id) && !keys.includes(k)) fresh.push(this.arrayCells.get(id)); let l = touched.get(n); if (!l) touched.set(n, l = []); l.push(k) }
    for (const [id, x] of this.ranges) {
      const l = touched.get(x.name)
      if (l && (l.length > 500 || l.some(k => { const i = k.indexOf(','); const r = +k.slice(0, i); const c = +k.slice(i + 1); return r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2 }))) { this.ranges.delete(id); this.rangeCells -= (x.r2 - x.r1 + 1) * (x.c2 - x.c1 + 1) }
    }
    this._defined = null
    this.version++
    this.circular = false
    if (fresh.length) this.settle(fresh)
    return stale
  }
  value(name, r, c) {
    if (this.dirty) this.recalc()
    const m = this.memo.get(name)
    const k = key(r, c)
    if (m?.has(k)) return m.get(k)
    return this.run(() => this.get(name, r, c))
  }
}
const isFormula = v => typeof v === 'string' && v[0] === '=' && v.length > 1

/** Rows a sheet's filter hides. Rows holding subtotals under the data stay, as in Excel. */
export function filteredRows(sheet, calc) {
  const f = sheet?.filter
  const out = []
  const hide = f ? Object.entries(f.hide || {}).filter(([, h]) => h.length).map(([c, h]) => [+c, new Set(h)]) : []
  if (!hide.length) return out
  const last = f.r2 ?? calc.bounds(sheet.name).rows - 1
  for (let r = f.r + 1; r <= last; r++) for (const [c, set] of hide) {
    const cell = sheet.cells[key(r, c)]
    if (isFormula(cell?.v) && /\bSUBTOTAL\(/i.test(cell.v)) break
    if (set.has(display(calc.value(sheet.name, r, c), cell?.s))) { out.push(r); break }
  }
  return out
}

/** Where a structured reference (Table1[Amount]) points, seen from one cell. */
export function tableArea(book, n, sheetName, r, c) {
  let sheet
  let t
  for (const s of book.sheets) for (const x of s.tables || []) if (n.table ? x.name.toLowerCase() === n.table.toLowerCase() : s.name === sheetName && (g => g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2)(parseRange(x.range))) { sheet = s; t = x }
  if (!t) throw ERR['#REF!']
  const g = parseRange(t.range)
  const head = t.header === false ? 0 : 1
  const foot = t.totals ? 1 : 0
  const col = name => { for (let j = g.c1; j <= g.c2; j++) if (String(sheet.cells[key(g.r1, j)]?.v ?? '').replace(/^'/, '').toLowerCase() === name.toLowerCase()) return j; throw ERR['#REF!'] }
  const c1 = n.from == null ? g.c1 : col(n.from)
  const c2 = n.to == null ? (n.from == null ? g.c2 : c1) : col(n.to)
  const rows = { all: [g.r1, g.r2], headers: [g.r1, g.r1], totals: [g.r2, g.r2], row: [r, r], data: [g.r1 + head, g.r2 - foot] }[n.area]
  if (n.area === 'row' && (r < g.r1 || r > g.r2)) throw ERR['#VALUE!']
  return { sheet: sheet.name, r1: rows[0], r2: rows[1], c1: Math.min(c1, c2), c2: Math.max(c1, c2) }
}

// ---------- formats ----------
export const FORMATS = { general: 'General', number: 'Number', currency: 'Currency', accounting: 'Accounting', percent: 'Percent', date: 'Short date', longdate: 'Long date', time: 'Time', datetime: 'Date and time', scientific: 'Scientific', fraction: 'Fraction', text: 'Text', custom: 'Custom' }
/** The text a cell shows for a value and its style, and the colour its format asks for ([Red]). */
export function shown(v, s = {}) {
  if (v == null) return { text: '', color: null }
  if (isErr(v)) return { text: v.error, color: null }
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', color: null }
  if (typeof v === 'string') return s.fmt === 'custom' ? format(v, s.code) : { text: v, color: null }
  if (!s.fmt && s.dec == null) return { text: general(v), color: null }
  return format(v, codeOf(s))
}
export const display = (v, s) => shown(v, s).text

// ---------- structural edits ----------
/** Every formula there is: in cells, rules, lists and names. `fn(formula, sheet)` gives the new one. */
const forEachFormula = (book, fn) => {
  for (const s of book.sheets) {
    for (const k in s.cells) { const v = s.cells[k].v; if (isFormula(v)) { const next = fn(v, s); if (next !== v) s.cells[k] = { ...s.cells[k], v: next } } }
    for (const list of [s.cond || [], s.valid || []]) for (const item of list) for (const f of ['a', 'b', 'from']) if (isFormula(item[f])) item[f] = fn(item[f], s)
  }
  for (const n in book.names || {}) { const v = String(book.names[n]); const had = v[0] === '='; const next = fn(had ? v : '=' + v, book.sheets[0]); book.names[n] = had ? next : next.slice(1) }
}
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
  if (sheet.tables) sheet.tables = fixItems(sheet.tables)
  for (const p of sheet.pics || []) if (p.at) p.at = fixPoint(p.at) || { ...p.at, [R ? 'r' : 'c']: at }
  for (const g of sheet.groups || []) if ((g.axis === 'row') === R) { const f = fixRange(R ? { r1: g.a, r2: g.b } : { c1: g.a, c2: g.b }); if (f) { g.a = R ? f.r1 : f.c1; g.b = R ? f.r2 : f.c2 } else g.gone = true }
  if (sheet.groups) sheet.groups = sheet.groups.filter(g => !g.gone)
  if (sheet.page?.area) { const g = parseRange(sheet.page.area); const f = g && fixRange(g); sheet.page.area = f ? rangeOf(f) : undefined }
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
      const g = fixRange({ r1: f.r, r2: f.r2 ?? f.r, c1: 0, c2: 0 })
      sheet.filter = fixPoint({ r: f.r, c: 0 }) && g ? { ...f, r: g.r1, ...(f.r2 != null ? { r2: g.r2 } : {}) } : null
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
  for (const s of book.sheets) for (const ch of s.charts) if (ch.sheet === old) ch.sheet = name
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
    else sheet.cells[k] = { ...cell, v: isFormula(cell.v) ? shift(cell.v, top + i - row.r, 0) : cell.v }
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

/** What a rule needs to know about its whole range (lowest, highest, counts, ranks), worked out once per calculation. */
const ruleFacts = new WeakMap()
function factsOf(rule, g, calc, sheet) {
  let f = ruleFacts.get(rule)
  if (f?.version === calc.version && f.range === rule.range) return f
  const nums = []
  const counts = new Map()
  const last = Math.min(g.r2, calc.bounds(sheet.name).rows - 1)
  for (let r = g.r1; r <= last; r++) for (let c = g.c1; c <= g.c2; c++) { const x = calc.value(sheet.name, r, c); if (typeof x === 'number') nums.push(x); if (!isBlank(x) && !isErr(x)) { const k = typeof x === 'string' ? x.toLowerCase() : x; counts.set(k, (counts.get(k) || 0) + 1) } }
  nums.sort((a, b) => a - b)
  f = { version: calc.version, range: rule.range, nums, counts, lo: nums[0], hi: nums.at(-1), mean: nums.reduce((a, b) => a + b, 0) / nums.length }
  ruleFacts.set(rule, f)
  return f
}
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')
/** A formula of a rule or a limit, read from one cell of the range it was written for. */
export function ruleValue(calc, sheet, formula, r, c, from) {
  const f = shift(formula, r - from.r1, c - from.c1)
  return calc.run(() => { const v = evaluate(calc.ast(f.slice(1)), calc.ctx(sheet.name, r, c)); return Array.isArray(v) ? v[0]?.[0] ?? null : v })
}

/** Conditional formatting: the extra style a rule gives a value, or null. */
export function condStyle(rules, r, c, v, calc, sheet) {
  let out = null
  for (const rule of rules) {
    const g = parseRange(rule.range)
    if (!g || r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue
    const n = typeof v === 'number' ? v : null
    const read = x => (isFormula(x) ? ruleValue(calc, sheet, x, r, c, g) : literal(x))
    const same = (x, y) => x === y || (x != null && y != null && String(x).toLowerCase() === String(y).toLowerCase())
    let hit = false
    switch (rule.op) {
      case '>': hit = n != null && n > read(rule.a); break
      case '<': hit = n != null && n < read(rule.a); break
      case '>=': hit = n != null && n >= read(rule.a); break
      case '<=': hit = n != null && n <= read(rule.a); break
      case '=': hit = same(v, read(rule.a)); break
      case '<>': hit = !same(v, read(rule.a)); break
      case 'between': { const a = read(rule.a); const b = read(rule.b); hit = n != null && n >= Math.min(a, b) && n <= Math.max(a, b); break }
      case 'contains': hit = String(v ?? '').toLowerCase().includes(String(rule.a).toLowerCase()); break
      case 'blank': hit = isBlank(v); break
      case 'error': hit = isErr(v); break
      case 'formula': { const x = ruleValue(calc, sheet, rule.a, r, c, g); hit = !isErr(x) && typeof x !== 'string' && Boolean(x); break }
      case 'duplicate': hit = !isBlank(v) && !isErr(v) && factsOf(rule, g, calc, sheet).counts.get(typeof v === 'string' ? v.toLowerCase() : v) > 1; break
      case 'top': { const { nums } = factsOf(rule, g, calc, sheet); const k = Math.max(1, rule.percent ? Math.floor(nums.length * rule.a / 100) : +rule.a); hit = n != null && (rule.bottom ? n <= nums[Math.min(k, nums.length) - 1] : n >= nums[Math.max(0, nums.length - k)]); break }
      case 'average': { const { mean } = factsOf(rule, g, calc, sheet); hit = n != null && (rule.bottom ? n < mean : n > mean); break }
      case 'scale': case 'bar': {
        if (n == null) break
        const { nums, lo, hi } = factsOf(rule, g, calc, sheet)
        if (rule.op === 'bar') { out = { ...out, bar: hi > Math.min(0, lo) ? Math.max(0, (n - Math.min(0, lo)) / (hi - Math.min(0, lo))) : 1, barColor: rule.fill }; continue }
        const stops = (rule.stops || [{ type: 'min', color: '#f8696b' }, { type: 'max', color: '#63be7b' }]).map(s => ({ color: s.color, at: s.type === 'min' ? lo : s.type === 'max' ? hi : s.type === 'percent' ? lo + (hi - lo) * s.val / 100 : s.type === 'percentile' ? nums[Math.round((nums.length - 1) * s.val / 100)] : Number(s.val) || 0 }))
        const i = stops.findIndex(s => n <= s.at)
        const fill = i === 0 ? stops[0].color : i < 0 ? stops.at(-1).color : mix(stops[i - 1].color, stops[i].color, stops[i].at > stops[i - 1].at ? (n - stops[i - 1].at) / (stops[i].at - stops[i - 1].at) : 1)
        out = { ...out, fill }
        continue
      }
    }
    // The first rule that sets a property wins, as in Excel.
    if (hit) out = { ...(rule.fill ? { fill: rule.fill } : {}), ...(rule.color ? { color: rule.color } : {}), ...(rule.bold ? { b: true } : {}), ...(rule.italic ? { i: true } : {}), ...out }
  }
  return out
}

/** The values a list rule offers: written out, or read from cells. */
export function listOf(rule, calc, sheet, r = 0, c = 0) {
  if (rule.list) return rule.list
  if (!rule.from) return null
  const v = calc.run(() => evaluate(calc.ast(shift(rule.from, r - parseRange(rule.range).r1, c - parseRange(rule.range).c1).slice(1)), calc.ctx(sheet.name, r, c)))
  return isErr(v) ? [] : (Array.isArray(v) ? v.flat() : [v]).filter(x => !isBlank(x)).map(x => display(x))
}
/** Why an entry breaks a rule, in plain words, or null when it is fine. */
export function refuses(rule, text, calc, sheet, r, c) {
  if (text === '') return null
  const list = listOf(rule, calc, sheet, r, c)
  if (list) return list.some(x => x.toLowerCase() === text.trim().toLowerCase()) ? null : rule.err || `Choose one of: ${list.slice(0, 12).join(', ')}${list.length > 12 ? '…' : ''}`
  if (isFormula(text)) return null
  const g = parseRange(rule.range)
  const read = x => (isFormula(x) ? ruleValue(calc, sheet, x, r, c, g) : literal(x ?? ''))
  if (rule.kind === 'custom') return null // depends on the cell after the entry; Excel files keep the rule
  const v = rule.kind === 'textLength' ? text.length : literal(text)
  const x = typeof v === 'number' ? v : toSerial(text)
  const [a, b] = [read(rule.a), read(rule.b)]
  const kinds = { whole: 'a whole number', decimal: 'a number', date: 'a date', time: 'a time', textLength: 'text with a length' }
  const words = { between: `between ${a} and ${b}`, notBetween: `outside ${a} to ${b}`, equal: `equal to ${a}`, notEqual: `other than ${a}`, greaterThan: `more than ${a}`, lessThan: `less than ${a}`, greaterThanOrEqual: `of ${a} or more`, lessThanOrEqual: `of ${a} or less` }
  const ok = x != null && (rule.kind !== 'whole' || Number.isInteger(x)) && { between: x >= a && x <= b, notBetween: x < a || x > b, equal: x === a, notEqual: x !== a, greaterThan: x > a, lessThan: x < a, greaterThanOrEqual: x >= a, lessThanOrEqual: x <= a }[rule.op]
  return ok ? null : rule.err || `This cell takes ${kinds[rule.kind] || 'a value'} ${words[rule.op]}.`
}

const ACCENTS = ['#404040', '#4472c4', '#ed7d31', '#808080', '#bf9000', '#5b9bd5', '#70ad47']
/** How a table paints one of its cells (header, stripes, totals), under the cell's own style. */
export function tableStyle(sheet, r, c) {
  for (const t of sheet.tables || []) {
    const g = (t.g?.range === t.range ? t.g : (Object.defineProperty(t, 'g', { value: { ...parseRange(t.range), range: t.range }, configurable: true, enumerable: false }), t.g))
    if (r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue
    const m = /(Light|Medium|Dark)(\d+)/.exec(t.style || '')
    if (!m) return null
    const color = ACCENTS[(+m[2] - 1) % 7]
    if (r === g.r1 && t.header !== false) return m[1] === 'Light' ? { b: true, border: { b: ['thin', color] } } : { b: true, fill: color, color: '#ffffff' }
    if (r === g.r2 && t.totals) return { b: true, border: { t: ['double', color] } }
    return t.bands !== false && (r - g.r1) % 2 ? { fill: mix(color, '#ffffff', 0.85) } : null
  }
  return null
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
