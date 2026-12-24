// WCAG 2.2 AA on every view (axe), keyboard-only use, reduced motion, doubled text and the Indian languages.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockBackend } from './mock.js'

const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8')
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PAGES = ['online', 'offline', 'control', 'library', 'recipes', 'files', 'projects', 'memory', 'devices', 'permissions', 'activity', 'activity/time', 'skills', 'skills/automations', 'skills/files', 'apps',
  'code', 'studio', 'business', 'study', 'create', 'settings']
const CHAT = ['online', 'offline', 'control']
const PHONE = { width: 390, height: 844 }
const LAPTOP = { width: 1280, height: 800 }

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-desktop', 'this file sets its own sizes') })

/** Loaded, drawn and standing still: nothing loading, no change for 300 ms (translation waits 120), no motion left. */
async function settled(page) {
  await expect(page.locator('.skeleton:visible, .spinner:visible')).toHaveCount(0)
  await page.evaluate(() => new Promise(done => {
    let timer
    const again = () => { clearTimeout(timer); timer = setTimeout(() => { watch.disconnect(); done() }, 300) }
    const watch = new MutationObserver(again)
    watch.observe(document.body, { subtree: true, childList: true, characterData: true })
    again()
  }))
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.timeline === document.timeline && a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))))
}
async function open(page, view) {
  await page.goto('/app#/' + view)
  await expect(page.locator(CHAT.includes(view) ? '#chat-view' : '#page')).toBeVisible()
  if (view === 'code') await expect(page.locator('.madee .cm-editor').first()).toBeVisible({ timeout: 30000 })
  await settled(page)
}
/** Every page, then every settings section the app itself lists. */
async function everyView(page) {
  await open(page, 'settings')
  const links = list => list.evaluateAll(all => all.map(a => a.getAttribute('href').slice(2)))
  const places = await links(page.locator('.settings-nav a'))
  expect(places).toHaveLength(8)
  const sections = []
  for (const place of places) {
    await page.goto('/app#/' + place)
    await expect(page.locator('.settings-nav [aria-current=page]')).toHaveAttribute('href', '#/' + place)
    const tabs = await links(page.locator('.settings-body [role=tab]'))
    sections.push(...(tabs.length ? tabs : [place]))
  }
  // Every part by name: one that disappears from the menu fails here instead of going unchecked.
  expect(sections.map(s => s.split('/').pop())).toEqual(['general', 'language', 'notifications', 'appearance', 'accessibility', 'personalization', 'memory', 'privacy', 'data', 'account', 'usage', 'subscription', 'keys', 'offline', 'control', 'help', 'shortcuts', 'about'])
  return [...PAGES, ...sections]
}
/** What axe finds, as [view, rule, element]. */
async function audit(page, view) {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(AXE)
  return page.evaluate(async ([view, values]) => {
    // Frames hold pages people made, not the app.
    const { violations } = await axe.run(document, { runOnly: { type: 'tag', values }, rules: { 'target-size': { enabled: true } }, resultTypes: ['violations'], iframes: false })
    return violations.flatMap(v => v.nodes.map(n => [view, v.id, n.target.join(' ')].join(' | ')))
  }, [view, TAGS])
}
const waiting = backend => backend.tasks.unshift({ id: 'task-9', goal: 'Send the report', status: 'running', form: { id: 'f-1', kind: 'approve', title: 'Allow OCADE to use outlook?', text: 'Press “Send”', app: 'outlook', fields: [] },
  answers: null, log: [], usage: {}, device_id: 'pc-1', created_at: new Date().toISOString() })
const connecting = page => page.route('**/functions/v1/ocade-app/link-offer', r => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ json: { claim: 'c'.repeat(40) }, headers: { 'access-control-allow-origin': '*' } }))
/** Too wide right now: the document, or a pane that holds a view (a bar that scrolls inside itself is fine). */
const tooWide = page => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.page, .scroller, .composer, .madee, .office, .dialog[open]')]
  .filter(e => e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1))
  .map(e => `${e.tagName}.${e.className} ${e.scrollWidth} > ${e.clientWidth}`))

for (const [size, viewport] of Object.entries({ phone: PHONE, laptop: LAPTOP })) for (const colorScheme of ['light', 'dark']) {
  test.describe(`${size}, ${colorScheme}`, () => {
    test.use({ viewport, colorScheme, hasTouch: size === 'phone' })
    test('WCAG 2.2 AA: every view', async ({ page }) => {
      test.setTimeout(300000)
      await mockBackend(page)
      const found = []
      for (const view of await everyView(page)) {
        await open(page, view)
        found.push(...await audit(page, view))
      }
      expect(found).toEqual([])
    })
    test('WCAG 2.2 AA: a chat, menus, dialogs and an approval', async ({ page }) => {
      const backend = await mockBackend(page)
      await connecting(page)
      const found = []
      const check = async name => { await settled(page); found.push(...await audit(page, name)) }
      await open(page, 'online')
      await page.locator('#prompt').fill('Hello')
      await page.locator('#send').click()
      await expect(page.locator('.msg.assistant table')).toBeVisible()
      await check('chat with an answer')
      await page.locator('#model').click()
      await expect(page.locator('#menu')).toBeVisible()
      await check('model menu')
      await page.keyboard.press('Escape')
      if (size === 'phone') {
        await page.getByRole('button', { name: 'Open sidebar' }).click()
        await expect(page.locator('#new-chat')).toBeInViewport()
        await check('sidebar drawer')
        await page.locator('.scrim').click({ position: { x: viewport.width - 10, y: 400 } })
      }
      await page.keyboard.press('Control+k')
      await expect(page.locator('#palette')).toBeVisible()
      await check('command palette')
      await page.keyboard.press('Escape')
      await open(page, 'projects')
      await page.getByRole('button', { name: 'New project' }).click()
      await expect(page.locator('#ask-dialog')).toBeVisible()
      await check('question dialog')
      await page.keyboard.press('Escape')
      await open(page, 'devices')
      await page.locator('#page').getByRole('button', { name: 'Connect a device' }).first().click()
      await expect(page.locator('#connect-dialog')).toBeVisible()
      await check('connect dialog')
      await page.keyboard.press('Escape')
      waiting(backend)
      await open(page, 'control')
      await expect(page.locator('#form-panel')).toBeVisible()
      await check('approval')
      expect(found).toEqual([])
    })
  })
}

test.describe('keyboard only', () => {
  test.use({ viewport: LAPTOP, reducedMotion: 'reduce' })
  test('Tab reaches every main control and the focus is always visible', async ({ page }) => {
    await mockBackend(page)
    await open(page, 'online')
    await page.locator('#prompt').fill('Hello') // Send is off while there is nothing to send
    await expect(page.locator('#send')).toBeEnabled()
    await page.evaluate(() => {
      document.activeElement.blur()
      const look = n => { const s = getComputedStyle(n); return [s.outlineStyle === 'none' || s.outlineWidth === '0px' ? '' : s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor].join(';') }
      const rest = new Map([...document.querySelectorAll('body *')].map(n => [n, look(n)]))
      const seen = new Set()
      globalThis.focused = () => {
        const n = document.activeElement
        if (n === document.body) return null
        if (seen.has(n)) return 'again'
        seen.add(n)
        const shown = [n, n.closest('.composer'), n.closest('label')].some(x => x && (rest.has(x) ? look(x) !== rest.get(x) : look(x)[0] !== ';'))
        const r = n.getBoundingClientRect()
        return { name: n.id || n.dataset.nav || n.ariaLabel || n.textContent.trim().slice(0, 40), shown, inside: r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }
      }
    })
    const stops = []
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => focused())
      if (at === 'again') break
      if (at) stops.push(at)
    }
    const names = stops.map(s => s.name)
    for (const name of ['new-chat', 'online', 'control', 'files', 'recipes', 'study', 'code', 'settings', 'profile', 'prompt', 'model', 'tools', 'mic', 'send']) expect(names).toContain(name)
    expect(names.some(n => ['file', 'attach', 'Attach files'].includes(n)), 'attaching a file').toBe(true)
    expect(stops.filter(s => !s.shown).map(s => s.name), 'focus not visible').toEqual([])
    expect(stops.filter(s => !s.inside).map(s => s.name), 'focus outside the screen').toEqual([])
  })
  test('dialogs keep the focus, close with Escape and give the focus back', async ({ page }) => {
    await mockBackend(page)
    await connecting(page)
    const through = async (opener, dialog) => {
      await opener.focus()
      await page.keyboard.press('Enter')
      await expect(dialog).toBeVisible()
      for (let i = 0; i < 15; i++) {
        // Leaving the last control goes through the browser's own bars (body), never to the page behind.
        expect(await dialog.evaluate(d => d.contains(document.activeElement) || document.activeElement === document.body), `Tab ${i}`).toBe(true)
        await page.keyboard.press(i < 10 ? 'Tab' : 'Shift+Tab')
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(opener).toBeFocused()
    }
    await open(page, 'online')
    await through(page.locator('[data-action=search]'), page.locator('#palette'))
    await open(page, 'projects')
    await through(page.getByRole('button', { name: 'New project' }), page.locator('#ask-dialog'))
    await open(page, 'devices')
    await through(page.locator('#page').getByRole('button', { name: 'Connect a device' }).first(), page.locator('#connect-dialog'))
  })
  test('menus open with Enter, move with the arrows and give the focus back', async ({ page }) => {
    await mockBackend(page)
    await open(page, 'online')
    for (const id of ['#profile', '#model']) {
      const opener = page.locator(id)
      await opener.focus()
      await page.keyboard.press('Enter')
      const items = page.locator('#menu [role=menuitem]:not(:disabled)')
      await expect(items.first()).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(items.nth(1)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.locator('#menu')).toBeHidden()
      await expect(opener).toBeFocused()
    }
  })
  test('the bell is there only with something to read, and its menu closes with Escape', async ({ page }) => {
    await mockBackend(page)
    await open(page, 'online')
    await expect(page.locator('#bell')).toBeHidden()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await mockBackend(page, { notices: [{ id: 'n1', title: 'A new version', body: 'It is faster.', level: 'info', created_at: new Date().toISOString() }] })
    await page.reload()
    await page.locator('#bell').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#menu')).toContainText('A new version')
    await page.keyboard.press('Escape')
    await expect(page.locator('#menu')).toBeHidden()
    await expect(page.locator('#bell')).toBeFocused()
  })
  test('the command palette runs a command without a mouse', async ({ page }) => {
    await mockBackend(page)
    await open(page, 'online')
    await page.keyboard.press('Control+k')
    await page.keyboard.type('Activity log')
    await expect(page.locator('#palette-results [aria-selected=true]')).toContainText('Activity log')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/activity$/)
  })
})
test('the phone sidebar takes the focus, closes with Escape and gives the focus back', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await mockBackend(page)
  await open(page, 'online')
  const opener = page.getByRole('button', { name: 'Open sidebar' })
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#app')).toHaveClass(/drawer/)
  await expect.poll(() => page.evaluate(() => document.querySelector('#sidebar').contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.locator('#app')).not.toHaveClass(/drawer/)
  await expect(opener).toBeFocused()
})
test('with reduced motion nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(PHONE)
  await mockBackend(page)
  await connecting(page)
  await open(page, 'online')
  const moving = () => page.evaluate(() => document.getAnimations().filter(a => a.effect.getComputedTiming().activeDuration > 1)
    .map(a => `${a.animationName || a.transitionProperty} on ${a.effect.target.id || a.effect.target.className}${a.effect.pseudoElement || ''}`))
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  expect(await moving(), 'sidebar').toEqual([])
  await page.locator('.scrim').click({ position: { x: PHONE.width - 10, y: 400 } })
  await page.keyboard.press('Control+k')
  await expect(page.locator('#palette')).toBeVisible()
  expect(await moving(), 'palette').toEqual([])
  await page.keyboard.press('Escape')
  await page.locator('#prompt').fill('Hello')
  await page.locator('#send').click()
  expect(await moving(), 'waiting for an answer').toEqual([])
  await expect(page.locator('.msg.assistant table')).toBeVisible()
  await open(page, 'devices')
  await page.locator('#page').getByRole('button', { name: 'Connect a device' }).first().click()
  await expect(page.locator('#connect-dialog')).toBeVisible()
  expect(await moving(), 'connect dialog').toEqual([])
})
test('text at 200% loses nothing on a phone', async ({ page }) => {
  test.setTimeout(240000)
  await page.setViewportSize(PHONE)
  await mockBackend(page)
  const views = await everyView(page)
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' }) // every text size is measured from the root
  const wide = []
  for (const view of views) {
    await open(page, view)
    for (const what of await tooWide(page)) wide.push(`${view}: ${what}`)
  }
  expect(await page.evaluate(() => [document.documentElement, document.body].map(e => getComputedStyle(e).fontSize))).toEqual(['32px', '30px'])
  expect(wide).toEqual([])
})

// Interface words of each language, short to long. The stand-in translator swaps every English word for the first one
// at least 1.3 times as long, which is how much these languages grow.
const WORDS = {
  hi: ['घर', 'खोलें', 'सेटिंग', 'अनुमतियाँ', 'कनेक्ट करें', 'उपयोगकर्ता', 'कॉन्फ़िगरेशन', 'अंतर्राष्ट्रीयकरण'],
  bn: ['ঘর', 'খুলুন', 'সেটিংস', 'অনুমতিসমূহ', 'ব্যবহারকারী', 'সংযুক্তকরণের', 'স্বয়ংক্রিয়ভাবে', 'আন্তর্জাতিকীকরণের'],
  ta: ['வீடு', 'திறக்க', 'அமைப்புகள்', 'அனுமதிகளை', 'பயன்படுத்தவும்', 'இணைக்கப்பட்டுள்ளது', 'தனிப்பயனாக்கப்பட்டவை', 'பதிவிறக்கப்பட்டுக்கொண்டிருக்கிறது'],
  te: ['ఇల్లు', 'తెరవండి', 'సెట్టింగ్‌లు', 'అనుమతులను', 'వినియోగదారులు', 'కనెక్ట్‌చేయబడింది', 'వ్యక్తిగతీకరించబడినవి', 'స్వయంచాలకంగానిర్వహించబడుతుంది'],
  mr: ['घर', 'उघडा', 'सेटिंग्ज', 'परवानग्या', 'वापरकर्त्यांना', 'जोडण्यासाठीच्या', 'वैयक्तिकरणासाठी', 'आंतरराष्ट्रीयीकरणासाठी'],
  gu: ['ઘર', 'ખોલો', 'સેટિંગ્સ', 'પરવાનગીઓ', 'વપરાશકર્તાઓ', 'જોડાયેલાઉપકરણો', 'વ્યક્તિગતકરણમાટે', 'આંતરરાષ્ટ્રીયકરણમાટેનું'],
  kn: ['ಮನೆ', 'ತೆರೆಯಿರಿ', 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು', 'ಅನುಮತಿಗಳನ್ನು', 'ಬಳಕೆದಾರರಿಗಾಗಿ', 'ಸಂಪರ್ಕಿಸಲಾಗಿದೆ', 'ವೈಯಕ್ತೀಕರಿಸಲಾಗಿದೆ', 'ಸ್ವಯಂಚಾಲಿತವಾಗಿನಿರ್ವಹಿಸಲಾಗುತ್ತದೆ'],
  ml: ['വീട്', 'തുറക്കുക', 'ക്രമീകരണങ്ങൾ', 'അനുമതികളിലേക്ക്', 'ഉപയോക്താക്കൾക്കായി', 'ബന്ധിപ്പിച്ചിരിക്കുന്നു', 'വ്യക്തിഗതമാക്കിയിരിക്കുന്നു', 'സ്വയമേവപ്രവർത്തിപ്പിക്കപ്പെടുന്നു'],
  pa: ['ਘਰ', 'ਖੋਲ੍ਹੋ', 'ਸੈਟਿੰਗਾਂ', 'ਇਜਾਜ਼ਤਾਂ', 'ਵਰਤੋਂਕਾਰਾਂ', 'ਕਨੈਕਟਕੀਤਾਗਿਆ', 'ਵਿਅਕਤੀਗਤਬਣਾਓ', 'ਅੰਤਰਰਾਸ਼ਟਰੀਕਰਨਲਈ'],
  ur: ['گھر', 'کھولیں', 'ترتیبات', 'اجازتنامے', 'استعمالکنندہ', 'منسلککردیاگیا', 'ذاتینوعیتسازی', 'بینالاقوامیتکےلیے']
}
const SCRIPT = { hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', gu: 'Gujarati', kn: 'Kannada', ml: 'Malayalam', pa: 'Gurmukhi', ur: 'Arabic' }
const inWords = (text, words) => text.split(/\s+/).map(w => words.find(x => x.length >= w.length * 1.3) || words.at(-1)).join(' ')
/** Text cut off inside a button that does not say so with an ellipsis. */
const clipped = page => page.locator(':is(button, a.btn, [role=tab], .seg a):visible').evaluateAll(all => all
  .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1 && ![n, ...n.querySelectorAll('*')].some(x => getComputedStyle(x).textOverflow === 'ellipsis'))
  .map(n => `${n.id || n.className || n.tagName} “${n.textContent.trim().slice(0, 40)}” ${n.scrollWidth} > ${n.clientWidth}`))

for (const [lang, words] of Object.entries(WORDS)) test(`${lang}: every view fits a small phone, and no button is cut`, async ({ page }) => {
  test.setTimeout(240000)
  await page.setViewportSize({ width: 360, height: 740 })
  await mockBackend(page)
  const asked = new Set()
  await page.route('**/functions/v1/ocade-app/translate', r => {
    if (r.request().method() === 'OPTIONS') return r.fallback()
    const body = r.request().postDataJSON()
    asked.add(body.lang)
    return r.fulfill({ json: { strings: body.strings.map(s => inWords(s, words)) }, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.addInitScript(uiLang => {
    delete globalThis.Translator // the browser's own translator would answer first
    localStorage.setItem('ocade.prefs', JSON.stringify({ uiLang }))
  }, lang)
  const problems = []
  for (const view of await everyView(page)) {
    await open(page, view)
    for (const what of await tooWide(page)) problems.push(`${view}: too wide: ${what}`)
    for (const what of await clipped(page)) problems.push(`${view}: cut: ${what}`)
  }
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ur' ? 'rtl' : 'ltr')
  await expect(page.locator('#new-chat')).toHaveText(new RegExp(`\\p{Script=${SCRIPT[lang]}}{2}`, 'u'))
  if (lang !== 'hi') expect(asked.size).toBe(1) // Hindi ships with the app
  expect(problems).toEqual([])
})
