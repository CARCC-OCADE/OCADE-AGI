// Pictures and videos drawn from code in the chat. The code is hand-written here in place of a model's; the maker, the
// closed frame and the files are the real ones.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const open = async page => {
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
}
const ask = async (page, words) => { await page.locator('#prompt').fill(words); await page.locator('#send').click() }
const made = page => page.locator('.msg.assistant .made:not(.wait)').last()
const plan = (steps, say = 'Done.') => JSON.stringify({ do: steps, say })
const more = async (page, name) => { await made(page).getByRole('button', { name: /^More for/ }).click(); await page.getByRole('menuitem', { name }).click() }
const bytes = async file => Buffer.concat(await (await file.createReadStream()).toArray())
const save = async page => { const d = page.waitForEvent('download'); await made(page).getByRole('button', { name: 'Download' }).click(); return d }

const CHART = `const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
s.id = 'stage'; s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); document.body.replaceChildren(s)
const rows = DATA.f1.slice(1), sum = rows.reduce((n, r) => n + r[1], 0)
window.render = () => { s.innerHTML = '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>' + rows.map((r, i) => '<rect x="' + (80 + i * 200) + '" y="' + (H - r[1] * 5) + '" width="120" height="' + r[1] * 5 + '" fill="#1f7a4a"/>').join('') + '<text x="80" y="120" font-size="60" font-family="Inter">Total ' + sum + '</text>' }`
const FILM = `const g = document.getElementById('stage').getContext('2d')
window.DUR = 1
window.render = t => { g.fillStyle = '#103060'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffffff'; g.fillRect(0, 0, W * t, H / 4) }`

test('a chart is drawn from the file with the numbers the code worked out, changed by one sentence, and saved as SVG and PNG', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  await page.locator('#file').setInputFiles({ name: 'sales.csv', mimeType: 'text/csv', buffer: Buffer.from('month,sales\nMay,40\nJune,75\n') })
  backend.calls.plan = text => { expect(text).toContain('"name":"draw_picture"'); return plan([{ name: 'draw_picture', args: { name: 'Sales', code: CHART } }], 'June was better.') }
  await ask(page, '/image a chart of these sales')
  await expect(made(page).locator('img')).toBeVisible()
  expect(backend.calls.pictures).toBeUndefined() // no picture model for a chart
  const file = await save(page)
  expect(file.suggestedFilename()).toBe('Sales.svg')
  expect((await bytes(file)).toString()).toContain('Total 115')
  backend.calls.plan = text => { expect(text).toContain('fill="#1f7a4a"'); return plan([{ name: 'change_drawing', args: { file: 'open', edits: [{ find: '#1f7a4a', replace: '#c2410c' }] } }], 'Orange now.') }
  await ask(page, 'Make the bars orange')
  await expect(page.locator('.msg.assistant').last()).toContainText('Orange now.')
  expect((await bytes(await save(page))).toString()).toContain('#c2410c')
  const png = page.waitForEvent('download')
  await more(page, 'Save as PNG')
  expect((await bytes(await png)).subarray(1, 4).toString()).toBe('PNG')
  await more(page, 'Show code')
  await expect(page.getByRole('dialog', { name: /^Code of/ })).toContainText('window.render')
})

test('a video: one card from the first second to the finished film, which plays and downloads', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit on Linux has no video encoder')
  const backend = await mockBackend(page)
  await open(page)
  backend.calls.plan = () => plan([{ name: 'make_video', args: { name: 'Hello', shape: 'wide', code: FILM } }], 'One second long.')
  await ask(page, '/video a white bar on blue')
  await expect(page.locator('.made.wait')).toBeVisible()
  await expect(page.locator('.made.wait').getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(made(page).locator('video')).toBeVisible({ timeout: 40000 })
  await expect.poll(() => made(page).locator('video').evaluate(v => [v.videoWidth, v.videoHeight, Math.round(v.duration)])).toEqual([1920, 1080, 1])
  expect((await save(page)).suggestedFilename()).toBe('Hello.mp4')
})

test('code that fails goes back with its line and is repaired; Stop ends a film that is being made', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  const answers = ['window.render = () => {\n  nothing.here()\n}', 'const g = document.getElementById("stage").getContext("2d")\nwindow.render = () => { g.fillRect(0, 0, W, H) }']
  backend.calls.plan = () => plan([{ name: 'draw_picture', args: { name: 'Logo', code: answers.shift() } }], 'Your logo.')
  await ask(page, 'Design a logo for my shop')
  await expect(page.locator('.msg.assistant').last()).toContainText('Your logo.')
  expect(backend.calls.chat[1].messages.at(-1).text).toMatch(/line 2: .*nothing is not defined/)
  expect((await save(page)).suggestedFilename()).toBe('Logo.png') // made of pixels, so PNG
  backend.calls.plan = () => plan([{ name: 'make_video', args: { name: 'Long', code: FILM.replace('DUR = 1', 'DUR = 60') } }])
  await ask(page, '/video a long film')
  await expect(page.locator('.made.wait [role=progressbar]')).toHaveAttribute('aria-valuenow', /\d/, { timeout: 30000 })
  await page.locator('.made.wait').getByRole('button', { name: 'Stop' }).click()
  await expect(page.locator('.msg.assistant').last()).toContainText('Stopped.')
  await expect(page.locator('.make-frame')).toHaveCount(0)
})

test('the picture drawn in one answer goes on a slide in the next', async ({ page }) => {
  const backend = await mockBackend(page)
  await open(page)
  backend.calls.plan = () => plan([{ name: 'draw_picture', args: { name: 'Badge', code: 'const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.id = "stage"; s.setAttribute("viewBox", "0 0 100 100"); document.body.replaceChildren(s)\nwindow.render = () => { s.innerHTML = \'<circle cx="50" cy="50" r="40" fill="#1f7a4a"/>\' }' } }])
  await ask(page, 'Draw a green badge')
  await expect(made(page).locator('img')).toBeVisible()
  backend.calls.plan = () => plan([{ name: 'make_deck', args: { name: 'Badge talk', slides: [{ layout: 'content', title: 'Our badge', bullets: ['It is green'], picture: 'open' }] } }], 'On the slide.')
  await ask(page, 'Make slides with this badge')
  await expect(made(page).locator('.made-stage img')).toBeVisible()
  const file = await bytes(await save(page))
  expect(file.toString('latin1')).toContain('ppt/media/')
})
