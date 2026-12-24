// Did I?: used like a person does, on a desktop and a phone. Nothing here may touch the network.
import { test, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const photo = { name: 'door.png', mimeType: 'image/png', buffer: PNG }
const card = (page, name) => page.locator('.didi-card').filter({ hasText: name })
const press = (page, name, button) => card(page, name).getByRole('button', { name: button + ' ' + name, exact: true }).click()
async function start(page) {
  await page.goto('/app#/did-i')
  await page.getByRole('button', { name: 'Add to my list' }).click()
  await expect(page.locator('.didi-card')).toHaveCount(3)
}
/** Photos kept in this browser. */
const kept = page => page.evaluate(() => new Promise(done => {
  const open = indexedDB.open('ocade-files', 1)
  open.onsuccess = () => {
    const all = open.result.transaction('files').objectStore('files').getAll()
    all.onsuccess = () => { open.result.close(); done(all.result.filter(f => f.source === 'did-i').length) }
  }
}))
/** Moves everything marked so far into the past. */
const earlier = (page, ms) => page.evaluate(([id, back]) => {
  const key = `ocade.v2.${id}.did-i`
  const items = JSON.parse(localStorage.getItem(key))
  for (const item of items) for (const m of item.marks) m.at -= back
  localStorage.setItem(key, JSON.stringify(items))
}, [USER.id, ms])

test.beforeEach(async ({ page }) => { await mockBackend(page) })

test('first use: found in the sidebar, three things chosen already, one press starts', async ({ page }) => {
  await page.goto('/app')
  if (page.viewportSize().width < 900) await page.getByRole('button', { name: 'Open sidebar' }).click()
  await page.getByRole('link', { name: 'Did I?' }).click()
  await expect(page.locator('#view-title')).toHaveText('Did I?')
  await expect(page.getByRole('heading', { name: 'Did I lock the door?' })).toBeVisible()
  await expect(page.locator('.didi-chip[aria-pressed=true]')).toHaveCount(3)
  await expect(page.locator('#page .btn.primary')).toHaveCount(1)
  await page.getByRole('button', { name: 'Turn off the gas' }).click()
  await page.getByRole('button', { name: 'Feed the pet' }).click()
  await page.getByLabel('Something else').fill('  Take the   keys ')
  await page.keyboard.press('Enter')
  await expect(page.locator('.didi-name')).toHaveText(['Lock the door', 'Take my medicine', 'Feed the pet', 'Take the keys'])
  await expect(page.locator('.didi-top')).toContainText('Still to do today')
  await expect(page.locator('#page .btn.primary')).toHaveCount(1)
})

test('nothing chosen: it says what to do instead of failing', async ({ page }) => {
  await page.goto('/app#/did-i')
  for (const name of ['Lock the door', 'Turn off the gas', 'Take my medicine']) await page.getByRole('button', { name }).click()
  await page.getByRole('button', { name: 'Add to my list' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose one, or write your own.')
  await expect(page.getByLabel('Something else')).toBeFocused()
})

test('one tap answers "did I?", survives a reload, and can be undone', async ({ page }) => {
  await start(page)
  await expect(card(page, 'Lock the door')).toContainText('Not yet today')
  await press(page, 'Lock the door', 'Done')
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await expect(card(page, 'Lock the door')).toContainText('now')
  await page.reload()
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await press(page, 'Turn off the gas', 'Done')
  const [text, back] = await page.locator('#notice').evaluate(n => [getComputedStyle(n).color, getComputedStyle(n).backgroundColor])
  expect(text, 'the message can be read').not.toBe(back)
  await page.locator('#notice').getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'Turn off the gas')).toContainText('Not yet today')
  await press(page, 'Turn off the gas', 'Done')
  await press(page, 'Take my medicine', 'Done')
  await expect(page.locator('.didi-top')).toContainText('Everything is done today')
})

test('a new day asks again and still shows the last time', async ({ page }) => {
  await start(page)
  await press(page, 'Lock the door', 'Done')
  await earlier(page, 864e5)
  await page.reload()
  await expect(card(page, 'Lock the door')).toContainText('Not yet today')
  await expect(card(page, 'Lock the door')).toContainText('yesterday')
})

test('medicine: a second time on one day is asked first, a door is not', async ({ page }) => {
  await start(page)
  await press(page, 'Take my medicine', 'Done')
  await press(page, 'Take my medicine', 'Done again')
  const asked = page.locator('#ask-dialog')
  await expect(asked).toContainText('Already done today')
  await asked.getByRole('button', { name: 'Cancel' }).click()
  const marks = () => page.evaluate(id => JSON.parse(localStorage.getItem(`ocade.v2.${id}.did-i`)).map(i => i.marks.length), USER.id)
  expect(await marks()).toEqual([0, 0, 1])
  await press(page, 'Take my medicine', 'Done again')
  await asked.getByRole('button', { name: 'I did it again' }).click()
  await expect.poll(marks).toEqual([0, 0, 2])
  await press(page, 'Lock the door', 'Done')
  await press(page, 'Lock the door', 'Done again')
  await expect(asked).toBeHidden()
  await expect.poll(marks).toEqual([2, 0, 2])
})

test('twice a day: one time is not finished, two are', async ({ page }) => {
  await page.clock.setFixedTime(new Date().setHours(12, 0, 0, 0)) // two hours earlier is still the same day
  await start(page)
  await card(page, 'Take my medicine').locator('.didi-open').click()
  await page.getByLabel('Times a day').selectOption('2')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await press(page, 'Take my medicine', 'Done')
  await expect(card(page, 'Take my medicine')).toContainText('Not finished today 1/2')
  await earlier(page, 2 * 36e5)
  await page.reload()
  await press(page, 'Take my medicine', 'Done')
  await expect(card(page, 'Take my medicine')).toContainText('Yes 2/2')
})

test('a photo is the proof: kept here, seen again, out of Files, deleted with the thing', async ({ page }) => {
  await start(page)
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Lock the door', 'Done with photo')
  await (await chooser).setFiles(photo)
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await expect(card(page, 'Lock the door').locator('.didi-face img')).toBeVisible()
  await page.reload()
  await card(page, 'Lock the door').locator('.didi-open').click()
  const sheet = page.getByRole('dialog', { name: 'Lock the door' })
  await expect(sheet.getByRole('img', { name: 'Your photo' })).toBeVisible()
  expect(await sheet.locator('.didi-photo').evaluate(n => n.naturalWidth)).toBeGreaterThan(0)
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.goto('/app#/files')
  await expect(page.locator('#page')).not.toContainText('proof-')
  await page.goto('/app#/did-i')
  expect(await kept(page)).toBe(1)
  await card(page, 'Lock the door').locator('.didi-open').click()
  await sheet.getByRole('button', { name: 'Remove' }).click()
  await page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.locator('.didi-card')).toHaveCount(2)
  await expect.poll(() => kept(page)).toBe(0)
})

test('a file that is no picture marks nothing and offers a way on', async ({ page }) => {
  await start(page)
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Lock the door', 'Done with photo')
  await (await chooser).setFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await expect(page.locator('#notice')).toContainText('nothing is marked')
  await expect(card(page, 'Lock the door')).toContainText('Not yet today')
  await page.locator('#notice').getByRole('button', { name: 'Mark without photo' }).click()
  await expect(card(page, 'Lock the door')).toContainText('Yes')
})

test('medicine twice a day: a double tap does not count as both doses', async ({ page }) => {
  await start(page)
  await card(page, 'Take my medicine').locator('.didi-open').click()
  await page.getByLabel('Times a day').selectOption('2')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await card(page, 'Take my medicine').getByRole('button', { name: 'Done Take my medicine', exact: true }).dblclick()
  await expect(page.locator('#ask-dialog')).toContainText('Already done today')
  await page.locator('#ask-dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(card(page, 'Take my medicine')).toContainText('Not finished today 1/2')
})

test('a double tap on a thing with a photo opens it once', async ({ page }) => {
  await start(page)
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Lock the door', 'Done with photo')
  await (await chooser).setFiles(photo)
  await card(page, 'Lock the door').locator('.didi-face img').waitFor()
  await card(page, 'Lock the door').locator('.didi-open').evaluate(b => { b.click(); b.click() })
  await expect(page.locator('.didi-dialog')).toBeVisible()
  await page.locator('.didi-dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('.didi-dialog')).toHaveCount(0)
})

for (const where of ['did-i', 'online']) test(`photos older than 7 days are deleted, also when only #/${where} is opened`, async ({ page }) => {
  await start(page)
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Lock the door', 'Done with photo')
  await (await chooser).setFiles(photo)
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await page.evaluate(() => new Promise(done => {
    const open = indexedDB.open('ocade-files', 1)
    open.onsuccess = () => {
      const s = open.result.transaction('files', 'readwrite').objectStore('files')
      s.getAll().onsuccess = e => { const f = e.target.result[0]; f.added -= 8 * 864e5; s.put(f).onsuccess = () => { open.result.close(); done() } }
    }
  }))
  await page.goto('/app#/' + where)
  await page.reload()
  await expect.poll(() => kept(page)).toBe(0)
})

test('full storage: the answer stays "not yet", never a false yes', async ({ page }) => {
  await start(page)
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await press(page, 'Lock the door', 'Done')
  await expect(page.locator('#notice')).toContainText('out of storage space')
  await expect(card(page, 'Lock the door')).toContainText('Not yet today')
})

test('proof goes to the share sheet only when the person presses Send proof', async ({ page }) => {
  await page.addInitScript(() => {
    window.shared = []
    navigator.canShare = () => true
    navigator.share = async d => { window.shared.push({ text: d.text, files: d.files?.map(f => f.type) }) }
  })
  await start(page)
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Lock the door', 'Done with photo')
  await (await chooser).setFiles(photo)
  await card(page, 'Lock the door').locator('.didi-face img').waitFor()
  await card(page, 'Lock the door').locator('.didi-open').click()
  expect(await page.evaluate(() => window.shared)).toEqual([])
  await page.getByRole('button', { name: 'Send proof' }).click()
  const [sent] = await page.evaluate(() => window.shared)
  expect(sent.text).toMatch(/^Lock the door: .*\d/)
  expect(sent.files).toEqual(['image/jpeg'])
})

test('works offline, and sends nothing anywhere', async ({ page, context }) => {
  await start(page)
  const requests = [] // the tab icon is the browser's own request
  page.on('request', r => { if (!/^blob:|favicon/.test(r.url())) requests.push(r.url()) })
  await context.setOffline(true)
  await press(page, 'Lock the door', 'Done')
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await expect(page.locator('#net-gate')).toBeHidden()
  await page.goto('/app#/library')
  await page.goto('/app#/did-i')
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  expect(requests).toEqual([])
})

test('Hindi ships with it, and what a person writes is never sent for translation', async ({ page }) => {
  const asked = []
  await page.route('**/functions/v1/ocade-app/translate', route => { asked.push(route.request().postData() || ''); return route.fulfill({ status: 503, json: { error: 'unavailable' }, headers: { 'access-control-allow-origin': '*' } }) })
  await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang: 'hi' })))
  await page.goto('/app#/did-i')
  await expect(page.getByRole('heading', { name: 'क्या मैंने दरवाज़े पर ताला लगाया?' })).toBeVisible()
  await page.locator('#did-i-own').fill('Hide the spare key')
  await page.locator('.didi-pick .btn.primary').click()
  await expect(page.locator('.didi-card').first()).toContainText('दरवाज़े पर ताला लगाना')
  await page.locator('.didi-card .didi-acts .btn').first().click()
  await expect(page.locator('.didi-card').first()).toContainText('हाँ')
  await page.locator('.didi-card').last().locator('.didi-open').click()
  await expect(page.locator('.didi-dialog h2')).toHaveText('Hide the spare key')
  await page.waitForTimeout(600) // longer than the translator waits before it asks
  const text = await page.locator('.didi, .didi-dialog').allInnerTexts()
  expect(text.join(' ').replace(/OCADE|Hide the spare key|\b[AP]M\b/gi, '').match(/[A-Za-z]{2,}/g)).toBeNull()
  expect(asked.join()).not.toMatch(/spare key|Lock the door/)
})

test('keyboard only: mark, stay on the same button, open and close the proof', async ({ page }) => {
  await start(page)
  const button = page.getByRole('button', { name: 'Done Lock the door', exact: true })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Done again Lock the door' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.locator('.didi-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.didi-dialog')).toHaveCount(0)
  await expect(card(page, 'Lock the door').locator('.didi-open')).toBeFocused()
})

test('Back closes an open sheet, and the photo button keeps the focus while it saves', async ({ page }) => {
  await page.goto('/app#/library')
  await start(page)
  await card(page, 'Lock the door').locator('.didi-open').click()
  await expect(page.locator('.didi-dialog')).toBeVisible()
  await page.goBack()
  await expect(page.locator('.didi-dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/library$/)
  await page.goto('/app#/did-i')
  const button = page.getByRole('button', { name: 'Done with photo Lock the door' })
  const chooser = page.waitForEvent('filechooser') // before the focus: a key press does not wait until the browser listens
  await button.focus()
  await page.keyboard.press('Enter')
  await (await chooser).setFiles(photo)
  await expect(card(page, 'Lock the door')).toContainText('Yes')
  await expect(button).toBeFocused()
})

test('fits from 375 to 1440 px; every button is at least 44 px high and reacts within 100 ms', async ({ page }) => {
  await start(page)
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.querySelector('#page').scrollWidth <= document.querySelector('#page').clientWidth), 'width ' + width).toBe(true)
    for (const h of await page.locator('.didi button').evaluateAll(all => all.map(b => b.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44)
  }
  const ms = await page.evaluate(() => {
    const from = performance.now()
    document.querySelector('.didi-acts .btn').click()
    return new Promise(done => { const look = () => (document.querySelector('.didi-card.yes') ? done(performance.now() - from) : setTimeout(look, 1)); look() })
  })
  expect(ms).toBeLessThan(100)
})
