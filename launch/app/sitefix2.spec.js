// Site tester's findings, second part: the numbers are those of reports/site-r1.md. (runs: webkit, firefox)
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const open = async (page, hash) => { await mockBackend(page); await page.goto('/app' + hash); await expect(page.locator('#app')).toBeVisible() }
const saved = page => expect(page.locator('.office-saved')).toHaveText('Saved on this device')
/** Types from inside the page: Playwright's keyboard reaches only one of two tabs. */
const typeInDoc = (page, text) => page.locator('.doc-body').evaluate((n, t) => {
  n.focus(); getSelection().selectAllChildren(n); getSelection().collapseToEnd(); document.execCommand('insertText', false, t)
}, text)
const names = page => page.evaluate(() => new Promise(done => {
  const req = indexedDB.open('ocade-office', 1)
  req.onsuccess = () => { const all = req.result.transaction('files').objectStore('files').getAll(); all.onsuccess = () => { req.result.close(); done(all.result.map(f => [f.name, f.data.html].join(': '))) } }
}))
const twoDocs = async (page, context) => {
  await open(page, '#/business')
  await page.getByText('Blank document').click()
  await expect(page.locator('.doc-body')).toBeVisible()
  await typeInDoc(page, 'Base'); await saved(page)
  const other = await context.newPage()
  await open(other, new URL(page.url()).hash)
  await expect(other.locator('.doc-body')).toContainText('Base')
  return other
}

test('02 a document open in two tabs: what one tab saves arrives in the other and stays', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await typeInDoc(page, ' FROMONE')
  await expect(other.locator('.doc-body')).toContainText('Base FROMONE')
  await typeInDoc(other, ' FROMTWO')
  await expect(page.locator('.doc-body')).toContainText('Base FROMONE FROMTWO')
  await page.reload()
  await expect(page.locator('.doc-body')).toContainText('Base FROMONE FROMTWO')
  expect(await names(page)).toHaveLength(1)
})
test('02 a document changed in two tabs at the same moment: both versions are kept, and the person is told', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await Promise.all([typeInDoc(page, ' FROMONE'), typeInDoc(other, ' FROMTWO')])
  await saved(page); await saved(other)
  await expect.poll(async () => (await names(page)).sort().join('\n')).toMatch(/^Document \(copy\): .*FROM(ONE|TWO).*\nDocument: .*FROM(ONE|TWO)/)
  const all = (await names(page)).join('\n')
  expect(all).toContain('FROMONE'); expect(all).toContain('FROMTWO')
  const told = await Promise.all([page, other].map(t => t.locator('#notice').innerText()))
  expect(told.join('')).toContain('Both versions are kept')
  // Going on in the copy makes no third file.
  await typeInDoc(page, ' MORE'); await typeInDoc(other, ' MORE'); await saved(page); await saved(other)
  expect(await names(page)).toHaveLength(2)
})
test('02 renaming a file from the list keeps what another tab wrote in it', async ({ page, context }) => {
  const other = await twoDocs(page, context)
  await page.getByRole('button', { name: '← Office' }).click()
  await expect(page.locator('.office-recent')).toContainText('Document')
  await typeInDoc(other, ' LATER'); await saved(other)
  await page.getByRole('button', { name: 'Rename Document' }).evaluate(b => b.click())
  await page.locator('#ask-input').evaluate(n => { n.value = 'Letter' })
  await page.locator('#ask-ok').evaluate(b => b.click())
  await expect(page.locator('.office-recent')).toContainText('Letter')
  await expect(other.locator('.office-name')).toHaveValue('Letter')
  expect((await names(page)).join()).toMatch(/^Letter: .*Base LATER/)
})
test('02 code changed in two tabs at the same moment: both versions are kept, and the person is told', async ({ page, context }) => {
  const code = tab => tab.locator('.cm-content').first()
  const type = (tab, text) => code(tab).evaluate((n, t) => { n.focus(); document.execCommand('insertText', false, t) }, text)
  const projects = () => page.evaluate(() => new Promise(done => {
    const req = indexedDB.open('ocade-madee', 1)
    req.onsuccess = () => { const all = req.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { req.result.close(); done(all.result.map(p => p.name + ': ' + Object.values(p.files).join(' '))) } }
  }))
  await open(page, '#/code')
  await expect(code(page)).toBeVisible()
  await type(page, 'SHARED')
  await expect.poll(async () => (await projects()).join()).toContain('SHARED')
  const other = await context.newPage()
  await open(other, '#/code')
  await expect(code(other)).toContainText('SHARED')
  await Promise.all([type(page, 'FROMONE'), type(other, 'FROMTWO')])
  await expect.poll(async () => (await projects()).length).toBe(2)
  const all = await projects()
  expect(all.join('\n')).toContain('FROMONE'); expect(all.join('\n')).toContain('FROMTWO')
  expect(all.map(p => p.split(':')[0]).sort()).toEqual(['My first app', 'My first app (copy)'])
  expect((await Promise.all([page, other].map(t => t.locator('#notice').innerText()))).join('')).toContain('Both versions are kept')
})
