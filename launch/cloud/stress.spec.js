// Stress run against the live https://ocade.in: bursts of parallel requests for every page and bundle,
// then a signed-in session that hammers Image Studio (big picture, many history steps), Office and MADEE,
// and switches between them repeatedly. It fails on any HTTP error, page error, slow burst or runaway memory.
import { test, expect } from '@playwright/test'
import { onboard, signInLink } from './session.mjs'

const ACCOUNT = Number(process.env.CI_ACCOUNT_BASE || 1)
const ASSETS = ['/', '/app', '/privacy', '/docs/', '/app.js', '/app.css', '/app-code.js', '/app-lib/three.js',
  '/app-pdf.js', '/sw.js', '/manifest.webmanifest', '/investor-assets/release.txt']

test('burst: 5 rounds of every page and bundle in parallel, all 200 and quick', async ({ request }) => {
  const times = []
  for (let round = 0; round < 5; round++) {
    await Promise.all(ASSETS.flatMap(path => [0, 1].map(async () => {
      const start = Date.now()
      const reply = await request.get(path, { maxRedirects: 5 })
      times.push(Date.now() - start)
      expect(reply.status(), path).toBe(200)
    })))
  }
  times.sort((a, b) => a - b)
  const p95 = times[Math.floor(times.length * 0.95)]
  console.log(`burst: ${times.length} requests, median ${times[times.length >> 1]} ms, p95 ${p95} ms`)
  expect(p95).toBeLessThan(8000)
})

test('signed in: heavy Studio, Office and MADEE work and 10 rounds of switching', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  // A sign-in link is honoured only in the browser that asked for it (see site.spec.js signIn).
  const link = await signInLink(ACCOUNT + 1)
  await page.goto('/app')
  await page.evaluate(() => localStorage.setItem('ocade.pendingOtp', String(Date.now())))
  await page.goto(link)
  await onboard(page)
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 })

  // Image Studio: a 2048 x 2048 picture and 60 history steps of full-picture pixel work.
  await page.evaluate(() => localStorage.setItem('ocade.studio.mode', 'pro'))
  await page.goto('/app#/studio')
  await expect(page.locator('.studio-canvas')).toBeVisible({ timeout: 60000 })
  const studio = await page.evaluate(() => {
    const S = document.querySelector('#page').studio
    const c = document.createElement('canvas')
    c.width = c.height = 2048
    const g = c.getContext('2d')
    Object.assign(S.doc, { width: 2048, height: 2048, active: 0, selection: null, layers: [{ ...S.doc.layers[0], canvas: c, v: 1 }] })
    const start = performance.now()
    for (let i = 0; i < 60; i++) {
      const data = g.getImageData(0, 0, 2048, 2048)
      for (let p = 0; p < data.data.length; p += 4) { data.data[p] = (p + i) & 255; data.data[p + 3] = 255 }
      g.putImageData(data, 0, 0)
      S.doc.layers[0].v++
      S.commit('Stress ' + i)
    }
    S.fit()
    return { ms: Math.round(performance.now() - start), heap: performance.memory?.usedJSHeapSize || 0 }
  })
  console.log(`studio: 60 steps on 2048² in ${studio.ms} ms, heap ${Math.round(studio.heap / 1e6)} MB`)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.studio-canvas')).toBeVisible({ timeout: 30000 })

  // Office and MADEE open and render after the Studio load.
  for (const [route, ready] of [['/app#/business', '.office-home'], ['/app#/code', '.cm-editor, .mwelcome, .madee']]) {
    await page.goto(route)
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 60000 })
  }

  // Ten rounds of switching between the three heavy sections in one tab.
  for (let i = 0; i < 10; i++) {
    for (const hash of ['#/studio', '#/business', '#/code']) {
      await page.evaluate(h => { location.hash = h }, hash)
      await page.waitForTimeout(400)
    }
  }
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize || 0)
  console.log(`after switching: heap ${Math.round(heap / 1e6)} MB`)
  if (heap) expect(heap).toBeLessThan(1.5e9)
  expect(errors).toEqual([])
})
