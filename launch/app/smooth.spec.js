// How the app feels: 60 pictures a second while something moves, nothing jumps while a page loads, and a press shows
// at once. Prints what it measured.
import { test, expect } from '@playwright/test'
import { mockBackend, USER } from './mock.js'

const VIEWS = ['online', 'offline', 'control', 'library', 'recipes', 'files', 'projects', 'devices', 'permissions', 'activity', 'skills', 'usb', 'apps', 'code', 'studio', 'business', 'study', 'create', 'settings/general', 'settings/appearance', 'settings/usage']
const CHAT = ['online', 'offline', 'control']
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } }

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-desktop', 'timed in Chrome, at its own sizes') })

const median = all => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]
const shown = async (page, view) => {
  await expect(page.locator(CHAT.includes(view) ? '#chat-view' : '#page')).toBeVisible()
  if (view === 'code') await expect(page.locator('.madee .cm-editor').first()).toBeVisible({ timeout: 30000 })
}
/** Resolves once every running transition and animation with an end has ended. */
const still = page => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.timeline === document.timeline && a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))))
/** Times every frame while `act` runs. */
async function smooth(page, what, act) {
  await page.evaluate(() => {
    const at = (globalThis.frames = [])
    const tick = now => { at.push(now); globalThis.frameLoop = requestAnimationFrame(tick) }
    globalThis.frameLoop = requestAnimationFrame(tick)
  })
  await act()
  const at = await page.evaluate(() => { cancelAnimationFrame(frameLoop); return frames })
  const gaps = at.slice(1).map((t, i) => t - at[i])
  expect(gaps.length, what + ': too few frames to judge').toBeGreaterThan(20)
  console.log(`SMOOTH ${what}: median ${median(gaps).toFixed(1)} ms, slowest ${Math.max(...gaps).toFixed(1)} ms, ${gaps.length} frames`)
  expect.soft(median(gaps), what).toBeLessThanOrEqual(17.5)
}
const PART = 'Here is a **plan** with a table and some code:\n\n- first step\n- second step\n\n```js\nfor (const n of [1, 2, 3]) console.log(n)\n```\n\n| day | work |\n|---|---|\n| Mon | write |\n| Tue | check |\n\n' + 'A longer paragraph that wraps over a few lines on a phone. '.repeat(5)

for (const [size, viewport] of Object.entries(SIZES)) test.describe(size, () => {
  test.use({ viewport })

  test('60 fps: long chat, sidebar, palette, dialogs and pages', async ({ page }) => {
    test.setTimeout(240000)
    await mockBackend(page)
    await page.addInitScript(([id, text]) => {
      const now = Date.now()
      const messages = Array.from({ length: 160 }, (_, i) => ({ id: 'm-' + i, role: i % 2 ? 'assistant' : 'user', text: i % 2 ? text : 'Question ' + i, at: now }))
      localStorage.setItem(`ocade.v2.${id}.convos`, JSON.stringify([{ id: 'long', mode: 'online', title: 'Long chat', created: now, updated: now, messages }]))
    }, [USER.id, PART])
    await page.goto('/app#/online/long')
    await expect(page.locator('#messages .msg')).toHaveCount(160)
    await still(page)
    const scroller = page.locator('#scroller')
    expect(await scroller.evaluate(n => n.scrollHeight / n.clientHeight)).toBeGreaterThan(10)
    await scroller.hover({ position: { x: 100, y: 200 } })
    const top = () => scroller.evaluate(n => n.scrollTop)
    await smooth(page, `scrolling a long chat, ${size}`, async () => {
      while ((await top()) > 0) await page.mouse.wheel(0, -400)
    })
    await page.goto('/app#/online')
    await shown(page, 'online')
    const shell = page.locator('#app')
    await smooth(page, `sidebar, ${size}`, async () => {
      for (let i = 0; i < 8; i++) {
        if (size === 'phone') {
          await page.getByRole('button', { name: 'Open sidebar' }).click()
          await expect(shell).toHaveClass(/drawer/)
          await still(page)
          await page.locator('.scrim').click({ position: { x: viewport.width - 10, y: 400 } })
          await expect(shell).not.toHaveClass(/drawer/)
        } else {
          await page.getByRole('button', { name: 'Close sidebar' }).click()
          await expect(shell).toHaveClass(/collapsed/)
          await still(page)
          await page.getByRole('button', { name: 'Open sidebar' }).click()
          await expect(shell).not.toHaveClass(/collapsed/)
        }
        await still(page)
      }
    })
    await smooth(page, `command palette, ${size}`, async () => {
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press('Control+k')
        await expect(page.locator('#palette')).toBeVisible()
        await still(page)
        await page.keyboard.press('Escape')
        await expect(page.locator('#palette')).toBeHidden()
        await still(page)
      }
    })
    await page.goto('/app#/projects')
    await smooth(page, `question dialog, ${size}`, async () => {
      for (let i = 0; i < 30; i++) {
        await page.getByRole('button', { name: 'New project' }).click()
        await expect(page.locator('#ask-dialog')).toBeVisible()
        await still(page)
        await page.keyboard.press('Escape')
        await expect(page.locator('#ask-dialog')).toBeHidden()
        await still(page)
      }
    })
    await smooth(page, `switching pages, ${size}`, async () => {
      for (const view of [...VIEWS, ...VIEWS]) {
        await page.evaluate(hash => { location.hash = hash }, '#/' + view)
        await shown(page, view)
        await expect(page.locator('body')).toHaveAttribute('data-view', view.split('/')[0])
        await still(page)
      }
    })
  })

  test('nothing jumps while a page loads', async ({ page }) => {
    test.setTimeout(240000)
    await mockBackend(page)
    await page.addInitScript(() => {
      globalThis.shifts = []
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) shifts.push({ value: e.value, moved: e.sources.map(s => s.node?.id || s.node?.className || s.node?.nodeName).join(', ') })
      }).observe({ type: 'layout-shift', buffered: true })
    })
    const jumpy = []
    for (const view of VIEWS) {
      await page.goto('about:blank') // a new hash alone would not load the page again
      await page.goto('/app#/' + view)
      await shown(page, view)
      await expect(page.locator('.skeleton:visible, .spinner:visible')).toHaveCount(0)
      await still(page)
      // Late content (devices, usage, notices) arrives after the page: wait until nothing changed for 500 ms.
      const shifts = await page.evaluate(() => new Promise(done => {
        let timer
        const again = () => { clearTimeout(timer); timer = setTimeout(() => { watch.disconnect(); requestAnimationFrame(() => requestAnimationFrame(() => done(shifts))) }, 500) }
        const watch = new MutationObserver(again)
        watch.observe(document.body, { subtree: true, childList: true, attributes: true })
        again()
      }))
      const total = shifts.reduce((n, s) => n + s.value, 0)
      console.log(`SHIFT ${view}, ${size}: ${total.toFixed(4)}`)
      if (total >= 0.05) jumpy.push(`${view} ${total.toFixed(3)}: ${shifts.map(s => s.moved).join(' / ')}`)
    }
    expect(jumpy).toEqual([])
  })

  test('a press shows within a tenth of a second', async ({ page }) => {
    await mockBackend(page, { notices: [{ id: 'n-1', title: 'New release', body: 'Faster', level: 'info', created_at: new Date().toISOString() }] })
    // From the moment of the press to the frame that shows the first change.
    await page.addInitScript(() => {
      globalThis.taps = []
      addEventListener('click', e => {
        if (!globalThis.armed) return
        globalThis.armed = false
        const watch = new MutationObserver(() => { watch.disconnect(); requestAnimationFrame(() => taps.push(performance.now() - e.timeStamp)) })
        watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
      }, true)
    })
    await page.goto('/app#/online')
    await shown(page, 'online')
    const button = name => page.getByRole('button', { name })
    const escape = async () => { await page.keyboard.press('Escape'); await expect(page.locator('#menu')).toBeHidden() }
    const presses = [
      ['theme', page.getByRole('menuitem', { name: /^(Dark|Light) mode$/ }), { before: async () => {
        if (size === 'phone' && !(await page.locator('#app.drawer').count())) { await button('Open sidebar').click(); await still(page) }
        await page.locator('#profile').click()
      } }],
      ['web search', page.getByRole('menuitemcheckbox', { name: 'Search the web' }), { before: () => page.locator('#attach').click() }],
      ['temporary chat', page.getByRole('menuitemcheckbox', { name: 'Temporary chat' }), { before: () => page.locator('#attach').click() }],
      ['tools', page.locator('#attach'), { after: escape }],
      ['model menu', page.locator('#model'), { after: escape }],
      ['notifications', page.locator('#bell'), { after: escape }],
      ['send', page.locator('#send'), {
        before: async () => { await page.goto('/app#/online'); await expect(page.locator('#messages .msg')).toHaveCount(0); await page.locator('#prompt').fill('Hello') },
        after: () => expect(page.locator('.msg.assistant table')).toBeVisible()
      }],
      ...(size === 'phone' ? [['sidebar', button('Open sidebar'), { after: async () => { await page.locator('.scrim').click({ position: { x: viewport.width - 10, y: 400 } }); await still(page) } }]]
        : [['new chat', page.locator('#new-chat')], ['profile menu', page.locator('#profile'), { after: escape }],
          ['search', page.locator('[data-action=search]'), { after: async () => { await page.keyboard.press('Escape'); await expect(page.locator('#palette')).toBeHidden() } }],
          ['sidebar', button('Close sidebar'), { after: async () => { await button('Open sidebar').click(); await still(page) } }]])
    ]
    for (const [name, target, { before, after } = {}] of presses) {
      const times = []
      for (let i = 0; i < 20; i++) {
        await before?.()
        await page.evaluate(() => { taps.length = 0; globalThis.armed = true })
        await target.click()
        times.push(await (await page.waitForFunction(() => taps[0])).jsonValue())
        await after?.()
      }
      console.log(`TAP ${name}, ${size}: median ${median(times).toFixed(1)} ms, slowest ${Math.max(...times).toFixed(1)} ms, ${times.length} runs`)
      expect.soft(median(times), name).toBeLessThan(100)
    }
  })
})
