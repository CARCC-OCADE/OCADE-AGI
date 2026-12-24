// Tester round 3b: try once more to break out of the canvas frame, on the hardened version (lead-safe).
// These run in Chromium, Safari's engine and Firefox, so the fix is checked where model-written code will run.
// Written to hold (pass): if one fails, the frame leaked. (runs: webkit firefox)
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

/** Opens the canvas with a page that runs `script`, then returns the #r element to read the page's own report. */
const canvasWith = async (page, script) => {
  await mockBackend(page, { answer: '```html\n<!doctype html><p id=r>start</p>\n```' })
  await page.goto('/app#/online')
  await expect(page.locator('#app')).toBeVisible()
  await page.waitForTimeout(600)
  await page.fill('#prompt', 'Make a page')
  await page.press('#prompt', 'Enter')
  await page.getByRole('button', { name: 'Open in canvas' }).click()
  const canvas = page.getByRole('complementary', { name: 'Canvas' })
  await expect(canvas).toBeVisible()
  await canvas.getByRole('tab', { name: 'Code' }).click()
  await canvas.getByLabel('Canvas code').fill(`<!doctype html><p id=r>start</p><script>try{${script}}catch(e){document.getElementById('r').textContent='X '+e.name}</script>`)
  await canvas.getByRole('tab', { name: 'Preview' }).click()
  return page.frameLocator('.canvas-frame').locator('#r')
}

test.describe('the hardened canvas keeps model pages away from the app and the network', () => {
  test.skip(({ viewport }) => viewport.width < 800, 'one size')

  test('peer connections are gone, so a page cannot open a path to the network', async ({ page }) => {
    const out = await canvasWith(page, `const g=[];for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection'])g.push(k+'='+typeof self[k]);document.getElementById('r').textContent=g.join(' ')`)
    await expect(out).toHaveText('RTCPeerConnection=undefined webkitRTCPeerConnection=undefined mozRTCPeerConnection=undefined')
  })

  test('a frame the page adds is removed before it can load anything', async ({ page }) => {
    const out = await canvasWith(page, `const mk=t=>{const n=document.createElement(t);n.src='about:blank';document.body.append(n);return n};['iframe','object','embed'].forEach(mk);setTimeout(()=>{document.getElementById('r').textContent='frames left: '+document.querySelectorAll('iframe,frame,object,embed').length},400)`)
    await expect(out).toHaveText('frames left: 0', { timeout: 3000 })
  })

  test('a frame hidden in markup the page writes does not survive either', async ({ page }) => {
    const out = await canvasWith(page, `document.body.insertAdjacentHTML('beforeend','<iframe src=about:blank></iframe><div><object data=about:blank></object></div>');setTimeout(()=>{document.getElementById('r').textContent='frames left: '+document.querySelectorAll('iframe,object').length},400)`)
    await expect(out).toHaveText('frames left: 0', { timeout: 3000 })
  })

  test('the page has no origin and cannot read the app or its storage', async ({ page }) => {
    const out = await canvasWith(page, `const seen=[];for(const f of [()=>self.origin,()=>localStorage.length,()=>parent.document.title,()=>parent.location.href])try{seen.push(String(f()))}catch{seen.push('blocked')}document.getElementById('r').textContent=seen.join(' ')`)
    await expect(out).toHaveText('null blocked blocked blocked')
  })

  test('fetch from the page is refused by its own policy', async ({ page }) => {
    const base = 'http://127.0.0.1:' + (process.env.PORT || 4173)
    const out = await canvasWith(page, `fetch('${base}/app').then(()=>'reached',()=>'refused').then(t=>document.getElementById('r').textContent=t)`)
    await expect(out).toHaveText('refused', { timeout: 3000 })
  })
})
