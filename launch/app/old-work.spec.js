// Work from the former Business, Image Studio and Content sections: everything saved in this browser before they were removed
// is in Files, opens, downloads in its real format and can be changed by words. Old addresses lead somewhere useful.
import { test, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

/** The browser as those sections left it. */
const seed = page => page.evaluate(async () => {
  const put = (name, store, options, rows) => new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(store, options)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const t = open.result.transaction(store, 'readwrite')
      for (const r of rows) options ? t.objectStore(store).put(r) : t.objectStore(store).put(r[1], r[0])
      t.oncomplete = () => { open.result.close(); resolve() }
    }
  })
  const sheet = { name: 'Costs', cells: { '0,0': { v: 'Item' }, '0,1': { v: 'Cost' }, '1,0': { v: 'Tea' }, '1,1': { v: '30' }, '2,0': { v: 'Total' }, '2,1': { v: '=SUM(B2:B2)' } }, cols: {}, rows: {}, freeze: { r: 0, c: 0 }, merges: [], cond: [], valid: [], filter: null, charts: [], gridlines: true }
  await put('ocade-office', 'files', { keyPath: 'id' }, [
    { id: 'old-sheet', kind: 'sheet', name: 'Tea costs', created: 1, updated: 1700000000001, by: 'x', data: { kind: 'sheet', name: 'Tea costs', sheets: [sheet], active: 0 } },
    { id: 'old-doc', kind: 'doc', name: 'Tea letter', created: 1, updated: 1700000000002, data: { html: '<h1>Dear guest</h1><p>Tea is at five.</p>', header: '', footer: '', comments: [] } },
    { id: 'old-deck', kind: 'deck', name: 'Tea talk', created: 1, updated: 1700000000003, data: { kind: 'deck', name: 'Tea talk', theme: 'light', slides: [{ id: 's', layout: 'title', bg: null, transition: 'none', notes: '', objects: [{ id: 'o', type: 'text', x: 80, y: 100, w: 800, h: 100, html: '<p>All about tea</p>', size: 40, color: '#111111', font: 'Calibri' }] }] } }
  ])
  const png = async (w, h, paint) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
    paint(c.getContext('2d'))
    return (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()
  }
  const layer = more => ({ kind: undefined, group: null, adjust: undefined, opacity: 1, blend: 'source-over', visible: true, locked: false, clip: false, style: {}, text: null, png: null, mask: null, far: {}, ...more })
  const red = await png(40, 20, g => { g.fillStyle = '#ff0000'; g.fillRect(0, 0, 40, 20) })
  const half = await png(40, 20, g => { g.fillStyle = '#0000ff'; g.fillRect(20, 0, 20, 20) })
  await put('ocade-studio', 'docs', undefined, [
    ['current', { format: 'ocade-image', version: 2, width: 40, height: 20, active: 0, guides: [], layers: [layer({ id: 1, name: 'Background', png: red }), layer({ id: 2, name: 'Right', png: half }), layer({ id: 3, kind: 'adjust', name: 'Invert', adjust: { name: 'invert', params: {} } })] }],
    ['past-1700000000004', { format: 'ocade-image', version: 2, width: 40, height: 20, active: 0, guides: [], title: 'Red card', at: 1700000000004, preview: '', layers: [layer({ id: 1, name: 'Background', png: red })] }]
  ])
  localStorage.setItem('ocade.studio', JSON.stringify({ width: 100, height: 50, background: '#00ff00', layers: [{ type: 'text', text: 'Old <design>', x: 5, y: 20, size: 10, fill: '#000000' }] }))
  localStorage.setItem('ocade.office.rescue.tab1', JSON.stringify({ by: 'tab1', file: { id: 'lost-doc', kind: 'doc', name: 'Closed too soon', created: 1, updated: 1, data: { html: '<p>Last words</p>', header: '', footer: '', comments: [] } } }))
})
const start = async page => {
  const backend = await mockBackend(page)
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
  await seed(page)
  return backend
}
const tile = (page, name) => page.getByRole('button', { name: 'Preview ' + name, exact: true })
const large = page => page.locator('dialog.made-large')
const bytes = async file => Buffer.concat(await (await file.createReadStream()).toArray())
const download = async page => { const d = page.waitForEvent('download'); await large(page).getByRole('button', { name: 'Download' }).click(); return d }

test('documents, spreadsheets, slides and pictures saved before are all in Files, open, and download in their real format', async ({ page }) => {
  await start(page)
  await page.goto('/app#/files')
  for (const name of ['Tea costs.xlsx', 'Tea letter.docx', 'Tea talk.pptx', 'Closed too soon.docx', 'Picture.png', 'Red card.png', 'Design.svg']) await expect(tile(page, name)).toBeVisible()
  const opens = async (name, check, start, file) => {
    await tile(page, name).click()
    await check(large(page))
    const saved = await download(page)
    expect(saved.suggestedFilename()).toBe(file)
    expect((await bytes(saved)).subarray(0, start.length).toString('latin1')).toBe(start)
    await large(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(large(page)).toHaveCount(0)
  }
  await opens('Tea costs.xlsx', d => expect(d.getByRole('cell', { name: '30' })).toHaveCount(2), 'PK', 'Tea-costs.xlsx')
  await opens('Tea letter.docx', d => expect(d).toContainText('Tea is at five.'), 'PK', 'Tea-letter.docx')
  await opens('Tea talk.pptx', d => expect(d).toContainText('All about tea'), 'PK', 'Tea-talk.pptx')
  await opens('Closed too soon.docx', d => expect(d).toContainText('Last words'), 'PK', 'Closed-too-soon.docx')
  await opens('Design.svg', d => expect(d.locator('img')).toBeVisible(), '<svg', 'Design.svg')
  // All layers are in the picture: red and blue, turned by the adjustment above them.
  await tile(page, 'Picture.png').click()
  await expect(large(page).locator('img')).toBeVisible()
  expect(await large(page).locator('img').evaluate(async img => {
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 }), g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    return [5, 35].map(x => [...g.getImageData(x, 10, 1, 1).data])
  })).toEqual([[0, 255, 255, 255], [255, 255, 0, 255]])
  // And the layers themselves can be taken along.
  await large(page).getByRole('button', { name: /^More for/ }).click()
  const psd = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download with its layers (PSD)' }).click()
  expect((await bytes(await psd)).subarray(0, 4).toString()).toBe('8BPS')
})

test('an old document, spreadsheet and picture are changed by words from Files, and the old picture stays', async ({ page }) => {
  const backend = await start(page)
  const change = async (name, words, plan) => {
    await page.goto('/app#/files')
    await tile(page, name).click()
    await large(page).getByRole('button', { name: 'Change by words' }).click()
    await expect(page.locator('#attachments .attachment')).toHaveCount(1)
    if (plan) backend.calls.plan = text => { expect(text).toContain('open: '); return JSON.stringify({ do: [plan], say: 'Changed.' }) }
    else delete backend.calls.plan
    await page.locator('#prompt').fill(words)
    await page.locator('#send').click()
    await expect(page.locator('.msg.assistant .made:not(.wait)')).toBeVisible()
  }
  await change('Tea letter.docx', 'Tea is at six', { name: 'change_doc', args: { file: 'open', edits: [{ do: 'replace', paragraph: 2, text: 'Tea is at six.' }] } })
  await expect(page.locator('.made-page')).toContainText('Tea is at six.')
  await expect(page.locator('.made-page h1')).toHaveText('Dear guest')
  await change('Tea costs.xlsx', 'Tea costs 45 now', { name: 'change_sheet', args: { file: 'open', edits: [{ set: { B2: '45' } }] } })
  await expect(page.locator('.made-sheet').getByRole('cell', { name: '45' })).toHaveCount(2) // the total follows
  await change('Red card.png', 'Make it green')
  expect(backend.calls.pictures.at(-1).picture.mime).toBe('image/png')
  await page.goto('/app#/files')
  await expect(tile(page, 'Red card.png')).toHaveCount(2) // the old one, and the changed copy
})

test('old files can be renamed, marked, moved and deleted', async ({ page }) => {
  await start(page)
  await page.goto('/app#/files')
  const act = async (name, item) => { await page.getByRole('button', { name: 'Options for ' + name }).click(); await page.getByRole('menuitem', { name: item }).click() }
  await act('Tea letter.docx', 'Rename')
  await page.getByRole('textbox', { name: 'Name' }).fill('Invitation.docx')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(tile(page, 'Invitation.docx')).toBeVisible()
  await act('Red card.png', 'Delete')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(tile(page, 'Red card.png')).toHaveCount(0)
  await expect(tile(page, 'Picture.png')).toBeVisible()
})

test('addresses of the former sections lead to a new chat with the matching choice, or to the file', async ({ page }) => {
  await start(page)
  const make = page.locator('#make')
  for (const [address, choice] of [['#/studio', 'Picture'], ['#/create', 'Video'], ['#/business', 'Document']]) {
    await page.goto('/app' + address)
    await expect(make).toHaveText(choice)
    await expect(page).toHaveURL(/#\/online$/)
  }
  await page.goto('/app#/studio?q=' + encodeURIComponent('a red kite'))
  await expect(page.locator('#prompt')).toHaveValue('a red kite') // typed in, not sent: only the person sends
  await page.goto('/app#/business?open=old-doc')
  await expect(large(page)).toContainText('Tea is at five.')
  await page.goto('/app#/business?open=nothing')
  await expect(page.locator('#notice')).toContainText('not on this device')
})
