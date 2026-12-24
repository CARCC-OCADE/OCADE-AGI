// Office Open XML on the device: .xlsx, .docx and .pptx written from OCADE's own models and read back, with no
// library. Files are ZIPs (docs.js zip()); reading inflates with the browser's DecompressionStream.
import { zip } from './docs.js'
import { key, unkey, newSheet, literal, display, Calc, filteredRows, needsArray } from './office-book.js'
import { addr, parseAddr, parseRange, colName, isErr, ERR, shift, tokenize, quoteSheet, FUNCTIONS } from './office-formula.js'
import { codeOf, styleOfCode, isDateCode } from './office-format.js'
import { cssOf } from './office-doc.js'
import { animGroups } from './office-slides.js'
import { chartSvg, svgToPng } from './office-chart.js'

export const esc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
const rels = list => XML + `<Relationships xmlns="${PKG}">` + list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${type.startsWith('http') ? type : REL + '/' + type}" Target="${esc(target)}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('') + '</Relationships>'

/** Reads every entry of a ZIP: Map(name -> Uint8Array). Caps what unpacks. */
export async function unzip(buffer, want = () => true) {
  const view = new DataView(buffer)
  let end = -1
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65_557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) {
    // The signature of the formats before 2007, which Office also wraps around files with a password.
    if (buffer.byteLength > 8 && view.getUint32(0) === 0xd0cf11e0) throw new Error('this file has a password or an old format. Open it in Office, remove the password and save it as .xlsx, .docx or .pptx')
    throw new Error('this file is damaged or is not an Office file')
  }
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const out = new Map()
  let total = 0
  for (let n = 0; n < count && at + 46 <= buffer.byteLength; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLen = view.getUint16(at + 28, true)
    const extra = view.getUint16(at + 30, true)
    const note = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLen))
    at += 46 + nameLen + extra + note
    if (!want(name) || name.endsWith('/')) continue
    total += size
    if (total > 120 * 2 ** 20) throw new Error('this file is too large to open here')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = new Uint8Array(buffer, start, packed)
    if (method === 0) out.set(name, data.slice())
    else if (method === 8) out.set(name, new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()))
  }
  return out
}
const text = bytes => new TextDecoder().decode(bytes)
const xmlDoc = s => new DOMParser().parseFromString(s, 'application/xml')
const byTag = (node, tag) => [...node.getElementsByTagName(tag)]
/** Elements by name whatever prefix the program that wrote the file chose. */
const tags = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : [])
const tagOf = (node, name) => (node ? node.getElementsByTagNameNS('*', name)[0] : undefined)
const childOf = (node, name) => { for (let c = node?.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c; return undefined }
const relId = (node, name = 'id') => [...(node?.attributes || [])].find(a => a.localName === name && a.name !== name)?.value ?? null
const yes = v => v === '1' || v === 'true'
const dataUrl = (name, bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return `data:image/${/\.png$/i.test(name) ? 'png' : /\.gif$/i.test(name) ? 'gif' : 'jpeg'};base64,${btoa(s)}` }
const joinPath = (base, target) => { const out = []; for (const x of (target.startsWith('/') ? target.slice(1) : base.replace(/[^/]+$/, '') + target).split('/')) x === '..' ? out.pop() : x !== '.' && out.push(x); return out.join('/') }
/** A part's relationships: [{ id, type, target }], with targets as paths in the file. */
const relationsOf = (files, path) => { const p = path.replace(/([^/]+)$/, '_rels/$1.rels'); return files.has(p) ? tags(xmlDoc(text(files.get(p))), 'Relationship').map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type').split('/').pop(), external: r.getAttribute('TargetMode') === 'External', target: r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : joinPath(path, r.getAttribute('Target')) })) : [] }

// ================= XLSX =================
const PX = 9525 // English Metric Units in a pixel
const PAPERS = { A4: 9, Letter: 1, Legal: 5, A3: 8, A5: 11 }
const MARGINS = { normal: [0.7, 0.75], wide: [1, 1], narrow: [0.25, 0.75] }
// Functions newer than the file format carry a prefix in it; Excel shows #NAME? without one.
const NEWER = new Set('ACOT AGGREGATE ARABIC BASE BITAND BITOR BITXOR BITLSHIFT BITRSHIFT COMBINA CONCAT COT CSC DAYS DECIMAL ENCODEURL FORMULATEXT GAMMA IFNA IFS ISFORMULA ISOWEEKNUM MAXIFS MINIFS MUNIT NUMBERVALUE PDURATION RRI SEC SHEET SHEETS SWITCH TEXTJOIN UNICHAR UNICODE XOR ARRAYTOTEXT BYCOL BYROW CHOOSECOLS CHOOSEROWS DROP EXPAND HSTACK ISOMITTED LAMBDA LET MAKEARRAY MAP PERCENTOF RANDARRAY REDUCE REGEXEXTRACT REGEXREPLACE REGEXTEST SCAN SEQUENCE SINGLE SORTBY TAKE TEXTAFTER TEXTBEFORE TEXTSPLIT TOCOL TOROW UNIQUE VALUETOTEXT VSTACK WRAPCOLS WRAPROWS XLOOKUP XMATCH ANCHORARRAY'.split(' '))
const PLAIN_DOT = new Set(['ERROR.TYPE', 'NETWORKDAYS.INTL', 'WORKDAY.INTL'])
/** A formula as the file stores it: prefixes on newer functions and on names made by LET and LAMBDA. */
export function toFile(formula) {
  let list
  try { list = tokenize(formula) } catch { return formula }
  const own = new Set()
  if (list.some(x => x.kind === 'fn' && /^(LET|LAMBDA)$/i.test(x.text))) list.forEach((x, i) => { if (x.kind === 'name' && list[i + 1]?.text === ',' && /^[(,]$/.test(list[i - 1]?.text)) own.add(x.text.toUpperCase()) })
  let out = ''
  let at = 0
  list.forEach((x, i) => {
    let s = null
    const name = x.text.toUpperCase()
    if (x.kind === 'fn') { if (own.has(name)) s = '_xlpm.' + x.text; else if (name === 'FILTER' || name === 'SORT') s = '_xlfn._xlws.' + name; else if (NEWER.has(name) || (name.includes('.') && FUNCTIONS.includes(name) && !PLAIN_DOT.has(name))) s = '_xlfn.' + name } else if (x.kind === 'name' && own.has(name)) s = '_xlpm.' + x.text
    else if (x.kind === 'struct') s = x.text.replace(/\[@([^\]]*)\]/, (_, c) => (c ? `[[#This Row],[${c.replace(/^\[|\]$/g, '')}]]` : '[#This Row]'))
    else if (x.text === '#' && list[i - 1]?.kind === 'ref') { const r = list[i - 1]; out = out.slice(0, out.length - (at - r.from)) + `_xlfn.ANCHORARRAY(${r.text})`; at = x.to; return }
    if (s != null) { out += formula.slice(at, x.from) + s; at = x.to }
  })
  return out + formula.slice(at)
}
/** The other way: what a person types and reads. */
export const fromFile = f => f.replace(/_xl(fn|ws|pm|udf)\./g, '').replace(/\bANCHORARRAY\(([^()]+)\)/g, '$1#').replace(/\bSINGLE\(([^()]+)\)/g, '@$1').replace(/\[\[#This Row\],\[([^\]]*)\]\]/g, (_, c) => (/^[\w]+$/.test(c) ? `[@${c}]` : `[@[${c}]]`))

const argb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); return m ? 'FF' + m[1].toUpperCase() : null }

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
/** One chart as a DrawingML chart part whose series point at the sheet (with cached values for readers). */
function chartXml(ch, sheet, g, calc, abs) {
  const v = (r, c) => calc.value(sheet.name, r, c)
  const header = typeof v(g.r1, g.c2) !== 'number'
  const labelCol = g.c2 > g.c1 && typeof v(g.r1 + (header ? 1 : 0), g.c1) !== 'number'
  const r0 = g.r1 + (header ? 1 : 0)
  const c0 = g.c1 + (labelCol ? 1 : 0)
  const n = g.r2 - r0 + 1
  const strCache = list => `<c:strCache><c:ptCount val="${list.length}"/>${list.map((t, i) => `<c:pt idx="${i}"><c:v>${esc(t)}</c:v></c:pt>`).join('')}</c:strCache>`
  const numCache = list => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${list.length}"/>${list.map((x, i) => (typeof x === 'number' ? `<c:pt idx="${i}"><c:v>${x}</c:v></c:pt>` : '')).join('')}</c:numCache>`
  const labels = Array.from({ length: n }, (_, i) => (labelCol ? display(v(r0 + i, g.c1)) : String(i + 1)))
  const scatter = ch.type === 'scatter'
  const sers = []
  for (let c = c0; c <= g.c2; c++) {
    const i = c - c0
    const values = Array.from({ length: n }, (_, k) => v(r0 + k, c))
    const tx = header ? `<c:tx><c:strRef><c:f>${esc(abs(sheet, g.r1, c))}</c:f>${strCache([display(v(g.r1, c))])}</c:strRef></c:tx>` : ''
    const cat = labelCol ? `<c:strRef><c:f>${esc(abs(sheet, r0, g.c1, g.r2, g.c1))}</c:f>${strCache(labels)}</c:strRef>` : `<c:strLit>${strCache(labels).slice('<c:strCache>'.length, -'</c:strCache>'.length)}</c:strLit>`
    const val = `<c:numRef><c:f>${esc(abs(sheet, r0, c, g.r2, c))}</c:f>${numCache(values)}</c:numRef>`
    sers.push(`<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}${scatter ? `<c:marker><c:symbol val="circle"/></c:marker><c:xVal>${cat}</c:xVal><c:yVal>${val}</c:yVal><c:smooth val="0"/>` : `${ch.type === 'line' ? '<c:marker><c:symbol val="circle"/></c:marker>' : ''}<c:cat>${cat}</c:cat><c:val>${val}</c:val>${ch.type === 'line' ? '<c:smooth val="0"/>' : ''}`}</c:ser>`)
  }
  const axIds = '<c:axId val="111"/><c:axId val="222"/>'
  const plot = {
    column: `<c:barChart><c:barDir val="col"/><c:grouping val="${ch.stack || 'clustered'}"/><c:varyColors val="0"/>${sers.join('')}<c:gapWidth val="150"/>${ch.stack ? '<c:overlap val="100"/>' : ''}${axIds}</c:barChart>`,
    bar: `<c:barChart><c:barDir val="bar"/><c:grouping val="${ch.stack || 'clustered'}"/><c:varyColors val="0"/>${sers.join('')}<c:gapWidth val="150"/>${ch.stack ? '<c:overlap val="100"/>' : ''}${axIds}</c:barChart>`,
    line: `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers.join('')}<c:marker val="1"/>${axIds}</c:lineChart>`,
    area: `<c:areaChart><c:grouping val="${ch.stack || 'standard'}"/><c:varyColors val="0"/>${sers.join('')}${axIds}</c:areaChart>`,
    pie: `<c:pieChart><c:varyColors val="1"/>${sers.slice(0, 1).join('')}<c:firstSliceAng val="0"/></c:pieChart>`,
    doughnut: `<c:doughnutChart><c:varyColors val="1"/>${sers.slice(0, 1).join('')}<c:firstSliceAng val="0"/><c:holeSize val="50"/></c:doughnutChart>`,
    scatter: `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${sers.join('')}${axIds}</c:scatterChart>`
  }[ch.type] || ''
  const hor = ch.type === 'bar'
  const axes = ['pie', 'doughnut'].includes(ch.type) ? '' : scatter
    ? `<c:valAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:crossAx val="222"/><c:crosses val="autoZero"/></c:valAx><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="1"/><c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx>`
    : `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${hor ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${hor ? 'b' : 'l'}"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="1"/><c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx>`
  const title = ch.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${esc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>'
  return XML + `<c:chartSpace xmlns:c="${C}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart>${title}<c:plotArea><c:layout/>${plot}${axes}</c:plotArea><c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
}

/** A workbook (office-book.js) as an .xlsx Blob: values, formulas with cached results, styles, widths, merges, freeze panes. */
export function writeXlsx(book, calc) {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>']
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']
  const numFmts = new Map()
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  const xfIndex = new Map([['{}', 0]])
  const styleId = s => {
    if (!s) return 0
    const sig = JSON.stringify(s)
    if (xfIndex.has(sig)) return xfIndex.get(sig)
    const font = `<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.st ? '<strike/>' : ''}${s.u ? '<u/>' : ''}<sz val="${s.size || 11}"/>${argb(s.color) ? `<color rgb="${argb(s.color)}"/>` : ''}<name val="${esc(s.font || 'Calibri')}"/></font>`
    let fontId = fonts.indexOf(font)
    if (fontId < 0) { fonts.push(font); fontId = fonts.length - 1 }
    let fillId = 0
    if (argb(s.fill)) { const f = `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`; fillId = fills.indexOf(f); if (fillId < 0) { fills.push(f); fillId = fills.length - 1 } }
    let borderId = 0
    if (s.border) { const side = t => { const one = s.border === true ? ['thin', '#000000'] : s.border[t[0]]; return one ? `<${t} style="${one[0]}"><color rgb="${argb(one[1]) || 'FF000000'}"/></${t}>` : `<${t}/>` }; const b = `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`; borderId = borders.indexOf(b); if (borderId < 0) { borders.push(b); borderId = borders.length - 1 } }
    let fmtId = 0
    const code = s.sys ? null : codeOf(s)
    if (s.sys) fmtId = 14
    else if (code !== 'General') { fmtId = { '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '0.00E+00': 11, '@': 49, 0: 1, '0.00': 2 }[code] ?? 0; if (!fmtId) { if (!numFmts.has(code)) numFmts.set(code, 166 + numFmts.size); fmtId = numFmts.get(code) } }
    const align = s.align || s.valign || s.wrap || s.indent || s.rot ? `<alignment${s.align ? ` horizontal="${s.align}"` : ''}${s.valign ? ` vertical="${s.valign === 'middle' ? 'center' : s.valign}"` : ''}${s.rot ? ` textRotation="${s.rot < 0 ? 90 - s.rot : s.rot}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent ? ` indent="${s.indent}"` : ''}/>` : ''
    xfs.push(`<xf numFmtId="${fmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${fmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`)
    xfIndex.set(sig, xfs.length - 1)
    return xfs.length - 1
  }
  const strings = []
  const stringIndex = new Map()
  const plain = s => `<si><t xml:space="preserve">${esc(s)}</t></si>`
  const sst = (s, rich) => { const x = rich ? `<si>${rich}</si>` : s; if (!stringIndex.has(x)) { stringIndex.set(x, strings.length); strings.push(rich ? x : plain(s)) } return stringIndex.get(x) }
  // Parts beyond the cells: charts (DrawingML), notes (comments + VML), conditional formats (dxf styles).
  const dxfs = []
  const dxf = rule => { dxfs.push(`<dxf>${argb(rule.color) || rule.bold || rule.italic ? `<font>${rule.bold ? '<b/>' : ''}${rule.italic ? '<i/>' : ''}${argb(rule.color) ? `<color rgb="${argb(rule.color)}"/>` : ''}</font>` : ''}${argb(rule.fill) ? `<fill><patternFill patternType="solid"><bgColor rgb="${argb(rule.fill)}"/></patternFill></fill>` : ''}</dxf>`); return dxfs.length - 1 }
  const parts = {}
  const types = []
  const sheetRels = []
  const defined = Object.entries(book.names || {}).map(([k, v]) => `<definedName name="${esc(k)}">${esc(toFile(String(v).replace(/^=/, '')))}</definedName>`)
  const media = []
  let tables = 0
  let charts = 0
  let priority = 1
  const quote = quoteSheet
  const abs = (sheet, r1, c1, r2 = r1, c2 = c1) => `${quote(sheet.name)}!$${colName(c1)}$${r1 + 1}` + (r2 !== r1 || c2 !== c1 ? `:$${colName(c2)}$${r2 + 1}` : '')
  const sheetXml = book.sheets.map((sheet, si) => {
    const myRels = []
    sheetRels.push(myRels)
    const F = sheet.filter
    const hiddenRows = new Set(filteredRows(sheet, calc))
    const lastRow = F ? Math.max(F.r, F.r2 ?? calc.bounds(sheet.name).rows - 1) : 0
    const level = (axis, i) => (sheet.groups || []).filter(g => g.axis === axis && i >= g.a && i <= g.b).length
    const rows = new Map()
    for (const k in sheet.cells) { const { r, c } = unkey(k); if (!rows.has(r)) rows.set(r, []); rows.get(r).push(c) }
    for (const r in sheet.rows) if (!rows.has(+r)) rows.set(+r, [])
    for (const g of sheet.groups || []) if (g.axis === 'row') for (let r = g.a; r <= g.b; r++) if (!rows.has(r)) rows.set(r, [])
    // Cells that array formulas filled carry their values, so that readers which do not calculate show them.
    const filled = new Map()
    for (const [id, arr] of calc.arrays) if (id.slice(0, id.lastIndexOf('!')) === sheet.name) { const p = unkey(id.slice(id.lastIndexOf('!') + 1)); arr.forEach((row, i) => row.forEach((v, j) => { if (i || j) { filled.set(key(p.r + i, p.c + j), v); if (!rows.has(p.r + i)) rows.set(p.r + i, []); if (!sheet.cells[key(p.r + i, p.c + j)]) rows.get(p.r + i).push(p.c + j) } })) }
    const body = [...rows.keys()].sort((a, b) => a - b).map(r => {
      const cs = rows.get(r).sort((a, b) => a - b).map(c => {
        const cell = sheet.cells[key(r, c)] || {}
        const ref = addr(r, c)
        const s = styleId(cell.s)
        const sAttr = s ? ` s="${s}"` : ''
        const raw = cell.v
        if (filled.has(key(r, c))) { const v = filled.get(key(r, c)) ?? 0; return typeof v === 'number' ? `<c r="${ref}"${sAttr}><v>${v}</v></c>` : typeof v === 'boolean' ? `<c r="${ref}"${sAttr} t="b"><v>${+v}</v></c>` : `<c r="${ref}"${sAttr} t="${isErr(v) ? 'e' : 'str'}"><v>${esc(isErr(v) ? v.error : v)}</v></c>` }
        if (typeof raw === 'string' && raw[0] === '=' && raw.length > 1) {
          const v = calc.value(sheet.name, r, c)
          const arr = calc.arrays.get(sheet.name + '!' + key(r, c))
          const f = `<f${arr || needsArray(calc.ast(raw.slice(1))) ? ` t="array" ref="${ref}${arr ? ':' + addr(r + arr.length - 1, c + arr[0].length - 1) : ''}"` : ''}>${esc(toFile(raw.slice(1)))}</f>`
          if (typeof v === 'number') return `<c r="${ref}"${sAttr}>${f}<v>${v}</v></c>`
          if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b">${f}<v>${+v}</v></c>`
          if (isErr(v)) return `<c r="${ref}"${sAttr} t="e">${f}<v>${esc(/^#(CIRCULAR|SPILL|CALC)!$/.test(v.error) ? '#VALUE!' : v.error)}</v></c>`
          return `<c r="${ref}"${sAttr} t="str">${f}<v>${esc(v ?? '')}</v></c>`
        }
        const v = literal(raw)
        if (v == null || v === '') return s ? `<c r="${ref}"${sAttr}/>` : ''
        if (typeof v === 'number') return `<c r="${ref}"${sAttr}><v>${v}</v></c>`
        if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b"><v>${+v}</v></c>`
        if (isErr(v)) return `<c r="${ref}"${sAttr} t="e"><v>${esc(v.error)}</v></c>`
        return `<c r="${ref}"${sAttr} t="s"><v>${sst(String(v), cell.rt?.t === String(v) ? cell.rt.x : null)}</v></c>`
      }).join('')
      const h = sheet.rows[r]
      return `<row r="${r + 1}"${h === 0 || hiddenRows.has(r) ? ' hidden="1"' : h ? ` ht="${(h * 0.75).toFixed(2)}" customHeight="1"` : ''}${level('row', r) ? ` outlineLevel="${Math.min(7, level('row', r))}"` : ''}>${cs}</row>`
    }).join('')
    const grouped = (sheet.groups || []).filter(g => g.axis === 'col').flatMap(g => Array.from({ length: g.b - g.a + 1 }, (_, i) => g.a + i))
    const cols = [...new Set([...Object.keys(sheet.cols).map(Number), ...grouped])].sort((a, b) => a - b).map(c => level('col', c) ? `<col min="${c + 1}" max="${c + 1}" width="${((sheet.cols[c] || 100) / 7).toFixed(2)}" customWidth="1" outlineLevel="${Math.min(7, level('col', c))}"${sheet.cols[c] === 0 ? ' hidden="1"' : ''}/>` : sheet.cols[c] === 0 ? `<col min="${c + 1}" max="${c + 1}" width="0" hidden="1" customWidth="1"/>` : `<col min="${c + 1}" max="${c + 1}" width="${(sheet.cols[c] / 7).toFixed(2)}" customWidth="1"/>`).join('')
    const f = sheet.freeze || {}
    const pane = f.r || f.c ? `<pane${f.c ? ` xSplit="${f.c}"` : ''}${f.r ? ` ySplit="${f.r}"` : ''} topLeftCell="${addr(f.r || 0, f.c || 0)}" activePane="${f.r && f.c ? 'bottomRight' : f.r ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : ''
    const merges = sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${addr(m.r1, m.c1)}:${addr(m.r2, m.c2)}"/>`).join('')}</mergeCells>` : ''
    const rule1 = v => (v == null || v === '' ? '' : String(v)[0] === '=' ? toFile(String(v).slice(1)) : String(v))
    const validations = sheet.valid.length ? `<dataValidations count="${sheet.valid.length}">${sheet.valid.map(v => {
      const kind = v.list || v.from ? 'list' : v.kind
      const one = v.list ? `"${v.list.join(',').slice(0, 255)}"` : rule1(v.from ?? v.a)
      return `<dataValidation type="${kind}"${kind === 'list' || kind === 'custom' ? '' : ` operator="${v.op}"`} allowBlank="1" showInputMessage="1" showErrorMessage="1"${v.err ? ` error="${esc(v.err)}"` : ''}${v.ask ? ` prompt="${esc(v.ask)}"` : ''} sqref="${esc(v.range)}"><formula1>${esc(one)}</formula1>${v.b != null && v.b !== '' ? `<formula2>${esc(rule1(v.b))}</formula2>` : ''}</dataValidation>`
    }).join('')}</dataValidations>` : ''
    const linked = Object.entries(sheet.cells).filter(([, c]) => c.l).map(([k, c]) => ({ ...unkey(k), l: c.l }))
    linked.forEach((x, i) => { if (x.l[0] !== '#') myRels.push([`rIdH${i + 1}`, 'hyperlink', x.l, 'External']) })
    const hyperlinks = linked.length ? `<hyperlinks>${linked.map((x, i) => `<hyperlink ref="${addr(x.r, x.c)}" ${x.l[0] === '#' ? `location="${esc(x.l.slice(1))}"` : `r:id="rIdH${i + 1}"`}/>`).join('')}</hyperlinks>` : ''
    const pg = sheet.page
    const mg = pg?.m || (pg && MARGINS[pg.margins] ? [MARGINS[pg.margins][0], MARGINS[pg.margins][0], MARGINS[pg.margins][1], MARGINS[pg.margins][1]] : null)
    const printing = pg ? `${pg.grid ? '<printOptions gridLines="1"/>' : ''}${mg ? `<pageMargins left="${mg[0]}" right="${mg[1]}" top="${mg[2]}" bottom="${mg[3]}" header="0.3" footer="0.3"/>` : ''}<pageSetup paperSize="${PAPERS[pg.size] || 9}" orientation="${pg.orientation || 'portrait'}"${pg.fit ? ' fitToHeight="0"' : ''}/>${pg.head || pg.foot ? `<headerFooter>${pg.head ? `<oddHeader>${esc(pg.head)}</oddHeader>` : ''}${pg.foot ? `<oddFooter>${esc(pg.foot)}</oddFooter>` : ''}</headerFooter>` : ''}` : ''
    if (pg?.area) { const g = parseRange(pg.area); if (g) defined.push(`<definedName name="_xlnm.Print_Area" localSheetId="${si}">${esc(abs(sheet, g.r1, g.c1, g.r2, g.c2))}</definedName>`) }
    if (pg?.titles) { const [a, b = a] = pg.titles.split(':'); defined.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${si}">${esc(`${quote(sheet.name)}!$${a}:$${b}`)}</definedName>`) }
    const protection = sheet.protected ? '<sheetProtection sheet="1" objects="1" scenarios="1"/>' : ''
    // AutoFilter: the shown values of each filtered column, and the hidden rows marked above.
    let autoFilter = ''
    if (F) {
      const ref = `${addr(F.r, F.c1)}:${addr(lastRow, F.c2)}`
      if (!F.table) defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${si}" hidden="1">${esc(abs(sheet, F.r, F.c1, lastRow, F.c2))}</definedName>`)
      const colsXml = Object.entries(F.hide || {}).filter(([, h]) => h.length).map(([c, hide]) => {
        const shown = new Set()
        for (let r = F.r + 1; r <= lastRow; r++) { const t = display(calc.value(sheet.name, r, +c), sheet.cells[key(r, +c)]?.s); if (!hide.includes(t)) shown.add(t) }
        return `<filterColumn colId="${+c - F.c1}"><filters${shown.has('') ? ' blank="1"' : ''}>${[...shown].filter(Boolean).map(t => `<filter val="${esc(t)}"/>`).join('')}</filters></filterColumn>`
      }).join('')
      autoFilter = `<autoFilter ref="${ref}">${colsXml}</autoFilter>`
    }
    // Tables: a part each, with the filter buttons when they are the table's.
    const tableParts = (sheet.tables || []).map(tb => {
      const g = parseRange(tb.range)
      const n = ++tables
      const heads = []
      for (let c = g.c1; c <= g.c2; c++) { let h = tb.header === false ? 'Column' + (c - g.c1 + 1) : display(calc.value(sheet.name, g.r1, c), sheet.cells[key(g.r1, c)]?.s) || 'Column' + (c - g.c1 + 1); while (heads.some(x => x.toLowerCase() === h.toLowerCase())) h += '2'; heads.push(h) }
      const mine = F?.table === tb.name
      parts[`xl/tables/table${n}.xml`] = XML + `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${n}" name="${esc(tb.name)}" displayName="${esc(tb.name)}" ref="${tb.range}"${tb.header === false ? ' headerRowCount="0"' : ''}${tb.totals ? ' totalsRowCount="1"' : ''}>${mine ? autoFilter : tb.header === false ? '' : `<autoFilter ref="${addr(g.r1, g.c1)}:${addr(g.r2 - (tb.totals ? 1 : 0), g.c2)}"/>`}<tableColumns count="${heads.length}">${heads.map((h, i) => `<tableColumn id="${i + 1}" name="${esc(h).replace(/\n/g, '_x000a_')}"/>`).join('')}</tableColumns><tableStyleInfo name="${esc(tb.style || 'TableStyleMedium2')}" showFirstColumn="0" showLastColumn="0" showRowStripes="${tb.bands === false ? 0 : 1}" showColumnStripes="0"/></table>`
      types.push(`<Override PartName="/xl/tables/table${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`)
      myRels.push([`rIdT${n}`, 'table', `../tables/table${n}.xml`])
      return `<tablePart r:id="rIdT${n}"/>`
    })
    if (F?.table) autoFilter = ''
    const OPS = { '>': 'greaterThan', '<': 'lessThan', '>=': 'greaterThanOrEqual', '<=': 'lessThanOrEqual', '=': 'equal', '<>': 'notEqual', between: 'between' }
    const lit = v => (String(v)[0] === '=' ? toFile(String(v).slice(1)) : v !== '' && !Number.isNaN(Number(v)) ? String(Number(v)) : `"${String(v ?? '').replace(/"/g, '""')}"`)
    const cond = sheet.cond.map(rule => {
      const g = parseRange(rule.range)
      if (!g) return ''
      const tl = addr(g.r1, g.c1)
      const p = priority++
      const body = OPS[rule.op] ? `<cfRule type="cellIs" dxfId="${dxf(rule)}" priority="${p}" operator="${OPS[rule.op]}"><formula>${esc(lit(rule.a))}</formula>${rule.op === 'between' ? `<formula>${esc(lit(rule.b))}</formula>` : ''}</cfRule>`
        : rule.op === 'contains' ? `<cfRule type="containsText" dxfId="${dxf(rule)}" priority="${p}" operator="containsText" text="${esc(rule.a)}"><formula>${esc(`NOT(ISERROR(SEARCH(${lit(rule.a)},${tl})))`)}</formula></cfRule>`
          : rule.op === 'blank' ? `<cfRule type="containsBlanks" dxfId="${dxf(rule)}" priority="${p}"><formula>LEN(TRIM(${tl}))=0</formula></cfRule>`
            : rule.op === 'error' ? `<cfRule type="containsErrors" dxfId="${dxf(rule)}" priority="${p}"><formula>ISERROR(${tl})</formula></cfRule>`
              : rule.op === 'duplicate' ? `<cfRule type="duplicateValues" dxfId="${dxf(rule)}" priority="${p}"/>`
                : rule.op === 'formula' ? `<cfRule type="expression" dxfId="${dxf(rule)}" priority="${p}"><formula>${esc(toFile(String(rule.a).replace(/^=/, '')))}</formula></cfRule>`
                : rule.op === 'top' ? `<cfRule type="top10" dxfId="${dxf(rule)}" priority="${p}"${rule.bottom ? ' bottom="1"' : ''}${rule.percent ? ' percent="1"' : ''} rank="${+rule.a || 10}"/>`
                : rule.op === 'average' ? `<cfRule type="aboveAverage" dxfId="${dxf(rule)}" priority="${p}"${rule.bottom ? ' aboveAverage="0"' : ''}/>`
                : rule.op === 'raw' ? rule.xml.replace(/priority="\d+"/, `priority="${p}"`)
                : rule.op === 'scale' ? `<cfRule type="colorScale" priority="${p}"><colorScale>${(rule.stops || [{ type: 'min', color: '#f8696b' }, { type: 'max', color: '#63be7b' }]).map(s => `<cfvo type="${s.type}"${s.val != null ? ` val="${esc(s.val)}"` : ''}/>`).join('')}${(rule.stops || [{ color: '#f8696b' }, { color: '#63be7b' }]).map(s => `<color rgb="${argb(s.color)}"/>`).join('')}</colorScale></cfRule>`
                  : rule.op === 'bar' ? `<cfRule type="dataBar" priority="${p}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${argb(rule.fill) || 'FF638EC6'}"/></dataBar></cfRule>` : ''
      return body ? `<conditionalFormatting sqref="${esc(rule.range)}">${body}</conditionalFormatting>` : ''
    }).join('')
    // Charts: one drawing per sheet, one chart part per chart, series pointing at the sheet's cells.
    let drawing = ''
    if (sheet.charts.length || sheet.pics?.length) {
      const d = si + 1
      const anchors = []
      const drels = []
      const frame = i => `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame>`
      sheet.charts.forEach((ch, i) => {
        const g = parseRange(ch.range)
        if (!g) return
        const n = ++charts
        parts[`xl/charts/chart${n}.xml`] = chartXml(ch, book.sheets.find(s => s.name === ch.sheet) || sheet, g, calc, abs)
        types.push(`<Override PartName="/xl/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`)
        drels.push([`rId${i + 1}`, 'chart', `../charts/chart${n}.xml`])
        const at = ch.at || { c: g.c2 + 2, r: g.r1 + i * 18 }
        if (ch.w && ch.h) { anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${at.c}</xdr:col><xdr:colOff>${Math.round((at.dx || 0) * PX)}</xdr:colOff><xdr:row>${at.r}</xdr:row><xdr:rowOff>${Math.round((at.dy || 0) * PX)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(ch.w * PX)}" cy="${Math.round(ch.h * PX)}"/>${frame(i)}<xdr:clientData/></xdr:oneCellAnchor>`); return }
        anchors.push(`<xdr:twoCellAnchor><xdr:from><xdr:col>${at.c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${at.c + 8}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.r + 16}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${frame(i)}<xdr:clientData/></xdr:twoCellAnchor>`)
      })
      ;(sheet.pics || []).forEach((p, i) => {
        const m = /^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/.exec(book.media?.[p.img] || '')
        if (!m) return
        const file = `image${media.length + 1}.${m[1] === 'jpg' ? 'jpeg' : m[1]}`
        media.push([file, Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0))])
        drels.push([`rIdP${i + 1}`, 'image', '../media/' + file])
        anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${p.at.c}</xdr:col><xdr:colOff>${Math.round((p.at.dx || 0) * PX)}</xdr:colOff><xdr:row>${p.at.r}</xdr:row><xdr:rowOff>${Math.round((p.at.dy || 0) * PX)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(p.w * PX)}" cy="${Math.round(p.h * PX)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${500 + i}" name="Picture ${i + 1}" descr="${esc(p.alt || '')}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdP${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(p.w * PX)}" cy="${Math.round(p.h * PX)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`)
      })
      parts[`xl/drawings/drawing${d}.xml`] = XML + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${anchors.join('')}</xdr:wsDr>`
      parts[`xl/drawings/_rels/drawing${d}.xml.rels`] = rels(drels)
      types.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`)
      myRels.push(['rIdD', 'drawing', `../drawings/drawing${d}.xml`])
      drawing = '<drawing r:id="rIdD"/>'
    }
    // Cell notes: Excel's comments part, plus the VML that makes Excel draw them.
    let legacy = ''
    const notes = Object.entries(sheet.cells).filter(([, c]) => c.n || c.cm?.length).map(([k, c]) => ({ ...unkey(k), who: c.na || c.cm?.[0]?.who || 'OCADE', text: [c.n, ...(c.cm || []).map(m => `${m.who}: ${m.text}`)].filter(Boolean).join('\n') }))
    const authors = [...new Set(notes.map(n => n.who))]
    if (notes.length) {
      const d = si + 1
      parts[`xl/comments${d}.xml`] = XML + `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors>${authors.map(a => `<author>${esc(a)}</author>`).join('')}</authors><commentList>${notes.map(n => `<comment ref="${addr(n.r, n.c)}" authorId="${authors.indexOf(n.who)}"><text><r><t xml:space="preserve">${esc(n.text)}</t></r></text></comment>`).join('')}</commentList></comments>`
      parts[`xl/drawings/vmlDrawing${d}.vml`] = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${d}"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${notes.map((n, i) => `<v:shape id="_x0000_s${d * 1024 + i + 1}" type="#_x0000_t202" style="position:absolute;margin-left:59.25pt;margin-top:1.5pt;width:108pt;height:59.25pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${n.c + 1}, 15, ${n.r}, 2, ${n.c + 3}, 15, ${n.r + 4}, 16</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${n.r}</x:Row><x:Column>${n.c}</x:Column></x:ClientData></v:shape>`).join('')}</xml>`
      types.push(`<Override PartName="/xl/comments${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`)
      myRels.push(['rIdC', 'comments', `../comments${d}.xml`], ['rIdV', 'vmlDrawing', `../drawings/vmlDrawing${d}.vml`])
      legacy = '<legacyDrawing r:id="rIdV"/>'
    }
    // Sparklines live in an Excel 2010 extension.
    const sparks = (sheet.sparks || []).filter(sp => parseRange(sp.range) && parseAddr(sp.cell))
    const ext = sparks.length ? `<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${sparks.map(sp => `<x14:sparklineGroup${sp.type === 'column' ? ' type="column"' : sp.type === 'winLoss' ? ' type="stacked"' : ''} displayEmptyCellsAs="gap"${sp.type === 'line' ? ' markers="1"' : ''}><x14:colorSeries rgb="FF376092"/><x14:colorNegative rgb="FFD00000"/><x14:colorAxis rgb="FF000000"/><x14:colorMarkers rgb="FFD00000"/><x14:colorFirst rgb="FFD00000"/><x14:colorLast rgb="FFD00000"/><x14:colorHigh rgb="FFD00000"/><x14:colorLow rgb="FFD00000"/><x14:sparklines><x14:sparkline><xm:f>${esc(quote(sheet.name) + '!' + sp.range)}</xm:f><xm:sqref>${esc(sp.cell)}</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>`).join('')}</x14:sparklineGroups></ext></extLst>` : ''
    return XML + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">${sheet.color || pg?.fit ? `<sheetPr>${argb(sheet.color) ? `<tabColor rgb="${argb(sheet.color)}"/>` : ''}${pg?.fit ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>` : ''}<sheetViews><sheetView workbookViewId="0"${sheet.gridlines === false ? ' showGridLines="0"' : ''}${si === (book.active || 0) ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData>${protection}${autoFilter}${merges}${cond}${validations}${hyperlinks}${printing}${drawing}${legacy}${tableParts.length ? `<tableParts count="${tableParts.length}">${tableParts.join('')}</tableParts>` : ''}${ext}</worksheet>`
  })
  const fmts = numFmts.size ? `<numFmts count="${numFmts.size}">${[...numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join('')}</numFmts>` : ''
  const styles = XML + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${dxfs.length ? `<dxfs count="${dxfs.length}">${dxfs.join('')}</dxfs>` : ''}</styleSheet>`
  const files = {
    '[Content_Types].xml': XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + types.join('') + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', PKG + '/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(book.name)}</dc:title><dc:creator>OCADE</dc:creator></cp:coreProperties>`,
    'xl/workbook.xml': XML + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">${book.locked ? '<workbookProtection lockStructure="1"/>' : ''}<bookViews><workbookView activeTab="${Math.min(book.active || 0, book.sheets.length - 1)}"/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets>${defined.length ? `<definedNames>${defined.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([...book.sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${book.sheets.length + 1}`, 'styles', 'styles.xml'], [`rId${book.sheets.length + 2}`, 'sharedStrings', 'sharedStrings.xml']]),
    'xl/styles.xml': styles
  }
  sheetXml.forEach((x, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = x
    if (sheetRels[i].length) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rels(sheetRels[i])
  })
  Object.assign(files, parts)
  for (const [n, bytes] of media) files['xl/media/' + n] = bytes
  files['xl/sharedStrings.xml'] = XML + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.join('')}</sst>`
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** Colours of an Excel file: plain, from the theme with a tint, or from the old indexed palette. */
function excelColors(files) {
  const th = files.has('xl/theme/theme1.xml') ? xmlDoc(text(files.get('xl/theme/theme1.xml'))) : null
  const from = n => { const x = tagOf(th, n); return '#' + (tagOf(x, 'srgbClr')?.getAttribute('val') || tagOf(x, 'sysClr')?.getAttribute('lastClr') || '000000').toLowerCase() }
  const theme = th ? ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(from) : ['#ffffff', '#000000', '#eeece1', '#1f497d', '#4f81bd', '#c0504d', '#9bbb59', '#8064a2', '#4bacc6', '#f79646', '#0000ff', '#800080']
  const indexed = ['000000', 'ffffff', 'ff0000', '00ff00', '0000ff', 'ffff00', 'ff00ff', '00ffff']
  const tint = (c, t) => '#' + [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(t < 0 ? v * (1 + t) : v + (255 - v) * t).toString(16).padStart(2, '0') }).join('')
  return node => {
    if (!node) return null
    const rgb = node.getAttribute('rgb')
    if (rgb) return '#' + rgb.slice(-6).toLowerCase()
    const t = node.getAttribute('theme')
    if (t != null && theme[+t]) return tint(theme[+t], +(node.getAttribute('tint') || 0))
    const i = node.getAttribute('indexed')
    return i != null && +i < 64 && indexed[+i % 8] && +i < 16 ? '#' + indexed[+i % 8] : null
  }
}
/** The styles part: { cell: index -> style, rule: index -> what a conditional format adds, dates: Set of indexes }. */
function readStyles(files) {
  const color = excelColors(files)
  if (!files.has('xl/styles.xml')) return { cell: [], rule: [], color }
  const st = xmlDoc(text(files.get('xl/styles.xml')))
  const on = (node, name) => { const x = childOf(node, name); return !!x && !['0', 'false', 'none'].includes(x.getAttribute('val')) }
  const fontOf = f => {
    const s = {}
    if (!f) return s
    if (on(f, 'b')) s.b = true
    if (on(f, 'i')) s.i = true
    if (on(f, 'u')) s.u = true
    if (on(f, 'strike')) s.st = true
    const size = +childOf(f, 'sz')?.getAttribute('val')
    if (size && size !== 11) s.size = size
    const name = childOf(f, 'name')?.getAttribute('val')
    if (name && name !== 'Calibri') s.font = name
    const c = color(childOf(f, 'color'))
    if (c && c !== '#000000') s.color = c
    return s
  }
  const fonts = tags(tagOf(st, 'fonts'), 'font').map(fontOf)
  const fills = tags(tagOf(st, 'fills'), 'fill').map(f => { const p = childOf(f, 'patternFill'); if (p) return p.getAttribute('patternType') === 'none' ? null : color(childOf(p, 'fgColor')) || (p.getAttribute('patternType') === 'gray125' ? null : color(childOf(p, 'bgColor'))); return color(tagOf(f, 'color')) })
  const borders = tags(tagOf(st, 'borders'), 'border').map(b => {
    const out = {}
    for (const side of ['left', 'right', 'top', 'bottom']) { const n = childOf(b, side); const style = n?.getAttribute('style'); if (style && style !== 'none') out[side[0]] = [style, color(childOf(n, 'color')) || '#000000'] }
    const list = Object.values(out)
    return !list.length ? null : list.length === 4 && list.every(([s, c]) => s === 'thin' && c === '#000000') ? true : out
  })
  const codes = new Map(tags(tagOf(st, 'numFmts'), 'numFmt').map(n => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode')]))
  const cell = tags(tagOf(st, 'cellXfs'), 'xf').map(x => {
    const s = { ...fonts[+x.getAttribute('fontId')], ...styleOfCode(+x.getAttribute('numFmtId'), codes.get(+x.getAttribute('numFmtId'))) }
    const fill = fills[+x.getAttribute('fillId')]
    if (fill) s.fill = fill
    const border = borders[+x.getAttribute('borderId')]
    if (border) s.border = border
    const al = childOf(x, 'alignment')
    if (al) {
      const h = al.getAttribute('horizontal')
      if (h && h !== 'general') s.align = { centerContinuous: 'center', distributed: 'justify', fill: 'left' }[h] || h
      const v = al.getAttribute('vertical')
      if (v && v !== 'bottom') s.valign = v === 'center' ? 'middle' : v === 'top' ? 'top' : 'middle'
      if (yes(al.getAttribute('wrapText'))) s.wrap = true
      if (+al.getAttribute('indent')) s.indent = +al.getAttribute('indent')
      const rot = +al.getAttribute('textRotation')
      if (rot && rot <= 180) s.rot = rot > 90 ? 90 - rot : rot
    }
    return Object.keys(s).length ? s : null
  })
  const rule = tags(tagOf(st, 'dxfs'), 'dxf').map(d => { const f = fontOf(childOf(d, 'font')); const p = tagOf(childOf(d, 'fill'), 'patternFill'); const fill = color(childOf(p, 'bgColor')) || color(childOf(p, 'fgColor')); return { ...(f.color ? { color: f.color } : {}), ...(f.b ? { bold: true } : {}), ...(f.i ? { italic: true } : {}), ...(fill ? { fill } : {}) } })
  return { cell, rule, color }
}
const known = new Set(FUNCTIONS)
/** Formulas this app cannot work out: links into other files, functions it does not have. */
const beyond = f => /\[\d+\]/.test(f) || [...f.replace(/"[^"]*"/g, '').matchAll(/([A-Za-z_][\w.]*)\s*\(/g)].some(m => !known.has(m[1].toUpperCase()))
/** Text as it is typed: an apostrophe in front keeps "007", "=x" and "TRUE" text. */
const asText = s => (literal(s) !== s || s[0] === '=' || s[0] === "'" ? "'" + s : s)
/** A shared or inline string: its text, and its own XML when parts of it are formatted differently. */
function richText(si) {
  const runs = [...si.children].filter(n => n.localName === 'r')
  const t = runs.length ? runs.map(r => tags(r, 't').map(x => x.textContent).join('')).join('') : childOf(si, 't')?.textContent ?? ''
  return { t, x: runs.some(r => childOf(r, 'rPr')) ? runs.map(r => new XMLSerializer().serializeToString(r).replace(/ xmlns(:\w+)?="[^"]*"/g, '')).join('') : null }
}

/** An .xlsx file to a workbook: values, formulas, styles, sizes, rules, tables, pictures, charts, notes, page setup. */
export async function readXlsx(buffer, name = 'Book') {
  const files = await unzip(buffer, n => /^xl\/.+\.(xml|rels|png|jpe?g|gif)$/i.test(n) && !/^xl\/(pivotCache|externalLinks|printerSettings)\//.test(n))
  if (!files.has('xl/workbook.xml')) throw new Error('not an Excel workbook')
  const wb = xmlDoc(text(files.get('xl/workbook.xml')))
  const targets = new Map(relationsOf(files, 'xl/workbook.xml').map(r => [r.id, r.target]))
  const strings = files.has('xl/sharedStrings.xml') ? tags(xmlDoc(text(files.get('xl/sharedStrings.xml'))), 'si').map(richText) : []
  const styles = readStyles(files)
  const since1904 = yes(tagOf(wb, 'workbookPr')?.getAttribute('date1904'))
  const book = { kind: 'sheet', name, sheets: [], active: 0 }
  const filters = []
  for (const sh of tags(tagOf(wb, 'sheets'), 'sheet')) {
    const path = targets.get(relId(sh)) || `xl/worksheets/sheet${book.sheets.length + 1}.xml`
    const sheet = newSheet(sh.getAttribute('name') || 'Sheet' + (book.sheets.length + 1))
    if (/hidden/i.test(sh.getAttribute('state') || '')) sheet.hidden = true
    book.sheets.push(sheet)
    if (!files.has(path)) continue
    const doc = xmlDoc(text(files.get(path)))
    if (tagOf(doc, 'parsererror')) throw new Error('this workbook is damaged')
    const relations = relationsOf(files, path)
    const hidden = readCells(doc, sheet, { strings, styles, since1904 })
    readLayout(doc, sheet, hidden, styles, filters)
    readRules(doc, sheet, styles)
    for (const h of tags(tagOf(doc, 'hyperlinks'), 'hyperlink')) {
      const g = parseRange(h.getAttribute('ref') || '')
      const l = relations.find(r => r.id === relId(h))?.target || (h.getAttribute('location') ? '#' + h.getAttribute('location') : '')
      if (g && /^(https?:|mailto:|#)/i.test(l)) { const k = key(g.r1, g.c1); sheet.cells[k] = { ...(sheet.cells[k] || { v: '' }), l } }
    }
    for (const rel of relations) {
      if (!files.has(rel.target)) continue
      if (rel.type === 'comments') readNotes(xmlDoc(text(files.get(rel.target))), sheet)
      if (rel.type === 'drawing') readDrawing(files, rel.target, sheet, book)
      if (rel.type === 'table') {
        const x = xmlDoc(text(files.get(rel.target))).documentElement
        const g = parseRange(x.getAttribute('ref') || '')
        if (!g) continue
        const info = tagOf(x, 'tableStyleInfo')
        const tb = { name: x.getAttribute('displayName') || x.getAttribute('name'), range: `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`, style: info?.getAttribute('name') || '', ...(info && !yes(info.getAttribute('showRowStripes')) ? { bands: false } : {}), ...(x.getAttribute('headerRowCount') === '0' ? { header: false } : {}), ...(+x.getAttribute('totalsRowCount') ? { totals: true } : {}) }
        ;(sheet.tables ||= []).push(tb)
        const af = childOf(x, 'autoFilter')
        if (af && !sheet.filter) { sheet.filter = { r: g.r1, r2: g.r2 - (tb.totals ? 1 : 0), c1: g.c1, c2: g.c2, hide: {}, table: tb.name }; filters.push([sheet, af, hidden]) }
      }
    }
  }
  // Names, print areas and titles, structure protection, the sheet that was open.
  for (const dn of tags(tagOf(wb, 'definedNames'), 'definedName')) {
    const n = dn.getAttribute('name')
    const own = dn.getAttribute('localSheetId') == null ? null : book.sheets[+dn.getAttribute('localSheetId')]
    const ref = dn.textContent.replace(/^.*!/, '').replace(/\$/g, '')
    if (n === '_xlnm.Print_Area' && own && parseRange(ref)) pageOf(own).area = ref
    else if (n === '_xlnm.Print_Titles' && own) { const m = /!\$(\d+):\$(\d+)$/.exec(dn.textContent); if (m) pageOf(own).titles = m[1] === m[2] ? m[1] : `${m[1]}:${m[2]}` } else if (!/^_xlnm\./.test(n) && !book.names?.[n]) (book.names ||= {})[n] = fromFile(dn.textContent)
  }
  if (yes(tagOf(wb, 'workbookProtection')?.getAttribute('lockStructure'))) book.locked = true
  if (!book.sheets.length) book.sheets.push(newSheet('Sheet1'))
  const open = +(tagOf(wb, 'workbookView')?.getAttribute('activeTab') || 0)
  book.active = book.sheets[open] && !book.sheets[open].hidden ? open : Math.max(0, book.sheets.findIndex(s => !s.hidden))
  if (filters.length) { const calc = new Calc(book); for (const f of filters) readFilter(...f, calc) }
  return book
}
const pageOf = sheet => (sheet.page ||= { margins: 'normal', orientation: 'portrait', size: 'A4', grid: false, fit: false })

/** The cells of a sheet; returns the rows that are hidden. */
function readCells(doc, sheet, { strings, styles, since1904 }) {
  const shared = new Map() // Excel writes a filled-down formula once (t="shared") and refers to it by si
  const arrays = []
  const hidden = new Set()
  const dates = styles.cell.map(s => !!s && (['date', 'longdate', 'datetime'].includes(s.fmt) || (s.fmt === 'custom' && isDateCode(s.code))))
  let r = -1
  for (const row of tags(doc, 'row')) {
    r = row.getAttribute('r') ? +row.getAttribute('r') - 1 : r + 1
    const ht = +row.getAttribute('ht')
    if (yes(row.getAttribute('hidden'))) hidden.add(r)
    else if (ht && (yes(row.getAttribute('customHeight')) || Math.abs(ht - 15) > 1)) sheet.rows[r] = Math.round(ht / 0.75 * 100) / 100
    let at = -1
    for (let c = row.firstElementChild; c; c = c.nextElementSibling) {
      if (c.localName !== 'c') continue
      const p = c.getAttribute('r') ? parseAddr(c.getAttribute('r')) : { r, c: at + 1 }
      if (!p) continue
      at = p.c
      const t = c.getAttribute('t')
      let f = null
      let v = null
      let is = null
      for (let n = c.firstElementChild; n; n = n.nextElementSibling) if (n.localName === 'f') f = n; else if (n.localName === 'v') v = n.textContent; else if (n.localName === 'is') is = n
      const si = +c.getAttribute('s')
      const s = styles.cell[si] || null
      let formula = null
      if (f) {
        const kind = f.getAttribute('t')
        const id = f.getAttribute('si')
        if (kind === 'shared' && id != null && !f.textContent) { const m = shared.get(id); if (m) formula = shift(m.f, p.r - m.r, p.c - m.c) } else if (f.textContent && kind !== 'dataTable') formula = '=' + fromFile(f.textContent)
        if (kind === 'shared' && f.textContent) shared.set(id, { f: formula, r: p.r, c: p.c })
        if (kind === 'array' && f.getAttribute('ref')) arrays.push([p, parseRange(f.getAttribute('ref'))])
      }
      const value = t === 'b' ? yes(v) : t === 'e' ? ERR[v] || ERR['#VALUE!'] : t === 'str' ? v ?? '' : t === 's' || t === 'inlineStr' ? null : v == null || v === '' ? null : Number(v)
      const cell = {}
      if (formula) { cell.v = formula; if (value != null && beyond(formula)) cell.cv = { f: formula, v: value } } else if (t === 's' || t === 'inlineStr') { const x = t === 's' ? strings[+v] || { t: '' } : is ? richText(is) : { t: '' }; cell.v = asText(x.t); if (x.x) cell.rt = x } else if (t === 'str') cell.v = asText(v ?? '')
      else if (t === 'd') cell.v = v ?? ''
      else cell.v = t === 'b' ? (yes(v) ? 'TRUE' : 'FALSE') : t === 'e' ? v : v == null ? '' : since1904 && dates[si] ? String(+v + 1462) : String(Number(v))
      if (cell.v === '' && !s) continue
      if (s) cell.s = { ...s }
      sheet.cells[key(p.r, p.c)] = cell
    }
  }
  // What an array formula filled belongs to the formula, not to those cells.
  for (const [p, g] of arrays) if (g) for (let i = g.r1; i <= g.r2; i++) for (let j = g.c1; j <= g.c2; j++) if (i !== p.r || j !== p.c) { const k = key(i, j); if (sheet.cells[k]?.s) sheet.cells[k] = { v: '', s: sheet.cells[k].s }; else delete sheet.cells[k] }
  return hidden
}
/** Widths, groups, merges, frozen panes, tab colour, protection, the filter and the page setup. */
function readLayout(doc, sheet, hidden, styles, filters) {
  for (const col of tags(tagOf(doc, 'cols'), 'col')) {
    const w = +col.getAttribute('width')
    const [a, b] = [+col.getAttribute('min') - 1, Math.min(+col.getAttribute('max'), 1000) - 1]
    for (let c = a; c <= b; c++) if (yes(col.getAttribute('hidden'))) sheet.cols[c] = 0; else if (w) sheet.cols[c] = Math.round(w * 7)
    if (+col.getAttribute('outlineLevel')) (sheet.groups ||= []).push({ axis: 'col', a, b, ...(yes(col.getAttribute('hidden')) ? { collapsed: true } : {}) })
  }
  // Rows of each outline level make a group per run.
  const open = []
  for (const row of [...tags(doc, 'row'), null]) {
    const i = row ? +row.getAttribute('r') - 1 : Infinity
    const n = row ? +(row.getAttribute('outlineLevel') || 0) : 0
    while (open.length && (open.length > n || open.at(-1).b !== i - 1)) (sheet.groups ||= []).push(open.pop())
    for (const g of open) g.b = i
    while (open.length < n) open.push({ axis: 'row', a: i, b: i })
  }
  for (const m of tags(tagOf(doc, 'mergeCells'), 'mergeCell')) { const g = parseRange(m.getAttribute('ref')); if (g) sheet.merges.push(g) }
  const view = tagOf(doc, 'sheetView')
  const pane = childOf(view, 'pane')
  if (/^frozen/.test(pane?.getAttribute('state') || '')) sheet.freeze = { r: +(pane.getAttribute('ySplit') || 0), c: +(pane.getAttribute('xSplit') || 0) }
  if (view?.getAttribute('showGridLines') && !yes(view.getAttribute('showGridLines'))) sheet.gridlines = false
  const pr = tagOf(doc, 'sheetPr')
  const tab = styles.color(childOf(pr, 'tabColor'))
  if (tab) sheet.color = tab
  if (yes(tagOf(doc, 'sheetProtection')?.getAttribute('sheet'))) sheet.protected = true
  const root = doc.documentElement
  const af = childOf(root, 'autoFilter')
  const g = af && parseRange(af.getAttribute('ref') || '')
  if (g) { sheet.filter = { r: g.r1, r2: g.r2, c1: g.c1, c2: g.c2, hide: {} }; filters.push([sheet, af, hidden]) }
  const filtering = af?.firstElementChild || (tagOf(doc, 'tableParts') && hidden.size)
  for (const r of hidden) if (!filtering || (g && (r <= g.r1 || r > g.r2))) sheet.rows[r] = 0
  const setup = childOf(root, 'pageSetup')
  const margins = childOf(root, 'pageMargins')
  const hf = childOf(root, 'headerFooter')
  const fit = yes(tagOf(pr, 'pageSetUpPr')?.getAttribute('fitToPage'))
  if (setup || hf || fit) {
    const p = pageOf(sheet)
    if (setup?.getAttribute('orientation') === 'landscape') p.orientation = 'landscape'
    p.size = Object.keys(PAPERS).find(k => PAPERS[k] === +setup?.getAttribute('paperSize')) || 'A4'
    p.fit = fit
    p.grid = yes(childOf(root, 'printOptions')?.getAttribute('gridLines'))
    if (margins) { const m = ['left', 'right', 'top', 'bottom'].map(k => +margins.getAttribute(k)); const same = Object.keys(MARGINS).find(k => MARGINS[k][0] === m[0] && m[0] === m[1] && MARGINS[k][1] === m[2] && m[2] === m[3]); if (same) p.margins = same; else p.m = m }
    const head = childOf(hf, 'oddHeader')?.textContent
    const foot = childOf(hf, 'oddFooter')?.textContent
    if (head) p.head = head
    if (foot) p.foot = foot
  }
}
/** Lists and limits on what may be typed, and conditional formats. */
function readRules(doc, sheet, styles) {
  for (const dv of tags(tagOf(doc, 'dataValidations'), 'dataValidation')) {
    const kind = dv.getAttribute('type')
    if (!kind || kind === 'none') continue
    const [a, b] = ['formula1', 'formula2'].map(n => childOf(dv, n)?.textContent)
    const value = x => (x == null ? undefined : Number.isNaN(Number(x)) ? '=' + fromFile(x) : x)
    const more = { ...(dv.getAttribute('error') ? { err: dv.getAttribute('error') } : {}), ...(dv.getAttribute('prompt') ? { ask: dv.getAttribute('prompt') } : {}) }
    for (const range of (dv.getAttribute('sqref') || '').split(' ')) {
      if (!parseRange(range)) continue
      if (kind === 'list') sheet.valid.push(/^".*"$/.test(a || '') ? { range, list: a.slice(1, -1).split(',').map(x => x.trim()), ...more } : { range, from: '=' + fromFile(a || ''), ...more })
      else sheet.valid.push({ range, kind, op: dv.getAttribute('operator') || 'between', a: value(a), b: value(b), ...more })
    }
  }
  const OPS = { greaterThan: '>', lessThan: '<', greaterThanOrEqual: '>=', lessThanOrEqual: '<=', equal: '=', notEqual: '<>', between: 'between' }
  const value = f => (f == null ? '' : /^"[^"]*(""[^"]*)*"$/.test(f) ? f.slice(1, -1).replace(/""/g, '"') : f !== '' && Number.isNaN(Number(f)) ? '=' + fromFile(f) : f)
  const found = []
  for (const cf of [...doc.documentElement.children].filter(n => n.localName === 'conditionalFormatting')) {
    const ranges = (cf.getAttribute('sqref') || '').split(' ').filter(parseRange)
    const first = ranges[0] && parseRange(ranges[0])
    for (const rule of tags(cf, 'cfRule')) {
      const type = rule.getAttribute('type')
      const look = styles.rule[+(rule.getAttribute('dxfId') ?? -1)] || {}
      const fs = tags(rule, 'formula').map(f => f.textContent)
      const op = type === 'cellIs' ? OPS[rule.getAttribute('operator')] : { containsText: 'contains', containsBlanks: 'blank', containsErrors: 'error', duplicateValues: 'duplicate', colorScale: 'scale', dataBar: 'bar', top10: 'top', aboveAverage: 'average' }[type] || (fs.length ? 'formula' : 'raw')
      ranges.forEach(range => {
        const g = parseRange(range)
        const out = { range, op, ...look }
        if (op === 'formula') out.a = shift('=' + fromFile(fs[0]), g.r1 - first.r1, g.c1 - first.c1)
        else if (op === 'contains') out.a = rule.getAttribute('text') || ''
        else if (op === 'top') Object.assign(out, { a: rule.getAttribute('rank') || '10', percent: yes(rule.getAttribute('percent')), bottom: yes(rule.getAttribute('bottom')) })
        else if (op === 'average') out.bottom = rule.getAttribute('aboveAverage') === '0'
        else if (op === 'scale') { const colors = tags(rule, 'color').map(styles.color); out.stops = tags(rule, 'cfvo').map((v, i) => ({ type: v.getAttribute('type'), ...(v.getAttribute('val') != null ? { val: v.getAttribute('val') } : {}), color: colors[i] || '#ffffff' })) } else if (op === 'bar') out.fill = styles.color(tagOf(rule, 'color')) || '#638ec6'
        else if (op === 'raw') out.xml = new XMLSerializer().serializeToString(rule).replace(/ xmlns="[^"]*"/, '')
        else { out.a = value(fs[0]); if (fs[1] != null) out.b = value(fs[1]) }
        found.push([+(rule.getAttribute('priority') || 0), out])
      })
    }
  }
  sheet.cond.push(...found.sort((a, b) => a[0] - b[0]).map(x => x[1]))
  // Sparklines (Excel 2010 extension).
  for (const sp of tags(doc, 'sparkline')) {
    const type = sp.parentNode?.parentNode?.getAttribute?.('type')
    const f = tagOf(sp, 'f')?.textContent || ''
    const cell = tagOf(sp, 'sqref')?.textContent || ''
    if (f && cell) (sheet.sparks ||= []).push({ cell, range: f.replace(/^.*!/, '').replace(/\$/g, ''), type: type === 'column' ? 'column' : type === 'stacked' ? 'winLoss' : 'line' })
  }
}
function readNotes(doc, sheet) {
  const authors = tags(tagOf(doc, 'authors'), 'author').map(a => a.textContent)
  for (const cm of tags(doc, 'comment')) {
    const p = parseAddr(cm.getAttribute('ref') || '')
    if (!p) continue
    const k = key(p.r, p.c)
    const who = authors[+cm.getAttribute('authorId')] || ''
    const n = tags(childOf(cm, 'text'), 't').map(t => t.textContent).join('').replace(/^\[Threaded comment\][\s\S]*?\nComment:\s*/, '')
    sheet.cells[k] = { ...(sheet.cells[k] || { v: '' }), n, ...(who && who !== 'OCADE' && !who.startsWith('tc=') ? { na: who } : {}) }
  }
}
/** Pictures and charts of a sheet, with their place and size. */
function readDrawing(files, path, sheet, book) {
  const rel = new Map(relationsOf(files, path).map(r => [r.id, r.target]))
  const doc = xmlDoc(text(files.get(path)))
  const width = c => sheet.cols[c] ?? 100
  const height = r => sheet.rows[r] ?? 24
  for (const anchor of doc.documentElement.children) {
    if (!/Anchor$/.test(anchor.localName)) continue
    const point = n => { const x = childOf(anchor, n); return x ? { c: +childOf(x, 'col').textContent, r: +childOf(x, 'row').textContent, dx: Math.round(+(childOf(x, 'colOff')?.textContent || 0) / PX), dy: Math.round(+(childOf(x, 'rowOff')?.textContent || 0) / PX) } : null }
    const at = point('from') || { r: 0, c: 0, dx: 0, dy: 0 }
    const to = point('to')
    const ext = childOf(anchor, 'ext') || tagOf(tagOf(anchor, 'spPr'), 'ext')
    let w = Math.round(+(ext?.getAttribute('cx') || 0) / PX)
    let h = Math.round(+(ext?.getAttribute('cy') || 0) / PX)
    if (to && (!w || !h)) { w = to.dx - at.dx; for (let c = at.c; c < to.c; c++) w += width(c); h = to.dy - at.dy; for (let r = at.r; r < to.r; r++) h += height(r) }
    const pic = tagOf(anchor, 'pic')
    if (pic) {
      const file = rel.get(relId(tagOf(pic, 'blip'), 'embed'))
      if (!file || !files.has(file) || !/\.(png|jpe?g|gif)$/i.test(file)) continue
      const img = crypto.randomUUID().slice(0, 12)
      ;(book.media ||= {})[img] = dataUrl(file, files.get(file))
      ;(sheet.pics ||= []).push({ id: crypto.randomUUID(), img, at, w: w || 200, h: h || 150, alt: tagOf(pic, 'cNvPr')?.getAttribute('descr') || '' })
      continue
    }
    const chartPath = rel.get(relId(tagOf(anchor, 'chart')))
    if (!chartPath || !files.has(chartPath)) continue
    const cx = xmlDoc(text(files.get(chartPath)))
    const plot = [...(tagOf(cx, 'plotArea')?.children || [])].find(n => /Chart$/.test(n.localName))
    if (!plot) continue
    const kind = plot.localName.replace(/(3D)?Chart$/, '')
    const type = kind === 'bar' ? (tagOf(plot, 'barDir')?.getAttribute('val') === 'bar' ? 'bar' : 'column') : { line: 'line', area: 'area', pie: 'pie', ofPie: 'pie', doughnut: 'doughnut', scatter: 'scatter', bubble: 'scatter', radar: 'line' }[kind] || 'column'
    const refs = tags(plot, 'f').map(f => parseRange(f.textContent.replace(/^.*!/, '').replace(/\$/g, ''))).filter(Boolean)
    if (!refs.length) continue
    const g = { r1: Math.min(...refs.map(x => x.r1)), c1: Math.min(...refs.map(x => x.c1)), r2: Math.max(...refs.map(x => x.r2)), c2: Math.max(...refs.map(x => x.c2)) }
    const from = tagOf(plot, 'f')?.textContent.match(/^(?:'((?:[^']|'')+)'|([^!]+))!/)
    const source = from && (from[1]?.replace(/''/g, "'") ?? from[2])
    const stack = tagOf(plot, 'grouping')?.getAttribute('val')
    const title = tags(childOf(tagOf(cx, 'chart'), 'title'), 't').map(t => t.textContent).join('')
    sheet.charts.push({ id: crypto.randomUUID(), type, range: `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`, title, at, ...(w && h ? { w, h } : {}), ...(source && source !== sheet.name ? { sheet: source } : {}), ...(/tacked$/.test(stack || '') ? { stack } : {}) })
  }
}
/** Which values a file's filter hides, from its list of shown values, or from the rows it hid for other kinds. */
function readFilter(sheet, af, hidden, calc) {
  const f = sheet.filter
  for (const fc of tags(af, 'filterColumn')) {
    const c = f.c1 + +fc.getAttribute('colId')
    const values = new Map() // text -> whether some row with it is shown
    for (let r = f.r + 1; r <= f.r2; r++) { const t = display(calc.value(sheet.name, r, c), sheet.cells[key(r, c)]?.s); values.set(t, values.get(t) || !hidden.has(r)) }
    const list = childOf(fc, 'filters')
    const shown = list && !tagOf(list, 'dateGroupItem') ? new Set([...tags(list, 'filter').map(x => x.getAttribute('val')), ...(yes(list.getAttribute('blank')) ? [''] : [])]) : null
    const hide = [...values].filter(([t, seen]) => (shown ? !shown.has(t) : !seen)).map(([t]) => t)
    if (hide.length) f.hide[c] = hide
  }
}

// ================= DOCX =================
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const px2emu = px => Math.round(px * 9525)
const hex = c => { if (!c) return null; const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim()); if (m) return (m[1].length === 3 ? [...m[1]].map(x => x + x).join('') : m[1]).toUpperCase(); const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return rgb ? rgb.slice(1, 4).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase() : null }
const HIGHLIGHT = { FFFF00: 'yellow', '00FF00': 'green', '00FFFF': 'cyan', FF00FF: 'magenta', FF0000: 'red', '0000FF': 'blue', D3D3D3: 'lightGray', A9A9A9: 'darkGray' }
const HL_CSS = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', red: '#ff0000', blue: '#0000ff', lightGray: '#d3d3d3', darkGray: '#a9a9a9', black: '#000000', darkBlue: '#00008b', darkCyan: '#008b8b', darkGreen: '#006400', darkMagenta: '#8b008b', darkRed: '#8b0000', darkYellow: '#808000', white: '#ffffff' }
const PAPER_MM = { A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6], A5: [148, 210], A3: [297, 420] }

/**
 * An HTML document (the editor's content) as a .docx Blob: headings, paragraphs, lists, tables, images, links,
 * page breaks, alignment, line spacing, run formatting, comments, and tracked changes as Word revisions.
 */
export async function writeDocx({ html, header = '', footer = '', title = 'Document', author = 'OCADE', comments = [], page: pageSetup = null, watermark = '' }) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const media = []
  const links = []
  let revision = 1
  const notes = [] // footnotes, in the order their marks appear
  const lists = [] // one numbering per numbered list, so that each starts where it should
  const noted = [...doc.body.querySelectorAll('section.footnotes li')]
  const lastOf = new Map() // comment id -> its last piece of text, where its range ends
  for (const n of doc.body.querySelectorAll('.cmt[data-comment]')) lastOf.set(n.dataset.comment, n)
  const begun = new Set()
  const runProps = st => {
    let p = '' // in the order the format asks for
    if (st.link) p += '<w:rStyle w:val="Hyperlink"/>'
    if (st.font) p += `<w:rFonts w:ascii="${esc(st.font)}" w:hAnsi="${esc(st.font)}" w:cs="${esc(st.font)}"/>`
    if (st.b != null) p += st.b ? '<w:b/>' : '<w:b w:val="0"/>'
    if (st.i) p += '<w:i/>'
    if (st.st) p += '<w:strike/>'
    if (st.color) p += `<w:color w:val="${st.color}"/>`
    if (st.size) p += `<w:sz w:val="${Math.round(st.size * 2)}"/>`
    if (st.hl && HIGHLIGHT[st.hl]) p += `<w:highlight w:val="${HIGHLIGHT[st.hl]}"/>`
    if (st.u) p += '<w:u w:val="single"/>'
    if (st.hl && !HIGHLIGHT[st.hl]) p += `<w:shd w:val="clear" w:color="auto" w:fill="${st.hl}"/>`
    if (st.sup) p += '<w:vertAlign w:val="superscript"/>'
    if (st.sub) p += '<w:vertAlign w:val="subscript"/>'
    return p ? `<w:rPr>${p}</w:rPr>` : ''
  }
  const run = (t, st) => {
    const parts = t.split(/[\t\u2003]/)
    const body = parts.map((x, i) => (i ? '<w:tab/>' : '') + (x ? `<${st.del ? 'w:delText' : 'w:t'} xml:space="preserve">${esc(x)}</${st.del ? 'w:delText' : 'w:t'}>` : '')).join('')
    return `<w:r>${runProps(st)}${body}</w:r>`
  }
  const sizeOf = v => { const m = /([\d.]+)(pt|px)/.exec(v || ''); return m ? (m[2] === 'px' ? +m[1] * 0.75 : +m[1]) : null }
  async function inline(node, st) {
    let out = ''
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue) out += run(n.nodeValue.replace(/[ \t\r\n]+/g, ' '), st); continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      const css = cssOf(n)
      const s = { ...st }
      if (tag === 'b' || tag === 'strong' || /bold|[6-9]00/.test(css.fontWeight)) s.b = true
      else if (/normal|[1-4]00/.test(css.fontWeight || '')) s.b = false
      if (tag === 'i' || tag === 'em' || css.fontStyle === 'italic') s.i = true
      if (tag === 'u' || /underline/.test(css.textDecoration)) s.u = true
      if (tag === 's' || tag === 'strike' || /line-through/.test(css.textDecoration)) s.st = true
      if (n.classList?.contains('footnote-ref')) { const li = noted.find(x => '#' + x.id === n.querySelector('a')?.getAttribute('href')); notes.push(li?.textContent.trim() || ''); out += `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${notes.length}"/></w:r>`; continue }
      if (tag === 'sup') s.sup = true
      if (tag === 'sub') s.sub = true
      if (tag === 'code') s.font = 'Consolas'
      if (tag === 'font') { if (n.getAttribute('color')) s.color = hex(n.getAttribute('color')); if (n.getAttribute('face')) s.font = n.getAttribute('face') }
      if (css.color) s.color = hex(css.color) || s.color
      if (css.backgroundColor) s.hl = hex(css.backgroundColor) || s.hl
      if (tag === 'mark' && !css.backgroundColor) s.hl = 'FFFF00'
      if (css.fontFamily) s.font = css.fontFamily.split(',')[0].replace(/["']/g, '').trim()
      if (css.fontSize) s.size = sizeOf(css.fontSize) || s.size
      if (tag === 'br') { out += '<w:r><w:br/></w:r>'; continue }
      if (n.classList?.contains('field') && n.dataset.field) {
        const instr = { page: 'PAGE', pages: 'NUMPAGES', date: 'DATE \\@ "d MMMM yyyy"', title: 'TITLE' }[n.dataset.field]
        if (instr) { out += `<w:fldSimple w:instr=" ${instr} ">${run(n.textContent || '1', s)}</w:fldSimple>`; continue }
      }
      if (tag === 'img') { out += await image(n); continue }
      if (tag === 'a' && /^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) {
        links.push(n.getAttribute('href'))
        out += `<w:hyperlink r:id="rIdL${links.length}">${await inline(n, { ...s, link: true, color: '0563C1', u: true })}</w:hyperlink>`
        continue
      }
      if (tag === 'ins' && n.dataset.change) { out += `<w:ins w:id="${revision++}" w:author="${esc(n.dataset.author || author)}" w:date="${new Date(+n.dataset.time || Date.now()).toISOString().slice(0, 19)}Z">${await inline(n, s)}</w:ins>`; continue }
      if (tag === 'del' && n.dataset.change) { out += `<w:del w:id="${revision++}" w:author="${esc(n.dataset.author || author)}" w:date="${new Date(+n.dataset.time || Date.now()).toISOString().slice(0, 19)}Z">${await inline(n, { ...s, del: true })}</w:del>`; continue }
      if (n.classList?.contains('cmt') && n.dataset.comment) {
        const id = comments.findIndex(c => c.id === n.dataset.comment)
        if (id >= 0) {
          if (!begun.has(id)) { begun.add(id); out += `<w:commentRangeStart w:id="${id}"/>` }
          out += await inline(n, s)
          if (lastOf.get(n.dataset.comment) === n) out += `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`
          continue
        }
      }
      out += await inline(n, s)
    }
    return out
  }
  async function image(img) {
    const src = img.getAttribute('src') || ''
    const m = /^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/.exec(src)
    if (!m) return ''
    const bytes = Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0))
    const ext = m[1] === 'jpg' ? 'jpeg' : m[1]
    media.push({ name: `image${media.length + 1}.${ext}`, bytes, ext })
    const css = cssOf(img)
    let w = +img.getAttribute('width') || 0
    let h = +img.getAttribute('height') || 0
    if (!w || !h || css.width) { const bmp = await createImageBitmap(new Blob([bytes])).catch(() => null); const ratio = (bmp?.height || h || 200) / (bmp?.width || w || 300); const asked = /%$/.test(css.width || '') ? parseFloat(css.width) / 100 * 602 : parseFloat(css.width) || 0; w = asked || w || bmp?.width || 300; h = asked || !h ? Math.round(w * ratio) : h; w = Math.round(w) }
    const max = 900
    if (w > max) { h = Math.round((h * max) / w); w = max }
    const id = media.length
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${px2emu(w)}" cy="${px2emu(h)}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(img.getAttribute('alt') || '')}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${media.at(-1).name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdM${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${px2emu(w)}" cy="${px2emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  const paraProps = (node, extra = '') => {
    const css = node.getAttribute ? cssOf(node) : {}
    let p = extra
    const lh = parseFloat(css.lineHeight)
    const after = sizeOf(css.marginBottom)
    if (lh || after != null) p += `<w:spacing${after != null ? ` w:after="${Math.round(after * 20)}"` : ''}${lh ? ` w:line="${Math.round(lh * 240)}" w:lineRule="auto"` : ''}/>`
    const ml = parseFloat(css.marginLeft || css.paddingLeft) || 0
    const ti = parseFloat(css.textIndent) || 0
    if (ml || ti) p += `<w:ind w:left="${Math.round(ml * 15)}"${ti > 0 ? ` w:firstLine="${Math.round(ti * 15)}"` : ti < 0 ? ` w:hanging="${Math.round(-ti * 15)}"` : ''}/>`
    const align = { center: 'center', right: 'right', justify: 'both', left: 'left', end: 'right', start: 'left' }[css.textAlign || node.getAttribute?.('align')]
    if (align) p += `<w:jc w:val="${align}"/>`
    return p ? `<w:pPr>${p}</w:pPr>` : ''
  }
  async function blocks(node, list = null, level = 0, num = 1) {
    let out = ''
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) out += `<w:p>${run(n.nodeValue, {})}</w:p>`; continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      if (/^h[1-6]$/.test(tag)) out += `<w:p>${paraProps(n, n.classList.contains('doc-title') ? '<w:pStyle w:val="Title"/>' : `<w:pStyle w:val="Heading${tag[1]}"/>`)}${await inline(n, {})}</w:p>`
      else if (tag === 'p' || tag === 'div' && !n.classList.contains('page-break') && ![...n.children].some(c => /^(p|div|h\d|ul|ol|table|blockquote|pre)$/i.test(c.tagName))) out += `<w:p>${paraProps(n, n.classList.contains('doc-subtitle') ? '<w:pStyle w:val="Subtitle"/>' : '')}${await inline(n, {})}</w:p>`
      else if (n.matches('section.footnotes')) continue // written as real footnotes
      else if (tag === 'blockquote') out += `<w:p>${paraProps(n, '<w:pStyle w:val="Quote"/>')}${await inline(n, {})}</w:p>`
      else if (tag === 'pre') for (const line of n.textContent.split('\n')) out += `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>${run(line, { font: 'Consolas' })}</w:p>`
      else if (tag === 'hr') out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>'
      else if (n.classList?.contains('page-break')) out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
      else if (tag === 'ul' || tag === 'ol') { const own = tag === 'ol' ? (lists.push(+n.getAttribute('start') || 1), lists.length + 1) : 1; out += await blocks(n, tag, list ? level + 1 : 0, own) }
      else if (tag === 'li') {
        const nested = [...n.children].filter(c => /^(ul|ol)$/i.test(c.tagName))
        const clone = n.cloneNode(true)
        for (const c of [...clone.children]) if (/^(ul|ol)$/i.test(c.tagName)) c.remove()
        const checked = n.dataset.checked
        out += `<w:p>${paraProps(n, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${Math.min(level, 8)}"/><w:numId w:val="${num}"/></w:numPr>`)}${checked != null ? run(checked === 'true' ? '☑ ' : '☐ ', {}) : ''}${await inline(clone, {})}</w:p>`
        for (const c of nested) { const kind = c.tagName.toLowerCase(); out += await blocks(c, kind, level + 1, kind === 'ol' ? (lists.push(1), lists.length + 1) : 1) }
      } else if (tag === 'table') {
        const rows = [...n.querySelectorAll(':scope > tr, :scope > tbody > tr, :scope > thead > tr')]
        // Cells by grid column: a cell that spans rows leaves "continue" cells in the rows below it.
        const width = []
        const placed = []
        const down = new Map()
        for (const r of rows) {
          const line = []
          let col = 0
          const carry = () => { while (down.has(col)) { const d = down.get(col); line.push({ on: true, span: d.span, col }); if (!--d.left) down.delete(col); col += d.span } }
          for (const cell of r.children) {
            carry()
            const span = +cell.getAttribute('colspan') || 1
            const tall = +cell.getAttribute('rowspan') || 1
            const px = parseFloat(cssOf(cell).width)
            if (px && !/%$/.test(cssOf(cell).width) && span === 1) width[col] ??= Math.round(px * 15)
            line.push({ cell, span, tall, col })
            if (tall > 1) down.set(col, { span, left: tall - 1 })
            col += span
          }
          carry()
          placed.push(line)
        }
        const cols = Math.max(1, ...placed.map(l => l.reduce((a, c) => Math.max(a, c.col + c.span), 0)))
        const rest = Math.max(600, Math.round((9000 - width.reduce((a, b) => a + (b || 0), 0)) / Math.max(1, cols - width.filter(Boolean).length)))
        const wide = (c, n = 1) => Array.from({ length: n }, (_, i) => width[c + i] || rest).reduce((a, b) => a + b, 0)
        out += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: cols }, (_, c) => `<w:gridCol w:w="${wide(c)}"/>`).join('')}</w:tblGrid>`
        for (const [i, line] of placed.entries()) {
          out += `<w:tr>${rows[i].children.length && [...rows[i].children].every(c => c.tagName === 'TH') ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`
          for (const { cell, span, tall, col, on } of line) {
            const css = cell ? cssOf(cell) : {}
            const bg = hex(css.backgroundColor)
            const va = { middle: 'center', bottom: 'bottom' }[css.verticalAlign]
            const flat = cell && ![...cell.children].some(c => /^(p|div|h\d|ul|ol|table|blockquote|pre)$/i.test(c.tagName))
            const inner = on ? '<w:p/>' : flat ? `<w:p>${paraProps(cell).replace(/<w:ind[^>]*>/, '')}${await inline(cell, cell.tagName === 'TH' ? { b: true } : {})}</w:p>` : await blocks(cell) || '<w:p/>'
            out += `<w:tc><w:tcPr><w:tcW w:w="${wide(col, span)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${on ? '<w:vMerge/>' : tall > 1 ? '<w:vMerge w:val="restart"/>' : ''}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}${va ? `<w:vAlign w:val="${va}"/>` : ''}</w:tcPr>${/<\/w:tbl>(<w:p\/>)?$/.test(inner) && !inner.endsWith('<w:p/>') ? inner + '<w:p/>' : inner}</w:tc>`
          }
          out += '</w:tr>'
        }
        out += '</w:tbl><w:p/>'
      } else if (tag === 'img') out += `<w:p>${await image(n)}</w:p>`
      else if (n.classList?.contains('columns-2') || n.classList?.contains('columns-3')) {
        // A run of columns is its own section: close the one before (1 column), then this one (n columns).
        out += `<w:p><w:pPr><w:sectPr>${sect(1)}</w:sectPr></w:pPr></w:p>` + (await blocks(n)) + `<w:p><w:pPr><w:sectPr>${sect(n.classList.contains('columns-3') ? 3 : 2)}</w:sectPr></w:pPr></w:p>`
      }
      else if (tag === 'figure' || tag === 'section' || tag === 'article' || tag === 'div' || tag === 'span' || tag === 'main') out += /^(span)$/.test(tag) ? `<w:p>${await inline(n, {})}</w:p>` : await blocks(n, list, level)
      else out += `<w:p>${await inline(n, {})}</w:p>`
    }
    return out
  }
  const tw = v => Math.round(v * 56.6929) // millimetres to twentieths of a point
  const setup = { size: 'A4', orient: 'portrait', margins: { t: 25.4, r: 25.4, b: 25.4, l: 25.4 }, ...(pageSetup || {}) }
  let [pw, ph] = PAPER_MM[setup.size] || PAPER_MM.A4
  if (setup.orient === 'landscape') [pw, ph] = [ph, pw]
  function sect(cols, last = false) {
    return `${last ? '<w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="default" r:id="rId4"/>' : '<w:type w:val="continuous"/>'}<w:pgSz w:w="${tw(pw)}" w:h="${tw(ph)}"${setup.orient === 'landscape' ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(setup.margins.t)}" w:right="${tw(setup.margins.r)}" w:bottom="${tw(setup.margins.b)}" w:left="${tw(setup.margins.l)}" w:header="720" w:footer="720" w:gutter="0"/>${cols > 1 ? `<w:cols w:num="${cols}" w:space="425"/>` : ''}`
  }
  const body = await blocks(doc.body)
  // A watermark is a VML text shape in the header, as Word makes it (only when asked for: off by default).
  const mark = watermark ? `<w:p><w:r><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:path textpathok="t" o:connecttype="custom"/><v:textpath on="t" fitshape="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject1" o:spid="_x0000_s2049" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:415pt;height:207pt;rotation:315;z-index:-251654144;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" fillcolor="silver" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="${esc(watermark)}"/></v:shape></w:pict></w:r></w:p>` : ''
  const hf = async (kind, src) => XML + `<w:${kind} xmlns:w="${W}" xmlns:r="${REL}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${kind === 'hdr' ? mark : ''}${(await blocks(new DOMParser().parseFromString(`<body>${src || '<p></p>'}</body>`, 'text/html').body)) || '<w:p/>'}</w:${kind}>`
  const headings = [1, 2, 3, 4, 5, 6].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`).join('')
  const styles = XML + `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="1F3864"/><w:sz w:val="56"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="595959"/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/></w:pPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`
  const level = (n, fmt, text) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (n + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  const numbering = XML + `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0">${[...Array(9)].map((_, n) => level(n, 'bullet', ['•', '◦', '▪'][n % 3])).join('')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${[...Array(9)].map((_, n) => level(n, ['decimal', 'lowerLetter', 'lowerRoman'][n % 3], `%${n + 1}.`)).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`
  const commentsXml = comments.length ? XML + `<w:comments xmlns:w="${W}">${comments.map((c, i) => `<w:comment w:id="${i}" w:author="${esc(c.author || author)}" w:date="${new Date(c.time || Date.now()).toISOString().slice(0, 19)}Z" w:initials="${esc((c.author || author).slice(0, 2))}"><w:p><w:r><w:t xml:space="preserve">${esc(c.text)}</w:t></w:r></w:p></w:comment>`).join('')}</w:comments>` : null
  const docRels = [['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'header', 'header1.xml'], ['rId4', 'footer', 'footer1.xml'], ['rId5', 'settings', 'settings.xml'],
    ...media.map((m, i) => [`rIdM${i + 1}`, 'image', 'media/' + m.name]), ...links.map((l, i) => [`rIdL${i + 1}`, 'hyperlink', l, 'External']), ...(commentsXml ? [['rId6', 'comments', 'comments.xml']] : []), ...(notes.length ? [['rId7', 'footnotes', 'footnotes.xml']] : [])]
  const files = {
    '[Content_Types].xml': XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>${notes.length ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ''}<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${commentsXml ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml'], ['rId2', PKG + '/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>${esc(author)}</dc:creator></cp:coreProperties>`,
    'word/_rels/document.xml.rels': rels(docRels),
    'word/styles.xml': styles,
    'word/numbering.xml': numbering,
    'word/settings.xml': XML + `<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/>${html.includes('data-change') ? '<w:trackRevisions/>' : ''}</w:settings>`,
    'word/header1.xml': await hf('hdr', header),
    'word/footer1.xml': await hf('ftr', footer),
    'word/document.xml': XML + `<w:document xmlns:w="${W}" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body || '<w:p/>'}<w:sectPr>${sect(1, true)}</w:sectPr></w:body></w:document>`
  }
  if (commentsXml) files['word/comments.xml'] = commentsXml
  if (notes.length) files['word/footnotes.xml'] = XML + `<w:footnotes xmlns:w="${W}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.map((n, i) => `<w:footnote w:id="${i + 1}"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> ${esc(n)}</w:t></w:r></w:p></w:footnote>`).join('')}</w:footnotes>`
  for (const m of media) files['word/media/' + m.name] = m.bytes
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

/** A .docx file for the editor: { html, header, footer, comments, page }: styles, runs, nested lists, tables with merged
 * cells, pictures at their size, links, footnotes, comments, tracked changes, columns and the page setup. */
export async function readDocx(buffer) {
  const files = await unzip(buffer, n => /^word\/(document|numbering|styles|comments|footnotes|endnotes|(header|footer)\d*)\.xml$|^word\/_rels\/.+\.rels$|^word\/media\/.+/.test(n))
  if (!files.has('word/document.xml')) throw new Error('not a Word document')
  const docXml = xmlDoc(text(files.get('word/document.xml')))
  if (docXml.getElementsByTagName('parsererror').length) throw new Error('this document is damaged')
  const part = n => (files.has(`word/${n}.xml`) ? xmlDoc(text(files.get(`word/${n}.xml`))) : null)
  const h = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  const val = (node, name) => childOf(node, name)?.getAttribute('w:val') ?? null
  const on = (node, name) => { const x = childOf(node, name); return x ? !['0', 'false', 'off', 'none'].includes(x.getAttribute('w:val')) : null }
  // Paragraph styles by what they are, not by their id: ids are translated in other languages' Word.
  const styles = new Map(byTag(part('styles') || docXml, 'w:style').map(s => [s.getAttribute('w:styleId'), { name: (val(s, 'name') || '').toLowerCase(), based: val(s, 'basedOn'), pPr: childOf(s, 'pPr') }]))
  const styleOf = id => styles.get(id) || { name: (id || '').toLowerCase().replace(/^heading(\d)$/, 'heading $1') }
  const fromStyle = (id, name) => { for (let s = styles.get(id), n = 0; s && n < 10; s = styles.get(s.based), n++) { const x = childOf(s.pPr, name); if (x) return x } return null }
  const levels = new Map()
  const nd = part('numbering')
  if (nd) {
    const abs = new Map(byTag(nd, 'w:abstractNum').map(a => [a.getAttribute('w:abstractNumId'), byTag(a, 'w:lvl').map(l => ({ tag: ['bullet', 'none'].includes(val(l, 'numFmt')) ? 'ul' : 'ol', start: +(val(l, 'start') || 1) }))]))
    for (const n of byTag(nd, 'w:num')) levels.set(n.getAttribute('w:numId'), abs.get(val(n, 'abstractNumId')) || [])
  }
  const counted = new Map() // how many items a list has had, so that one interrupted by text goes on counting
  const comments = byTag(part('comments') || document.implementation.createDocument('', 'x'), 'w:comment').map(c => ({ id: 'w' + c.getAttribute('w:id'), author: c.getAttribute('w:author') || 'Someone', time: Date.parse(c.getAttribute('w:date') || '') || Date.now(), text: byTag(c, 'w:p').map(p => byTag(p, 'w:t').map(t => t.textContent).join('')).join('\n'), replies: [] }))
  const openComments = []
  const notes = []
  const noteText = (kind, id) => { const d = part(kind); const n = d && byTag(d, kind === 'footnotes' ? 'w:footnote' : 'w:endnote').find(x => x.getAttribute('w:id') === id); return n ? byTag(n, 'w:p').map(p => byTag(p, 'w:t').map(t => t.textContent).join('')).join(' ').trim() : '' }

  const convert = (root, path) => {
    const rel = new Map(relationsOf(files, path).map(r => [r.id, r]))
    let boxes = [] // text boxes anchored in the paragraph being read
    const picture = node => {
      const id = byTag(node, 'a:blip')[0]?.getAttribute('r:embed') || byTag(node, 'v:imagedata')[0]?.getAttribute('r:id')
      const target = rel.get(id)?.target
      const bytes = target && files.get(target)
      if (!bytes || !/\.(png|jpe?g|gif)$/i.test(target)) return ''
      const ext = byTag(node, 'wp:extent')[0]
      const [w, hh] = ['cx', 'cy'].map(k => Math.round(+(ext?.getAttribute(k) || 0) / 9525))
      return `<img src="${dataUrl(target, bytes)}" alt="${h(byTag(node, 'wp:docPr')[0]?.getAttribute('descr') || '')}"${w && hh ? ` width="${w}" height="${hh}"` : ''}>`
    }
    const FIELDS = { PAGE: 'page', NUMPAGES: 'pages', TITLE: 'title', DATE: 'date' }
    const field = instr => { const f = FIELDS[instr.trim().split(/\s+/)[0]?.toUpperCase()]; return f ? `<span class="field" data-field="${f}" contenteditable="false">#</span>` : null }
    const change = (node, tag, body) => (body ? `<${tag} data-change="${tag}" data-author="${h(node.getAttribute('w:author') || '')}" data-time="${Date.parse(node.getAttribute('w:date') || '') || Date.now()}">${body}</${tag}>` : '')
    const run = (node, state) => {
      const pr = childOf(node, 'rPr')
      let out = ''
      for (const c of node.childNodes) switch (c.nodeName) {
        case 'w:t': case 'w:delText': out += h(c.textContent); break
        case 'w:tab': out += '\u2003'; break
        case 'w:br': if (c.getAttribute('w:type') === 'page') state.pageBreak = true; else out += '<br>'; break
        case 'w:cr': out += '<br>'; break
        case 'w:noBreakHyphen': out += '\u2011'; break
        case 'w:sym': out += h(String.fromCodePoint(parseInt(c.getAttribute('w:char') || '20', 16) & 0xfff || 32)); break
        case 'w:drawing': case 'w:pict': case 'w:object': case 'mc:AlternateContent': {
          const box = byTag(c, 'w:txbxContent')[0]
          if (box) boxes.push(`<div class="textbox">${block(box)}</div>`); else out += picture(c)
          break
        }
        case 'w:footnoteReference': case 'w:endnoteReference': { notes.push(noteText(c.nodeName === 'w:footnoteReference' ? 'footnotes' : 'endnotes', c.getAttribute('w:id'))); return `<sup class="footnote-ref"><a href="#fn-${notes.length}">${notes.length}</a></sup>` }
        case 'w:instrText': state.instr = (state.instr || '') + c.textContent; break
        case 'w:fldChar': {
          const kind = c.getAttribute('w:fldCharType')
          if (kind === 'begin') state.instr = ''
          else { const f = field(state.instr || ''); if (f && !state.inField) out += f; state.inField = kind === 'separate' && !!f; if (kind === 'end') state.instr = '' }
          break
        }
      }
      if (state.inField && !out.includes('data-field')) return ''
      if (!out) return ''
      const color = val(pr, 'color')
      const hl = val(pr, 'highlight')
      const shade = childOf(pr, 'shd')?.getAttribute('w:fill')
      const size = val(pr, 'sz')
      const fonts = childOf(pr, 'rFonts')
      const font = fonts?.getAttribute('w:ascii') || fonts?.getAttribute('w:hAnsi')
      const css = [color && color !== 'auto' ? `color:#${color}` : '', size ? `font-size:${+size / 2}pt` : '', font ? `font-family:${font.replace(/[;:"'<>]/g, '')}` : '', shade && shade !== 'auto' && !(hl && hl !== 'none') ? `background-color:#${shade}` : ''].filter(Boolean).join(';')
      if (on(pr, 'caps')) out = out.replace(/(<[^>]*>|&\w+;)|([^<&]+)/g, (m, tag, t) => tag || t.toUpperCase())
      if (on(pr, 'b')) out = `<strong>${out}</strong>`
      if (on(pr, 'i')) out = `<em>${out}</em>`
      if (on(pr, 'u')) out = `<u>${out}</u>`
      if (on(pr, 'strike') || on(pr, 'dstrike')) out = `<s>${out}</s>`
      if (hl && hl !== 'none') out = `<mark style="background-color:${HL_CSS[hl] || '#ffff00'}">${out}</mark>`
      const vert = val(pr, 'vertAlign')
      if (vert === 'superscript') out = `<sup>${out}</sup>`
      if (vert === 'subscript') out = `<sub>${out}</sub>`
      return css ? `<span style="${css}">${out}</span>` : out
    }
    const inline = (p, state) => {
      let out = ''
      let held = '' // text inside the open comments, wrapped when they change
      const flush = () => { if (held) out += openComments.reduce((x, id) => `<span class="cmt" data-comment="${id}">${x}</span>`, held); held = '' }
      for (const node of p.childNodes) switch (node.nodeName) {
        case 'w:r': held += run(node, state); break
        case 'w:commentRangeStart': flush(); openComments.push('w' + node.getAttribute('w:id')); break
        case 'w:commentRangeEnd': { flush(); const i = openComments.indexOf('w' + node.getAttribute('w:id')); if (i >= 0) openComments.splice(i, 1); break }
        case 'w:hyperlink': { const href = rel.get(node.getAttribute('r:id'))?.target || '#'; held += `<a href="${h(/^(https?:|mailto:|#)/i.test(href) ? href : '#')}">${inline(node, state)}</a>`; break }
        case 'w:ins': case 'w:moveTo': held += change(node, 'ins', inline(node, state)); break
        case 'w:del': case 'w:moveFrom': held += change(node, 'del', inline(node, state)); break
        case 'w:fldSimple': held += field(node.getAttribute('w:instr') || '') || inline(node, state); break
        case 'w:smartTag': case 'w:sdt': case 'w:sdtContent': case 'w:customXml': held += inline(node, state); break
        case 'm:oMath': case 'm:oMathPara': held += h(byTag(node, 'm:t').map(t => t.textContent).join('')); break
      }
      flush()
      return out
    }
    const para = p => {
      const pr = childOf(p, 'pPr')
      const id = val(pr, 'pStyle')
      const name = styleOf(id).name
      const read = n => childOf(pr, n) || fromStyle(id, n)
      const heading = /^heading (\d)$/.exec(name)
      const css = []
      const jc = read('jc')?.getAttribute('w:val')
      if (jc && !['left', 'start'].includes(jc)) css.push(`text-align:${{ both: 'justify', distribute: 'justify', center: 'center', right: 'right', end: 'right' }[jc] || 'left'}`)
      const sp = childOf(pr, 'spacing')
      const line = sp?.getAttribute('w:line')
      if (line && (sp.getAttribute('w:lineRule') || 'auto') === 'auto') css.push(`line-height:${+(+line / 240).toFixed(2)}`)
      if (sp?.getAttribute('w:after') != null) css.push(`margin-bottom:${+sp.getAttribute('w:after') / 20}pt`)
      const ownNum = childOf(pr, 'numPr')
      const numPr = ownNum || fromStyle(id, 'numPr')
      const numId = val(numPr, 'numId') || (ownNum && val(fromStyle(id, 'numPr'), 'numId'))
      const listed = numId && numId !== '0' && !heading
      const ind = childOf(pr, 'ind')
      if (ind && !listed) {
        const px = k => Math.round(+(ind.getAttribute('w:' + k) || 0) / 15)
        const left = px('left') || px('start')
        const first = px('firstLine') - px('hanging')
        if (left) css.push(`margin-left:${left}px`)
        if (first) css.push(`text-indent:${first}px`)
      }
      const style = css.length ? ` style="${css.join(';')}"` : ''
      const state = {}
      boxes = []
      const inner = inline(p, state)
      const after = boxes.join('')
      const before = (state.pageBreak || on(pr, 'pageBreakBefore') ? '<div class="page-break" contenteditable="false"></div>' : '')
      if (state.pageBreak && !inner) return { html: before + after }
      const body = inner || '<br>'
      if (heading) return { html: `${before}<h${Math.min(6, +heading[1])}${style}>${body}</h${Math.min(6, +heading[1])}>${after}` }
      if (name === 'title') return { html: `${before}<h1 class="doc-title"${style}>${body}</h1>${after}` }
      if (name === 'subtitle') return { html: `${before}<p class="doc-subtitle"${style}>${body}</p>${after}` }
      if (/quote/.test(name)) return { html: `${before}<blockquote${style}>${body}</blockquote>${after}` }
      const wordList = /^list (bullet|number)(?: (\d))?$/.exec(name)
      if (listed || wordList) {
        const level = Math.min(8, +(val(ownNum, 'ilvl') || val(numPr, 'ilvl') || 0) || (wordList?.[2] ? +wordList[2] - 1 : 0))
        const def = levels.get(numId)?.[Math.min(level, (levels.get(numId)?.length || 1) - 1)]
        const box = /^[☐☑☒]\s?/.exec(inner)
        return { item: { tag: def?.tag || (wordList?.[1] === 'number' ? 'ol' : 'ul'), start: def?.start || 1, numId: wordList?.[2] ? null : numId, level, style, checked: box ? box[0][0] !== '☐' : null, html: (box ? inner.slice(box[0].length) : body) + after }, before }
      }
      return { html: `${before}<p${style}>${body}</p>${after}` }
    }
    /** List items with levels as nested lists. */
    const nest = items => {
      let at = 0
      const build = level => {
        const { tag, start, numId, checked } = items[at]
        const id = numId + ':' + level
        const from = tag === 'ol' && numId && level === 0 && counted.has(id) ? counted.get(id) : start
        let n = 0
        let out = ''
        while (at < items.length && items[at].level >= level) {
          if (items[at].level > level) { out = out.replace(/<\/li>$/, '') || '<li>'; out += build(items[at].level) + '</li>'; continue }
          if (items[at].tag !== tag || (items[at].numId !== numId && level === 0)) break
          const it = items[at++]
          n++
          out += `<li${it.style}${it.checked != null ? ` data-checked="${it.checked}"` : ''}>${it.html}</li>`
        }
        if (level === 0) counted.set(id, from + n)
        return `<${tag}${checked != null ? ' class="checklist"' : ''}${tag === 'ol' && from > 1 ? ` start="${from}"` : ''}>${out}</${tag}>`
      }
      let out = ''
      while (at < items.length) out += build(Math.min(items[at].level, 0) || 0)
      return out
    }
    const table = t => {
      const grid = byTag(childOf(t, 'tblGrid') || t, 'w:gridCol').map(g => +g.getAttribute('w:w') || 0)
      const rows = [...t.children].flatMap(r => (r.nodeName === 'w:sdt' ? byTag(r, 'w:tr') : r.nodeName === 'w:tr' ? [r] : []))
      const open = new Map() // grid column -> the cell a vertical merge started in
      const made = rows.map(r => {
        let col = +(val(childOf(r, 'trPr'), 'gridBefore') || 0)
        const head = on(childOf(r, 'trPr'), 'tblHeader')
        const cells = []
        for (const c of [...r.children].flatMap(x => (x.nodeName === 'w:sdt' ? byTag(x, 'w:tc') : x.nodeName === 'w:tc' ? [x] : []))) {
          const pr = childOf(c, 'tcPr')
          const span = +(val(pr, 'gridSpan') || 1)
          const merge = childOf(pr, 'vMerge')
          if (merge && merge.getAttribute('w:val') !== 'restart' && open.has(col)) { open.get(col).rows++; col += span; continue }
          const fill = childOf(pr, 'shd')?.getAttribute('w:fill')
          const width = grid.slice(col, col + span).reduce((a, b) => a + b, 0)
          const va = val(pr, 'vAlign')
          const css = [width ? `width:${Math.round(width / 15)}px` : '', fill && fill !== 'auto' ? `background-color:#${fill}` : '', va === 'center' ? 'vertical-align:middle' : va === 'bottom' ? 'vertical-align:bottom' : ''].filter(Boolean).join(';')
          const cell = { tag: head ? 'th' : 'td', span, rows: 1, css, html: block(c) }
          if (merge) open.set(col, cell); else open.delete(col)
          cells.push(cell)
          col += span
        }
        return cells
      })
      return '<table>' + made.map(cells => '<tr>' + cells.map(c => `<${c.tag}${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rows > 1 ? ` rowspan="${c.rows}"` : ''}${c.css ? ` style="${c.css}"` : ''}>${c.html}</${c.tag}>`).join('') + '</tr>').join('') + '</table>'
    }
    function block(node) {
      const out = []
      let items = []
      let section = 0
      const flush = () => { if (items.length) out.push(nest(items)); items = [] }
      for (const n of node.childNodes) {
        if (n.nodeName === 'w:p') {
          const saved = boxes
          const p = para(n)
          boxes = saved
          if (p.item) { if (p.before) { flush(); out.push(p.before) } items.push(p.item) } else { flush(); out.push(p.html) }
          // The end of a section with columns: what it held goes into a columns block.
          const sect = childOf(childOf(n, 'pPr'), 'sectPr')
          if (sect) { flush(); if (/^<p[^>]*><br><\/p>$/.test(out.at(-1) || '')) out.pop(); const cols = +(childOf(sect, 'cols')?.getAttribute('w:num') || 1); if (cols > 1) out.push(`<div class="columns-${Math.min(3, cols)}">${out.splice(section).join('')}</div>`); section = out.length }
        } else if (n.nodeName === 'w:tbl') { flush(); out.push(table(n)) } else if (/^w:(sdt|sdtContent|customXml|ins|moveTo)$/.test(n.nodeName)) { flush(); out.push(block(n)) }
      }
      flush()
      return out.join('')
    }
    return block(root)
  }
  const body = docXml.getElementsByTagName('w:body')[0]
  let html = body ? convert(body, 'word/document.xml') : ''
  if (notes.length) html += `<section class="footnotes"><hr><ol>${notes.map((n, i) => `<li id="fn-${i + 1}">${h(n)}</li>`).join('')}</ol></section>`
  const sect = childOf(body, 'sectPr')
  const relations = relationsOf(files, 'word/document.xml')
  const edge = kind => { const refs = [...(sect?.children || [])].filter(n => n.localName === kind + 'Reference'); const ref = refs.find(n => n.getAttribute('w:type') === 'default') || refs[0]; const target = relations.find(r => r.id === ref?.getAttribute('r:id'))?.target; const out = target && files.has(target) ? convert(xmlDoc(text(files.get(target))).documentElement, target) : ''; return /^(<p[^>]*><br><\/p>)*$/.test(out) ? '' : out }
  const size = childOf(sect, 'pgSz')
  const mar = childOf(sect, 'pgMar')
  let page = null
  if (size) {
    const mm = v => +(+v / 56.6929).toFixed(1)
    const [w, hh] = [mm(size.getAttribute('w:w')), mm(size.getAttribute('w:h'))]
    const paper = Object.keys(PAPER_MM).find(k => Math.abs(PAPER_MM[k][0] - Math.min(w, hh)) < 3 && Math.abs(PAPER_MM[k][1] - Math.max(w, hh)) < 3) || 'A4'
    page = { size: paper, orient: w > hh ? 'landscape' : 'portrait', ...(mar ? { margins: { t: mm(Math.abs(mar.getAttribute('w:top'))), r: mm(mar.getAttribute('w:right')), b: mm(Math.abs(mar.getAttribute('w:bottom'))), l: mm(mar.getAttribute('w:left')) } } : {}) }
  }
  return { html, header: edge('header'), footer: edge('footer'), comments: comments.filter(c => html.includes(`data-comment="${c.id}"`)), page }
}

// ================= PPTX =================
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const SLIDE_W = 960
const SLIDE_H = 540
/** How tall a deck's slides are: 540 for widescreen, 720 for the older 4:3 shape. */
export const slideHeight = deck => deck?.h || SLIDE_H
const EMU = 12192000 / SLIDE_W // 16:9 at 13.333in wide
const GEOM = { rect: 'rect', round: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', arrow: 'rightArrow', star: 'star5', line: 'line', hexagon: 'hexagon', chevron: 'chevron', cloud: 'cloud', heart: 'heart', plus: 'mathPlus', pentagon: 'pentagon', octagon: 'octagon', trapezoid: 'trapezoid', parallelogram: 'parallelogram', left: 'leftArrow', up: 'upArrow', down: 'downArrow', callout: 'wedgeRectCallout' }
const gradXml = g => `<a:gradFill rotWithShape="1"><a:gsLst>${g.stops.map(st => `<a:gs pos="${Math.round(st.pos * 1000)}"><a:srgbClr val="${hex(st.color) || 'FFFFFF'}"/></a:gs>`).join('')}</a:gsLst>${g.radial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round((g.angle || 0) * 60000)}" scaled="0"/>`}</a:gradFill>`
/** A fill (colour string, gradient or picture; see office-slides.js fillCss) as DrawingML. `pic(src)` stores a
 * picture and returns its relationship id. */
const fill = (c, pic) => {
  if (c && typeof c === 'object') {
    if (c.grad?.stops?.length) return gradXml(c.grad)
    const rid = c.img && pic?.(c.img)
    return rid ? `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${rid}"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` : '<a:noFill/>'
  }
  return hex(c) ? `<a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill>` : '<a:noFill/>'
}

/** Rich text (its HTML) as DrawingML paragraphs; `link(url)` stores a hyperlink and returns its relationship id. */
function paragraphs(html, o, link) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html')
  const base = (o.size || 24) * 0.75
  const paras = []
  let cur = null
  const start = p => { cur = { runs: [], ...p }; paras.push(cur) }
  const walk = (node, st, p) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim() || (n.nodeValue && cur)) { if (!cur) start(p); cur.runs.push({ t: n.nodeValue.replace(/[\t\r\n]+/g, ' '), ...st }) } continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      const css = cssOf(n)
      const s = { ...st }
      if (/^(b|strong|th)$/.test(tag) || /bold|[6-9]00/.test(css.fontWeight || '')) s.b = true
      else if (/normal|[1-4]00/.test(css.fontWeight || '')) s.b = false
      if (/^(i|em)$/.test(tag) || css.fontStyle === 'italic') s.i = true
      if (css.fontStyle === 'normal') s.i = false
      if (tag === 'u' || /underline/.test(css.textDecoration || '')) s.u = true
      if (/^(s|strike|del)$/.test(tag) || /line-through/.test(css.textDecoration || '')) s.st = true
      if (tag === 'sup') s.base = 30000
      if (tag === 'sub') s.base = -25000
      if (tag === 'font' && n.getAttribute('color')) s.color = n.getAttribute('color')
      if (tag === 'font' && n.getAttribute('face')) s.font = n.getAttribute('face')
      if (css.color) s.color = css.color
      if (css.fontFamily) s.font = css.fontFamily.split(',')[0].replace(/["']/g, '').trim()
      const size = /([\d.]+)(px|pt|em|%)/.exec(css.fontSize || '')
      if (size) s.pt = +size[1] * { px: 0.75, pt: 1, em: st.pt || base, '%': (st.pt || base) / 100 }[size[2]]
      if (tag === 'a' && link && /^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) s.link = link(n.getAttribute('href'))
      if (tag === 'br') { if (!cur) start(p); cur.runs.push({ br: true, ...s }); continue }
      if (/^(ul|ol)$/.test(tag)) { cur = null; walk(n, s, { ...p, list: tag, level: p.list ? (p.level || 0) + 1 : 0 }); cur = null; continue }
      if (/^(p|div|li|h\d|tr|blockquote)$/.test(tag)) {
        const own = { ...p, ...(css.textAlign ? { align: css.textAlign } : {}), ...(tag === 'li' ? {} : p.inItem ? {} : { list: null }) }
        // The paragraph inside a list item is the item.
        if (!(p.inItem && cur && !cur.runs.length)) start(own)
        if (tag === 'li') own.inItem = true
        walk(n, s, own)
        cur = null
        continue
      }
      walk(n, s, p)
    }
  }
  walk(doc.body, {}, {})
  if (!paras.length) start({})
  const run = r => {
    const sz = Math.round((r.pt || base) * 100)
    const props = `<a:rPr lang="en-US" sz="${sz}"${(r.b ?? o.bold) ? ' b="1"' : r.b === false ? ' b="0"' : ''}${(r.i ?? o.italic) ? ' i="1"' : ''}${r.u ? ' u="sng"' : ''}${r.st ? ' strike="sngStrike"' : ''}${r.base ? ` baseline="${r.base}"` : ''} dirty="0">${fill(r.color || o.color || '#111111')}<a:latin typeface="${esc(r.font || o.font || 'Calibri')}"/>${r.link ? `<a:hlinkClick r:id="${r.link}"/>` : ''}</a:rPr>`
    return r.br ? `<a:br>${props}</a:br>` : `<a:r>${props}<a:t>${esc(r.t)}</a:t></a:r>`
  }
  return paras.map(p => {
    const algn = { center: 'ctr', right: 'r', justify: 'just' }[p.align || o.align] || 'l'
    const lvl = p.list ? p.level : 0
    return `<a:p><a:pPr algn="${algn}"${p.list ? ` marL="${342900 + lvl * 342900}" indent="-342900"${lvl ? ` lvl="${lvl}"` : ''}` : ''}>${p.list === 'ol' ? '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>' : p.list ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>'}</a:pPr>${p.runs.map(run).join('')}<a:endParaRPr lang="en-US" sz="${Math.round(base * 100)}"/></a:p>`
  }).join('')
}
const textBody = (o, link) => `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${o.valign === 'middle' ? 'ctr' : o.valign === 'bottom' ? 'b' : 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs(o.html, o, link)}</p:txBody>`
/** A box that is only a table, as a real PowerPoint table. */
function tableXml(o, n, xfrm, link) {
  const doc = new DOMParser().parseFromString(`<body>${o.html}</body>`, 'text/html')
  const rows = [...doc.querySelectorAll('tr')]
  const cols = Math.max(1, ...rows.map(r => [...r.children].reduce((a, c) => a + (+c.getAttribute('colspan') || 1), 0)))
  const heights = rows.map(r => parseFloat(cssOf(r).height) || o.h / rows.length)
  const widths = Array.from({ length: cols }, (_, i) => parseFloat(cssOf(rows[0]?.children[i] || r0).width) || 0)
  const known = widths.reduce((a, b) => a + b, 0)
  const w = widths.map(x => (rows[0]?.children.length === cols && known && widths.every(Boolean) ? x / known * o.w : o.w / cols))
  const down = new Map()
  const body = rows.map((r, i) => {
    let out = ''
    let col = 0
    const carry = () => { while (down.get(col) > 0) { down.set(col, down.get(col) - 1); out += '<a:tc vMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'; col++ } }
    for (const c of r.children) {
      carry()
      const span = +c.getAttribute('colspan') || 1
      const tall = +c.getAttribute('rowspan') || 1
      const css = cssOf(c)
      const own = { ...o, bold: c.tagName === 'TH' || o.bold, align: css.textAlign || o.align, color: css.color || o.color }
      const bg = hex(css.backgroundColor)
      out += `<a:tc${span > 1 ? ` gridSpan="${span}"` : ''}${tall > 1 ? ` rowSpan="${tall}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphs(c.innerHTML, own, link)}</a:txBody><a:tcPr>${['L', 'R', 'T', 'B'].map(s => `<a:ln${s} w="9525">${fill(o.color || '#808080')}</a:ln${s}>`).join('')}${bg ? `<a:solidFill><a:srgbClr val="${bg}"/></a:solidFill>` : '<a:noFill/>'}</a:tcPr></a:tc>`
      for (let k = 1; k < span; k++) out += '<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'
      if (tall > 1) for (let k = 0; k < span; k++) down.set(col + k, tall - 1)
      col += span
    }
    carry()
    return `<a:tr h="${Math.round(heights[i] * EMU)}">${out}</a:tr>`
  }).join('')
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${n}" name="Table ${n}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm(o).replace(/a:xfrm/g, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${w.map(x => `<a:gridCol w="${Math.round(x * EMU)}"/>`).join('')}</a:tblGrid>${body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}
const r0 = { getAttribute: () => '' }
const isTable = o => o.type === 'text' && /^\s*(<p>\s*(<br>)?\s*<\/p>)?\s*<table[\s\S]*<\/table>\s*(<p>\s*(<br>)?\s*<\/p>)?\s*$/i.test(o.html || '')
/** A slide's chart ({ type, title, labels, series }) as a chart part with its numbers inside. */
function slideChart(ch) {
  const rows = [['', ...ch.series.map(s => s.name)], ...ch.labels.map((l, i) => [l, ...ch.series.map(s => s.values[i])])]
  const sheet = { name: 'Sheet1' }
  const calc = { value: (_, r, c) => rows[r]?.[c] ?? null }
  return chartXml({ type: ch.type, title: ch.title, stack: ch.stack }, sheet, { r1: 0, c1: 0, r2: rows.length - 1, c2: ch.series.length }, calc, (_, r1, c1, r2 = r1, c2 = c1) => `Sheet1!$${colName(c1)}$${r1 + 1}` + (r2 !== r1 || c2 !== c1 ? `:$${colName(c2)}$${r2 + 1}` : ''))
}

/** A deck (office-slides.js) as a .pptx Blob: text boxes, shapes, images, backgrounds, transitions, notes as text. */
// PowerPoint preset ids per class: [presetID, transition filter]. Entrance and exit share ids, as PowerPoint does.
const PRESET = { appear: [1, null], fade: [10, 'fade'], fly: [2, 'fade'], wipe: [22, 'wipe(down)'], zoom: [53, 'fade'] }
const EMPH_PRESET = { grow: 6, spin: 8, pulse: 26, teeter: 32, flash: 35 }
const EFFECT_OF = Object.fromEntries(Object.entries(PRESET).map(([k, [id]]) => [id, k]))
const EMPH_OF = Object.fromEntries(Object.entries(EMPH_PRESET).map(([k, id]) => [id, k]))
const NODE = { click: 'clickEffect', with: 'withEffect', after: 'afterEffect' }
/**
 * Animations as PowerPoint's timing tree. `groups` = click groups from animGroups(), each item `{ spid, a }`;
 * `auto` = the first group starts with the slide. Entrance, emphasis, exit and motion paths, each with its
 * on-click, with-previous or after-previous start and its delay inside the click.
 */
function timingXml(groups, auto = false, tall = SLIDE_H) {
  if (!groups.length) return ''
  let id = 2
  const tgt = spid => `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`
  const vis = (spid, v, delay = 0) => `<p:set><p:cBhvr><p:cTn id="${++id}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst></p:cTn>${tgt(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${v}"/></p:to></p:set>`
  const behaviour = (spid, a, ms) => {
    const kind = a.kind || 'entr'
    if (kind === 'entr' || kind === 'exit') {
      const filter = (PRESET[a.effect] || PRESET.fade)[1]
      const fx = filter ? `<p:animEffect transition="${kind === 'entr' ? 'in' : 'out'}" filter="${filter}"><p:cBhvr><p:cTn id="${++id}" dur="${ms}"/>${tgt(spid)}</p:cBhvr></p:animEffect>` : ''
      return kind === 'entr' ? vis(spid, 'visible') + fx : fx + vis(spid, 'hidden', filter ? ms - 1 : 0)
    }
    if (kind === 'path') return `<p:animMotion origin="layout" path="M 0 0 L ${((a.dx || 0) / SLIDE_W).toFixed(4)} ${((a.dy || 0) / tall).toFixed(4)} E" pathEditMode="relative"><p:cBhvr><p:cTn id="${++id}" dur="${ms}" fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`
    if (a.effect === 'spin' || a.effect === 'teeter') return `<p:animRot by="${a.effect === 'spin' ? 21600000 : 300000}"><p:cBhvr><p:cTn id="${++id}" dur="${ms}"${a.effect === 'teeter' ? ' autoRev="1"' : ''} fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`
    if (a.effect === 'flash') return `<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="${++id}" dur="${ms}" autoRev="1"/>${tgt(spid)}</p:cBhvr></p:animEffect>`
    return `<p:animScale><p:cBhvr><p:cTn id="${++id}" dur="${ms}"${a.effect === 'pulse' ? ' autoRev="1"' : ''} fill="hold"/>${tgt(spid)}</p:cBhvr><p:by x="${a.effect === 'pulse' ? 108000 : 130000}" y="${a.effect === 'pulse' ? 108000 : 130000}"/></p:animScale>`
  }
  const clicks = groups.map((g, gi) => {
    const outer = ++id
    let start = 0
    let end = 0
    const items = g.map(({ spid, a }) => {
      const kind = a.kind || 'entr'
      const ms = Math.round((a.dur ?? (kind === 'path' ? 1 : 0.5)) * 1000)
      const at = a.trigger === 'after' ? end : a.trigger === 'with' ? start : 0
      start = at
      end = Math.max(end, at + ms)
      const preset = kind === 'emph' ? EMPH_PRESET[a.effect] || 26 : kind === 'path' ? 0 : (PRESET[a.effect] || PRESET.fade)[0]
      const mid = ++id
      const eff = ++id
      return `<p:par><p:cTn id="${mid}" fill="hold"><p:stCondLst><p:cond delay="${at}"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${eff}" presetID="${preset}" presetClass="${kind}" presetSubtype="${a.effect === 'fly' ? 4 : 0}" fill="hold" nodeType="${NODE[a.trigger] || 'clickEffect'}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${behaviour(spid, a, ms)}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
    }).join('')
    const cond = gi === 0 && auto ? '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : '<p:cond delay="indefinite"/>'
    return `<p:par><p:cTn id="${outer}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>${items}</p:childTnLst></p:cTn></p:par>`
  }).join('')
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
}

/** A deck (office-slides.js) as a .pptx Blob: text boxes, shapes, pictures, backgrounds, transitions with rehearsed
 * timings, click animations, notes, the slide master's own objects, and the deck theme as the PowerPoint theme. */
export function writePptx(deck) {
  const H = slideHeight(deck)
  const media = []
  const extra = [] // links and charts: { part, id, type, target, external }
  const charts = []
  const addLink = part => url => { const id = 'rIdX' + (extra.length + 1); extra.push([part, id, 'hyperlink', url, 'External']); return id }
  /** Stores a data: picture for `part` and returns its relationship id (rId11 onwards). */
  const addMedia = (src, part) => {
    const m = /^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/.exec(src || '')
    if (!m) return null
    media.push({ part, name: `image${media.length + 1}.${m[1] === 'jpg' ? 'jpeg' : m[1]}`, bytes: Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0)) })
    return 'rId' + (10 + media.filter(x => x.part === part).length)
  }
  const xfrm = o => `<a:xfrm${o.rot ? ` rot="${Math.round(o.rot * 60000)}"` : ''}><a:off x="${Math.round(o.x * EMU)}" y="${Math.round(o.y * EMU)}"/><a:ext cx="${Math.max(1, Math.round(o.w * EMU))}" cy="${Math.max(1, Math.round(o.h * EMU))}"/></a:xfrm>`
  /** Shapes of one part; pictures go to media with relationship ids rId10… of that part. */
  const shapesXml = (objects, part) => {
    let id = 2
    const ids = new Map()
    const xml = objects.map(o => {
      const n = id++
      ids.set(o.id, n)
      const pic = src => addMedia(src, part)
      const link = addLink(part)
      if (isTable(o)) return tableXml(o, n, xfrm, link)
      if (o.chart?.series?.length) {
        charts.push(slideChart(o.chart))
        const rid = 'rIdX' + (extra.length + 1)
        extra.push([part, rid, 'chart', `../charts/chart${charts.length}.xml`])
        return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${n}" name="Chart ${n}" descr="${esc(o.alt || '')}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(o).replace(/a:xfrm/g, 'p:xfrm')}<a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" r:id="${rid}"/></a:graphicData></a:graphic></p:graphicFrame>`
      }
      if (o.type === 'image') {
        const rid = pic(o.src)
        if (!rid) return ''
        return `<p:pic><p:nvPicPr><p:cNvPr id="${n}" name="Picture ${n}" descr="${esc(o.alt || '')}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/>${o.crop ? `<a:srcRect${['l', 't', 'r', 'b'].map(k => (o.crop[k] ? ` ${k}="${Math.round(o.crop[k] * 100000)}"` : '')).join('')}/>` : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(o)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
      }
      const geom = o.type === 'text' ? 'rect' : o.geom || GEOM[o.shape] || 'rect'
      const line = o.stroke ? `<a:ln w="${Math.round((o.strokeWidth || 2) * 12700)}">${fill(o.stroke)}</a:ln>` : '<a:ln><a:noFill/></a:ln>'
      return `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${o.type === 'text' ? 'TextBox' : 'Shape'} ${n}"/><p:cNvSpPr${o.type === 'text' ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(o)}<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${o.type === 'text' && !o.fill ? '<a:noFill/>' : fill(o.fill, pic)}${geom === 'line' ? `<a:ln w="${Math.round((o.strokeWidth || 3) * 12700)}">${fill(o.stroke || o.fill || '#333333')}</a:ln>` : line}</p:spPr>${textBody({ ...o, html: o.html || '' }, link)}</p:sp>`
    }).join('')
    return { xml, ids }
  }
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
  const T = deck.theme === 'custom' && deck.customTheme ? deck.customTheme : deck.themeColors || null
  const slideXml = deck.slides.map((slide, si) => {
    const { xml: shapes, ids } = shapesXml(slide.objects, 'slide' + si)
    const bg = slide.bg || deck.bg
    const trans = { fade: '<p:fade/>', push: '<p:push dir="u"/>', wipe: '<p:wipe dir="r"/>', zoom: '<p:zoom/>', cover: '<p:cover dir="l"/>' }[slide.transition]
    const adv = slide.advance != null ? ` advTm="${Math.round(slide.advance * 1000)}"` : ''
    const { groups, auto } = animGroups({ objects: slide.objects.filter(o => ids.has(o.id)) })
    const timing = timingXml(groups.map(g => g.map(({ o, a }) => ({ spid: ids.get(o.id), a }))), auto, H)
    const bgXml = bg && (typeof bg === 'object' || hex(bg)) ? `<p:bg><p:bgPr>${fill(bg, src => addMedia(src, 'slide' + si))}<a:effectLst/></p:bgPr></p:bg>` : ''
    return XML + `<p:sld xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}"${slide.hidden ? ' show="0"' : ''}><p:cSld>${bgXml}<p:spTree>${group}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${trans || adv ? `<p:transition spd="med"${adv}>${trans || ''}</p:transition>` : ''}${timing}</p:sld>`
  })
  const masterShapes = shapesXml(deck.master?.objects || [], 'master').xml
  const notesXml = deck.slides.map((s, i) => s.notes ? XML + `<p:notes xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image ${i + 1}"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes ${i + 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${s.notes.split('\n').map(l => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(l)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>` : null)
  const hasNotes = notesXml.some(Boolean)
  const theme = XML + `<a:theme xmlns:a="${A}" name="OCADE"><a:themeElements><a:clrScheme name="OCADE"><a:dk1><a:srgbClr val="${hex(T?.text) || '000000'}"/></a:dk1><a:lt1><a:srgbClr val="${hex(T?.bg) || 'FFFFFF'}"/></a:lt1><a:dk2><a:srgbClr val="${hex(T?.title) || '1F2937'}"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="${hex(T?.accent) || '2563EB'}"/></a:accent1><a:accent2><a:srgbClr val="F59E0B"/></a:accent2><a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="EF4444"/></a:accent4><a:accent5><a:srgbClr val="8B5CF6"/></a:accent5><a:accent6><a:srgbClr val="14B8A6"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="OCADE"><a:majorFont><a:latin typeface="${esc(T?.titleFont || T?.font || 'Calibri Light')}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${esc(T?.font || 'Calibri')}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="OCADE"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  const tree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>'
  const master = XML + `<p:sldMaster xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}"><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${group}${masterShapes}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`
  const layout = XML + `<p:sldLayout xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}" type="blank" preserve="1"><p:cSld name="Blank">${tree}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
  const notesMaster = XML + `<p:notesMaster xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}"><p:cSld>${tree}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`
  const n = deck.slides.length
  const files = {
    '[Content_Types].xml': XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${hasNotes ? '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' : ''}${deck.slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}${charts.map((_, i) => `<Override PartName="/ppt/charts/chart${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join('')}${notesXml.map((x, i) => (x ? `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` : '')).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', PKG + '/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(deck.name)}</dc:title><dc:creator>OCADE</dc:creator></cp:coreProperties>`,
    'ppt/presentation.xml': XML + `<p:presentation xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}" saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${hasNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${n + 3}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="${Math.round(H * EMU)}"${H === 720 ? ' type="custom"' : ''}/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...deck.slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]), [`rId${n + 2}`, 'theme', 'theme/theme1.xml'], ...(hasNotes ? [[`rId${n + 3}`, 'notesMaster', 'notesMasters/notesMaster1.xml']] : [])]),
    'ppt/slideMasters/slideMaster1.xml': master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml'], ...media.filter(m => m.part === 'master').map((m, j) => [`rId${10 + j + 1}`, 'image', '../media/' + m.name]), ...extra.filter(x => x[0] === 'master').map(x => x.slice(1))]),
    'ppt/slideLayouts/slideLayout1.xml': layout,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': theme
  }
  if (hasNotes) {
    files['ppt/notesMasters/notesMaster1.xml'] = notesMaster
    files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = rels([['rId1', 'theme', '../theme/theme2.xml']])
    files['ppt/theme/theme2.xml'] = theme
  }
  slideXml.forEach((x, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] = x
    const mine = media.filter(m => m.part === 'slide' + i)
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(notesXml[i] ? [['rId2', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]] : []), ...mine.map((m, j) => [`rId${10 + j + 1}`, 'image', '../media/' + m.name]), ...extra.filter(x => x[0] === 'slide' + i).map(x => x.slice(1))])
    if (notesXml[i]) {
      files[`ppt/notesSlides/notesSlide${i + 1}.xml`] = notesXml[i]
      files[`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`] = rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${i + 1}.xml`]])
    }
  })
  for (const m of media) files['ppt/media/' + m.name] = m.bytes
  charts.forEach((x, i) => { files[`ppt/charts/chart${i + 1}.xml`] = x })
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}

/** A chart part's type and its cached numbers: { type, title, labels, series }. */
function chartOf(cx) {
  const plot = [...(tagOf(cx, 'plotArea')?.children || [])].find(n => /Chart$/.test(n.localName))
  if (!plot) return null
  const kind = plot.localName.replace(/(3D)?Chart$/, '')
  const type = kind === 'bar' ? (tagOf(plot, 'barDir')?.getAttribute('val') === 'bar' ? 'bar' : 'column') : { line: 'line', area: 'area', pie: 'pie', ofPie: 'pie', doughnut: 'doughnut', scatter: 'scatter', bubble: 'scatter', radar: 'line' }[kind] || 'column'
  const points = node => { const out = []; for (const pt of tags(node, 'pt')) out[+pt.getAttribute('idx')] = tagOf(pt, 'v')?.textContent ?? ''; return out }
  const sers = tags(plot, 'ser')
  const series = sers.map((s, i) => ({ name: points(childOf(s, 'tx'))[0] || 'Series ' + (i + 1), values: Array.from(points(childOf(s, 'val') || childOf(s, 'yVal')), v => Number(v) || 0) }))
  if (!series.some(s => s.values.length)) return null
  const labels = points(childOf(sers[0], 'cat') || childOf(sers[0], 'xVal'))
  const n = Math.max(...series.map(s => s.values.length))
  const stack = tagOf(plot, 'grouping')?.getAttribute('val')
  return { type, title: tags(childOf(tagOf(cx, 'chart'), 'title'), 't').map(t => t.textContent).join(''), labels: Array.from({ length: n }, (_, i) => labels[i] ?? String(i + 1)), series, ...(/tacked$/.test(stack || '') ? { stack } : {}) }
}

/**
 * A .pptx file to a deck: the theme's colours and fonts, each slide's text boxes, shapes and pictures (positions
 * kept; placeholders take their position and text size from the slide layout or master), backgrounds, notes,
 * transitions with timings, click animations, hidden slides, and the master's own objects.
 */
export async function readPptx(buffer, name = 'Presentation') {
  const files = await unzip(buffer, n => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|slideLayouts\/slideLayout\d+\.xml|slideLayouts\/_rels\/slideLayout\d+\.xml\.rels|slideMasters\/slideMaster\d+\.xml|slideMasters\/_rels\/slideMaster\d+\.xml\.rels|theme\/theme\d+\.xml|notesSlides\/notesSlide\d+\.xml|charts\/chart[^/]*\.xml|media\/.+)$/.test(n))
  if (!files.has('ppt/presentation.xml')) throw new Error('not a PowerPoint file')
  const pres = xmlDoc(text(files.get('ppt/presentation.xml')))
  const sz = byTag(pres, 'p:sldSz')[0]
  const scale = SLIDE_W / (+sz?.getAttribute('cx') || 12192000)
  const px = hundredths => hundredths / 100 * 12700 * scale // text size in the file -> pixels on a 960 pixel wide slide
  const tall = Math.round((+sz?.getAttribute('cy') || 6858000) * scale)
  const relsOf = path => { const rp = path.replace(/([^/]+)$/, '_rels/$1.rels'); return files.has(rp) ? byTag(xmlDoc(text(files.get(rp))), 'Relationship').map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type').split('/').pop(), target: resolvePath(path, r.getAttribute('Target')) })) : [] }
  const resolvePath = (base, t) => { const parts = (t.startsWith('/') ? t.slice(1) : base.replace(/[^/]+$/, '') + t).split('/'); const out = []; for (const x of parts) x === '..' ? out.pop() : x !== '.' && out.push(x); return out.join('/') }
  const doc = path => (files.has(path) ? xmlDoc(text(files.get(path))) : null)
  const b64 = bytes => { let s2 = ''; for (let i = 0; i < bytes.length; i += 0x8000) s2 += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s2) }
  // Theme colours and fonts (through the first slide master).
  const masterPath = relsOf('ppt/presentation.xml').find(r => r.type === 'slideMaster')?.target || 'ppt/slideMasters/slideMaster1.xml'
  const themePath = relsOf(masterPath).find(r => r.type === 'theme')?.target || 'ppt/theme/theme1.xml'
  const th = doc(themePath)
  const scheme = {}
  if (th) for (const k of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']) { const n = th.getElementsByTagName('a:' + k)[0]; const c = n?.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val') || n?.getElementsByTagName('a:sysClr')[0]?.getAttribute('lastClr'); if (c) scheme[k] = '#' + c.toLowerCase() }
  const font = kind => th?.getElementsByTagName('a:' + kind)[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') || ''
  const MAP = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
  const colorOf = node => {
    const c = node && (node.getElementsByTagName('a:srgbClr')[0] || node.getElementsByTagName('a:schemeClr')[0] || node.getElementsByTagName('a:sysClr')[0] || node.getElementsByTagName('a:prstClr')[0])
    if (!c) return null
    const v = c.getAttribute('val')
    const base = c.tagName === 'a:srgbClr' ? '#' + v.toLowerCase() : c.tagName === 'a:schemeClr' ? scheme[MAP[v] || v] : c.tagName === 'a:sysClr' ? '#' + (c.getAttribute('lastClr') || '000000').toLowerCase() : { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00' }[v]
    if (!base) return null
    const by = n => { const x = childOf(c, n)?.getAttribute('val'); return x == null ? null : +x / 100000 }
    const [mod, off, shade, tint] = ['lumMod', 'lumOff', 'shade', 'tint'].map(by)
    if (mod == null && off == null && shade == null && tint == null) return base
    // Lighter and darker variants of theme colours ("Accent 1, Lighter 40%").
    return '#' + [1, 3, 5].map(i => { let x = parseInt(base.slice(i, i + 2), 16) / 255; if (mod != null) x *= mod; if (off != null) x += off; if (shade != null) x *= shade; if (tint != null) x = 1 - (1 - x) * tint; return Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0') }).join('')
  }
  const customTheme = th ? { name: 'Imported', bg: scheme.lt1 || '#ffffff', title: scheme.dk1 || '#111111', text: scheme.dk1 || '#222222', accent: scheme.accent1 || '#2563eb', font: font('minorFont') || 'Calibri', titleFont: font('majorFont') || font('minorFont') || 'Calibri' } : null
  const par0 = pres.createElement('x')
  // Placeholders on layouts and masters: where a slide's empty placeholder sits and how big its text is.
  const phIndex = path => {
    const d = doc(path)
    const out = []
    if (!d) return out
    for (const sp of byTag(d, 'p:sp')) { const ph = byTag(sp, 'p:ph')[0]; const off = byTag(sp, 'a:off')[0]; if (!ph || !off) continue; const ext = byTag(sp, 'a:ext')[0]; out.push({ type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx'), x: +off.getAttribute('x'), y: +off.getAttribute('y'), w: +ext.getAttribute('cx'), h: +ext.getAttribute('cy'), sz: byTag(sp, 'a:defRPr')[0]?.getAttribute('sz') || byTag(sp, 'a:rPr')[0]?.getAttribute('sz'), plain: !!byTag(byTag(sp, 'a:lstStyle')[0] || sp, 'a:buNone').length, anchor: byTag(sp, 'a:bodyPr')[0]?.getAttribute('anchor'), algn: byTag(byTag(sp, 'a:lstStyle')[0] || par0, 'a:lvl1pPr')[0]?.getAttribute('algn') }) }
    return out
  }
  const masterPh = phIndex(masterPath)
  const md = doc(masterPath)
  const masterTitleSz = md?.getElementsByTagName('p:titleStyle')[0]?.getElementsByTagName('a:defRPr')[0]?.getAttribute('sz')
  const levelSz = [1, 2, 3, 4, 5].map(n => +(byTag(md?.getElementsByTagName('p:bodyStyle')[0] || par0, `a:lvl${n}pPr`)[0]?.getElementsByTagName('a:defRPr')[0]?.getAttribute('sz') || 0))
  const titleRun = md?.getElementsByTagName('p:titleStyle')[0]?.getElementsByTagName('a:defRPr')[0]
  const masterTitleBold = titleRun?.getAttribute('b') === '1'
  const masterTitleColor = colorOf(childOf(titleRun, 'solidFill'))
  const masterBodySz = md?.getElementsByTagName('p:bodyStyle')[0]?.getElementsByTagName('a:defRPr')[0]?.getAttribute('sz')
  const findPh = (list, type, idx) => list.find(p => idx != null && p.idx === idx) || list.find(p => p.type === type || (type === 'ctrTitle' && p.type === 'title') || (type === 'subTitle' && p.type === 'body'))
  const place = p => ({ x: Math.round(p.x * scale), y: Math.round(p.y * scale), w: Math.round(p.w * scale), h: Math.round(p.h * scale), rot: p.rot || 0 })
  const pos = node => {
    const x = byTag(byTag(node, 'p:spPr')[0] || node, 'a:xfrm')[0]
    if (!x) return null
    const off = byTag(x, 'a:off')[0]
    const ext = byTag(x, 'a:ext')[0]
    const rot = x.getAttribute('rot')
    return { x: +(off?.getAttribute('x') || 0), y: +(off?.getAttribute('y') || 0), w: +(ext?.getAttribute('cx') || 0), h: +(ext?.getAttribute('cy') || 0), rot: rot ? +rot / 60000 : 0 }
  }
  const fontName = n => { const f = n?.getAttribute('typeface'); return !f ? '' : f === '+mn-lt' ? customTheme?.font : f === '+mj-lt' ? customTheme?.titleFont : f }
  const h = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  /** The paragraphs of a text body as HTML; what differs from the box's own `base` look goes on each run. */
  const htmlOf = (body, base, rels2, bulleted = false, shrink = 1) => {
    const plain = base.plain || base // how text without its own settings looks
    const items = [...(body?.children || [])].filter(n => n.tagName === 'a:p').map(par => {
      const pPr = childOf(par, 'pPr')
      const level = +(pPr?.getAttribute('lvl') || 0)
      const list = childOf(pPr, 'buNone') ? null : childOf(pPr, 'buAutoNum') ? 'ol' : childOf(pPr, 'buChar') || bulleted || (level && !base.free) ? 'ul' : null
      const align = { ctr: 'center', r: 'right', just: 'justify', l: 'left' }[pPr?.getAttribute('algn')]
      const levelSize = bulleted && level && levelSz[level] ? levelSz[level] : null
      const t = [...par.children].map(r => {
        if (r.tagName === 'a:br') return '<br>'
        if (r.tagName !== 'a:r' && r.tagName !== 'a:fld') return ''
        const pr = childOf(r, 'rPr')
        let out = h(childOf(r, 't')?.textContent || '')
        if (!out) return ''
        const sz = +(pr?.getAttribute('sz') || levelSize || 0)
        const size = Math.round((sz ? px(sz) * shrink : plain.size) * 10) / 10
        const color = colorOf(childOf(pr, 'solidFill')) || plain.color
        const font2 = fontName(childOf(pr, 'latin')) || plain.font
        const b = pr?.getAttribute('b') ?? (plain.bold ? '1' : '0')
        const css = [Math.abs(size - base.size) > 0.6 ? `font-size:${size}px` : '', color && color !== base.color ? `color:${color}` : '', font2 && font2 !== base.font ? `font-family:${font2.replace(/[;:"'<>]/g, '')}` : '', b === '0' && base.bold ? 'font-weight:400' : ''].filter(Boolean).join(';')
        if (b === '1' && !base.bold) out = `<strong>${out}</strong>`
        if (pr?.getAttribute('i') === '1') out = `<em>${out}</em>`
        if (/^(sng|dbl|heavy|wavy|dash|dot)/.test(pr?.getAttribute('u') || '')) out = `<u>${out}</u>`
        if (/^(sng|dbl)Strike$/.test(pr?.getAttribute('strike') || '')) out = `<s>${out}</s>`
        const up = +(pr?.getAttribute('baseline') || 0)
        if (up) out = up > 0 ? `<sup>${out}</sup>` : `<sub>${out}</sub>`
        if (css) out = `<span style="${css}">${out}</span>`
        const url = rels2.get(childOf(pr, 'hlinkClick')?.getAttribute('r:id'))
        return /^(https?:|mailto:)/i.test(url || '') ? `<a href="${h(url)}">${out}</a>` : out
      }).join('')
      return { level, list: t ? list : null, t, css: align && align !== (base.align || 'left') ? ` style="text-align:${align}"` : '' }
    })
    let at = 0
    const nest = level => {
      const tag = items[at].list
      let out = ''
      while (at < items.length && items[at].list && items[at].level >= level) {
        if (items[at].level > level) { const inner = nest(items[at].level); out = out ? out.replace(/<\/li>$/, inner + '</li>') : `<li>${inner}</li>`; continue }
        if (items[at].list !== tag) break
        out += `<li${items[at].css}>${items[at].t}</li>`
        at++
      }
      return `<${tag}>${out}</${tag}>`
    }
    let out = ''
    while (at < items.length) { if (items[at].list) out += nest(0); else { out += `<p${items[at].css}>${items[at].t || '<br>'}</p>`; at++ } }
    return out
  }
  const picOf = (rid, rels2) => { const f = rels2.get(rid); const bytes = f && /\.(png|jpe?g|gif)$/i.test(f) && files.get(f); return bytes ? `data:image/${/\.png$/i.test(f) ? 'png' : /\.gif$/i.test(f) ? 'gif' : 'jpeg'};base64,${b64(bytes)}` : null }
  /** The fill set directly on `node` (spPr or bgPr; its line's fill is not it): colour, gradient or picture. */
  const fillOf = (node, rels2) => {
    const own = [...node.children]
    const solid = own.find(c => c.tagName === 'a:solidFill')
    if (solid) return colorOf(solid)
    const grad = own.find(c => c.tagName === 'a:gradFill')
    if (grad) {
      const stops = byTag(grad, 'a:gs').map(gs => ({ pos: Math.round(+gs.getAttribute('pos') / 1000), color: colorOf(gs) || '#ffffff' })).sort((a, b) => a.pos - b.pos)
      const lin = byTag(grad, 'a:lin')[0]
      return stops.length ? { grad: { stops, angle: lin ? Math.round(+lin.getAttribute('ang') / 60000) : 0, ...(byTag(grad, 'a:path').length ? { radial: true } : {}) } } : null
    }
    const blip = own.find(c => c.tagName === 'a:blipFill')
    if (blip) { const img = picOf(byTag(blip, 'a:blip')[0]?.getAttribute('r:embed'), rels2); return img ? { img } : null }
    return null
  }
  /** Objects of one part (slide or master); `layoutPh` resolves placeholders without their own position. */
  const objectsOf = async (d, path, layoutPh, keepPlaceholders = true) => {
    const rels2 = new Map(relationsOf(files, path).map(r => [r.id, r.target]))
    const objects = []
    // `at` turns coordinates inside groups into slide coordinates.
    const visit = async (nodes, at) => {
      for (const node of nodes) {
        const tag = node.tagName
        const own = n => { const p = pos(n); return p && at(p) }
        if (tag === 'mc:AlternateContent') { await visit((childOf(node, 'Fallback') || childOf(node, 'Choice'))?.children || [], at); continue }
        if (tag === 'p:grpSp') {
          const x = byTag(childOf(node, 'grpSpPr') || node, 'a:xfrm')[0]
          const n = (name, a) => +(childOf(x, name)?.getAttribute(a) || 0)
          const [ox, oy, w, hh, cx, cy, cw, ch] = [n('off', 'x'), n('off', 'y'), n('ext', 'cx'), n('ext', 'cy'), n('chOff', 'x'), n('chOff', 'y'), n('chExt', 'cx'), n('chExt', 'cy')]
          const kx = cw ? w / cw : 1
          const ky = ch ? hh / ch : 1
          await visit(node.children, p => at({ ...p, x: ox + (p.x - cx) * kx, y: oy + (p.y - cy) * ky, w: p.w * kx, h: p.h * ky }))
          continue
        }
        const sid = byTag(node, 'p:cNvPr')[0]?.getAttribute('id')
        const alt = byTag(node, 'p:cNvPr')[0]?.getAttribute('descr') || ''
        const spPr = childOf(node, 'spPr')
        const ln = childOf(spPr, 'ln')
        const look = childOf(node, 'style')
        const lineColor = childOf(ln, 'noFill') ? null : colorOf(childOf(ln, 'solidFill')) || (+(childOf(look, 'lnRef')?.getAttribute('idx') || 0) ? colorOf(childOf(look, 'lnRef')) : null)
        const strokeWidth = ln?.getAttribute('w') ? Math.round(+ln.getAttribute('w') / 12700 * 10) / 10 : undefined
        if (tag === 'p:cxnSp') {
          const p = own(node)
          if (!p) continue
          const flip = byTag(node, 'a:xfrm')[0]
          const down = (flip?.getAttribute('flipV') === '1') !== (flip?.getAttribute('flipH') === '1') ? -1 : 1
          const q = place(p)
          const len = Math.round(Math.hypot(q.w, q.h))
          objects.push({ id: crypto.randomUUID(), sid, type: 'shape', shape: 'line', x: Math.round(q.x + q.w / 2 - len / 2), y: Math.round(q.y + q.h / 2 - 10), w: len, h: 20, rot: Math.round((Math.atan2(down * q.h, q.w) * 180 / Math.PI + q.rot) * 10) / 10, stroke: lineColor || '#333333', strokeWidth: strokeWidth || 1.5 })
        } else if (tag === 'p:sp') {
          const ph = byTag(node, 'p:ph')[0]
          if (ph && !keepPlaceholders) continue
          const type = ph?.getAttribute('type') || (ph ? 'body' : null)
          if (ph && ['dt', 'sldNum', 'ftr'].includes(type) && !byTag(node, 'a:t').some(t => t.textContent.trim())) continue
          const from = ph ? findPh(layoutPh, type, ph.getAttribute('idx')) || findPh(masterPh, type, ph.getAttribute('idx')) : null
          const p = own(node) || (from && at(from))
          if (!p) continue
          const geom = byTag(node, 'a:prstGeom')[0]?.getAttribute('prst') || 'rect'
          const plainFill = spPr && !!childOf(spPr, 'noFill')
          const fillColor = spPr ? fillOf(spPr, rels2) || (!plainFill && +(childOf(look, 'fillRef')?.getAttribute('idx') || 0) ? colorOf(childOf(look, 'fillRef')) : null) : null
          const body = childOf(node, 'txBody')
          const bodyPr = childOf(body, 'bodyPr')
          const rPr = byTag(node, 'a:rPr')[0]
          const isTitle = type === 'title' || type === 'ctrTitle'
          const shrink = +(childOf(bodyPr, 'normAutofit')?.getAttribute('fontScale') || 100000) / 100000
          const szRaw = rPr?.getAttribute('sz') || from?.sz || (isTitle ? masterTitleSz : ph ? masterBodySz : null)
          const unset = { size: Math.round(px(+(from?.sz || (isTitle ? masterTitleSz : ph ? masterBodySz : null) || 1800)) * shrink), color: colorOf(childOf(look, 'fontRef')) || (isTitle ? masterTitleColor : null) || customTheme?.text || null, font: (isTitle ? customTheme?.titleFont : customTheme?.font) || '', bold: isTitle && masterTitleBold }
          const size = szRaw ? Math.round(px(+szRaw) * shrink) : unset.size
          const color = colorOf(childOf(rPr, 'solidFill')) || unset.color
          const isText = byTag(node, 'p:cNvSpPr')[0]?.getAttribute('txBox') === '1' || ph || (!fillColor && !lineColor && geom === 'rect')
          const list = body && !isTitle && ph && ['body', 'obj'].includes(type) && !from?.plain
          const aligns = [...(body?.children || [])].filter(n => n.tagName === 'a:p').map(n => childOf(n, 'pPr')?.getAttribute('algn'))
          const alignAttr = aligns.length && aligns.every(a => a === aligns[0]) ? aligns[0] || from?.algn : from?.algn
          const align = { ctr: 'center', r: 'right', just: 'justify', l: 'left' }[alignAttr] || (type === 'ctrTitle' || type === 'subTitle' ? 'center' : isText ? undefined : 'center')
          const valign = { ctr: 'middle', b: 'bottom', t: 'top' }[bodyPr?.getAttribute('anchor') || from?.anchor] || (isText ? undefined : 'middle')
          const bold = isTitle && rPr?.getAttribute('b') == null ? unset.bold : !!body && [...byTag(body, 'a:r')].length > 0 && byTag(body, 'a:r').every(r => childOf(r, 'rPr')?.getAttribute('b') === '1')
          const font2 = fontName(childOf(rPr, 'latin')) || (customTheme ? (isTitle ? customTheme.titleFont : customTheme.font) : '')
          const html = htmlOf(body, { size, color, font: font2, bold, align, free: !ph, plain: unset }, rels2, list, shrink)
          const base = { id: crypto.randomUUID(), sid, ...place(p), html }
          const looks = { size, ...(color ? { color } : {}), ...(bold ? { bold: true } : {}), ...(align && align !== 'left' ? { align } : {}), ...(valign && valign !== 'top' ? { valign } : {}), ...(font2 ? { font: font2 } : {}) }
          const line = lineColor ? { stroke: lineColor, strokeWidth: strokeWidth || 1 } : {}
          const shape = Object.entries(GEOM).find(([, v]) => v === geom)?.[0]
          objects.push(isText ? { ...base, ...(fillColor ? { fill: fillColor } : {}), ...line, type: 'text', html: html || '<p></p>', ...looks }
            : { ...base, type: 'shape', shape: shape || 'rect', ...(shape ? {} : { geom }), fill: fillColor, ...line, ...looks, ...(/^(<p><br><\/p>)*$/.test(html) ? { html: '' } : {}) })
        } else if (tag === 'p:pic') {
          const p = own(node)
          const src = p && picOf(byTag(node, 'a:blip')[0]?.getAttribute('r:embed'), rels2)
          if (!src) continue
          const cut = byTag(node, 'a:srcRect')[0]
          const crop = cut && Object.fromEntries(['l', 't', 'r', 'b'].map(k => [k, +(cut.getAttribute(k) || 0) / 100000]).filter(([, v]) => v > 0))
          objects.push({ id: crypto.randomUUID(), sid, type: 'image', ...place(p), src, ...(alt ? { alt } : {}), ...(crop && Object.keys(crop).length ? { crop } : {}) })
        } else if (tag === 'p:graphicFrame') {
          const x = childOf(node, 'xfrm')
          const n = (name, a) => +(childOf(x, name)?.getAttribute(a) || 0)
          const p = place(at({ x: n('off', 'x'), y: n('off', 'y'), w: n('ext', 'cx'), h: n('ext', 'cy') }))
          const tbl = byTag(node, 'a:tbl')[0]
          if (tbl) {
            const grid = byTag(tbl, 'a:gridCol').map(g => +g.getAttribute('w') * scale)
            const styled = childOf(tbl, 'tblPr')
            const head = styled?.getAttribute('firstRow') === '1' && tagOf(styled, 'tableStyleId')
            const accent = scheme.accent1 || '#4472c4'
            const first = byTag(tbl, 'a:rPr')[0]
            const size = first?.getAttribute('sz') ? Math.round(px(+first.getAttribute('sz'))) : Math.round(px(1800))
            const color = customTheme?.text || '#222222'
            const rows = byTag(tbl, 'a:tr').map((tr, i) => `<tr style="height:${Math.round(+tr.getAttribute('h') * scale)}px">` + [...tr.children].filter(c => c.tagName === 'a:tc').map((c, j) => {
              if (c.getAttribute('hMerge') === '1' || c.getAttribute('vMerge') === '1') return ''
              const pr = childOf(c, 'tcPr')
              const fill2 = pr && !childOf(pr, 'noFill') ? colorOf(childOf(pr, 'solidFill')) : null
              const bg = fill2 || (head && i === 0 ? accent : head && !childOf(pr, 'noFill') && i % 2 ? '#e9edf4' : null)
              const css = [i ? '' : `width:${Math.round(grid[j] || 0)}px`, bg ? `background-color:${bg}` : '', head && i === 0 && !fill2 ? 'color:#ffffff' : '', { ctr: 'vertical-align:middle', b: 'vertical-align:bottom' }[pr?.getAttribute('anchor')] || ''].filter(Boolean).join(';')
              const el = i === 0 && head ? 'th' : 'td'
              const inner = htmlOf(childOf(c, 'txBody'), { size, color: head && i === 0 ? '#ffffff' : color, font: customTheme?.font, bold: el === 'th', free: true }, rels2).replace(/^<p>([\s\S]*)<\/p>$/, (m, b) => (b.includes('<p') ? m : b))
              return `<${el}${+(c.getAttribute('gridSpan') || 1) > 1 ? ` colspan="${c.getAttribute('gridSpan')}"` : ''}${+(c.getAttribute('rowSpan') || 1) > 1 ? ` rowspan="${c.getAttribute('rowSpan')}"` : ''}${css ? ` style="${css}"` : ''}>${inner}</${el}>`
            }).join('') + '</tr>')
            objects.push({ id: crypto.randomUUID(), sid, type: 'text', ...p, html: `<table>${rows.join('')}</table>`, size, color, font: customTheme?.font })
            continue
          }
          const chartDoc = doc(rels2.get(relId(tagOf(node, 'chart'))))
          const chart = chartDoc && chartOf(chartDoc)
          if (chart) objects.push({ id: crypto.randomUUID(), sid, type: 'image', ...p, chart, alt: alt || chart.title || 'Chart', src: await svgToPng(chartSvg(chart, chart.type, chart.title, Math.max(200, p.w), Math.max(120, p.h)), 2) })
        }
      }
    }
    await visit(d.getElementsByTagName('p:spTree')[0]?.children || [], p => p)
    return objects
  }
  const bgOf = (d, path) => { const bgPr = d?.getElementsByTagName('p:bgPr')[0]; return bgPr ? fillOf(bgPr, new Map(relsOf(path).map(r => [r.id, r.target]))) : null }
  const slides = []
  for (const sid of byTag(pres, 'p:sldId')) {
    const path = relsOf('ppt/presentation.xml').find(r => r.id === sid.getAttribute('r:id'))?.target
    const sx = path && doc(path)
    if (!sx) continue
    const srels = relsOf(path)
    const layoutPath = srels.find(r => r.type === 'slideLayout')?.target
    const layoutPh = layoutPath ? phIndex(layoutPath) : []
    const objects = await objectsOf(sx, path, layoutPh)
    const notesFile = srels.find(r => r.type === 'notesSlide')?.target
    const nd = notesFile && doc(notesFile)
    const notes = nd ? byTag(nd, 'p:sp').filter(s2 => byTag(s2, 'p:ph')[0]?.getAttribute('type') === 'body').map(s2 => byTag(s2, 'a:p').map(p => byTag(p, 'a:t').map(t => t.textContent).join('')).join('\n')).join('\n') : ''
    const tr = sx.getElementsByTagName('p:transition')[0]
    const transition = tr ? ['fade', 'push', 'wipe', 'zoom', 'cover'].find(k => tr.getElementsByTagName('p:' + k).length) || 'none' : 'none'
    const advTm = tr?.getAttribute('advTm')
    // Animations in play order: entrance, emphasis, exit and motion paths with their start (click/with/after).
    let order = 0
    for (const ctn of byTag(sx, 'p:cTn').filter(c => ['entr', 'emph', 'exit', 'path'].includes(c.getAttribute('presetClass')))) {
      const spid = byTag(ctn, 'p:spTgt')[0]?.getAttribute('spid')
      const o = objects.find(x => x.sid === spid)
      if (!o) continue
      const kind = ctn.getAttribute('presetClass')
      const preset = ctn.getAttribute('presetID')
      const trigger = { withEffect: 'with', afterEffect: 'after' }[ctn.getAttribute('nodeType')] || 'click'
      const durs = byTag(ctn, 'p:cTn').map(c => +c.getAttribute('dur')).filter(d => d > 1)
      const a = { effect: kind === 'emph' ? EMPH_OF[preset] || 'pulse' : kind === 'path' ? 'custom' : EFFECT_OF[preset] || 'fade', kind, trigger, order: order++, ...(durs.length ? { dur: Math.max(...durs) / 1000 } : {}) }
      if (kind === 'path') {
        const nums = (byTag(ctn, 'p:animMotion')[0]?.getAttribute('path') || '').match(/-?\d*\.?\d+(e-?\d+)?/gi)?.map(Number) || []
        a.dx = nums.length >= 2 ? Math.round(nums[nums.length - 2] * SLIDE_W) : 0
        a.dy = nums.length >= 2 ? Math.round(nums[nums.length - 1] * tall) : 0
      }
      if (!o.anim) o.anim = a; else (o.more ||= []).push(a)
    }
    for (const o of objects) delete o.sid
    const ld = layoutPath && doc(layoutPath)
    slides.push({ id: crypto.randomUUID(), objects, bg: bgOf(sx, path) || bgOf(ld, layoutPath), notes, transition, ...(advTm ? { advance: +advTm / 1000 } : {}), ...(sx.documentElement.getAttribute('show') === '0' ? { hidden: true } : {}) })
  }
  const master = md ? { objects: (await objectsOf(md, masterPath, [], false)).map(o => { delete o.sid; return o }) } : null
  return { kind: 'deck', name, slides, ...(tall !== SLIDE_H ? { h: tall } : {}), theme: customTheme ? 'custom' : 'light', ...(customTheme ? { customTheme } : {}), ...(master?.objects.length ? { master } : {}), ...(bgOf(md, masterPath) ? { bg: bgOf(md, masterPath) } : {}) }
}

export { SLIDE_W, SLIDE_H }
