// Numbers in documents and slides come from the app, never from the model: it writes {{=FORMULA}} and this file works it out
// from the tables at hand. Numbers the model wrote anyway are looked up in what the person gave.
import { Calc, display, isErr, newSheet, chartData, parseRange } from './office-book.js'
import { CHARTS, chartSvg, svgToPng } from './office-chart.js'

/** Every table at hand as plain values in one workbook: Data1 is the first sheet of the first table, and so on. */
export function dataBook(books) {
  const out = { sheets: [], names: {}, from: [] }
  for (const { id, book } of books) {
    const calc = new Calc(book)
    for (const s of book.sheets) {
      const sheet = newSheet('Data' + (out.sheets.length + 1))
      for (const k in s.cells) {
        const [r, c] = k.split(',').map(Number)
        const v = calc.value(s.name, r, c)
        if (v != null && v !== '') sheet.cells[k] = { v: typeof v === 'boolean' ? String(v).toUpperCase() : isErr(v) ? '' : String(v) }
      }
      out.sheets.push(sheet)
      out.from.push({ data: sheet.name, id, name: s.name })
    }
  }
  if (!out.sheets.length) out.sheets.push(newSheet('Data1'))
  return out
}

const FORMAT = { number: { fmt: 'number' }, whole: { fmt: 'number', dec: 0 }, percent: { fmt: 'percent', dec: 1 }, date: { fmt: 'longdate' } }
/** Puts the result in place of each {{=FORMULA|format}}. Throws in plain words when one cannot be worked out. */
export function compute(text, book) {
  if (!String(text).includes('{{=')) return text
  const work = { ...book, sheets: [...book.sheets, newSheet('Work')] }
  const cells = work.sheets.at(-1).cells
  const calc = new Calc(work)
  let n = 0
  return String(text).replace(/\{\{=([\s\S]*?)(?:\|\s*(\w+)\s*)?\}\}/g, (whole, formula, format) => {
    cells[n + ',0'] = { v: '=' + formula.trim() }
    calc.invalidate()
    const v = calc.value('Work', n++, 0)
    if (isErr(v)) throw new Error(`The formula ${whole} gives ${v.error}. The tables are: ${book.sheets.map(s => s.name).join(', ')}.`)
    return display(v, FORMAT[format] || (typeof v === 'number' && !Number.isInteger(v) ? { fmt: 'number' } : {}))
  })
}

/** A chart of a range such as Data1!A1:B9 as a picture. */
export async function chartPicture({ type = 'column', range, title = '' }, book) {
  const m = /^(?:'?([^'!]+)'?!)?(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+)$/i.exec(String(range).trim())
  const sheet = m && book.sheets.find(s => s.name.toLowerCase() === (m[1] || 'Data1').toLowerCase())
  if (!sheet) throw new Error(`The chart range ${range} does not exist. The tables are: ${book.sheets.map(s => s.name).join(', ')}.`)
  const data = chartData(new Calc(book), sheet, parseRange(m[2].replace(/\$/g, '')))
  if (!data.series.some(s => s.values.some(Boolean))) throw new Error(`The chart range ${range} holds no numbers.`)
  return svgToPng(chartSvg(data, CHARTS[type] ? type : 'column', title))
}

const NUMBER = /(?<![\p{L}\d#])\d[\d,]*(?:\.\d+)?/gu
const plain = n => String(Number(n.replace(/,/g, '')))
/** Numbers of four digits or more, or with decimals, that stand in `text` but nowhere in `sources`. Years do not count. */
export function strangeNumbers(text, sources) {
  const known = new Set(sources.flatMap(s => (String(s).match(NUMBER) || []).map(plain)))
  return [...new Set((String(text).replace(/\{\{[\s\S]*?\}\}/g, '').match(NUMBER) || []))].filter(n => {
    const v = Number(plain(n))
    return (v >= 1000 || !Number.isInteger(v)) && !(Number.isInteger(v) && v >= 1900 && v <= 2100) && !known.has(plain(n))
  })
}
