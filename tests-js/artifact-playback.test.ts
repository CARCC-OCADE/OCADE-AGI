import fs from 'node:fs'

import { JSDOM } from 'jsdom'
import { expect, it } from 'vitest'

const html = fs.readFileSync(new URL('../tests/install/e2e-assets/playback.html', import.meta.url), 'utf8')

function viewer() {
  const dom = new JSDOM(html, { url: 'https://viewer.example/', runScripts: 'outside-only' })
  const script = [...dom.window.document.scripts].find(script => !script.src)
  expect(script).toBeDefined()
  dom.window.eval(`${script!.textContent}\nwindow.__loadZipForTest = loadZip;`)
  return dom
}

it('renders an artifact URL as link text without interpreting markup', async () => {
  const dom = viewer()

  try {
    const url = 'https://artifacts.example/<b data-untrusted>artifact.zip'
    await (dom.window as any).__loadZipForTest(url)
    expect(dom.window.document.querySelector('[data-untrusted]')).toBeNull()
    const link = dom.window.document.querySelector<HTMLAnchorElement>('#egg')
    expect(link?.href).toBe(new URL(url).href)
  } finally {
    dom.window.close()
  }
})

it('rejects non-network artifact links while keeping the file picker available', async () => {
  const dom = viewer()

  try {
    await (dom.window as any).__loadZipForTest('data:text/plain,artifact')
    expect(dom.window.document.querySelector('#egg')).toBeNull()
    expect(dom.window.document.querySelector('input[type=file]')).not.toBeNull()
    expect(dom.window.document.body.textContent).toContain('HTTP or HTTPS')
  } finally {
    dom.window.close()
  }
})
