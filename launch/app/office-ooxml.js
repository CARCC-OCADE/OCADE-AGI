// Office Open XML on the device: .xlsx, .docx and .pptx written from OCADE's own models and read back, with no
// library. Files are ZIPs (docs.js zip()); reading inflates with the browser's DecompressionStream.
import { zip } from './docs.js'
import { key, unkey, newSheet, literal, display } from './office-book.js'
import { addr, parseAddr, parseRange, colName, isErr, shift } from './office-formula.js'
import { cssOf } from './office-doc.js'
import { animGroups } from './office-slides.js'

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
  if (end < 0) throw new Error('not a zip file')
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
    if (total > 120 * 2 ** 20) throw new Error('too large when unpacked')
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
const attr = (node, name) => node.getAttribute(name) ?? node.getAttributeNS?.(REL, name.split(':').pop())

// ================= XLSX =================
const NUMFMT = { number: [4, null], currency: [164, '"$"#,##0.00'], accounting: [44, null], percent: [10, null], date: [14, null], longdate: [165, 'd mmmm yyyy'], time: [20, null], datetime: [22, null], scientific: [11, null], fraction: [12, null], text: [49, null] }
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
    column: `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers.join('')}<c:gapWidth val="150"/>${axIds}</c:barChart>`,
    bar: `<c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers.join('')}<c:gapWidth val="150"/>${axIds}</c:barChart>`,
    line: `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers.join('')}<c:marker val="1"/>${axIds}</c:lineChart>`,
    area: `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers.join('')}${axIds}</c:areaChart>`,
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
    if (s.border) { const side = t => `<${t} style="thin"><color rgb="FF000000"/></${t}>`; const b = `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`; borderId = borders.indexOf(b); if (borderId < 0) { borders.push(b); borderId = borders.length - 1 } }
    let [fmtId, code] = NUMFMT[s.fmt] || [0, null]
    if (s.fmt === 'currency') code = `"${s.cur || '$'}"#,##0${s.dec === 0 ? '' : '.' + '0'.repeat(s.dec ?? 2)}`
    if (s.fmt === 'number' && s.dec != null && s.dec !== 2) { code = '#,##0' + (s.dec ? '.' + '0'.repeat(s.dec) : ''); fmtId = 0 }
    if (code) { if (!numFmts.has(code)) numFmts.set(code, 164 + numFmts.size + 2); fmtId = numFmts.get(code) }
    const align = s.align || s.valign || s.wrap ? `<alignment${s.align ? ` horizontal="${s.align}"` : ''}${s.valign ? ` vertical="${s.valign === 'middle' ? 'center' : s.valign}"` : ''}${s.wrap ? ' wrapText="1"' : ''}/>` : ''
    xfs.push(`<xf numFmtId="${fmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${fmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`)
    xfIndex.set(sig, xfs.length - 1)
    return xfs.length - 1
  }
  const strings = []
  const stringIndex = new Map()
  const sst = s => { if (!stringIndex.has(s)) { stringIndex.set(s, strings.length); strings.push(s) } return stringIndex.get(s) }
  // Parts beyond the cells: charts (DrawingML), notes (comments + VML), conditional formats (dxf styles).
  const dxfs = []
  const dxf = rule => { dxfs.push(`<dxf>${argb(rule.color) ? `<font><color rgb="${argb(rule.color)}"/></font>` : ''}${argb(rule.fill) ? `<fill><patternFill patternType="solid"><bgColor rgb="${argb(rule.fill)}"/></patternFill></fill>` : ''}</dxf>`); return dxfs.length - 1 }
  const parts = {}
  const types = []
  const sheetRels = []
  const defined = Object.entries(book.names || {}).map(([k, v]) => `<definedName name="${esc(k)}">${esc(String(v).replace(/^=/, ''))}</definedName>`)
  let charts = 0
  let priority = 1
  const quote = n => (/^[A-Za-z_][\w.]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`)
  const abs = (sheet, r1, c1, r2 = r1, c2 = c1) => `${quote(sheet.name)}!$${colName(c1)}$${r1 + 1}` + (r2 !== r1 || c2 !== c1 ? `:$${colName(c2)}$${r2 + 1}` : '')
  const sheetXml = book.sheets.map((sheet, si) => {
    const myRels = []
    sheetRels.push(myRels)
    const hiddenRows = new Set()
    const F = sheet.filter
    if (F) {
      let last = F.r
      for (const k in sheet.cells) last = Math.max(last, unkey(k).r)
      for (let r = F.r + 1; r <= last; r++) for (const [c, hide] of Object.entries(F.hide || {})) if (hide.includes(display(calc.value(sheet.name, r, +c), sheet.cells[key(r, +c)]?.s))) { hiddenRows.add(r); break }
      F.last = last
    }
    const rows = new Map()
    for (const k in sheet.cells) { const { r, c } = unkey(k); if (!rows.has(r)) rows.set(r, []); rows.get(r).push(c) }
    const body = [...rows.keys()].sort((a, b) => a - b).map(r => {
      const cs = rows.get(r).sort((a, b) => a - b).map(c => {
        const cell = sheet.cells[key(r, c)]
        const ref = addr(r, c)
        const s = styleId(cell.s)
        const sAttr = s ? ` s="${s}"` : ''
        const raw = cell.v
        if (typeof raw === 'string' && raw[0] === '=' && raw.length > 1) {
          const v = calc.value(sheet.name, r, c)
          const f = `<f>${esc(raw.slice(1))}</f>`
          if (typeof v === 'number') return `<c r="${ref}"${sAttr}>${f}<v>${v}</v></c>`
          if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b">${f}<v>${+v}</v></c>`
          if (isErr(v)) return `<c r="${ref}"${sAttr} t="e">${f}<v>${esc(v.error === '#CIRCULAR!' ? '#VALUE!' : v.error)}</v></c>`
          return `<c r="${ref}"${sAttr} t="str">${f}<v>${esc(v ?? '')}</v></c>`
        }
        const v = cell.s?.fmt === 'text' ? raw : literal(raw)
        if (v == null || v === '') return s ? `<c r="${ref}"${sAttr}/>` : ''
        if (typeof v === 'number') return `<c r="${ref}"${sAttr}><v>${v}</v></c>`
        if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b"><v>${+v}</v></c>`
        return `<c r="${ref}"${sAttr} t="s"><v>${sst(String(v))}</v></c>`
      }).join('')
      const h = sheet.rows[r]
      return `<row r="${r + 1}"${h === 0 || hiddenRows.has(r) ? ' hidden="1"' : h ? ` ht="${(h * 0.75).toFixed(2)}" customHeight="1"` : ''}>${cs}</row>`
    }).join('')
    const cols = Object.keys(sheet.cols).map(Number).sort((a, b) => a - b).map(c => sheet.cols[c] === 0 ? `<col min="${c + 1}" max="${c + 1}" width="0" hidden="1" customWidth="1"/>` : `<col min="${c + 1}" max="${c + 1}" width="${(sheet.cols[c] / 7).toFixed(2)}" customWidth="1"/>`).join('')
    const f = sheet.freeze || {}
    const pane = f.r || f.c ? `<pane${f.c ? ` xSplit="${f.c}"` : ''}${f.r ? ` ySplit="${f.r}"` : ''} topLeftCell="${addr(f.r || 0, f.c || 0)}" activePane="${f.r && f.c ? 'bottomRight' : f.r ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : ''
    const merges = sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${addr(m.r1, m.c1)}:${addr(m.r2, m.c2)}"/>`).join('')}</mergeCells>` : ''
    const validations = sheet.valid.length ? `<dataValidations count="${sheet.valid.length}">${sheet.valid.map(v => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${esc(v.range)}"><formula1>"${esc(v.list.join(',').slice(0, 250))}"</formula1></dataValidation>`).join('')}</dataValidations>` : ''
    const protection = sheet.protected ? '<sheetProtection sheet="1" objects="1" scenarios="1"/>' : ''
    // AutoFilter: the shown values of each filtered column, and the hidden rows marked above.
    let autoFilter = ''
    if (F) {
      const ref = `${addr(F.r, F.c1)}:${addr(F.last, F.c2)}`
      defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${si}" hidden="1">${esc(abs(sheet, F.r, F.c1, F.last, F.c2))}</definedName>`)
      const colsXml = Object.entries(F.hide || {}).filter(([, h]) => h.length).map(([c, hide]) => {
        const shown = new Set()
        for (let r = F.r + 1; r <= F.last; r++) { const t = display(calc.value(sheet.name, r, +c), sheet.cells[key(r, +c)]?.s); if (!hide.includes(t)) shown.add(t) }
        return `<filterColumn colId="${+c - F.c1}"><filters${shown.has('') ? ' blank="1"' : ''}>${[...shown].filter(Boolean).map(t => `<filter val="${esc(t)}"/>`).join('')}</filters></filterColumn>`
      }).join('')
      autoFilter = `<autoFilter ref="${ref}">${colsXml}</autoFilter>`
    }
    const OPS = { '>': 'greaterThan', '<': 'lessThan', '>=': 'greaterThanOrEqual', '<=': 'lessThanOrEqual', '=': 'equal', '<>': 'notEqual', between: 'between' }
    const lit = v => (v !== '' && !Number.isNaN(Number(v)) ? String(Number(v)) : `"${String(v ?? '').replace(/"/g, '""')}"`)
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
                : rule.op === 'scale' ? `<cfRule type="colorScale" priority="${p}"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FF63BE7B"/></colorScale></cfRule>`
                  : rule.op === 'bar' ? `<cfRule type="dataBar" priority="${p}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule>` : ''
      return body ? `<conditionalFormatting sqref="${esc(rule.range)}">${body}</conditionalFormatting>` : ''
    }).join('')
    // Charts: one drawing per sheet, one chart part per chart, series pointing at the sheet's cells.
    let drawing = ''
    if (sheet.charts.length) {
      const d = si + 1
      const anchors = []
      const drels = []
      sheet.charts.forEach((ch, i) => {
        const g = parseRange(ch.range)
        if (!g) return
        const n = ++charts
        parts[`xl/charts/chart${n}.xml`] = chartXml(ch, sheet, g, calc, abs)
        types.push(`<Override PartName="/xl/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`)
        drels.push([`rId${i + 1}`, 'chart', `../charts/chart${n}.xml`])
        const at = ch.at || { c: g.c2 + 2, r: g.r1 + i * 18 }
        anchors.push(`<xdr:twoCellAnchor><xdr:from><xdr:col>${at.c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${at.c + 8}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.r + 16}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`)
      })
      parts[`xl/drawings/drawing${d}.xml`] = XML + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${anchors.join('')}</xdr:wsDr>`
      parts[`xl/drawings/_rels/drawing${d}.xml.rels`] = rels(drels)
      types.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`)
      myRels.push(['rIdD', 'drawing', `../drawings/drawing${d}.xml`])
      drawing = '<drawing r:id="rIdD"/>'
    }
    // Cell notes: Excel's comments part, plus the VML that makes Excel draw them.
    let legacy = ''
    const notes = Object.entries(sheet.cells).filter(([, c]) => c.n).map(([k, c]) => ({ ...unkey(k), text: c.n }))
    if (notes.length) {
      const d = si + 1
      parts[`xl/comments${d}.xml`] = XML + `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>OCADE</author></authors><commentList>${notes.map(n => `<comment ref="${addr(n.r, n.c)}" authorId="0"><text><r><t xml:space="preserve">${esc(n.text)}</t></r></text></comment>`).join('')}</commentList></comments>`
      parts[`xl/drawings/vmlDrawing${d}.vml`] = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${d}"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${notes.map((n, i) => `<v:shape id="_x0000_s${d * 1024 + i + 1}" type="#_x0000_t202" style="position:absolute;margin-left:59.25pt;margin-top:1.5pt;width:108pt;height:59.25pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${n.c + 1}, 15, ${n.r}, 2, ${n.c + 3}, 15, ${n.r + 4}, 16</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${n.r}</x:Row><x:Column>${n.c}</x:Column></x:ClientData></v:shape>`).join('')}</xml>`
      types.push(`<Override PartName="/xl/comments${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`)
      myRels.push(['rIdC', 'comments', `../comments${d}.xml`], ['rIdV', 'vmlDrawing', `../drawings/vmlDrawing${d}.vml`])
      legacy = '<legacyDrawing r:id="rIdV"/>'
    }
    // Sparklines live in an Excel 2010 extension.
    const sparks = (sheet.sparks || []).filter(sp => parseRange(sp.range) && parseAddr(sp.cell))
    const ext = sparks.length ? `<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${sparks.map(sp => `<x14:sparklineGroup${sp.type === 'column' ? ' type="column"' : sp.type === 'winLoss' ? ' type="stacked"' : ''} displayEmptyCellsAs="gap"${sp.type === 'line' ? ' markers="1"' : ''}><x14:colorSeries rgb="FF376092"/><x14:colorNegative rgb="FFD00000"/><x14:colorAxis rgb="FF000000"/><x14:colorMarkers rgb="FFD00000"/><x14:colorFirst rgb="FFD00000"/><x14:colorLast rgb="FFD00000"/><x14:colorHigh rgb="FFD00000"/><x14:colorLow rgb="FFD00000"/><x14:sparklines><x14:sparkline><xm:f>${esc(quote(sheet.name) + '!' + sp.range)}</xm:f><xm:sqref>${esc(sp.cell)}</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>`).join('')}</x14:sparklineGroups></ext></extLst>` : ''
    return XML + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"${sheet.gridlines === false ? ' showGridLines="0"' : ''}${si === (book.active || 0) ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData>${protection}${autoFilter}${merges}${cond}${validations}${drawing}${legacy}${ext}</worksheet>`
  })
  const fmts = numFmts.size ? `<numFmts count="${numFmts.size}">${[...numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join('')}</numFmts>` : ''
  const styles = XML + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${dxfs.length ? `<dxfs count="${dxfs.length}">${dxfs.join('')}</dxfs>` : ''}</styleSheet>`
  const files = {
    '[Content_Types].xml': XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + types.join('') + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', PKG + '/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(book.name)}</dc:title><dc:creator>OCADE</dc:creator></cp:coreProperties>`,
    'xl/workbook.xml': XML + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">${book.locked ? '<workbookProtection lockStructure="1"/>' : ''}<bookViews><workbookView activeTab="${Math.min(book.active || 0, book.sheets.length - 1)}"/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined.length ? `<definedNames>${defined.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([...book.sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${book.sheets.length + 1}`, 'styles', 'styles.xml'], [`rId${book.sheets.length + 2}`, 'sharedStrings', 'sharedStrings.xml']]),
    'xl/styles.xml': styles
  }
  sheetXml.forEach((x, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = x
    if (sheetRels[i].length) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rels(sheetRels[i])
  })
  Object.assign(files, parts)
  files['xl/sharedStrings.xml'] = XML + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** An .xlsx file to a workbook: values, formulas, number formats, bold/italic/colours, widths, merges, freeze panes. */
export async function readXlsx(buffer, name = 'Book') {
  const files = await unzip(buffer, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/sheet\d+\.xml|worksheets\/_rels\/sheet\d+\.xml\.rels|comments\d*\.xml|drawings\/drawing\d+\.xml|drawings\/_rels\/drawing\d+\.xml\.rels|charts\/chart\d+\.xml)$/.test(n))
  if (!files.has('xl/workbook.xml')) throw new Error('not an Excel workbook')
  const wb = xmlDoc(text(files.get('xl/workbook.xml')))
  const relDoc = files.has('xl/_rels/workbook.xml.rels') ? xmlDoc(text(files.get('xl/_rels/workbook.xml.rels'))) : null
  const targets = new Map(relDoc ? byTag(relDoc, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/?xl\//, '')]) : [])
  const strings = files.has('xl/sharedStrings.xml') ? byTag(xmlDoc(text(files.get('xl/sharedStrings.xml'))), 'si').map(si => byTag(si, 't').map(t => t.textContent).join('')) : []
  let xfs = []
  let dxfs = []
  if (files.has('xl/styles.xml')) {
    const st = xmlDoc(text(files.get('xl/styles.xml')))
    dxfs = byTag(st, 'dxf').map(d => ({ color: (d.getElementsByTagName('font')[0]?.getElementsByTagName('color')[0]?.getAttribute('rgb') || '').replace(/^FF/, '#').toLowerCase() || undefined, fill: (d.getElementsByTagName('fill')[0]?.getElementsByTagName('bgColor')[0]?.getAttribute('rgb') || d.getElementsByTagName('fill')[0]?.getElementsByTagName('fgColor')[0]?.getAttribute('rgb') || '').replace(/^FF/, '#').toLowerCase() || undefined }))
    const fonts = byTag(st.getElementsByTagName('fonts')[0] || st, 'font').map(f => ({ b: f.getElementsByTagName('b').length > 0, i: f.getElementsByTagName('i').length > 0, color: f.getElementsByTagName('color')[0]?.getAttribute('rgb') }))
    const fills = byTag(st.getElementsByTagName('fills')[0] || st, 'fill').map(f => f.getElementsByTagName('fgColor')[0]?.getAttribute('rgb'))
    const codes = new Map(byTag(st, 'numFmt').map(n => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode')]))
    const cellXfs = st.getElementsByTagName('cellXfs')[0]
    xfs = cellXfs ? byTag(cellXfs, 'xf').map(x => {
      const s = {}
      const font = fonts[+x.getAttribute('fontId')] || {}
      if (font.b) s.b = true
      if (font.i) s.i = true
      if (font.color && font.color.length === 8 && font.color !== 'FF000000') s.color = '#' + font.color.slice(2).toLowerCase()
      const fill = fills[+x.getAttribute('fillId')]
      if (fill && fill.length === 8) s.fill = '#' + fill.slice(2).toLowerCase()
      const id = +x.getAttribute('numFmtId')
      const code = codes.get(id) || ''
      if ((id >= 14 && id <= 17) || /^[dmy\-/. ]+$/i.test(code)) s.fmt = 'date'
      else if (id === 22) s.fmt = 'datetime'
      else if (id >= 18 && id <= 21) s.fmt = 'time'
      else if (id === 9 || id === 10 || /%/.test(code)) s.fmt = 'percent'
      else if (/[$₹€£]/.test(code) || id === 7 || id === 8 || id === 44) { s.fmt = 'currency'; s.cur = (/[$₹€£]/.exec(code) || ['$'])[0] }
      else if (id === 3 || id === 4 || /#,##0/.test(code)) s.fmt = 'number'
      else if (id === 49) s.fmt = 'text'
      const al = x.getElementsByTagName('alignment')[0]
      if (al?.getAttribute('horizontal')) s.align = al.getAttribute('horizontal')
      if (al?.getAttribute('wrapText') === '1') s.wrap = true
      return Object.keys(s).length ? s : null
    }) : []
  }
  const book = { kind: 'sheet', name, sheets: [], active: 0 }
  for (const sh of byTag(wb, 'sheet')) {
    const rid = sh.getAttribute('r:id') || [...sh.attributes].find(a => a.localName === 'id')?.value
    const path = 'xl/' + (targets.get(rid) || `worksheets/sheet${book.sheets.length + 1}.xml`)
    const sheet = newSheet(sh.getAttribute('name') || 'Sheet' + (book.sheets.length + 1))
    book.sheets.push(sheet)
    if (!files.has(path)) continue
    const doc = xmlDoc(text(files.get(path)))
    const shared = new Map() // Excel writes a filled-down formula once (t="shared") and refers to it by si
    for (const c of byTag(doc, 'c')) {
      const p = parseAddr(c.getAttribute('r') || '')
      if (!p) continue
      const t = c.getAttribute('t')
      const f = c.getElementsByTagName('f')[0]
      const v = c.getElementsByTagName('v')[0]?.textContent ?? null
      const s = xfs[+c.getAttribute('s')] || null
      let raw = null
      if (f && f.getAttribute('t') === 'shared' && f.getAttribute('si') != null) {
        const si = f.getAttribute('si')
        if (f.textContent) { shared.set(si, { f: '=' + f.textContent, r: p.r, c: p.c }); raw = '=' + f.textContent } else if (shared.has(si)) { const m = shared.get(si); raw = shift(m.f, p.r - m.r, p.c - m.c) }
      }
      if (raw != null) {} else if (f && f.textContent) raw = '=' + f.textContent
      else if (t === 's') raw = strings[+v] ?? ''
      else if (t === 'inlineStr') raw = byTag(c, 't').map(x => x.textContent).join('')
      else if (t === 'b') raw = v === '1' ? 'TRUE' : 'FALSE'
      else if (t === 'str' || t === 'e') raw = v ?? ''
      else raw = v ?? ''
      if (typeof raw === 'string' && t === 's' && literal(raw) !== raw && !raw.startsWith('=')) raw = "'" + raw // text that looks like a number stays text
      if (raw === '' && !s) continue
      sheet.cells[key(p.r, p.c)] = s ? { v: raw, s: { ...s } } : { v: raw }
    }
    for (const col of byTag(doc, 'col')) { const w = +col.getAttribute('width'); if (w && col.getAttribute('customWidth') === '1') for (let c = +col.getAttribute('min') - 1; c < Math.min(+col.getAttribute('max'), 200); c++) sheet.cols[c] = Math.round(w * 7) }
    for (const row of byTag(doc, 'row')) { const h = +row.getAttribute('ht'); if (h && row.getAttribute('customHeight') === '1') sheet.rows[+row.getAttribute('r') - 1] = Math.round(h / 0.75) }
    for (const m of byTag(doc, 'mergeCell')) { const g = parseRange(m.getAttribute('ref')); if (g) sheet.merges.push(g) }
    const pane = doc.getElementsByTagName('pane')[0]
    if (pane?.getAttribute('state') === 'frozen') sheet.freeze = { r: +(pane.getAttribute('ySplit') || 0), c: +(pane.getAttribute('xSplit') || 0) }
    for (const dv of byTag(doc, 'dataValidation')) { const f1 = dv.getElementsByTagName('formula1')[0]?.textContent || ''; if (dv.getAttribute('type') === 'list' && /^".*"$/.test(f1)) sheet.valid.push({ range: dv.getAttribute('sqref').split(' ')[0], list: f1.slice(1, -1).split(',') }) }
    if (doc.getElementsByTagName('sheetProtection')[0]?.getAttribute('sheet') === '1') sheet.protected = true
    const af = doc.getElementsByTagName('autoFilter')[0]
    const afg = af && parseRange(af.getAttribute('ref') || '')
    if (afg) sheet.filter = { r: afg.r1, c1: afg.c1, c2: afg.c2, hide: {} }
    // Conditional formatting: the rule kinds OCADE draws.
    const OPS = { greaterThan: '>', lessThan: '<', greaterThanOrEqual: '>=', lessThanOrEqual: '<=', equal: '=', notEqual: '<>', between: 'between' }
    const unq = f => (f == null ? '' : /^".*"$/.test(f) ? f.slice(1, -1).replace(/""/g, '"') : f)
    for (const cf of byTag(doc, 'conditionalFormatting')) {
      const range = (cf.getAttribute('sqref') || '').split(' ')[0]
      for (const rule of byTag(cf, 'cfRule')) {
        const type = rule.getAttribute('type')
        const style = dxfs[+rule.getAttribute('dxfId')] || {}
        const fs = byTag(rule, 'formula').map(f => f.textContent)
        const op = type === 'cellIs' ? OPS[rule.getAttribute('operator')] : { containsText: 'contains', containsBlanks: 'blank', containsErrors: 'error', duplicateValues: 'duplicate', colorScale: 'scale', dataBar: 'bar' }[type]
        if (op) sheet.cond.push({ range, op, a: type === 'containsText' ? rule.getAttribute('text') || '' : unq(fs[0]), b: unq(fs[1]), ...(style.fill ? { fill: style.fill } : {}), ...(style.color ? { color: style.color } : {}) })
      }
    }
    // Sparklines (Excel 2010 extension).
    for (const sp of [...doc.getElementsByTagName('x14:sparkline')]) {
      const group = sp.closest ? sp.parentNode?.parentNode : null
      const type = group?.getAttribute?.('type')
      const f = sp.getElementsByTagName('xm:f')[0]?.textContent || ''
      const cell = sp.getElementsByTagName('xm:sqref')[0]?.textContent || ''
      if (f && cell) (sheet.sparks ||= []).push({ cell, range: f.replace(/^.*!/, '').replace(/\$/g, ''), type: type === 'column' ? 'column' : type === 'stacked' ? 'winLoss' : 'line' })
    }
    // Notes and charts come through the sheet's relationships.
    const relPath = path.replace(/worksheets\/(sheet\d+\.xml)$/, 'worksheets/_rels/$1.rels')
    const srels = files.has(relPath) ? byTag(xmlDoc(text(files.get(relPath))), 'Relationship').map(r => ({ type: r.getAttribute('Type').split('/').pop(), target: r.getAttribute('Target') })) : []
    const resolve = (base, t) => { const parts = (t.startsWith('/') ? t.slice(1) : base.replace(/[^/]+$/, '') + t).split('/'); const out = []; for (const x of parts) x === '..' ? out.pop() : x !== '.' && out.push(x); return out.join('/') }
    for (const rel of srels) {
      const target = resolve(path, rel.target)
      if (rel.type === 'comments' && files.has(target)) {
        for (const cm of byTag(xmlDoc(text(files.get(target))), 'comment')) { const p2 = parseAddr(cm.getAttribute('ref')); if (!p2) continue; const k = key(p2.r, p2.c); sheet.cells[k] = { ...(sheet.cells[k] || { v: '' }), n: byTag(cm, 't').map(t => t.textContent).join('') } }
      }
      if (rel.type === 'drawing' && files.has(target)) {
        const drel = target.replace(/drawings\/(drawing\d+\.xml)$/, 'drawings/_rels/$1.rels')
        const dmap = files.has(drel) ? new Map(byTag(xmlDoc(text(files.get(drel))), 'Relationship').map(r => [r.getAttribute('Id'), resolve(target, r.getAttribute('Target'))])) : new Map()
        const dd = xmlDoc(text(files.get(target)))
        for (const anchor of byTag(dd, 'xdr:twoCellAnchor')) {
          const ref = byTag(anchor, 'c:chart')[0]
          const chartPath = ref && dmap.get(ref.getAttribute('r:id'))
          if (!chartPath || !files.has(chartPath)) continue
          const cx = xmlDoc(text(files.get(chartPath)))
          const kind = ['barChart', 'lineChart', 'areaChart', 'pieChart', 'doughnutChart', 'scatterChart'].find(k => cx.getElementsByTagName('c:' + k).length)
          if (!kind) continue
          const dir = cx.getElementsByTagName('c:barDir')[0]?.getAttribute('val')
          const type = kind === 'barChart' ? (dir === 'bar' ? 'bar' : 'column') : kind.replace('Chart', '')
          const refs = byTag(cx, 'c:f').map(f => f.textContent).filter(f => !/^.*!\$?[A-Z]+\$?\d+$/.test(f) || true).map(f => parseRange(f.replace(/^.*!/, '').replace(/\$/g, ''))).filter(Boolean)
          if (!refs.length) continue
          const g = { r1: Math.min(...refs.map(x => x.r1)), c1: Math.min(...refs.map(x => x.c1)), r2: Math.max(...refs.map(x => x.r2)), c2: Math.max(...refs.map(x => x.c2)) }
          const from = byTag(anchor, 'xdr:from')[0]
          const title = byTag(cx.getElementsByTagName('c:title')[0] || cx.createElement('x'), 'a:t').map(t => t.textContent).join('')
          sheet.charts.push({ id: crypto.randomUUID(), type, range: `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`, title, at: from ? { c: +from.getElementsByTagName('xdr:col')[0].textContent, r: +from.getElementsByTagName('xdr:row')[0].textContent } : undefined })
        }
      }
    }
  }
  // Defined names (except Excel's own) and workbook structure protection.
  for (const dn of byTag(wb, 'definedName')) { const n = dn.getAttribute('name'); if (!/^_xlnm\./.test(n) && dn.getAttribute('localSheetId') == null) (book.names ||= {})[n] = dn.textContent }
  if (wb.getElementsByTagName('workbookProtection')[0]?.getAttribute('lockStructure') === '1') book.locked = true
  if (!book.sheets.length) book.sheets.push(newSheet('Sheet1'))
  return book
}

// ================= DOCX =================
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const px2emu = px => Math.round(px * 9525)
const hex = c => { if (!c) return null; const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim()); if (m) return (m[1].length === 3 ? [...m[1]].map(x => x + x).join('') : m[1]).toUpperCase(); const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return rgb ? rgb.slice(1, 4).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase() : null }
const HIGHLIGHT = { FFFF00: 'yellow', '00FF00': 'green', '00FFFF': 'cyan', FF00FF: 'magenta', FF0000: 'red', '0000FF': 'blue', D3D3D3: 'lightGray', A9A9A9: 'darkGray' }

/**
 * An HTML document (the editor's content) as a .docx Blob: headings, paragraphs, lists, tables, images, links,
 * page breaks, alignment, line spacing, run formatting, comments, and tracked changes as Word revisions.
 */
export async function writeDocx({ html, header = '', footer = '', title = 'Document', author = 'OCADE', comments = [], page: pageSetup = null, watermark = '' }) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const media = []
  const links = []
  let revision = 1
  const nums = { ul: 1, ol: 2 }
  const runProps = st => {
    let p = ''
    if (st.font) p += `<w:rFonts w:ascii="${esc(st.font)}" w:hAnsi="${esc(st.font)}" w:cs="${esc(st.font)}"/>`
    if (st.b) p += '<w:b/>'
    if (st.i) p += '<w:i/>'
    if (st.st) p += '<w:strike/>'
    if (st.color) p += `<w:color w:val="${st.color}"/>`
    if (st.size) p += `<w:sz w:val="${Math.round(st.size * 2)}"/>`
    if (st.hl) p += HIGHLIGHT[st.hl] ? `<w:highlight w:val="${HIGHLIGHT[st.hl]}"/>` : `<w:shd w:val="clear" w:color="auto" w:fill="${st.hl}"/>`
    if (st.u) p += '<w:u w:val="single"/>'
    if (st.sup) p += '<w:vertAlign w:val="superscript"/>'
    if (st.sub) p += '<w:vertAlign w:val="subscript"/>'
    if (st.link) p += '<w:rStyle w:val="Hyperlink"/>'
    return p ? `<w:rPr>${p}</w:rPr>` : ''
  }
  const run = (t, st) => {
    const parts = t.split('\t')
    const body = parts.map((x, i) => (i ? '<w:tab/>' : '') + (x ? `<${st.del ? 'w:delText' : 'w:t'} xml:space="preserve">${esc(x)}</${st.del ? 'w:delText' : 'w:t'}>` : '')).join('')
    return `<w:r>${runProps(st)}${body}</w:r>`
  }
  const sizeOf = v => { const m = /([\d.]+)(pt|px)/.exec(v || ''); return m ? (m[2] === 'px' ? +m[1] * 0.75 : +m[1]) : null }
  async function inline(node, st) {
    let out = ''
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue) out += run(n.nodeValue.replace(/\s+/g, ' '), st); continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      const css = cssOf(n)
      const s = { ...st }
      if (tag === 'b' || tag === 'strong' || /bold|[6-9]00/.test(css.fontWeight)) s.b = true
      if (tag === 'i' || tag === 'em' || css.fontStyle === 'italic') s.i = true
      if (tag === 'u' || /underline/.test(css.textDecoration)) s.u = true
      if (tag === 's' || tag === 'strike' || /line-through/.test(css.textDecoration)) s.st = true
      if (tag === 'sup') s.sup = true
      if (tag === 'sub') s.sub = true
      if (tag === 'code') s.font = 'Consolas'
      if (tag === 'font') { if (n.getAttribute('color')) s.color = hex(n.getAttribute('color')); if (n.getAttribute('face')) s.font = n.getAttribute('face') }
      if (css.color) s.color = hex(css.color) || s.color
      if (css.backgroundColor) s.hl = hex(css.backgroundColor) || s.hl
      if (tag === 'mark') s.hl = 'FFFF00'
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
        if (id >= 0) { out += `<w:commentRangeStart w:id="${id}"/>${await inline(n, s)}<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`; continue }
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
    let w = +img.getAttribute('width') || img.naturalWidth || 0
    let h = +img.getAttribute('height') || img.naturalHeight || 0
    if (!w || !h) { const bmp = await createImageBitmap(new Blob([bytes])).catch(() => null); w ||= bmp?.width || 300; h ||= bmp?.height || 200 }
    const max = 600
    if (w > max) { h = Math.round((h * max) / w); w = max }
    const id = media.length
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${px2emu(w)}" cy="${px2emu(h)}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${media.at(-1).name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdM${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${px2emu(w)}" cy="${px2emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  const paraProps = (node, extra = '') => {
    const css = node.getAttribute ? cssOf(node) : {}
    let p = extra
    const align = { center: 'center', right: 'right', justify: 'both', left: 'left', end: 'right', start: 'left' }[css.textAlign || node.getAttribute?.('align')]
    if (align) p += `<w:jc w:val="${align}"/>`
    const lh = parseFloat(css.lineHeight)
    if (lh) p += `<w:spacing w:line="${Math.round(lh * 240)}" w:lineRule="auto"/>`
    const ml = parseFloat(css.marginLeft || css.paddingLeft)
    if (ml) p += `<w:ind w:left="${Math.round(ml * 15)}"/>`
    return p ? `<w:pPr>${p}</w:pPr>` : ''
  }
  async function blocks(node, list = null, level = 0) {
    let out = ''
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) out += `<w:p>${run(n.nodeValue, {})}</w:p>`; continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      if (/^h[1-6]$/.test(tag)) out += `<w:p>${paraProps(n, `<w:pStyle w:val="Heading${tag[1]}"/>`)}${await inline(n, {})}</w:p>`
      else if (tag === 'p' || tag === 'div' && !n.classList.contains('page-break') && ![...n.children].some(c => /^(p|div|h\d|ul|ol|table|blockquote|pre)$/i.test(c.tagName))) out += `<w:p>${paraProps(n)}${await inline(n, {})}</w:p>`
      else if (tag === 'blockquote') out += `<w:p>${paraProps(n, '<w:pStyle w:val="Quote"/>')}${await inline(n, { i: true })}</w:p>`
      else if (tag === 'pre') for (const line of n.textContent.split('\n')) out += `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>${run(line, { font: 'Consolas' })}</w:p>`
      else if (tag === 'hr') out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>'
      else if (n.classList?.contains('page-break')) out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
      else if (tag === 'ul' || tag === 'ol') out += await blocks(n, tag, list ? level + 1 : 0)
      else if (tag === 'li') {
        const nested = [...n.children].filter(c => /^(ul|ol)$/i.test(c.tagName))
        const clone = n.cloneNode(true)
        for (const c of [...clone.children]) if (/^(ul|ol)$/i.test(c.tagName)) c.remove()
        const checked = n.dataset.checked
        out += `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${Math.min(level, 8)}"/><w:numId w:val="${nums[list || 'ul']}"/></w:numPr></w:pPr>${checked != null ? run(checked === 'true' ? '☑ ' : '☐ ', {}) : ''}${await inline(clone, {})}</w:p>`
        for (const c of nested) out += await blocks(c, c.tagName.toLowerCase(), level + 1)
      } else if (tag === 'table') {
        const rows = [...n.querySelectorAll(':scope > tr, :scope > tbody > tr, :scope > thead > tr')]
        const cols = Math.max(1, ...rows.map(r => r.children.length))
        const width = Math.round(9000 / cols)
        out += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${'<w:gridCol w:w="' + width + '"/>'.repeat(cols)}</w:tblGrid>`
        for (const r of rows) {
          out += '<w:tr>'
          for (const cell of r.children) {
            const span = +cell.getAttribute('colspan') || 1
            const bg = hex(cssOf(cell).backgroundColor)
            const inner = await blocks(cell)
            out += `<w:tc><w:tcPr><w:tcW w:w="${width * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}</w:tcPr>${inner || `<w:p>${cell.tagName === 'TH' ? await inline(cell, { b: true }) : await inline(cell, {})}</w:p>`}</w:tc>`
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
  const PAPER_MM = { A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6], A5: [148, 210], A3: [297, 420] }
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
  const styles = XML + `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/></w:pPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`
  const level = (n, fmt, text) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (n + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  const numbering = XML + `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0">${[...Array(9)].map((_, n) => level(n, 'bullet', ['•', '◦', '▪'][n % 3])).join('')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${[...Array(9)].map((_, n) => level(n, ['decimal', 'lowerLetter', 'lowerRoman'][n % 3], `%${n + 1}.`)).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`
  const commentsXml = comments.length ? XML + `<w:comments xmlns:w="${W}">${comments.map((c, i) => `<w:comment w:id="${i}" w:author="${esc(c.author || author)}" w:date="${new Date(c.time || Date.now()).toISOString().slice(0, 19)}Z" w:initials="${esc((c.author || author).slice(0, 2))}"><w:p><w:r><w:t xml:space="preserve">${esc(c.text)}</w:t></w:r></w:p></w:comment>`).join('')}</w:comments>` : null
  const docRels = [['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'header', 'header1.xml'], ['rId4', 'footer', 'footer1.xml'], ['rId5', 'settings', 'settings.xml'],
    ...media.map((m, i) => [`rIdM${i + 1}`, 'image', 'media/' + m.name]), ...links.map((l, i) => [`rIdL${i + 1}`, 'hyperlink', l, 'External']), ...(commentsXml ? [['rId6', 'comments', 'comments.xml']] : [])]
  const files = {
    '[Content_Types].xml': XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${commentsXml ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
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
  for (const m of media) files['word/media/' + m.name] = m.bytes
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

/** A .docx file to HTML for the editor (headings, paragraphs, runs, lists, tables, images, links, tracked changes). */
export async function readDocx(buffer) {
  const files = await unzip(buffer, n => /^word\/(document\.xml|_rels\/document\.xml\.rels|header\d*\.xml|footer\d*\.xml|media\/.+|numbering\.xml)$/.test(n))
  if (!files.has('word/document.xml')) throw new Error('not a Word document')
  const relDoc = files.has('word/_rels/document.xml.rels') ? xmlDoc(text(files.get('word/_rels/document.xml.rels'))) : null
  const targets = new Map(relDoc ? byTag(relDoc, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]) : [])
  const numbered = new Map()
  if (files.has('word/numbering.xml')) {
    const nd = xmlDoc(text(files.get('word/numbering.xml')))
    const abs = new Map(byTag(nd, 'w:abstractNum').map(a => [a.getAttribute('w:abstractNumId'), byTag(a, 'w:numFmt')[0]?.getAttribute('w:val')]))
    for (const n of byTag(nd, 'w:num')) numbered.set(n.getAttribute('w:numId'), abs.get(byTag(n, 'w:abstractNumId')[0]?.getAttribute('w:val')) === 'bullet' ? 'ul' : 'ol')
  }
  const mime = n => (/\.png$/i.test(n) ? 'image/png' : /\.gif$/i.test(n) ? 'image/gif' : 'image/jpeg')
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }
  const h = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  const runs = p => [...p.childNodes].map(node => {
    const name = node.nodeName
    if (name === 'w:r') {
      const pr = byTag(node, 'w:rPr')[0]
      const has = t => pr && pr.getElementsByTagName(t).length > 0
      let out = [...node.childNodes].map(c => c.nodeName === 'w:t' || c.nodeName === 'w:delText' ? h(c.textContent) : c.nodeName === 'w:tab' ? '\t' : c.nodeName === 'w:br' ? (c.getAttribute('w:type') === 'page' ? '' : '<br>') : c.nodeName === 'w:drawing' ? (() => {
        const id = byTag(c, 'a:blip')[0]?.getAttribute('r:embed')
        const target = targets.get(id)
        const bytes = target && files.get('word/' + target.replace(/^\//, ''))
        return bytes ? `<img src="data:${mime(target)};base64,${b64(bytes)}" alt="">` : ''
      })() : '').join('')
      const color = pr?.getElementsByTagName('w:color')[0]?.getAttribute('w:val')
      const sz = pr?.getElementsByTagName('w:sz')[0]?.getAttribute('w:val')
      const style = [color && color !== 'auto' ? `color:#${color}` : '', sz ? `font-size:${+sz / 2}pt` : ''].filter(Boolean).join(';')
      if (has('w:b')) out = `<strong>${out}</strong>`
      if (has('w:i')) out = `<em>${out}</em>`
      if (has('w:u')) out = `<u>${out}</u>`
      if (has('w:strike')) out = `<s>${out}</s>`
      if (has('w:highlight')) out = `<mark>${out}</mark>`
      return style ? `<span style="${style}">${out}</span>` : out
    }
    if (name === 'w:hyperlink') { const href = targets.get(node.getAttribute('r:id')) || '#'; return `<a href="${h(/^(https?:|mailto:|#)/i.test(href) ? href : '#')}">${runs(node)}</a>` }
    if (name === 'w:ins') return `<ins data-change="ins" data-author="${h(node.getAttribute('w:author') || '')}">${runs(node)}</ins>`
    if (name === 'w:del') return `<del data-change="del" data-author="${h(node.getAttribute('w:author') || '')}">${runs(node)}</del>`
    if (name === 'w:smartTag' || name === 'w:sdt' || name === 'w:sdtContent' || name === 'w:fldSimple') return runs(node)
    return ''
  }).join('')
  const para = p => {
    const pr = byTag(p, 'w:pPr')[0]
    const style = pr?.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || ''
    const jc = pr?.getElementsByTagName('w:jc')[0]?.getAttribute('w:val')
    const align = jc ? ` style="text-align:${{ both: 'justify', center: 'center', right: 'right', end: 'right' }[jc] || 'left'}"` : ''
    const body = runs(p) || '<br>'
    if (byTag(p, 'w:br').some(b => b.getAttribute('w:type') === 'page')) return '<div class="page-break" contenteditable="false"></div>' + (runs(p) ? `<p>${runs(p)}</p>` : '')
    const hm = /^Heading(\d)$/i.exec(style) || /^Title$/i.exec(style) && [0, 1]
    if (hm) return `<h${Math.min(6, +hm[1])}${align}>${body}</h${Math.min(6, +hm[1])}>`
    if (/Quote/i.test(style)) return `<blockquote${align}>${body}</blockquote>`
    const num = pr?.getElementsByTagName('w:numId')[0]?.getAttribute('w:val')
    if (num && num !== '0') return { list: numbered.get(num) || 'ul', html: `<li>${body}</li>` }
    if (/^List ?(Bullet|Number)/i.test(style)) return { list: /Number/i.test(style) ? 'ol' : 'ul', html: `<li>${body}</li>` }
    return `<p${align}>${body}</p>`
  }
  const block = node => {
    const out = []
    let list = null
    for (const n of node.childNodes) {
      if (n.nodeName === 'w:p') {
        const p = para(n)
        if (typeof p === 'object') { if (list?.tag !== p.list) { list = { tag: p.list, items: [] }; out.push(list) } list.items.push(p.html); continue }
        list = null
        out.push(p)
      } else if (n.nodeName === 'w:tbl') {
        list = null
        out.push('<table>' + byTag(n, 'w:tr').filter(r => r.parentNode === n).map(r => '<tr>' + [...r.childNodes].filter(c => c.nodeName === 'w:tc').map(c => { const span = c.getElementsByTagName('w:gridSpan')[0]?.getAttribute('w:val'); return `<td${span ? ` colspan="${span}"` : ''}>${block(c)}</td>` }).join('') + '</tr>').join('') + '</table>')
      } else if (n.nodeName === 'w:sdt' || n.nodeName === 'w:sdtContent') out.push(block(n))
    }
    return out.map(x => (typeof x === 'string' ? x : `<${x.tag}>${x.items.join('')}</${x.tag}>`)).join('')
  }
  const docXml = xmlDoc(text(files.get('word/document.xml')))
  const body = docXml.getElementsByTagName('w:body')[0]
  const part = n => { const f = [...files.keys()].find(k => new RegExp(`^word/${n}\\d*\\.xml$`).test(k)); return f ? block(xmlDoc(text(files.get(f))).documentElement) : '' }
  return { html: body ? block(body) : '', header: part('header'), footer: part('footer') }
}

// ================= PPTX =================
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const SLIDE_W = 960
const SLIDE_H = 540
const EMU = 12192000 / SLIDE_W // 16:9 at 13.333in wide
const GEOM = { rect: 'rect', round: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', arrow: 'rightArrow', star: 'star5', line: 'line', hexagon: 'hexagon', chevron: 'chevron', cloud: 'cloud', heart: 'heart' }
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

/** Rich text from a text box (its HTML) as DrawingML paragraphs. */
function textBody(o) {
  const doc = new DOMParser().parseFromString(`<body>${o.html || ''}</body>`, 'text/html')
  const paras = []
  const walk = (node, st, para) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue) para.runs.push({ t: n.nodeValue, ...st }); continue }
      if (n.nodeType !== 1) continue
      const tag = n.tagName.toLowerCase()
      const s = { ...st }
      const css = cssOf(n)
      if (/^(b|strong)$/.test(tag) || /bold|[6-9]00/.test(css.fontWeight || '')) s.b = true
      if (/^(i|em)$/.test(tag)) s.i = true
      if (tag === 'u') s.u = true
      if (css.color) s.color = hex(css.color)
      if (tag === 'br') { paras.push(para = { runs: [], bullet: para.bullet }); continue }
      if (/^(p|div|li|h\d)$/.test(tag)) { if (para.runs.length) paras.push(para = { runs: [], bullet: tag === 'li' }); else para.bullet = tag === 'li'; walk(n, s, para); paras.push(para = { runs: [], bullet: false }); continue }
      walk(n, s, para)
    }
  }
  let first = { runs: [], bullet: false }
  paras.push(first)
  walk(doc.body, {}, first)
  const list = paras.filter((p, i) => p.runs.length || i === 0)
  const size = Math.round((o.size || 24) * 100 * 0.75)
  const algn = { center: 'ctr', right: 'r', justify: 'just' }[o.align] || 'l'
  return `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${o.valign === 'middle' ? 'ctr' : o.valign === 'bottom' ? 'b' : 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${list.map(p => `<a:p><a:pPr algn="${algn}"${p.bullet ? ' marL="342900" indent="-342900"' : ''}>${p.bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>'}</a:pPr>${p.runs.map(r => `<a:r><a:rPr lang="en-US" sz="${size}"${r.b || o.bold ? ' b="1"' : ''}${r.i || o.italic ? ' i="1"' : ''}${r.u ? ' u="sng"' : ''} dirty="0">${fill(r.color || o.color || '#111111')}<a:latin typeface="${esc(o.font || 'Calibri')}"/></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`).join('')}<a:endParaRPr lang="en-US" sz="${size}"/></a:p>`).join('')}</p:txBody>`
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
function timingXml(groups, auto = false) {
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
    if (kind === 'path') return `<p:animMotion origin="layout" path="M 0 0 L ${((a.dx || 0) / SLIDE_W).toFixed(4)} ${((a.dy || 0) / SLIDE_H).toFixed(4)} E" pathEditMode="relative"><p:cBhvr><p:cTn id="${++id}" dur="${ms}" fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`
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
  const media = []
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
      if (o.type === 'image') {
        const rid = pic(o.src)
        if (!rid) return ''
        return `<p:pic><p:nvPicPr><p:cNvPr id="${n}" name="Picture ${n}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(o)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
      }
      const geom = o.type === 'text' ? 'rect' : GEOM[o.shape] || 'rect'
      const line = o.stroke ? `<a:ln w="${Math.round((o.strokeWidth || 2) * 12700)}">${fill(o.stroke)}</a:ln>` : '<a:ln><a:noFill/></a:ln>'
      return `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${o.type === 'text' ? 'TextBox' : 'Shape'} ${n}"/><p:cNvSpPr${o.type === 'text' ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(o)}<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${o.type === 'text' && !o.fill ? '<a:noFill/>' : fill(o.fill, pic)}${geom === 'line' ? `<a:ln w="${Math.round((o.strokeWidth || 3) * 12700)}">${fill(o.stroke || o.fill || '#333333')}</a:ln>` : line}</p:spPr>${textBody(o.type === 'text' ? o : { ...o, html: o.html || '' })}</p:sp>`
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
    const timing = timingXml(groups.map(g => g.map(({ o, a }) => ({ spid: ids.get(o.id), a }))), auto)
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
    '[Content_Types].xml': XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${hasNotes ? '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' : ''}${deck.slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}${notesXml.map((x, i) => (x ? `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` : '')).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', PKG + '/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(deck.name)}</dc:title><dc:creator>OCADE</dc:creator></cp:coreProperties>`,
    'ppt/presentation.xml': XML + `<p:presentation xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="${P}" saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${hasNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${n + 3}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...deck.slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]), [`rId${n + 2}`, 'theme', 'theme/theme1.xml'], ...(hasNotes ? [[`rId${n + 3}`, 'notesMaster', 'notesMasters/notesMaster1.xml']] : [])]),
    'ppt/slideMasters/slideMaster1.xml': master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml'], ...media.filter(m => m.part === 'master').map((m, j) => [`rId${10 + j + 1}`, 'image', '../media/' + m.name])]),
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
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(notesXml[i] ? [['rId2', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]] : []), ...mine.map((m, j) => [`rId${10 + j + 1}`, 'image', '../media/' + m.name])])
    if (notesXml[i]) {
      files[`ppt/notesSlides/notesSlide${i + 1}.xml`] = notesXml[i]
      files[`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`] = rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${i + 1}.xml`]])
    }
  })
  for (const m of media) files['ppt/media/' + m.name] = m.bytes
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}

/**
 * A .pptx file to a deck: the theme's colours and fonts, each slide's text boxes, shapes and pictures (positions
 * kept; placeholders take their position and text size from the slide layout or master), backgrounds, notes,
 * transitions with timings, click animations, hidden slides, and the master's own objects.
 */
export async function readPptx(buffer, name = 'Presentation') {
  const files = await unzip(buffer, n => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|slideLayouts\/slideLayout\d+\.xml|slideLayouts\/_rels\/slideLayout\d+\.xml\.rels|slideMasters\/slideMaster\d+\.xml|slideMasters\/_rels\/slideMaster\d+\.xml\.rels|theme\/theme\d+\.xml|notesSlides\/notesSlide\d+\.xml|media\/.+)$/.test(n))
  if (!files.has('ppt/presentation.xml')) throw new Error('not a PowerPoint file')
  const pres = xmlDoc(text(files.get('ppt/presentation.xml')))
  const sz = byTag(pres, 'p:sldSz')[0]
  const scale = SLIDE_W / (+sz?.getAttribute('cx') || 12192000)
  const relsOf = path => { const rp = path.replace(/([^/]+)$/, '_rels/$1.rels'); return files.has(rp) ? byTag(xmlDoc(text(files.get(rp))), 'Relationship').map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type').split('/').pop(), target: resolvePath(path, r.getAttribute('Target')) })) : [] }
  const resolvePath = (base, t) => { const parts = (t.startsWith('/') ? t.slice(1) : base.replace(/[^/]+$/, '') + t).split('/'); const out = []; for (const x of parts) x === '..' ? out.pop() : x !== '.' && out.push(x); return out.join('/') }
  const doc = path => (files.has(path) ? xmlDoc(text(files.get(path))) : null)
  const b64 = bytes => { let s2 = ''; for (let i = 0; i < bytes.length; i += 0x8000) s2 += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s2) }
  // Theme colours and fonts (through the first slide master).
  const masterPath = relsOf('ppt/presentation.xml').find(r => r.type === 'slideMaster')?.target || 'ppt/slideMasters/slideMaster1.xml'
  const themePath = relsOf(masterPath).find(r => r.type === 'theme')?.target || 'ppt/theme/theme1.xml'
  const th = doc(themePath)
  const scheme = {}
  if (th) for (const k of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']) { const n = th.getElementsByTagName('a:' + k)[0]; const c = n?.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val') || n?.getElementsByTagName('a:sysClr')[0]?.getAttribute('lastClr'); if (c) scheme[k] = '#' + c.toLowerCase() }
  const font = kind => th?.getElementsByTagName('a:' + kind)[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') || ''
  const MAP = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
  const colorOf = node => { if (!node) return null; const srgb = node.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val'); if (srgb) return '#' + srgb.toLowerCase(); const sc = node.getElementsByTagName('a:schemeClr')[0]?.getAttribute('val'); return sc ? scheme[MAP[sc] || sc] || null : null }
  const customTheme = th ? { name: 'Imported', bg: scheme.lt1 || '#ffffff', title: scheme.dk2 || scheme.dk1 || '#111111', text: scheme.dk1 || '#222222', accent: scheme.accent1 || '#2563eb', font: font('minorFont') || 'Calibri', titleFont: font('majorFont') || font('minorFont') || 'Calibri' } : null
  // Placeholders on layouts and masters: where a slide's empty placeholder sits and how big its text is.
  const phIndex = path => {
    const d = doc(path)
    const out = []
    if (!d) return out
    for (const sp of byTag(d, 'p:sp')) { const ph = byTag(sp, 'p:ph')[0]; const off = byTag(sp, 'a:off')[0]; if (!ph || !off) continue; const ext = byTag(sp, 'a:ext')[0]; out.push({ type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx'), x: +off.getAttribute('x'), y: +off.getAttribute('y'), w: +ext.getAttribute('cx'), h: +ext.getAttribute('cy'), sz: byTag(sp, 'a:defRPr')[0]?.getAttribute('sz') || byTag(sp, 'a:rPr')[0]?.getAttribute('sz') }) }
    return out
  }
  const masterPh = phIndex(masterPath)
  const md = doc(masterPath)
  const masterTitleSz = md?.getElementsByTagName('p:titleStyle')[0]?.getElementsByTagName('a:defRPr')[0]?.getAttribute('sz')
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
  const htmlOf = sp => byTag(sp, 'a:p').map(par => { const t = byTag(par, 'a:t').map(x => x.textContent.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])).join(''); const bullet = byTag(par, 'a:buChar').length || (par.getElementsByTagName('a:pPr')[0]?.getAttribute('lvl') != null && !byTag(par, 'a:buNone').length); return bullet && t ? `<ul><li>${t}</li></ul>` : `<p>${t}</p>` }).join('').replace(/<\/ul><ul>/g, '')
  const picOf = (rid, rels2) => { const f = rels2.get(rid); const bytes = f && files.get(f); return bytes ? `data:image/${/\.png$/i.test(f) ? 'png' : /\.gif$/i.test(f) ? 'gif' : 'jpeg'};base64,${b64(bytes)}` : null }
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
  const objectsOf = (d, path, layoutPh, keepPlaceholders = true) => {
    const rels2 = new Map(relsOf(path).map(r => [r.id, r.target]))
    const objects = []
    const tree = d.getElementsByTagName('p:spTree')[0]
    if (!tree) return objects
    for (const node of tree.children) {
      const tag = node.tagName
      if (tag === 'p:sp') {
        const ph = byTag(node, 'p:ph')[0]
        if (ph && !keepPlaceholders) continue
        const type = ph?.getAttribute('type') || (ph ? 'body' : null)
        if (ph && ['dt', 'sldNum', 'ftr'].includes(type) && !byTag(node, 'a:t').some(t => t.textContent.trim())) continue
        let p = pos(node)
        const from = ph ? findPh(layoutPh, type, ph.getAttribute('idx')) || findPh(masterPh, type, ph.getAttribute('idx')) : null
        if (!p && from) p = from
        if (!p) continue
        const geom = byTag(node, 'a:prstGeom')[0]?.getAttribute('prst') || 'rect'
        const spPr = byTag(node, 'p:spPr')[0]
        const fillColor = spPr ? fillOf(spPr, rels2) : null
        const rPr = byTag(node, 'a:rPr')[0]
        const isTitle = type === 'title' || type === 'ctrTitle'
        const szRaw = rPr?.getAttribute('sz') || from?.sz || (isTitle ? masterTitleSz : ph ? masterBodySz : null)
        const size = szRaw ? Math.round(+szRaw / 100 / 0.75) : isTitle ? 44 : 24
        const color = colorOf(rPr) || (customTheme ? (isTitle ? customTheme.title : customTheme.text) : null)
        const isText = byTag(node, 'p:cNvSpPr')[0]?.getAttribute('txBox') === '1' || ph || !fillColor
        const textFill = isText && fillColor ? { fill: fillColor } : {}
        const sid = byTag(node, 'p:cNvPr')[0]?.getAttribute('id')
        const base = { id: crypto.randomUUID(), sid, ...place(p), html: htmlOf(node) }
        const alignAttr = byTag(node, 'a:pPr')[0]?.getAttribute('algn')
        const align = { ctr: 'center', r: 'right', just: 'justify' }[alignAttr] || (type === 'ctrTitle' || type === 'subTitle' ? 'center' : undefined)
        objects.push(isText ? { ...base, ...textFill, type: 'text', html: base.html || '<p></p>', size, ...(color ? { color } : {}), ...(rPr?.getAttribute('b') === '1' || isTitle ? { bold: rPr?.getAttribute('b') !== '0' && isTitle ? true : rPr?.getAttribute('b') === '1' } : {}), ...(align ? { align } : {}), ...(customTheme ? { font: isTitle ? customTheme.titleFont : customTheme.font } : {}) }
          : { ...base, type: 'shape', shape: Object.entries(GEOM).find(([, v]) => v === geom)?.[0] || 'rect', fill: fillColor, size, color: color || '#ffffff', align: 'center', valign: 'middle' })
      } else if (tag === 'p:pic') {
        const rid = byTag(node, 'a:blip')[0]?.getAttribute('r:embed')
        const file = rels2.get(rid)
        const bytes = file && files.get(file)
        const p = pos(node)
        if (bytes && p) objects.push({ id: crypto.randomUUID(), sid: byTag(node, 'p:cNvPr')[0]?.getAttribute('id'), type: 'image', ...place(p), src: `data:image/${/\.png$/i.test(file) ? 'png' : /\.gif$/i.test(file) ? 'gif' : 'jpeg'};base64,${b64(bytes)}` })
      }
    }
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
    const objects = objectsOf(sx, path, layoutPh)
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
        a.dy = nums.length >= 2 ? Math.round(nums[nums.length - 1] * SLIDE_H) : 0
      }
      if (!o.anim) o.anim = a; else (o.more ||= []).push(a)
    }
    for (const o of objects) delete o.sid
    const ld = layoutPath && doc(layoutPath)
    slides.push({ id: crypto.randomUUID(), objects, bg: bgOf(sx, path) || bgOf(ld, layoutPath), notes, transition, ...(advTm ? { advance: +advTm / 1000 } : {}), ...(sx.documentElement.getAttribute('show') === '0' ? { hidden: true } : {}) })
  }
  const master = md ? { objects: objectsOf(md, masterPath, [], false).map(o => { delete o.sid; return o }) } : null
  return { kind: 'deck', name, slides, theme: customTheme ? 'custom' : 'light', ...(customTheme ? { customTheme } : {}), ...(master?.objects.length ? { master } : {}), ...(bgOf(md, masterPath) ? { bg: bgOf(md, masterPath) } : {}) }
}

export { SLIDE_W, SLIDE_H }
