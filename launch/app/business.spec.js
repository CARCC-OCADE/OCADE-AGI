// Business: OCADE Office (Sheets, Docs, Slides) and the audit desk and PDF tools, against the stubbed backend.
// Exported .xlsx/.docx/.pptx files are opened with openpyxl, python-docx and python-pptx to prove they are real.
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mockBackend } from './mock.js'

const errors = page => { const list = []; page.on('pageerror', e => list.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon|WebSocket|realtime\/v1\/websocket/.test(m.text())) list.push(m.text()) }); return list }
const wide = ({ viewport }) => viewport.width > 900
const openOffice = async page => { await page.goto('/app#/business'); await expect(page.locator('.office-home')).toBeVisible() }
const bytesOf = async download => { const s = await download.createReadStream(); const parts = []; for await (const d of s) parts.push(d); return Buffer.concat(parts) }
/** Saves a download and runs a Python check on it (the libraries Office users' tools are built on). */
const python = async (download, ext, code) => {
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const file = join(dir, 'f.' + ext)
  writeFileSync(file, await bytesOf(download))
  return execFileSync('python3', ['-X', 'utf8', '-I', '-c', code, file], { encoding: 'utf8' }).trim()
}
// Spreadsheet helpers: go to a cell through the name box, type, read the active cell through the live region.
const go = async (page, a) => { await page.getByLabel('Name box').fill(a); await page.getByLabel('Name box').press('Enter'); await expect(page.locator('.sh .visually-hidden')).toHaveText(new RegExp(`^${a}( |$)`)); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))) }
const typeIn = async (page, a, text) => { await go(page, a); await page.keyboard.type(text); await page.keyboard.press('Enter') }
const shown = async (page, a) => { await go(page, a); return (await page.locator('.sh .visually-hidden').textContent()).replace(/^\S+\s?/, '') }
const newSheet = async page => { await openOffice(page); await page.locator('.office-template.k-sheet').first().click(); await expect(page.locator('.sh-grid')).toBeVisible() }
const tab = async (page, name) => page.locator('.rb-tabs').getByRole('tab', { name, exact: true }).click()
const rb = (page, name) => page.locator('.rb-body').getByRole('button', { name, exact: true })

test('Sheets: formulas recalculate, cross-sheet references, Excel errors, undo and redo', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await newSheet(page)
  await typeIn(page, 'A1', '10')
  await typeIn(page, 'A2', '32')
  await typeIn(page, 'A3', '=SUM(A1:A2)')
  expect(await shown(page, 'A3')).toBe('42')
  await typeIn(page, 'A1', '100')
  expect(await shown(page, 'A3')).toBe('132') // dependants recalculate
  await typeIn(page, 'B1', '=A1/0')
  expect(await shown(page, 'B1')).toBe('#DIV/0!')
  await typeIn(page, 'B2', '=NOSUCH(1)')
  expect(await shown(page, 'B2')).toBe('#NAME?')
  await typeIn(page, 'B3', '=B3+1')
  expect(await shown(page, 'B3')).toBe('#CIRCULAR!')
  await typeIn(page, 'C1', '=IFERROR(VLOOKUP("x",A1:A3,1,FALSE),"none")')
  expect(await shown(page, 'C1')).toBe('none')
  await typeIn(page, 'C2', '=ROUND(PMT(0.01,12,1000),2)')
  expect(await shown(page, 'C2')).toBe('-88.85')
  // A second sheet reads the first by name; renaming the first rewrites the reference.
  await page.getByRole('button', { name: 'Add sheet' }).click()
  await expect(page.getByRole('tab', { name: 'Sheet2' })).toHaveAttribute('aria-selected', 'true')
  await typeIn(page, 'A1', '=Sheet1!A3*2')
  expect(await shown(page, 'A1')).toBe('264')
  await page.getByRole('tab', { name: 'Sheet1' }).dblclick()
  await page.locator('#ask-dialog input').fill('Data')
  await page.locator('#ask-ok').click()
  await page.getByRole('tab', { name: 'Sheet2' }).click()
  await go(page, 'A1')
  await expect(page.getByLabel('Formula bar')).toHaveValue('=Data!A3*2')
  await page.locator('.sh-tabs').getByRole('tab', { name: 'Data' }).click()
  // Undo and redo.
  await typeIn(page, 'D1', 'temp')
  await go(page, 'D1')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await shown(page, 'D1')).toBe('')
  await page.keyboard.press('ControlOrMeta+y')
  expect(await shown(page, 'D1')).toBe('temp')
  // Function suggestions while typing.
  await go(page, 'E1')
  await page.keyboard.type('=XLO')
  await expect(page.locator('.sh-suggest')).toContainText('XLOOKUP')
  await page.keyboard.press('Escape')
  expect(errs).toEqual([])
})

test('Sheets: fill handle continues series, insert rows keeps formulas right, sort and filter', async ({ page }, info) => {
  test.skip(!wide(info.project.use), 'drag gestures are checked on desktop')
  await mockBackend(page)
  await newSheet(page)
  await typeIn(page, 'A1', 'Item')
  await typeIn(page, 'B1', 'Amount')
  await typeIn(page, 'A2', 'Mon')
  await typeIn(page, 'B2', '5')
  await typeIn(page, 'B3', '7')
  // Drag the fill handle from A2 down to A5: Mon, Tue, Wed, Thu.
  await go(page, 'A2')
  const handle = page.locator('.sh-fill')
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + 4, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(box.x + 4, box.y + 4 + 24 * 3 - 12, { steps: 6 })
  await page.mouse.up()
  expect(await shown(page, 'A5')).toBe('Thu')
  // B2:B3 (5, 7) fills 9, 11.
  await go(page, 'B2')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(page.getByLabel('Name box')).toHaveValue('B2:B3')
  const h2 = await page.locator('.sh-fill').boundingBox()
  await page.mouse.move(h2.x + 4, h2.y + 4)
  await page.mouse.down()
  await page.mouse.move(h2.x + 4, h2.y + 4 + 24 * 2 - 12, { steps: 6 })
  await page.mouse.up()
  expect(await shown(page, 'B5')).toBe('11')
  await typeIn(page, 'D1', '=SUM(B2:B5)')
  expect(await shown(page, 'D1')).toBe('32')
  // Inserting a row above row 3 stretches the SUM range.
  await go(page, 'A3')
  await tab(page, 'Home')
  await rb(page, 'Insert rows above').click()
  await go(page, 'D1')
  await expect(page.getByLabel('Formula bar')).toHaveValue('=SUM(B2:B6)')
  await typeIn(page, 'A3', 'Extra')
  await typeIn(page, 'B3', '1')
  expect(await shown(page, 'D1')).toBe('33')
  // Sort by Amount, largest first; the header stays on top.
  await go(page, 'B2')
  await rb(page, 'Sort Z to A').click()
  expect(await shown(page, 'B2')).toBe('11')
  expect(await shown(page, 'A1')).toBe('Item')
  // Filter: hide "Mon".
  await go(page, 'A1')
  await page.keyboard.press('ControlOrMeta+Shift+L')
  await page.getByRole('button', { name: 'Filter A' }).click()
  await page.locator('.sh-filter-list label', { hasText: 'Mon' }).locator('input').uncheck()
  await page.getByRole('button', { name: 'Apply filter' }).click()
  await expect(page.locator('.sh-cell', { hasText: /^Mon$/ })).toHaveCount(0)
  await expect(page.locator('.sh-cell', { hasText: /^Tue$/ })).toHaveCount(1)
})

test('Sheets: copy and paste shift formulas, formats, charts, summary table, find and replace', async ({ page }) => {
  await mockBackend(page)
  await newSheet(page)
  for (const [a, v] of [['A1', 'Region'], ['B1', 'Sales'], ['A2', 'North'], ['B2', '100'], ['A3', 'South'], ['B3', '250'], ['A4', 'North'], ['B4', '50'], ['C2', '=B2*2']]) await typeIn(page, a, v)
  await go(page, 'C2')
  await page.keyboard.press('ControlOrMeta+c')
  await go(page, 'C3')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByLabel('Formula bar')).toHaveValue('=B3*2')
  expect(await shown(page, 'C3')).toBe('500')
  // Currency format from the ribbon.
  await go(page, 'B2')
  await rb(page, 'Currency').click()
  expect(await shown(page, 'B2')).toBe('$100.00')
  // A chart from the data.
  await go(page, 'A1')
  await tab(page, 'Insert')
  await rb(page, 'Insert pie chart').click()
  await expect(page.locator('.sh-chart svg')).toBeVisible()
  await expect(page.locator('.sh-chart svg path')).toHaveCount(3)
  // A live summary table (SUMIF) on a new sheet.
  await go(page, 'A2')
  await rb(page, 'Summary (pivot) table').click()
  await page.getByLabel('Group by').selectOption({ label: 'Region' })
  await page.getByLabel('Values', { exact: true }).selectOption({ label: 'Sales' })
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  expect(await shown(page, 'B2')).toBe('150')
  expect(await shown(page, 'B4')).toBe('400')
  // Find and replace on the data sheet.
  await page.getByRole('tab', { name: 'Sheet1' }).click()
  await go(page, 'A1')
  await page.keyboard.press('ControlOrMeta+h')
  await page.getByLabel('Find what').fill('North')
  await page.getByLabel('Replace with').fill('Nord')
  await page.getByRole('button', { name: 'Replace all' }).click()
  await expect(page.locator('dialog[open]')).toContainText('Replaced in 2 cell(s)')
  await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
  expect(await shown(page, 'A4')).toBe('Nord')
})

test('Sheets: .xlsx export opens in openpyxl with formulas and values, and imports back; CSV too', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Invoice' }).click()
  await expect(page.locator('.sh-grid')).toBeVisible()
  expect(await shown(page, 'D12')).toBe('₹69,620.00')
  await tab(page, 'Data')
  const dl = page.waitForEvent('download')
  await rb(page, 'Download as Excel workbook').click()
  const file = await dl
  expect(file.suggestedFilename()).toBe('Invoice.xlsx')
  const out = await python(file, 'xlsx', `import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb.active
v = openpyxl.load_workbook(sys.argv[1], data_only=True).active
print(ws.title, ws['D12'].value, v['D12'].value, ws['A1'].font.b, ws['D6'].number_format)`)
  expect(out).toBe('Invoice =D10+D11 69620 True "₹"#,##0.00')
  const csv = page.waitForEvent('download')
  await rb(page, 'Download this sheet as CSV').click()
  expect((await bytesOf(await csv)).toString()).toContain('Design work,10,1500,"₹15,000.00"')
  // Import the workbook again into a new sheet.
  await page.locator('input[aria-label="Import into this workbook"]').setInputFiles({ name: 'again.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await bytesOf(file) })
  await expect(page.getByRole('tab', { name: 'Invoice 2' })).toHaveAttribute('aria-selected', 'true')
  expect(await shown(page, 'D12')).toBe('₹69,620.00')
})

test('Sheets: a real Excel file with shared (filled-down) formulas, number formats and frozen panes opens', async ({ page }) => {
  await mockBackend(page)
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'shared.xlsx')
  execFileSync('python3', ['-X', 'utf8', '-I', '-c', `import sys, openpyxl, zipfile, re, shutil
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Prices'
for r, v in enumerate([10, 20, 30], 1): ws.cell(r, 1, v); ws.cell(r, 2, f'=A{r}*2')
ws['C1'] = 0.25; ws['C1'].number_format = '0%'; ws.freeze_panes = 'A2'; ws['A1'].font = openpyxl.styles.Font(bold=True)
tmp = sys.argv[1] + '.tmp'; wb.save(tmp)
zin = zipfile.ZipFile(tmp); zout = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
for item in zin.infolist():
    data = zin.read(item.filename)
    if item.filename == 'xl/worksheets/sheet1.xml':
        x = data.decode()
        x = x.replace('<f>A1*2</f>', '<f t="shared" ref="B1:B3" si="0">A1*2</f>').replace('<f>A2*2</f>', '<f t="shared" si="0"/>').replace('<f>A3*2</f>', '<f t="shared" si="0"/>')
        data = x.encode()
    zout.writestr(item, data)
zout.close()`, path])
  await openOffice(page)
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles(path)
  await expect(page.locator('.sh-grid')).toBeVisible()
  await go(page, 'B3')
  await expect(page.getByLabel('Formula bar')).toHaveValue('=A3*2')
  expect(await shown(page, 'B3')).toBe('60')
  expect(await shown(page, 'C1')).toBe('25%')
  await expect(page.locator('.sh-pane.fs')).toHaveCSS('height', '24px') // the frozen first row
})

test('Sheets: charts, conditional formats, notes, filters, sparklines and protection survive .xlsx both ways', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Monthly budget' }).click()
  await expect(page.locator('.sh-chart svg')).toBeVisible()
  // A note and a sparkline, then protect the sheet.
  await go(page, 'A2')
  await tab(page, 'Review')
  await rb(page, 'New note').click()
  await page.locator('#ask-dialog input').fill('Includes maintenance')
  await page.locator('#ask-ok').click()
  await page.getByLabel('Name box').fill('B2:C7')
  await page.getByLabel('Name box').press('Enter')
  await tab(page, 'Insert')
  await rb(page, 'Column sparkline').click()
  await page.getByLabel('Location cell').fill('F2')
  await page.getByRole('button', { name: 'Insert', exact: true }).click()
  await go(page, 'F2')
  await expect(page.locator('.sh-spark')).toHaveCount(6)
  await tab(page, 'Review')
  await rb(page, 'Protect sheet').click()
  await go(page, 'A3')
  await page.keyboard.type('x')
  await expect(page.locator('.sh-editor')).toHaveCount(0) // protected: no editing
  await tab(page, 'Data')
  const dl = page.waitForEvent('download')
  await rb(page, 'Download as Excel workbook').click()
  const file = await dl
  const out = await python(file, 'xlsx', `import sys, openpyxl, zipfile
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb['Budget']
z = zipfile.ZipFile(sys.argv[1])
cf = [r.operator for rng in ws.conditional_formatting for r in rng.rules]
print(len(ws._charts), type(ws._charts[0]).__name__, cf, ws['A2'].comment.text, ws.protection.sheet, ws.freeze_panes, 'sparklineGroup' in z.read('xl/worksheets/sheet1.xml').decode())`)
  expect(out).toBe("1 BarChart ['lessThan'] Includes maintenance True A2 True")
  // Back into OCADE: chart, rule, note, sparklines and protection come back.
  await page.getByRole('button', { name: '← Office' }).click()
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles({ name: 'budget-back.xlsx', mimeType: 'application/octet-stream', buffer: await bytesOf(file) })
  await expect(page.locator('.sh-chart svg')).toBeVisible()
  await expect(page.locator('.sh-cell.noted')).toHaveCount(1)
  await go(page, 'F2')
  await expect(page.locator('.sh-spark')).toHaveCount(6)
  await tab(page, 'Review')
  await expect(rb(page, 'Unprotect sheet')).toBeVisible()
})

test('Sheets: filters write an Excel AutoFilter; cross-tab PivotTable, goal seek and data tables', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Sales tracker' }).click()
  await page.getByRole('button', { name: 'Filter B' }).click()
  await page.locator('.sh-filter-list label', { hasText: 'North' }).locator('input').uncheck()
  await page.getByRole('button', { name: 'Apply filter' }).click()
  await tab(page, 'Data')
  const dl = page.waitForEvent('download')
  await rb(page, 'Download as Excel workbook').click()
  const out = await python(await dl, 'xlsx', `import sys, openpyxl
ws = openpyxl.load_workbook(sys.argv[1]).active
hidden = sum(1 for r, d in ws.row_dimensions.items() if d.hidden)
print(ws.auto_filter.ref, hidden, sorted(ws.auto_filter.filterColumn[0].filters.filter))`)
  expect(out).toBe("A1:F25 6 ['East', 'South', 'West']")
  // A cross-tab: Region down, Product across, sum of Units.
  await go(page, 'A2')
  await rb(page, 'Summary table').click()
  await page.getByLabel('Group by').selectOption({ label: 'Region' })
  await page.getByLabel('Columns', { exact: true }).selectOption({ label: 'Product' })
  await page.getByLabel('Values', { exact: true }).selectOption({ label: 'Units' })
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.sh-tabs').getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  expect(await shown(page, 'B1')).toBe('Basic')
  expect(await shown(page, 'E1')).toBe('Grand total')
  const total = await shown(page, 'E6')
  expect(Number(total)).toBeGreaterThan(100)
  // Goal seek and a one-variable data table on a fresh sheet.
  await page.getByRole('button', { name: 'Add sheet' }).click()
  await typeIn(page, 'A1', '5')
  await typeIn(page, 'B1', '=A1*A1+2')
  await tab(page, 'Data')
  await rb(page, 'Goal seek').click()
  await page.getByLabel('Set cell').fill('B1')
  await page.getByLabel('To value').fill('51')
  await page.getByLabel('By changing cell').fill('A1')
  await page.getByRole('button', { name: 'Find' }).click()
  expect(await shown(page, 'A1')).toBe('7')
  await typeIn(page, 'D1', '=A1*10')
  await typeIn(page, 'C2', '1')
  await typeIn(page, 'C3', '2')
  await page.getByLabel('Name box').fill('C1:D3')
  await page.getByLabel('Name box').press('Enter')
  await rb(page, 'What-if data table').click()
  await page.getByLabel('Column input cell').fill('A1')
  await page.getByRole('button', { name: 'Fill table' }).click()
  expect(await shown(page, 'D2')).toBe('10')
  expect(await shown(page, 'D3')).toBe('20')
  expect(await shown(page, 'A1')).toBe('7')
})

test('Sheets: AI writes a formula into the active cell', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/functions/v1/ocade-app/chat', route => route.fulfill({ json: { text: '=SUM(A1:A2)' } }))
  await newSheet(page)
  await typeIn(page, 'A1', '4')
  await typeIn(page, 'A2', '6')
  await go(page, 'A3')
  await tab(page, 'AI')
  await rb(page, 'Write a formula').click()
  await page.locator('#ask-dialog input').fill('add the two numbers above')
  await page.locator('#ask-ok').click()
  await expect(page.getByLabel('Formula bar')).toHaveValue('=SUM(A1:A2)')
  expect(await shown(page, 'A3')).toBe('10')
})

test('Docs: formatting, tables, tracked changes with accept, comments, and a .docx Word opens', async ({ page }, info) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await body.click()
  await page.keyboard.type('Quarterly plan')
  await page.keyboard.press('ControlOrMeta+Alt+1')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+Alt+0')
  await page.keyboard.type('We grow ')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type('fast')
  await page.keyboard.press('ControlOrMeta+b')
  await expect(body.locator('h1')).toHaveText('Quarterly plan')
  await expect(body.locator('b, strong, span[style*="bold"]').first()).toHaveText('fast')
  if (wide(info.project.use)) await expect(page.getByRole('navigation', { name: 'Outline' })).toContainText('Quarterly plan')
  // A table from the Insert tab.
  await page.keyboard.press('End')
  await tab(page, 'Insert')
  await rb(page, 'Table').click()
  await page.locator('#ask-dialog input').fill('2x2')
  await page.locator('#ask-ok').click()
  await expect(body.locator('table tr')).toHaveCount(2)
  // Track changes: typing becomes an insertion, Backspace a deletion; accept all keeps the new text only.
  await tab(page, 'Review')
  await rb(page, 'Suggesting mode: edits are tracked (Ctrl+Shift+E)').click()
  await body.locator('h1').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 2027')
  await expect(body.locator('ins[data-change]')).toHaveText(' 2027')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Backspace')
  await expect(body.locator('del[data-change]')).toHaveText('Q')
  await expect(page.locator('.doc-side')).toContainText('Changes (2)')
  // Export with tracked changes: Word sees real revisions.
  await tab(page, 'File')
  const dl1 = page.waitForEvent('download')
  await rb(page, 'Word (.docx)').click()
  const tracked = await python(await dl1, 'docx', `import sys, zipfile
x = zipfile.ZipFile(sys.argv[1]).read('word/document.xml').decode()
print('<w:ins ' in x, '<w:del ' in x, '<w:delText' in x)`)
  expect(tracked).toBe('True True True')
  await tab(page, 'Review')
  await rb(page, 'Accept all').click()
  await expect(body.locator('h1')).toHaveText('uarterly plan 2027')
  // A comment on selected text.
  await body.locator('p', { hasText: 'We grow' }).click({ clickCount: 3 })
  await rb(page, 'New comment (Ctrl+Alt+M)').click()
  await page.locator('#ask-dialog input').fill('Add numbers')
  await page.locator('#ask-ok').click()
  await expect(page.locator('.doc-side')).toContainText('Add numbers')
  await expect(body.locator('.cmt')).toHaveCount(1)
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'Word (.docx)').click()
  const out = await python(await dl, 'docx', `import sys, docx, zipfile
d = docx.Document(sys.argv[1])
print([p.style.name for p in d.paragraphs][0], '|', d.paragraphs[0].text, '|', len(d.tables), '|', 'Add numbers' in zipfile.ZipFile(sys.argv[1]).read('word/comments.xml').decode())`)
  expect(out).toBe('Heading 1 | uarterly plan 2027 | 1 | True')
  const md = page.waitForEvent('download')
  await rb(page, 'Markdown').click()
  expect((await bytesOf(await md)).toString()).toContain('# uarterly plan 2027')
  expect(errs).toEqual([])
})

test('Docs: real pages with size, orientation, margins, live page numbers, columns and an optional watermark', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await body.click()
  for (let i = 0; i < 70; i++) { await page.keyboard.type(`Paragraph ${i + 1} of a long report that fills pages.`); await page.keyboard.press('Enter') }
  await expect.poll(() => page.locator('.doc-sheet').count()).toBeGreaterThan(1)
  // Every block sits inside a page's text area: none crosses a page edge.
  const crossing = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.doc-sheet')].map(s => s.getBoundingClientRect())
    return [...document.querySelectorAll('.doc-body > p')].filter(p => { const r = p.getBoundingClientRect(); return !sheets.some(s => r.top >= s.top - 1 && r.bottom <= s.bottom + 1) }).length
  })
  expect(crossing).toBe(0)
  await tab(page, 'Layout')
  await rb(page, 'Page X of Y in the footer').click()
  const pages = await page.locator('.doc-sheet').count()
  await expect(page.locator('.doc-footer')).toHaveText(`Page 1 of ${pages}`)
  await expect(page.locator('.doc-sheet').nth(1).locator('.doc-hf').last()).toHaveText(`Page 2 of ${pages}`)
  await page.locator('.rb-body').getByLabel('Size').selectOption('Letter')
  await page.locator('.rb-body').getByLabel('Orientation').selectOption('landscape')
  await page.locator('.rb-body').getByLabel('Margins').selectOption('narrow')
  await expect.poll(() => page.locator('.doc-sheet').count()).toBeGreaterThan(pages) // landscape: shorter pages, more of them
  await rb(page, 'Watermark (off by default)').click()
  await page.locator('#ask-ok').click()
  await expect(page.locator('.doc-watermark').first()).toHaveText('DRAFT')
  // Two columns for the first paragraphs.
  await body.locator('p').nth(1).click()
  await page.keyboard.down('Shift'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown'); await page.keyboard.up('Shift')
  await page.locator('.rb-body').getByLabel('Columns').selectOption('2')
  await expect(body.locator('.columns-2')).toHaveCount(1)
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'Word (.docx)').click()
  const out = await python(await dl, 'docx', `import sys, docx, zipfile
d = docx.Document(sys.argv[1]); s = d.sections[-1]
z = zipfile.ZipFile(sys.argv[1]); foot = z.read('word/footer1.xml').decode(); head = z.read('word/header1.xml').decode(); body = z.read('word/document.xml').decode()
print(str(s.orientation).split('.')[-1].split(' ')[0], round(s.page_width.mm), round(s.left_margin.mm, 1), 'PAGE' in foot and 'NUMPAGES' in foot, 'string="DRAFT"' in head, len(d.sections), '<w:cols w:num="2"' in body)`)
  expect(out).toBe('LANDSCAPE 279 12.7 True True 3 True')
  expect(errs).toEqual([])
})

test('Docs: mail merge from a Sheets workbook; citations and a bibliography', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,City\nAsha,Pune\nRavi,Delhi\n') })
  await expect(page.locator('.sh-grid')).toBeVisible()
  await page.getByRole('button', { name: '← Office' }).click()
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await body.click()
  await page.keyboard.type('Dear ')
  await tab(page, 'Mailings')
  await rb(page, 'Use a Sheets workbook as the recipient list').click()
  await page.getByRole('menuitem', { name: 'people' }).click()
  await rb(page, 'Insert merge field').click()
  await page.getByRole('menuitem', { name: 'Name' }).click()
  await expect(body.locator('.merge')).toHaveText('«Name»')
  await rb(page, 'Preview results').click()
  await expect(body.locator('.merge')).toHaveText('Asha')
  await rb(page, 'Next record').click()
  await expect(body.locator('.merge')).toHaveText('Ravi')
  await rb(page, 'Make one document with a page per recipient').click()
  await expect(page.getByLabel('File name')).toHaveValue(/merged$/)
  await expect(body).toContainText('Dear Asha')
  await expect(body).toContainText('Dear Ravi')
  await expect(body.locator('.page-break')).toHaveCount(1)
  await expect.poll(() => page.locator('.doc-sheet').count()).toBe(2)
  // Citations in APA, then a bibliography.
  await body.locator('p').last().click()
  await page.keyboard.press('End')
  await tab(page, 'References')
  await rb(page, 'Insert citation').click()
  await page.getByLabel('Source author').fill('Rao, Asha')
  await page.getByLabel('Source title').fill('Solar Schools')
  await page.getByLabel('Source year').fill('2025')
  await page.getByRole('button', { name: 'Save source' }).click()
  await expect(body.locator('.cite')).toHaveText('(Rao, 2025)')
  await rb(page, 'Insert or update the bibliography').click()
  await expect(body.locator('section.bibliography')).toContainText('Rao, Asha. (2025). Solar Schools.')
  await page.locator('.rb-body').getByLabel('Style').selectOption('mla')
  await expect(body.locator('.cite')).toHaveText('(Rao)')
  await expect(body.locator('section.bibliography h2')).toHaveText('Works Cited')
})

test('Docs: pasted HTML is sanitised; a .docx opens; AI rewrites the selection', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/functions/v1/ocade-app/chat', route => route.fulfill({ json: { text: 'A **clearer** sentence.' } }))
  await openOffice(page)
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await body.click()
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/html', '<p onclick="alert(1)">Safe <img src=x onerror="window.pwned=1"><script>window.pwned=2</script><a href="javascript:alert(1)">link</a></p>')
    // Firefox empties the data of a made-up paste, so it is put back.
    document.querySelector('.doc-body').dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: dt }))
  })
  await expect(body).toContainText('Safe')
  expect(await page.evaluate(() => [window.pwned, document.querySelector('.doc-body').innerHTML.includes('onclick'), document.querySelector('.doc-body').innerHTML.includes('javascript:')])).toEqual([undefined, false, false])
  // Open a .docx made by python-docx.
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'in.docx')
  execFileSync('python3', ['-X', 'utf8', '-I', '-c', `import sys, docx
d = docx.Document(); d.add_heading('Imported title', 1); p = d.add_paragraph('Plain and '); p.add_run('bold').bold = True; d.add_paragraph('One', style='List Bullet'); t = d.add_table(rows=1, cols=2); t.cell(0,0).text='a'; t.cell(0,1).text='b'; d.save(sys.argv[1])`, path])
  await page.getByRole('button', { name: '← Office' }).click()
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles(path)
  await expect(body.locator('h1')).toHaveText('Imported title')
  await expect(body.locator('strong')).toHaveText('bold')
  await expect(body.locator('ul li')).toHaveText('One')
  await expect(body.locator('table td').first()).toHaveText('a')
  // AI rewrite of a selection.
  await body.locator('p', { hasText: 'Plain and' }).click({ clickCount: 3 })
  await tab(page, 'AI')
  await rb(page, 'Rewrite').click()
  await expect(body).toContainText('A clearer sentence.')
})

test('Slides: build a slide, move and theme it, present, and a .pptx PowerPoint opens', async ({ page }, info) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-deck').first().click()
  await expect(page.locator('.sl-stage')).toBeVisible()
  await expect(page.locator('.sl-thumb')).toHaveCount(1)
  // A new content slide; edit its title.
  await page.getByLabel('New slide').first().selectOption('content')
  await expect(page.locator('.sl-thumb')).toHaveCount(2)
  const title = page.locator('.sl-stage .sl-text').first()
  await title.dblclick()
  await page.keyboard.type('Revenue plan')
  await page.locator('.sl-notes').click()
  await page.getByLabel('Speaker notes', { exact: true }).fill('Talk about growth')
  await expect(page.locator('.sl-stage .sl-text').first()).toHaveText('Revenue plan')
  // A shape, moved with the mouse (desktop) or the keyboard.
  await tab(page, 'Insert')
  await page.locator('.rb-body').getByLabel('Shape').selectOption('star')
  const star = page.locator('.sl-stage .sl-shape').last()
  await expect(star).toBeVisible()
  const before = await star.boundingBox()
  if (wide(info.project.use)) {
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 2 + 80, before.y + before.height / 2 + 10, { steps: 8 })
    await page.mouse.up()
  } else { await page.locator('.sl-stage').focus(); for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowRight') }
  expect((await page.locator('.sl-stage .sl-shape').last().boundingBox()).x).toBeGreaterThan(before.x + 20)
  // Theme and transition.
  await tab(page, 'Design')
  await page.getByRole('button', { name: 'Theme Dark' }).click()
  await expect(page.locator('.sl-stage .sl-slide')).toHaveCSS('background-color', 'rgb(15, 23, 42)')
  await tab(page, 'Transitions')
  await page.locator('.rb-body').getByRole('button', { name: 'Fade', exact: true }).click()
  // Present: next, previous, end.
  await tab(page, 'Slide Show')
  await rb(page, 'From beginning (F5)').click()
  await expect(page.getByRole('dialog', { name: 'Slide show' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.sl-show .sl-frame.t-fade')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.sl-show')).toHaveCount(0)
  await rb(page, 'Presenter view').click()
  await expect(page.locator('.sl-presenter')).toContainText('Talk about growth')
  await page.getByRole('button', { name: 'End show' }).click()
  // Export: python-pptx reads the slides, text and notes.
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'PowerPoint (.pptx)').click()
  const out = await python(await dl, 'pptx', `import sys, pptx
p = pptx.Presentation(sys.argv[1])
s = p.slides[1]
texts = [sh.text_frame.text for sh in s.shapes if sh.has_text_frame and sh.text_frame.text]
print(len(p.slides), texts[0], s.notes_slide.notes_text_frame.text if s.has_notes_slide else '-')`)
  expect(out).toBe('2 Revenue plan Talk about growth')
  expect(errs).toEqual([])
})

test('Slides: AI drafts a whole deck; a .pptx made by python-pptx opens', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/functions/v1/ocade-app/chat', route => route.fulfill({ json: { text: JSON.stringify({ title: 'Solar for schools', theme: 'forest', slides: [{ layout: 'title', title: 'Solar for schools', subtitle: 'A plan' }, { layout: 'content', title: 'Why', bullets: ['Lower bills', 'Teach science'], notes: 'Lead with savings' }, { layout: 'two', title: 'Costs', left: ['Panels'], right: ['Install'] }] }) } }))
  await openOffice(page)
  await page.locator('.office-template.k-deck').first().click()
  await tab(page, 'AI')
  await rb(page, 'Generate a whole presentation').click()
  await page.locator('#ask-dialog input').fill('Solar panels for schools, 3 slides')
  await page.locator('#ask-ok').click()
  await expect(page.locator('.sl-thumb')).toHaveCount(3)
  await page.locator('.sl-thumb').nth(1).click()
  await expect(page.locator('.sl-stage')).toContainText('Lower bills')
  await expect(page.getByLabel('Speaker notes', { exact: true })).toHaveValue('Lead with savings')
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'deck.pptx')
  execFileSync('python3', ['-X', 'utf8', '-I', '-c', `import sys, pptx
from pptx.util import Inches
p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Imported slide'; s.placeholders[1].text = 'Point one'; p.save(sys.argv[1])`, path])
  await tab(page, 'File')
  await page.locator('input[aria-label="Open presentation or pictures"]').setInputFiles(path)
  await expect(page.locator('.sl-thumb')).toHaveCount(4)
  await expect(page.locator('.sl-stage')).toContainText('Imported slide')
})

test('Slides: click animations, slide master, rehearsed timings, and a .pptx with theme and placeholders opens', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-deck').first().click()
  // An animated text box on a new slide.
  await page.getByLabel('New slide').first().selectOption('blank')
  await tab(page, 'Insert')
  await rb(page, 'Text box').click()
  await tab(page, 'Animations')
  await rb(page, 'Fade').click()
  await expect(page.locator('.sl-stage .sl-anim-badge')).toHaveText('1')
  // A footer on the master shows behind every slide.
  await tab(page, 'Design')
  await rb(page, 'Add a footer to the master').click()
  await expect(page.locator('.sl-stage .sl-master-obj')).toHaveCount(1)
  // The show reveals the animation on the first click, then moves on.
  await tab(page, 'Slide Show')
  await rb(page, 'From current slide (Shift+F5)').click()
  await expect(page.locator('.sl-show .sl-anim-hidden')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.sl-show .sl-anim-hidden')).toHaveCount(0)
  await expect(page.locator('.sl-show .anim-fade')).toHaveCount(1)
  await page.keyboard.press('Escape')
  // Rehearse: two slides, then the timings are saved and used.
  await rb(page, 'Rehearse timings: the time on each slide is recorded').click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.sl-show')).toHaveCount(0)
  await expect(rb(page, 'Advance slides automatically with the rehearsed timings')).toHaveText('Use timings: on')
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'PowerPoint (.pptx)').click()
  const out = await python(await dl, 'pptx', `import sys, pptx, zipfile
p = pptx.Presentation(sys.argv[1]); z = zipfile.ZipFile(sys.argv[1])
s2 = z.read('ppt/slides/slide2.xml').decode()
master = [sh.text_frame.text for sh in p.slide_master.shapes if sh.has_text_frame]
print(len(p.slides), 'presetID="10"' in s2 and '<p:spTgt spid=' in s2, 'advTm=' in z.read('ppt/slides/slide1.xml').decode(), master)`)
  expect(out).toBe("2 True True ['Presentation']")
  // A deck from python-pptx's default template: placeholders without positions take the layout's, colours the theme's.
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'theme.pptx')
  execFileSync('python3', ['-X', 'utf8', '-I', '-c', `import sys, pptx
p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[0]); s.shapes.title.text = 'Quarterly review'; s.placeholders[1].text = 'Team update'; p.save(sys.argv[1])`, path])
  await page.getByRole('button', { name: '← Office' }).click()
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles(path)
  await expect(page.locator('.sl-stage')).toContainText('Quarterly review')
  // The layout's centred title, not the top-left corner. Read in one go: the slide may still be redrawn as its fonts load.
  await expect.poll(() => page.locator('.sl-stage').evaluate(stage => {
    const title = [...stage.querySelectorAll('.sl-text')].find(t => t.textContent.includes('Quarterly review'))
    const s = stage.getBoundingClientRect()
    return title ? (title.getBoundingClientRect().y - s.y) / s.height : 0
  })).toBeGreaterThan(0.2)
  await tab(page, 'Design')
  await expect(page.getByRole('button', { name: 'Theme Imported' })).toHaveCSS('border-color', 'rgb(79, 129, 189)') // the default template's accent 1, 4F81BD
  expect(errs).toEqual([])
})

test('Office home: recent files persist, rename, duplicate, delete; a CSV opens as a workbook', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Meeting notes' }).click()
  await expect(page.locator('.doc-pages')).toBeVisible()
  await page.getByLabel('File name').fill('Standup')
  await page.getByLabel('File name').press('Enter')
  await expect.poll(() => page.evaluate(() => new Promise(r => { const q = indexedDB.open('ocade-office'); q.onsuccess = () => { const g = q.result.transaction('files').objectStore('files').getAll(); g.onsuccess = () => r(g.result.map(f => f.name)) } }))).toContain('Standup')
  await page.reload()
  await expect(page.getByLabel('File name')).toHaveValue('Standup') // reopened from the address
  await page.getByRole('button', { name: '← Office' }).click()
  await expect(page.locator('.office-recent')).toContainText('Standup')
  await page.getByRole('button', { name: 'Duplicate Standup' }).click()
  await expect(page.locator('.office-recent')).toContainText('Standup (copy)')
  await page.getByRole('button', { name: 'Delete Standup (copy)' }).click()
  await page.locator('#ask-ok').click()
  await expect(page.locator('.office-recent')).not.toContainText('Standup (copy)')
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Age\nAsha,31\nRavi,28\n') })
  await expect(page.locator('.sh-grid')).toBeVisible()
  await typeIn(page, 'B4', '=AVERAGE(B2:B3)')
  expect(await shown(page, 'B4')).toBe('29.5')
})

test('Business: the audit desk flags duplicates and a wrong total; PDF tools merge and sign on the device', async ({ page }) => {
  const backend = await mockBackend(page)
  await openOffice(page)
  await page.getByRole('tab', { name: 'Audit data' }).click()
  await page.getByLabel('Spreadsheet to audit').setInputFiles({ name: 'books.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Item,Amount\nRent,1000\nPaper,"1,200"\nPaper,"1,200"\nTotal,3000\n') })
  const findings = page.getByRole('list', { name: 'Findings' })
  await expect(findings).toContainText('Row 4 repeats row 3')
  await expect(findings).toContainText('the total row says 3000, but the rows above add up to 3400')
  await expect(page.locator('.biz-table .flag').first()).toBeVisible()
  await page.getByRole('button', { name: 'Review with AI' }).click()
  await expect.poll(() => backend.calls.chat.length).toBe(1)
  expect(backend.calls.chat[0].messages[0].text).toContain('chartered accountant')
  expect(backend.calls.chat[0].messages[0].text).toContain('Rent\t1000')
  await expect(page.getByRole('button', { name: 'Download Word' })).toBeVisible()

  const { PDFDocument } = await import('pdf-lib')
  const make = async n => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([300, 300]); return Buffer.from(await d.save()) }
  await page.getByRole('tab', { name: 'PDF tools' }).click()
  await page.getByLabel('PDF files or pictures').setInputFiles([{ name: 'a.pdf', mimeType: 'application/pdf', buffer: await make(2) }, { name: 'b.pdf', mimeType: 'application/pdf', buffer: await make(3) }])
  await expect(page.getByRole('list', { name: 'PDF files' })).toContainText('b.pdf · 3 pages')
  const merged = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Merge' }).click()
  expect((await PDFDocument.load(await bytesOf(await merged))).getPageCount()).toBe(5)
  await page.getByLabel('Signature name').fill('Asha Rao')
  const signed = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Sign the last page' }).click()
  expect((await signed).suggestedFilename()).toBe('a-signed.pdf')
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

test('Docs: a long paragraph splits between lines, a tall table between rows with its header repeated, a tall picture shrinks to the page', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await expect(body).toBeVisible()
  await page.evaluate(() => {
    const b = document.querySelector('.doc-body')
    const long = Array.from({ length: 260 }, (_, i) => `Sentence ${i + 1} of one very long paragraph.`).join(' ')
    const rows = Array.from({ length: 90 }, (_, i) => `<tr><td>Row ${i + 1}</td><td>${i * 3}</td></tr>`).join('')
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 4000 })
    c.getContext('2d').fillRect(0, 0, 40, 4000)
    b.innerHTML = `<p>${long}</p><table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table><p><img alt="tall" src="${c.toDataURL()}"></p>`
    b.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect.poll(() => page.locator('.doc-body p .pg-gap').count()).toBeGreaterThan(0)
  await page.evaluate(async () => { await document.querySelector('.doc-body img').decode(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))) }) // laid out again with the picture
  const r = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.doc-sheet')].map(s => s.getBoundingClientRect())
    const inside = rect => sheets.some(s => rect.top >= s.top - 1 && rect.bottom <= s.bottom + 1)
    const range = document.createRange()
    const lines = [...document.querySelector('.doc-body p').childNodes].filter(n => n.nodeType === 3).flatMap(n => { range.selectNodeContents(n); return [...range.getClientRects()] }).filter(x => x.height > 2)
    const rows = [...document.querySelectorAll('.doc-body tbody tr:not(.pg-gap)')]
    const img = document.querySelector('.doc-body img').getBoundingClientRect()
    return {
      pages: sheets.length,
      linesOut: lines.filter(x => !inside(x)).length,
      rowsOut: rows.filter(x => !inside(x.getBoundingClientRect())).length,
      headers: document.querySelectorAll('.doc-body tr.pg-gap th').length / 2,
      tablePages: new Set(rows.map(x => sheets.findIndex(s => x.getBoundingClientRect().top >= s.top - 1 && x.getBoundingClientRect().top < s.bottom))).size,
      imgFits: img.height <= sheets[0].height && inside(img)
    }
  })
  expect(r.pages).toBeGreaterThan(3)
  expect(r.linesOut).toBe(0)
  expect(r.rowsOut).toBe(0)
  expect(r.headers).toBe(r.tablePages - 1)
  expect(r.tablePages).toBeGreaterThan(1)
  expect(r.imgFits).toBe(true)
  // The layout spacers never reach a file: the Markdown has one header row and one copy of the paragraph.
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'Markdown').click()
  const md = (await bytesOf(await dl)).toString()
  expect(md.match(/Name/g)).toHaveLength(1)
  expect(md).toContain('Sentence 260 of one very long paragraph.')
  expect(md.match(/Row \d+/g)).toHaveLength(90)
  expect(errs).toEqual([])
})

test('Slides: .pptx gradient and picture backgrounds and fills, and entrance, emphasis, exit and motion animations with their starts, play and go back out', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'anim.pptx')
  // python-pptx makes the deck; the XML a PowerPoint user's file would have is put in by hand.
  execFileSync('python3', ['-X', 'utf8', '-I', '-c', `import sys, pptx, zipfile, shutil, base64
from pptx.util import Inches
from pptx.dml.color import RGBColor
p = pptx.Presentation(); p.slide_width = Inches(13.333); p.slide_height = Inches(7.5)
s = p.slides.add_slide(p.slide_layouts[6])
a = s.shapes.add_textbox(Inches(1), Inches(1), Inches(3), Inches(1)); a.text_frame.text = 'Alpha'
b = s.shapes.add_textbox(Inches(1), Inches(3), Inches(3), Inches(1)); b.text_frame.text = 'Beta'
c = s.shapes.add_shape(1, Inches(6), Inches(1), Inches(3), Inches(2)); c.fill.gradient(); c.fill.gradient_angle = 90
c.fill.gradient_stops[0].color.rgb = RGBColor(0xff, 0, 0); c.fill.gradient_stops[1].color.rgb = RGBColor(0, 0, 0xff)
p.save(sys.argv[1] + '.tmp')
z = zipfile.ZipFile(sys.argv[1] + '.tmp'); out = zipfile.ZipFile(sys.argv[1], 'w')
ida, idb, idc = a.shape_id, b.shape_id, c.shape_id
def eff(n, spid, cls, preset, node, inner):
    return f'<p:par><p:cTn id="{n}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="{n+1}" presetID="{preset}" presetClass="{cls}" presetSubtype="0" fill="hold" nodeType="{node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>{inner}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'
tg = lambda spid: f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl>'
fade = lambda spid, t: f'<p:animEffect transition="{t}" filter="fade"><p:cBhvr><p:cTn id="90{spid}" dur="700"/>{tg(spid)}</p:cBhvr></p:animEffect>'
click1 = eff(10, ida, 'entr', 10, 'clickEffect', fade(ida, 'in')) + eff(12, idb, 'entr', 10, 'withEffect', fade(idb, 'in'))
click2 = eff(20, ida, 'emph', 8, 'clickEffect', f'<p:animRot by="21600000"><p:cBhvr><p:cTn id="80" dur="1000"/>{tg(ida)}</p:cBhvr></p:animRot>') + eff(22, idb, 'path', 0, 'afterEffect', f'<p:animMotion origin="layout" path="M 0 0 L 0.25 0 E"><p:cBhvr><p:cTn id="81" dur="2000"/>{tg(idb)}</p:cBhvr></p:animMotion>')
click3 = eff(30, ida, 'exit', 10, 'clickEffect', fade(ida, 'out'))
seq = ''.join(f'<p:par><p:cTn id="{5+i}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>{g}</p:childTnLst></p:cTn></p:par>' for i, g in enumerate([click1, click2, click3]))
timing = f'<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{seq}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'
bg = '<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="1E40AF"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>'
for item in z.infolist():
    data = z.read(item.filename)
    if item.filename == 'ppt/slides/slide1.xml':
        x = data.decode().replace('<p:cSld>', '<p:cSld>' + bg, 1).replace('</p:sld>', timing + '</p:sld>')
        data = x.encode()
    out.writestr(item, data)
out.close()`, path])
  await openOffice(page)
  await page.locator('input[aria-label="Open a file from this device"]').setInputFiles(path)
  await expect(page.locator('.sl-stage')).toContainText('Alpha')
  const stage = page.locator('.sl-stage .sl-slide')
  expect(await stage.evaluate(n => n.style.background)).toMatch(/linear-gradient\((180deg, )?(rgb\(255, 255, 255\)|#ffffff) 0%, (rgb\(30, 64, 175\)|#1e40af) 100%\)/)
  await expect(page.locator('.sl-stage svg linearGradient stop')).toHaveCount(2)
  // Badges: Alpha first, Beta second in play order.
  await expect(page.locator('.sl-stage .sl-anim-badge')).toHaveText(['1', '2'])
  // The show: nothing yet; click 1 fades both in together; click 2 spins Alpha then moves Beta after it; click 3 fades Alpha out.
  await tab(page, 'Slide Show')
  await rb(page, 'From current slide (Shift+F5)').click()
  const show = page.locator('.sl-show')
  await expect(show.locator('.sl-anim-hidden')).toHaveCount(2)
  await page.keyboard.press('ArrowRight')
  await expect(show.locator('.sl-anim-hidden')).toHaveCount(0)
  await expect(show.locator('.anim-fade')).toHaveCount(2)
  await page.keyboard.press('ArrowRight')
  await expect(show.locator('.anim-emph-spin')).toHaveCount(1)
  const beta = show.locator('.anim-path')
  await expect(beta).toHaveCount(1)
  expect(await beta.evaluate(n => [n.style.translate, n.style.animationDelay, n.style.animationDuration])).toEqual(['240px', '1s', '2s'])
  await page.keyboard.press('ArrowRight')
  await expect(show.locator('.anim-out-fade')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(show).toHaveCount(0)
  // Back out to .pptx: every class and start survives, with the gradient background.
  await tab(page, 'File')
  const dl = page.waitForEvent('download')
  await rb(page, 'PowerPoint (.pptx)').click()
  const out = await python(await dl, 'pptx', `import sys, pptx, zipfile
p = pptx.Presentation(sys.argv[1]); x = zipfile.ZipFile(sys.argv[1]).read('ppt/slides/slide1.xml').decode()
print(len(p.slides), all(f'presetClass="{k}"' in x for k in ('entr', 'emph', 'exit', 'path')), 'nodeType="withEffect"' in x, 'nodeType="afterEffect"' in x, '<a:animMotion' in x, x.count('<a:gradFill') >= 2)`)
  expect(out).toBe('1 True True True False True')
  expect(errs).toEqual([])
})

test('Sheets: new functions, lambdas, auditing, Flash Fill, outline, subtotals, scenarios, solver, forecast, comments, hidden sheets and Page Layout', async ({ page }) => {
  const errs = errors(page)
  const goSure = a => expect(() => go(page, a)).toPass({ timeout: 15000 })
  const typeSure = async (a, text) => { await goSure(a); await page.keyboard.type(text); await page.keyboard.press('Enter') }
  await mockBackend(page)
  await newSheet(page)
  const cases = [['=ROMAN(1994)', 'MCMXCIV'], ['=MMULT({1,2;3,4},{1;1})', '3'], ['=REDUCE(0,SEQUENCE(4),LAMBDA(a,b,a+b))', '10'], ['=TEXTSPLIT("a,b",",")', 'a'],
    ['=NORM.S.DIST(0,TRUE)', '0.5'], ['=CONVERT(1,"km","m")', '1000'], ['=DEC2HEX(255)', 'FF'], ['=XIRR({-1000,1100},{45000,45365})', '0.1'], ['=REGEXEXTRACT("ab12","[0-9]+")', '12']]
  for (const [i, [f]] of cases.entries()) await typeSure('H' + (i * 3 + 1), f)
  for (const [i, [, want]] of cases.entries()) expect(await shown(page, 'H' + (i * 3 + 1))).toBe(want)

  // Auditing: precedents and dependents are traced, Evaluate formula shows the steps.
  await typeSure('A1', '2'); await typeSure('A2', '3'); await typeSure('A3', '=A1*A2')
  await goSure('A3')
  await tab(page, 'Formulas')
  await rb(page, 'Trace precedents').click()
  await expect(page.locator('.sh-trace')).toHaveCount(2)
  await rb(page, 'Remove arrows').click()
  await expect(page.locator('.sh-trace')).toHaveCount(0)
  await goSure('A1')
  await rb(page, 'Trace dependents').click()
  await expect(page.locator('.sh-trace.out')).toHaveCount(1)
  await goSure('A3')
  await rb(page, 'Evaluate formula').click()
  await expect(page.locator('dialog').getByText('=2*3')).toBeVisible()
  await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  // Flash Fill learns "first word" from one example.
  await typeSure('C1', 'Ada Lovelace'); await typeSure('C2', 'Alan Turing'); await typeSure('C3', 'Grace Hopper')
  await typeSure('D1', 'Ada')
  await goSure('D1')
  await tab(page, 'Data')
  await rb(page, 'Flash Fill').click()
  expect(await shown(page, 'D3')).toBe('Grace')

  // Outline: group and collapse rows 5-6.
  await typeSure('A5', 'x'); await typeSure('A6', 'y')
  await page.getByLabel('Name box').fill('A5:A6'); await page.getByLabel('Name box').press('Enter')
  await rb(page, 'Group rows').click()
  await rb(page, 'Collapse').click()
  await rb(page, 'Expand').click()
  await rb(page, 'Ungroup').click()

  // Solver: make A3 (=A1*A2) equal 12 by changing A1.
  await goSure('A3')
  await rb(page, 'Solver').click()
  const d = page.locator('dialog')
  await d.getByLabel('Goal').selectOption('value')
  await d.getByLabel('Target value').fill('12')
  await d.getByLabel('Variable cells').fill('A1')
  await d.getByRole('button', { name: 'Solve' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(Number(await shown(page, 'A3'))).toBeCloseTo(12, 3)

  // Scenario manager stores and shows values.
  await goSure('A2')
  await rb(page, 'Scenario manager').click()
  await d.getByRole('button', { name: 'Add scenario' }).click()
  await expect(d.getByText('Scenario 1: A2=3')).toBeVisible()
  await d.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await typeSure('A2', '9')
  await rb(page, 'Scenario manager').click()
  await d.getByRole('button', { name: 'Show' }).click()
  await d.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await shown(page, 'A2')).toBe('3')

  // Forecast sheet from a two-column series.
  await typeSure('J1', '1'); await typeSure('K1', '10'); await typeSure('J2', '2'); await typeSure('K2', '20'); await typeSure('J3', '3'); await typeSure('K3', '30')
  await page.getByLabel('Name box').fill('J1:K3'); await page.getByLabel('Name box').press('Enter')
  await rb(page, 'Forecast sheet').click()
  await page.locator('dialog').getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.sh-tabs').getByRole('tab', { name: 'Forecast' })).toBeVisible()
  expect(await shown(page, 'C5')).toBe('40')

  // Comments thread on a cell.
  await tab(page, 'Review')
  await rb(page, 'New comment').click()
  await d.getByLabel('Comment').fill('Check this number')
  await d.getByRole('button', { name: 'Post' }).click()
  await expect(d.getByText('Check this number')).toBeVisible()
  await d.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  // Hide the Forecast sheet, unhide it.
  await tab(page, 'View')
  await rb(page, 'Hide sheet').click()
  await expect(page.locator('.sh-tabs').getByRole('tab', { name: 'Forecast' })).toHaveCount(0)
  await rb(page, 'Unhide sheet…').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Unhide Forecast' }).click()
  await expect(page.locator('.sh-tabs').getByRole('tab', { name: 'Forecast' })).toBeVisible()

  // Page Layout: orientation and print area are stored.
  await tab(page, 'Page Layout')
  await rb(page, 'Orientation').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Landscape' }).click()
  await rb(page, 'Set print area').click()
  await rb(page, 'Fit to page width').click()
  await expect(rb(page, '✓ Fit to page width')).toBeVisible()
  expect(errs).toEqual([])
})

test('Docs: shapes, charts, text boxes, WordArt, drop caps, equations, section breaks, line numbers, captions, cross-references, index, compare, readability and restricted editing', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-doc').first().click()
  const body = page.getByRole('textbox', { name: 'Document' })
  await body.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Once upon a time there was a rocket.')
  const caretEnd = () => body.evaluate(b => { const r = document.createRange(); r.selectNodeContents(b); r.collapse(false); b.focus(); getSelection().removeAllRanges(); getSelection().addRange(r) })
  const askOk = async (value, ok) => { const d = page.locator('dialog[open]'); if (value != null) await d.locator('input, textarea').first().fill(value); await d.getByRole('button', { name: ok }).click() }
  await tab(page, 'Insert')
  await rb(page, 'Drop cap').click()
  await expect(body.locator('.dropcap')).toHaveText('O')
  await caretEnd()
  await rb(page, 'Equation').click()
  await askOk('x^2 + \\alpha_i', 'Insert')
  await expect(body.locator('.equation')).toHaveText('x² + αᵢ')
  await rb(page, 'Text box').click()
  await askOk('Side note', 'Insert')
  await expect(body.locator('.textbox')).toHaveText('Side note')
  await rb(page, 'WordArt').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Shadow' }).click()
  await askOk('Launch!', 'Insert')
  await expect(body.locator('.wordart')).toHaveText('Launch!')
  await rb(page, 'Shapes').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Star' }).click()
  await expect(body.locator('img[alt="Star"]')).toHaveCount(1)
  await rb(page, 'Chart').click()
  await askOk(null, 'Next')
  await page.locator('#menu').getByRole('menuitem', { name: 'Pie chart' }).click()
  await expect(body.locator('img[alt="Pie chart"]')).toHaveCount(1)

  await tab(page, 'References')
  await rb(page, 'Insert caption').click()
  await askOk('Figure', 'Next')
  await askOk('Rocket diagram', 'Insert')
  await expect(body.locator('.caption')).toHaveText('Figure 1: Rocket diagram')
  await rb(page, 'Table of figures').click()
  await expect(body.locator('.tof a')).toHaveText('Figure 1: Rocket diagram')
  await rb(page, 'Cross-reference').click()
  await page.locator('#menu').getByRole('menuitem').first().click()
  await expect(body.locator('a.xref')).toHaveCount(1)
  // Index: mark "rocket", then insert the index.
  await body.evaluate(b => { const t = [...b.querySelectorAll('p')].find(p => p.textContent.includes('rocket')); const n = [...t.childNodes].find(c => c.nodeType === 3 && c.textContent.includes('rocket')); const r = document.createRange(); const i = n.textContent.indexOf('rocket'); r.setStart(n, i); r.setEnd(n, i + 6); getSelection().removeAllRanges(); getSelection().addRange(r) })
  await rb(page, 'Mark entry').click()
  await expect(body.locator('.index-entry')).toHaveText('rocket')
  await caretEnd()
  await rb(page, 'Insert index').click()
  await expect(body.locator('.doc-index')).toContainText('rocket, 1')

  await tab(page, 'Layout')
  await rb(page, 'Line numbers').click()
  await expect(body).toHaveClass(/line-numbers/)
  await rb(page, 'Hyphenation').click()
  await expect(body).toHaveClass(/hyphenate/)
  await rb(page, 'Section break').click()
  await expect(body.locator('.section-start')).toHaveCount(1)

  await tab(page, 'Review')
  await rb(page, 'Readability').click()
  await expect(page.locator('[role=status], .toast, #toast').filter({ hasText: 'Reading ease' }).first()).toBeVisible()
  await rb(page, 'Compare documents').click()
  await askOk('Once upon a time there was a boat.', 'Compare')
  await expect(page.locator('.doc-compare del', { hasText: 'boat' })).toHaveCount(1)
  await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
  await rb(page, 'Restrict editing').click()
  await expect(body).toHaveAttribute('contenteditable', 'false')
  await rb(page, 'Unprotect').click()
  await expect(body).toHaveAttribute('contenteditable', 'true')
  expect(errs).toEqual([])
})

test('Slides: WordArt, equations, icons, diagrams, comments, slide sorter, outline view, sections, custom shows and looping', async ({ page }) => {
  const errs = errors(page)
  await mockBackend(page)
  await openOffice(page)
  await page.locator('.office-template.k-deck').first().click()
  await expect(page.locator('.sl-stage')).toBeVisible()
  const askOk = async (value, ok) => { const d = page.locator('dialog[open]'); if (value != null) await d.locator('input, textarea').first().fill(value); await d.getByRole('button', { name: ok }).click() }
  await tab(page, 'Insert')
  await rb(page, 'WordArt').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Glow' }).click()
  await askOk('Big launch', 'Insert')
  await expect(page.locator('.sl-stage')).toContainText('Big launch')
  await rb(page, 'Equation').click()
  await askOk('a^2 + b^2 = c^2', 'Insert')
  await expect(page.locator('.sl-stage')).toContainText('a² + b² = c²')
  await rb(page, 'Icons').click()
  await page.locator('#menu').getByRole('menuitem', { name: '🚀' }).click()
  await expect(page.locator('.sl-stage')).toContainText('🚀')
  await rb(page, 'Diagram').click()
  await page.locator('#menu').getByRole('menuitem', { name: 'Process' }).click()
  await askOk('Plan, Build, Ship', 'Insert')
  for (const t of ['Plan', 'Build', 'Ship']) await expect(page.locator('.sl-stage')).toContainText(t)
  await rb(page, 'Comment').click()
  await askOk('Make the title bigger', 'Post')
  // Two more slides, a section on the third, then the sorter moves slide 3 earlier.
  await page.getByLabel('New slide').first().selectOption('content')
  await page.getByLabel('New slide').first().selectOption('content')
  await expect(page.locator('.sl-thumb')).toHaveCount(3)
  await tab(page, 'View')
  await rb(page, 'Add section').click()
  await askOk('Results', 'Add')
  await rb(page, 'Go to section').click()
  await expect(page.locator('#menu').getByRole('menuitem', { name: 'Go to Results' })).toBeVisible()
  await page.keyboard.press('Escape')
  await rb(page, 'Slide sorter').click()
  const sorter = page.getByRole('dialog', { name: 'Slide sorter' })
  await expect(sorter.locator('.sl-sort-thumb')).toHaveCount(3)
  await expect(sorter).toContainText('3 · Results')
  await sorter.getByRole('button', { name: 'Move slide 3 earlier' }).click()
  await expect(sorter).toContainText('2 · Results')
  await sorter.getByRole('button', { name: 'Close' }).click()
  await rb(page, 'Outline view').click()
  const outline = page.locator('dialog[open] textarea')
  await outline.fill('Opening\nSecond\nThird')
  await page.locator('dialog[open]').getByRole('button', { name: 'Apply' }).click()
  await page.locator('.sl-thumb').first().click()
  await expect(page.locator('.sl-stage')).toContainText('Opening')
  // Looping and a custom show of slides 2 and 1.
  await tab(page, 'Slide Show')
  await rb(page, 'Loop until Esc').click()
  await expect(rb(page, '✓ Loop until Esc')).toBeVisible()
  await rb(page, 'Custom show').click()
  await askOk('2, 1', 'Save and play')
  const show = page.getByRole('dialog', { name: 'Slide show' })
  await expect(show).toBeVisible()
  await expect(show).toContainText('Second')
  await page.keyboard.press('Escape')
  expect(errs).toEqual([])
})
