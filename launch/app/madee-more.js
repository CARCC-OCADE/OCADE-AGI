// What MADEE adds on top of the editor and agents to match desktop IDEs and coding agents: go to definition and
// find references, local file history with compare, compare any two files, tasks from package.json or
// .madee/tasks.json, a sandboxed test runner, @codebase and @git context, more slash commands (/compact /cost /model
// /memory /resume /undo /todos /agents /permissions /help) and custom commands from .madee/commands/*.md.


const words = s => (s.toLowerCase().match(/[a-z_][a-z0-9_]{2,}/g) || [])

/** Files ranked for a question by BM25 over identifiers, as @codebase context: [{ path, score, excerpt }]. */
export function rankFiles(files, query, top = 5) {
  const docs = Object.entries(files).filter(([p]) => !p.endsWith('.gitkeep')).map(([path, text]) => ({ path, text, terms: words(text + ' ' + path) }))
  const q = [...new Set(words(query))]
  if (!q.length || !docs.length) return []
  const avg = docs.reduce((a, d) => a + d.terms.length, 0) / docs.length || 1
  const df = Object.fromEntries(q.map(t => [t, docs.filter(d => d.terms.includes(t)).length]))
  return docs.map(d => {
    const tf = {}
    for (const t of d.terms) if (t in df) tf[t] = (tf[t] || 0) + 1
    const score = q.reduce((s, t) => { const f = tf[t] || 0; if (!f) return s; const idf = Math.log(1 + (docs.length - df[t] + 0.5) / (df[t] + 0.5)); return s + idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.terms.length / avg)) }, 0)
    const lines = d.text.split('\n'), hit = lines.findIndex(l => q.some(t => l.toLowerCase().includes(t)))
    return { path: d.path, score, excerpt: lines.slice(Math.max(0, hit - 5), Math.max(0, hit - 5) + 40).join('\n') }
  }).filter(d => d.score > 0).sort((a, b) => b.score - a.score).slice(0, top)
}

/** Where a name is defined: [{ path, line, text }] (functions, classes, variables, methods, ids, CSS classes). */
export function definitions(files, name) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const res = [new RegExp(`\\b(function\\*?|class)\\s+${n}\\b`), new RegExp(`\\b(const|let|var)\\s+${n}\\b`), new RegExp(`^\\s*(async\\s+)?${n}\\s*\\([^)]*\\)\\s*\\{`), new RegExp(`\\b${n}\\s*[:=]\\s*(async\\s*)?(function|\\(|[a-z_]\\w*\\s*=>)`, 'i'),
    new RegExp(`\\bdef\\s+${n}\\b`), new RegExp(`id=["']${n}["']`), new RegExp(`^\\s*[.#]${n}\\b[^{]*\\{`), new RegExp(`export\\s+(default\\s+)?(function|class|const)\\s+${n}\\b`)]
  const out = []
  for (const [path, text] of Object.entries(files)) text.split('\n').forEach((l, i) => { if (res.some(r => r.test(l))) out.push({ path, line: i + 1, text: l.trim() }) })
  return out
}
export function references(files, name) {
  const r = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
  const out = []
  for (const [path, text] of Object.entries(files)) text.split('\n').forEach((l, i) => { if (r.test(l)) out.push({ path, line: i + 1, text: l.trim() }) })
  return out
}

/** A tiny describe/it/expect harness prepended to *.test.js files run in the sandbox. */
export const TEST_HARNESS = `const __r=[];let __p='';globalThis.describe=(n,f)=>{const o=__p;__p+=n+' › ';f();__p=o};
globalThis.it=globalThis.test=(n,f)=>{try{const v=f();__r.push([__p+n,true])}catch(e){__r.push([__p+n,false,e.message])}};
globalThis.expect=a=>({toBe:b=>{if(!Object.is(a,b))throw new Error('expected '+JSON.stringify(b)+', got '+JSON.stringify(a))},
toEqual:b=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error('expected '+JSON.stringify(b)+', got '+JSON.stringify(a))},
toBeTruthy:()=>{if(!a)throw new Error('expected truthy, got '+JSON.stringify(a))},toContain:b=>{if(!a.includes(b))throw new Error('expected to contain '+JSON.stringify(b))},
toThrow:()=>{try{a()}catch{return}throw new Error('expected to throw')}});
setTimeout(()=>{for(const [n,ok,m] of __r)console[ok?'log':'error']((ok?'✓ ':'✗ ')+n+(m?' – '+m:''));console.log(__r.filter(r=>r[1]).length+' passed, '+__r.filter(r=>!r[1]).length+' failed')},0);
`

export function madeeMore(x) {
  const { el, project, say, ask } = x
  const wordAtCursor = () => {
    const e = x.ed()
    if (!e?.path) return ''
    const s = e.selection()
    if (s.text.trim()) return s.text.trim()
    const t = e.text()
    let a = s.from, b = s.from
    while (a > 0 && /\w/.test(t[a - 1])) a--
    while (b < t.length && /\w/.test(t[b])) b++
    return t.slice(a, b)
  }
  const jumpList = (title, hits) => (hits.length === 1 ? x.openFile(hits[0].path, undefined, hits[0].line) : x.pickList(title, hits.map(h => ({ label: `${h.path}:${h.line}`, hint: h.text.slice(0, 80), run: () => x.openFile(h.path, undefined, h.line) }))))
  const goToDefinition = () => {
    const w = wordAtCursor()
    if (!w) return say('Put the cursor on a name first.')
    const hits = definitions(project.files, w)
    if (!hits.length) return say(`No definition found for ${w}.`)
    jumpList(`Definitions of ${w}`, hits)
  }
  const findReferences = () => {
    const w = wordAtCursor()
    if (!w) return say('Put the cursor on a name first.')
    const hits = references(project.files, w)
    if (!hits.length) return say(`No references to ${w}.`)
    x.pickList(`${hits.length} references to ${w}`, hits.map(h => ({ label: `${h.path}:${h.line}`, hint: h.text.slice(0, 80), run: () => x.openFile(h.path, undefined, h.line) })))
  }

  // ---------- diffs, local history, compare ----------
  const diffDialog = (title, a, b, actions = []) => {
    const lines = x.core.diff(a, b)
    const pre = el('pre', { className: 'mdiff' }, ...lines.map(l => el('span', { className: l.op === '+' ? 'dadd' : l.op === '-' ? 'ddel' : 'deq', textContent: `${l.op} ${l.text}` })))
    const d = el('dialog', { className: 'mdiff-dialog', ariaLabel: title }, el('h3', { textContent: title }), pre,
      el('div', { className: 'row end' }, ...actions.map(([t, run]) => el('button', { type: 'button', className: 'btn', textContent: t, onclick: () => { run(); d.close() } })), el('button', { type: 'button', className: 'btn primary', textContent: 'Close', onclick: () => d.close() })))
    d.onclose = () => d.remove()
    document.body.append(d)
    d.showModal()
  }
  const remember = () => {
    const p = x.ed()?.path
    if (!p || project.files[p] == null) return
    project.history ||= {}
    const list = (project.history[p] ||= [])
    if (list.at(-1)?.text === project.files[p]) return
    list.push({ at: Date.now(), text: project.files[p] })
    if (list.length > 30) list.shift()
  }
  const localHistory = () => {
    const p = x.ed()?.path
    const list = (project.history?.[p] || []).slice().reverse()
    if (!list.length) return say('No saved versions of this file yet. Each save keeps one.')
    x.pickList(`Local history: ${p}`, list.map(v => ({ label: new Date(v.at).toLocaleString(), hint: `${v.text.split('\n').length} lines`, run: () => diffDialog(`${p}: saved version → now`, v.text, project.files[p] ?? '', [['Restore this version', () => { project.files[p] = v.text; x.reload(p); x.save(); say('Restored.') }]]) })))
  }
  const compareWith = () => {
    const p = x.ed()?.path
    if (!p) return say('Open a file first.')
    x.pickList('Compare with…', Object.keys(project.files).filter(f => f !== p && !f.endsWith('.gitkeep')).map(f => ({ label: f, run: () => diffDialog(`${f} ↔ ${p}`, project.files[f], project.files[p]) })))
  }

  // ---------- tasks and tests ----------
  const tasks = () => {
    const list = []
    try { for (const [name, cmd] of Object.entries(JSON.parse(project.files['package.json'] || '{}').scripts || {})) list.push({ label: `npm: ${name}`, hint: cmd, run: () => x.term.run(`npm run ${name}`) }) } catch { /* not JSON yet */ }
    try { for (const t of JSON.parse(project.files['.madee/tasks.json'] || '{"tasks":[]}').tasks || []) list.push({ label: t.label || t.command, hint: t.command, run: () => x.term.run(t.command) }) } catch { say('.madee/tasks.json is not valid JSON.') }
    for (const f of Object.keys(project.files).filter(f => /\.test\.m?js$/.test(f))) list.push({ label: `test: ${f}`, run: () => runTest(f) })
    if (!list.length) return say('No tasks. Add "scripts" to package.json or tasks to .madee/tasks.json ({"tasks":[{"label":"Build","command":"…"}]}).')
    x.pickList('Run task', list)
  }
  const runTest = f => {
    x.output.write(`$ test ${f}`, 'info')
    x.show(`<!doctype html><body><script type="module">${(TEST_HARNESS + project.files[f]).replace(/<\/script/gi, '<\\/script')}</script></body>`)
  }
  const runAllTests = () => {
    const tests = Object.keys(project.files).filter(f => /\.test\.m?js$/.test(f))
    if (!tests.length) return say('No test files. Name them like math.test.js; describe/it/expect are built in.')
    x.view.panelTab = 'output'; x.drawPanel()
    x.output.write(`$ test ${tests.join(' ')}`, 'info')
    x.show(`<!doctype html><body><script type="module">${(TEST_HARNESS + tests.map(f => `describe(${JSON.stringify(f)},()=>{${project.files[f]}\n})`).join('\n')).replace(/<\/script/gi, '<\\/script')}</script></body>`)
  }

  // ---------- keyboard shortcuts ----------
  const shortcuts = () => x.pickList('Keyboard shortcuts', Object.entries(x.keys()).map(([key, [name, run]]) => ({ label: name, hint: key, run })))

  // ---------- chat: mentions and slash commands ----------
  const codebase = () => {
    const q = x.agent.prompt.value
    const top = rankFiles(project.files, q)
    if (!top.length) return say('Type your question first; @codebase finds the files it is about.')
    x.agent.attach('Most relevant files for this request:\n' + top.map(t => `--- ${t.path}\n${t.excerpt}`).join('\n'), '@codebase')
  }
  const gitContext = () => {
    const log = x.core.log(project).slice(0, 10).map(c => `${c.id?.slice?.(0, 7) || ''} ${c.message}`).join('\n')
    const changed = x.core.changes(x.core.headFiles(project), project.files).map(c => `${c.status || c.op || 'M'} ${c.path}`).join('\n')
    x.agent.attach(`Git log:\n${log || '(no commits)'}\n\nUncommitted changes:\n${changed || '(none)'}`, '@git')
  }
  const customCommands = () => Object.keys(project.files).map(p => /^(?:\.madee\/commands|\.claude\/commands|\.windsurf\/workflows)\/([\w-]+)\.md$/.exec(p)).filter(Boolean).map(m => ['/' + m[1], m[0]])
  const SLASH = {
    '/help': 'List every slash command', '/compact': 'Summarise this chat to save context', '/cost': 'Context size and message count', '/model': 'Switch model: /model name',
    '/memory': 'Show memories, or /memory add <text>', '/resume': 'Open an earlier chat', '/undo': 'Undo the last agent change', '/todos': 'The latest plan as a checklist',
    '/agents': 'The agents and what each does', '/permissions': 'Auto-run of shell blocks: /permissions on|off'
  }
  const slash = async (cmd, rest) => {
    const note = t => x.agent.note(t)
    const custom = customCommands().find(([c]) => c === cmd)
    if (custom) return { request: project.files[custom[1]].replace(/\$ARGUMENTS/g, rest) + (rest && !/\$ARGUMENTS/.test(project.files[custom[1]]) ? '\n\n' + rest : '') }
    switch (cmd) {
      case '/help': note('Commands: ' + [...Object.keys(x.SLASH), ...Object.keys(SLASH), ...customCommands().map(c => c[0])].filter((v, i, a) => a.indexOf(v) === i).join(' ')); return true
      case '/cost': { const t = x.thread(); note(`This chat: ${t.messages.length} messages, about ${Math.round(t.messages.reduce((a, m) => a + m.text.length, 0) / 4)} tokens; each request also sends about ${Math.round(x.context().length / 4)} tokens of project context.`); return true }
      case '/compact': {
        const t = x.thread()
        if (t.messages.length < 3) { note('Nothing to compact yet.'); return true }
        const text = t.messages.map(m => `${m.role}: ${m.text}`).join('\n').slice(-60_000)
        try {
          const summary = await x.ai('Summarise this coding conversation for a fresh context: decisions, files changed, open tasks. Be brief.\n\n' + text)
          t.messages.splice(0, t.messages.length, { role: 'note', text: 'Summary of the earlier conversation:\n' + summary, at: Date.now() })
          x.save(); x.drawLog()
        } catch (e) { note('Could not compact: ' + e.message) }
        return true
      }
      case '/model': {
        const m = x.models().find(o => o.id === rest || o.label.toLowerCase().includes(rest.toLowerCase()))
        if (!rest) { note('Models: ' + (x.models().map(o => o.label).join(', ') || 'default only')); return true }
        if (!m) { note(`No model matches “${rest}”.`); return true }
        x.agent.setModel(m.id); note('Model: ' + m.label); return true
      }
      case '/memory':
        if (rest.startsWith('add ')) { (project.memories ||= []).push(rest.slice(4).trim()); x.save(); note('Remembered.'); return true }
        note(project.memories?.length ? 'Memories:\n- ' + project.memories.join('\n- ') : 'No memories yet. /memory add <text>'); return true
      case '/resume':
        if ((project.chats || []).length < 2) { note('No earlier chats.'); return true }
        x.pickList('Resume a chat', project.chats.slice(1).map(c => ({ label: c.title, hint: `${c.messages.length} messages`, run: () => { project.chats.splice(project.chats.indexOf(c), 1); project.chats.unshift(c); x.save(); x.drawLog() } })))
        return true
      case '/undo': x.undoAgent(); return true
      case '/todos': {
        const plan = [...x.thread().messages].reverse().find(m => m.role === 'plan')
        note(plan ? plan.text.split('\n').filter(l => /^\s*(\d+[.)]|[-*])\s+/.test(l)).map(l => '☐ ' + l.replace(/^\s*(\d+[.)]|[-*])\s+/, '')).join('\n') : 'No plan yet. Use /plan or Plan mode.'); return true
      }
      case '/agents': note('Agents: Planner (writes the plan), Coder (edits files), Reviewer (checks and fixes), Ask (answers without edits). Team mode runs all three.'); return true
      case '/permissions':
        if (rest === 'on' || rest === 'off') { x.opts.autoAccept = rest === 'on'; x.saveSettings(); note(`Shell blocks from the agent ${rest === 'on' ? 'run automatically' : 'wait for Run commands'}.`); return true }
        note(`Auto-run is ${x.opts.autoAccept ? 'on' : 'off'}. /permissions on|off`); return true
    }
    return false
  }

  return {
    slash, SLASH, customCommands, remember,
    mentions: [['codebase', codebase], ['git', gitContext]],
    menus: {
      Go: [['Go to definition', 'F12', goToDefinition], ['Find all references', 'Shift+F12', findReferences]],
      File: [['Local history…', '', localHistory], ['Compare with…', '', compareWith]],
      Terminal: [['Run task…', '', tasks], ['Run all tests', '', runAllTests]],
      Help: [['Keyboard shortcuts…', 'Ctrl+K Ctrl+S', shortcuts]]
    },
    keys: { F12: ['Go to definition', goToDefinition], 'Shift+F12': ['Find all references', findReferences] }
  }
}
