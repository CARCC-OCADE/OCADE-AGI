// Office files keep what is in them: files made with openpyxl, python-docx and python-pptx are opened, saved again and
// compared with the same libraries (office-files.py). Formulas are checked against values from LibreOffice and Excel.
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mockBackend } from './mock.js'
import { newBook, Calc, key, literal } from './office-book.js'
import { isErr } from './office-formula.js'
import { format } from './office-format.js'

const script = join(dirname(fileURLToPath(import.meta.url)), 'office-files.py')
const py = (...args) => execFileSync('python3', ['-X', 'utf8', '-I', script, ...args], { encoding: 'utf8' }).trim().split('\n')
let dir
test.beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'office-files-')); py('make', dir) })

// The person attaches a file in the chat and asks for a change; the stand-in answers with one that touches nothing. What comes
// back must then be the file as it was: only what is asked for may change.
const EDITS = { xlsx: ['change_sheet', [{}]], docx: ['change_doc', [{ do: 'add_after', paragraph: 0, text: '' }]], pptx: ['change_deck', []] }
const open = async (page, name) => {
  const backend = await mockBackend(page)
  const [action, edits] = EDITS[name.split('.').pop()]
  backend.calls.plan = () => JSON.stringify({ do: [{ name: action, args: { file: 'f1', edits } }], say: 'Done.' })
  await page.goto('/app#/online')
  await page.locator('#file').setInputFiles(join(dir, name))
  await page.locator('#prompt').fill('Change this file')
  await page.locator('#send').click()
}
const card = page => page.locator('.msg.assistant .made:not(.wait)').last()
const saveAs = async (page, name) => {
  const [d] = await Promise.all([page.waitForEvent('download'), card(page).getByRole('button', { name: 'Download' }).click()])
  const file = join(dir, 'saved-' + name)
  await d.saveAs(file)
  return py('compare', join(dir, name), file)
}
const cellAt = (page, a) => { const [, col, row] = /([A-Z])(\d+)/.exec(a); return card(page).locator('.made-sheet tbody tr').nth(row - 1).locator('td').nth(col.charCodeAt(0) - 65) }

test('Excel file: formats, borders, tables, pictures, charts, links, rules, hidden parts and page setup come back the same', async ({ page }) => {
  await open(page, 'rich.xlsx')
  await expect(card(page).locator('.made-sheet')).toBeVisible()
  // What the person sees: each cell in the format its file asks for.
  await expect(cellAt(page, 'F2')).toHaveText('001')
  await expect(cellAt(page, 'E2')).toHaveText('03/01/2026')
  await expect(cellAt(page, 'C5')).toHaveText('₹6.00')
  await expect(cellAt(page, 'A19')).toHaveText('6') // SUM(Table1[Amt])
  await expect(cellAt(page, 'A20')).toHaveText('1,234') // text, not a number
  await expect(cellAt(page, 'A26')).toHaveText('0') // a reference to an empty cell
  await expect(page.getByRole('tab', { name: 'Lists' })).toHaveCount(0) // hidden in the file
  const lines = await saveAs(page, 'rich.xlsx')
  // Theme colours become the colour they stand for, a rule over two ranges becomes two rules, a hidden column has no width.
  const expected = /^(Sales 2026!B1 (font|fill)|Sales 2026!A1 font|sheets|Sales 2026!(cols|cond|rows)) \|/
  expect(lines.slice(0, -1).filter(l => !expected.test(l))).toEqual([])
  expect(lines.at(-1)).toMatch(/^same 55[89] of 565$|^same 56\d of 565$/)
})

test('Word file: title, lists with levels, merged cells, comments, spacing, picture size and landscape page come back the same', async ({ page }) => {
  await open(page, 'rich.docx')
  await expect(page.locator('.made-page h1.doc-title')).toHaveText('Title here')
  await expect(page.locator('.made-page ul ul li')).toHaveText('one.a')
  await expect(page.locator('.made-page td[rowspan="2"]')).toContainText('12')
  await expect(page.locator('.made-page .cmt')).toHaveText('Commented text')
  expect(await saveAs(page, 'rich.docx')).toEqual(['same 68 of 68'])
})

test('PowerPoint file: 4:3 shape, text runs, table, chart, group, connector and cropped picture come back', async ({ page }) => {
  await open(page, 'rich.pptx')
  await expect(card(page)).toContainText('1 of 3')
  await card(page).getByRole('button', { name: 'Next slide' }).click()
  await card(page).getByRole('button', { name: 'Next slide' }).click()
  await expect(card(page).locator('.made-stage .sl-obj')).toHaveCount(6)
  await expect(card(page).locator('.made-stage th')).toHaveCount(3)
  const lines = await saveAs(page, 'rich.pptx')
  // Only looks that the file took from its template are now written out on the text itself.
  expect(lines.slice(0, -1).filter(l => !/ (runs|text) \| /.test(l))).toEqual([])
  expect(lines.at(-1)).toBe('same 33 of 42')
})

test('A damaged file and a text file with the wrong ending are named in plain words, and nothing is sent', async ({ page }) => {
  const backend = await mockBackend(page)
  await page.goto('/app#/online')
  for (const name of ['broken.xlsx', 'text.xlsx']) {
    await page.goto('/app#/online')
    await page.locator('#file').setInputFiles(join(dir, name))
    await page.locator('#prompt').fill('Change this file')
    await page.locator('#send').click()
    await expect(page.locator('.msg.assistant.error')).toContainText(name)
  }
  expect(backend.calls.chat).toHaveLength(0)
})

// Rows 1 to 7 of A to G: the data every formula below reads.
const DATA = [['Name', 'Region', 'Qty', 'Price', 'Date', 'Flag', 'Mix'], ['Apple', 'North', 10, 2.5, 46023, true, 5], ['banana', 'South', -3, 1.005, 46054, false, "'7"], ['Cherry', 'North', 7.5, 2.675, 46082, true, 'x'], ['date', 'East', 0, 100, 46112, true, null], ['Elder', 'West', 12, -2.5, 46143, false, true], ['fig', 'North', 10, 1234.565, 46173, true, 0]]
const answer = formula => {
  const book = newBook()
  DATA.forEach((row, r) => row.forEach((v, c) => { if (v != null) book.sheets[0].cells[key(r, c)] = { v: v === true ? 'TRUE' : v === false ? 'FALSE' : String(v) } }))
  book.sheets[0].cells['0,9'] = { v: formula }
  const v = new Calc(book).value('Sheet1', 0, 9)
  return isErr(v) ? v.error : typeof v === 'number' ? +v.toPrecision(9) : v
}
const RIGHT = {
  '=ROUND(2.675,2)': 2.68, '=ROUND(-2.5,0)': -3, '=0.1+0.2=0.3': true, '=CEILING(4,0)': 0, '=TIME(25,0,0)': 0.0416666667, '=-2^2': 4,
  // Array formulas: silently wrong before (12, 1 and #DIV/0!).
  '=MAX(IF(B2:B7="North",C2:C7))': 10, '=SUM(IF(B2:B7="North",1,0))': 3, '=LOOKUP(2,1/(B2:B7="North"),A2:A7)': 'fig', '=SUMPRODUCT(--(LEN(A2:A7)>4))': 4, '=SUM(ROUND(D2:D7,0))': 1339,
  '=SUM(C2:INDEX(C2:C7,3))': 14.5, '=SUM((A1:C3 B2:D4))': 7, '=SUM((C2:C3,C5:C6))': 19, '=SUMIF(B2:B7,"n*",C2)': 27.5, '=COUNTIF(E2:E7,">2026-03-01")': 3, '=COUNTIF(E2:E7,"2026-01-01")': 1,
  '=COUNT("5",TRUE,"x")': 2, '=G5': 0, '=AND(G2:G3)': true, '=CHOOSE(2.9,"a","b","c")': 'b', '=LEFT("hello",-1)': '#VALUE!', '=SEARCH("c","abcabc",4)': 6, '=SWITCH("B","a",1,"b",2,9)': 2, '=ERROR.TYPE(1/0)': 2,
  '=YEARFRAC(46023,46200)': 0.488888889, '=YEARFRAC(46023,46200,1)': 0.484931507, '=IPMT(0.1/12,3,36,8000,0,1)': -62.9377087, '=DB(1000000,100000,6,7,7)': 15845.0985, '=10^400': '#NUM!', '=LOG10(0)': '#NUM!', '=POWER(-8,1/3)': '#NUM!',
  '=TDIST(1.96,60,2)': 0.0546449297, '=CHIDIST(18.3,10)': 0.0501090614, '=FDIST(15.2,6,4)': 0.0100084065, '=TRIMMEAN(C2:C7,0.4)': 6.875, '=ADDRESS(2,3,1,TRUE,"My S")': "'My S'!$C$2",
  '=TEXT(5,"000")': '005', '=TEXT(46023.75,"dd/mm/yyyy hh:mm")': '01/01/2026 18:00', '=TEXT(46023.75,"h:mm AM/PM")': '6:00 PM', '=TEXT(-5,"0;(0)")': '(5)', '=TEXT(1.5,"[h]:mm")': '36:00', '=TEXT(12345,"0.00E+00")': '1.23E+04', '=FIXED(1234.567,-2)': '1,200',
  '=ROWS(A1:A500)': 500, '=COUNTBLANK(A1:A20)': 13, '=IF(1,)': 0, '=सूची!A1': '#REF!'
}
test('Formulas give the answers Excel gives', () => { for (const [f, want] of Object.entries(RIGHT)) expect.soft(answer(f), f).toBe(want) })

test('Number formats show what Excel shows', () => {
  const shows = [[1234.5, '#,##0.00;[Red]-#,##0.00', '1,234.50'], [-1234.5, '#,##0.00;[Red]-#,##0.00', '-1,234.50'], [12345678, '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0', '1,23,45,678'], [0, '_($* #,##0_);_($* (#,##0);_($* "-"_)', ' $- '], [0.5, '# ?/?', '1/2'], [1234567, '0.0,,"M"', '1.2M'], [5551234, '000-0000', '555-1234'], [46023, 'dddd d mmmm', 'Thursday 1 January'], ['x', '0;-0;0;"<"@">"', '<x>'], [0.0004, '0.00%', '0.04%'], [1e21, '0', '1000000000000000000000']]
  for (const [v, code, want] of shows) expect.soft(format(v, code).text, code).toBe(want)
  expect(format(-1, '0;[Red]-0').color).toBe('#ff0000')
  expect(literal('#N/A').error).toBe('#N/A')
})

test('A chain of 50,000 formulas in reverse order works out, and an edit recalculates only what depends on it', () => {
  const book = newBook()
  const s = book.sheets[0]
  for (let i = 0; i < 50_000; i++) { s.cells[key(i, 0)] = { v: i === 49_999 ? '1' : `=A${i + 2}+1` }; s.cells[key(i, 1)] = { v: String(i) } }
  s.cells['0,2'] = { v: '=SUM(B:B)' }
  const calc = new Calc(book)
  expect(calc.value('Sheet1', 0, 0)).toBe(50_000)
  expect(calc.value('Sheet1', 0, 2)).toBe(1_249_975_000)
  s.cells['5,1'] = { v: '105' }
  const stale = calc.touch('Sheet1', ['5,1'])
  expect([...stale].sort()).toEqual(['Sheet1!0,2', 'Sheet1!5,1'])
  expect(calc.value('Sheet1', 0, 2)).toBe(1_249_975_100)
  s.cells['49999,0'] = { v: '=A1' }
  calc.touch('Sheet1', ['49999,0'])
  expect(calc.value('Sheet1', 0, 0).error).toBe('#CIRCULAR!')
})

test('Subtotals leave out filtered rows and other subtotals', () => {
  const book = newBook()
  const s = book.sheets[0]
  ;[['Region', 'Qty'], ['North', '1'], ['South', '10'], ['North', '100'], ['', '=SUBTOTAL(9,B2:B4)'], ['', '=SUBTOTAL(9,B2:B5)'], ['', '=SUM(B2:B4)']].forEach((row, r) => row.forEach((v, c) => { if (v) s.cells[key(r, c)] = { v } }))
  s.filter = { r: 0, r2: 3, c1: 0, c2: 1, hide: { 0: ['South'] } }
  const calc = new Calc(book)
  expect([4, 5, 6].map(r => calc.value('Sheet1', r, 1))).toEqual([101, 101, 111])
})

test('Sheets: inserting and deleting rows and columns moves sparklines, rules, lists, charts, filters and merges', async () => {
  const B = await import('./office-book.js')
  const book = { sheets: [B.newSheet('S')] }
  const s = book.sheets[0]
  Object.assign(s, {
    sparks: [{ cell: 'F2', range: 'A2:E2', type: 'line' }, { cell: 'F5', range: 'A5:E5', type: 'column' }],
    cond: [{ range: 'B2:B9', op: '>', a: '1' }, { range: 'A5:E5', op: '<', a: '0' }],
    valid: [{ range: 'C3:C9', list: ['a', 'b'] }],
    charts: [{ id: 'c', type: 'bar', range: 'A1:B9', at: { r: 10, c: 1 } }],
    filter: { r: 3, c1: 0, c2: 4, hide: { 2: ['x'] } },
    merges: [{ r1: 6, r2: 7, c1: 0, c2: 1 }]
  })
  B.shiftAxis(book, s, 'row', 1, 2) // two rows above row 2
  expect(s.sparks).toEqual([{ cell: 'F4', range: 'A4:E4', type: 'line' }, { cell: 'F7', range: 'A7:E7', type: 'column' }])
  expect(s.cond.map(c => c.range)).toEqual(['B4:B11', 'A7:E7'])
  expect(s.valid[0].range).toBe('C5:C11')
  expect(s.charts[0]).toMatchObject({ range: 'A1:B11', at: { r: 12, c: 1 } })
  expect(s.filter.r).toBe(5)
  expect(s.merges[0]).toEqual({ r1: 8, r2: 9, c1: 0, c2: 1 })
  // Deleting row 7 removes its sparkline and the rule that lived only there; the other ranges shrink.
  B.shiftAxis(book, s, 'row', 6, -1)
  expect(s.sparks).toEqual([{ cell: 'F4', range: 'A4:E4', type: 'line' }])
  expect(s.cond.map(c => c.range)).toEqual(['B4:B10'])
  // Columns: a column inserted at B stretches the data ranges and moves the cells, filter hides follow their column.
  B.shiftAxis(book, s, 'col', 1, 1)
  expect(s.sparks).toEqual([{ cell: 'G4', range: 'A4:F4', type: 'line' }])
  expect(s.filter).toMatchObject({ c1: 0, c2: 5, hide: { 3: ['x'] } })
  expect(s.charts[0].at).toEqual({ r: 11, c: 2 })
  // Deleting the sparkline's whole data range deletes the sparkline.
  B.shiftAxis(book, s, 'col', 0, -6)
  expect(s.sparks).toEqual([])
  expect(s.filter).toBe(null)
})
