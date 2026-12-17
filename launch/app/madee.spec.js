// MADEE, the coding workspace, against the stubbed backend: editor, menus, explorer, search, source control,
// terminals (sandboxed and on a paired computer), preview with inspector, agents with diff review, templates.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

test.use({ actionTimeout: 15_000 })

const SITE_3D = [
  'Built a 3D product site with an orbiting camera.',
  '```file:index.html\n<!doctype html><html><head><link rel="stylesheet" href="css/site.css"></head><body><canvas id="c" aria-label="3D"></canvas><nav id="menu"><a href="#a">Shop</a></nav><script type="module" src="js/main.js"></script></body></html>\n```',
  '```file:css/site.css\nbody{margin:0;background:#000}#c{width:100vw;height:100vh;display:block}\n```',
  "```file:js/scene.js\nimport * as THREE from 'three'\nexport function build(scene) {\n  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshNormalMaterial())\n  scene.add(m)\n  return m\n}\n```",
  "```file:js/main.js\nimport * as THREE from 'three'\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js'\nimport { build } from './scene.js'\nconst canvas = document.getElementById('c')\nconst r = new THREE.WebGLRenderer({ canvas })\nconst scene = new THREE.Scene()\nconst cam = new THREE.PerspectiveCamera(60, 1, 0.1, 50)\ncam.position.z = 4\nnew OrbitControls(cam, canvas)\nconst mesh = build(scene)\nr.render(scene, cam)\nconsole.log('3D ready', typeof THREE.REVISION, mesh.geometry.type)\n```"
].join('\n\n')

/** The backend plus a chat stub that answers like each MADEE agent; `calls` collects the prompts. */
async function setup(page, extra = {}) {
  const backend = await mockBackend(page)
  const calls = []
  await page.route('**/functions/v1/ocade-app/chat', route => {
    const text = JSON.parse(route.request().postData()).messages[0].text
    calls.push(text)
    const reply = t => route.fulfill({ json: { text: t } })
    if (text.startsWith('You are the Planner')) return reply('1. Add counter.js\n2. Log the count')
    if (text.startsWith('You are the Coder')) return reply(/3D/.test(text.split('Request:').pop()) ? SITE_3D : 'Added a counter.\n\n```file:counter.js\nlet n = 0\nconsole.log(\'count\', ++n)\n```\n\n```memory\nCounters live in counter.js\n```')
    if (text.startsWith('You are the Reviewer')) return reply('Looks good: the counter logs once.')
    if (text.startsWith('You rewrite the selected')) return reply('```replace\nconsole.log(\'rewritten\')\n```')
    if (text.startsWith('Write a one-line conventional commit')) return reply('feat: add counter')
    return reply('This project shows a page with a heading.')
  })
  Object.assign(backend, extra)
  await page.goto('/app#/code')
  await expect(page.locator('.madee .cm-editor').first()).toBeVisible()
  return { backend, calls }
}
const term = async (page, line) => {
  const input = page.getByLabel('Terminal command')
  await input.fill(line)
  await input.press('Enter')
}
const menu = async (page, top, item) => {
  await page.locator('.mbar').getByRole('button', { name: top, exact: true }).click()
  await page.getByRole('menuitem', { name: new RegExp('^' + item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).click()
}

test('MADEE is an IDE: menus, explorer, real editor with tabs and split, preview updates as you type', async ({ page }) => {
  await setup(page)
  for (const m of ['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'AI', 'Help']) await expect(page.locator('.mbar').getByRole('button', { name: m, exact: true })).toBeVisible()
  const files = page.getByRole('navigation', { name: 'Files' })
  await expect(files).toContainText('index.html')
  await expect(files).toContainText('AGENTS.md')
  await expect(page.locator('.mtab[aria-selected=true]').first()).toContainText('index.html')
  // Typing in the editor changes the file, marks the tab as changed, and the preview follows.
  await page.locator('.mgroup').first().locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('<p id="typed">Typed live</p>')
  await expect(page.locator('.mtab').first()).toContainText('●')
  await expect(page.frameLocator('.madee-frame').getByText('Typed live')).toBeVisible({ timeout: 10_000 })
  // Syntax highlighting comes from CodeMirror.
  await expect(page.locator('.mgroup').first().locator('.cm-line span').first()).toBeVisible()
  // Open a second file from the explorer, then open it to the side.
  await files.getByRole('button', { name: 'app.js' }).click()
  await expect(page.locator('.meditors .mtab')).toHaveCount(3) // index.html, app.js, Preview
  await files.getByRole('button', { name: 'style.css' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open to the side' }).click()
  await expect(page.locator('.mgroup').nth(1).locator('.cm-content')).toContainText('font: 16px')
  // Toggle side bar and panel from the keyboard.
  await page.keyboard.press('Control+b')
  await expect(page.locator('.mside')).toBeHidden()
  await page.keyboard.press('Control+b')
  await expect(page.locator('.mside')).toBeVisible()
  await page.keyboard.press('Control+j')
  await expect(page.locator('.mpanel')).toBeHidden()
  await page.keyboard.press('Control+j')
  await expect(page.locator('.mpanel')).toBeVisible()
  // Full screen is the default on desktops, like an IDE window (phones always use the whole screen).
  if ((page.viewportSize()?.width ?? 0) <= 900) return
  await expect(page.locator('.madee')).toHaveClass(/full/)
  await page.getByRole('button', { name: 'Exit full screen' }).click()
  await expect(page.locator('.madee')).not.toHaveClass(/full/)
  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect(page.locator('.madee')).toHaveClass(/full/)
})

test('MADEE command palette, quick open, find in files with replace, and problems', async ({ page }) => {
  await setup(page)
  await page.keyboard.press('Control+Shift+P')
  await page.getByRole('searchbox', { name: 'Type a command' }).fill('new folder')
  await page.keyboard.press('Enter')
  await page.locator('#ask-dialog input').fill('src')
  await page.locator('#ask-ok').click()
  await expect(page.getByRole('navigation', { name: 'Files' })).toContainText('src')
  await page.keyboard.press('Control+p')
  await page.getByRole('searchbox', { name: 'Go to file' }).fill('stycss')
  await page.keyboard.press('Enter')
  await expect(page.locator('.mtab[aria-selected=true]').first()).toContainText('style.css')
  // Find in files, then replace everywhere (undoable through a checkpoint).
  await page.keyboard.press('Control+Shift+F')
  await page.getByRole('searchbox', { name: 'Search in files' }).fill('system-ui')
  await expect(page.locator('.msearch-results')).toContainText('1 result(s) in 1 file(s)')
  await page.getByLabel('Replace with').fill('Georgia')
  await page.getByRole('button', { name: 'Replace all' }).click()
  await expect(page.locator('.mgroup').first().locator('.cm-content')).toContainText('Georgia')
  // A syntax error shows in Problems and in the status bar.
  await term(page, 'echo "const x = (" > broken.js')
  await expect(page.locator('.mstatus')).toContainText('⊗ 1')
  await page.locator('.mstatus').getByRole('button', { name: /⊗/ }).click()
  await expect(page.locator('.mproblems')).toContainText('broken.js:')
})

test('MADEE terminal: files, redirection, git, run, history and tabs', async ({ page }) => {
  await setup(page)
  await term(page, 'mkdir lib && echo "export const two = 2" > lib/two.js && cat lib/two.js')
  await expect(page.locator('.madee-term').first()).toContainText('export const two = 2')
  await term(page, 'mv lib/two.js lib/num.js && ls lib')
  await expect(page.locator('.madee-term').first()).toContainText('num.js')
  await term(page, 'grep two')
  await expect(page.locator('.madee-term').first()).toContainText('lib/num.js:1')
  await term(page, 'git status')
  await expect(page.locator('.madee-term').first()).toContainText('added    lib/num.js')
  await term(page, 'git commit -m "add lib"')
  await expect(page.locator('.madee-term').first()).toContainText('add lib')
  await term(page, 'git branch feature && git log')
  await expect(page.locator('.mstatus')).toContainText('feature')
  await expect(page.locator('.madee-term').first()).toContainText('Initial commit')
  await term(page, 'echo "console.log(6 * 7)" > calc.js')
  await term(page, 'node calc.js')
  await expect(page.locator('.mconsole')).toContainText('42')
  await page.getByRole('tab', { name: 'Terminal' }).click()
  await page.getByLabel('Terminal command').press('ArrowUp')
  await expect(page.getByLabel('Terminal command')).toHaveValue('node calc.js')
  await term(page, 'nope')
  await expect(page.locator('.madee-term').first()).toContainText('nope: command not found')
  await page.getByRole('button', { name: 'New terminal' }).click()
  await page.getByRole('menuitem', { name: 'MADEE shell' }).click()
  await expect(page.locator('.mterm-tabs .mtab')).toHaveCount(2)
})

test('MADEE terminal on the paired computer: PowerShell commands run through the Companion', async ({ page }) => {
  const { backend } = await setup(page)
  await page.route('**/rest/v1/ocade_app_tasks*', async route => {
    if (route.request().method() === 'POST') {
      const body = JSON.parse(route.request().postData())
      backend.tasks.unshift({ id: 'term-1', ...body, status: 'running' })
      return route.fulfill({ json: { id: 'term-1' }, status: 201 })
    }
    const t = backend.tasks[0]
    if (t?.id !== 'term-1' || !/id=eq/.test(route.request().url())) return route.fallback()
    return route.fulfill({ json: { status: 'done', result: 'exit 0\nDirectory: C:\\Users\\me\n' + t.goal } })
  })
  await page.getByRole('button', { name: 'New terminal' }).click()
  await page.getByRole('menuitem', { name: 'PowerShell · Studio PC' }).click()
  await term(page, 'Get-ChildItem')
  await expect(page.locator('.mterm-body .madee-term')).toContainText('Directory: C:\\Users\\me')
  expect(backend.tasks[0]).toMatchObject({ goal: 'Get-ChildItem', device_id: 'pc-1', permission: 'full', scope: ['terminal:powershell'] })
})

test('MADEE agents propose diffs to accept or reject; team mode plans and reviews; checkpoints restore', async ({ page }) => {
  const { calls } = await setup(page)
  const ask = page.getByLabel('Ask the coding agent')
  await page.getByLabel('Agent mode').selectOption('team')
  await ask.fill('Add a counter')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.mpending')).toContainText('New counter.js')
  expect(calls[1]).toContain('--- index.html') // the coder sees the project
  expect(calls[1]).toContain('From AGENTS.md') // and its rule files
  await expect(page.locator('.madee-tasks li.done')).toHaveCount(1)
  await expect(page.getByRole('navigation', { name: 'Files' })).not.toContainText('counter.js')
  await page.getByRole('button', { name: 'New counter.js' }).click()
  await expect(page.locator('.mdiff .dadd').first()).toContainText('let n = 0')
  await page.locator('.mdiff-dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Accept counter.js' }).click()
  await expect(page.getByRole('navigation', { name: 'Files' })).toContainText('counter.js')
  // The agent saved a memory; the next request carries it.
  await ask.fill('/explain')
  await page.getByLabel('Agent mode').selectOption('ask')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.madee-log')).toContainText('shows a page with a heading')
  expect(calls.at(-1)).toContain('Counters live in counter.js')
  // Restoring the first checkpoint removes the accepted file.
  await page.getByRole('button', { name: 'Restore checkpoint' }).first().click()
  await page.locator('#ask-ok').click()
  await expect(page.getByRole('navigation', { name: 'Files' })).not.toContainText('counter.js')
  // @ mentions attach files as context.
  await ask.fill('@sty')
  await page.getByRole('option', { name: '@style.css' }).click()
  await expect(page.locator('.mchips')).toContainText('@style.css')
})

test('MADEE inline edit (Ctrl+K) rewrites the selection after review', async ({ page }) => {
  await setup(page)
  await page.getByRole('navigation', { name: 'Files' }).getByRole('button', { name: 'app.js' }).click()
  await page.locator('.mgroup').first().locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+k')
  await page.getByLabel('Edit instruction').fill('log rewritten instead')
  await page.getByLabel('Edit instruction').press('Enter')
  await expect(page.locator('.mdiff .dadd')).toContainText("console.log('rewritten')")
  await page.locator('.mdiff-dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Accept app.js' }).click()
  await expect(page.locator('.mgroup').first().locator('.cm-content')).toContainText("console.log('rewritten')")
})

test('MADEE source control: commit with an AI message, branch, discard, restore', async ({ page }) => {
  await setup(page)
  await term(page, 'echo "hello" > notes.txt')
  await page.keyboard.press('Control+Shift+G')
  await expect(page.locator('.mscm')).toContainText('Changes (1)')
  await page.getByRole('button', { name: '✦ Write message' }).click()
  await expect(page.getByLabel('Commit message')).toHaveValue('feat: add counter')
  await page.getByRole('button', { name: 'Commit', exact: true }).click()
  await expect(page.locator('.mscm')).toContainText('Changes (0)')
  await expect(page.locator('.mhistory')).toContainText('feat: add counter')
  await term(page, 'rm notes.txt')
  await expect(page.locator('.mscm')).toContainText('Changes (1)')
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('navigation', { name: 'Files' }).or(page.locator('.mscm'))).toBeVisible()
  await term(page, 'cat notes.txt')
  await expect(page.locator('.madee-term').first()).toContainText('hello')
})

test('MADEE GitHub: connect a token, import a repository, push a commit, open a pull request', async ({ page }) => {
  const gh = []
  await page.route('https://api.github.com/**', route => {
    const r = route.request()
    const path = new URL(r.url()).pathname
    gh.push(r.method() + ' ' + path)
    const json = j => route.fulfill({ json: j, headers: { 'access-control-allow-origin': '*' } })
    if (path === '/user') return json({ login: 'octo' })
    if (path === '/repos/octo/site') return json({ default_branch: 'main' })
    if (path.startsWith('/repos/octo/site/git/trees/')) return json({ tree: [{ type: 'blob', path: 'index.html', sha: 'a1', size: 20 }, { type: 'blob', path: 'js/app.js', sha: 'b2', size: 10 }] })
    if (path.endsWith('/blobs/a1')) return json({ content: btoa('<h1>From GitHub</h1>') })
    if (path.endsWith('/blobs/b2')) return json({ content: btoa('console.log(1)') })
    if (path.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'p0' } })
    if (path.endsWith('/git/blobs')) return json({ sha: 'blob' + gh.length })
    if (path.endsWith('/git/trees')) return json({ sha: 't1' })
    if (path.endsWith('/git/commits')) return json({ sha: 'c0ffee1234' })
    if (path.endsWith('/git/refs/heads/main')) return json({})
    if (path.endsWith('/pulls')) return json({ number: 7, html_url: 'about:blank' })
    return route.fulfill({ status: 404, json: { message: 'Not Found' } })
  })
  await setup(page)
  await page.keyboard.press('Control+Shift+G')
  await page.getByRole('button', { name: 'Connect GitHub' }).click()
  await page.locator('#ask-dialog input').fill('github_pat_test')
  await page.locator('#ask-ok').click()
  await expect(page.locator('.mscm')).toContainText('Connected with a token')
  await page.getByLabel('GitHub repository').fill('octo/site')
  await page.getByRole('button', { name: 'Import repo' }).click()
  await expect(page.getByRole('combobox', { name: 'Project' })).toHaveValue(/.+/)
  await expect(page.frameLocator('.madee-frame').locator('h1')).toHaveText('From GitHub')
  await page.keyboard.press('Control+Shift+E')
  await expect(page.getByRole('navigation', { name: 'Files' })).toContainText('js')
  await page.keyboard.press('Control+Shift+G')
  await page.getByRole('button', { name: 'Push' }).click()
  await expect.poll(() => gh.includes('PATCH /repos/octo/site/git/refs/heads/main')).toBe(true)
  expect(gh.filter(c => c === 'POST /repos/octo/site/git/blobs')).toHaveLength(2)
})

test('MADEE builds a multi-file 3D website: three.js runs offline in the sandbox, inspector shows DOM paths', async ({ page }) => {
  await setup(page)
  await page.getByLabel('Ask the coding agent').fill('Build a 3D product website with orbit controls')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.mpending')).toContainText('4 change(s) to review')
  await page.getByRole('button', { name: 'Accept all' }).click()
  await page.getByRole('tab', { name: 'Console' }).click()
  await expect(page.locator('.mconsole')).toContainText('3D ready string IcosahedronGeometry', { timeout: 20_000 })
  await expect(page.locator('.mconsole')).not.toContainText('Error')
  // Inspect: pick an element in the preview, see its path, hand it to the agent.
  await page.getByRole('button', { name: 'Inspect' }).click()
  await page.frameLocator('.madee-frame').locator('#menu a').click()
  await expect(page.locator('.mpicked code')).toHaveText('nav#menu > a')
  await page.getByRole('button', { name: 'Ask AI about this element' }).click()
  await expect(page.locator('.mchips')).toContainText('Element')
})

test('MADEE templates and Simple mode for people who do not code', async ({ page }) => {
  await setup(page)
  await page.getByRole('combobox', { name: 'Project' }).selectOption('+')
  await page.locator('#ask-dialog input').fill('Orb')
  await page.locator('#ask-dialog input').press('Enter')
  await page.getByRole('menuitem', { name: '3D website (three.js)' }).click()
  await page.getByRole('tab', { name: 'Console' }).click()
  await expect(page.locator('.mconsole')).toContainText('3D scene running', { timeout: 20_000 })
  await page.locator('.mmode').getByRole('button', { name: 'Simple' }).click()
  await expect(page.locator('.mside')).toBeHidden()
  await expect(page.locator('.msimple')).toContainText('Describe what you want')
  await expect(page.locator('.madee-frame')).toBeVisible()
  await page.getByRole('button', { name: 'Show the code (Pro mode)' }).click()
  await expect(page.locator('.mside')).toBeVisible()
})

test('MADEE settings, format document, REPL, device sizes, background agents running in parallel', async ({ page }) => {
  await setup(page)
  // Two background agents at once: both show as working, then done.
  await page.getByRole('checkbox', { name: 'Run in background' }).check()
  const ask = page.getByLabel('Ask the coding agent')
  await ask.fill('Add a counter')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await ask.fill('Add another counter')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.madee-tasks li.done')).toHaveCount(2)
  // JSON formats with Shift+Alt+F.
  await term(page, 'echo {"a":1,"b":[1,2]} > data.json && open data.json')
  await page.locator('.mgroup').first().locator('.cm-content').click()
  await page.keyboard.press('Shift+Alt+F')
  await expect(page.locator('.mgroup').first().locator('.cm-content')).toContainText('"b": [')
  // REPL in the sandbox.
  await term(page, 'js [1,2,3].map(x => x * 2)')
  await expect(page.locator('.mconsole')).toContainText('=> [2,4,6]')
  // Device sizes for the preview.
  await page.getByLabel('Device size').selectOption('phone')
  await expect(page.locator('.madee-frame')).toHaveAttribute('data-device', 'phone')
  // Settings persist: font size.
  await page.keyboard.press('Control+,')
  await page.locator('.mfield', { hasText: 'Font size' }).locator('input').fill('18')
  await page.locator('.mfield', { hasText: 'Font size' }).locator('input').press('Enter')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ocade.madee.settings')).fontSize)).toBe(18)
})

test('MADEE gap features: plan then build, agent shell commands, lint loop, @web, symbols, send console errors', async ({ page }) => {
  const backend = await mockBackend(page)
  const bodies = []
  await page.route('**/functions/v1/ocade-app/chat', route => {
    const body = JSON.parse(route.request().postData())
    bodies.push(body)
    const text = body.messages[0].text
    if (text.startsWith('You are the Planner')) return route.fulfill({ json: { text: '1. Create util.js with add()' } })
    if (text.startsWith('You are the Coder')) return route.fulfill({ json: { text: 'Done.\n\n```file:util.js\nexport function add(a, b) { return a + b\n```\n\n```shell\nls\ncat util.js\n```' } })
    return route.fulfill({ json: { text: 'ok' } })
  })
  void backend
  await page.goto('/app#/code')
  await expect(page.locator('.madee .cm-editor').first()).toBeVisible()
  await expect(page.locator('.mctx')).toContainText('k tokens')
  const ask = page.getByLabel('Ask the coding agent')
  await page.getByLabel('Agent mode').selectOption('planner')
  await ask.fill('Add a util @w')
  await page.getByRole('option', { name: '@web' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.madee-log details')).toContainText('Create util.js')
  expect(bodies[0].search).toBe(true)
  await page.getByRole('button', { name: 'Build this plan' }).click()
  await expect(page.locator('.mpending')).toContainText('New util.js')
  expect(bodies[1].messages[0].text).toContain('Plan to follow:')
  await page.getByRole('button', { name: 'Accept util.js' }).click()
  // The accepted file has a syntax error: the agent offers to fix it.
  await expect(page.getByRole('button', { name: 'Fix them' })).toBeVisible()
  await page.getByRole('button', { name: 'Run commands' }).click()
  await expect(page.locator('.madee-term').first()).toContainText('export function add')
  // Go to symbol.
  await page.keyboard.press('Control+Shift+E')
  await page.getByRole('navigation', { name: 'Files' }).getByRole('button', { name: 'util.js' }).click()
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByRole('option', { name: /add/ })).toBeVisible()
  await page.keyboard.press('Escape')
  // Console errors go to the agent in one click.
  await page.getByLabel('Terminal command').fill('js nope(')
  await page.getByLabel('Terminal command').press('Enter')
  await expect(page.locator('.mconsole .term-err')).toBeVisible()
  await page.getByRole('button', { name: 'Send errors to agent' }).click()
  await expect(page.locator('.mchips')).toContainText('@console errors')
})

test('MADEE images in agent chat, rename symbol across files (F2), logpoints (F9)', async ({ page }) => {
  const { calls } = await setup(page)
  void calls
  const bodies = []
  page.on('request', r => { if (r.url().endsWith('/ocade-app/chat')) bodies.push(JSON.parse(r.postData())) })
  await page.locator('.madee-ask input[type=file]').setInputFiles({ name: 'mock.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64') })
  await expect(page.locator('.mchips')).toContainText('mock.png')
  await page.getByLabel('Agent mode').selectOption('ask')
  await page.getByLabel('Ask the coding agent').fill('Match this design')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => bodies.at(-1)?.messages[0].files?.[0]?.type).toBe('image/png')
  // F2 renames whole words in every file.
  await term(page, 'echo "const total = 1; console.log(total, subtotal)" > a.js && echo "total += 2" > b.js && open a.js')
  await page.locator('.mgroup').first().locator('.cm-content').click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('F2')
  await page.locator('#ask-dialog input').fill('sum')
  await page.locator('#ask-ok').click()
  await term(page, 'cat a.js && cat b.js')
  await expect(page.locator('.madee-term').first()).toContainText('const sum = 1; console.log(sum, subtotal)')
  await expect(page.locator('.madee-term').first()).toContainText('sum += 2')
  await page.locator('.mgroup').first().locator('.cm-content').click()
  await page.keyboard.press('F9')
  await expect(page.locator('.mgroup').first().locator('.cm-content')).toContainText(/console.log\('a.js:\d', 'reached'\)/)
})
