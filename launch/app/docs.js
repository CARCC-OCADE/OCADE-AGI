// Answers as documents: Markdown as written, Word (.docx) built here, and PDF through the browser's own
// "Save as PDF" print, which handles every script and right-to-left text. No watermark, nothing uploaded.

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = bytes => {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A ZIP archive (stored, not compressed) from { name: string } entries. */
export function zip(entries) {
  const enc = new TextEncoder()
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(entries)) {
    const data = typeof text === 'string' ? enc.encode(text) : text
    const file = enc.encode(name)
    const crc = crc32(data)
    const local = new Uint8Array(30 + file.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 0, true)
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, file.length, true)
    local.set(file, 30)
    const central = new Uint8Array(46 + file.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true)
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, file.length, true)
    cv.setUint32(42, offset, true)
    central.set(file, 46)
    locals.push(local, data)
    centrals.push(central)
    offset += local.length + data.length
  }
  const size = centrals.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, centrals.length, true); ev.setUint16(10, centrals.length, true)
  ev.setUint32(12, size, true); ev.setUint32(16, offset, true)
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' })
}

const xml = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
/** Markdown's inline **bold** and *italic* as Word runs. */
const runs = line => line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).filter(Boolean).map(part => {
  const bold = /^\*\*.*\*\*$/.test(part)
  const italic = !bold && /^\*.*\*$/.test(part)
  const code = /^`.*`$/.test(part)
  const text = bold ? part.slice(2, -2) : italic || code ? part.slice(1, -1) : part
  const props = (bold ? '<w:b/>' : '') + (italic ? '<w:i/>' : '') + (code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : '')
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
}).join('')

/** A Word document from Markdown: headings, bullets, numbered items, code and paragraphs. */
export function docx(markdown, title = 'OCADE') {
  const body = markdown.split('\n').map(raw => {
    const heading = /^(#{1,3})\s+(.*)$/.exec(raw)
    if (heading) return `<w:p><w:pPr><w:pStyle w:val="Heading${heading[1].length}"/></w:pPr>${runs(heading[2])}</w:p>`
    const bullet = /^\s*[-*]\s+(.*)$/.exec(raw)
    if (bullet) return `<w:p><w:pPr><w:ind w:left="360"/></w:pPr><w:r><w:t xml:space="preserve">• </w:t></w:r>${runs(bullet[1])}</w:p>`
    if (/^```/.test(raw)) return ''
    return `<w:p>${runs(raw)}</w:p>`
  }).join('')
  const styles = [1, 2, 3].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="${36 - n * 4}"/></w:rPr></w:style>`).join('')
  return new Blob([zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${styles}</w:styles>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title></cp:coreProperties>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`
  })], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

/** Opens the browser's print dialog on the rendered answer, where "Save as PDF" writes the file. */
export function printPdf(html, title, dir = 'ltr') {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'
  frame.setAttribute('sandbox', 'allow-modals allow-same-origin')
  document.body.append(frame)
  const doc = frame.contentDocument
  doc.open()
  doc.write(`<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title></title></head><body></body></html>`)
  doc.close()
  doc.title = title
  const style = doc.createElement('style')
  style.textContent = 'body{font:12pt/1.55 system-ui,sans-serif;margin:18mm;color:#111}pre,code{font-family:ui-monospace,monospace;font-size:10pt}pre{white-space:pre-wrap;border:1px solid #ddd;padding:8px;border-radius:6px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}h1,h2,h3{line-height:1.25}@page{margin:14mm}'
  doc.head.append(style)
  if (typeof html === 'string') doc.body.innerHTML = html
  else doc.body.append(doc.importNode(html, true))
  for (const n of doc.querySelectorAll('button, script')) n.remove()
  frame.contentWindow.focus()
  frame.contentWindow.print()
  setTimeout(() => frame.remove(), 60_000)
}

export const slug = text => (text || 'ocade').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ocade'
