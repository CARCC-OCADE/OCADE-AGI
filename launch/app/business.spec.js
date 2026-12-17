// Business: OCADE Office (Sheets, Docs, Slides) and the audit desk and PDF tools, against the stubbed backend.
// Exported .xlsx/.docx/.pptx files are opened with openpyxl, python-docx and python-pptx to prove they are real.
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mockBackend } from './mock.js'

const errors = page => { const list = []; page.on('pageerror', e => list.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon|WebSocket/.test(m.text())) list.push(m.text()) }); return list }
const wide = ({ viewport }) => viewport.width > 900
const openOffice = async page => { await page.goto('/app#/business'); await expect(page.locator('.office-home')).toBeVisible() }
const bytesOf = async download => { const s = await download.createReadStream(); const parts = []; for await (const d of s) parts.push(d); return Buffer.concat(parts) }
/** Saves a download and runs a Python check on it (the libraries Office users' tools are built on). */
const python = async (download, ext, code) => {
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const file = join(dir, 'f.' + ext)
  writeFileSync(file, await bytesOf(download))
  return execFileSync('python3', ['-I', '-c', code, file], { encoding: 'utf8' }).trim()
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
  await page.keyboard.press('Control+z')
  expect(await shown(page, 'D1')).toBe('')
  await page.keyboard.press('Control+y')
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
  await page.keyboard.press('Control+Shift+L')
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
  await page.keyboard.press('Control+c')
  await go(page, 'C3')
  await page.keyboard.press('Control+v')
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
  await page.keyboard.press('Control+h')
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
  execFileSync('python3', ['-I', '-c', `import sys, openpyxl, zipfile, re, shutil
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
  await page.keyboard.press('Control+Alt+1')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+Alt+0')
  await page.keyboard.type('We grow ')
  await page.keyboard.press('Control+b')
  await page.keyboard.type('fast')
  await page.keyboard.press('Control+b')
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
  await page.keyboard.press('Home')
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
    document.querySelector('.doc-body').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await expect(body).toContainText('Safe')
  expect(await page.evaluate(() => [window.pwned, document.querySelector('.doc-body').innerHTML.includes('onclick'), document.querySelector('.doc-body').innerHTML.includes('javascript:')])).toEqual([undefined, false, false])
  // Open a .docx made by python-docx.
  const dir = mkdtempSync(join(tmpdir(), 'office-'))
  const path = join(dir, 'in.docx')
  execFileSync('python3', ['-I', '-c', `import sys, docx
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
  execFileSync('python3', ['-I', '-c', `import sys, pptx
from pptx.util import Inches
p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Imported slide'; s.placeholders[1].text = 'Point one'; p.save(sys.argv[1])`, path])
  await tab(page, 'File')
  await page.locator('input[aria-label="Open presentation or pictures"]').setInputFiles(path)
  await expect(page.locator('.sl-thumb')).toHaveCount(4)
  await expect(page.locator('.sl-stage')).toContainText('Imported slide')
})

test('Office home: recent files persist, rename, duplicate, delete; a CSV opens as a workbook', async ({ page }) => {
  await mockBackend(page)
  await openOffice(page)
  await page.getByRole('button', { name: 'Meeting notes' }).click()
  await expect(page.locator('.doc-page')).toBeVisible()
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
