// PDF tools for the Business studio, loaded only when that page opens (/app-pdf.js). Everything runs in the
// browser with pdf-lib: files never leave the device. No watermark is ever added.
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'

const load = bytes => PDFDocument.load(bytes, { ignoreEncryption: false })

/** One PDF from several, in order. */
export async function merge(list) {
  const out = await PDFDocument.create()
  for (const bytes of list) {
    const src = await load(bytes)
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page)
  }
  return out.save()
}

/** Pages as "1-3,5" (1-based) into a new PDF. */
export async function extract(bytes, ranges) {
  const src = await load(bytes)
  const want = pages(ranges, src.getPageCount())
  if (!want.length) throw new Error('no_pages')
  const out = await PDFDocument.create()
  for (const page of await out.copyPages(src, want)) out.addPage(page)
  return out.save()
}

/** Each page as its own PDF. */
export async function split(bytes) {
  const src = await load(bytes)
  const files = []
  for (const i of src.getPageIndices()) {
    const out = await PDFDocument.create()
    const [page] = await out.copyPages(src, [i])
    out.addPage(page)
    files.push(await out.save())
  }
  return files
}

/** Turns the chosen pages (all when empty) by 90, 180 or 270 degrees. */
export async function rotate(bytes, angle, ranges = '') {
  const doc = await load(bytes)
  const chosen = ranges ? new Set(pages(ranges, doc.getPageCount())) : null
  doc.getPages().forEach((p, i) => { if (!chosen || chosen.has(i)) p.setRotation(degrees((p.getRotation().angle + angle) % 360)) })
  return doc.save()
}

/** Signs the last page (or `page`, 1-based): a drawn signature (PNG bytes) or typed name, with the date. */
export async function sign(bytes, { png, name, page }) {
  const doc = await load(bytes)
  const target = doc.getPages()[Math.min(doc.getPageCount(), page || doc.getPageCount()) - 1]
  const { width } = target.getSize()
  if (png) {
    const image = await doc.embedPng(png)
    const scale = Math.min(180 / image.width, 70 / image.height)
    target.drawImage(image, { x: width - 230, y: 60, width: image.width * scale, height: image.height * scale })
  } else if (name) {
    const font = await doc.embedFont(StandardFonts.TimesRomanItalic)
    target.drawText(name, { x: width - 230, y: 80, size: 22, font, color: rgb(0.05, 0.1, 0.35) })
  }
  const small = await doc.embedFont(StandardFonts.Helvetica)
  target.drawText('Signed ' + new Date().toISOString().slice(0, 10), { x: width - 230, y: 50, size: 9, font: small, color: rgb(0.35, 0.35, 0.35) })
  return doc.save()
}

/** Pictures (PNG or JPEG bytes) as a PDF, one per page, each page sized to its picture. */
export async function imagesToPdf(list) {
  const doc = await PDFDocument.create()
  for (const { bytes, type } of list) {
    const image = type === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes)
    const page = doc.addPage([image.width, image.height])
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
  }
  return doc.save()
}

/** Writes a plain-text report into a clean A4 PDF (no watermark). Latin text only; other scripts use print. */
export async function textToPdf(text, title = 'Report') {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const [w, h, m, size] = [595, 842, 50, 10.5]
  let page = doc.addPage([w, h])
  let y = h - m
  const line = (t, f = font, s = size) => {
    if (y < m) { page = doc.addPage([w, h]); y = h - m }
    page.drawText(t.replace(/[^\x20-\x7e\xa0-\xff]/g, '?'), { x: m, y, size: s, font: f })
    y -= s * 1.5
  }
  line(title, bold, 16)
  y -= 6
  for (const raw of text.split('\n')) {
    const heading = /^#{1,3}\s+/.test(raw)
    const words = raw.replace(/^#{1,3}\s+|\*\*/g, '').split(' ')
    let current = ''
    for (const word of words) {
      const next = current ? current + ' ' + word : word
      if ((heading ? bold : font).widthOfTextAtSize(next, size) > w - 2 * m) { line(current, heading ? bold : font); current = word } else current = next
    }
    line(current, heading ? bold : font)
  }
  return doc.save()
}

export async function info(bytes) {
  const doc = await load(bytes)
  return { pages: doc.getPageCount(), title: doc.getTitle() || '' }
}

/** "1-3,5" -> [0,1,2,4], clipped to the document. */
export function pages(ranges, count) {
  const out = []
  for (const part of String(ranges).split(',')) {
    const [a, b] = part.split('-').map(n => parseInt(n, 10))
    if (!a) continue
    for (let i = a; i <= (b || a); i++) if (i >= 1 && i <= count && !out.includes(i - 1)) out.push(i - 1)
  }
  return out
}
