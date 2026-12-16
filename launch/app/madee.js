// MADEE (Beta): a coding workspace in the browser. Projects are folders of files kept on this device
// (IndexedDB). An agent reads the project, plans, writes whole files and reviews its own work; the person sees
// every change, can undo it, and runs the result in a live preview or the built-in terminal. Code only ever runs
// inside the sandboxed /canvas frame: no origin, no storage, no network. Online answers use the person's own
// API keys when they saved some (Settings → API keys), else OCADE's models.
import { zip } from './docs.js'

const DB = 'ocade-madee'
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(DB, 1)
  req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' })
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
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
  put: p => tx('readwrite', s => s.put({ ...p, updated: Date.now() })),
  remove: id => tx('readwrite', s => s.delete(id))
}

const STARTER = {
  'index.html': '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My app</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello from MADEE</h1>\n  <button id="go">Click me</button>\n  <script src="app.js"></script>\n</body>\n</html>\n',
  'style.css': 'body { font: 16px/1.5 system-ui, sans-serif; margin: 40px; }\nbutton { padding: 8px 14px; }\n',
  'app.js': "document.getElementById('go').onclick = () => alert('It works')\nconsole.log('app.js loaded')\n"
}
const RULES = 'Write clean, accessible, dependency-free code that runs in a browser. Keep files small and named clearly.'

// The agents. Each is a role with its own instructions; "Team" runs them one after another on the same goal.
export const AGENTS = {
  planner: 'You are the Planner. Read the project and the request, then reply with a short numbered plan: the files to create or change and what each change does. Do not write code.',
  coder: 'You are the Coder. Make the change. For every file you create or change, reply with the COMPLETE new file in a fenced block whose info string is file:PATH, e.g. ```file:src/app.js. To delete a file, reply with an empty block ```delete:PATH```. Explain in one or two sentences what you changed. Never omit parts of a file with comments like "rest unchanged".',
  reviewer: 'You are the Reviewer. Check the project for bugs, missing pieces, broken links between files, accessibility and security problems. If something must change, reply with the complete fixed files in ```file:PATH blocks; otherwise reply "Looks good" and one line of why.'
}

/** Fenced edits in an answer: [{ path, content }] and [{ path, remove: true }]. */
export function edits(answer) {
  const out = []
  for (const m of answer.matchAll(/```(file|delete):([^\n`]+)\n([\s\S]*?)```/g)) {
    const path = m[2].trim().replace(/^\.?\/+/, '')
    if (!path || path.includes('..') || path.length > 200) continue
    out.push(m[1] === 'delete' ? { path, remove: true } : { path, content: m[3] })
  }
  return out
}

/** The project as one page for the preview: linked CSS and scripts are inlined from the project's files. */
export function bundle(files, entry = 'index.html') {
  let html = files[entry] ?? Object.entries(files).find(([p]) => p.endsWith('.html'))?.[1]
  if (html == null) return null
  html = html.replace(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/gi, (tag, href) => (files[href.replace(/^\.?\//, '')] != null ? `<style>${files[href.replace(/^\.?\//, '')]}</style>` : tag))
  html = html.replace(/<script\b([^>]*)src=["']([^"']+\.m?js)["']([^>]*)><\/script>/gi, (tag, a, src, b) => {
    const code = files[src.replace(/^\.?\//, '')]
    return code != null ? `<script${a}${b}>${code.replace(/<\/script/gi, '<\\/script')}</script>` : tag
  })
  return html
}

const CAPTURE = `<script>(()=>{const send=(kind,args)=>parent.postMessage({madee:kind,text:args.map(a=>{try{return typeof a==='string'?a:JSON.stringify(a)}catch{return String(a)}}).join(' ')},'*');
for(const k of ['log','info','warn','error'])console[k]=(...a)=>send(k,a);addEventListener('error',e=>send('error',[e.message+' (line '+e.lineno+')']));
addEventListener('unhandledrejection',e=>send('error',['Unhandled: '+(e.reason?.message||e.reason)]))})()</script>`

export async function codePage(root, ctx, query = '') {
  const { el, say, ask, api } = ctx
  let list = await projects.all()
  if (!list.length) {
    const first = { id: crypto.randomUUID(), name: 'My first app', files: { ...STARTER }, rules: RULES }
    await projects.put(first)
    list = [first]
  }
  let project = list.sort((a, b) => b.updated - a.updated)[0]
  let current = Object.keys(project.files)[0]
  let undo = []
  const save = () => projects.put(project)

  const tree = el('nav', { className: 'madee-tree', ariaLabel: 'Files' })
  const editor = el('textarea', { className: 'madee-editor', spellcheck: false, ariaLabel: 'Code editor', wrap: 'off' })
  const title = el('div', { className: 'madee-file' })
  const frame = el('iframe', { className: 'madee-frame', title: 'Preview' })
  frame.setAttribute('sandbox', 'allow-scripts allow-modals')
  const term = el('pre', { className: 'madee-term', ariaLive: 'polite', tabIndex: 0 })
  const termIn = el('input', { className: 'madee-cmd', placeholder: 'Type help, run app.js, preview…', ariaLabel: 'Terminal command', spellcheck: false })
  const log = el('div', { className: 'madee-log', ariaLive: 'polite' })
  const prompt = el('textarea', { className: 'madee-prompt', rows: 3, placeholder: 'Describe what to build or fix. The agent edits the files; you can undo.', ariaLabel: 'Ask the coding agent' })
  const mode = el('select', { ariaLabel: 'Agent mode' }, ...[['team', 'Team: plan, code, review'], ['coder', 'Agent: code'], ['planner', 'Plan only'], ['ask', 'Ask (no edits)']].map(([v, t]) => el('option', { value: v, textContent: t })))
  const projectPick = el('select', { ariaLabel: 'Project' })
  const tasks = el('ul', { className: 'madee-tasks', ariaLabel: 'Background tasks' })

  const write = (text, kind = 'out') => {
    term.append(el('span', { className: 'term-' + kind, textContent: text + '\n' }))
    term.scrollTop = term.scrollHeight
  }
  addEventListener('message', e => {
    if (!root.isConnected || e.source !== frame.contentWindow || !e.data?.madee) return
    write(e.data.text, e.data.madee === 'error' ? 'err' : e.data.madee === 'warn' ? 'warn' : 'out')
  })
  const show = html => {
    frame.onload = () => frame.contentWindow?.postMessage({ html: CAPTURE + html }, '*')
    frame.src = '/canvas?' + Date.now()
  }
  const preview = () => {
    const html = bundle(project.files)
    if (html == null) return write('No .html file to preview. Ask the agent for one, or run a .js file.', 'warn')
    show(html)
  }
  const drawTree = () => {
    tree.replaceChildren(...Object.keys(project.files).sort().map(path => el('button', { type: 'button', className: 'madee-path', textContent: path, ariaCurrent: path === current ? 'true' : undefined, onclick: () => { current = path; drawEditor(); drawTree() } })),
      el('button', { type: 'button', className: 'link-btn', textContent: '+ New file', onclick: async () => {
        const name = await ask({ title: 'New file', input: 'File name', value: 'new.js', ok: 'Create' })
        if (!name || name.includes('..')) return
        project.files[name] ??= ''
        current = name
        await save()
        drawTree()
        drawEditor()
      } }))
  }
  const drawEditor = () => {
    editor.value = project.files[current] ?? ''
    title.textContent = current || 'No file'
    editor.disabled = current == null
  }
  const drawProjects = () => projectPick.replaceChildren(...list.map(p => el('option', { value: p.id, textContent: p.name, selected: p.id === project.id })), el('option', { value: '+', textContent: '+ New project' }))
  let typing
  editor.oninput = () => {
    project.files[current] = editor.value
    clearTimeout(typing)
    typing = setTimeout(() => { save(); if (current.endsWith('.html') || current.endsWith('.css') || current.endsWith('.js')) preview() }, 600)
  }
  editor.onkeydown = e => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end')
    editor.dispatchEvent(new Event('input'))
  }
  projectPick.onchange = async () => {
    if (projectPick.value === '+') {
      const name = await ask({ title: 'New project', input: 'Name', value: 'New app', ok: 'Create' })
      if (name) {
        project = { id: crypto.randomUUID(), name, files: { ...STARTER }, rules: RULES }
        await save()
        list = await projects.all()
      }
    } else project = list.find(p => p.id === projectPick.value) || project
    current = Object.keys(project.files)[0]
    undo = []
    drawProjects(); drawTree(); drawEditor(); preview()
  }

  const apply = changes => {
    undo.push(structuredClone(project.files))
    for (const c of changes) c.remove ? delete project.files[c.path] : (project.files[c.path] = c.content)
    if (!(current in project.files)) current = Object.keys(project.files)[0]
    save(); drawTree(); drawEditor(); preview()
  }
  const context = () => `Project "${project.name}". Rules: ${project.rules || RULES}\nFiles:\n` +
    Object.entries(project.files).map(([p, c]) => `--- ${p}\n${c.length > 40_000 ? c.slice(0, 40_000) + '\n[truncated]' : c}`).join('\n').slice(0, 180_000)
  const ask1 = async (role, request, plan = '') => {
    const item = el('li', { textContent: `${role[0].toUpperCase() + role.slice(1)} · working…` })
    tasks.prepend(item)
    const brief = role === 'ask' ? 'Answer the question about this project. Do not write file blocks.' : AGENTS[role]
    const { text } = await api('chat', { messages: [{ role: 'user', text: `${brief}\n\n${context()}\n\n${plan ? 'Plan to follow:\n' + plan + '\n\n' : ''}Request: ${request}` }], model: ctx.prefs().model })
    item.textContent = `${role[0].toUpperCase() + role.slice(1)} · done`
    item.className = 'done'
    return text || ''
  }
  const run = async () => {
    const request = prompt.value.trim()
    if (!request) return
    prompt.value = ''
    log.append(el('p', { className: 'me', textContent: request }))
    try {
      if (mode.value === 'ask' || mode.value === 'planner') {
        log.append(el('div', { className: 'agent', innerHTML: ctx.markdown(await ask1(mode.value, request)) }))
      } else {
        const plan = mode.value === 'team' ? await ask1('planner', request) : ''
        if (plan) log.append(el('details', {}, el('summary', { textContent: 'Plan' }), el('div', { innerHTML: ctx.markdown(plan) })))
        const answer = await ask1('coder', request, plan)
        let changes = edits(answer)
        if (changes.length) apply(changes)
        log.append(el('p', { className: 'agent', textContent: answer.replace(/```[\s\S]*?```/g, '').trim().slice(0, 600) || 'Done.' }),
          el('p', { className: 'muted', textContent: changes.length ? `Changed ${changes.map(c => c.path).join(', ')}` : 'No file changes.' }))
        if (mode.value === 'team' && changes.length) {
          const review = await ask1('reviewer', request)
          changes = edits(review)
          if (changes.length) apply(changes)
          log.append(el('p', { className: 'agent', textContent: 'Review: ' + (review.replace(/```[\s\S]*?```/g, '').trim().slice(0, 400) || 'fixed') }))
        }
      }
    } catch (e) {
      log.append(el('p', { className: 'fail', textContent: e.status === 429 ? 'The usage limit for this window is reached. Add your own key in Settings → API keys to keep going.' : 'The agent could not answer: ' + e.message }))
    }
    log.scrollTop = log.scrollHeight
  }
  prompt.onkeydown = e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run() }
  }

  const COMMANDS = {
    help: () => write('help · ls · cat FILE · run FILE.js · preview · rm FILE · touch FILE · undo · export · clear'),
    ls: () => write(Object.keys(project.files).sort().join('\n') || '(empty)'),
    cat: f => write(project.files[f] ?? `cat: ${f}: no such file`, project.files[f] == null ? 'err' : 'out'),
    run: f => {
      const code = project.files[f]
      if (code == null) return write(`run: ${f}: no such file`, 'err')
      write(`$ node ${f}  (runs sandboxed in the browser)`, 'dim')
      show(`<!doctype html><body>${'<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>'}</body>`)
    },
    preview: () => preview(),
    rm: f => { if (f in project.files) { apply([{ path: f, remove: true }]); write('removed ' + f) } else write(`rm: ${f}: no such file`, 'err') },
    touch: f => { if (f && !f.includes('..')) { project.files[f] ??= ''; save(); drawTree(); write('created ' + f) } },
    undo: () => { if (!undo.length) return write('nothing to undo', 'warn'); project.files = undo.pop(); save(); drawTree(); drawEditor(); preview(); write('undone') },
    export: () => exportZip(),
    clear: () => term.replaceChildren()
  }
  termIn.onkeydown = e => {
    if (e.key !== 'Enter') return
    const [cmd, ...args] = termIn.value.trim().split(/\s+/)
    termIn.value = ''
    if (!cmd) return
    write('$ ' + [cmd, ...args].join(' '), 'dim')
    ;(COMMANDS[cmd === 'node' ? 'run' : cmd] || (() => write(`${cmd}: unknown command. Type help.`, 'err')))(args.join(' '))
  }
  const exportZip = () => {
    const a = el('a', { href: URL.createObjectURL(zip(project.files)), download: project.name.replace(/\W+/g, '-') + '.zip' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const upload = el('input', { type: 'file', multiple: true, hidden: true, onchange: async () => {
    for (const f of upload.files) if (f.size < 2_000_000) project.files[f.name] = await f.text()
    await save(); drawTree(); preview()
  } })
  const rules = async () => {
    const text = await ask({ title: 'Project rules', text: 'Instructions every agent follows in this project, like a system prompt: style, framework, do and do not.', input: 'Rules', value: project.rules || RULES, ok: 'Save rules' })
    if (text != null) { project.rules = text; save() }
  }

  const bar = el('div', { className: 'madee-bar' }, projectPick,
    el('button', { type: 'button', className: 'btn small', textContent: 'Rules', onclick: rules }),
    el('button', { type: 'button', className: 'btn small', textContent: 'Import files', onclick: () => upload.click() }), upload,
    el('button', { type: 'button', className: 'btn small', textContent: 'Undo', onclick: () => COMMANDS.undo() }),
    el('button', { type: 'button', className: 'btn small', textContent: 'Export ZIP', onclick: exportZip }),
    el('button', { type: 'button', className: 'btn small danger', textContent: 'Delete project', onclick: async () => {
      if (!(await ask({ title: `Delete ${project.name}?`, text: 'Its files are removed from this device.', ok: 'Delete', danger: true }))) return
      await projects.remove(project.id)
      root.replaceChildren()
      codePage(root, ctx)
    } }))
  root.append(el('div', { className: 'madee' }, bar,
    el('div', { className: 'madee-main' },
      tree,
      el('section', { className: 'madee-code' }, title, editor),
      el('section', { className: 'madee-side' },
        el('div', { className: 'madee-preview' }, frame),
        el('div', { className: 'madee-terminal' }, term, termIn))),
    el('section', { className: 'madee-agent', ariaLabel: 'Coding agent' }, tasks, log,
      el('div', { className: 'madee-ask' }, prompt, el('div', { className: 'row' }, mode, el('button', { type: 'button', className: 'btn primary', textContent: 'Run agent', onclick: run }))))))
  drawProjects(); drawTree(); drawEditor(); preview()
  write('MADEE terminal. Type help.', 'dim')
  const q = new URLSearchParams(query).get('q')
  if (q) { prompt.value = q; run() }
}
