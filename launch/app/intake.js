// What OCADE accepts as an attachment, decided by each file's own bytes, never by its name or claimed type.
// Text and code are read as text; Word, Excel and PowerPoint files are unpacked here and only their text is kept
// (macros and embedded objects are never opened); PDFs and pictures go to the model as data. Nothing is turned away
// for what it might carry: a PDF's scripts and auto-actions are disarmed in place, macros are dropped with the rest
// of the binary parts, and programs, installers and other unreadable files are kept as files whose contents are
// never opened. Nothing an attachment contains is ever run.
const MB = 1048576
export const LIMITS = { count: 8, each: 25 * MB, binaryTotal: 12 * MB, text: 300_000, unzipped: 60 * MB }

const EXECUTABLE_EXT = /\.(exe|dll|msi|msix|appx|scr|com|cpl|sys|lnk|jar|apk|aab|ipa|app|dmg|pkg|deb|rpm|iso|img|vhdx?|reg|bat|cmd|ps1|vbs|js|hta|wsf)$/i
const MACRO_EXT = /\.(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam)$/i
const starts = (b, ...bytes) => bytes.every((x, i) => b[i] === x)

/** The file's real kind from its first bytes. */
export function sniff(b) {
  if (starts(b, 0x4d, 0x5a)) return 'program' // Windows PE (MZ)
  if (starts(b, 0x7f, 0x45, 0x4c, 0x46)) return 'program' // ELF
  if ([[0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xcf, 0xfa, 0xed, 0xfe], [0xce, 0xfa, 0xed, 0xfe], [0xca, 0xfe, 0xba, 0xbe]].some(s => starts(b, ...s))) return 'program'
  if (starts(b, 0x25, 0x50, 0x44, 0x46)) return 'application/pdf'
  if (starts(b, 0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (starts(b, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(b, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (starts(b, 0x52, 0x49, 0x46, 0x46) && starts(b.subarray(8), 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  if (starts(b, 0x50, 0x4b, 0x03, 0x04)) return 'zip'
  if (starts(b, 0xd0, 0xcf, 0x11, 0xe0)) return 'legacy-office' // .doc/.xls/.ppt: may carry macros
  return 'unknown'
}

const entity = s => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) =>
  ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)))

/** Unpacks one part of a ZIP and stops at `limit` bytes: the size written in the file may be a lie. */
export async function inflate(data, limit) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      reader.cancel().catch(() => {})
      throw new Error('too large when unpacked')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength }
  return out
}

/** Reads a ZIP's directory and inflates only the entries asked for, with a cap on what unpacks. */
async function unzip(buffer, want) {
  const view = new DataView(buffer)
  let end = -1
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65_557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('not a zip')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const names = []
  const out = new Map()
  let total = 0
  for (let n = 0; n < count && at + 46 <= buffer.byteLength; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const nameLen = view.getUint16(at + 28, true)
    const extra = view.getUint16(at + 30, true)
    const note = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLen))
    names.push(name)
    at += 46 + nameLen + extra + note
    if (!want(name)) continue
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = new Uint8Array(buffer, start, packed)
    if (method !== 0 && method !== 8) continue
    const bytes = method ? await inflate(data, Math.min(20 * MB, LIMITS.unzipped - total)) : data
    total += bytes.byteLength
    if (total > LIMITS.unzipped) throw new Error('too large when unpacked')
    out.set(name, new TextDecoder().decode(bytes))
  }
  return { names, out }
}

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true })
const text = xml => entity(xml.replace(/<[^>]+>/g, ''))

/** Word, Excel and PowerPoint (OOXML) to plain text. Refuses documents that carry macros. */
async function officeText(buffer) {
  const { names, out } = await unzip(buffer, n => /^(word\/document\.xml|xl\/sharedStrings\.xml|xl\/worksheets\/sheet\d+\.xml|ppt\/slides\/slide\d+\.xml)$/.test(n))
  const macros = names.some(n => /vbaProject\.bin$/i.test(n)) // never unpacked: only the text parts above are read
  const read = (await officeParts(out)) ?? { refused: 'it is an archive OCADE does not open' }
  return macros && read.text != null ? { ...read, cleaned: 'macros removed' } : read
}

async function officeParts(out) {
  if (out.has('word/document.xml')) {
    const xml = out.get('word/document.xml')
    return { text: xml.split(/<\/w:p>/).map(p => text((p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>/g) || []).map(t => (t === '<w:tab/>' ? '\t' : t)).join(''))).join('\n').replace(/\n{3,}/g, '\n\n').trim() }
  }
  const sheets = [...out.keys()].filter(n => n.startsWith('xl/worksheets/')).sort(natural)
  if (sheets.length) {
    const shared = (out.get('xl/sharedStrings.xml')?.match(/<si>[\s\S]*?<\/si>/g) || []).map(si => text((si.match(/<t[^>]*>[^<]*<\/t>/g) || []).join('')))
    return { text: sheets.map((name, i) => `## Sheet ${i + 1}\n` + (out.get(name).match(/<row[\s\S]*?<\/row>/g) || []).map(row =>
      (row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).map(c => {
        const v = c.match(/<v>([^<]*)<\/v>/)?.[1] ?? text(c.match(/<is>[\s\S]*<\/is>/)?.[0] || '')
        return / t="s"/.test(c) ? shared[Number(v)] ?? '' : entity(v)
      }).join('\t')).join('\n')).join('\n\n') }
  }
  const slides = [...out.keys()].filter(n => n.startsWith('ppt/slides/')).sort(natural)
  if (slides.length) return { text: slides.map((name, i) => `## Slide ${i + 1}\n` + (out.get(name).match(/<a:t>[^<]*<\/a:t>/g) || []).map(text).join('\n')).join('\n\n') }
  return null
}

// PDF names that run code or act on their own. A name may hide behind #xx escapes (/J#61vaScript), so each name
// is decoded before the check. Disarming swaps the name's first letter for X: same length, so every byte offset in
// the file stays valid and the PDF still opens, but no reader knows the key any more.
const ACTIVE = new Set(['JavaScript', 'JS', 'Launch', 'EmbeddedFile', 'EmbeddedFiles', 'OpenAction', 'AA', 'RichMedia', 'SubmitForm', 'ImportData', 'GoToR', 'GoToE', 'XFA'])
export function disarmPdf(bytes) {
  const raw = new TextDecoder('latin1').decode(bytes)
  const out = new Uint8Array(bytes)
  let hits = 0
  for (const m of raw.matchAll(/\/([A-Za-z0-9#]+)/g)) {
    const name = m[1].replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    if (!ACTIVE.has(name)) continue
    out[m.index + 1] = 0x58 // 'X'
    hits++
  }
  return { bytes: out, hits }
}

/** A line the model reads in place of a file whose contents OCADE keeps closed. */
const kept = (file, why) => ({ kind: 'stored', text: `[${file.name}: ${why}. OCADE kept the file but did not open or run it.]`, cleaned: 'kept unopened' })

/**
 * Classifies one file. Resolves { kind: 'text'|'stored', text } | { kind: 'image'|'pdf', mime, file? } | { refused } (size only),
 * with `cleaned` saying what was disarmed. `file`, when present, is the disarmed copy to use in place of the original.
 * Text is capped; binary kinds are what online chat sends to the model and offline chat reads (images).
 */
export async function inspect(file) {
  if (file.size > LIMITS.each) return { refused: 'it is larger than 25 MB' }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const kind = sniff(head)
  if (kind === 'program' || (EXECUTABLE_EXT.test(file.name) && !kind.startsWith?.('image/'))) return kept(file, 'a program or script')
  if (kind === 'legacy-office') return kept(file, 'an old Office file, which can hide macros')
  if (kind.startsWith('image/')) return { kind: 'image', mime: kind }
  if (kind === 'application/pdf') {
    const { bytes, hits } = disarmPdf(new Uint8Array(await file.arrayBuffer()))
    if (!hits) return { kind: 'pdf', mime: kind }
    return { kind: 'pdf', mime: kind, file: new File([bytes], file.name, { type: kind }), cleaned: 'scripts and auto-actions removed' }
  }
  if (kind === 'zip') {
    try {
      const result = await officeText(await file.arrayBuffer())
      if (result.refused) return kept(file, 'an archive')
      return { kind: 'text', text: result.text.slice(0, LIMITS.text) + (result.text.length > LIMITS.text ? '\n[truncated]' : ''), cleaned: result.cleaned }
    } catch (e) {
      return e.message === 'too large when unpacked' ? kept(file, 'an archive too large to unpack safely') : kept(file, 'a damaged archive')
    }
  }
  if (MACRO_EXT.test(file.name)) return kept(file, 'a macro-enabled document')
  // Anything else is read only if it is real text: no NUL bytes and valid UTF-8.
  const sample = new Uint8Array(await file.slice(0, Math.min(file.size, LIMITS.text)).arrayBuffer())
  if (sample.includes(0)) return kept(file, 'a binary file')
  try {
    const body = new TextDecoder('utf-8', { fatal: true }).decode(sample)
    return { kind: 'text', text: body + (file.size > LIMITS.text ? '\n[truncated]' : '') }
  } catch {
    return kept(file, 'a binary file')
  }
}

/** A file's bytes as base64, for the chat request. */
export async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}
