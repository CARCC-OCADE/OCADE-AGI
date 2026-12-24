// MADEE's model, without any DOM: projects on this device, the file tree, search, line diffs, commits and branches,
// agent edit blocks, the preview bundle and the templates. Kept pure so the page and the tests share one truth.

const DB = 'ocade-madee'
// One connection for the page: a save made while the page closes has no time to open another.
let connection
const open = () => (connection ??= new Promise((resolve, reject) => {
  const req = indexedDB.open(DB, 1)
  req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' })
  req.onsuccess = () => {
    req.result.onclose = req.result.onversionchange = () => { req.result.close(); connection = undefined }
    resolve(req.result)
  }
  req.onerror = () => { connection = undefined; reject(req.error) }
}))
const tx = async (mode, fn) => {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction('projects', mode)
    const out = fn(t.objectStore('projects'))
    t.oncomplete = () => resolve(out?.result ?? out)
    t.onerror = () => reject(t.error)
  })
}
export const projects = {
  all: () => tx('readonly', s => s.getAll()),
  put: p => tx('readwrite', s => s.put(Object.assign(p, { by: undefined, updated: Date.now() }))),
  /** Saves what the page `by` holds. If another tab saved the project after this one read it, theirs stays and `p` becomes
   * a project of its own, a copy. Resolves to true then. */
  async save(p, by) {
    const { id } = p
    let copied = false
    await tx('readwrite', s => {
      const read = s.get(id)
      read.onsuccess = () => {
        const now = read.result
        if (p.id === id && now && now.by !== by && now.updated !== p.updated) {
          Object.assign(p, { id: crypto.randomUUID(), name: p.name + ' (copy)' })
          copied = true
        }
        s.put({ ...p, by, updated: Math.max(Date.now(), (now?.updated || 0) + 1) })
      }
    })
    return copied
  },
  remove: id => tx('readwrite', s => s.delete(id))
}

export const RULES = 'Write clean, accessible, dependency-free code that runs in a browser. Keep files small and named clearly.'
// Files whose text every agent reads as project rules, like Cursor, Claude Code, Codex and Windsurf do.
export const RULE_FILES = ['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.windsurfrules', '.github/copilot-instructions.md']

/** A new project from a template, with one commit on main. */
export function newProject(name, template = 'blank') {
  const files = structuredClone(TEMPLATES[template]?.files || TEMPLATES.blank.files)
  const p = { id: crypto.randomUUID(), name, files, rules: RULES, memories: [], chats: [], commits: [], branch: 'main', branches: { main: null } }
  commit(p, 'Initial commit')
  return p
}

// ---------- files ----------
export const clean = path => String(path || '').trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+/g, '/')
export const validPath = path => Boolean(path) && path.length <= 200 && !path.split('/').some(s => s === '..' || s === '.' || !s)

/** Nested tree from flat paths: { name, path, dir, children }. Folders first, then files, each A to Z. */
export function tree(files) {
  const root = { name: '', path: '', dir: true, children: [] }
  for (const path of Object.keys(files)) {
    let node = root
    const parts = path.split('/')
    parts.forEach((name, i) => {
      const leaf = i === parts.length - 1
      const at = parts.slice(0, i + 1).join('/')
      let next = node.children.find(c => c.name === name && c.dir === !leaf)
      if (!next) node.children.push(next = { name, path: at, dir: !leaf, children: [] })
      node = next
    })
  }
  const sort = n => { n.children.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name)); n.children.forEach(sort) }
  sort(root)
  return root
}

/** Renames a file or a folder (every path under it). Returns the moved [from, to] pairs. */
export function move(files, from, to) {
  const moved = []
  for (const p of Object.keys(files)) {
    if (p === from || p.startsWith(from + '/')) moved.push([p, to + p.slice(from.length)])
  }
  for (const [a, b] of moved) { files[b] = files[a]; delete files[a] }
  return moved
}

export function removePath(files, path) {
  for (const p of Object.keys(files)) if (p === path || p.startsWith(path + '/')) delete files[p]
}

// ---------- search ----------
/** Every match across files: [{ path, line, col, text }]. `query` is text, or a regex when `regex` is set. */
export function search(files, query, { regex = false, caseSensitive = false, wholeWord = false } = {}) {
  if (!query) return []
  let re
  try {
    const src = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    re = new RegExp(wholeWord ? `\\b(?:${src})\\b` : src, caseSensitive ? 'g' : 'gi')
  } catch {
    return []
  }
  const out = []
  for (const [path, text] of Object.entries(files)) {
    text.split('\n').forEach((line, i) => {
      re.lastIndex = 0
      for (let m = re.exec(line); m && out.length < 2000; m = re.exec(line)) {
        out.push({ path, line: i + 1, col: m.index + 1, text: line.slice(0, 240) })
        if (!m[0]) re.lastIndex++
      }
    })
  }
  return out
}

export function replaceEverywhere(files, query, replacement, opts = {}) {
  const src = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(opts.wholeWord ? `\\b(?:${src})\\b` : src, opts.caseSensitive ? 'g' : 'gi')
  const changed = {}
  for (const [path, text] of Object.entries(files)) {
    const next = text.replace(re, replacement)
    if (next !== text) changed[path] = next
  }
  return changed
}

// ---------- diff ----------
/** Line diff (LCS). [{ op: ' '|'+'|'-', text }]. Huge files fall back to "all removed, all added". */
export function diff(a, b) {
  const x = a === '' ? [] : a.split('\n')
  const y = b === '' ? [] : b.split('\n')
  let start = 0
  while (start < x.length && start < y.length && x[start] === y[start]) start++
  let ex = x.length
  let ey = y.length
  while (ex > start && ey > start && x[ex - 1] === y[ey - 1]) { ex--; ey-- }
  const head = x.slice(0, start).map(text => ({ op: ' ', text }))
  const tail = x.slice(ex).map(text => ({ op: ' ', text }))
  const xs = x.slice(start, ex)
  const ys = y.slice(start, ey)
  let mid
  if (xs.length * ys.length > 4_000_000) {
    mid = [...xs.map(text => ({ op: '-', text })), ...ys.map(text => ({ op: '+', text }))]
  } else {
    const n = xs.length
    const m = ys.length
    const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = xs[i] === ys[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
    mid = []
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (xs[i] === ys[j]) { mid.push({ op: ' ', text: xs[i] }); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) mid.push({ op: '-', text: xs[i++] })
      else mid.push({ op: '+', text: ys[j++] })
    }
    while (i < n) mid.push({ op: '-', text: xs[i++] })
    while (j < m) mid.push({ op: '+', text: ys[j++] })
  }
  return [...head, ...mid, ...tail]
}
export const stat = lines => ({ added: lines.filter(l => l.op === '+').length, removed: lines.filter(l => l.op === '-').length })

/** Files that differ between two snapshots: [{ path, kind: 'added'|'deleted'|'modified' }]. */
export function changes(before, after) {
  const out = []
  for (const p of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(p in before)) out.push({ path: p, kind: 'added' })
    else if (!(p in after)) out.push({ path: p, kind: 'deleted' })
    else if (before[p] !== after[p]) out.push({ path: p, kind: 'modified' })
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

// ---------- source control ----------
const MAX_COMMITS = 120
export const head = p => p.commits.find(c => c.id === p.branches[p.branch]) || null
export const headFiles = p => head(p)?.files || {}

export function commit(p, message) {
  const c = { id: crypto.randomUUID().slice(0, 8), parent: p.branches[p.branch] ?? null, branch: p.branch, message: String(message).slice(0, 500), files: structuredClone(p.files), at: Date.now() }
  p.commits.push(c)
  // Old commits are dropped only when no branch points at them.
  while (p.commits.length > MAX_COMMITS) {
    const i = p.commits.findIndex(k => !Object.values(p.branches).includes(k.id) && k.id !== c.id)
    if (i < 0) break
    p.commits.splice(i, 1)
  }
  p.branches[p.branch] = c.id
  return c
}
export function log(p, branch = p.branch) {
  const out = []
  for (let id = p.branches[branch]; id && out.length < MAX_COMMITS;) {
    const c = p.commits.find(k => k.id === id)
    if (!c) break
    out.push(c)
    id = c.parent
  }
  return out
}
export function branch(p, name) {
  if (!/^[\w./-]{1,60}$/.test(name) || name in p.branches) return false
  p.branches[name] = p.branches[p.branch]
  p.branch = name
  return true
}
export function checkout(p, name) {
  if (!(name in p.branches)) return false
  p.branch = name
  p.files = structuredClone(headFiles(p))
  return true
}

// ---------- agent edits ----------
/** Fenced edits in an answer: [{ path, content }] and [{ path, remove: true }]. */
export function edits(answer) {
  const out = []
  for (const m of answer.matchAll(/```(file|delete):([^\n`]+)\n([\s\S]*?)```/g)) {
    const path = clean(m[2])
    if (!validPath(path)) continue
    out.push(m[1] === 'delete' ? { path, remove: true } : { path, content: m[3] })
  }
  return out
}

// ---------- preview ----------
// Libraries the preview can import although it has no network: they are served by OCADE and mapped in.
export const ADDONS = ['controls/OrbitControls', 'loaders/GLTFLoader', 'geometries/TextGeometry', 'loaders/FontLoader', 'postprocessing/EffectComposer',
  'postprocessing/RenderPass', 'postprocessing/UnrealBloomPass', 'environments/RoomEnvironment']
export const LIBS = { three: '/app-lib/three.js', addons: '/app-lib/three-addons.js' }
/** The import map the preview needs: { specifier: lib }. Empty when the page imports no library. */
export function importsFor(html) {
  if (!/from\s*["']three/.test(html)) return {}
  const map = { three: 'three' }
  for (const a of ADDONS) for (const root of ['three/addons/', 'three/examples/jsm/']) map[root + a + '.js'] = map[root + a] = 'addons'
  return map
}

/** The project as one page for the preview: linked CSS and scripts are inlined from the project's files. */
export function bundle(files, entry = 'index.html') {
  const name = files[entry] != null ? entry : Object.keys(files).find(p => p.endsWith('.html'))
  let html = name && files[name]
  if (html == null) return null
  const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : ''
  const at = href => {
    if (/^(https?:|data:|\/\/)/.test(href)) return null
    const parts = (href.startsWith('/') ? href.slice(1) : dir + href).split('/')
    const out = []
    for (const s of parts) s === '..' ? out.pop() : s !== '.' && out.push(s)
    return files[out.join('/')]
  }
  html = html.replace(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/gi, (tag, href) => (at(href) != null ? `<style>${at(href)}</style>` : tag))
  html = html.replace(/<script\b([^>]*)src=["']([^"']+\.m?js)["']([^>]*)><\/script>/gi, (tag, a, src, b) => {
    const code = at(src)
    return code != null ? `<script${a}${b}>${inlineImports(code, files, src).replace(/<\/script/gi, '<\\/script')}</script>` : tag
  })
  return html
}
// Relative ES module imports between project files are inlined, so modules work without a server.
function inlineImports(code, files, from, seen = new Set()) {
  return code.replace(/^\s*import\s+((?:[\w*$, \t]|\{[^}]*\})+?)\s+from\s+["'](\.{1,2}\/[^"']+)["'];?/gm, (line, what, rel) => {
    const base = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : ''
    const parts = (base + rel).split('/')
    const out = []
    for (const s of parts) s === '..' ? out.pop() : s !== '.' && out.push(s)
    const path = out.join('/')
    if (files[path] == null || seen.has(path)) return line
    seen.add(path)
    const src = inlineImports(files[path], files, path, seen)
    return `const ${binding(what)} = await import(URL.createObjectURL(new Blob([${JSON.stringify(src)}], { type: 'text/javascript' })));`
  })
}

// `* as X` -> `X`; `{ a, b as c }` -> `{ a, b: c }`; `D` -> `{ default: D }`; `D, { a }` -> `{ default: D, a }`.
function binding(what) {
  const star = what.match(/^\*\s+as\s+(\w+)$/)
  if (star) return star[1]
  const [, def, named] = what.match(/^(\w+)?\s*,?\s*(?:\{([\s\S]*)\})?$/) || []
  const parts = [...(def ? [`default: ${def}`] : []), ...(named || '').split(',').map(s => s.trim()).filter(Boolean).map(s => s.replace(/\s+as\s+/, ': '))]
  return `{ ${parts.join(', ')} }`
}

// ---------- templates ----------
const page = (title, body, extra = '') => `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${title}</title>\n  <link rel="stylesheet" href="style.css">${extra}\n</head>\n<body>\n${body}\n</body>\n</html>\n`
export const TEMPLATES = {
  blank: { label: 'Blank page', files: {
    'index.html': page('My app', '  <main>\n    <h1>New project</h1>\n    <p>Describe what to build in the agent box, or start typing here.</p>\n  </main>\n  <script src="app.js"></script>'),
    'style.css': 'body { font: 16px/1.5 system-ui, sans-serif; margin: 0; padding: 40px; }\n',
    'app.js': "console.log('ready')\n",
    'AGENTS.md': '# Project rules\n\n- Plain HTML, CSS and JavaScript; no build step.\n- Accessible: labels, contrast, keyboard.\n'
  } },
  landing: { label: 'Landing page', files: {
    'index.html': page('Product', '  <header class="hero">\n    <h1>Your product, clearly</h1>\n    <p>One sentence on what it does and for whom.</p>\n    <a class="cta" href="#start">Get started</a>\n  </header>\n  <section id="start" class="features">\n    <article><h2>Fast</h2><p>Why it matters.</p></article>\n    <article><h2>Simple</h2><p>Why it matters.</p></article>\n    <article><h2>Safe</h2><p>Why it matters.</p></article>\n  </section>'),
    'style.css': 'body { margin: 0; font: 17px/1.6 system-ui, sans-serif; color: #111; }\n.hero { padding: 96px 24px; text-align: center; background: linear-gradient(135deg, #eef4ff, #fff); }\n.hero h1 { font-size: clamp(32px, 6vw, 64px); margin: 0 0 12px; }\n.cta { display: inline-block; margin-top: 16px; padding: 12px 22px; border-radius: 999px; background: #111; color: #fff; text-decoration: none; }\n.features { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 20px; padding: 48px 24px; max-width: 1000px; margin: auto; }\n'
  } },
  three: { label: '3D website (three.js)', files: {
    'index.html': page('3D', '  <canvas id="scene" aria-label="3D scene"></canvas>\n  <div class="overlay"><h1>Drag to orbit</h1></div>\n  <script type="module" src="main.js"></script>'),
    'style.css': 'html, body { margin: 0; height: 100%; overflow: hidden; background: #05060a; color: #fff; font-family: system-ui, sans-serif; }\n#scene { display: block; width: 100vw; height: 100vh; }\n.overlay { position: fixed; top: 24px; left: 24px; pointer-events: none; }\n',
    'main.js': "import * as THREE from 'three'\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js'\n\nconst canvas = document.getElementById('scene')\nconst renderer = new THREE.WebGLRenderer({ canvas, antialias: true })\nrenderer.setPixelRatio(devicePixelRatio)\nconst scene = new THREE.Scene()\nconst camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)\ncamera.position.set(3, 2, 5)\nconst controls = new OrbitControls(camera, canvas)\ncontrols.enableDamping = true\nscene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 2))\nconst mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.3, 160, 24), new THREE.MeshStandardMaterial({ color: 0x4f8cff, metalness: 0.4, roughness: 0.3 }))\nscene.add(mesh)\nfunction resize() {\n  renderer.setSize(innerWidth, innerHeight, false)\n  camera.aspect = innerWidth / innerHeight\n  camera.updateProjectionMatrix()\n}\naddEventListener('resize', resize)\nresize()\nrenderer.setAnimationLoop(t => {\n  mesh.rotation.y = t / 2000\n  controls.update()\n  renderer.render(scene, camera)\n})\nconsole.log('3D scene running')\n"
  } },
  game: { label: '2D game (canvas)', files: {
    'index.html': page('Game', '  <canvas id="game" width="480" height="320" aria-label="Game"></canvas>\n  <p>Arrow keys to move. Collect the dots.</p>\n  <script src="game.js"></script>'),
    'style.css': 'body { display: grid; place-items: center; min-height: 100vh; margin: 0; background: #111; color: #ddd; font-family: system-ui; }\ncanvas { background: #000; border-radius: 8px; }\n',
    'game.js': "const g = document.getElementById('game').getContext('2d')\nconst me = { x: 240, y: 160 }\nlet dot = { x: 60, y: 60 }\nlet score = 0\nconst keys = {}\naddEventListener('keydown', e => (keys[e.key] = true))\naddEventListener('keyup', e => (keys[e.key] = false))\nfunction frame() {\n  me.x += (keys.ArrowRight - keys.ArrowLeft || 0) * 3\n  me.y += (keys.ArrowDown - keys.ArrowUp || 0) * 3\n  if (Math.hypot(me.x - dot.x, me.y - dot.y) < 14) { score++; dot = { x: Math.random() * 460 + 10, y: Math.random() * 300 + 10 } }\n  g.clearRect(0, 0, 480, 320)\n  g.fillStyle = '#4f8cff'; g.fillRect(me.x - 8, me.y - 8, 16, 16)\n  g.fillStyle = '#fc5'; g.beginPath(); g.arc(dot.x, dot.y, 6, 0, 7); g.fill()\n  g.fillStyle = '#fff'; g.fillText('Score ' + score, 10, 16)\n  requestAnimationFrame(frame)\n}\nframe()\n"
  } },
  dashboard: { label: 'Dashboard', files: {
    'index.html': page('Dashboard', '  <h1>Sales</h1>\n  <div class="cards"><div class="card"><span>Revenue</span><b id="rev">0</b></div><div class="card"><span>Orders</span><b id="ord">0</b></div></div>\n  <canvas id="chart" width="720" height="240" aria-label="Revenue chart"></canvas>\n  <script src="app.js"></script>'),
    'style.css': 'body { font: 15px/1.5 system-ui; margin: 32px; color: #111; }\n.cards { display: flex; gap: 16px; margin-bottom: 20px; }\n.card { padding: 16px 20px; border: 1px solid #ddd; border-radius: 12px; display: grid; }\n.card b { font-size: 28px; }\n',
    'app.js': "const data = [12, 18, 9, 24, 30, 22, 35]\ndocument.getElementById('rev').textContent = '$' + data.reduce((a, b) => a + b, 0) + 'k'\ndocument.getElementById('ord').textContent = data.length * 41\nconst g = document.getElementById('chart').getContext('2d')\ng.strokeStyle = '#2563eb'; g.lineWidth = 3; g.beginPath()\ndata.forEach((v, i) => g.lineTo(20 + i * 110, 220 - v * 5))\ng.stroke()\n"
  } }
}
