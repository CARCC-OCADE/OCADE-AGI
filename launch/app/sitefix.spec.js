// Bugs found by using the site as a person does: each test is the steps that went wrong.
import { test, expect } from '@playwright/test'
import { mockBackend, moreTools, USER } from './mock.js'

const open = async (page, hash = '') => {
  await page.goto('/app' + hash)
  await expect(page.locator('#app')).toBeVisible()
}
const answers = page => page.locator('#messages .msg.assistant .body table')
const sendChat = async (page, text) => {
  const before = await answers(page).count()
  // Typed from inside the page: Playwright's keyboard reaches only one of two tabs.
  await page.locator('#prompt').evaluate((n, value) => { n.value = value; n.dispatchEvent(new Event('input')); n.form.requestSubmit() }, text)
  await expect(answers(page)).toHaveCount(before + 1)
}
const stored = page => page.evaluate(id => JSON.parse(localStorage.getItem(`ocade.v2.${id}.convos`) || '[]'), USER.id)

test('two tabs: a chat in one tab does not erase a chat from the other', async ({ page, context }) => {
  await mockBackend(page)
  await open(page, '#/online')
  const second = await context.newPage()
  await mockBackend(second)
  await open(second, '#/online')
  await sendChat(page, 'From the first tab')
  await sendChat(second, 'From the second tab')
  expect((await stored(page)).map(c => c.title).sort()).toEqual(['From the first tab', 'From the second tab'])
  // Each sidebar shows both, without a reload.
  await expect(page.locator('#history .convo')).toHaveCount(2)
  await expect(second.locator('#history .convo')).toHaveCount(2)
  // Deleting for good in one tab is not undone by the other one's next save, and a rename arrives.
  const [a, b] = await stored(page)
  await page.evaluate(([id, chat]) => {
    const key = `ocade.v2.${id}.convos`
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).filter(c => c.id !== chat)))
  }, [USER.id, a.id])
  await expect(second.locator('#history .convo')).toHaveCount(1)
  await second.goto('/app#/online/' + b.id)
  await sendChat(second, 'One more')
  expect((await stored(page)).map(c => c.id)).toEqual([b.id])
})

test('a message that was sent does not come back in the next new chat', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await page.fill('#prompt', 'Already sent')
  await page.waitForTimeout(400) // the draft is saved once typing pauses
  await page.keyboard.press('Enter')
  await expect(answers(page)).toHaveCount(1)
  await page.goto('/app#/online')
  await expect(page.locator('#view-title')).toHaveText('Online chat')
  await expect(page.locator('#prompt')).toHaveValue('')
})

test('a command that ran does not come back in the message box', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await page.fill('#prompt', '/tone friendly')
  await page.waitForTimeout(400)
  await page.locator('#composer').evaluate(f => f.requestSubmit())
  await expect(page.locator('#notice')).toContainText('Tone: friendly')
  await page.goto('/app#/files')
  await expect(page.locator('#page')).toBeVisible()
  await page.goto('/app#/online')
  await expect(page.locator('#prompt')).toBeVisible()
  await expect(page.locator('#prompt')).toHaveValue('')
})

test('editing the question while OCADE answers stops the old answer first', async ({ page }) => {
  await mockBackend(page)
  await page.route('**/ocade-app/chat', async route => {
    await new Promise(r => setTimeout(r, route.request().postData()?.includes('First wording') ? 1500 : 3000))
    await route.fallback().catch(() => {}) // the page may have stopped waiting for it
  })
  await open(page, '#/online')
  await page.fill('#prompt', 'First wording')
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .live-line')).toBeVisible()
  await page.locator('#messages .msg.user').hover()
  await page.locator('#messages .msg.user').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('textbox', { name: 'Edit message' }).fill('Better wording')
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .msg.user')).toContainText('Better wording')
  // The old answer would have arrived by now; the new one is still being written and can still be stopped.
  await page.waitForTimeout(2000)
  await expect(page.locator('#send')).toHaveAttribute('aria-label', /Stop/)
  await expect(answers(page)).toHaveCount(1)
  await expect(page.locator('#messages .msg')).toHaveCount(2)
})

test('pressing Enter twice with a file attached sends the message once', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page, '#/online')
  await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello notes') })
  await expect(page.locator('.attachment')).toHaveCount(1)
  await page.fill('#prompt', 'Read this')
  await page.evaluate(() => { const f = document.querySelector('#composer'); f.requestSubmit(); f.requestSubmit() })
  await expect(answers(page)).toHaveCount(1)
  await page.waitForTimeout(500)
  await expect(page.locator('#messages .msg.user')).toHaveCount(1)
  expect(backend.calls.chat).toHaveLength(1)
})

test('losing the internet keeps a message that is being edited', async ({ page, context }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Original')
  await page.locator('#messages .msg.user').hover()
  await page.locator('#messages .msg.user').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('textbox', { name: 'Edit message' }).fill('A long careful rewrite')
  await context.setOffline(true)
  await expect(page.locator('body')).toHaveClass(/is-offline/)
  await expect(page.getByRole('textbox', { name: 'Edit message' })).toHaveValue('A long careful rewrite')
  await context.setOffline(false)
  await expect(page.locator('body')).not.toHaveClass(/is-offline/)
  await expect(page.getByRole('textbox', { name: 'Edit message' })).toHaveValue('A long careful rewrite')
  // The same on a page with a form.
  await page.goto('/app#/recipes')
  await page.getByLabel('Task', { exact: true }).fill('Half-written recipe')
  await context.setOffline(true)
  await expect(page.locator('body')).toHaveClass(/is-offline/)
  await expect(page.getByLabel('Task', { exact: true })).toHaveValue('Half-written recipe')
})

const longChat = page => page.addInitScript(id => {
  const key = `ocade.v2.${id}.convos`
  if (localStorage.getItem(key)) return
  const at = Date.now()
  const messages = Array.from({ length: 30 }, (_, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', text: `Message ${i}\n\nwith some more lines\n\nto read`, at }))
  localStorage.setItem(key, JSON.stringify([{ id: 'long', mode: 'online', title: 'Long chat', created: at, updated: at, messages }]))
}, USER.id)

test('deleting a message or pinning the chat keeps the reading position', async ({ page }) => {
  await mockBackend(page)
  await longChat(page)
  await open(page, '#/online/long')
  await expect(page.locator('#messages .msg')).toHaveCount(30)
  await page.waitForTimeout(300)
  await page.locator('#scroller').evaluate(s => { s.scrollTop = 200 })
  await page.waitForTimeout(100)
  await page.locator('#top-actions').getByRole('button', { name: 'Chat options' }).click()
  await page.getByRole('menuitem', { name: 'Pin' }).click()
  await page.waitForTimeout(300)
  expect(await page.locator('#scroller').evaluate(s => s.scrollTop)).toBeLessThan(400)
  const message = page.locator('#messages .msg').nth(2)
  await message.hover()
  await message.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete message' }).click()
  await expect(page.locator('#messages .msg')).toHaveCount(29)
  await page.waitForTimeout(300)
  expect(await page.locator('#scroller').evaluate(s => s.scrollTop)).toBeLessThan(500)
})

test('the Temporary button tells the truth about the chat on screen, and search never lists a temporary chat', async ({ page }) => {
  await mockBackend(page)
  await open(page, '#/online')
  await sendChat(page, 'Saved one')
  await moreTools(page)
  await page.locator('#temporary').click()
  await expect(page.locator('#temporary')).toHaveAttribute('aria-pressed', 'true')
  await page.setInputFiles('#file', { name: 'secret.txt', mimeType: 'text/plain', buffer: Buffer.from('hidden') })
  await expect(page.locator('.attachment')).toHaveCount(1)
  await sendChat(page, 'Secret one')
  await page.goto('/app#/online/' + (await stored(page))[0].id)
  await expect(page.locator('#view-title')).toHaveText('Saved one')
  await expect(page.locator('#temporary')).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Control+k')
  await page.fill('#palette-input', 'one')
  await expect(page.locator('#palette-results')).toContainText('Saved one')
  await expect(page.locator('#palette-results')).not.toContainText('Secret one')
  await page.keyboard.press('Escape')
  // Its file is not kept either.
  await page.goto('/app#/files')
  await expect(page.getByText('No files yet')).toBeVisible()
})

test('two tabs: Study notes of one tab are not erased by the other', async ({ page, context }) => {
  const key = 'ocade.study'
  await mockBackend(page)
  await open(page, '#/study')
  const second = await context.newPage()
  await mockBackend(second)
  await open(second, '#/study')
  const paste = async (tab, text) => {
    // With sources in the notebook the button moves into the menu of the actions.
    if (await tab.getByRole('button', { name: 'Paste text' }).count()) await tab.getByRole('button', { name: 'Paste text' }).evaluate(b => b.click())
    else {
      await tab.getByRole('button', { name: 'More actions' }).evaluate(b => b.click())
      await tab.getByRole('menuitem', { name: 'Paste text' }).evaluate(b => b.click())
    }
    await tab.locator('#ask-input').evaluate((n, t) => { n.value = t }, text)
    await tab.locator('#ask-ok').evaluate(b => b.click())
    await expect(tab.locator('.study-sources')).toContainText(text)
  }
  await paste(page, 'Note one')
  await expect(second.locator('.study-sources')).toContainText('Note one')
  await paste(second, 'Note two')
  await expect(page.locator('.study-sources')).toContainText('Note two')
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).books[0].sources.map(s => s.text), key)).toEqual(['Note one', 'Note two'])
})

test('two tabs: MADEE code of one tab reaches the other and is not erased by it', async ({ page, context }) => {
  await mockBackend(page)
  await open(page, '#/code')
  await expect(page.locator('.cm-content').first()).toBeVisible()
  const second = await context.newPage()
  await mockBackend(second)
  await open(second, '#/code')
  await expect(second.locator('.cm-content').first()).toBeVisible()
  const type = (tab, text) => tab.locator('.cm-content').first().evaluate((n, t) => { n.focus(); document.execCommand('insertText', false, t) }, text)
  await type(page, 'FIRSTTAB')
  await expect(second.locator('.cm-content').first()).toContainText('FIRSTTAB')
  await type(second, 'SECONDTAB')
  await expect(page.locator('.cm-content').first()).toContainText('SECONDTAB')
  await expect(page.locator('.cm-content').first()).toContainText('FIRSTTAB')
})

test('a browser that was closed in the middle of an answer leaves a way to get it', async ({ page }) => {
  await mockBackend(page)
  await page.addInitScript(id => {
    const key = `ocade.v2.${id}.convos`
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([{ id: 'cut', mode: 'online', title: 'Cut off', created: 1, updated: Date.now(), messages: [{ id: 'q', role: 'user', text: 'Question before the reload', at: Date.now() }] }]))
  }, USER.id)
  await open(page, '#/online/cut')
  await expect(page.locator('#messages')).toContainText('Question before the reload')
  await page.locator('#messages .msg').last().hover()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(answers(page)).toHaveCount(1)
  await expect(page.locator('#messages .msg.user').getByRole('button', { name: 'Retry' })).toHaveCount(0)
  await expect(page.locator('#messages .msg')).toHaveCount(2)
})

test('sending an edited question with a double click while OCADE answers asks once', async ({ page }) => {
  const backend = await mockBackend(page)
  let asked = 0
  await page.route('**/ocade-app/chat', async route => {
    if (route.request().method() === 'POST') asked++
    await new Promise(r => setTimeout(r, 800))
    await route.fallback().catch(() => {}) // the page may have stopped waiting for it
  })
  await open(page, '#/online')
  await page.fill('#prompt', 'First wording')
  await page.keyboard.press('Enter')
  await expect(page.locator('#messages .live-line')).toBeVisible()
  await expect.poll(() => asked).toBe(1)
  await page.locator('#messages .msg.user').hover()
  await page.locator('#messages .msg.user').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('textbox', { name: 'Edit message' }).fill('Better wording')
  await page.locator('.edit-box .primary').evaluate(b => { b.click(); b.click() })
  await expect(answers(page)).toHaveCount(1)
  await page.waitForTimeout(1200)
  await expect(page.locator('#messages .msg')).toHaveCount(2)
  expect(asked).toBe(2)
  expect(backend.calls.chat.length).toBeLessThanOrEqual(2)
})

test('Retry while OCADE still asks for the place gives one answer, not two', async ({ page }) => {
  await mockBackend(page)
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_, fail) => setTimeout(() => fail({}), 3000) })
  await open(page, '#/online')
  await page.fill('#prompt', 'Good cafes near me')
  await page.keyboard.press('Enter')
  await page.locator('#messages .msg.user').hover()
  await page.locator('#messages .msg.user').getByRole('button', { name: 'Retry' }).click()
  await expect(answers(page)).toHaveCount(1)
  await page.waitForTimeout(3500)
  await expect(page.locator('#messages .msg')).toHaveCount(2)
})
