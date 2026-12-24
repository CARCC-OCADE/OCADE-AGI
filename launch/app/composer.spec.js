// The one message box, used as a person does: "+", files, drafts, dictation, Send and Stop.
import { test, expect } from '@playwright/test'
import { mockBackend, option } from './mock.js'

const open = async (page, hash = '#/online') => {
  await page.goto('/app' + hash)
  await expect(page.locator('#app')).toBeVisible()
}
const plus = page => page.getByRole('button', { name: 'Add, make or do' })
const pick = async (page, name) => { await plus(page).click(); await page.getByRole('menuitem', { name }).click() }
const text = (name, body = 'hello') => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })

test('only +, the text, voice and Send are in sight; + holds Add, Make and Do', async ({ page }) => {
  await page.addInitScript(() => { window.SpeechRecognition ||= class {} })
  await mockBackend(page)
  await open(page)
  const seen = await page.locator('#composer .composer-bar > :is(button, select)').evaluateAll(all => all.filter(n => n.offsetParent).map(n => n.id))
  expect(seen).toEqual(['plus', 'mic', 'send'])
  await plus(page).click()
  await expect(page.locator('#menu .label')).toHaveText(['Add', 'Make', 'Do'])
  for (const name of [/^Files/, 'Photo', 'Picture', 'Document', 'Spreadsheet', 'Slides', /^Code$/, /^Task on a device/, 'Repeat a saved job']) await expect(page.getByRole('menuitem', { name })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(plus(page)).toBeFocused()
})

test('the box keeps Send inside itself and targets of 44 px on touch, at every width and with every option on', async ({ page, hasTouch }) => {
  await mockBackend(page)
  await open(page)
  await option(page, 'Search the web')
  await option(page, 'Temporary chat')
  await pick(page, 'Picture')
  for (const width of hasTouch ? [320, 375, 768] : [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    const wrong = await page.locator('#composer').evaluate(form => {
      const box = form.getBoundingClientRect()
      return [...form.querySelectorAll('.composer-bar > button')].filter(n => n.offsetParent).map(n => [n.id, n.getBoundingClientRect()])
        .filter(([, r]) => r.left < box.left || r.right > box.right || r.bottom > box.bottom || (matchMedia('(pointer: coarse)').matches && (r.height < 44 || r.width < 44))).map(([id, r]) => `${id} ${Math.round(r.width)}x${Math.round(r.height)}`)
    })
    expect(wrong, `${width} px`).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0)
  }
})

test('Make: the choice shows in the box and can be taken back, before anything is sent', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  await pick(page, 'Picture')
  await expect(page.locator('#prompt')).toBeFocused()
  await expect(page.locator('#prompt')).toHaveAttribute('placeholder', 'Describe the picture')
  await page.locator('#make').click()
  await expect(page.locator('#make')).toBeHidden()
  await expect(page.locator('#prompt')).toHaveAttribute('placeholder', 'Message OCADE')
  await page.locator('#prompt').fill('Hello')
  await page.locator('#send').click()
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  expect(backend.calls.pictures).toBeUndefined()
})

test('Do: a task takes the typed words to OCADE Control, a saved job is typed in there, nothing starts by itself', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  await page.locator('#prompt').fill('Tidy my downloads')
  await pick(page, /^Task on a device/)
  await expect(page).toHaveURL(/#\/control$/)
  await expect(page.locator('#prompt')).toHaveValue('Tidy my downloads')
  await page.locator('#prompt').fill('')
  await page.goto('/app#/online')
  await expect(page.locator('#prompt')).toHaveValue('')
  await pick(page, 'Repeat a saved job')
  await expect(page.locator('#menu')).toContainText('You have not saved a job yet')
  await page.keyboard.press('Escape')
  await page.evaluate(() => localStorage.setItem('ocade.recipes', JSON.stringify({ [Object.keys(localStorage).find(k => /^ocade\.v2\./.test(k))?.split('.')[2] || '00000000-0000-4000-8000-000000000001']: { mine: [{ id: 'm1', title: 'Weekly sales', goal: 'Summarise sales.xlsx' }], ratings: {} } })))
  await pick(page, 'Repeat a saved job')
  await page.getByRole('menuitem', { name: 'Weekly sales' }).click()
  await expect(page.locator('#prompt')).toHaveValue('Summarise sales.xlsx')
  expect(backend.calls.sent).toBeUndefined()
})

test('files: many at once, a broken one and one that is too big; what is attached survives a full disk', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  await page.locator('#file').setInputFiles([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => text(`n${n}.txt`)))
  await expect(page.locator('.attachment')).toHaveCount(8)
  await expect(page.locator('#notice')).toContainText('up to 8 files')
  for (let n = 1; n <= 8; n++) await page.getByRole('button', { name: `Remove n${n}.txt` }).click()
  await expect(page.locator('#send')).toBeDisabled()
  await page.locator('#file').setInputFiles({ name: 'huge.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(26 * 1048576) })
  await expect(page.locator('#notice')).toContainText('larger than 25 MB')
  await expect(page.locator('.attachment')).toHaveCount(0)
  // A folder dropped by mistake cannot be read.
  await page.locator('#chat-view').evaluate(zone => {
    const bad = new File(['x'], 'folder')
    bad.slice = () => ({ arrayBuffer: () => Promise.reject(new Error('NotFoundError')) })
    zone.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { files: [bad], types: ['Files'] } }))
  })
  await expect(page.locator('#notice')).toContainText('could not be read')
  await expect(page.locator('.attachment')).toHaveCount(0)
  // Long Hindi text is cut in the middle of a letter and still read as text.
  await page.locator('#file').setInputFiles(text('hindi.txt', 'a' + 'न'.repeat(150000)))
  await expect(page.locator('.attachment')).toHaveCount(1)
  await page.locator('#prompt').fill('Sum this up')
  await page.evaluate(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await page.locator('#send').click()
  await expect(page.locator('#notice')).toContainText('no room')
  await expect(page.locator('.attachment')).toHaveCount(1)
  await expect(page.locator('#prompt')).toHaveValue('Sum this up')
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.__put })
  await page.locator('#send').click()
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  expect(backend.calls.chat).toHaveLength(1)
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('ननन')
})

test('a double press sends once, Stop keeps the next words, and a reload keeps the draft', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  await page.locator('#prompt').fill('One time only')
  await page.locator('#send').dblclick()
  await expect(page.locator('#send')).toHaveAccessibleName(/Stop/) // the second press did not end it
  await page.locator('#prompt').fill('The next thought')
  await expect(page.locator('.msg.user')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('#prompt')).toHaveValue('The next thought')
  await page.goto('/app#/online')
  await page.locator('#prompt').fill('A slow one')
  await page.locator('#send').click()
  await expect(page.locator('#send')).toHaveAccessibleName(/Stop/)
  await page.locator('#send').click()
  await expect(page.locator('#send')).toHaveAccessibleName(/Send/)
  expect(backend.calls.chat.filter(c => c.messages.at(-1).text.endsWith('One time only'))).toHaveLength(1)
})

test('offline: Send waits, the words stay, and they can be sent when the internet is back', async ({ page, context }) => {
  await mockBackend(page)
  await open(page)
  await context.setOffline(true)
  await page.locator('#prompt').fill('Later then')
  await expect(page.locator('#send')).toBeDisabled()
  await expect(page.locator('#status')).toContainText('connect to send')
  await context.setOffline(false)
  await expect(page.locator('#send')).toBeEnabled()
  await expect(page.locator('#prompt')).toHaveValue('Later then')
})

test('dictated words that arrive after Send, or in another chat, do not come back into the box', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { window.__rec = this }
      stop() { this.onend() }
      abort() { setTimeout(() => { this.onresult({ results: [[{ transcript: 'late words' }]] }); this.onend() }, 50) }
    }
  })
  await mockBackend(page)
  await open(page)
  await page.getByRole('button', { name: 'Voice input' }).click()
  await page.evaluate(() => window.__rec.onresult({ results: [[{ transcript: 'hello there' }]] }))
  await expect(page.locator('#prompt')).toHaveValue('hello there')
  await page.locator('#send').click()
  await expect(page.locator('.msg.user')).toContainText('hello there')
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  await expect(page.locator('#prompt')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Voice input' })).toHaveAttribute('aria-pressed', 'false')
})

test('an enhanced prompt never replaces words changed meanwhile', async ({ page }) => {
  await mockBackend(page)
  await open(page)
  await page.route('**/ocade-app/enhance', async route => { await new Promise(r => setTimeout(r, 500)); await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"text":"better"}' }) })
  await page.locator('#prompt').fill('rough')
  await option(page, 'Enhance prompt')
  await expect(page.locator('#status')).toContainText('Making it clearer')
  await page.locator('#prompt').fill('something else')
  await expect(page.locator('#status')).not.toContainText('Making it clearer')
  await expect(page.locator('#prompt')).toHaveValue('something else')
})

test('files stay with the chat they were attached in, and go along when the person switches to offline chat', async ({ page }) => {
  await mockBackend(page)
  await open(page)
  await page.locator('#prompt').fill('First')
  await page.locator('#send').click()
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  const first = page.url()
  await page.locator('#file').setInputFiles(text('private.txt'))
  await expect(page.locator('.attachment')).toHaveCount(1)
  await page.goto('/app#/online')
  await expect(page.locator('.attachment')).toHaveCount(0)
  await page.goto(first)
  await expect(page.locator('.attachment')).toContainText('private.txt')
  await page.locator('#prompt').fill('And this?')
  await option(page, 'Offline chat')
  await expect(page).toHaveURL(/#\/offline$/)
  await expect(page.locator('#prompt')).toHaveValue('And this?')
  await expect(page.locator('.attachment')).toContainText('private.txt')
})

test('Send pressed while a file is still being read waits for it and then goes, once', async ({ page }) => {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () { await new Promise(r => setTimeout(r, 400)); return read.call(this) }
  })
  const backend = await mockBackend(page)
  await open(page)
  await page.locator('#file').setInputFiles(text('slow.txt', 'slow words'))
  await expect(page.locator('.attachment[aria-busy=true]')).toBeVisible()
  await page.locator('#prompt').fill('Read this')
  await page.keyboard.press('Enter')
  await expect(page.locator('#send')).toHaveAccessibleName('Sending')
  await expect(page.locator('.msg.user')).toContainText('Read this')
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  expect(backend.calls.chat).toHaveLength(1)
  expect(backend.calls.chat[0].messages.at(-1).text).toContain('slow words')
})
