// A one-time sign-in token for CI account 1 or 2, issued for this repository's GitHub OIDC token.
const API = 'https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-app/'

export async function signInLink(account) {
  const id = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + '&audience=ocade-app', {
    headers: { Authorization: 'Bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN }
  }).then(r => r.json())
  const reply = await fetch(API + 'ci-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + id.value },
    body: JSON.stringify({ account })
  })
  if (!reply.ok) throw new Error('ci-session ' + reply.status + ' ' + (await reply.text()))
  const { token_hash } = await reply.json()
  return '/app?type=magiclink&token_hash=' + encodeURIComponent(token_hash)
}

/** A solid red PNG, built by hand so the test has no image dependency. */
export async function redPng(size = 64) {
  const { deflateSync, crc32 } = await import('node:zlib')
  const chunk = (type, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(type, 4)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])))
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => (i % 3 ? 0 : 255))])
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ])
}

// A first sign-in asks to accept the terms, then offers a tour (app/onboard.js). The cloud accounts answer
// both the way a person would, so the journeys that follow start from the app itself.
export async function onboard(page) {
  const terms = page.locator('#terms-dialog')
  if (await terms.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await page.locator('#terms-agree').check()
    await page.locator('#terms-accept').click()
    await terms.waitFor({ state: 'hidden' })
  }
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) await skip.click()
}
