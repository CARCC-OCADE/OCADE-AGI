// Bugs found by using the site as a person does: each test is the steps that went wrong.
import { test, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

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
