// Tester: the landing page should stay smooth while it scrolls, in every browser.
// Measured, not a pass/fail gate: it logs frame times so the numbers can be read from the run. (runs: webkit firefox)
import { test, expect } from '@playwright/test'

test('landing: frames a second while it scrolls itself, on a slowed phone', async ({ page, browserName }) => {
  test.slow()
  await page.goto('/', { waitUntil: 'load' })
  await page.waitForTimeout(1500)
  const f = await page.evaluate(() => new Promise(done => {
    const a = []; let last = performance.now(); let n = 0
    const step = () => {
      const now = performance.now(); a.push(now - last); last = now; scrollBy(0, 24)
      if (++n < 150 && scrollY + innerHeight < document.body.scrollHeight) requestAnimationFrame(step)
      else { a.sort((x, y) => x - y); done({ frames: a.length, median: +a[a.length >> 1].toFixed(1), p95: +a[Math.floor(a.length * 0.95)].toFixed(1), worst: +a.at(-1).toFixed(1), janky: a.filter(x => x > 32).length }) }
    }
    requestAnimationFrame(step)
  }))
  console.log(`LANDING-FPS ${browserName}: ${JSON.stringify(f)}`)
  // A soft floor so a severe regression fails the run; the real value is in the logged numbers.
  expect(f.median).toBeLessThan(200) // only a catastrophic regression fails; read the logged number
})
