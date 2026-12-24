// Excel number formats: "#,##0.00;[Red]-#,##0.00", "dd/mm/yyyy", "[h]:mm", "# ?/?", "0.0,,\"M\"" and the rest of the
// language, for what a cell shows, for TEXT() and for what goes into an .xlsx file, so the three never differ.

const EPOCH = Date.UTC(1899, 11, 30)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const COLORS = { black: '#000000', blue: '#0000ff', cyan: '#00b7c3', green: '#008000', magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#c79100' }

/** Rounds half away from zero on the decimal digits a person sees, as Excel does: 2.675 -> 2.68, -2.5 -> -3. */
export function roundTo(x, d = 0) {
  if (!Number.isFinite(x) || x === 0) return x
  const move = (n, by) => { const [m, e = '0'] = String(n).split('e'); return Number(m + 'e' + (+e + by)) }
  const r = move(Math.round(move(Number(Math.abs(x).toPrecision(15)), d)), -d)
  return x < 0 ? -r : r
}

/** What "General" shows for a number. */
export function general(n) {
  if (!Number.isFinite(n)) return '#NUM!'
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n === 0 ? 0 : n)
  const a = Math.abs(n)
  if (a !== 0 && (a < 1e-9 || a >= 1e15)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E')
  return String(+n.toPrecision(10))
}

const TOKEN = /"([^"]*)"|\\([\s\S])|_([\s\S])|\*([\s\S])|\[(h+|m+|s+)\]|\[([^\]]*)\]|(AM\/PM|A\/P)|(General)|(E[+-])|(y+|m+|d+|h+|s+)|([0#?])|([\s\S])/gi
/** One section of a format as tokens, with what kind of value it is for. */
function section(src) {
  const out = { tokens: [], color: null, test: null, kind: 'literal' }
  for (const m of src.matchAll(TOKEN)) {
    const lit = m[1] ?? m[2]
    if (lit != null) out.tokens.push({ k: 'lit', t: lit })
    else if (m[3] != null) out.tokens.push({ k: 'lit', t: ' ' })
    else if (m[4] != null) continue // fills the column's width; the cell's own alignment does that here
    else if (m[5]) out.tokens.push({ k: 'elapsed', t: m[5].toLowerCase() })
    else if (m[6] != null) {
      const cond = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/.exec(m[6])
      const money = /^\$([^-]*)(?:-.*)?$/.exec(m[6])
      if (cond) out.test = [cond[1], +cond[2]]
      else if (money) out.tokens.push({ k: 'lit', t: money[1] })
      else if (COLORS[m[6].toLowerCase()]) out.color = COLORS[m[6].toLowerCase()]
    } else if (m[7]) out.tokens.push({ k: 'ampm', t: m[7] })
    else if (m[8]) out.tokens.push({ k: 'general' })
    else if (m[9]) out.tokens.push({ k: 'exp', t: m[9] })
    else if (m[10]) out.tokens.push({ k: 'date', t: m[10].toLowerCase() })
    else if (m[11]) out.tokens.push({ k: 'digit', t: m[11] })
    else if (m[12] === '@') out.tokens.push({ k: 'text' })
    else if (m[12] === '.' || m[12] === ',' || m[12] === '%' || m[12] === '/') out.tokens.push({ k: m[12] })
    else out.tokens.push({ k: 'lit', t: m[12] })
  }
  const has = k => out.tokens.some(t => t.k === k)
  if (has('date') || has('elapsed')) out.kind = 'date'
  else if (has('digit')) out.kind = has('/') ? 'fraction' : 'number'
  else if (has('general')) out.kind = 'general'
  else if (has('text')) out.kind = 'text'
  // "m" next to hours or seconds is minutes, otherwise months.
  const parts = out.tokens.filter(t => t.k === 'date' || t.k === 'elapsed')
  parts.forEach((t, i) => { if (t.k === 'date' && t.t[0] === 'm' && t.t.length < 3 && (parts[i - 1]?.t[0] === 'h' || parts[i + 1]?.t[0] === 's')) t.minutes = true })
  return out
}
const cache = new Map()
/** A format code split into its sections (positive; negative; zero; text). */
function compile(code) {
  let c = cache.get(code)
  if (c) return c
  const parts = ['']
  for (const m of code.matchAll(/"[^"]*"|\\[\s\S]|\[[^\]]*\]|;|[\s\S]/g)) if (m[0] === ';') parts.push(''); else parts[parts.length - 1] += m[0]
  c = parts.map(section)
  if (cache.size > 500) cache.clear()
  cache.set(code, c)
  return c
}

const hold = (s, t) => (t === '0' ? '0' : t === '?' ? ' ' : '')
function numberText(sec, v) {
  const T = sec.tokens
  let x = Math.abs(v)
  for (const t of T) if (t.k === '%') x *= 100
  const exp = T.findIndex(t => t.k === 'exp')
  const main = exp < 0 ? T : T.slice(0, exp)
  const dot = main.findIndex(t => t.k === '.')
  const digitsAt = main.map((t, i) => (t.k === 'digit' ? i : -1)).filter(i => i >= 0)
  const before = digitsAt.filter(i => dot < 0 || i < dot)
  const after = digitsAt.filter(i => dot >= 0 && i > dot)
  const lastInt = before.at(-1) ?? -1
  // Commas between digits group thousands; commas after the last digit divide by a thousand each.
  const group = main.some((t, i) => t.k === ',' && i > (before[0] ?? 0) && i < lastInt)
  const lastDigit = digitsAt.at(-1) ?? -1
  for (let i = lastInt + 1; main[i]?.k === ','; i++) x /= 1000
  if (lastDigit !== lastInt) for (let i = lastDigit + 1; main[i]?.k === ','; i++) x /= 1000
  let power = 0
  if (exp >= 0 && x) {
    const step = Math.max(1, before.length)
    power = Math.floor(Math.log10(x) + 1e-12)
    if (step > 1) power = Math.floor(power / step) * step
    x /= 10 ** power
    if (roundTo(x, after.length) >= 10 ** step) { x /= 10 ** step; power += step }
  }
  x = roundTo(x, after.length)
  const [ip, fp = ''] = (x < 1e21 ? x.toFixed(after.length) : BigInt(Math.round(x)).toString()).split('.')
  let left = ip === '0' ? '' : ip
  const intOut = new Map()
  // Integer digits fill the placeholders from the right; the first placeholder takes what is left over.
  let placed = 0
  const comma = () => { placed++; return group && placed > 1 && (placed - 1) % 3 === 0 ? ',' : '' }
  for (let n = before.length - 1; n >= 0; n--) {
    let s = ''
    const d = left ? left.at(-1) : hold('', main[before[n]].t)
    if (left) left = left.slice(0, -1)
    if (d) { const c = comma(); s = d + (d === ' ' && c ? ' ' : c) }
    if (n === 0) while (left) { const c = comma(); s = left.at(-1) + c + s; left = left.slice(0, -1) }
    intOut.set(before[n], s)
  }
  if (!before.length && left) intOut.set(-1, left)
  let keep = fp.length
  while (keep > 0 && fp[keep - 1] === '0' && main[after[keep - 1]].t !== '0') keep--
  let out = intOut.get(-1) || ''
  let f = 0
  main.forEach((t, i) => {
    if (t.k === 'digit') { if (intOut.has(i)) out += intOut.get(i); else { out += f < keep ? fp[f] : main[i].t === '?' ? ' ' : ''; f++ } }
    else if (t.k === '.') out += '.'
    else if (t.k === '%') out += '%'
    else if (t.k === 'lit') out += t.t
  })
  if (exp >= 0) {
    const rest = T.slice(exp + 1)
    const width = rest.filter(t => t.k === 'digit').length
    out += 'E' + (power < 0 ? '-' : T[exp].t[1] === '+' ? '+' : '') + String(Math.abs(power)).padStart(width, '0') + rest.filter(t => t.k === 'lit').map(t => t.t).join('')
  }
  return { text: out, zero: x === 0 }
}
function fractionText(sec, v) {
  const T = sec.tokens
  const slash = T.findIndex(t => t.k === '/')
  let i = slash - 1
  while (i >= 0 && T[i].k !== 'digit') i--
  while (i > 0 && T[i - 1].k === 'digit') i--
  const whole = T.slice(0, i).some(t => t.k === 'digit')
  const fixed = +T.slice(slash + 1).filter(t => t.k === 'lit' || t.k === 'digit').map(t => t.t).join('').replace(/[^\d]/g, '') || 0
  const places = T.slice(slash + 1).filter(t => t.k === 'digit').length
  const a = Math.abs(v)
  const w = whole ? Math.floor(a + 1e-12) : 0
  const rest = a - w
  let best = [0, 1]
  if (fixed) best = [Math.round(rest * fixed), fixed]
  else for (let d = 1; d < 10 ** Math.min(places || 1, 3); d++) { const n = Math.round(rest * d); if (Math.abs(rest - n / d) < Math.abs(rest - best[0] / best[1]) - 1e-12) best = [n, d] }
  if (whole && best[0] === best[1]) return String(w + 1)
  return best[0] ? (w ? w + ' ' : '') + best.join('/') : String(w)
}
function dateText(sec, v) {
  const T = sec.tokens
  const smallest = T.some(t => (t.k === 'date' || t.k === 'elapsed') && t.t[0] === 's')
  // Seconds are rounded; formats without seconds cut them off, as a clock does.
  const zeros = (() => { const i = T.findIndex(t => t.k === '.'); let n = 0; if (i >= 0) while (T[i + 1 + n]?.k === 'digit') n++; return n })()
  const unit = 10 ** zeros
  const total = Math.round(v * 86400 * unit) / unit
  const d = new Date(EPOCH + total * 1000)
  const ampm = T.some(t => t.k === 'ampm')
  const two = n => String(n).padStart(2, '0')
  let skip = false
  return T.map((t, i) => {
    if (t.k === 'lit') return t.t
    if (t.k === 'ampm') return (d.getUTCHours() < 12 ? t.t.split('/')[0] : t.t.split('/')[1])
    if (t.k === 'elapsed') { const n = Math.floor(total / { h: 3600, m: 60, s: 1 }[t.t[0]] + 1e-9); return String(n).padStart(t.t.length, '0') }
    if (t.k === 'date') {
      const L = t.t.length
      if (t.t[0] === 'y') return L < 3 ? two(d.getUTCFullYear() % 100) : String(d.getUTCFullYear())
      if (t.t[0] === 'd') return L === 1 ? String(d.getUTCDate()) : L === 2 ? two(d.getUTCDate()) : L === 3 ? DAYS[d.getUTCDay()].slice(0, 3) : DAYS[d.getUTCDay()]
      if (t.t[0] === 'h') { const h = ampm ? d.getUTCHours() % 12 || 12 : d.getUTCHours(); return L > 1 ? two(h) : String(h) }
      if (t.t[0] === 's') return L > 1 ? two(d.getUTCSeconds()) : String(d.getUTCSeconds())
      if (t.minutes) return L > 1 ? two(d.getUTCMinutes()) : String(d.getUTCMinutes())
      return L === 1 ? String(d.getUTCMonth() + 1) : L === 2 ? two(d.getUTCMonth() + 1) : L === 4 ? MONTHS[d.getUTCMonth()] : L === 5 ? MONTHS[d.getUTCMonth()][0] : MONTHS[d.getUTCMonth()].slice(0, 3)
    }
    if (t.k === '.' && zeros && smallest) { skip = true; return '.' + String(Math.round((total % 1) * unit)).padStart(zeros, '0') }
    if (t.k === 'digit') return skip ? '' : t.t
    return t.k === '/' || t.k === ',' || t.k === '.' ? t.k : ''
  }).join('')
}

const passes = (v, [op, n]) => ({ '<': v < n, '>': v > n, '<=': v <= n, '>=': v >= n, '=': v === n, '<>': v !== n })[op]
/** A value shown through a format code: { text, color } (colour from codes such as [Red], else null). */
export function format(v, code) {
  const S = compile(code || 'General')
  if (typeof v !== 'number') {
    const sec = S.length > 3 ? S[3] : S.length === 1 && S[0].kind === 'text' ? S[0] : null
    return sec ? { text: sec.tokens.map(t => (t.k === 'text' ? String(v) : t.t ?? '')).join(''), color: sec.color } : { text: String(v), color: null }
  }
  if (!Number.isFinite(v)) return { text: '#NUM!', color: null }
  let sec
  let minus = v < 0
  if (S.slice(0, 2).some(s => s.test)) {
    sec = S.slice(0, 3).find(s => s.test && passes(v, s.test)) || S.slice(0, 3).find(s => !s.test) || S[0]
    if (sec.test && sec.test[1] <= 0 && sec.test[0][0] === '<') minus = false
  } else if (v < 0 && S.length > 1) { sec = S[1]; minus = false } else if (v === 0 && S.length > 2) sec = S[2]
  else sec = S[0]
  const { kind, color } = sec
  if (kind === 'date') return { text: v < 0 ? '########' : dateText(sec, v), color }
  if (kind === 'text') return { text: sec.tokens.map(t => (t.k === 'text' ? general(v) : t.t ?? '')).join(''), color }
  if (kind === 'general') return { text: (minus ? '-' : '') + sec.tokens.map(t => (t.k === 'general' ? general(Math.abs(v)) : t.k === '%' ? '%' : t.t ?? t.k)).join(''), color }
  if (kind === 'fraction') return { text: (minus ? '-' : '') + fractionText(sec, v), color }
  if (kind === 'literal') return { text: (minus && sec.tokens.length ? '-' : '') + sec.tokens.map(t => t.t ?? t.k).join(''), color }
  const n = numberText(sec, v)
  return { text: (minus && !n.zero ? '-' : '') + n.text, color }
}
/** Whether a code shows dates or times. */
export const isDateCode = code => compile(code || 'General')[0].kind === 'date'

// ---------- the simple formats the ribbon offers, as codes ----------
const dec = n => (n ? '.' + '0'.repeat(n) : '')
/** The format code of a cell style ({ fmt, dec, cur, code }). */
export function codeOf(s = {}) {
  const d = s.dec ?? 2
  const cur = `"${s.cur || '$'}"`
  switch (s.fmt) {
    case 'custom': return s.code || 'General'
    case 'number': return '#,##0' + dec(d)
    case 'currency': return `${cur}#,##0${dec(d)}`
    case 'accounting': return `${cur}#,##0${dec(d)};(${cur}#,##0${dec(d)})`
    case 'percent': return `0${dec(s.dec ?? 0)}%`
    case 'scientific': return `0${dec(d)}E+00`
    case 'fraction': return '# ??/??'
    case 'date': return 'yyyy-mm-dd'
    case 'longdate': return 'd mmmm yyyy'
    case 'time': return 'hh:mm'
    case 'datetime': return 'yyyy-mm-dd hh:mm'
    case 'text': return '@'
    default: return s.dec != null ? '0' + dec(s.dec) : 'General'
  }
}
// Excel's built-in format numbers (14 is "the short date of this computer").
const BUILTIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0;-"$"#,##0', 6: '"$"#,##0;[Red]-"$"#,##0', 7: '"$"#,##0.00;-"$"#,##0.00', 8: '"$"#,##0.00;[Red]-"$"#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm',
  37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@' }
/** The style for a number format read from a file: one of the ribbon's formats when it is exactly that, else custom. */
export function styleOfCode(id, code) {
  if (id === 14 && !code) return { fmt: 'date', sys: true }
  code ||= BUILTIN[id]
  if (!code || /^general$/i.test(code)) return {}
  const places = m => (m ? m.length - 1 : 0)
  let m
  if ((m = /^0(\.0+)?$/.exec(code))) return { dec: places(m[1]) }
  if ((m = /^#,##0(\.0+)?$/.exec(code))) return { fmt: 'number', dec: places(m[1]) }
  if ((m = /^0(\.0+)?%$/.exec(code))) return { fmt: 'percent', dec: places(m[1]) }
  if ((m = /^0(\.0+)?E\+00$/.exec(code))) return { fmt: 'scientific', dec: places(m[1]) }
  if ((m = /^(?:"([^"]{1,4})"|([$₹€£¥]))#,##0(\.0+)?$/.exec(code))) return { fmt: 'currency', cur: m[1] || m[2], dec: places(m[3]) }
  if ((m = /^"([^"]{1,4})"#,##0(\.0+)?;\("\1"#,##0\2?\)$/.exec(code))) return { fmt: 'accounting', cur: m[1], dec: places(m[2]) }
  const same = ['date', 'longdate', 'time', 'datetime', 'fraction', 'text'].find(fmt => codeOf({ fmt }) === code.toLowerCase())
  return same ? { fmt: same } : { fmt: 'custom', code }
}
/** The same custom code with another number of decimals (Increase/Decrease decimals). */
export function withDecimals(code, by) {
  return code.replace(/([0#?])(\.([0#?]+))?(?=[^0#?.]*(;|$))/g, (all, d, _, places = '') => { const n = Math.max(0, Math.min(10, places.length + by)); return d + (n ? '.' + '0'.repeat(n) : '') })
}
