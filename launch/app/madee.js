// MADEE (Beta): a full coding workspace in the browser, in the spirit of Cursor, Windsurf, Claude Code and Codex.
// Pro mode is an IDE: menu bar, explorer, search, source control with GitHub, tabs and a split editor (CodeMirror),
// a preview with an element inspector, terminals (a sandboxed shell, or PowerShell/CMD/bash on a paired computer
// through the Companion), problems, and an AI panel whose agents plan, edit, review and run in parallel; every
// edit waits as a diff the person accepts or rejects, and every request leaves a checkpoint to restore. Simple mode
// is the same project for non-developers: describe it, watch it, change it in words.
// Projects live on this device (IndexedDB). Project code only runs inside the sandboxed /canvas frame: no origin,
// no storage, no network. Online answers use the person's own API keys when saved (Settings → API keys).
import { madeeMore } from './madee-more.js'
import { zip } from './docs.js'
import * as core from './madee-core.js'
import { client as github } from './madee-github.js'
import * as ext from './madee-ext.js'
import { icon } from './icons.js'
import { base64 } from './intake.js'
import { sectionBox } from './section.js'
import { keycap } from './detect.js'

const SETTINGS_KEY = 'ocade.madee.settings'
const GH_KEY = 'ocade.madee.github'
const DEFAULTS = { fontSize: 14, tabSize: 2, wrap: false, theme: 'dark', autosave: 600, autoAccept: false, aiComplete: false, mode: 'pro', full: true }
const settings = () => ({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') })
const saveSettings = s => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))

// The agents. Each is a role with its own instructions; Team runs them one after another on the same goal.
export const AGENTS = {
  planner: 'You are the Planner. Read the project and the request, then reply with a short numbered plan: the files to create or change and what each change does. Do not write code.',
  coder: 'You are the Coder. Make the change. For every file you create or change, reply with the COMPLETE new file in a fenced block whose info string is file:PATH, e.g. ```file:src/app.js. To delete a file, reply with an empty block ```delete:PATH```. Explain in one or two sentences what you changed. Never omit parts of a file with comments like "rest unchanged". The preview has no network: for 3D use `import * as THREE from \'three\'` and addons such as `three/addons/controls/OrbitControls.js`; they are provided offline. Use type="module" scripts for imports. To remember a lasting fact about this project, add a ```memory block with one short line. To run commands in the project terminal (ls, cat, grep, git, run FILE.js, npm run NAME), put one per line in a ```shell block; the person approves them.',
  reviewer: 'You are the Reviewer. Check the project for bugs, missing pieces, broken links between files, accessibility and security problems. If something must change, reply with the complete fixed files in ```file:PATH blocks; otherwise reply "Looks good" and one line of why.',
  ask: 'Answer the question about this project. Do not write file blocks.',
  inline: 'You rewrite the selected code as asked. Reply with ONLY the replacement code in one fenced block ```replace ... ```, nothing else.'
}
const SLASH = {
  '/fix': 'Fix every problem listed under Problems, and any bug you find.',
  '/explain': 'Explain how this project works, file by file, in plain words.',
  '/test': 'Add a small test page tests.html that checks the main behaviour and shows pass/fail.',
  '/review': 'Review the project for bugs, accessibility and security, and fix what matters.',
  '/init': 'Write AGENTS.md for this project: what it is, how the files fit together, conventions, and how to run it.',
  '/plan': null, '/clear': null, '/commit': null
}

const CAPTURE = `<script>(()=>{const send=(kind,args)=>parent.postMessage({madee:kind,text:args.map(a=>{try{return typeof a==='string'?a:JSON.stringify(a)}catch{return String(a)}}).join(' ')},'*');
for(const k of ['log','info','warn','error'])console[k]=(...a)=>send(k,a);addEventListener('error',e=>send('error',[e.message+' (line '+e.lineno+')']));
addEventListener('unhandledrejection',e=>send('error',['Unhandled: '+(e.reason?.message||e.reason)]));
let on=false,box;const path=n=>{const p=[];for(;n&&n.nodeType===1&&n!==document.documentElement;n=n.parentElement){let s=n.tagName.toLowerCase();if(n.id){p.unshift(s+'#'+n.id);break}const c=[...n.classList].slice(0,2).join('.');if(c)s+='.'+c;const sib=n.parentElement?[...n.parentElement.children].filter(k=>k.tagName===n.tagName):[];if(sib.length>1)s+=':nth-of-type('+(sib.indexOf(n)+1)+')';p.unshift(s)}return p.join(' > ')};
addEventListener('message',e=>{if(e.source!==parent||e.data?.madee!=='inspect')return;on=e.data.on;if(!on&&box)box.remove()});
addEventListener('mousemove',e=>{if(!on)return;const r=e.target.getBoundingClientRect();box??=Object.assign(document.createElement('div'),{style:'position:fixed;pointer-events:none;outline:2px solid #4f8cff;background:#4f8cff22;z-index:2147483647'});document.body.append(box);Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'})},true);
addEventListener('click',e=>{if(!on)return;e.preventDefault();e.stopPropagation();parent.postMessage({madee:'picked',path:path(e.target),html:e.target.outerHTML.slice(0,1200),text:(e.target.innerText||'').slice(0,200)},'*')},true)})()</script>`

let editorModule
const loadEditor = () => (editorModule ??= import(new URL('/app-code.js' + new URL(import.meta.url).search, location.origin).href).catch(e => { editorModule = null; throw e }))
const libCache = {}
const loadLib = name => (libCache[name] ??= fetch(core.LIBS[name]).then(r => r.text()))

export async function codePage(root, ctx, query = '') {
  const { el, say, ask, api, openMenu } = ctx
  // Icon buttons carry their name as label and tooltip (with the shortcut), so nothing is unlabeled.
  // `name` is an icons.js name, or a raw SVG path for the debugger's step glyphs.
  const glyph = (name, size) => { if (!name.startsWith('M')) return icon(name, size); const s = icon('more', size); s.firstChild.setAttribute('d', name); return s }
  const ib = (name, label, onclick, extra = {}) => el('button', { type: 'button', className: 'mib', title: label, ariaLabel: extra.ariaLabel || label.replace(/ \(.*\)$/, ''), onclick, ...extra }, glyph(name, 16))
  const cm = await loadEditor()
  let opts = settings()
  let all = await core.projects.all()
  if (!all.length) {
    const first = core.newProject('My first app', 'blank')
    await core.projects.put(first)
    all = [first]
  }
  const RESCUE = 'ocade.madee.rescue', KEPT = 'This project was also changed in another tab. Both versions are kept: yours is now a copy.'
  const by = crypto.randomUUID() // this page, among all tabs that have the project open
  const rescued = JSON.parse(localStorage.getItem(RESCUE) || 'null')
  if (rescued) {
    const p = all.find(x => x.id === rescued.id)
    if (p && await core.projects.save(Object.assign(p, { files: rescued.files, updated: rescued.updated }), rescued.by)) say(KEPT)
    localStorage.removeItem(RESCUE)
    all = await core.projects.all()
  }
  let project = upgrade(all.sort((a, b) => b.updated - a.updated)[0])
  // Other tabs hear about each save, so a project open twice stays one project.
  const tabs = new BroadcastChannel('ocade.madee')
  let saveTimer
  const save = async () => {
    clearTimeout(saveTimer)
    saveTimer = undefined
    const copied = await core.projects.save(project, by)
    tabs.postMessage(project.id)
    if (!copied) return
    all = await core.projects.all()
    drawProjects()
    say(KEPT)
  }
  tabs.onmessage = async e => {
    if (!shell.isConnected) return tabs.close()
    if (e.data !== project.id || saveTimer) return
    const theirs = (await core.projects.all()).find(p => p.id === e.data)
    if (!theirs || saveTimer || theirs.id !== project.id) return
    Object.assign(project, upgrade(theirs))
    redraw()
  }
  // What was typed since the last autosave survives a reload, a closed tab or another page of the app.
  const leave = e => {
    if (saveTimer) {
      if (e.type === 'pagehide') try { localStorage.setItem(RESCUE, JSON.stringify({ id: project.id, files: project.files, updated: project.updated, by })) } catch { /* too large: the save below is the only chance */ }
      save()
    }
    if (shell.isConnected) return
    for (const type of ['pagehide', 'hashchange']) removeEventListener(type, leave)
  }
  for (const type of ['pagehide', 'hashchange']) addEventListener(type, leave)
  const saveSoon = () => { clearTimeout(saveTimer); status.saving.textContent = '●'; saveTimer = setTimeout(async () => { await save(); status.saving.textContent = '' }, opts.autosave) }

  // ---------- layout ----------
  const status = { branch: el('button', { type: 'button', className: 'mstat', title: 'Branch' }), problems: el('button', { type: 'button', className: 'mstat', title: 'Problems' }),
    cursor: el('span', { className: 'mstat' }), lang: el('span', { className: 'mstat' }), pc: el('span', { className: 'mstat' }), saving: el('span', { className: 'mstat', title: 'Saving' }) }
  const menubar = el('nav', { className: 'mbar', ariaLabel: 'Menu' })
  const activity = el('nav', { className: 'mact', ariaLabel: 'Side bar' })
  const side = el('section', { className: 'mside' })
  const groups = [el('section', { className: 'mgroup' }), el('section', { className: 'mgroup' })]
  const tabsBar = [...['Open files', 'Open files, second group'].map(ariaLabel => el('div', { className: 'mtabs', role: 'group', ariaLabel }))]
  const host = [el('div', { className: 'mhost' }), el('div', { className: 'mhost' })]
  groups.forEach((g, i) => g.append(tabsBar[i], host[i]))
  // The welcome page when no file is open, like a fresh Cursor or VS Code window.
  const welcome = el('div', { className: 'mwelcome' })
  groups[0].append(welcome)
  const previewBox = el('div', { className: 'mpreview' })
  const panel = el('section', { className: 'mpanel' })
  const chat = el('aside', { className: 'mchat', ariaLabel: 'AI agent' })
  status.indent = el('span', { className: 'mstat' })
  status.blame = el('span', { className: 'mstat mblame', title: 'Last commit that changed this line' })
  const statusbar = el('footer', { className: 'mstatus' }, status.branch, status.problems, status.saving, el('span', { className: 'grow' }), status.blame, status.pc, status.cursor, status.indent, el('span', { className: 'mstat', textContent: 'UTF-8' }), status.lang)
  const shell = el('div', { className: 'madee' })
  root.append(shell)

  // ---------- editors ----------
  const view = { tabs: [[], []], active: [null, null], split: true, second: 'preview', sideView: 'explorer', panelTab: 'terminal', panelOpen: true, sideOpen: true, chatOpen: true }
  const editors = host.map((h, i) => cm.createEditor({
    parent: h, settings: { ...opts, extensions: ext.active() }, files: () => project.files,
    onBreakpoints: (path, lines) => {
      project.breakpoints ||= {}
      if (lines.length) project.breakpoints[path] = lines.sort((a, b) => a - b); else delete project.breakpoints[path]
      saveSoon()
      if (view.sideView === 'debug' && view.sideOpen) drawSide()
    },
    onChange: (path, text) => {
      if (project.files[path] === text) return
      project.files[path] = text
      const other = editors[1 - i]
      if (other.path === path) other.set(text)
      saveSoon()
      drawTabs(); lintSoon()
      if (/\.(html|css|m?js)$/.test(path)) previewSoon()
    },
    onCursor: c => { status.cursor.textContent = `Ln ${c.line}, Col ${c.col}${c.selected ? ` (${c.selected} selected)` : ''}`; blameLine(editors[i].path, c.line) },
    complete: opts.aiComplete ? async ({ path, before, after }) => {
      const { text } = await api('chat', { messages: [{ role: 'user', text: `Complete the code at <CURSOR> in ${path}. Reply with only the text to insert, no fences.\n\n${before}<CURSOR>${after}` }], model: ctx.prefs().model })
      return (text || '').replace(/^```\w*\n?|```$/g, '')
    } : null
  }))
  let focused = 0
  host.forEach((h, i) => h.addEventListener('focusin', () => { focused = i }))
  const ed = () => editors[focused]
  const openFile = (path, group = focused, line) => {
    if (!(path in project.files)) return
    if (group === 1 && view.second === 'preview') view.second = 'file'
    if (!view.tabs[group].includes(path)) view.tabs[group].push(path)
    view.active[group] = path
    editors[group].open(path, project.files[path], project.breakpoints?.[path] || [])
    status.lang.textContent = langName(path)
    status.indent.textContent = `Spaces: ${opts.tabSize}`
    address.textContent = path.endsWith('.html') ? path : address.textContent
    focused = group
    drawTabs(); drawGroups()
    if (view.sideView === 'explorer') drawSide()
    if (line) editors[group].goto(line)
    lint()
  }
  const closeTab = (path, group) => {
    const t = view.tabs[group]
    const i = t.indexOf(path)
    if (i < 0) return
    t.splice(i, 1)
    if (view.active[group] === path) {
      view.active[group] = t[Math.min(i, t.length - 1)] ?? null
      if (view.active[group]) editors[group].open(view.active[group], project.files[view.active[group]], project.breakpoints?.[view.active[group]] || [])
    }
    if (group === 1 && !t.length) view.second = 'preview'
    drawTabs(); drawGroups()
  }
  const tab = (props, on, ...kids) => { const node = el('div', props, ...kids); node.dataset.on = on; return node }
  const drawTabs = () => {
    const base = core.headFiles(project)
    tabsBar.forEach((bar, g) => {
      bar.replaceChildren(...view.tabs[g].map(path => {
        const changed = base[path] !== project.files[path]
        const on = String(view.active[g] === path)
        return tab({ className: 'mtab', title: path }, on,
          el('button', { type: 'button', className: 'mtab-name', ariaCurrent: on, textContent: path.split('/').pop() + (changed ? ' ●' : ''), onclick: () => openFile(path, g) }),
          el('button', { type: 'button', className: 'mtab-x', ariaLabel: 'Close ' + path, textContent: '×', onclick: () => closeTab(path, g) }))
      }), ...(g === 1 ? [tab({ className: 'mtab' }, String(view.second === 'preview'), el('button', { type: 'button', className: 'mtab-preview', ariaCurrent: String(view.second === 'preview'), textContent: 'Preview', onclick: () => { view.second = 'preview'; drawGroups(); preview() } }))] : []))
    })
  }
  const drawGroups = () => {
    groups[1].hidden = !view.split
    host[1].hidden = view.second === 'preview'
    previewBox.hidden = !view.split || view.second !== 'preview'
    for (const g of [0, 1]) host[g].classList.toggle('empty', !view.active[g])
    welcome.hidden = Boolean(view.active[0])
    if (!welcome.hidden && !welcome.childElementCount) welcome.append(el('h2', { textContent: 'MADEE' }), el('p', { className: 'muted', textContent: 'Code with agents. Everything stays on this device.' }),
      el('div', { className: 'mwelcome-grid' }, ...[['file-plus', 'New file', 'Ctrl+Alt+N', () => newFile()], ['search', 'Open file', 'Ctrl+P', () => quickOpen()], ['folder-plus', 'New project from a template', '', () => newProjectDialog()],
        ['spark', 'Ask the agent', 'Ctrl+L', () => { view.chatOpen = true; drawGroups(); agent.prompt.focus() }], ['branch', 'Import from GitHub', '', () => showSide('scm')], ['terminal', 'Open terminal', 'Ctrl+`', () => { view.panelOpen = true; view.panelTab = 'terminal'; drawGroups(); drawPanel() }]]
        .map(([ic, t, k, fn]) => el('button', { type: 'button', className: 'mwelcome-item', onclick: fn }, icon(ic, 18), el('span', { textContent: t }), el('kbd', { textContent: k })))))
    shell.classList.toggle('no-side', !view.sideOpen)
    shell.classList.toggle('no-panel', !view.panelOpen)
    shell.classList.toggle('no-chat', !view.chatOpen)
    shell.classList.toggle('simple', opts.mode === 'simple')
    shell.dataset.mtheme = cm.THEMES[opts.theme] ? (cm.THEMES[opts.theme].dark ? 'dark' : 'light') : opts.theme
    drawDebugBar()
  }

  // ---------- preview ----------
  const frame = el('iframe', { className: 'madee-frame', title: 'Preview' })
  frame.setAttribute('sandbox', 'allow-scripts allow-modals')
  let device = 'desktop'
  let inspecting = false
  const picked = el('div', { className: 'mpicked', hidden: true })
  const address = el('span', { className: 'maddr', textContent: 'index.html' })
  const inspectBtn = ib('inspect', 'Inspect: pick an element to see its DOM path and ask the agent about it', e => {
    inspecting = !inspecting
    e.currentTarget.setAttribute('aria-pressed', String(inspecting))
    frame.contentWindow?.postMessage({ madee: 'inspect', on: inspecting }, '*')
  }, { ariaLabel: 'Inspect', ariaPressed: 'false' })
  const previewBar = el('div', { className: 'mpbar' },
    ib('refresh', 'Reload preview (Ctrl+F5)', () => preview()), address,
    el('select', { className: 'mpill', ariaLabel: 'Device size', title: 'Device size', onchange: e => { device = e.target.value; frame.dataset.device = device } },
      ...[['desktop', 'Desktop'], ['tablet', 'Tablet 768'], ['phone', 'Phone 390']].map(([v, t]) => el('option', { value: v, textContent: t }))),
    inspectBtn, ib('external', 'Open in new tab', () => popOut()))
  previewBox.append(previewBar, el('div', { className: 'mframe-wrap' }, frame), picked)
  groups[1].append(previewBox)
  const message = async html => {
    const imports = core.importsFor(Object.values(project.files).join('\n'))
    const need = [...new Set(Object.values(imports))]
    const libs = Object.fromEntries(await Promise.all(need.map(async k => [k, await loadLib(k)])))
    return { html: CAPTURE + html, libs, imports }
  }
  let lastHtml = ''
  let previewTimer
  const show = async html => {
    clearTimeout(previewTimer) // a live preview still waiting must not replace the program that was just started
    lastHtml = html
    const msg = await message(html)
    if (lastHtml !== html) return
    frame.onload = () => { frame.contentWindow?.postMessage(msg, '*'); if (inspecting) setTimeout(() => frame.contentWindow?.postMessage({ madee: 'inspect', on: true }, '*'), 50) }
    frame.src = '/canvas?' + Date.now()
  }
  const preview = () => {
    const html = core.bundle(project.files)
    if (html == null) return term.write('No .html file to preview. Ask the agent for one, or run a .js file.', 'warn')
    show(html)
  }
  const previewSoon = () => { if (debug.on) return; clearTimeout(previewTimer); previewTimer = setTimeout(preview, 500) }
  const popOut = async () => {
    const w = window.open('/canvas?' + Date.now(), '_blank')
    if (!w) return say('Allow pop-ups to open the preview in a new tab.')
    const msg = await message(lastHtml || core.bundle(project.files) || '')
    let n = 0
    const t = setInterval(() => { try { w.postMessage(msg, '*') } catch {} if (++n > 20) clearInterval(t) }, 150)
  }
  addEventListener('message', e => {
    if (!shell.isConnected || e.source !== frame.contentWindow || !e.data?.madee) return
    if (e.data.madee === 'trace') return debug.trace(e.data.steps, e.data.full)
    if (e.data.madee === 'picked') {
      picked.hidden = false
      picked.replaceChildren(el('code', { textContent: e.data.path }),
        el('button', { type: 'button', className: 'btn small primary', textContent: 'Ask AI about this element', onclick: () => {
          agent.attach(`Element ${e.data.path}:\n${e.data.html}`, 'Element')
          agent.prompt.focus()
        } }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Find in code', onclick: () => {
          const id = /#([\w-]+)/.exec(e.data.path)?.[1] || /\.([\w-]+)/.exec(e.data.path.split(' > ').pop())?.[1]
          if (id) runSearch(id)
        } }))
      return
    }
    output.write(e.data.text, e.data.madee)
  })

  // ---------- terminal ----------
  const term = terminalPanel()
  const output = outputPanel()
  const problemsList = el('ul', { className: 'mproblems' })
  let problems = []
  const lint = () => {
    problems = []
    const styled = ext.active().includes('eslint')
    for (const [path, text] of Object.entries(project.files)) for (const p of [...cm.lint(path, text), ...(styled ? ext.style(path, text) : [])]) problems.push({ path, ...p })
    status.problems.textContent = `⊗ ${problems.length}`
    problemsList.replaceChildren(...(problems.length ? problems.map(p => el('li', {}, el('button', { type: 'button', className: 'link-btn', textContent: `${p.path}:${p.line}:${p.col}`, onclick: () => openFile(p.path, 0, p.line) }), ' ' + p.message))
      : [el('li', { className: 'muted', textContent: 'No problems found.' })]))
    for (const [g, e] of editors.entries()) if (view.active[g]) e.diagnostics(problems.filter(p => p.path === view.active[g]))
  }
  let lintTimer
  const lintSoon = () => { clearTimeout(lintTimer); lintTimer = setTimeout(lint, 400) }
  const panelTabs = { terminal: ['Terminal', term.node], problems: ['Problems', problemsList], output: ['Console', output.node] }
  let panelDrawn = false
  const drawPanel = () => {
    panel.replaceChildren(el('div', { className: 'mpanel-tabs' }, el('div', { role: 'tablist', ariaLabel: 'Panel' },
      ...Object.entries(panelTabs).map(([k, [label]]) => el('button', { type: 'button', role: 'tab', ariaSelected: String(view.panelTab === k), textContent: label + (k === 'problems' ? ` (${problems.length})` : ''), onclick: () => { view.panelTab = k; drawPanel() } }))),
      el('span', { className: 'grow' }),
      view.panelTab === 'output' ? el('button', { type: 'button', className: 'btn small', textContent: 'Send errors to agent', onclick: () => {
        const errs = [...output.node.querySelectorAll('.term-err')].map(n => n.textContent.trim()).slice(-20)
        if (!errs.length) return say('No errors in the console.')
        agent.attach('Console errors:\n' + errs.join('\n'), '@console errors'); agent.prompt.value ||= 'Fix these console errors.'; view.chatOpen = true; drawGroups(); agent.prompt.focus()
      } }) : '',
      el('button', { type: 'button', className: 'icon-x', ariaLabel: 'Close panel', textContent: '×', onclick: () => { view.panelOpen = false; drawGroups() } })),
    panelTabs[view.panelTab][1])
    if (view.panelTab === 'terminal' && panelDrawn) term.focus() // not on opening the page: that would scroll a phone and open its keyboard
    panelDrawn = true
  }

  function outputPanel() {
    const node = el('pre', { className: 'madee-term mconsole', ariaLive: 'polite', tabIndex: 0 })
    return { node, write: (text, kind = 'log') => { node.append(el('span', { className: 'term-' + (kind === 'error' ? 'err' : kind === 'warn' ? 'warn' : 'out'), textContent: text + '\n' })); node.scrollTop = node.scrollHeight; if (kind === 'error') term.write(text, 'err') } }
  }

  function terminalPanel() {
    const sessions = []
    let active = 0
    const tabs = el('div', { className: 'mterm-tabs' })
    const body = el('div', { className: 'mterm-body' })
    const node = el('div', { className: 'madee-terminal' }, tabs, body)
    const add = profile => {
      const out = el('pre', { className: 'madee-term', ariaLive: 'polite', tabIndex: 0 })
      const input = el('input', { className: 'madee-cmd', placeholder: profile.device ? `${profile.label} command…` : 'Type help, ls, run app.js, git status…', ariaLabel: 'Terminal command', spellcheck: false, autocomplete: 'off' })
      const s = { profile, out, input, history: [], at: 0, cwd: '' }
      input.onkeydown = e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          s.at = Math.max(0, Math.min(s.history.length, s.at + (e.key === 'ArrowUp' ? -1 : 1)))
          input.value = s.history[s.at] ?? ''
          return
        }
        if (e.key === 'Tab') {
          e.preventDefault()
          const word = input.value.split(' ').pop()
          const hit = Object.keys(project.files).find(p => p.startsWith(word))
          if (hit && word) input.value = input.value.slice(0, -word.length) + hit
          return
        }
        if (e.key === 'c' && e.ctrlKey && !input.selectionEnd) { write('^C', 'dim'); input.value = ''; return }
        if (e.key !== 'Enter') return
        const line = input.value.trim()
        input.value = ''
        if (!line) return
        s.history.push(line)
        s.at = s.history.length
        exec(s, line)
      }
      sessions.push(s)
      active = sessions.length - 1
      draw()
      write(profile.device ? `${profile.label} on ${profile.device.name}. Commands run on that computer through the Companion; each one is a Control task.` : 'MADEE shell (sandboxed in this browser). Type help.', 'dim')
      return s
    }
    const draw = () => {
      tabs.replaceChildren(...sessions.map((s, i) => tab({ className: 'mtab' }, String(i === active),
        el('button', { type: 'button', className: 'mtab-name', ariaCurrent: String(i === active), textContent: s.profile.label, onclick: () => { active = i; draw() } }),
        sessions.length > 1 ? el('button', { type: 'button', className: 'mtab-x', ariaLabel: 'Kill terminal', textContent: '×', onclick: () => { sessions.splice(i, 1); active = Math.max(0, active - (i <= active)); draw() } }) : '')),
      el('button', { type: 'button', className: 'btn small', textContent: '+', title: 'New terminal', ariaLabel: 'New terminal', onclick: e => openMenu(e.currentTarget, profiles().map(p => ({ text: p.label + (p.device ? ' · ' + p.device.name : ''), icon: 'code', run: () => add(p) }))) }))
      const s = sessions[active]
      body.replaceChildren(s.out, s.input)
    }
    const write = (text, kind = 'out', s = sessions[active]) => {
      s.out.append(el('span', { className: 'term-' + kind, textContent: text + '\n' }))
      s.out.scrollTop = s.out.scrollHeight
    }
    const exec = async (s, line) => {
      write((s.profile.device ? 'PS> ' : '$ ') + line, 'dim', s)
      if (s.profile.device) return remote(s, line)
      for (const part of line.split(/\s*&&\s*/)) {
        const ok = await shellRun(part, text => write(text, 'out', s), text => write(text, 'err', s), s)
        if (ok === false) break
      }
    }
    // A command on the person's own computer: a task with scope terminal:SHELL, which the Companion runs as-is.
    const remote = async (s, command) => {
      const { data, error } = await ctx.sb.from('ocade_app_tasks').insert({ goal: command.slice(0, 4000), device_id: s.profile.device.id, user_id: ctx.state.session.user.id, permission: 'full', scope: ['terminal:' + s.profile.shell] }).select('id').single()
      if (error) return write(/task_limit/.test(error.message) ? 'The Control limit for this window is reached.' : 'Could not send the command: ' + error.message, 'err', s)
      const started = Date.now()
      while (Date.now() - started < 15 * 60_000) {
        await new Promise(r => setTimeout(r, 1200))
        if (!shell.isConnected) return
        const { data: t } = await ctx.sb.from('ocade_app_tasks').select('status,result').eq('id', data.id).single()
        if (t && ['done', 'failed', 'cancelled'].includes(t.status)) {
          const text = String(t.result || '')
          const code = /^exit (\d+)/.exec(text)?.[1]
          return write(text.replace(/^exit \d+\n?/, '') || `(${t.status})`, code && code !== '0' ? 'err' : t.status === 'done' ? 'out' : 'err', s)
        }
      }
      write('No answer from the computer yet. Is the Companion running?', 'warn', s)
    }
    return { node, add, write: (t, k) => write(t, k), focus: () => sessions[active]?.input.focus(), run: line => exec(sessions[active], line), sessions }
  }
  const profiles = () => [{ label: 'MADEE shell' }, ...(ctx.state.devices || []).filter(d => !ctx.deviceIsPhone(d)).flatMap(d => {
    const win = /win/i.test(d.platform || '')
    return (win ? [['powershell', 'PowerShell'], ['cmd', 'Command Prompt'], ['bash', 'Git Bash']] : [['bash', 'bash'], ['zsh', 'zsh'], ['pwsh', 'PowerShell']])
      .map(([shell, label]) => ({ label, shell, device: d }))
  })]

  // The sandboxed shell: Unix-like commands over the project's files, plus git, run and preview.
  async function shellRun(line, out, err, s) {
    // Output redirection (echo hi > a.txt, cat a > b, ls >> list.txt), outside quotes.
    const redirect = /^((?:[^"'>]|"[^"]*"|'[^']*')*?)\s*(>>?)\s*(\S+)$/.exec(line)
    let target = null
    let append = false
    if (redirect) { line = redirect[1]; append = redirect[2] === '>>'; target = core.clean(at(s, redirect[3])); if (!core.validPath(target)) { err('bad file name'); return false } }
    const args = (line.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(a => a.replace(/^["']|["']$/g, ''))
    const [cmd, ...rest] = args
    const fn = SHELL[cmd]
    if (!fn) { err(`${cmd}: command not found. Type help.`); return false }
    let text = ''
    const ok = await fn(rest, t => (target ? (text += t + '\n') : out(t)), err, s)
    if (target) { project.files[target] = (append ? project.files[target] ?? '' : '') + text; changed() }
    return ok
  }
  const at = (s, p) => p.startsWith('/') ? p.slice(1) : (s.cwd ? s.cwd + '/' : '') + p
  const exists = path => path in project.files
  const isDir = path => !path || Object.keys(project.files).some(p => p.startsWith(path + '/'))
  const changed = () => { saveSoon(); redraw() }
  const redraw = () => { drawSide(); drawTabs(); lint(); previewSoon(); for (const [g, e] of editors.entries()) if (view.active[g] && view.active[g] in project.files) e.set(project.files[view.active[g]]); else if (view.active[g]) closeTab(view.active[g], g) }
  const SHELL = {
    help: (_, out) => out(['Files: ls [dir] · tree · cd DIR · pwd · cat F · head F · tail F · wc F · touch F · mkdir D · rm F|D · mv A B · cp A B · echo TEXT > F · grep TEXT · find NAME · open F',
      'Run:   run F.js · node F.js · node -e CODE · preview · npm run NAME (package.json scripts) · js (REPL: js 1+2)',
      'Git:   git status · git diff [F] · git add . · git commit -m MSG · git log · git branch [NAME] · git checkout NAME · git push',
      'Other: clear · undo · export · history · date · whoami', 'Your computer: + then PowerShell, Command Prompt or bash (needs the Companion).'].join('\n')),
    ls: ([d = ''], out, err, s) => {
      const dir = core.clean(at(s, d))
      if (dir && !isDir(dir)) return exists(dir) ? out(dir) : (err(`ls: ${d}: no such directory`), false)
      const names = new Set(Object.keys(project.files).filter(p => !dir || p.startsWith(dir + '/')).map(p => p.slice(dir ? dir.length + 1 : 0).split('/')).map(p => p.length > 1 ? p[0] + '/' : p[0]))
      out([...names].sort().join('  ') || '(empty)')
    },
    tree: (_, out) => { const walk = (n, pad) => n.children.flatMap(c => [pad + c.name + (c.dir ? '/' : ''), ...(c.dir ? walk(c, pad + '  ') : [])]); out(walk(core.tree(project.files), '').join('\n') || '(empty)') },
    cd: ([d = ''], out, err, s) => { const dir = core.clean(d === '..' ? s.cwd.split('/').slice(0, -1).join('/') : d === '/' || !d ? '' : at(s, d)); if (dir && !isDir(dir)) return (err(`cd: ${d}: no such directory`), false); s.cwd = dir },
    pwd: (_, out, err, s) => out('/' + s.cwd),
    cat: ([f], out, err, s) => { const p = core.clean(at(s, f || '')); return exists(p) ? out(project.files[p]) : (err(`cat: ${f}: no such file`), false) },
    head: ([f], out, err, s) => { const p = core.clean(at(s, f || '')); return exists(p) ? out(project.files[p].split('\n').slice(0, 10).join('\n')) : (err(`head: ${f}: no such file`), false) },
    tail: ([f], out, err, s) => { const p = core.clean(at(s, f || '')); return exists(p) ? out(project.files[p].split('\n').slice(-10).join('\n')) : (err(`tail: ${f}: no such file`), false) },
    wc: ([f], out, err, s) => { const p = core.clean(at(s, f || '')); if (!exists(p)) return (err(`wc: ${f}: no such file`), false); const t = project.files[p]; out(`${t.split('\n').length} lines ${t.split(/\s+/).filter(Boolean).length} words ${t.length} chars ${p}`) },
    touch: (fs, out, err, s) => { for (const f of fs) { const p = core.clean(at(s, f)); if (!core.validPath(p)) return (err('touch: bad name ' + f), false); project.files[p] ??= '' } changed() },
    mkdir: (ds, out, err, s) => { for (const d of ds.filter(d => d !== '-p')) { const p = core.clean(at(s, d)); if (!core.validPath(p)) return (err('mkdir: bad name ' + d), false); if (!isDir(p)) project.files[p + '/.gitkeep'] = '' } changed() },
    rm: (fs, out, err, s) => { for (const f of fs.filter(f => !/^-/.test(f))) { const p = core.clean(at(s, f)); if (!exists(p) && !isDir(p)) return (err(`rm: ${f}: no such file`), false); core.removePath(project.files, p) } changed() },
    mv: ([a, b], out, err, s) => { const from = core.clean(at(s, a || '')); const to = core.clean(at(s, b || '')); if (!exists(from) && !isDir(from)) return (err(`mv: ${a}: no such file`), false); if (!core.validPath(to)) return (err('mv: bad target'), false); renamePath(from, to) },
    cp: ([a, b], out, err, s) => { const from = core.clean(at(s, a || '')); const to = core.clean(at(s, b || '')); if (!exists(from)) return (err(`cp: ${a}: no such file`), false); if (!core.validPath(to)) return (err('cp: bad target'), false); project.files[to] = project.files[from]; changed() },
    echo: (words, out) => out(words.join(' ')),
    grep: ([q, ...more], out, err) => { if (!q) return (err('grep: pattern needed'), false); const hits = core.search(project.files, [q, ...more].join(' ')); out(hits.slice(0, 200).map(h => `${h.path}:${h.line}: ${h.text.trim()}`).join('\n') || '(no matches)') },
    find: ([q = ''], out) => out(Object.keys(project.files).filter(p => p.toLowerCase().includes(q.replace(/^-name\s*/, '').replace(/\*/g, '').toLowerCase())).join('\n') || '(nothing)'),
    open: ([f], out, err, s) => { const p = core.clean(at(s, f || '')); return exists(p) ? openFile(p, 0) : (err(`open: ${f}: no such file`), false) },
    run: ([f], out, err, s) => runFile(core.clean(at(s, f || '')), err),
    node: async ([flag, ...rest], out, err, s) => flag === '-e' ? SHELL.js(rest, out, err) : flag ? runFile(core.clean(at(s, flag)), err) : out('Use node FILE.js or node -e CODE'),
    js: async (code, out, err) => {
      // A REPL in the sandbox: the expression runs in a fresh preview frame and its value comes back in the console.
      const src = code.join(' ')
      if (!src) return out('js EXPRESSION, for example js [1,2,3].map(x => x * 2)')
      view.panelTab = 'output'; drawPanel()
      // The sandbox forbids eval, so the expression becomes the script itself; syntax errors reach the console.
      show(`<!doctype html><script type="module">const v = await (${src.replace(/<\/script/gi, '<\\/script')}
);console.log('=> '+(typeof v==='string'?v:JSON.stringify(v)))</script>`)
    },
    npm: ([sub, name], out, err) => {
      if (sub === 'install' || sub === 'i') return out('Packages are not installed in the sandbox. three.js is built in: import * as THREE from "three".')
      let scripts = {}
      try { scripts = JSON.parse(project.files['package.json'] || '{}').scripts || {} } catch { return (err('package.json is not valid JSON'), false) }
      if (sub !== 'run' && sub !== 'start') return out('npm run NAME · npm start')
      const script = scripts[sub === 'start' ? 'start' : name]
      if (!script) return out('Scripts: ' + (Object.keys(scripts).join(', ') || '(none in package.json)'))
      return shellRun(script.replace(/^node\s+/, 'run '), out, err, term.sessions[0])
    },
    preview: () => { view.second = 'preview'; view.split = true; drawGroups(); preview() },
    git: (args, out, err) => git(args, out, err),
    clear: (_, out, err, s) => s.out.replaceChildren(),
    undo: (_, out) => { const c = checkpoints.pop(); if (!c) return out('nothing to undo'); project.files = c.files; changed(); out('restored checkpoint: ' + c.label) },
    export: () => exportZip(),
    history: (_, out, err, s) => out(s.history.map((h, i) => `${i + 1}  ${h}`).join('\n')),
    date: (_, out) => out(new Date().toString()),
    whoami: (_, out) => out(ctx.state.session?.user?.email || 'you')
  }
  const runFile = (p, err) => {
    const code = project.files[p]
    if (code == null) return (err(`run: ${p}: no such file`), false)
    view.panelTab = 'output'; drawPanel()
    output.write(`$ node ${p}  (runs sandboxed in the browser)`, 'info')
    show(`<!doctype html><body><script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script></body>`)
  }

  // ---------- source control ----------
  const git = (args, out, err) => {
    const [sub, ...rest] = args
    const base = core.headFiles(project)
    const list = core.changes(base, project.files)
    const G = {
      status: () => out(`On branch ${project.branch}\n` + (list.length ? list.map(c => `  ${c.kind.padEnd(9)} ${c.path}`).join('\n') : 'nothing to commit, working tree clean')),
      diff: ([f]) => out((f ? [{ path: f }] : list).map(c => `--- ${c.path}\n` + core.diff(base[c.path] ?? '', project.files[c.path] ?? '').filter(l => l.op !== ' ').map(l => l.op + l.text).join('\n')).join('\n') || 'no changes'),
      add: () => out('(every change is staged; commit when ready)'),
      commit: r => { const m = r[0] === '-m' ? r.slice(1).join(' ') : r.join(' '); if (!m) return (err('git commit -m "message"'), false); if (!list.length) return out('nothing to commit'); const c = core.commit(project, m); save(); drawSide(); drawTabs(); out(`[${project.branch} ${c.id}] ${m}\n ${list.length} file(s) changed`) },
      log: () => out(core.log(project).map(c => `${c.id}  ${new Date(c.at).toLocaleString()}  ${c.message}`).join('\n')),
      branch: ([n]) => { if (!n) return out(Object.keys(project.branches).map(b => (b === project.branch ? '* ' : '  ') + b).join('\n')); if (!core.branch(project, n)) return (err('bad or existing branch name'), false); save(); drawStatus(); out(`Switched to a new branch '${n}'`) },
      checkout: ([n, m]) => { if (n === '-b') return G.branch([m]); if (list.length) return (err('commit your changes first'), false); if (!core.checkout(project, n)) return (err(`no branch ${n}`), false); save(); changed(); drawStatus(); out(`Switched to branch '${n}'`) },
      push: () => pushGithub().then(() => out('pushed'), e => err(e.message))
    }
    if (!G[sub]) { err('git ' + (sub || '') + ': try status, diff, commit -m, log, branch, checkout, push'); return false }
    return G[sub](rest)
  }
  const drawStatus = () => { status.branch.textContent = '⎇ ' + project.branch; status.pc.textContent = (ctx.state.devices || []).some(d => ctx.deviceOnline(d) && !ctx.deviceIsPhone(d)) ? '● PC connected' : '' }

  const ghToken = () => localStorage.getItem(GH_KEY) || ''
  async function pushGithub() {
    if (!project.github?.repo || !ghToken()) throw new Error('Connect GitHub first (Source control → GitHub).')
    const c = await github(ghToken()).push(project.github.repo, project.branch, Object.fromEntries(Object.entries(project.files).filter(([p]) => !p.endsWith('/.gitkeep'))), core.head(project)?.message || 'Update from MADEE')
    say(`Pushed ${c.sha.slice(0, 7)} to ${project.github.repo}@${project.branch}`)
  }

  // ---------- side bar ----------
  const collapsed = new Set()
  const ACT = { explorer: ['Explorer', 'Ctrl+Shift+E'], search: ['Search', 'Ctrl+Shift+F'], scm: ['Source control', 'Ctrl+Shift+G'], debug: ['Run and Debug', 'Ctrl+Shift+D'], extensions: ['Extensions', 'Ctrl+Shift+X'], agents: ['Agents', ''], settings: ['Settings', 'Ctrl+,'] }
  const drawActivity = () => activity.replaceChildren(...Object.entries(ACT).map(([k, [label, key]]) => el('button', { type: 'button', className: 'mact-btn', ariaPressed: String(view.sideView === k && view.sideOpen), title: label + (key ? ` (${key})` : ''), ariaLabel: label, onclick: () => showSide(k, true) }, icon({ explorer: 'files', search: 'search', scm: 'branch', debug: 'play', extensions: 'grid', agents: 'spark', settings: 'settings' }[k], 22))))
  const showSide = (k, toggle = false) => { if (toggle && view.sideView === k && view.sideOpen) view.sideOpen = false; else { view.sideView = k; view.sideOpen = true } drawActivity(); drawSide(); drawGroups() }
  let searchState = { q: '', replace: '', regex: false, caseSensitive: false, wholeWord: false }
  const runSearch = q => { searchState.q = q; view.sideView = 'search'; view.sideOpen = true; drawActivity(); drawSide(); drawGroups() }
  const drawSide = () => {
    const S = { explorer: drawExplorer, search: drawSearch, scm: drawScm, debug: () => debug.view(), extensions: drawExtensions, agents: drawAgents, settings: drawSettings }
    const actions = {
      explorer: [ib('file-plus', 'New file (Ctrl+Alt+N)', () => newFile()), ib('folder-plus', 'New folder', () => newFolder()), ib('upload', 'Import files', () => upload.click()), ib('folder', 'Import a folder', () => uploadDir.click()), ib('collapse', 'Collapse folders', () => { for (const n of Object.keys(project.files)) { const d = n.split('/').slice(0, -1); d.forEach((_, i) => collapsed.add(d.slice(0, i + 1).join('/'))) } drawSide() })],
      search: [ib('refresh', 'Refresh results', () => drawSide())],
      scm: [ib('refresh', 'Refresh', () => drawSide())],
      debug: debug.on ? [ib('refresh', 'Restart (Ctrl+Shift+F5)', () => debug.start()), ib('stop', 'Stop (Shift+F5)', () => debug.stop())] : [],
      extensions: [ib('refresh', 'Refresh', () => drawSide())],
      agents: [], settings: []
    }[view.sideView]
    side.replaceChildren(el('div', { className: 'mside-head' }, el('h3', { className: 'mside-title', textContent: ACT[view.sideView][0] }), el('div', { className: 'mside-actions' }, ...actions)),
      view.sideView === 'explorer' ? el('div', { className: 'mworkspace', title: project.name }, '▾ ' + project.name) : '', S[view.sideView]())
    drawStatus()
  }
  const drawExplorer = () => {
    const base = core.headFiles(project)
    const row = (n, depth) => {
      const mark = n.dir ? '' : !(n.path in base) ? 'U' : base[n.path] !== project.files[n.path] ? 'M' : ''
      const b = el('button', { type: 'button', className: 'madee-path' + (n.dir ? ' dir' : ''), style: `padding-inline-start:${8 + depth * 12}px`, ariaCurrent: view.active[focused] === n.path ? 'true' : undefined,
        textContent: (n.dir ? (collapsed.has(n.path) ? '▸ ' : '▾ ') : '') + n.name, title: n.path,
        onclick: () => { if (n.dir) { collapsed.has(n.path) ? collapsed.delete(n.path) : collapsed.add(n.path); drawSide() } else openFile(n.path) },
        oncontextmenu: e => { e.preventDefault(); fileMenu(e.currentTarget, n) } })
      if (mark) b.append(el('span', { className: 'mmark ' + mark, textContent: mark }))
      b.draggable = true
      b.ondragstart = e => e.dataTransfer.setData('text/madee-path', n.path)
      if (n.dir) { b.ondragover = e => e.preventDefault(); b.ondrop = e => { e.preventDefault(); const from = e.dataTransfer.getData('text/madee-path'); if (from && from !== n.path) renamePath(from, n.path + '/' + from.split('/').pop()) } }
      return [b, ...(n.dir && !collapsed.has(n.path) ? n.children.filter(c => c.name !== '.gitkeep').flatMap(c => row(c, depth + 1)) : [])]
    }
    const listNode = el('nav', { className: 'madee-tree', ariaLabel: 'Files' }, ...core.tree(project.files).children.filter(c => c.name !== '.gitkeep').flatMap(n => row(n, 0)))
    listNode.ondragover = e => e.preventDefault()
    listNode.ondrop = e => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files) }
    return el('div', { className: 'mexplorer' }, listNode)
  }
  const fileMenu = (anchor, n) => openMenu(anchor, [
    !n.dir && { text: 'Open', icon: 'files', run: () => openFile(n.path) },
    !n.dir && { text: 'Open to the side', icon: 'files', run: () => { view.split = true; openFile(n.path, 1) } },
    n.dir && { text: 'New file here', icon: 'plus', run: () => newFile(n.path + '/') },
    { text: 'Rename', icon: 'edit', run: async () => { const to = await ask({ title: 'Rename', input: 'New path', value: n.path, ok: 'Rename' }); if (to && core.validPath(core.clean(to))) renamePath(n.path, core.clean(to)) } },
    !n.dir && { text: 'Duplicate', icon: 'copy', run: () => { const dot = n.path.lastIndexOf('.'); const to = dot > 0 ? n.path.slice(0, dot) + '-copy' + n.path.slice(dot) : n.path + '-copy'; project.files[to] = project.files[n.path]; changed() } },
    { text: 'Copy path', icon: 'copy', run: () => ctx.copy(n.path) },
    !n.dir && { text: 'Add to chat', icon: 'spark', run: () => agent.mention(n.path) },
    '-',
    { text: 'Delete', icon: 'trash', danger: true, run: async () => { if (await ask({ title: `Delete ${n.path}?`, text: 'You can restore it from a checkpoint or commit.', ok: 'Delete', danger: true })) { checkpoint('Delete ' + n.path); core.removePath(project.files, n.path); changed() } } }
  ])
  const renamePath = (from, to) => {
    checkpoint(`Rename ${from}`)
    for (const [a, b] of core.move(project.files, from, to)) for (const g of [0, 1]) { const i = view.tabs[g].indexOf(a); if (i >= 0) view.tabs[g][i] = b; if (view.active[g] === a) view.active[g] = b; editors[g].rename(a, b) }
    changed()
  }
  const newFile = async (prefix = '') => {
    const name = core.clean(await ask({ title: 'New file', input: 'File name', value: prefix + 'new.js', ok: 'Create' }) || '')
    if (!core.validPath(name)) return
    project.files[name] ??= ''
    changed(); openFile(name)
  }
  const newFolder = async () => {
    const name = core.clean(await ask({ title: 'New folder', input: 'Folder name', value: 'src', ok: 'Create' }) || '')
    if (core.validPath(name)) { project.files[name + '/.gitkeep'] = ''; changed() }
  }
  const importFiles = async files => {
    let n = 0
    for (const f of files) {
      if (f.size > 2_000_000) continue
      const text = await f.text()
      if (text.includes('\u0000')) continue
      const p = core.clean(f.webkitRelativePath || f.name)
      if (core.validPath(p)) { project.files[p] = text; n++ }
    }
    changed(); say(`Imported ${n} file(s).`)
  }
  const upload = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => importFiles(upload.files) })
  const uploadDir = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => importFiles(uploadDir.files) })
  uploadDir.webkitdirectory = true

  const drawSearch = () => {
    const results = el('div', { className: 'msearch-results' })
    const q = el('input', { type: 'search', placeholder: 'Search', ariaLabel: 'Search in files', value: searchState.q })
    const r = el('input', { placeholder: 'Replace', ariaLabel: 'Replace with', value: searchState.replace })
    const flag = (k, label, title) => el('button', { type: 'button', className: 'btn small', textContent: label, title, ariaPressed: String(searchState[k]), onclick: e => { searchState[k] = !searchState[k]; e.currentTarget.setAttribute('aria-pressed', String(searchState[k])); find() } })
    const find = () => {
      searchState.q = q.value; searchState.replace = r.value
      const hits = core.search(project.files, q.value, searchState)
      const by = Object.groupBy ? Object.groupBy(hits, h => h.path) : hits.reduce((a, h) => ((a[h.path] ||= []).push(h), a), {})
      results.replaceChildren(el('p', { className: 'muted', textContent: q.value ? `${hits.length} result(s) in ${Object.keys(by).length} file(s)` : '' }),
        ...Object.entries(by).map(([path, hs]) => el('details', { open: true }, el('summary', { textContent: `${path} (${hs.length})` }),
          ...hs.slice(0, 100).map(h => el('button', { type: 'button', className: 'msearch-hit', textContent: `${h.line}: ${h.text.trim()}`, onclick: () => openFile(h.path, 0, h.line) })))))
    }
    q.oninput = find
    setTimeout(() => { q.focus(); find() })
    return el('div', { className: 'msearch' }, q, r, el('div', { className: 'row' }, flag('caseSensitive', 'Aa', 'Match case'), flag('wholeWord', 'ab', 'Whole word'), flag('regex', '.*', 'Regular expression'),
      el('button', { type: 'button', className: 'btn small', textContent: 'Replace all', onclick: () => {
        if (!q.value) return
        let next
        try { next = core.replaceEverywhere(project.files, q.value, r.value, searchState) } catch { return say('That regular expression is not valid.') }
        checkpoint('Replace ' + q.value); Object.assign(project.files, next); changed(); find(); say(`Replaced in ${Object.keys(next).length} file(s).`)
      } })), results)
  }
  const diffView = (title, a, b) => {
    const lines = core.diff(a, b)
    const d = el('dialog', { className: 'mdiff-dialog' }, el('h3', { textContent: title }),
      el('pre', { className: 'mdiff' }, ...lines.map(l => el('span', { className: 'd' + ({ '+': 'add', '-': 'del', ' ': 'eq' })[l.op], textContent: l.op + ' ' + l.text + '\n' }))),
      el('form', { method: 'dialog' }, el('button', { className: 'btn', textContent: 'Close' })))
    d.onclose = () => d.remove()
    document.body.append(d); d.showModal()
  }
  const drawScm = () => {
    const base = core.headFiles(project)
    const list = core.changes(base, project.files)
    const msg = el('textarea', { rows: 2, placeholder: `Message (commit on ${project.branch})`, ariaLabel: 'Commit message' })
    const repo = el('input', { placeholder: 'owner/repository', ariaLabel: 'GitHub repository', value: project.github?.repo || '' })
    const gh = ghToken()
    return el('div', { className: 'mscm' },
      msg,
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small primary', textContent: 'Commit', disabled: !list.length, onclick: () => { const m = msg.value.trim() || 'Update ' + list.map(c => c.path).join(', ').slice(0, 80); core.commit(project, m); save(); drawSide(); drawTabs(); say('Committed.') } }),
        el('button', { type: 'button', className: 'btn small', textContent: '✦ Write message', disabled: !list.length, onclick: async e => {
          e.currentTarget.disabled = true
          try { msg.value = (await ai('Write a one-line conventional commit message for this diff. Reply with the message only.\n\n' + list.map(c => `--- ${c.path}\n` + core.diff(base[c.path] ?? '', project.files[c.path] ?? '').filter(l => l.op !== ' ').slice(0, 80).map(l => l.op + l.text).join('\n')).join('\n'))).trim().split('\n')[0] } catch (x) { say(aiError(x)) }
          e.currentTarget.disabled = false
        } })),
      el('h4', { textContent: `Changes (${list.length})` }),
      el('ul', { className: 'mchanges' }, ...list.map(c => el('li', {}, el('button', { type: 'button', className: 'link-btn', textContent: `${c.kind[0].toUpperCase()} ${c.path}`, onclick: () => diffView(c.path, base[c.path] ?? '', project.files[c.path] ?? '') }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Discard', onclick: () => { c.kind === 'added' ? delete project.files[c.path] : (project.files[c.path] = base[c.path]); changed() } })))),
      el('h4', { textContent: 'Branch' }),
      el('div', { className: 'row' }, el('select', { ariaLabel: 'Branch', onchange: e => git(['checkout', e.target.value], say, say) }, ...Object.keys(project.branches).map(b => el('option', { value: b, textContent: b, selected: b === project.branch }))),
        el('button', { type: 'button', className: 'btn small', textContent: 'New branch', onclick: async () => { const n = await ask({ title: 'New branch', input: 'Name', value: 'feature', ok: 'Create' }); if (n) git(['branch', n], say, say) } })),
      el('h4', { textContent: 'History' }),
      el('ol', { className: 'mhistory' }, ...core.log(project).slice(0, 30).map(c => el('li', {}, el('span', { textContent: `${c.id} ${c.message}` }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Restore', title: 'Make the files match this commit', onclick: () => { checkpoint('Before restoring ' + c.id); project.files = structuredClone(c.files); changed() } })))),
      el('h4', { textContent: 'GitHub' }),
      gh ? el('p', { className: 'muted', textContent: 'Connected with a token saved on this device.' }) : el('p', { className: 'muted', textContent: 'Connect with a fine-grained personal access token (Contents and Pull requests: read and write). It stays on this device.' }),
      el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn small', textContent: gh ? 'Change token' : 'Connect GitHub', onclick: async () => {
        const t = await ask({ title: 'GitHub token', text: 'Paste a fine-grained personal access token. It is stored only in this browser.', input: 'Token', type: 'password', ok: 'Connect' })
        if (!t) return
        try { const u = await github(t.trim()).user(); localStorage.setItem(GH_KEY, t.trim()); say('Connected as ' + u.login); drawSide() } catch (x) { say('GitHub refused the token: ' + x.message) }
      } }), gh ? el('button', { type: 'button', className: 'btn small', textContent: 'Disconnect', onclick: () => { localStorage.removeItem(GH_KEY); drawSide() } }) : ''),
      repo,
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small', textContent: 'Import repo', disabled: !gh, onclick: async () => {
          try {
            say('Importing…')
            const { files, branch, skipped } = await github(gh).pull(repo.value.trim())
            const p = core.newProject(repo.value.trim().split('/')[1], 'blank')
            p.files = files; p.commits = []; p.branch = branch; p.branches = { [branch]: null }; p.github = { repo: repo.value.trim() }
            core.commit(p, 'Imported from GitHub')
            await core.projects.put(p); all = await core.projects.all(); switchTo(p)
            say(`Imported ${Object.keys(files).length} file(s)${skipped ? `, skipped ${skipped} binary or large` : ''}.`)
          } catch (x) { say('Import failed: ' + x.message) }
        } }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Push', disabled: !gh, onclick: async () => { project.github = { repo: repo.value.trim() }; save(); try { await pushGithub() } catch (x) { say('Push failed: ' + x.message) } } }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Pull request', disabled: !gh, onclick: async () => {
          try { project.github = { repo: repo.value.trim() }; await pushGithub(); const pr = await github(gh).pullRequest(project.github.repo, project.branch, core.head(project)?.message || 'Update from MADEE', 'Made with MADEE.'); say('Opened pull request #' + pr.number); window.open(pr.html_url, '_blank', 'noopener') } catch (x) { say('Pull request failed: ' + x.message) }
        } })))
  }
  const drawSettings = () => {
    const field = (label, input) => el('label', { className: 'mfield' }, el('span', { textContent: label }), input)
    const set = (k, v) => { opts[k] = v; saveSettings(opts); applyExtensions() }
    return el('div', { className: 'msettings' },
      field('Font size', el('input', { type: 'number', min: 10, max: 28, value: opts.fontSize, onchange: e => set('fontSize', +e.target.value) })),
      field('Tab size', el('select', { onchange: e => set('tabSize', +e.target.value) }, ...[2, 4, 8].map(n => el('option', { value: n, textContent: n, selected: n === opts.tabSize })))),
      field('Word wrap', el('input', { type: 'checkbox', checked: opts.wrap, onchange: e => set('wrap', e.target.checked) })),
      field('Editor theme', el('select', { onchange: e => set('theme', e.target.value) }, ...[['dark', 'Dark'], ['light', 'Light'], ...ext.active().filter(id => cm.THEMES[id]).map(id => [id, cm.THEMES[id].label])].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === opts.theme })))),
      field('Autosave delay (ms)', el('input', { type: 'number', min: 100, max: 10000, step: 100, value: opts.autosave, onchange: e => set('autosave', +e.target.value) })),
      field('Accept agent edits automatically', el('input', { type: 'checkbox', checked: opts.autoAccept, onchange: e => set('autoAccept', e.target.checked) })),
      field('AI completions on Ctrl+Space (next open)', el('input', { type: 'checkbox', checked: opts.aiComplete, onchange: e => set('aiComplete', e.target.checked) })),
      el('h4', { textContent: 'Project rules' }),
      el('p', { className: 'muted', textContent: 'Every agent also reads AGENTS.md, CLAUDE.md, .cursorrules and .windsurfrules from the project.' }),
      el('textarea', { rows: 5, ariaLabel: 'Project rules', value: project.rules || core.RULES, onchange: e => { project.rules = e.target.value; save() } }),
      el('h4', { textContent: 'Memories' }),
      el('ul', { className: 'mmem' }, ...(project.memories || []).map((m, i) => el('li', {}, m, ' ', el('button', { type: 'button', className: 'link-btn', textContent: 'Forget', onclick: () => { project.memories.splice(i, 1); save(); drawSide() } })))),
      el('button', { type: 'button', className: 'btn small', textContent: 'Add memory', onclick: async () => { const m = await ask({ title: 'Remember', input: 'Fact', ok: 'Remember' }); if (m) { (project.memories ||= []).push(m.slice(0, 300)); save(); drawSide() } } }),
      el('h4', { textContent: 'Keyboard shortcuts' }),
      el('dl', { className: 'mkeys' }, ...Object.entries(KEYS).flatMap(([k, [label]]) => [el('dt', { textContent: k }), el('dd', { textContent: label })])))
  }

  // ---------- checkpoints and pending changes ----------
  const checkpoints = []
  const checkpoint = label => { checkpoints.push({ label, files: structuredClone(project.files), at: Date.now() }); if (checkpoints.length > 50) checkpoints.shift(); return checkpoints.length - 1 }
  const pending = [] // [{ path, before, after, remove, run }]
  const accept = items => {
    if (!items.length) return
    for (const c of items) { c.remove ? core.removePath(project.files, c.path) : (project.files[c.path] = c.after); pending.splice(pending.indexOf(c), 1) }
    changed(); agent.drawPending()
    if (!view.active[0] && items[0] && !items[0].remove) openFile(items[0].path, 0)
    // Like Cursor's lint loop: problems introduced by the change are offered straight back to the agent.
    const mine = problems.filter(p => items.some(c => c.path === p.path))
    if (mine.length) agent.note(`${mine.length} problem(s) in the accepted files.`, { fix: true })
  }
  const runShell = async lines => {
    view.panelOpen = true; view.panelTab = 'terminal'; drawGroups(); drawPanel()
    for (const line of lines) await term.run(line)
  }
  const reject = items => { for (const c of items) pending.splice(pending.indexOf(c), 1); agent.drawPending() }
  const propose = (changes, run) => {
    const items = changes.map(c => ({ path: c.path, before: project.files[c.path] ?? '', after: c.remove ? '' : c.content, remove: Boolean(c.remove), run }))
    for (const it of items) { const old = pending.findIndex(p => p.path === it.path); if (old >= 0) pending.splice(old, 1) }
    pending.push(...items)
    if (opts.autoAccept) accept([...items])
    else agent.drawPending()
    return items
  }

  // ---------- AI ----------
  const aiError = e => e.name === 'AbortError' ? 'Stopped.' : e.status === 429 ? 'The usage limit for this window is reached. Add your own key in Settings → API keys to keep going.' : e.status === 503 || /unavailable/.test(e.message) ? 'The AI provider is not answering right now. Try again, or add your own key in Settings → API keys.' : 'The agent could not answer: ' + e.message
  const ai = async (text, signal, search = false, files = []) => (await api('chat', { messages: [{ role: 'user', text, ...(files.length ? { files } : {}) }], model: agent.model() || ctx.prefs().model, ...(search ? { search: true } : {}) }, signal)).text || ''
  const rulesText = () => [project.rules || core.RULES, ...core.RULE_FILES.filter(f => project.files[f]).map(f => `From ${f}:\n${project.files[f].slice(0, 6000)}`)].join('\n\n')
  const context = extra => `Project "${project.name}" (branch ${project.branch}).\nRules:\n${rulesText()}\n${project.memories?.length ? 'Memories:\n- ' + project.memories.join('\n- ') + '\n' : ''}Files:\n` +
    Object.entries(project.files).filter(([p]) => !p.endsWith('.gitkeep')).map(([p, c]) => `--- ${p}\n${c.length > 40_000 ? c.slice(0, 40_000) + '\n[truncated]' : c}`).join('\n').slice(0, 180_000) +
    (problems.length ? '\nProblems:\n' + problems.slice(0, 30).map(p => `${p.path}:${p.line}:${p.col} ${p.message}`).join('\n') : '') + (extra ? '\n\n' + extra : '')

  const agent = agentPanel()
  function agentPanel() {
    const runs = []
    let attachments = []
    const thread = () => { project.chats ||= []; if (!project.chats[0]) project.chats.unshift({ id: crypto.randomUUID(), title: 'New chat', messages: [] }); return project.chats[0] }
    const log = el('div', { className: 'madee-log', ariaLive: 'polite' })
    const pendingBox = el('div', { className: 'mpending' })
    const runsList = el('ul', { className: 'madee-tasks', ariaLabel: 'Background tasks' })
    const chips = el('div', { className: 'mchips' })
    const MODES = { coder: ['Agent', 'Edits files; you review every change'], team: ['Team', 'Plans, codes and reviews'], planner: ['Plan', 'Only writes the plan'], ask: ['Ask', 'Answers and changes nothing'] }
    const how = { mode: 'coder', model: '', background: false }
    const models = ctx.state.site?.models?.choices || []
    const box = sectionBox(ctx, 'madee', null, {
      label: 'Ask the coding agent',
      placeholder: 'Ask, plan or build. @ for context, / for commands',
      makes: { tool: true },
      menu: 'Agent options',
      early: true,
      local: text => text.trim().startsWith('/'),
      keys,
      on: () => [
        how.mode !== 'coder' && { text: MODES[how.mode][0], icon: 'spark', end: () => { how.mode = 'coder' } },
        how.model && { text: models.find(x => x.id === how.model)?.label || how.model, icon: 'spark', end: () => { how.model = '' } },
        how.background && { text: 'In the background', icon: 'refresh', end: () => { how.background = false } }
      ].filter(Boolean),
      options: () => [
        { label: 'How the agent works' },
        ...Object.entries(MODES).map(([k, [text, sub]]) => ({ text, sub, icon: 'spark', checked: how.mode === k, run: () => set({ mode: k }) })),
        '-',
        { text: 'Run in background', sub: 'Several can run at once', icon: 'refresh', checked: how.background, run: () => set({ background: !how.background }) },
        models.length > 0 && { text: 'Choose a model', icon: 'settings', run: () => ctx.openMenu(box.dock.querySelector('.icon-btn'), [{ id: '', label: 'Default model' }, ...models].map(x => ({ text: x.label, icon: 'spark', checked: how.model === x.id, run: () => set({ model: x.id }) }))) },
        { text: 'Add context', sub: 'Files, selection, problems, terminal, web', icon: 'at', run: () => { box.composer.set(prompt.value + (prompt.value && !/\s$/.test(prompt.value) ? ' ' : '') + '@'); prompt.focus(); prompt.oninput() } }
      ],
      run: async ({ text, files }, job) => {
        for (const a of files) a.text != null ? attach(`File ${a.file.name}:\n${a.text}`, a.file.name) : attach('', a.file.name, { name: a.file.name, type: a.type, data: await base64(a.file) })
        return work(text || 'Match this design.', job)
      }
    })
    const set = change => { Object.assign(how, change); box.draw(); prompt.focus() }
    const prompt = box.composer.box
    const mentionMenu = el('ul', { className: 'mmention', role: 'listbox', hidden: true })
    const threadPick = el('select', { ariaLabel: 'Chat', onchange: e => { if (e.target.value === '+') project.chats.unshift({ id: crypto.randomUUID(), title: 'New chat', messages: [] }); else { const i = project.chats.findIndex(c => c.id === e.target.value); project.chats.unshift(...project.chats.splice(i, 1)) } save(); drawLog() } })
    const drawThreads = () => threadPick.replaceChildren(...(project.chats || []).slice(0, 30).map(c => el('option', { value: c.id, textContent: c.title.slice(0, 40) })), el('option', { value: '+', textContent: '+ New chat' }))
    const say1 = (role, text, extra = {}) => { const m = { role, text, at: Date.now(), ...extra }; thread().messages.push(m); if (thread().messages.length > 200) thread().messages.shift(); save(); drawMessage(m); return m }
    const drawMessage = m => {
      const node = m.role === 'me' ? el('div', { className: 'me' }, el('p', { textContent: m.text }), m.checkpoint != null ? el('button', { type: 'button', className: 'link-btn', textContent: 'Restore checkpoint', title: 'Put the files back as they were before this request', onclick: async () => { if (m.files && await ask({ title: 'Restore checkpoint?', text: 'The files go back to how they were before this request. You can undo with the terminal command undo.', ok: 'Restore' })) { checkpoint('Before restore'); project.files = structuredClone(m.files); changed() } } }) : '')
        : m.role === 'fail' ? el('p', { className: 'fail', textContent: m.text })
          : m.role === 'plan' ? el('details', { open: true }, el('summary', { textContent: 'Plan' }), el('div', {}, ctx.markdown(m.text)),
            el('button', { type: 'button', className: 'btn small primary', textContent: 'Build this plan', onclick: () => { attach('Plan to follow:\n' + m.text, 'Plan'); set({ mode: 'coder' }); prompt.value = 'Build the plan.'; send() } }))
            : m.role === 'note' ? el('p', { className: 'muted' }, m.text, ...(m.fix ? [' ', el('button', { type: 'button', className: 'btn small', textContent: 'Fix them', onclick: () => { prompt.value = '/fix'; send() } })] : []))
              : el('div', { className: 'agent' }, ctx.markdown(m.text), ...(m.shell?.length ? [el('div', { className: 'row' }, el('code', { textContent: m.shell.join(' · ') }),
                el('button', { type: 'button', className: 'btn small', textContent: 'Run commands', onclick: e => { e.currentTarget.disabled = true; runShell(m.shell) } }))] : []))
      log.append(node)
      log.scrollTop = log.scrollHeight
    }
    const drawLog = () => { drawThreads(); log.replaceChildren(); for (const m of thread().messages) drawMessage(m) }
    const drawChips = () => chips.replaceChildren(...attachments.map((a, i) => el('span', { className: 'chip' }, a.label, el('button', { type: 'button', ariaLabel: 'Remove ' + a.label, textContent: '×', onclick: () => { attachments.splice(i, 1); drawChips() } }))))
    const attach = (text, label, file) => { attachments.push({ text, label, file }); drawChips() }
    const mention = path => attach(`File ${path}:\n${project.files[path]}`, '@' + path)
    const drawRuns = () => runsList.replaceChildren(...runs.slice(-12).reverse().map(r => el('li', { className: r.status === 'done' ? 'done' : r.status }, `${r.title} · ${r.status}`, r.status === 'working' ? el('button', { type: 'button', className: 'link-btn', textContent: ' Stop', onclick: () => r.abort.abort() }) : '')))
    const drawPending = () => {
      pendingBox.hidden = !pending.length
      pendingBox.replaceChildren(el('div', { className: 'row' }, el('strong', { textContent: `${pending.length} change(s) to review` }), el('span', { className: 'grow' }),
        el('button', { type: 'button', className: 'btn small primary', textContent: 'Accept all', onclick: () => accept([...pending]) }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Reject all', onclick: () => reject([...pending]) })),
      ...pending.map(c => { const s = core.stat(core.diff(c.before, c.after)); return el('div', { className: 'mpend-row' },
        el('button', { type: 'button', className: 'link-btn', textContent: `${c.remove ? 'Delete' : c.before ? 'Edit' : 'New'} ${c.path}`, onclick: () => diffView(c.path, c.before, c.after) }),
        el('span', { className: 'mstat-add', textContent: '+' + s.added }), el('span', { className: 'mstat-del', textContent: '−' + s.removed }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Accept', ariaLabel: 'Accept ' + c.path, onclick: () => accept([c]) }),
        el('button', { type: 'button', className: 'btn small', textContent: 'Reject', ariaLabel: 'Reject ' + c.path, onclick: () => reject([c]) })) }))
    }
    const ask1 = async (r, role, request, plan = '') => {
      r.title = `${role === 'coder' ? 'Agent' : role[0].toUpperCase() + role.slice(1)}: ${request.slice(0, 40)}`
      drawRuns()
      return ai(`${AGENTS[role]}\n\n${context(r.extra)}\n\n${plan ? 'Plan to follow:\n' + plan + '\n\n' : ''}Request: ${request}`, r.abort.signal, r.search, r.files)
    }
    const remember = answer => { for (const m of answer.matchAll(/```memory\n([\s\S]*?)```/g)) { (project.memories ||= []).push(m[1].trim().slice(0, 300)); save() } }
    /** Sends what stands in the box, as when a button of the workspace asks something. */
    const send = () => {
      if (box.composer.working()) return say('The agent is still working. Stop it, or let it run in the background.')
      box.composer.set(prompt.value)
      box.composer.submit()
    }
    const DONE = { quiet: true }
    const work = async (request, job) => {
      const slash = request.split(/\s/)[0]
      const handled = await more.slash(slash, request.slice(slash.length).trim())
      if (handled === true) return DONE
      if (handled?.request) request = handled.request
      if (slash === '/clear') { project.chats.unshift({ id: crypto.randomUUID(), title: 'New chat', messages: [] }); save(); drawLog(); return DONE }
      if (slash === '/commit') { view.sideView = 'scm'; view.sideOpen = true; drawSide(); drawGroups(); return DONE }
      let role = how.mode
      if (slash === '/plan') { role = 'planner'; request = request.slice(5).trim() || 'Plan the next steps.' } else if (SLASH[slash]) request = SLASH[slash] + ' ' + request.slice(slash.length).trim()
      if (thread().title === 'New chat') thread().title = request.slice(0, 40)
      const files = structuredClone(project.files)
      checkpoint(request.slice(0, 60))
      say1('me', request, { checkpoint: checkpoints.length - 1, files })
      const r = { title: request.slice(0, 40), status: 'working', abort: new AbortController(), extra: attachments.map(a => a.text).filter(Boolean).join('\n\n'), search: attachments.some(a => a.label === '@web'), files: attachments.map(a => a.file).filter(Boolean) }
      attachments = []; drawChips()
      runs.push(r); drawRuns()
      if (!how.background) job.signal.addEventListener('abort', () => r.abort.abort())
      job.step('Working…')
      const doing = (async () => {
        try {
          if (role === 'ask' || role === 'planner') { const t = await ask1(r, role, request); say1(role === 'planner' ? 'plan' : 'agent', t) } else {
            const plan = role === 'team' ? await ask1(r, 'planner', request) : ''
            if (plan) say1('plan', plan)
            const answer = await ask1(r, 'coder', request, plan)
            remember(answer)
            let changes = core.edits(answer)
            const commands = [...answer.matchAll(/```(?:shell|bash|sh)\n([\s\S]*?)```/g)].flatMap(m => m[1].split('\n').map(l => l.trim()).filter(Boolean)).slice(0, 20)
            const prose = answer.replace(/```[\s\S]*?```/g, '').trim().slice(0, 1200)
            say1('agent', (prose || 'Done.') + (changes.length ? `\n\n**Proposed:** ${changes.map(c => c.path).join(', ')}` : ''), commands.length ? { shell: commands } : {})
            if (changes.length) propose(changes, r)
            if (commands.length && opts.autoAccept) runShell(commands)
            if (role === 'team' && changes.length) {
              const review = await ask1(r, 'reviewer', request + '\n\n(The proposed changes are shown as the current files.)')
              changes = core.edits(review)
              if (changes.length) propose(changes, r)
              say1('agent', 'Review: ' + (review.replace(/```[\s\S]*?```/g, '').trim().slice(0, 600) || 'fixed'))
            }
          }
          r.status = 'done'
        } catch (e) {
          r.status = e.name === 'AbortError' ? 'stopped' : 'failed'
          say1('fail', aiError(e))
        }
        drawRuns()
      })()
      if (how.background) return DONE
      await doing
      return { quiet: true, bad: r.status === 'failed' }
    }
    function keys(e) {
      if (!mentionMenu.hidden && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const items = [...mentionMenu.children]
        let i = items.findIndex(x => x.ariaSelected === 'true')
        if (e.key === 'Escape') { mentionMenu.hidden = true; return }
        if (e.key === 'Enter' || e.key === 'Tab') return items[Math.max(0, i)]?.click()
        i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        items.forEach((x, j) => (x.ariaSelected = String(j === i)))
        return
      }
    }
    prompt.oninput = () => {
      const m = /(^|\s)([@/])([\w./-]*)$/.exec(prompt.value.slice(0, prompt.selectionStart))
      if (!m) { mentionMenu.hidden = true; return }
      const q = m[3].toLowerCase()
      const opts1 = m[2] === '/' ? [...new Set([...Object.keys(SLASH), ...Object.keys(more.SLASH), ...more.customCommands().map(c => c[0])])].filter(s => s.startsWith('/' + q)).map(s => [s, () => { prompt.value = prompt.value.slice(0, prompt.selectionStart - m[3].length - 1) + s + ' '; mentionMenu.hidden = true; prompt.focus() }])
        : [...Object.keys(project.files).filter(p => p.toLowerCase().includes(q) && !p.endsWith('.gitkeep')).slice(0, 8).map(p => [p, () => mention(p)]),
          ...[['selection', () => { const s = ed().selection(); if (s.text) attach(`Selected in ${ed().path} (line ${s.line}):\n${s.text}`, '@selection') }], ['problems', () => attach('Problems:\n' + problems.map(p => `${p.path}:${p.line} ${p.message}`).join('\n'), '@problems')],
            ['web', () => attach('Search the web when it helps, and cite sources.', '@web')], ...more.mentions,
            ['terminal', () => attach('Terminal output:\n' + term.sessions.map(s => s.out.textContent.slice(-3000)).join('\n'), '@terminal')], ['console', () => attach('Console:\n' + output.node.textContent.slice(-3000), '@console')]].filter(([k]) => k.startsWith(q))]
      if (!opts1.length) { mentionMenu.hidden = true; return }
      mentionMenu.replaceChildren(...opts1.map(([label, pick], i) => el('li', { role: 'option', ariaSelected: String(i === 0), textContent: (m[2] === '@' ? '@' : '') + label, onmousedown: e => e.preventDefault(), onclick: () => {
        if (m[2] === '@') prompt.value = prompt.value.slice(0, prompt.selectionStart - m[3].length - 1) + prompt.value.slice(prompt.selectionStart)
        mentionMenu.hidden = true; pick(); prompt.focus()
      } })))
      mentionMenu.hidden = false
    }
    const size = el('span', { className: 'mctx', title: 'Approximate size of the project context each agent reads' })
    const drawSize = () => { size.textContent = `≈${(context().length / 4000).toFixed(1)}k tokens` }
    const sizeTimer = setInterval(() => (shell.isConnected ? drawSize() : clearInterval(sizeTimer)), 3000)
    drawSize()
    const empty = el('div', { className: 'mchat-empty' }, el('strong', { textContent: 'Build with agents' }),
      el('p', { textContent: 'Describe a change. The agent edits files and you review every diff. Use @ for context and / for commands.' }),
      ...[['Explain this project', '/explain'], ['Find and fix bugs', '/fix'], ['Write AGENTS.md', '/init']].map(([t, c]) => el('button', { type: 'button', className: 'mchip-btn', textContent: t, onclick: () => { prompt.value = c; send() } })))
    const observer = new MutationObserver(() => { empty.hidden = log.childElementCount > 0 })
    observer.observe(log, { childList: true })
    chat.append(el('div', { className: 'mchat-head' }, el('span', { className: 'mchat-title', textContent: 'Chat' }), threadPick, size,
        ib('plus', 'New chat', () => { prompt.value = '/clear'; send() }),
        ib('close', 'Close AI panel (Ctrl+Alt+B)', () => { view.chatOpen = false; drawGroups() })),
      empty, log, runsList, pendingBox,
      el('div', { className: 'madee-ask' }, mentionMenu, chips, box.dock))
    empty.hidden = log.childElementCount > 0
    drawLog(); drawPending()
    const note = (text, extra) => say1('note', text, extra)
    return { prompt, attach, mention, drawPending, send, note, model: () => how.model, fit: () => box.composer.fit(), setMode: v => set({ mode: v }), setModel: v => set({ model: v }), thread, drawLog, runs }
  }

  // Inline edit (Ctrl+K): rewrite the selection in place, shown as a diff first.
  // Inline edit (Ctrl+K), as in Cursor: a prompt bar opens over the editor, the answer comes back as a diff to review.
  const inlineEdit = () => {
    const e = ed()
    if (!e.path) return say('Open a file first.')
    const sel = e.selection()
    const group = groups[focused]
    group.querySelector('.minline')?.remove()
    const input = el('input', { ariaLabel: 'Edit instruction', placeholder: sel.text ? 'Edit the selection: describe the change…' : 'Generate code at the cursor…' })
    const go = el('button', { type: 'button', className: 'btn small primary', textContent: 'Generate' })
    const bar = el('form', { className: 'minline' }, icon('spark', 14), input, go, ib('close', 'Cancel (Esc)', () => { bar.remove(); e.focus() }))
    const run = async () => {
      const how = input.value.trim()
      if (!how) return
      go.disabled = input.disabled = true
      go.textContent = 'Generating…'
      try {
        const answer = await ai(`${AGENTS.inline}\n\nFile ${e.path}:\n${project.files[e.path]}\n\nSelected (line ${sel.line}):\n${sel.text || '(nothing: insert at the cursor)'}\n\nInstruction: ${how}`)
        const code = /```(?:replace|\w+)?\n([\s\S]*?)```/.exec(answer)?.[1] ?? answer
        const next = project.files[e.path].slice(0, sel.from) + code + project.files[e.path].slice(sel.to)
        bar.remove()
        propose([{ path: e.path, content: next }])
        if (!opts.autoAccept) diffView('Inline edit: ' + e.path, project.files[e.path], next)
      } catch (x) { say(aiError(x)); go.disabled = input.disabled = false; go.textContent = 'Generate' }
    }
    bar.onsubmit = ev => { ev.preventDefault(); run() }
    go.onclick = run
    input.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); bar.remove(); e.focus() } }
    group.append(bar)
    input.focus()
  }

  // ---------- run and debug ----------
  // A recording step debugger: the preview runs instrumented code that reports every statement with its
  // variables and call stack; MADEE steps through that recording. Breakpoints live in the gutter (F9).
  const debug = (() => {
    const d = { on: false, steps: [], at: -1, wanted: null, full: false, files: [], compiled: [] }
    const STEP = { continue: 'M6 5v14M10 5l9 7-9 7z', over: 'M4 13a8 8 0 0 1 15-4M19 4v5h-5M12 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', into: 'M12 3v10M8 9l4 4 4-4M12 21a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
      out: 'M12 14V4M8 8l4-4 4 4M12 21a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', back: 'M20 13a8 8 0 0 0-15-4M5 4v5h5M12 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z' }
    const bars = el('div', { className: 'mdbgbar', role: 'toolbar', ariaLabel: 'Debug', hidden: true })
    const isBreak = s => (project.breakpoints?.[d.files[s.f]] || []).includes(s.l)
    const anyBreaks = () => Object.values(project.breakpoints || {}).some(l => l.length)
    const find = kind => {
      const cur = d.steps[d.at]
      const from = d.at + 1
      const first = test => { for (let i = from; i < d.steps.length; i++) if (test(d.steps[i])) return i; return -1 }
      if (kind === 'start') return anyBreaks() ? first(isBreak) : d.steps.length ? 0 : -1
      if (kind === 'continue') return first(isBreak)
      if (kind === 'into') return from < d.steps.length ? from : -1
      if (kind === 'over') return first(s => s.d <= cur.d)
      if (kind === 'out') return first(s => s.d < cur.d)
      return -1
    }
    const resolve = () => {
      if (!d.wanted) return
      const i = find(d.wanted)
      if (i < 0) return draw()
      d.at = i; d.wanted = null
      land()
    }
    const land = () => {
      const s = d.steps[d.at]
      const path = d.files[s.f]
      editors.forEach(e => e.pause(null))
      if (view.active[0] !== path) openFile(path, 0)
      editors[0].pause(s.l)
      draw()
    }
    const go = kind => {
      if (!d.on) return kind === 'continue' ? start() : undefined
      if (kind === 'back') { if (d.at > 0) { d.at--; d.wanted = null; land() } return }
      if (d.at < 0) return
      d.wanted = kind
      resolve()
    }
    const start = () => {
      const watches = (project.watches || []).filter(w => cm.validExpression(w))
      const copy = { ...project.files }
      d.files = Object.keys(project.files).filter(p => /\.(m?js|html?)$/.test(p))
      d.files.forEach((p, i) => {
        if (/\.m?js$/.test(p)) copy[p] = cm.instrument(project.files[p], i, 0, watches).code
        else copy[p] = project.files[p].replace(/(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi, (all, open, code, close, at) => open + cm.instrument(code, i, project.files[p].slice(0, at + open.length).split('\n').length - 1, watches).code + close)
      })
      const html = core.bundle(copy)
      if (html == null) return say('Debugging needs an .html page that loads your script.')
      Object.assign(d, { on: true, steps: [], at: -1, wanted: 'start', full: false, compiled: watches })
      clearTimeout(previewTimer)
      editors.forEach(e => e.pause(null))
      view.split = true; view.second = 'preview'
      showSide('debug')
      show(cm.RUNTIME + html)
    }
    const stop = () => {
      if (!d.on) return
      Object.assign(d, { on: false, steps: [], at: -1, wanted: null })
      editors.forEach(e => e.pause(null))
      draw(); drawSide(); preview()
    }
    const trace = (steps, full) => { if (!d.on) return; d.steps.push(...steps); d.full = full; resolve(); if (!d.wanted) drawTimeline() }
    let timeline
    const drawTimeline = () => { if (timeline?.isConnected) { timeline.max = Math.max(0, d.steps.length - 1); timeline.value = d.at; timeline.nextElementSibling.textContent = stepText() } }
    const stepText = () => d.at < 0 ? (d.wanted ? 'Running… waiting for a breakpoint' : 'Starting…') : `Step ${d.at + 1} of ${d.steps.length}${d.full ? ' (recording limit reached)' : ''}`
    const draw = () => {
      bars.hidden = !d.on
      const s = d.steps[d.at]
      bars.replaceChildren(
        ib(STEP.continue, 'Continue (F5)', () => go('continue')), ib(STEP.over, 'Step over (F10)', () => go('over')), ib(STEP.into, 'Step into (F11)', () => go('into')),
        ib(STEP.out, 'Step out (Shift+F11)', () => go('out')), ib(STEP.back, 'Step back (Ctrl+Shift+F11)', () => go('back')), ib('refresh', 'Restart (Ctrl+Shift+F5)', start), ib('stop', 'Stop (Shift+F5)', stop),
        el('span', { className: 'mdbg-state', textContent: s ? `Paused · ${d.files[s.f]}:${s.l}` : d.wanted ? 'Running…' : '' }))
      if (view.sideView === 'debug' && view.sideOpen) drawSide()
    }
    const viewNode = () => {
      if (!d.on) {
        return el('div', { className: 'mdbg' },
          el('button', { type: 'button', className: 'btn primary mdbg-start', textContent: 'Run and Debug (F5)', onclick: start }),
          el('p', { className: 'muted', textContent: 'Click the gutter left of a line number (or press F9) to set a breakpoint. Without breakpoints the debugger stops on the first line.' }),
          breakpointsList(), watchList(null))
      }
      const s = d.steps[d.at]
      timeline = el('input', { type: 'range', min: 0, max: Math.max(0, d.steps.length - 1), value: Math.max(0, d.at), ariaLabel: 'Timeline', disabled: !d.steps.length,
        oninput: e => { d.at = +e.target.value; d.wanted = null; land() } })
      return el('div', { className: 'mdbg' },
        el('div', { className: 'mdbg-time' }, timeline, el('span', { className: 'muted', textContent: stepText() })),
        el('h4', { textContent: 'Variables' }),
        el('dl', { className: 'mdbg-vars', ariaLabel: 'Variables' }, ...(s ? Object.entries(s.vars).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]) : [el('dd', { className: 'muted', textContent: 'Not paused.' })])),
        watchList(s),
        el('h4', { textContent: 'Call stack' }),
        el('ol', { className: 'mdbg-stack', ariaLabel: 'Call stack' }, ...(s ? s.stack.map(f => el('li', {}, el('button', { type: 'button', className: 'link-btn', textContent: `${f.name}  ${d.files[f.f] || ''}:${f.l}`, onclick: () => d.files[f.f] && openFile(d.files[f.f], 0, f.l) }))) : [])),
        breakpointsList())
    }
    const watchList = s => {
      const input = el('input', { placeholder: 'Add expression', ariaLabel: 'Watch expression', onkeydown: e => {
        if (e.key !== 'Enter' || !input.value.trim()) return
        if (!cm.validExpression(input.value.trim())) return say('That is not a JavaScript expression.')
        ;(project.watches ||= []).push(input.value.trim()); save(); drawSide()
      } })
      const value = (w, i) => !s ? '' : d.compiled[i] === w ? s.watch[i] : w in s.vars ? s.vars[w] : 'restart to evaluate'
      return el('div', {}, el('h4', { textContent: 'Watch' }),
        el('ul', { className: 'mdbg-watch', ariaLabel: 'Watch' }, ...(project.watches || []).map((w, i) => el('li', {}, el('code', { textContent: w }), el('span', { textContent: value(w, i) }),
          el('button', { type: 'button', className: 'icon-x', ariaLabel: 'Remove watch ' + w, textContent: '×', onclick: () => { project.watches.splice(i, 1); save(); drawSide() } })))), input)
    }
    const breakpointsList = () => {
      const all = Object.entries(project.breakpoints || {}).flatMap(([p, ls]) => ls.map(l => [p, l]))
      return el('div', {}, el('h4', { textContent: `Breakpoints (${all.length})` }),
        el('ul', { className: 'mdbg-bps', ariaLabel: 'Breakpoints' }, ...all.map(([p, l]) => el('li', {}, el('button', { type: 'button', className: 'link-btn', textContent: `${p}:${l}`, onclick: () => openFile(p, 0, l) }),
          el('code', { textContent: (project.files[p] || '').split('\n')[l - 1]?.trim().slice(0, 40) || '' }),
          el('button', { type: 'button', className: 'icon-x', ariaLabel: `Remove breakpoint ${p}:${l}`, textContent: '×', onclick: () => removeBreak(p, l) })))),
        all.length ? el('button', { type: 'button', className: 'btn small', textContent: 'Remove all breakpoints', onclick: () => { project.breakpoints = {}; save(); editors.forEach((e, g) => view.active[g] && e.breakpoints([])); drawSide() } }) : '')
    }
    const removeBreak = (p, l) => {
      project.breakpoints[p] = project.breakpoints[p].filter(x => x !== l)
      if (!project.breakpoints[p].length) delete project.breakpoints[p]
      save(); editors.forEach((e, g) => view.active[g] === p && e.breakpoints(project.breakpoints[p] || [])); drawSide()
    }
    return { get on() { return d.on }, start, stop, go, trace, view: viewNode, bar: bars, draw, toggle: () => { if (!ed().path) return say('Open a file first.'); ed().toggleBreakpoint() } }
  })()
  const drawDebugBar = () => debug.draw()

  // ---------- extensions ----------
  const applyExtensions = () => {
    const on = ext.active()
    if (cm.THEMES[opts.theme] && !on.includes(opts.theme)) { opts.theme = 'dark'; saveSettings(opts) }
    editors.forEach(e => e.settings({ ...opts, extensions: on }))
    lint(); drawGroups(); drawStatus()
    if (!on.includes('gitlens')) status.blame.textContent = ''
  }
  const blameLine = (path, line) => {
    if (!ext.active().includes('gitlens') || !path) return
    const text = (project.files[path] || '').split('\n')[line - 1] ?? ''
    const c = text.trim() ? ext.blame(core.log(project), path, text) : null
    status.blame.textContent = text.trim() ? (c ? `${c.id} · ${c.message.slice(0, 40)} · ${new Date(c.at).toLocaleDateString()}` : 'Not committed yet') : ''
  }
  const markdownPreview = () => {
    const p = ed().path
    if (!p || !/\.(md|markdown)$/.test(p)) return say('Open a Markdown file first.')
    const dlg = el('dialog', { className: 'mdiff-dialog mmd', ariaLabel: 'Markdown preview' }, el('h3', { textContent: 'Preview: ' + p }), el('div', { className: 'mmd-body' }, ctx.markdown(project.files[p])),
      el('form', { method: 'dialog' }, el('button', { className: 'btn', textContent: 'Close' })))
    dlg.onclose = () => dlg.remove()
    document.body.append(dlg); dlg.showModal()
  }
  const EXT_COMMANDS = {
    'prettier.formatOnSave': () => { opts.formatOnSave = opts.formatOnSave === false; saveSettings(opts); say('Format on save is ' + (opts.formatOnSave ? 'on.' : 'off.')) },
    'eslint.fixAll': () => { const p = ed().path; if (!p) return say('Open a file first.'); const next = ext.fixAll(p, project.files[p]); if (next === project.files[p]) return say('Nothing to fix.'); ed().set(next); say('Fixed.') },
    'snippets.insert': () => {
      const p = ed().path || ''
      const items = Object.entries(cm.SNIPPETS).filter(([id, s]) => ext.active().includes(id) && s.langs.test(p)).flatMap(([, s]) => s.items.map(([label, tpl, detail]) => ({ label: `${label} — ${detail}`, run: () => ed().snippet(tpl) })))
      if (!items.length) return say('No snippets for this file type.')
      pickList('Insert snippet', items)
    },
    'emmet.expand': () => { if (!ed().emmet()) say('Type an abbreviation such as ul>li*3 before the cursor first.') },
    'todo.list': () => pickList('TODO list', Object.entries(project.files).flatMap(([p, t]) => t.split('\n').flatMap((l, i) => /\b(TODO|FIXME|HACK|BUG)\b/.test(l) ? [{ label: `${l.trim().slice(0, 70)}`, hint: `${p}:${i + 1}`, run: () => openFile(p, 0, i + 1) }] : []))),
    'markdown.preview': markdownPreview,
    'gitlens.history': () => {
      const p = ed().path
      if (!p) return say('Open a file first.')
      const commits = core.log(project)
      const hits = commits.filter((c, i) => (c.files[p] ?? null) !== (commits[i + 1]?.files[p] ?? null))
      pickList('File history: ' + p, hits.map(c => ({ label: `${c.id} ${c.message.slice(0, 60)}`, hint: new Date(c.at).toLocaleString(), run: () => diffView(`${p} at ${c.id}`, c.files[p] ?? '', project.files[p] ?? '') })))
    }
  }
  const extCommands = () => { const on = ext.active(); const seen = new Set(); return ext.CATALOG.filter(e => on.includes(e.id)).flatMap(e => e.commands || []).filter(([id]) => !seen.has(id) && seen.add(id)).map(([id, label]) => ({ label, run: EXT_COMMANDS[id] })) }
  let extQuery = ''
  const drawExtensions = () => {
    const box = el('div', { className: 'mexts' })
    const input = el('input', { type: 'search', placeholder: 'Search extensions', ariaLabel: 'Search extensions', value: extQuery, oninput: () => { extQuery = input.value; list() } })
    const card = e => {
      const st = ext.installed()[e.id]
      const actions = st
        ? [el('button', { type: 'button', className: 'btn small', textContent: st.enabled ? 'Disable' : 'Enable', ariaLabel: (st.enabled ? 'Disable ' : 'Enable ') + e.name, onclick: () => { ext.setEnabled(e.id, !st.enabled); changedExt() } }),
            el('button', { type: 'button', className: 'btn small', textContent: 'Uninstall', ariaLabel: 'Uninstall ' + e.name, onclick: () => { ext.uninstall(e.id); changedExt() } })]
        : [el('button', { type: 'button', className: 'btn small primary', textContent: 'Install', ariaLabel: 'Install ' + e.name, onclick: () => installExt(e) })]
      return el('li', { className: 'mext' + (st && !st.enabled ? ' off' : '') },
        el('span', { className: 'mext-icon', ariaHidden: 'true', textContent: e.name[0] }),
        el('div', { className: 'mext-main' },
          el('button', { type: 'button', className: 'mext-name', textContent: e.name, onclick: () => extDetail(e) }),
          el('span', { className: 'mext-pub', textContent: `${e.publisher} · ${e.category}${st && !st.enabled ? ' · Disabled' : ''}` }),
          el('p', { className: 'mext-desc', textContent: e.description }),
          el('div', { className: 'row' }, ...actions)))
    }
    const list = () => {
      const found = ext.search(extQuery)
      const mine = ext.installed()
      const inst = found.filter(e => mine[e.id])
      const rest = found.filter(e => !mine[e.id])
      box.replaceChildren(
        el('h4', { textContent: `Installed (${inst.length})` }), el('ul', { className: 'mext-list', ariaLabel: 'Installed extensions' }, ...inst.map(card)),
        el('h4', { textContent: `Marketplace (${rest.length})` }), el('ul', { className: 'mext-list', ariaLabel: 'Marketplace' }, ...rest.map(card)),
        found.length ? '' : el('p', { className: 'muted', textContent: 'No extension matches. Try theme, snippets or lint.' }))
    }
    list()
    return el('div', { className: 'mextview' }, input, box)
  }
  const changedExt = () => { applyExtensions(); drawSide() }
  const installExt = e => {
    ext.install(e.id)
    if (e.theme) { opts.theme = e.theme; saveSettings(opts) }
    changedExt()
    say(`${e.name} installed.` + (e.commands?.length ? ` Try "${e.commands[0][1]}" in the command palette.` : ''))
  }
  const extDetail = e => {
    const st = ext.installed()[e.id]
    const contributes = [...(e.commands || []).map(([, l]) => 'Command: ' + l), ...(e.theme ? ['Colour theme: ' + cm.THEMES[e.theme].label] : []), ...(cm.SNIPPETS[e.id]?.items.map(([l, , dsc]) => `Snippet: ${l} (${dsc})`) || [])]
    const dlg = el('dialog', { className: 'mdiff-dialog mext-detail', ariaLabel: e.name },
      el('h3', { textContent: e.name }), el('p', { className: 'muted', textContent: `${e.publisher} · ${e.category} · ${st ? (st.enabled ? 'Installed' : 'Disabled') : 'Not installed'}` }),
      el('p', { textContent: e.description }),
      contributes.length ? el('div', {}, el('h4', { textContent: 'Contributes' }), el('ul', {}, ...contributes.map(c => el('li', { textContent: c })))) : '',
      el('form', { method: 'dialog', className: 'row' },
        st ? el('button', { className: 'btn', textContent: 'Uninstall', onclick: () => { ext.uninstall(e.id); changedExt() } }) : el('button', { className: 'btn primary', textContent: 'Install', onclick: () => installExt(e) }),
        el('button', { className: 'btn', textContent: 'Close' })))
    dlg.onclose = () => dlg.remove()
    document.body.append(dlg); dlg.showModal()
  }
  const saveNow = () => {
    if (ext.active().includes('prettier') && opts.formatOnSave !== false && ed().path) ed().run('format')
    more.remember(); save(); say('Saved on this device.')
  }

  // ---------- menus, palette, keys ----------
  const toggle = k => { view[k] = !view[k]; drawGroups(); drawMenus(); if (k === 'panelOpen' && view[k]) drawPanel() }
  const newProjectDialog = async () => {
    const name = await ask({ title: 'New project', input: 'Name', value: 'New app', ok: 'Next' })
    if (!name) return
    const d = el('dialog', { className: 'mpalette', ariaLabel: 'Choose a template' }, el('h3', { textContent: 'Start from' }),
      el('ul', { className: 'mpalette-list', role: 'menu' }, ...Object.entries(core.TEMPLATES).map(([k, t]) => el('li', { role: 'menuitem', tabIndex: 0, textContent: t.label, onclick: async () => {
        d.close(); const p = core.newProject(name, k); await core.projects.put(p); all = await core.projects.all(); switchTo(p)
      }, onkeydown: e => e.key === 'Enter' && e.currentTarget.click() }))))
    d.onclose = () => d.remove()
    document.body.append(d); d.showModal()
  }
  const switchTo = p => {
    project = upgrade(p)
    view.tabs = [[], []]; view.active = [null, null]; pending.length = 0; checkpoints.length = 0
    const first = Object.keys(project.files).find(f => /\.(html|js)$/.test(f)) || Object.keys(project.files)[0]
    drawProjects(); drawSide(); drawGroups(); agent.drawPending()
    if (first) openFile(first, 0)
    preview()
  }
  const exportZip = () => {
    const a = el('a', { href: URL.createObjectURL(zip(project.files)), download: project.name.replace(/\W+/g, '-') + '.zip' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const cmd = name => () => { ed().run(name) }
  const more = madeeMore({ el, project, say, ask, ed, openFile, core, term, output, show, view, drawPanel: () => drawPanel(), agent, save, ai, context,
    pickList: (...a) => pickList(...a), keys: () => KEYS, thread: () => agent.thread(), drawLog: () => agent.drawLog(), models: () => ctx.state.site?.models?.choices || [],
    get opts() { return opts }, saveSettings: () => saveSettings(opts), undoAgent: () => SHELL.undo([], say), reload: () => changed(), SLASH })
  const MENUS = {
    File: [['New file', 'Ctrl+Alt+N', () => newFile()], ['New folder', '', () => newFolder()], ['New project…', '', newProjectDialog], '-', ['Open file…', 'Ctrl+P', () => quickOpen()], ['Import files…', '', () => upload.click()], ['Import folder…', '', () => uploadDir.click()],
      ['Import from GitHub…', '', () => showSide('scm')], '-', ['Save', 'Ctrl+S', () => saveNow()], ['Save all and commit…', '', () => showSide('scm')], ['Export as ZIP', '', exportZip], '-',
      ['Rename project…', '', async () => { const n = await ask({ title: 'Rename project', input: 'Name', value: project.name, ok: 'Rename' }); if (n) { project.name = n; save(); all = await core.projects.all(); drawProjects() } }],
      ['Delete project…', '', async () => { if (!(await ask({ title: `Delete ${project.name}?`, text: 'Its files are removed from this device.', ok: 'Delete', danger: true }))) return; await core.projects.remove(project.id); root.replaceChildren(); codePage(root, ctx) }],
      ['Close tab', 'Ctrl+W', () => view.active[focused] && closeTab(view.active[focused], focused)], ['Settings', 'Ctrl+,', () => showSide('settings')]],
    Edit: [['Rename symbol', 'F2', () => renameSymbol()], ['Undo', 'Ctrl+Z', cmd('undo')], ['Redo', 'Ctrl+Shift+Z', cmd('redo')], '-', ['Cut', 'Ctrl+X', () => document.execCommand('cut')], ['Copy', 'Ctrl+C', () => document.execCommand('copy')], ['Paste', 'Ctrl+V', async () => ed().insert(await navigator.clipboard.readText().catch(() => ''))], '-',
      ['Find', 'Ctrl+F', cmd('find')], ['Replace', 'Ctrl+H', cmd('replace')], ['Find in files', 'Ctrl+Shift+F', () => showSide('search')], '-', ['Toggle line comment', 'Ctrl+/', cmd('toggleComment')], ['Format document', 'Shift+Alt+F', cmd('format')],
      ['Inline AI edit', 'Ctrl+K', inlineEdit], ['Undo last agent change', '', () => SHELL.undo([], say)]],
    Selection: [['Select all', 'Ctrl+A', cmd('selectAll')], ['Expand to line', 'Ctrl+L', cmd('selectLine')], ['Add next occurrence', 'Ctrl+D', cmd('selectNextOccurrence')], ['Select all occurrences', 'Ctrl+Shift+L', cmd('selectAllMatches')],
      ['Add cursor above', 'Ctrl+Alt+Up', cmd('addCursorAbove')], ['Add cursor below', 'Ctrl+Alt+Down', cmd('addCursorBelow')], '-', ['Copy line down', 'Shift+Alt+Down', cmd('copyLineDown')], ['Move line up', 'Alt+Up', cmd('moveLineUp')], ['Move line down', 'Alt+Down', cmd('moveLineDown')], ['Delete line', 'Ctrl+Shift+K', cmd('deleteLine')]],
    View: [['Command palette…', 'Ctrl+Shift+P', () => palette()], '-', ['Explorer', 'Ctrl+Shift+E', () => showSide('explorer')], ['Search', 'Ctrl+Shift+F', () => showSide('search')], ['Source control', 'Ctrl+Shift+G', () => showSide('scm')], ['Run and Debug', 'Ctrl+Shift+D', () => showSide('debug')], ['Extensions', 'Ctrl+Shift+X', () => showSide('extensions')], ['Agents', '', () => showSide('agents')], '-',
      ['Toggle side bar', 'Ctrl+B', () => toggle('sideOpen')], ['Toggle panel', 'Ctrl+J', () => toggle('panelOpen')], ['Toggle AI panel', 'Ctrl+Alt+B', () => toggle('chatOpen')], ['Split editor', 'Ctrl+\\', () => { view.split = true; if (view.active[focused]) openFile(view.active[focused], 1) }], ['Toggle preview', '', () => { view.split = !view.split || view.second !== 'preview'; view.second = 'preview'; drawGroups(); preview() }], '-',
      ['Word wrap', 'Alt+Z', () => { opts.wrap = !opts.wrap; saveSettings(opts); editors.forEach(e => e.settings(opts)) }], ['Zoom in', 'Ctrl+=', () => { opts.fontSize = Math.min(28, opts.fontSize + 1); saveSettings(opts); editors.forEach(e => e.settings(opts)) }], ['Zoom out', 'Ctrl+-', () => { opts.fontSize = Math.max(10, opts.fontSize - 1); saveSettings(opts); editors.forEach(e => e.settings(opts)) }],
      ['Fold all', '', cmd('foldAll')], ['Unfold all', '', cmd('unfoldAll')], '-', ['Zen mode', 'Ctrl+Alt+Z', () => zen()], ['Simple mode', '', () => setMode('simple')], ['Pro mode', '', () => setMode('pro')]],
    Go: [['Go to file…', 'Ctrl+P', () => quickOpen()], ['Go to symbol in file…', 'Ctrl+Shift+O', () => outline()], ['Go to line…', 'Ctrl+G', cmd('gotoLine')], ['Go to bracket', 'Ctrl+Shift+\\', cmd('matchingBracket')], ['Next problem', 'F8', () => { const p = problems[0]; if (p) openFile(p.path, 0, p.line) }]],
    Run: [['Start debugging', 'F5', () => debug.go('continue')], ['Run without debugging', 'Ctrl+F5', () => runPreview()], ['Stop debugging', 'Shift+F5', () => debug.stop()], ['Restart debugging', 'Ctrl+Shift+F5', () => debug.start()], '-',
      ['Step over', 'F10', () => debug.go('over')], ['Step into', 'F11', () => debug.go('into')], ['Step out', 'Shift+F11', () => debug.go('out')], ['Step back', 'Ctrl+Shift+F11', () => debug.go('back')], '-',
      ['Toggle breakpoint', 'F9', () => debug.toggle()], ['Add logpoint', 'Shift+F9', () => logpoint()], '-',
      ['Run active file', '', () => view.active[focused] && runFile(view.active[focused], t => term.write(t, 'err'))], ['Open preview in new tab', '', popOut], ['Inspect element', '', () => inspectBtn.click()]],
    Terminal: [['New terminal', 'Ctrl+Shift+`', () => { view.panelOpen = true; view.panelTab = 'terminal'; drawGroups(); drawPanel(); term.add({ label: 'MADEE shell' }) }],
      ...profiles().filter(p => p.device).map(p => [`${p.label} on ${p.device.name}`, '', () => { view.panelOpen = true; view.panelTab = 'terminal'; drawGroups(); drawPanel(); term.add(p) }]),
      ['Connect my computer…', '', () => ctx.go('#/devices')], ['Run task: npm start', '', () => term.run('npm start')], ['Clear terminal', '', () => term.run('clear')]],
    AI: [['New chat', '', () => { agent.prompt.value = '/clear'; agent.send() }], ['Inline edit', 'Ctrl+K', inlineEdit], ['Focus chat', 'Ctrl+L', () => { view.chatOpen = true; drawGroups(); agent.prompt.focus() }],
      ['Explain selection', '', () => { const s = ed().selection(); agent.attach(`Selected in ${ed().path}:\n${s.text}`, '@selection'); agent.setMode('ask'); agent.prompt.value = 'Explain this code.'; agent.send() }],
      ['Fix problems', '', () => { agent.prompt.value = '/fix'; agent.send() }], ['Review project', '', () => { agent.prompt.value = '/review'; agent.send() }], ['Generate tests', '', () => { agent.prompt.value = '/test'; agent.send() }], ['Rules and memories', '', () => showSide('settings')]],
    Help: [['Keyboard shortcuts', '', () => showSide('settings')], ['Shell commands', '', () => { view.panelOpen = true; drawGroups(); term.run('help') }], ['About MADEE', '', () => say('MADEE: code with agents. Projects stay on this device; code runs only in a sandbox.')]]
  }
  const KEYS = {
    'Ctrl+P': ['Go to file', () => quickOpen()], 'Ctrl+Shift+P': ['Command palette', () => palette()], 'Ctrl+K': ['Inline AI edit', inlineEdit], 'Ctrl+L': ['Focus AI chat', () => { view.chatOpen = true; drawGroups(); agent.prompt.focus() }],
    'Ctrl+S': ['Save', () => saveNow()], 'Ctrl+B': ['Toggle side bar', () => toggle('sideOpen')], 'Ctrl+J': ['Toggle panel', () => toggle('panelOpen')], 'Ctrl+`': ['Terminal', () => { view.panelOpen = true; view.panelTab = 'terminal'; drawGroups(); drawPanel() }],
    'Ctrl+Shift+F': ['Find in files', () => showSide('search')], 'Ctrl+Shift+E': ['Explorer', () => showSide('explorer')], 'Ctrl+Shift+G': ['Source control', () => showSide('scm')], 'Ctrl+,': ['Settings', () => showSide('settings')],
    'Ctrl+\\': ['Split editor', () => { view.split = true; if (view.active[focused]) openFile(view.active[focused], 1) }], 'Ctrl+W': ['Close tab', () => view.active[focused] && closeTab(view.active[focused], focused)], F5: ['Start or continue debugging', () => debug.go('continue')], 'Ctrl+F5': ['Run without debugging', () => runPreview()], 'Shift+F5': ['Stop debugging', () => debug.stop()], 'Ctrl+Shift+F5': ['Restart debugging', () => debug.start()],
    F10: ['Step over', () => debug.go('over')], F11: ['Step into', () => debug.go('into')], 'Shift+F11': ['Step out', () => debug.go('out')], 'Ctrl+Shift+F11': ['Step back', () => debug.go('back')],
    'Ctrl+Shift+D': ['Run and Debug', () => showSide('debug')], 'Ctrl+Shift+X': ['Extensions', () => showSide('extensions')],
    'Alt+Shift+F': ['Format document', cmd('format')], 'Ctrl+Shift+O': ['Go to symbol', () => outline()], 'Ctrl+Alt+Z': ['Zen mode', () => zen()], 'Ctrl+Alt+F': ['Full screen', () => fullScreen()], F2: ['Rename symbol', () => renameSymbol()], F9: ['Toggle breakpoint', () => debug.toggle()], 'Shift+F9': ['Add logpoint', () => logpoint()], 'Alt+Z': ['Word wrap', () => MENUS.View.find(m => m[0] === 'Word wrap')[2]()], 'Ctrl+Alt+N': ['New file', () => newFile()]
  }
  Object.assign(KEYS, more.keys)
  for (const [m, items] of Object.entries(more.menus)) MENUS[m].push('-', ...items)
  const keyName = e => [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', keycap(e).length === 1 ? keycap(e).toUpperCase() : e.key].filter(Boolean).join('+')
  const onKey = e => {
    if (!shell.isConnected) return document.removeEventListener('keydown', onKey, true)
    if (document.querySelector('dialog[open]')) return
    const name = keyName(e)
    const hit = KEYS[name]
    // Ctrl+K is inline edit inside the editor (as in Cursor); elsewhere it stays the app's command palette.
    if (!hit || (name === 'Ctrl+K' && !e.target.closest?.('.cm-editor'))) return
    e.preventDefault(); e.stopImmediatePropagation()
    hit[1]()
  }
  document.addEventListener('keydown', onKey, true)
  // Title bar as in Cursor and Windsurf: menus left, a command center in the middle, layout controls right.
  const drawMenus = () => menubar.replaceChildren(
    ib('back', 'Back to OCADE', () => ctx.go('#/online')), el('span', { className: 'mbrand', textContent: 'MADEE' }),
    el('div', { className: 'mmenus' }, ...Object.entries(MENUS).map(([name, items]) => el('button', { type: 'button', className: 'mmenu', textContent: name, ariaHaspopup: 'menu', onclick: e => openMenu(e.currentTarget, items.map(i => i === '-' ? '-' : { text: i[0] + (i[1] ? '   ' + i[1] : ''), hint: i[1], run: i[2] })) }))),
    el('button', { type: 'button', className: 'mcenter', title: 'Search files and commands', onclick: () => quickOpen() }, icon('search', 14), el('span', { textContent: project.name }), el('kbd', { ariaHidden: 'true', textContent: 'Ctrl+P' })),
    projectPick,
    el('div', { className: 'mlayout', role: 'group', ariaLabel: 'Layout' },
      ib('sidebar', 'Toggle side bar (Ctrl+B)', () => toggle('sideOpen'), { ariaPressed: String(view.sideOpen) }),
      ib('panel', 'Toggle panel (Ctrl+J)', () => toggle('panelOpen'), { ariaPressed: String(view.panelOpen) }),
      ib('panel-right', 'Toggle AI panel (Ctrl+Alt+B)', () => toggle('chatOpen'), { ariaPressed: String(view.chatOpen) })),
    el('div', { className: 'mmode', role: 'group', ariaLabel: 'Mode' }, ...[['simple', 'Simple'], ['pro', 'Pro']].map(([v, t]) => el('button', { type: 'button', textContent: t, ariaPressed: String(opts.mode === v), onclick: () => setMode(v) }))),
    ib(opts.full ? 'minimize' : 'maximize', (opts.full ? 'Exit full screen' : 'Full screen') + ' (Ctrl+Alt+F)', () => fullScreen()))
  const fullScreen = () => { opts.full = !opts.full; saveSettings(opts); shell.classList.toggle('full', opts.full); drawMenus() }
  const setMode = m => { opts.mode = m; saveSettings(opts); drawMenus(); drawGroups(); if (m === 'simple') { view.split = true; view.second = 'preview'; preview() } }
  const pickList = (title, items) => {
    const input = el('input', { type: 'search', placeholder: title, ariaLabel: title })
    const ul = el('ul', { className: 'mpalette-list', role: 'listbox' })
    const d = el('dialog', { className: 'mpalette' }, input, ul)
    let shown = []
    let at = 0
    const fuzzy = (q, s) => { let i = 0; for (const ch of s.toLowerCase()) if (ch === q[i]) i++; return i === q.length }
    const draw = () => {
      const q = input.value.toLowerCase().replace(/^>/, '')
      shown = items.filter(i => fuzzy(q, i.label)).slice(0, 60)
      at = Math.min(at, Math.max(0, shown.length - 1))
      ul.replaceChildren(...shown.map((i, n) => el('li', { role: 'option', ariaSelected: String(n === at), onclick: () => { d.close(); i.run() } }, el('span', { textContent: i.label }), el('kbd', { textContent: i.hint || '' }))))
    }
    input.oninput = () => { at = 0; draw() }
    input.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length); draw() }
      if (e.key === 'Enter' && shown[at]) { e.preventDefault(); d.close(); shown[at].run() }
    }
    d.onclose = () => d.remove()
    document.body.append(d); d.showModal(); draw(); input.focus()
  }
  // Symbols by pattern per language (functions, classes, CSS selectors, element ids, Markdown headings).
  const outline = () => {
    const path = view.active[focused]
    if (!path) return say('Open a file first.')
    const res = { js: /^\s*(?:export\s+)?(?:async\s+)?(?:function\*?\s+([\w$]+)|class\s+([\w$]+)|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>)/,
      css: /^\s*([^{}@\n][^{}\n]*?)\s*\{/, html: /\bid=["']([^"']+)["']/, md: /^#{1,6}\s+(.+)/, py: /^\s*(?:def|class)\s+(\w+)/ }
    const ext = path.split('.').pop()
    const re = res[{ mjs: 'js', ts: 'js', jsx: 'js', tsx: 'js', htm: 'html', markdown: 'md' }[ext] || ext]
    if (!re) return say('No symbols for this file type.')
    const items = project.files[path].split('\n').flatMap((line, i) => { const m = re.exec(line); const name = m && m.slice(1).find(Boolean); return name ? [{ label: name.trim().slice(0, 80), hint: 'line ' + (i + 1), run: () => editors[focused].goto(i + 1) }] : [] })
    pickList('Go to symbol', items)
  }
  // Rename symbol (F2): every whole-word use across the project, undoable through a checkpoint.
  const renameSymbol = async () => {
    const e = ed()
    if (!e.path) return say('Open a file first.')
    let word = e.selection().text.trim()
    if (!word) { const text = project.files[e.path]; const at = e.view.state.selection.main.head; const l = /[\w$]*$/.exec(text.slice(0, at))[0]; const r = /^[\w$]*/.exec(text.slice(at))[0]; word = l + r }
    if (!/^[\w$]+$/.test(word)) return say('Put the cursor on a name first.')
    const to = await ask({ title: `Rename ${word}`, input: 'New name', value: word, ok: 'Rename' })
    if (!to || to === word || !/^[\w$]+$/.test(to)) return
    const next = core.replaceEverywhere(project.files, word, to, { wholeWord: true, caseSensitive: true })
    checkpoint('Rename ' + word); Object.assign(project.files, next); changed()
    say(`Renamed ${word} to ${to} in ${Object.keys(next).length} file(s).`)
  }
  // A logpoint: a console.log after the cursor's line that names the place and shows the selected expression.
  const logpoint = () => {
    const e = ed()
    if (!e.path || !/\.(m?js|ts|jsx|tsx|html)$/.test(e.path)) return say('Logpoints work in script files.')
    const sel = e.selection()
    const line = e.view.state.doc.lineAt(e.view.state.selection.main.head)
    const expr = sel.text.trim() && !sel.text.includes('\n') ? sel.text.trim() : "'reached'"
    e.replace(line.to, line.to, `\nconsole.log('${e.path}:${line.number}', ${expr})`)
  }
  const zen = () => { const on = view.sideOpen || view.panelOpen || view.chatOpen; view.sideOpen = view.panelOpen = view.chatOpen = !on; drawGroups(); if (!on) drawPanel() }
  const quickOpen = () => pickList('Go to file', Object.keys(project.files).filter(p => !p.endsWith('.gitkeep')).map(p => ({ label: p, run: () => openFile(p) })))
  const palette = () => pickList('Type a command', [...Object.entries(MENUS).flatMap(([m, items]) => items.filter(i => i !== '-').map(i => ({ label: `${m}: ${i[0]}`, hint: i[1], run: i[2] }))), ...extCommands()])
  const runPreview = () => { debug.stop(); view.split = true; view.second = 'preview'; drawGroups(); preview() }

  const projectPick = el('select', { ariaLabel: 'Project', onchange: async e => {
    if (e.target.value === '+') return newProjectDialog().then(drawProjects)
    const { value } = e.target
    if (saveTimer) await save()
    all = await core.projects.all() // as saved now, here or in another tab
    switchTo(all.find(p => p.id === value) || project)
  } })
  const drawProjects = () => projectPick.replaceChildren(...all.map(p => el('option', { value: p.id, textContent: p.name, selected: p.id === project.id })), el('option', { value: '+', textContent: '+ New project…' }))

  const drawAgents = () => el('div', { className: 'magents' },
    el('p', { className: 'muted', textContent: 'Agents that are working or finished. Tick Background in the AI panel to run several at once.' }),
    el('ul', {}, ...agent.runs.slice().reverse().map(r => el('li', {}, `${r.title} · ${r.status}`, r.status === 'working' ? el('button', { type: 'button', className: 'btn small', textContent: 'Stop', onclick: () => r.abort.abort() }) : ''))),
    el('h4', { textContent: 'Checkpoints' }),
    el('ol', {}, ...checkpoints.slice().reverse().map(c => el('li', {}, c.label + ' ', el('button', { type: 'button', className: 'btn small', textContent: 'Restore', onclick: () => { project.files = structuredClone(c.files); changed() } })))))

  // Simple mode: a big prompt and the preview, for people who do not want to see code.
  const simpleBar = el('div', { className: 'msimple' },
    el('p', { textContent: 'Describe what you want. MADEE builds it, and you see it on the right. Say what to change in plain words.' }),
    el('div', { className: 'row' }, ...['A landing page for my bakery', 'A 3D spinning globe website', 'A to-do list app', 'A snake game'].map(t => el('button', { type: 'button', className: 'btn small', textContent: t, onclick: () => { agent.prompt.value = t; agent.send() } }))),
    el('button', { type: 'button', className: 'btn small', textContent: 'Show the code (Pro mode)', onclick: () => setMode('pro') }))

  shell.append(menubar, el('div', { className: 'mbody' }, activity, side, el('div', { className: 'meditors' }, groups[0], groups[1], debug.bar), chat), panel, statusbar, simpleBar, upload, uploadDir)
  status.branch.onclick = () => showSide('scm')
  status.problems.onclick = () => { view.panelOpen = true; view.panelTab = 'problems'; drawGroups(); drawPanel() }
  term.add({ label: 'MADEE shell' })
  shell.classList.toggle('full', Boolean(opts.full))
  drawMenus(); drawProjects(); drawActivity(); drawSide(); drawPanel(); drawGroups()
  const first = Object.keys(project.files).find(f => f === 'index.html') || Object.keys(project.files)[0]
  if (first) openFile(first, 0)
  preview()
  lint()
  const params = new URLSearchParams(query)
  if (params.get('q')) { agent.prompt.value = params.get('q'); agent.send() }
}

/** Projects saved before source control existed get a branch and a first commit. */
function upgrade(p) {
  p.commits ||= []
  p.branches ||= { main: null }
  p.branch ||= 'main'
  p.chats ||= []
  p.memories ||= []
  if (!p.commits.length) core.commit(p, 'Initial commit')
  return p
}
const langName = p => ({ js: 'JavaScript', mjs: 'JavaScript', ts: 'TypeScript', tsx: 'TSX', jsx: 'JSX', html: 'HTML', css: 'CSS', json: 'JSON', md: 'Markdown', py: 'Python', svg: 'SVG' })[p.split('.').pop()] || 'Plain text'
