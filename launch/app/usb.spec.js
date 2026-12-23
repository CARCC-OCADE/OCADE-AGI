// The Android phone by USB page (usb.js, usb-adb.js). Part A talks real ADB packets to a stand-in phone inside the page.
// Part B is the same page against a real Android: ADB_TCP="host:port" names its adbd.
import { test, expect } from '@playwright/test'
import { connect } from 'node:net'
import { mockBackend } from './mock.js'

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-desktop', 'phones by cable are controlled from Chrome') })

const SECRET = 'hunter2-secret'
const node = (attrs, bounds) => `<node ${Object.entries({ text: '', 'content-desc': '', class: 'android.view.View', clickable: 'false', focusable: 'false', password: 'false', ...attrs, bounds }).map(([k, v]) => `${k}="${v}"`).join(' ')} />`
const SCREEN = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${[
  node({ text: 'Welcome back', class: 'android.widget.TextView' }, '[0,100][720,200]'),
  node({ text: 'Sign in', class: 'android.widget.Button', clickable: 'true' }, '[100,600][621,701]'),
  node({ text: SECRET, class: 'android.widget.EditText', focusable: 'true', password: 'true' }, '[0,400][720,500]'),
  node({ text: 'सेटिंग्स', class: 'android.widget.Button', clickable: 'true' }, '[0,800][720,960]')
].join('')}</hierarchy>UI hierchary dumped to: /dev/tty\n`

/** Runs in the page: the phone's side of ADB (adbd), with one screen of 720 x 1600 and a blue picture. */
function standInPhone(screen) {
  const [CNXN, AUTH, OPEN, OKAY, WRTE, CLSE] = [0x4e584e43, 0x48545541, 0x4e45504f, 0x59414b4f, 0x45545257, 0x45534c43]
  const [enc, dec] = [new TextEncoder(), new TextDecoder()]
  const phone = (globalThis.standIn = { ran: [], key: '', closed: false })
  const picture = async () => {
    const c = new OffscreenCanvas(72, 160)
    const paint = c.getContext('2d')
    paint.fillStyle = 'rgb(30, 144, 255)'
    paint.fillRect(0, 0, 72, 160)
    return new Uint8Array(await (await c.convertToBlob()).arrayBuffer())
  }
  const answer = command => command === 'wm size' ? enc.encode('Physical size: 720x1600\n')
    : command === 'uiautomator dump /dev/tty' ? enc.encode(screen)
      : command === 'screencap -p' ? picture()
        : new Uint8Array(0) // input prints nothing; screenrecord ends at once, so the page falls back to pictures
  const open = async () => {
    let out
    let last = 0
    const sockets = new Set()
    const send = (command, arg0, arg1, payload = new Uint8Array(0)) => phone.closed || out.enqueue({ command, arg0, arg1, payload, checksum: payload.reduce((a, b) => a + b, 0), magic: command ^ 0xffffffff })
    const run = async (id, peer, command) => {
      sockets.add(id)
      phone.ran.push(command)
      send(OKAY, id, peer)
      const body = await answer(command)
      await new Promise(r => setTimeout(r)) // the open is acknowledged before output arrives, as over a cable
      if (!sockets.has(id)) return
      if (body.length) return send(WRTE, id, peer, body)
      sockets.delete(id)
      send(CLSE, id, peer)
    }
    const take = ({ command, arg0, arg1, payload }) => {
      if (command === CNXN || (command === AUTH && arg0 === 2)) send(AUTH, 1, 0, crypto.getRandomValues(new Uint8Array(20))) // no key is known yet
      else if (command === AUTH) { // the person selects Allow on the phone
        phone.key = dec.decode(payload)
        send(CNXN, 0x01000001, 1 << 20, enc.encode('device::ro.product.name=standin;ro.product.model=Stand In;ro.product.device=standin;features=shell_v2,cmd'))
      } else if (command === OPEN) run(++last, arg0, dec.decode(payload).replace(/\0$/, '').replace(/^exec:/, ''))
      else if ((command === OKAY || command === CLSE) && sockets.delete(arg1)) send(CLSE, arg1, arg0)
    }
    phone.closed = false
    return {
      readable: new ReadableStream({ start(c) { out = c }, cancel() { phone.closed = true } }),
      writable: new WritableStream({ write: chunk => chunk.tryConsume(take), close() { phone.closed = true } })
    }
  }
  globalThis.__ocadePhone = { name: 'Stand In', serial: 'standin-1', open }
}

const toast = page => page.locator('#notice')
const bar = page => page.locator('#page .control-bar')
const screen = page => page.locator('canvas.phone-screen')
const listed = page => page.locator('.phone-elements').getByRole('button')
/** The colour in the middle of the live picture; [0, 0, 0, 0] until one is drawn. */
const middle = page => screen(page).evaluate(c => [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data])
const input = page => page.evaluate(() => standIn.ran.filter(c => c.startsWith('input ')))
async function start(page) {
  await page.goto('/app#/usb')
  await page.getByRole('button', { name: 'Choose phone' }).click()
}
async function control(page) {
  await mockBackend(page)
  await page.addInitScript(standInPhone, SCREEN)
  await start(page)
  await expect(bar(page)).toContainText('Controlling Stand In')
  await expect(listed(page)).toHaveCount(4)
  await expect.poll(() => middle(page)).toEqual([30, 144, 255, 255])
}

test('without USB in the browser the page says so and offers the other way', async ({ page }) => {
  await mockBackend(page)
  await page.addInitScript(() => { delete Navigator.prototype.usb })
  await page.goto('/app#/usb')
  await expect(page.locator('#page')).toContainText('This browser cannot use USB')
  await expect(page.locator('#page')).toContainText('Open this page in Chrome or Edge on a computer')
  await expect(page.locator('#page').getByRole('link', { name: 'Connect by signing in' })).toHaveAttribute('href', '#/devices')
  await expect(page.getByRole('button', { name: 'Choose phone' })).toHaveCount(0)
})
test('the steps and the warning come first; a phone that does not connect says what to try', async ({ page }) => {
  await mockBackend(page)
  await page.addInitScript(() => { globalThis.__ocadePhone = { name: 'Stand In', serial: 's', open: async () => { throw new Error(globalThis.why) } } })
  await page.goto('/app#/usb')
  const steps = page.locator('#page ol.steps li')
  await expect(steps).toHaveCount(4)
  await expect(steps.nth(0)).toContainText('tap Build number seven times')
  await expect(steps.nth(1)).toContainText('turn on USB debugging')
  await expect(page.locator('#page .banner')).toContainText('full control of the phone')
  // The first is what the USB library says when Android Studio holds the phone.
  for (const [why, says] of [['The device is already in used by another program', 'Another program is using this phone'], ['no answer', 'The phone did not connect. Unlock it']]) {
    await page.evaluate(why => { globalThis.why = why }, why)
    await page.getByRole('button', { name: 'Choose phone' }).click()
    await expect(toast(page)).toContainText(says)
    await expect(page.getByRole('button', { name: 'Choose phone' })).toBeEnabled()
  }
})
test('connects with its own key, lists the screen, draws it, and never shows a password', async ({ page }) => {
  await control(page)
  expect(await page.evaluate(() => standIn.key)).toMatch(/^[A-Za-z0-9+/=]{100,} OCADE@127\.0\.0\.1\0?$/)
  await expect(listed(page).filter({ hasText: 'सेटिंग्स' })).toBeEnabled()
  await expect(listed(page).filter({ hasText: 'Welcome back' })).toBeDisabled()
  await expect(listed(page).filter({ hasText: 'Password (type it on the phone)' })).toBeVisible()
  expect(await page.content()).not.toContain(SECRET)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(SECRET)
})
test('an element, a tap, a swipe and the keys reach the phone exactly', async ({ page }) => {
  await control(page)
  await listed(page).filter({ hasText: 'Sign in' }).click()
  await expect.poll(() => input(page)).toEqual(['input tap 361 651']) // middle of [100,600][621,701], rounded
  await expect.poll(() => page.evaluate(() => standIn.ran.filter(c => c.startsWith('uiautomator')).length)).toBe(2) // read again by itself
  await expect(listed(page)).toHaveCount(4)
  await listed(page).filter({ hasText: 'सेटिंग्स' }).click()
  await expect.poll(async () => (await input(page)).at(-1)).toBe('input tap 360 880')

  await screen(page).scrollIntoViewIfNeeded()
  const box = await screen(page).boundingBox()
  const point = (x, y) => [box.x + box.width * x, box.y + box.height * y]
  const near = (got, want) => got.forEach((n, i) => expect(Math.abs(n - want[i]), `${got} is not ${want}`).toBeLessThanOrEqual(4))
  await page.mouse.click(...point(0.5, 0.25))
  await expect.poll(async () => (await input(page)).length).toBe(3)
  const tap = /^input tap (\d+) (\d+)$/.exec((await input(page)).at(-1))
  near(tap.slice(1).map(Number), [360, 400])
  await page.mouse.move(...point(0.5, 0.75))
  await page.mouse.down()
  await page.mouse.move(...point(0.5, 0.25), { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await input(page)).length).toBe(4)
  const swipe = /^input swipe (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec((await input(page)).at(-1)).slice(1).map(Number)
  near(swipe.slice(0, 4), [360, 1200, 360, 400])
  expect(swipe[4]).toBeGreaterThanOrEqual(30)
  expect(swipe[4]).toBeLessThanOrEqual(3000)

  for (const name of ['Back', 'Home', 'Recent apps']) await page.locator('.phone-keys').getByRole('button', { name }).click()
  await expect.poll(async () => (await input(page)).slice(4)).toEqual(['input keyevent 4', 'input keyevent 3', 'input keyevent 187'])
})
test('typing keeps spaces, quotes, % and shell signs as they are', async ({ page }) => {
  await control(page)
  const box = page.getByLabel('Text to type')
  await box.fill(`it's "50%sure" $HOME; ok`)
  await page.getByRole('button', { name: 'Send to phone' }).click()
  await expect.poll(() => input(page)).toEqual([`input text 'it'\\''s%s"50'`, `input text '%'`, `input text 'sure"%s$HOME;%sok'`])
  await expect(box).toHaveValue('')
  await box.fill('नमस्ते')
  await page.getByRole('button', { name: 'Send to phone' }).click()
  await expect(toast(page)).toContainText('The phone accepts only plain letters')
  await expect(box).toHaveValue('नमस्ते') // what was typed is not lost
  expect(await input(page)).toHaveLength(3)
  // Straight into the picture: letters may travel in more than one piece, then Enter and Backspace as keys.
  await screen(page).focus()
  await page.keyboard.type('hi you')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Backspace')
  await expect.poll(async () => (await input(page)).at(-1)).toBe('input keyevent 67')
  const sent = (await input(page)).slice(3)
  expect(sent.filter(c => c.startsWith('input text')).map(c => /^input text '(.*)'$/.exec(c)[1]).join('')).toBe('hi%syou')
  expect(sent.slice(-2)).toEqual(['input keyevent 66', 'input keyevent 67'])
})
test('Pause blocks every action, Resume brings control and the picture back', async ({ page }) => {
  await control(page)
  await bar(page).getByRole('button', { name: 'Pause' }).click()
  await expect(bar(page)).toContainText('Paused: Stand In')
  await listed(page).filter({ hasText: 'Sign in' }).click()
  await expect(toast(page)).toContainText('Paused. Select Resume to go on.')
  await page.locator('.phone-keys').getByRole('button', { name: 'Home' }).click()
  await screen(page).click()
  await page.getByLabel('Text to type').fill('no')
  await page.getByRole('button', { name: 'Send to phone' }).click()
  await bar(page).getByRole('button', { name: 'Resume' }).click()
  await expect(bar(page)).toContainText('Controlling Stand In')
  await page.locator('.phone-keys').getByRole('button', { name: 'Back' }).click()
  await expect.poll(() => input(page)).toEqual(['input keyevent 4']) // nothing pressed while paused was sent later either
  await expect.poll(() => middle(page)).toEqual([30, 144, 255, 255])
})
test('Paused stays Paused after looking at another page', async ({ page }) => {
  await control(page)
  await bar(page).getByRole('button', { name: 'Pause' }).click()
  await page.goto('/app#/library')
  await expect(bar(page)).toHaveCount(0)
  await page.goto('/app#/usb')
  await expect(bar(page)).toContainText('Paused: Stand In')
  await expect(bar(page).getByRole('button', { name: 'Resume' })).toBeVisible()
})
test('Stop ends control, says so, and leaves the phone alone', async ({ page }) => {
  await control(page)
  await bar(page).getByRole('button', { name: 'Stop' }).click()
  await expect(toast(page)).toContainText('Stopped. The phone is no longer controlled.')
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose phone' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => standIn.closed)).toBe(true)
  await page.goto('/app#/library')
  await page.goto('/app#/usb')
  await expect(page.getByRole('button', { name: 'Choose phone' })).toBeVisible()
})

/** Runs in the page: ADB packets over the test's TCP bridge, 24-byte little-endian header and then the payload. */
function bridgedPhone() {
  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const text = data => { let s = ''; for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192)); return btoa(s) }
  const join = parts => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length } return all }
  globalThis.__ocadePhone = { name: 'Android', serial: 'tcp', open: async () => {
    await adbOpen()
    let rest = new Uint8Array(0)
    const need = async n => { // null when the phone closed the connection
      const parts = [rest]
      let have = rest.length
      while (have < n) {
        const more = await adbRead()
        if (more === null) return null
        parts.push(bytes(more))
        have += parts.at(-1).length
      }
      const all = join(parts)
      rest = all.slice(n)
      return all.slice(0, n)
    }
    return {
      readable: new ReadableStream({
        async pull(controller) {
          const head = await need(24)
          if (!head) return controller.close()
          const v = new DataView(head.buffer)
          const payload = await need(v.getUint32(12, true))
          if (!payload) return controller.close()
          controller.enqueue({ command: v.getUint32(0, true), arg0: v.getUint32(4, true), arg1: v.getUint32(8, true), checksum: v.getUint32(16, true), magic: v.getInt32(20, true), payload })
        }
      }, { highWaterMark: 0 }),
      writable: new WritableStream({
        write: chunk => chunk.tryConsume(async p => {
          const head = new DataView(new ArrayBuffer(24))
          ;[p.command, p.arg0, p.arg1, p.payload.length, p.checksum, p.magic].forEach((n, i) => head.setUint32(i * 4, n, true))
          await adbWrite(text(join([new Uint8Array(head.buffer), p.payload])))
        }),
        close: () => adbClose()
      })
    }
  } }
}
test('a real Android: read the screen, open something, see it live, Stop', async ({ page }) => {
  test.skip(!process.env.ADB_TCP, 'ADB_TCP="host:port" names a real phone\'s adbd')
  test.setTimeout(240000)
  const [host, port] = process.env.ADB_TCP.split(':')
  // The page may not open sockets itself (its CSP), so bytes go through the test.
  let socket, chunks
  await page.exposeBinding('adbOpen', () => new Promise((done, fail) => {
    socket = connect(Number(port), host, () => { socket.off('error', fail); socket.on('error', () => {}); chunks = socket[Symbol.asyncIterator](); done() })
    socket.once('error', fail)
  }))
  await page.exposeBinding('adbRead', () => chunks.next().then(c => (c.done ? null : c.value.toString('base64')), () => null))
  await page.exposeBinding('adbWrite', (_, data) => new Promise((done, fail) => socket.write(Buffer.from(data, 'base64'), e => (e ? fail(e) : done()))))
  await page.exposeBinding('adbClose', () => { socket.destroy() })
  await mockBackend(page)
  await page.addInitScript(bridgedPhone)
  await start(page)
  await expect(bar(page)).toContainText('Controlling Android', { timeout: 60000 })
  await expect.poll(async () => (await middle(page))[3], { timeout: 60000, message: 'live picture' }).toBe(255)

  await page.locator('.phone-keys').getByRole('button', { name: 'Home' }).click()
  const app = listed(page).filter({ hasText: /^(Phone|Messages|Messaging|Chrome|Browser|Settings|Photos|Gallery|Camera|Contacts|Play Store)/ }).and(page.locator(':enabled')).first()
  const read = page.getByRole('button', { name: 'Read again' })
  await expect(async () => { await read.click(); await expect(app).toBeVisible({ timeout: 15000 }) }).toPass({ timeout: 90000 })
  const before = await listed(page).allTextContents()
  await app.click()
  // Another screen, not only a new clock minute: most of what was listed is gone.
  await expect(async () => {
    await read.click()
    await expect(listed(page).first()).toBeVisible({ timeout: 15000 })
    const now = await listed(page).allTextContents()
    expect(before.filter(t => now.includes(t)).length).toBeLessThan(before.length / 2)
  }).toPass({ timeout: 90000 })
  await page.locator('.phone-keys').getByRole('button', { name: 'Home' }).click()
  await bar(page).getByRole('button', { name: 'Stop' }).click()
  await expect(toast(page)).toContainText('Stopped. The phone is no longer controlled.')
  await expect.poll(() => socket.destroyed).toBe(true)
})
