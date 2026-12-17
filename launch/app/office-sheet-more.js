// The rest of a desktop spreadsheet's ribbon: formula auditing, watch window, names from a selection, Flash Fill,
// outline groups, subtotals, consolidate, scenarios, a solver, forecast sheets, comments, sheet visibility and the
// Page Layout tab. office-sheet.js passes its own helpers in `x`; everything here goes through x.change for undo.
import { references, parse, evaluate, addr, colName, parseRange } from './office-formula.js'

const r1c1 = (r, c) => addr(r, c)
/** Every transform Flash Fill tries, from a source text to an output. */
const FLASH = [
  ['first word', s => s.split(/\s+/)[0]], ['last word', s => s.split(/\s+/).at(-1)], ['before @', s => s.split('@')[0]], ['after @', s => s.split('@')[1] ?? ''],
  ['upper', s => s.toUpperCase()], ['lower', s => s.toLowerCase()], ['proper', s => s.toLowerCase().replace(/\b\w/g, m => m.toUpperCase())],
  ['initials', s => s.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('')], ['digits', s => s.replace(/\D/g, '')], ['letters', s => s.replace(/[^A-Za-z\s]/g, '').trim()],
  ['before comma', s => s.split(',')[0].trim()], ['after comma', s => s.split(',').slice(1).join(',').trim()], ['before dash', s => s.split('-')[0].trim()], ['after dash', s => s.split('-').slice(1).join('-').trim()],
  ['domain', s => (s.split('@')[1] ?? '').split('.')[0]], ['trim', s => s.trim()], ['last name, first', s => { const w = s.trim().split(/\s+/); return w.length > 1 ? w.at(-1) + ', ' + w.slice(0, -1).join(' ') : s }]
]

export function moreSheet(x) {
  const { el, group, B } = x
  // Buttons are named by their label; the tooltip can say more.
  const btn = (label, run, opts = {}) => x.btn(label, run, { aria: label, ...opts })
  const sheet = () => x.sheet()
  const book = x.book

  // ---------- formula auditing ----------
  const precedents = (r, c) => {
    const f = x.raw(r, c)
    if (!String(f).startsWith('=')) return []
    return references(String(f).slice(1), sheet().name).flatMap(p => {
      const sh = p.sheet ?? sheet().name
      if (p.a && p.b) { const out = []; for (let i = Math.min(p.a.r, p.b.r); i <= Math.max(p.a.r, p.b.r) && out.length < 200; i++) for (let j = Math.min(p.a.c, p.b.c); j <= Math.max(p.a.c, p.b.c); j++) out.push([sh, i, j]); return out }
      return p.a ? [[sh, p.a.r, p.a.c]] : []
    })
  }
  const traceIn = () => {
    const { r, c } = x.sel()
    const list = precedents(r, c)
    x.setTrace(list.filter(([s]) => s === sheet().name).map(([, i, j]) => [i, j]), 'in')
    x.say(list.length ? `${r1c1(r, c)} uses ${list.slice(0, 12).map(([s, i, j]) => (s !== sheet().name ? s + '!' : '') + r1c1(i, j)).join(', ')}${list.length > 12 ? '…' : ''}` : `${r1c1(r, c)} has no formula precedents.`)
  }
  const traceOut = () => {
    const { r, c } = x.sel()
    const found = []
    for (const s of book.sheets) for (const k in s.cells) {
      const v = s.cells[k].v
      if (!String(v).startsWith('=')) continue
      const { r: rr, c: cc } = B.unkey(k)
      const cur = x.sheet()
      if (s !== cur) continue
      if (precedents(rr, cc).some(([sh, i, j]) => sh === cur.name && i === r && j === c)) found.push([rr, cc])
    }
    x.setTrace(found, 'out')
    x.say(found.length ? `${r1c1(r, c)} is used by ${found.slice(0, 12).map(([i, j]) => r1c1(i, j)).join(', ')}` : `No formula on this sheet uses ${r1c1(r, c)}.`)
  }
  /** Evaluate Formula: each reference replaced by its value, then each function call by its result, step by step. */
  const evaluateFormula = () => {
    const { r, c } = x.sel()
    const f = String(x.raw(r, c))
    if (!f.startsWith('=')) return x.say('The active cell has no formula.')
    const steps = [f]
    const withValues = f.replace(/(\$?[A-Z]{1,3}\$?\d+)(?![\w(])/g, m => { const p = parseRange(m.replace(/\$/g, '')); if (!p) return m; const v = x.value(p.r1, p.c1); return typeof v === 'string' ? `"${v}"` : v?.error ?? String(v ?? 0) })
    if (withValues !== f) steps.push(withValues)
    let cur = withValues
    for (let i = 0; i < 20; i++) {
      const m = /([A-Z][A-Z0-9.]*)\(([^()]*)\)/.exec(cur)
      if (!m) break
      let v
      try { v = evaluate(parse(m[0]), x.ctx()) } catch { break }
      cur = cur.replace(m[0], Array.isArray(v) ? '{…}' : typeof v === 'string' ? `"${v}"` : v?.error ?? String(v))
      steps.push(cur)
    }
    const result = x.value(r, c)
    steps.push('= ' + (result?.error ?? (Array.isArray(result) ? '{array}' : String(result ?? ''))))
    x.dialog('Evaluate formula: ' + r1c1(r, c), [el('ol', { className: 'office-list' }, ...steps.map(s => el('li', {}, el('code', { textContent: s }))))], 'Close', () => true)
  }
  const watch = () => {
    const s = sheet()
    const list = el('ul', { className: 'office-list' })
    const show = () => list.replaceChildren(...(book.watch || []).map((w, i) => el('li', {}, `${w.s}!${w.a} = ${(() => { const p = parseRange(w.a); const v = p && x.valueIn(w.s, p.r1, p.c1); return v?.error ?? String(v ?? '') })()}`,
      el('button', { type: 'button', className: 'link-btn', textContent: 'Remove', onclick: () => { x.change(() => book.watch.splice(i, 1), 'Watch'); show() } }))))
    show()
    x.dialog('Watch window', [list, el('p', { className: 'muted', textContent: 'Add the selected cell to keep its value in view while you work elsewhere.' })], 'Add selected cell', () => {
      x.change(() => { book.watch ||= []; book.watch.push({ s: s.name, a: r1c1(x.sel().r, x.sel().c) }) }, 'Watch'); show(); return false
    })
  }
  const namesFromSelection = () => {
    const g = x.range()
    if (g.r1 === g.r2) return x.say('Select a table with its labels in the top row.')
    const made = []
    x.change(() => {
      book.names ||= {}
      for (let c = g.c1; c <= g.c2; c++) {
        const label = String(x.raw(g.r1, c)).trim().replace(/[^\w.]/g, '_').replace(/^(\d)/, '_$1')
        if (!label || /^[A-Z]{1,3}\d+$/i.test(label)) continue
        const sn = /^[A-Za-z_][\w.]*$/.test(sheet().name) ? sheet().name : `'${sheet().name}'`
        book.names[label] = `${sn}!$${colName(c)}$${g.r1 + 2}:$${colName(c)}$${g.r2 + 1}`
        made.push(label)
      }
    }, 'Create names')
    x.say(made.length ? `Created names: ${made.join(', ')}.` : 'No usable labels in the top row.')
  }

  // ---------- data tools ----------
  /** Flash Fill: the transform of the column to the left that matches every example typed in this column. */
  const flashFill = () => {
    const { c } = x.sel()
    if (!c) return x.say('Type an example in the column right of your data first.')
    const u = x.used()
    const examples = []
    for (let r = 0; r < u.rows; r++) { const src = String(x.raw(r, c - 1) ?? ''), out = String(x.raw(r, c) ?? ''); if (src && out) examples.push([src, out]) }
    if (!examples.length) return x.say('Type one or two examples of the result first.')
    const pick = FLASH.find(([, f]) => examples.every(([s, o]) => f(s) === o))
    if (!pick) return x.say('Flash Fill could not find a pattern. Add another example.')
    let n = 0
    x.change(() => { for (let r = 0; r < u.rows; r++) { const src = String(x.raw(r, c - 1) ?? ''); if (src && x.raw(r, c) === '') { x.setRaw(r, c, pick[1](src)); n++ } } }, 'Flash Fill')
    x.say(`Flash Fill (${pick[0]}) filled ${n} cell(s).`)
  }
  const outline = (axis, op) => {
    const g = x.clampToUsed(x.range())
    const [a, b] = axis === 'row' ? [g.r1, g.r2] : [g.c1, g.c2]
    const s = sheet()
    x.change(() => {
      s.groups ||= []
      if (op === 'group') s.groups.push({ axis, a, b })
      else if (op === 'ungroup') s.groups = s.groups.filter(q => !(q.axis === axis && q.a <= b && q.b >= a))
      else for (const q of s.groups.filter(q => q.axis === axis && q.a <= b && q.b >= a)) {
        const map = axis === 'row' ? s.rows : s.cols
        for (let i = q.a; i <= q.b; i++) { if (op === 'collapse') map[i] = 0; else if (map[i] === 0) delete map[i] }
        q.collapsed = op === 'collapse'
      }
    }, op === 'group' ? 'Group' : op === 'ungroup' ? 'Ungroup' : op === 'collapse' ? 'Collapse' : 'Expand')
  }
  /** Subtotals: a SUBTOTAL row after each change in the "at each change in" column, then a grand total. */
  const subtotal = async () => {
    const g = x.clampToUsed(x.range().r1 === x.range().r2 ? B.region(sheet(), x.sel().r, x.sel().c) : x.range())
    const by = await x.ask({ title: 'Subtotal', input: 'At each change in column (letter)', value: colName(g.c1), ok: 'Next' })
    if (by == null) return
    const sum = await x.ask({ title: 'Subtotal', input: 'Add subtotal to column (letter)', value: colName(g.c2), ok: 'Add subtotals' })
    if (sum == null) return
    const cb = parseRange(by.toUpperCase() + '1')?.c1, cs = parseRange(sum.toUpperCase() + '1')?.c1
    if (cb == null || cs == null) return x.say('Use column letters such as A or C.')
    x.change(() => {
      const s = sheet()
      let end = g.r2, start = g.r1 + 1
      const breaks = []
      for (let r = g.r1 + 1; r <= end; r++) if (r === end || String(x.raw(r + 1, cb)) !== String(x.raw(r, cb))) breaks.push([start, r]), start = r + 1
      let shift = 0
      const totals = []
      for (const [a, b] of breaks) {
        const at = b + 1 + shift
        B.shiftAxis(book, s, 'row', at, 1)
        x.setRaw(at, cb, String(x.raw(a + shift, cb)) + ' Total')
        x.setRaw(at, cs, `=SUBTOTAL(9,${colName(cs)}${a + shift + 1}:${colName(cs)}${b + shift + 1})`)
        totals.push(at)
        shift++
      }
      const grand = end + shift + 1
      x.setRaw(grand, cb, 'Grand Total')
      x.setRaw(grand, cs, `=SUBTOTAL(9,${colName(cs)}${g.r1 + 2}:${colName(cs)}${grand})`)
      s.cells[B.key(grand, cb)].s = { ...s.cells[B.key(grand, cb)].s, b: true }
    }, 'Subtotal')
  }
  /** Consolidate: sums the number columns of rows with the same first-column label into a new sheet. */
  const consolidate = () => {
    const g = x.clampToUsed(x.range().r1 === x.range().r2 ? B.region(sheet(), x.sel().r, x.sel().c) : x.range())
    const totals = new Map()
    for (let r = g.r1 + 1; r <= g.r2; r++) {
      const label = String(x.raw(r, g.c1) ?? '')
      if (!label) continue
      const row = totals.get(label) || []
      for (let c = g.c1 + 1; c <= g.c2; c++) { const v = x.value(r, c); row[c - g.c1 - 1] = (row[c - g.c1 - 1] || 0) + (typeof v === 'number' ? v : 0) }
      totals.set(label, row)
    }
    x.change(() => {
      const ns = B.newSheet(B.uniqueName(book, 'Consolidated'))
      book.sheets.push(ns)
      for (let c = g.c1; c <= g.c2; c++) ns.cells[B.key(0, c - g.c1)] = { v: String(x.raw(g.r1, c) ?? ''), s: { b: true } }
      let r = 1
      for (const [label, row] of totals) { ns.cells[B.key(r, 0)] = { v: label }; row.forEach((v, i) => { ns.cells[B.key(r, i + 1)] = { v: String(v) } }); r++ }
      x.switchTo(ns)
    }, 'Consolidate')
  }
  const scenarios = () => {
    const s = sheet()
    const list = el('ul', { className: 'office-list' })
    const show = () => list.replaceChildren(...(s.scenarios || []).map((sc, i) => el('li', {}, `${sc.name}: ${Object.entries(sc.cells).map(([a, v]) => a + '=' + v).join(', ')} `,
      el('button', { type: 'button', className: 'link-btn', textContent: 'Show', onclick: () => x.change(() => { for (const [a, v] of Object.entries(sc.cells)) { const p = parseRange(a); x.setRaw(p.r1, p.c1, v) } }, 'Show scenario') }),
      el('button', { type: 'button', className: 'link-btn', textContent: 'Delete', onclick: () => { x.change(() => s.scenarios.splice(i, 1), 'Scenario'); show() } }))))
    show()
    const name = el('input', { ariaLabel: 'Scenario name', value: 'Scenario ' + ((s.scenarios?.length || 0) + 1) })
    x.dialog('Scenario manager', [list, x.field('Scenario name', name), el('p', { className: 'muted', textContent: 'Adding saves the values of the selected cells (the changing cells) as a scenario.' })], 'Add scenario', () => {
      const g = x.clampToUsed(x.range()), cells = {}
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) cells[r1c1(r, c)] = String(x.raw(r, c) ?? '')
      x.change(() => { s.scenarios ||= []; s.scenarios.push({ name: name.value || 'Scenario', cells }) }, 'Scenario')
      show(); return false
    })
  }
  /** Solver: minimise, maximise or hit a value in the objective cell by changing variable cells (pattern search). */
  const solver = () => {
    const obj = el('input', { ariaLabel: 'Objective cell', value: r1c1(x.sel().r, x.sel().c) })
    const goal = el('select', { ariaLabel: 'Goal' }, ...[['max', 'Max'], ['min', 'Min'], ['value', 'Value of']].map(([v, t]) => el('option', { value: v, textContent: t })))
    const target = el('input', { ariaLabel: 'Target value', type: 'number', value: 0 })
    const vars = el('input', { ariaLabel: 'Variable cells', value: '' })
    const lo = el('input', { ariaLabel: 'Lower bound', type: 'number', value: -1e6 }), hi = el('input', { ariaLabel: 'Upper bound', type: 'number', value: 1e6 })
    x.dialog('Solver', [x.field('Set objective', obj), x.field('To', goal), x.field('Value of', target), x.field('By changing cells', vars), x.field('Each variable ≥', lo), x.field('Each variable ≤', hi)], 'Solve', () => {
      const o = parseRange(obj.value.toUpperCase()), vg = parseRange(vars.value.toUpperCase())
      if (!o || !vg) { x.say('Give the objective cell and the variable cells, e.g. B5 and B1:B2.'); return false }
      const cells = []
      for (let r = vg.r1; r <= vg.r2; r++) for (let c = vg.c1; c <= vg.c2; c++) cells.push([r, c])
      const L = +lo.value, H = +hi.value, mode = goal.value, t = +target.value
      const score = v => { cells.forEach(([r, c], i) => x.setRaw(r, c, String(v[i]))); x.recalc(); const y = x.value(o.r1, o.c1); const n = typeof y === 'number' ? y : NaN; return Number.isNaN(n) ? Infinity : mode === 'max' ? -n : mode === 'min' ? n : Math.abs(n - t) }
      const before = cells.map(([r, c]) => String(x.raw(r, c) ?? ''))
      let best = cells.map(([r, c]) => { const v = x.value(r, c); return typeof v === 'number' ? v : 0 }), bs = score(best), step = Math.max(1, Math.max(...best.map(Math.abs)) / 2)
      for (let it = 0; it < 4000 && step > 1e-7; it++) {
        let improved = false
        for (let i = 0; i < best.length; i++) for (const d of [step, -step]) {
          const cand = [...best]; cand[i] = Math.min(H, Math.max(L, cand[i] + d))
          const sc = score(cand)
          if (sc < bs) { best = cand; bs = sc; improved = true }
        }
        if (!improved) step /= 2
      }
      cells.forEach(([r, c], i) => x.setRaw(r, c, before[i]))
      x.change(() => cells.forEach(([r, c], i) => x.setRaw(r, c, String(+best[i].toPrecision(10)))), 'Solver')
      x.say(`Solver found a solution: ${cells.map(([r, c], i) => r1c1(r, c) + ' = ' + +best[i].toPrecision(6)).join(', ')}.`)
    })
  }
  /** Forecast sheet: a new sheet with the series, a linear forecast for the next periods and its chart. */
  const forecast = async () => {
    const g = x.clampToUsed(x.range().r1 === x.range().r2 ? B.region(sheet(), x.sel().r, x.sel().c) : x.range())
    if (g.c2 - g.c1 < 1) return x.say('Select two columns: time (or period) and values.')
    const n = await x.ask({ title: 'Forecast sheet', input: 'Periods to forecast', value: '6', ok: 'Create' })
    if (n == null) return
    const pts = []
    for (let r = g.r1; r <= g.r2; r++) { const t = x.value(r, g.c1), v = x.value(r, g.c1 + 1); if (typeof t === 'number' && typeof v === 'number') pts.push([t, v]) }
    if (pts.length < 2) return x.say('Forecasting needs at least two numeric rows.')
    const step = pts.at(-1)[0] - pts.at(-2)[0] || 1
    x.change(() => {
      const ns = B.newSheet(B.uniqueName(book, 'Forecast'))
      book.sheets.push(ns)
      ns.cells[B.key(0, 0)] = { v: 'Period', s: { b: true } }; ns.cells[B.key(0, 1)] = { v: 'Value', s: { b: true } }; ns.cells[B.key(0, 2)] = { v: 'Forecast', s: { b: true } }
      pts.forEach(([t, v], i) => { ns.cells[B.key(i + 1, 0)] = { v: String(t) }; ns.cells[B.key(i + 1, 1)] = { v: String(v) } })
      for (let k = 1; k <= Math.min(500, +n || 6); k++) {
        const r = pts.length + k, t = pts.at(-1)[0] + step * k
        ns.cells[B.key(r, 0)] = { v: String(t) }
        ns.cells[B.key(r, 2)] = { v: `=FORECAST.LINEAR(A${r + 1},$B$2:$B$${pts.length + 1},$A$2:$A$${pts.length + 1})` }
      }
      ns.charts = [{ id: crypto.randomUUID(), type: 'line', range: `A1:C${pts.length + 1 + (+n || 6)}`, title: 'Forecast' }]
      x.switchTo(ns)
    }, 'Forecast sheet')
  }

  // ---------- comments (threads with replies) ----------
  const comments = () => {
    const { r, c } = x.sel(), k = B.key(r, c), s = sheet()
    const thread = () => s.cells[k]?.cm || []
    const list = el('ol', { className: 'office-list' })
    const show = () => list.replaceChildren(...thread().map((m, i) => el('li', {}, el('b', { textContent: m.who + ': ' }), m.text, el('small', { className: 'muted', textContent: ' ' + new Date(m.at).toLocaleString() }),
      el('button', { type: 'button', className: 'link-btn', textContent: 'Delete', onclick: () => { x.change(() => s.cells[k].cm.splice(i, 1), 'Comment'); show() } }))))
    show()
    const text = el('textarea', { ariaLabel: 'Comment', rows: 3 })
    x.dialog('Comments on ' + r1c1(r, c), [list, x.field(thread().length ? 'Reply' : 'New comment', text)], 'Post', () => {
      if (!text.value.trim()) return false
      x.change(() => { s.cells[k] = { ...s.cells[k], v: s.cells[k]?.v ?? '', cm: [...thread(), { who: x.me(), text: text.value.trim(), at: Date.now() }] } }, 'Comment')
      text.value = ''; show(); return false
    })
  }

  // ---------- page layout and printing ----------
  const page = () => (sheet().page ||= { margins: 'normal', orientation: 'portrait', size: 'A4', grid: false, fit: false })
  const setPage = (patch, label) => { x.change(() => Object.assign(page(), patch), label); x.drawRibbon() }
  const printArea = on => x.change(() => { page().area = on ? B.rangeOf(x.clampToUsed(x.range())) : undefined }, on ? 'Set print area' : 'Clear print area')
  const printTitles = async () => {
    const v = await x.ask({ title: 'Print titles', input: 'Rows to repeat at top (e.g. 1 or 1:2)', value: page().titles || '1', ok: 'Set' })
    if (v != null) setPage({ titles: v.trim() || undefined }, 'Print titles')
  }
  const print = () => {
    const p = page(), s = sheet()
    const u = x.used()
    const g = p.area ? parseRange(p.area) : { r1: 0, c1: 0, r2: u.rows - 1, c2: u.cols - 1 }
    const [t1, t2] = (p.titles || '').split(':').map(v => +v - 1)
    const row = r => '<tr>' + Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => { const c = g.c1 + i, st = s.cells[B.key(r, c)]?.s || {}; return `<td style="${st.b ? 'font-weight:700;' : ''}${st.fill ? 'background:' + st.fill + ';' : ''}">${B.display(x.value(r, c), st).replace(/[<>&]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[m])}</td>` }).join('') + '</tr>'
    const head = Number.isFinite(t1) ? Array.from({ length: (Number.isFinite(t2) ? t2 : t1) - t1 + 1 }, (_, i) => row(t1 + i)).join('') : ''
    const body = []
    for (let r = g.r1; r <= g.r2; r++) if (!(Number.isFinite(t1) && r >= t1 && r <= (Number.isFinite(t2) ? t2 : t1))) body.push(row(r))
    const margin = { normal: '0.75in', wide: '1in', narrow: '0.25in' }[p.margins] || '0.75in'
    const css = `@page{size:${p.size} ${p.orientation};margin:${margin}}table{border-collapse:collapse;${p.fit ? 'width:100%;font-size:9pt;' : ''}}td{padding:2px 6px;${p.grid ? 'border:1px solid #999;' : ''}}thead{display:table-header-group}`
    import('./office-doc.js').then(d => d.printHtml(`<style>${css}</style><table><thead>${head}</thead><tbody>${body.join('')}</tbody></table>`, s.name))
  }

  const hideSheet = on => {
    if (on && book.sheets.filter(q => !q.hidden).length < 2) return x.say('A workbook needs at least one visible sheet.')
    if (on) { x.change(() => { sheet().hidden = true }, 'Hide sheet'); x.switchTo(book.sheets.find(q => !q.hidden)); return }
    const hidden = book.sheets.filter(q => q.hidden)
    if (!hidden.length) return x.say('No sheets are hidden.')
    x.openMenu(x.ribbon, hidden.map(q => ({ text: 'Unhide ' + q.name, run: () => { x.change(() => { q.hidden = false }, 'Unhide sheet'); x.switchTo(q) } })))
  }

  return {
    Formulas: [group('Formula auditing', btn('Trace precedents', traceIn), btn('Trace dependents', traceOut), btn('Remove arrows', () => x.setTrace([], null)),
      btn('Evaluate formula', evaluateFormula), btn('Watch window', watch)),
    group('Defined names', btn('Create from selection', namesFromSelection, { title: 'Create names from the top row labels' }))],
    Data: [group('Forecast', btn('Flash Fill', flashFill, { title: 'Flash Fill (Ctrl+E)' }), btn('Forecast sheet', forecast)),
      group('Outline', btn('Group rows', () => outline('row', 'group')), btn('Group columns', () => outline('col', 'group')), btn('Ungroup', () => { outline('row', 'ungroup'); outline('col', 'ungroup') }),
        btn('Collapse', () => { outline('row', 'collapse'); outline('col', 'collapse') }), btn('Expand', () => { outline('row', 'expand'); outline('col', 'expand') }), btn('Subtotal', subtotal)),
      group('Analysis', btn('Consolidate', consolidate, { title: 'Sum rows with the same label into a new sheet' }), btn('Scenario manager', scenarios), btn('Solver', solver))],
    Review: [group('Comments', btn('New comment', comments, { title: 'Comment thread on the active cell' }), btn('Next comment', () => {
      const ks = Object.keys(sheet().cells).filter(k => sheet().cells[k].cm?.length).map(B.unkey).sort((a, b) => a.r - b.r || a.c - b.c)
      const { r, c } = x.sel(), n = ks.find(p => p.r > r || (p.r === r && p.c > c)) || ks[0]
      if (!n) return x.say('No comments on this sheet.')
      x.select(n.r, n.c)
    }))],
    View: [group('Sheets', btn('Hide sheet', () => hideSheet(true)), btn('Unhide sheet…', () => hideSheet(false)))],
    'Page Layout': [
      group('Page setup', btn('Margins', () => x.openMenu(x.ribbon, ['normal', 'wide', 'narrow'].map(m => ({ text: (page().margins === m ? '✓ ' : '') + m[0].toUpperCase() + m.slice(1), run: () => setPage({ margins: m }, 'Margins') })))),
        btn('Orientation', () => x.openMenu(x.ribbon, ['portrait', 'landscape'].map(m => ({ text: (page().orientation === m ? '✓ ' : '') + m[0].toUpperCase() + m.slice(1), run: () => setPage({ orientation: m }, 'Orientation') })))),
        btn('Size', () => x.openMenu(x.ribbon, ['A4', 'Letter', 'Legal', 'A3'].map(m => ({ text: (page().size === m ? '✓ ' : '') + m, run: () => setPage({ size: m }, 'Size') })))),
        btn('Set print area', () => printArea(true)), btn('Clear print area', () => printArea(false)), btn('Print titles', printTitles)),
      group('Scale to fit', btn(page().fit ? '✓ Fit to page width' : 'Fit to page width', () => setPage({ fit: !page().fit }, 'Scale to fit'))),
      group('Sheet options', btn(page().grid ? '✓ Print gridlines' : 'Print gridlines', () => setPage({ grid: !page().grid }, 'Print gridlines'))),
      group('Print', btn('Print', print, { title: 'Print or save as PDF with these page settings' }))
    ]
  }
}
