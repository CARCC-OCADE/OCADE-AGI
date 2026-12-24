// The pages beside the chat: Library, Recipes, Files, Projects, Memory, Connected devices, Apps and websites, Settings.
// Each renders into #page from the shared app context (`ctx`), so state and actions have one owner: app.js.
import { icon } from './icons.js'
import { files, prefs, setPref, PREF_DEFAULTS } from './store.js'
import { BUILT_IN, addRecipe, fromLink, removeRecipe, saved, score, shareLink } from './recipes.js'
import { LANGUAGES, languageName } from './i18n.js'
import { PLUGINS, readPlugin } from '../plugins.mjs'
import { LIMITS, install, isInstalled, platform } from './install.js'
import { devicesFailed, revokeSection, sessionsSection } from './control-pages.js'
import { pushState, setPush } from './notify.js'
import { setSync, syncOn } from './sync.js'
import { answer, busy, load } from './loading.js'
import { contextMenu } from './ui.js'
import * as store from './saved.js'
import { large } from './result.js'

const size = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB')
const date = t => new Date(t).toLocaleDateString([], { dateStyle: 'medium' })
let c // the app context, set by renderPage
const h = (...a) => c.el(...a)
const rows = (...kids) => h('div', { className: 'rows' }, ...kids)
const section = (title, ...kids) => h('section', { className: 'section' }, title ? h('h2', { textContent: title }) : '', ...kids)
const line = (title, detail, ...end) => h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: title }), detail ? h('small', { textContent: detail }) : ''), ...end)
const button = (text, onclick, cls = 'btn small', extra = {}) => h('button', { type: 'button', className: cls, textContent: text, onclick, ...extra })
const empty = (title, text, action) => h('div', { className: 'empty-state' }, h('strong', { textContent: title }), h('p', { textContent: text }), action || '')
const head = (text, ...actions) => h('div', { className: 'page-head' }, h('p', { className: 'muted', textContent: text }), ...actions)
/** A labelled switch; `id` ties the visible label to the control. */
function toggle(id, label, detail, checked, onchange, disabled = false) {
  const input = h('input', { type: 'checkbox', className: 'switch', id, checked, disabled, onchange: () => onchange(input.checked) })
  return h('div', {}, h('label', { className: 'grow', htmlFor: id }, h('span', { textContent: label }), detail ? h('small', { textContent: detail }) : ''), input)
}
function choose(id, label, detail, value, options, onchange) {
  const select = h('select', { id, onchange: () => onchange(select.value) }, ...options.map(([v, t]) => h('option', { value: v, textContent: t, selected: v === value })))
  return h('div', {}, h('label', { className: 'grow', htmlFor: id }, h('span', { textContent: label }), detail ? h('small', { textContent: detail }) : ''), select)
}

export function renderPage(container, route, ctx) {
  c = ctx
  const inner = h('div', { className: route.view === 'settings' ? '' : 'page-in' })
  container.replaceChildren(inner)
  container.scrollTop = 0
  if (route.view === 'files' || route.view === 'library') inner.append(h('div', { className: 'seg', role: 'tablist', ariaLabel: 'Files' }, ...[['files', 'Files'], ['library', 'Saved answers']].map(([view, text]) =>
    h('a', { role: 'tab', href: '#/' + view, textContent: text, ariaSelected: String(route.view === view) }))))
  PAGES[route.view](inner, route.id, route.query)
}

const PAGES = {
  library, recipes: recipesPage, files: filesPage, projects, project, memory: el => memoryPanel(el, true), devices: el => devicesPanel(el, true), apps: appsPanel, settings
}

// ---------- Library: answers saved from any chat ----------
function library(root) {
  const q = h('input', { type: 'search', placeholder: 'Search saved answers', ariaLabel: 'Search saved answers' })
  const list = h('div')
  const draw = () => {
    const term = q.value.trim().toLowerCase()
    const items = c.state.store.all().filter(x => !x.deletedAt).flatMap(conv => conv.messages.filter(m => m.saved).map(m => ({ conv, m })))
      .filter(({ m, conv }) => !term || m.text.toLowerCase().includes(term) || conv.title.toLowerCase().includes(term)).sort((a, b) => b.m.at - a.m.at)
    list.replaceChildren(items.length ? rows(...items.map(({ conv, m }) =>
      h('div', {}, h('a', { className: 'grow', href: `#/${conv.mode}/${conv.id}` }, h('span', { textContent: m.text.replace(/\s+/g, ' ').slice(0, 160) }), h('small', { textContent: `${conv.title} · ${c.MODES[conv.mode]} · ${date(m.at)}` })),
        c.iconButton('copy', 'Copy', e => c.copy(m.text, e.currentTarget)),
        c.iconButton('close', 'Remove from saved answers', () => { m.saved = false; c.state.store.save(); draw() }))))
      : empty(term ? 'No saved answers match' : 'Nothing saved yet', term ? 'Try other words.' : 'Open the ⋯ menu on any answer and choose Save this answer to keep it here.', term ? '' : h('a', { className: 'btn small', href: '#/online', textContent: 'Start a chat' })))
  }
  q.oninput = draw
  root.append(head('Answers you saved from any chat.'), h('div', { className: 'toolbar' }, q), list)
  draw()
}

// ---------- Recipes: ready-made Swarm tasks, matched to what the person describes ----------
function recipesPage(root, shared) {
  const account = c.state.account.id
  const q = h('input', { type: 'search', name: 'recipe-search', placeholder: 'Describe what you need', ariaLabel: 'Find a job' })
  const categories = ['All', 'Mine', ...new Set(BUILT_IN.map(r => r.category))]
  const pick = h('select', { name: 'recipe-category', ariaLabel: 'Category' }, ...categories.map(x => h('option', { value: x, textContent: x })))
  const list = h('div')
  const draw = () => {
    const mine = saved(account)
    const term = q.value.trim()
    let items = [...mine, ...BUILT_IN].filter(r => pick.value === 'All' || r.category === pick.value)
    if (term) items = items.map(r => [r, score(r, term)]).filter(([, s]) => s >= 10).sort((a, b) => b[1] - a[1]).map(([r]) => r)
    else items.sort((a, b) => (b.category === 'Mine') - (a.category === 'Mine'))
    const menu = r => [{ text: 'Copy share link', icon: 'share', run: () => c.copy(shareLink(r)) },
      r.category === 'Mine' && { text: 'Remove', icon: 'trash', danger: true, run: () => { removeRecipe(account, r.id); draw() } }]
    list.replaceChildren(items.length ? rows(...items.map((r, i) => contextMenu(c, h('div', { className: 'recipe' },
      h('div', { className: 'grow' }, h('span', { textContent: r.title }),
        term && i === 0 ? h('small', { className: 'badge', textContent: 'Best match' }) : '',
        h('small', { textContent: r.goal })),
      button('Run', () => c.useRecipe(r.goal), 'btn small', { ariaLabel: `Run ${r.title}` }),
      c.iconButton('more', 'Options for ' + r.title, e => c.openMenu(e.currentTarget, menu(r)), { ariaHasPopup: 'menu' })), () => menu(r))))
      : empty('No job matches', 'Save it as your own job below, or try other words.'))
  }
  q.oninput = pick.onchange = draw
  const name = h('input', { id: 'recipe-name', name: 'recipe-name', placeholder: 'Weekly sales summary' })
  const goal = h('textarea', { id: 'recipe-goal', name: 'recipe-goal', rows: 3, placeholder: 'What OCADE should do, in full' })
  const save = h('form', { className: 'recipe-form', onsubmit: e => {
    e.preventDefault()
    try {
      addRecipe(account, { title: name.value, goal: goal.value })
      name.value = goal.value = ''
      pick.value = 'All'
      draw()
      c.say('Job saved')
    } catch (error) { c.say(error.message) }
  } }, h('label', { htmlFor: 'recipe-name', textContent: 'Name' }), name, h('label', { htmlFor: 'recipe-goal', textContent: 'Task' }), goal,
  h('div', {}, button('Save job', null, 'btn small', { type: 'submit' })))
  const incoming = shared && fromLink(shared)
  const banner = incoming ? h('div', { className: 'banner shared-recipe', role: 'status' }, h('span', { textContent: `Shared with you: ${incoming.title}` }),
    button('Add to my jobs', () => { addRecipe(account, incoming); c.go('#/recipes') }, 'btn small primary'),
    button('Dismiss', () => c.go('#/recipes'))) : ''
  root.append(head('Jobs OCADE Control can do again with one press.'), banner,
    h('div', { className: 'toolbar' }, q, pick), list, section('Save your own job', save))
  draw()
}

// ---------- Files: everything attached or uploaded, kept in this browser ----------
const KIND = { image: t => t.startsWith('image/'), video: t => t.startsWith('video/'), document: t => !/^(image|video)\//.test(t) }
async function filesPage(root, _id, query = '') {
  const account = c.state.account.id
  const view = { q: '', kind: 'all', sort: 'new', layout: localStorage.getItem('ocade.filesLayout') || 'grid', favorites: false, folder: '', selected: new Set() }
  const search = h('input', { type: 'search', placeholder: 'Search files', ariaLabel: 'Search files', oninput: () => { view.q = search.value.trim().toLowerCase(); draw() } })
  const kind = h('select', { ariaLabel: 'File type', onchange: () => { view.kind = kind.value; draw() } }, ...[['all', 'All types'], ['image', 'Images'], ['document', 'Documents'], ['video', 'Videos']].map(([v, t]) => h('option', { value: v, textContent: t })))
  const folder = h('select', { ariaLabel: 'Folder', onchange: () => { view.folder = folder.value; draw() } })
  const sort = h('select', { ariaLabel: 'Sort by', onchange: () => { view.sort = sort.value; draw() } }, ...[['new', 'Newest'], ['old', 'Oldest'], ['name', 'Name'], ['size', 'Largest']].map(([v, t]) => h('option', { value: v, textContent: t })))
  const fav = c.iconButton('star', 'Show favorites only', () => { view.favorites = !view.favorites; fav.setAttribute('aria-pressed', String(view.favorites)); draw() }, { ariaPressed: 'false' })
  const layout = c.iconButton(view.layout === 'grid' ? 'list' : 'grid', 'Switch view', () => {
    view.layout = view.layout === 'grid' ? 'list' : 'grid'
    localStorage.setItem('ocade.filesLayout', view.layout)
    layout.replaceChildren(icon(view.layout === 'grid' ? 'list' : 'grid', 17))
    draw()
  })
  const upload = h('label', { className: 'btn small primary' }, icon('plus', 15), 'Upload', h('input', { type: 'file', multiple: true, hidden: true, onchange: async e => {
    for (const f of e.target.files) await files.add(account, f, 'upload')
    c.say(e.target.files.length + ' file(s) added')
    reload()
  } }))
  const bar = h('div')
  const list = h('div')
  root.append(head('What you attached, uploaded or had made: documents, spreadsheets, slides, pictures and videos. They stay in this browser and are never uploaded unless you send them in online chat.', upload),
    h('div', { className: 'toolbar' }, search, kind, folder, sort, fav, layout), bar, list)
  let all = []
  const urls = []
  const reload = async () => { all = await store.everything(account); arrived() }
  /** The bytes, written only now for a document, a spreadsheet or slides. */
  const save = async f => { const x = f.blob || await store.fileOf(f.thing); c.download(f.blob ? f.name : x.name, x) }
  function arrived() {
    const folders = [...new Set(all.map(f => f.folder).filter(Boolean))].sort()
    folder.replaceChildren(h('option', { value: '', textContent: 'All folders' }), ...folders.map(f => h('option', { value: f, textContent: f, selected: f === view.folder })))
    draw()
  }
  function draw() {
    urls.splice(0).forEach(URL.revokeObjectURL)
    if (list.ariaBusy) return // the files are still on their way
    let shown = all.filter(f => (view.kind === 'all' || KIND[view.kind](f.type)) && (!view.favorites || f.favorite) && (!view.folder || f.folder === view.folder) && (!view.q || f.name.toLowerCase().includes(view.q)))
    shown = shown.sort({ new: (a, b) => b.added - a.added, old: (a, b) => a.added - b.added, name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => (b.size || 0) - (a.size || 0) }[view.sort])
    for (const id of view.selected) if (!all.some(f => f.id === id)) view.selected.delete(id)
    bar.replaceChildren(view.selected.size ? h('div', { className: 'selection-bar' }, h('span', { textContent: `${view.selected.size} selected` }),
      button(shown.every(f => view.selected.has(f.id)) ? 'Select none' : 'Select all', () => {
        if (shown.every(f => view.selected.has(f.id))) view.selected.clear()
        else for (const f of shown) view.selected.add(f.id)
        draw()
      }),
      button('Download', () => all.filter(f => view.selected.has(f.id)).forEach(save)),
      button('Move to folder', async () => {
        const name = await c.ask({ title: 'Move to folder', input: 'Folder name', ok: 'Move' })
        if (!name) return
        for (const f of all.filter(x => view.selected.has(x.id))) await store.mark(f, { folder: name.slice(0, 60) })
        view.selected.clear()
        reload()
      }),
      button('Delete', () => remove([...view.selected]), 'btn small danger'),
      c.iconButton('close', 'Clear selection', () => { view.selected.clear(); draw() })) : '')
    if (!all.length) return list.replaceChildren(empty('No files yet', 'Attach files in a chat, drop them on the composer, or upload them here.'))
    if (!shown.length) return list.replaceChildren(empty('No files match', 'Change the search or filters.', button('Clear filters', () => { Object.assign(view, { q: '', kind: 'all', favorites: false, folder: '' }); search.value = ''; kind.value = 'all'; folder.value = ''; fav.setAttribute('aria-pressed', 'false'); draw() })))
    const pick = f => h('input', { type: 'checkbox', className: 'pick', checked: view.selected.has(f.id), ariaLabel: 'Select ' + f.name, onchange: e => { e.target.checked ? view.selected.add(f.id) : view.selected.delete(f.id); draw() } })
    const more = f => c.iconButton('more', 'Options for ' + f.name, e => c.openMenu(e.currentTarget, [
      { text: 'Preview', icon: 'image', run: () => preview(f) },
      { text: 'Download', icon: 'download', run: () => save(f) },
      { text: f.favorite ? 'Remove from favorites' : 'Add to favorites', icon: 'star', run: async () => { await store.mark(f, { favorite: !f.favorite }); reload() } },
      { text: 'Rename', icon: 'edit', run: async () => { const name = await c.ask({ title: 'Rename file', input: 'Name', value: f.name, ok: 'Save' }); if (name) { await store.mark(f, { name: name.slice(0, 200) }); reload() } } },
      { text: 'Move to folder', icon: 'folder', run: async () => { const name = await c.ask({ title: 'Move to folder', input: 'Folder name', value: f.folder, ok: 'Move' }); if (name != null) { await store.mark(f, { folder: name.slice(0, 60) }); reload() } } },
      '-', { text: 'Delete', icon: 'trash', danger: true, run: () => remove([f.id]) }
    ]), { ariaHasPopup: 'menu' })
    const thumb = f => {
      if (!f.type.startsWith('image/')) return h('div', { className: 'thumb' }, icon({ sheet: 'grid', deck: 'monitor', video: 'play', tool: 'code' }[f.thing?.kind] || 'file', 28))
      if (!f.blob) { // a picture of the former studio: put together when it comes into sight
        const box = h('div', { className: 'thumb' }, icon('image', 28))
        store.fileOf(f.thing).then(x => { const url = URL.createObjectURL(x); urls.push(url); box.replaceChildren(h('img', { src: url, alt: '' })) }).catch(() => {})
        return box
      }
      const url = URL.createObjectURL(f.blob)
      urls.push(url)
      return h('div', { className: 'thumb' }, h('img', { src: url, alt: '', loading: 'lazy' }))
    }
    const meta = f => `${f.size ? size(f.size) + ' · ' : ''}${f.added ? date(f.added) : 'Saved earlier'}${f.folder ? ' · ' + f.folder : ''}`
    list.replaceChildren(view.layout === 'grid'
      ? h('div', { className: 'cards' }, ...shown.map(f => h('div', { className: 'tile' + (view.selected.has(f.id) ? ' selected' : '') }, pick(f), more(f),
        h('button', { type: 'button', className: 'link-btn', ariaLabel: 'Preview ' + f.name, onclick: () => preview(f) }, thumb(f)),
        h('div', { className: 'tile-meta' }, h('strong', { textContent: f.name, title: f.name }), h('small', {}, f.favorite ? h('span', { className: 'fav' }, icon('star', 12)) : '', ' ', meta(f), ' · ', icon('disk', 12), ' On this device')))))
      : rows(...shown.map(f => h('div', { className: view.selected.has(f.id) ? 'selected' : '' }, pick(f), icon(f.type.startsWith('image/') ? 'image' : 'file', 18),
        h('button', { type: 'button', className: 'grow link-btn', onclick: () => preview(f) }, h('span', { textContent: f.name }), h('small', { textContent: meta(f) + ' · On this device' })),
        f.favorite ? h('span', { className: 'fav', title: 'Favorite' }, icon('star', 15)) : '', more(f)))))
  }
  async function remove(ids) {
    if (!(await c.ask({ title: ids.length > 1 ? `Delete ${ids.length} files?` : 'Delete this file?', text: 'Files are removed from this browser. Chats that used them keep their text.', ok: 'Delete', danger: true }))) return
    for (const f of all.filter(x => ids.includes(x.id))) await store.drop(f)
    view.selected.clear()
    c.say(ids.length > 1 ? 'Files deleted' : 'File deleted')
    reload()
  }
  async function preview(f) {
    if (f.thing && f.source !== 'chat' && f.source !== 'upload') return large(c, f.thing)
    const d = h('dialog', { className: 'dialog' })
    d.style.width = 'min(720px, calc(100vw - 32px))'
    const body = h('div', { className: 'preview' })
    if (f.type.startsWith('image/')) {
      const url = URL.createObjectURL(f.blob)
      body.append(h('img', { src: url, alt: f.name }))
      d.addEventListener('close', () => URL.revokeObjectURL(url))
    } else if (f.size < 2e6) body.append(h('pre', { textContent: (await f.blob.text()).slice(0, 200000) }))
    else body.append(h('p', { className: 'muted', textContent: 'This file is too large to preview. Download it to open it.' }))
    body.append(h('dl', { className: 'kv' }, h('dt', { textContent: 'Type' }), h('dd', { textContent: f.type }), h('dt', { textContent: 'Size' }), h('dd', { textContent: size(f.size) }),
      h('dt', { textContent: 'Added' }), h('dd', { textContent: new Date(f.added).toLocaleString() }), h('dt', { textContent: 'Source' }), h('dd', { textContent: f.source === 'chat' ? 'Chat attachment' : 'Uploaded' }),
      h('dt', { textContent: 'Stored' }), h('dd', { textContent: 'On this device' })))
    d.append(h('form', { method: 'dialog' }, h('h2', { textContent: f.name }), body,
      h('div', { className: 'row end' }, button('Download', () => c.download(f.name, f.blob), 'btn'), h('button', { className: 'btn primary', textContent: 'Close' }))))
    d.addEventListener('close', () => d.remove())
    document.body.append(d)
    d.showModal()
  }
  load(list, { key: 'files', keep: false, what: 'Opening your files…', kind: view.layout === 'grid' ? 'tiles' : 'rows', n: 4, size: found => found.length, get: () => store.everything(account),
    draw: found => {
      all = found
      queueMicrotask(arrived)
      const wanted = new URLSearchParams(query).get('open')
      const hit = wanted && found.find(f => f.id === wanted)
      if (hit) queueMicrotask(() => preview(hit))
      else if (wanted) c.say('That file is not on this device any more.')
      return []
    },
    error: (e, again) => empty('Files could not be opened', 'This browser blocked local storage. Private windows often do this.', button('Try again', again)) })
}

// ---------- Projects: folders that group chats from any mode ----------
function projects(root) {
  const s = c.state.store
  const folders = s.folders()
  const add = button('New project', async () => {
    const name = await c.ask({ title: 'New project', text: 'Projects keep related chats together.', input: 'Project name', ok: 'Create' })
    if (name) c.go('#/project/' + s.addFolder(name).id)
  }, 'btn small primary')
  root.append(head('Group related chats from online, offline and OCADE Control.', add))
  if (!folders.length) return root.append(empty('No projects yet', 'Create a project, then use Move to project on any chat.'))
  const live = s.all().filter(x => !x.deletedAt)
  root.append(rows(...folders.map(f => {
    const n = live.filter(x => x.folder === f.id).length
    return h('div', { className: 'clickable' }, icon('folder', 18), h('a', { className: 'grow', href: '#/project/' + f.id }, h('span', { textContent: f.name }), h('small', { textContent: `${n} chat${n === 1 ? '' : 's'}` })),
      c.iconButton('more', 'Options for ' + f.name, e => c.openMenu(e.currentTarget, [
        { text: 'Rename', icon: 'edit', run: async () => { const name = await c.ask({ title: 'Rename project', input: 'Name', value: f.name, ok: 'Save' }); if (name) { s.renameFolder(f.id, name); c.refresh() } } },
        { text: 'Delete project', icon: 'trash', danger: true, run: async () => { if (await c.ask({ title: `Delete ${f.name}?`, text: 'Its chats are kept and move out of the project.', ok: 'Delete', danger: true })) { s.removeFolder(f.id); c.refresh() } } }
      ]), { ariaHasPopup: 'menu' }))
  })))
}
function project(root, id) {
  const s = c.state.store
  const f = s.folders().find(x => x.id === id)
  if (!f) return root.append(empty('Project not found', 'It may have been deleted.', h('a', { className: 'btn small', href: '#/projects', textContent: 'All projects' })))
  const convs = s.all().filter(x => x.folder === id && !x.deletedAt).sort((a, b) => b.updated - a.updated)
  const start = mode => {
    const conv = s.create(mode, { folder: id })
    c.go(`#/${mode}/${conv.id}`)
  }
  root.append(head('', h('a', { className: 'btn small', href: '#/projects' }, icon('back', 15), 'Projects'), button('New online chat', () => start('online'), 'btn small primary'), button('New offline chat', () => start('offline'))))
  root.append(convs.length ? rows(...convs.map(x => h('div', {}, icon(x.mode === 'control' ? 'control' : x.mode === 'offline' ? 'offline' : 'chat', 18),
    h('a', { className: 'grow', href: `#/${x.mode}/${x.id}` }, h('span', { textContent: x.title }), h('small', { textContent: `${c.MODES[x.mode]} · ${date(x.updated)}${x.archived ? ' · Archived' : ''}` })),
    c.iconButton('close', 'Remove from project', () => { s.update(x.id, { folder: null }); c.refresh() }))))
    : empty('No chats in this project', 'Start one here, or use Move to project on an existing chat.'))
}

// ---------- Memory ----------
function memoryPanel(root, page) {
  const s = c.state.store
  const draw = () => {
    const m = s.memory()
    const input = h('input', { placeholder: 'Add something to remember, e.g. "I prefer metric units"', maxLength: 300, ariaLabel: 'New memory' })
    const add = h('form', { className: 'row', onsubmit: e => { e.preventDefault(); const text = input.value.trim(); if (!text) return; s.setMemory({ items: [...m.items, { id: crypto.randomUUID(), text, at: Date.now() }] }); draw() } },
      input, h('button', { className: 'btn small primary', textContent: 'Add', disabled: !m.enabled }))
    add.querySelector('input').style.flex = '1'
    add.querySelector('input').style.width = 'auto'
    root.replaceChildren(
      page ? head('What OCADE remembers about you. It is stored in this browser for this account only.') : '',
      section('', rows(
        toggle('mem-on', 'Use memory', 'OCADE adds these notes to your chats so you do not repeat yourself.', m.enabled, v => { s.setMemory({ enabled: v }); draw() }),
        toggle('mem-online', 'In online chats', 'Notes are sent with your messages to the online model.', m.online, v => s.setMemory({ online: v }), !m.enabled),
        toggle('mem-offline', 'In offline chats', 'Notes stay on this device.', m.offline, v => s.setMemory({ offline: v }), !m.enabled))),
      section(`Saved memories (${m.items.length})`, add,
        m.items.length ? rows(...m.items.map(item => h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: item.text }), h('small', { textContent: date(item.at) })),
          c.iconButton('edit', 'Edit memory', async () => { const text = await c.ask({ title: 'Edit memory', input: 'Memory', value: item.text, ok: 'Save' }); if (text) { s.setMemory({ items: m.items.map(i => (i.id === item.id ? { ...i, text } : i)) }); draw() } }),
          c.iconButton('trash', 'Delete memory', () => { s.setMemory({ items: m.items.filter(i => i.id !== item.id) }); draw(); c.say('Memory deleted', { label: 'Undo', run: () => { s.setMemory({ items: m.items }); draw() } }) }))))
          : empty('No memories yet', 'Add facts and preferences above.'),
        m.items.length ? h('div', {}, button('Clear all memories', async () => { if (await c.ask({ title: 'Clear all memories?', text: 'This removes every saved memory for this account in this browser. It cannot be undone.', ok: 'Clear all', danger: true })) { s.setMemory({ items: [] }); draw() } }, 'btn small danger')) : ''),
      section('Chat memory', rows(
        toggle('mem-history', 'Reference recent chats', 'OCADE sees the titles of your recent chats, so it can pick up where you left off.', m.history !== false, v => s.setMemory({ history: v }), !m.enabled))),
      accountMemory)
  }
  // Account memory lives on the server, so every browser and device signed in to this account shares it.
  const accountMemory = h('div', { className: 'section' })
  const drawAccount = async () => {
    if (!c.state.session) return accountMemory.replaceChildren()
    const title = h('h2', { textContent: 'Account memory' })
    const box = h('div', { className: 'section' })
    accountMemory.replaceChildren(title, box)
    return load(box, { key: 'memory', what: 'Reading your account memory…', size: items => items.length, get: () => answer(c.sb.from('ocade_app_memory').select('id,text,created_at').order('created_at')),
      draw: (items, again) => { title.textContent = `Account memory (${items.length})`; return accountNotes(items, again) } })
  }
  const accountNotes = (items, drawAccount) => {
    const input = h('input', { placeholder: 'Remember on every device, e.g. "I live in Pune"', maxLength: 300, ariaLabel: 'New account memory' })
    input.style.flex = '1'
    input.style.width = 'auto'
    const m = s.memory()
    return [
      rows(toggle('mem-account', 'Use account memory', 'Online chats on every device use these notes.', m.account !== false, v => s.setMemory({ account: v }), !m.enabled)),
      h('form', { className: 'row', onsubmit: async e => {
        e.preventDefault()
        const text = input.value.trim()
        if (!text) return
        const { error } = await c.sb.from('ocade_app_memory').insert({ text, user_id: c.state.session.user.id })
        if (error) return c.say('Could not save that memory. Check your connection.')
        drawAccount()
      } }, input, h('button', { className: 'btn small primary', textContent: 'Remember' })),
      items.length ? rows(...items.map(item => h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: item.text }), h('small', { textContent: date(new Date(item.created_at).getTime()) })),
          c.iconButton('trash', 'Delete account memory', async () => {
            const { error } = await c.sb.from('ocade_app_memory').delete().eq('id', item.id)
            if (error) return c.say('Could not delete that memory.')
            c.say('Memory deleted')
            drawAccount()
          }))))
          : empty('Nothing saved to your account yet', 'Notes here follow you to every device.'),
      items.length ? h('div', {}, button('Delete all account memory', async () => {
        if (!(await c.ask({ title: 'Delete all account memory?', text: 'Removes these notes from your account on every device. It cannot be undone.', ok: 'Delete all', danger: true }))) return
        const { error } = await c.sb.from('ocade_app_memory').delete().eq('user_id', c.state.session.user.id)
        if (error) return c.say('Account memory could not be deleted. Check your connection and try again.')
        drawAccount()
      }, 'btn small danger')) : '']
  }
  draw()
  drawAccount()
}

// ---------- Connected devices ----------
/** "No device" only when that is known; until then the shape of one. */
const deviceList = (list, none, found = () => []) => {
  if (list || c.state.devicesRead || !c.state.session || !c.online()) return list || none
  const box = h('div')
  load(box, { what: 'Looking for your devices…', get: c.knowDevices, draw: found })
  return box
}
const tagged = (kind, node) => {
  node.dataset.devices = kind
  return node
}
const PLATFORM = { windows: 'Windows', macos: 'Mac', darwin: 'Mac', linux: 'Linux', android: 'Android', ios: 'iPhone' }
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
function devicesPanel(root, page) {
  const sessions = page && c.state.session ? sessionsSection(c) : ''
  const draw = () => {
    const devices = c.state.devices
    const blocked = new Set(c.state.store.settings().blocked)
    const remove = async d => {
      if (!(await c.ask({ title: `Remove ${d.name}?`, text: 'It stops receiving tasks. Select Connect a device to add it again.', ok: 'Remove', danger: true }))) return
      const { error } = await c.sb.from('ocade_app_devices').delete().eq('id', d.id)
      if (error) return c.say('Could not remove the device. Check your connection.')
      await c.loadDevices()
      draw()
    }
    const menu = d => [
      !blocked.has(d.id) && { text: 'Send a task', icon: 'control', run: () => { localStorage.setItem('ocade.lastDevice', d.id); c.go('#/control') } },
      { text: 'Remove', icon: 'trash', danger: true, run: () => remove(d) }]
    const item = d => {
      const on = c.deviceOnline(d)
      // Only what helps now: a device that is on needs no time, one that is off says when it was last there.
      const facts = [PLATFORM[d.platform?.toLowerCase()] || d.platform, !on && d.last_seen && when(d.last_seen), blocked.has(d.id) && 'Control off'].filter(Boolean)
      return contextMenu(c, h('div', {}, icon(c.deviceIsPhone(d) ? 'phone' : 'control', 18),
        h('div', { className: 'grow' }, h('span', { textContent: d.name }), h('small', {}, h('span', { className: 'dot' + (on ? ' on' : '') }), ' ', h('span', { textContent: on ? 'Connected' : 'Not connected' }), ' · ' + facts.join(' · '))),
        c.iconButton('more', 'Options for ' + d.name, e => c.openMenu(e.currentTarget, menu(d)), { ariaHasPopup: 'menu' })), () => menu(d))
    }
    const pcs = devices.filter(d => !c.deviceIsPhone(d))
    const phones = devices.filter(d => c.deviceIsPhone(d))
    // Many old, disconnected entries pile up after reinstalls; one click clears them all.
    const offline = devices.filter(d => !c.deviceOnline(d))
    const clearOffline = offline.length > 1 ? button(`Remove ${offline.length} disconnected`, async () => {
      if (!(await c.ask({ title: `Remove ${offline.length} disconnected devices?`, text: 'Connected devices stay. Select Connect a device to add any of them again.', ok: 'Remove', danger: true }))) return
      // In chunks: hundreds of ids in one request would exceed URL length limits.
      for (let i = 0; i < offline.length; i += 40) {
        const { error } = await c.sb.from('ocade_app_devices').delete().in('id', offline.slice(i, i + 40).map(d => d.id))
        if (error) { c.say('Could not remove the devices. Check your connection.'); break }
      }
      await c.loadDevices()
      draw()
    }, 'btn small danger') : ''
    const held = root.contains(document.activeElement) && document.activeElement.ariaLabel
    root.replaceChildren(
      page ? head('Computers and phones that OCADE Control can use.', button('Connect a device', c.pair, 'btn small primary', { disabled: !c.online() })) : h('div', {}, button('Connect a device', c.pair, 'btn small primary', { disabled: !c.online() })),
      !c.online() ? h('p', { className: 'banner', textContent: 'You are offline. Device status updates when you reconnect.' }) : '',
      clearOffline,
      c.state.devicesFailed && !devices.length ? devicesFailed(c) : '',
      c.state.devicesFailed && !devices.length ? '' : tagged('pc', section('Computers', deviceList(pcs.length && rows(...pcs.map(item)), empty('No computer connected', 'Select Connect a device. One click, no code.')))),
      c.state.devicesFailed && !devices.length ? '' : tagged('phone', section('Phones', deviceList(phones.length && rows(...phones.map(item)), empty('No phone connected', 'Open ocade.in on the phone, tap Install app and sign in.')))),
      // Only inside the installed app: a phone installs OCADE first, and this stays optional.
      page && platform() === 'android' && isInstalled() ? section('This phone', h('p', { className: 'muted', textContent: 'OCADE works without this. If you want it to open apps and press buttons for you, add the control part. You always see Pause and Stop.' }),
        button('Let OCADE control this phone', c.controlPhone, 'btn', { disabled: !c.online() })) : '',
      page && c.state.session ? sessions : '',
      page && c.state.session ? revokeSection(c) : '',
      h('details', { className: 'activity' }, h('summary', { textContent: 'How connecting works' }), h('ol', { className: 'steps' },
        h('li', { textContent: 'Select Connect a device. If OCADE Companion is installed, it connects at once.' }),
        h('li', { textContent: 'Otherwise get it once. It settles in the tray, starts with your computer and connects itself to this account.' }),
        h('li', { textContent: 'Signing in is the connection. OCADE never shows or asks for a device code.' }),
        h('li', { textContent: 'Phone: open ocade.in, tap Install app, open OCADE from the home screen and sign in once.' }),
        h('li', { textContent: 'An Android phone can also be controlled by OCADE: in the installed app, open Connected devices and tap Let OCADE control this phone. Apple does not let a web app control other iPhone apps.' }),
        h('li', {}, 'Advanced: a Mac with OCADE Companion can control an iPhone that has Developer Mode on and trusts that Mac. Connect it with a cable, then run ', h('code', { textContent: 'ocade-companion --iphone connect' }), '.'))))
    // The list is read again every few seconds: the keyboard keeps its place.
    if (held) [...root.querySelectorAll('button')].find(b => b.ariaLabel === held)?.focus({ preventScroll: true })
  }
  // Read again every few seconds; drawn again only when something changed, so a focused button stays.
  const now = () => JSON.stringify([c.state.devicesRead, c.state.devices.map(d => [d, c.deviceOnline(d)])])
  let drawn = now()
  const update = () => { if (drawn !== (drawn = now())) draw() }
  document.addEventListener('ocade:devices', update)
  const off = () => document.removeEventListener('ocade:devices', update)
  addEventListener('hashchange', off, { once: true })
  draw()
}

// ---------- Apps and websites ----------
function appsPanel(root) {
  const link = (glyph, title, detail, href, label) => h('div', {}, icon(glyph, 18), h('div', { className: 'grow' }, h('span', { textContent: title }), h('small', { textContent: detail })),
    h('a', { className: 'btn small', href, textContent: label, target: href.startsWith('http') ? '_blank' : undefined, rel: 'noopener' }))
  root.append(
    head('OCADE on your other devices, the services it can use, and where it is available.'),
    section('Apps', rows(
      link('control', 'OCADE Companion for Windows', 'Lets OCADE Control work on this PC. Waits in the system tray.', '/download/windows', 'Download'),
      link('control', 'OCADE Companion for macOS', 'Lets OCADE Control work on this Mac.', '/download/macos', 'Download'),
      h('div', {}, icon('download', 18), h('div', { className: 'grow' }, h('span', { textContent: 'OCADE on this device' }),
        h('small', { textContent: isInstalled() ? 'Installed. It updates by itself.' : 'Opens in its own window, works offline and updates by itself.' })),
      isInstalled() ? '' : button('Install app', install, 'btn small primary')),
      h('div', {}, icon('phone', 18), h('div', { className: 'grow' }, h('span', { textContent: 'OCADE on your phone' }), h('small', { textContent: 'Open ocade.in on the phone and tap Install app.' })))), h('p', { className: 'muted fine', textContent: LIMITS }),
        // iPhone has neither of these for web apps, so it does not hear about them.
        platform() === 'ios' ? '' : h('p', { className: 'muted fine', textContent: 'Tip: press and hold the OCADE icon for New chat, New task and Stop.' + (platform() === 'android' ? ' In other apps, choose Share, then OCADE.' : '') })),
    pluginsSection(),
    section('Computer tool servers (OCADE Control)', h('p', { className: 'muted', textContent: 'The Companion starts these MCP servers on your computer when a task needs them, so OCADE can drive almost any app without screenshots. Nothing to set up.' }),
      rows(...LOCAL_MCP.map(([name, cmd, note]) => h('div', {}, icon('plug', 18), h('div', { className: 'grow' }, h('span', { textContent: name }), h('small', { textContent: note })), h('code', { textContent: cmd }))))),
    section('Websites', rows(
      link('library', 'Documentation', 'Install, configure and extend OCADE.', '/docs/', 'Open'),
      link('link', 'Command-line install', 'The OCADE agent for terminals, desktop and messaging apps.', '/docs/', 'Guide'),
      link('link', 'ocade.in', 'The OCADE home page.', '/', 'Open'))))
}

// Servers the Companion can start on a computer for OCADE Control (it picks them by itself when useful).
const LOCAL_MCP = [
  ['Windows desktop', 'uvx windows-mcp', 'Any Windows app through UI Automation.'],
  ['Browser', 'npx -y @playwright/mcp@latest', 'Websites through a real browser engine.'],
  ['Files', 'npx -y @modelcontextprotocol/server-filesystem ~', 'Read, write and search files.'],
  ['Git', 'uvx mcp-server-git', 'Repositories, commits and branches.'],
  ['Excel files', 'npx -y @negokaz/excel-mcp-server', 'Read and write workbooks without Excel.'],
  ['Blender', 'uvx blender-mcp', 'Scenes and objects, with the Blender add-on running.']
]
// ---------- Plugins: services online chat can use (MCP servers, signed in with OAuth) ----------
const PLUGIN_ERRORS = {
  connector_unreachable: 'OCADE could not reach that server, or it refused the key. Check the address and key.',
  bad_connector: 'Use a public https address and a name.',
  sign_in_expired: 'That sign-in was already used or took longer than 10 minutes. Select Connect again.',
  sign_in_failed: 'The service did not complete the sign-in. Select Connect to try again.',
  feature_off: 'Plugins are turned off right now.',
  rate_limited: 'Too many tries. Wait a minute and try again.'
}
const pluginError = e => PLUGIN_ERRORS[e.message] || 'The plugin could not be connected. Check your connection and try again.'
/** Opens the service's own sign-in page, or connects at once when it needs none. True when the page is leaving. */
async function connectPlugin(p) {
  const r = await c.api('plugin-connect', { name: p.name, url: p.url, instructions: p.instructions || '', signIn: p.auth === 'oauth' })
  if (!r.authorize) return void c.say(`${p.name} is ready. Online chat can use it now.`)
  location.assign(r.authorize)
  return true
}
function pluginsSection() {
  const box = h('section', { className: 'section plugins', id: 'plugins' })
  const title = () => h('h2', { textContent: 'Plugins' })
  let find = ''
  // The service sent the person back here: finish the sign-in, once, and drop the code from the address.
  const back = /^#\/apps\/connected\?(.+)/.exec(location.hash)
  const finish = async () => {
    const q = new URLSearchParams(back[1])
    history.replaceState(null, '', '#/apps')
    if (!q.get('code')) return c.say('Sign-in was cancelled. Nothing was connected.')
    // The code works once, so this has no second try: an error says to select Connect again.
    const wait = h('div')
    box.replaceChildren(title(), wait)
    await load(wait, { what: 'Finishing sign-in…', limit: 0, draw: () => [],
      get: () => c.api('plugin-finish', { code: q.get('code'), state: q.get('state'), iss: q.get('iss') || undefined })
        .then(r => c.say(`${r.name} connected. Online chat can use it now.`), e => c.say(pluginError(e))) })
  }

  const form = (preset, why) => {
    const field = (id, label, input, note) => h('div', { className: 'stack' }, h('label', { htmlFor: id, textContent: label }), Object.assign(input, { id }), note ? h('small', {}, note) : '')
    const name = h('input', { value: preset?.name || '', maxLength: 60, required: true })
    const url = h('input', { type: 'url', value: preset?.url || '', placeholder: 'https://example.com/mcp', required: true })
    const token = h('input', { type: 'password', autocomplete: 'off', placeholder: why ? '' : 'Only if the server uses a key instead of sign-in' })
    const notes = h('textarea', { rows: 3, maxLength: 4000, value: preset?.instructions || '', placeholder: 'For example: always show prices in rupees' })
    const save = h('button', { className: 'btn small primary', textContent: 'Connect' })
    const f = h('form', { className: 'rows connector-form', onsubmit: async e => {
      e.preventDefault()
      const p = { name: name.value.trim(), url: url.value.trim(), instructions: notes.value.trim(), auth: preset?.auth === 'oauth' && !why ? 'oauth' : 'none' }
      try { await busy(save, async () => {
        if (token.value.trim()) {
          await c.api('connector-add', { name: p.name, url: p.url, instructions: p.instructions, token: token.value.trim() })
          c.say(`${p.name} connected. Online chat can use it now.`)
        } else if (await connectPlugin(p)) return
        draw()
      }) } catch (err) {
        c.say(err.message === 'needs_token' ? 'This server has no sign-in page OCADE can use. Paste an access key instead.' : pluginError(err))
        if (err.message === 'needs_token') token.focus()
      }
    } },
    why ? h('p', { className: 'muted', textContent: why }) : '',
    field('cn-name', 'Name', name),
    field('cn-url', 'Server address (MCP, streamable HTTP)', url),
    field('cn-token', 'Access key', token, preset?.tokenHelp ? h('a', { href: preset.tokenHelp, target: '_blank', rel: 'noopener', textContent: 'Create a key' }) : 'Kept with your account and sent only to this server.'),
    field('cn-notes', 'How OCADE should use it (optional)', notes),
    h('div', { className: 'row end' }, button('Cancel', () => draw()), save))
    box.replaceChildren(h('h2', { textContent: preset ? 'Connect ' + preset.name : 'Add your own plugin' }), f)
    ;(why ? token : preset ? save : name).focus()
  }
  const connect = async (p, b) => {
    try {
      if (await busy(b, () => connectPlugin(p))) return
      draw()
    } catch (e) {
      if (e.message === 'needs_token') return form(p, p.app ? `${p.name} sign-in is not set up for OCADE yet. Connect with an access key for now.` : `${p.name} did not offer a sign-in page. Connect with an access key instead.`)
      c.say(pluginError(e))
    }
  }
  const open = async file => {
    try {
      if (file.size > 100_000) throw new Error('That file is too large for a plugin.')
      form(readPlugin(await file.text()))
    } catch (e) {
      c.say(e.message)
    }
  }

  const connectedRow = x => {
    const change = async (values, input) => {
      const { error } = await c.sb.from('ocade_app_connectors').update(values).eq('id', x.id)
      if (error) { input.checked = !input.checked; c.say('Could not change that plugin.') }
      return !error
    }
    const known = PLUGINS.find(p => p.url === x.url)
    const again = x.status === 'reconnect'
    const ask = h('input', { type: 'checkbox', id: 'ask-' + x.id, checked: x.approval !== 'auto', onchange: async e => {
      if (!e.target.checked && !(await c.ask({ title: `Let ${x.name} act without asking?`, text: 'OCADE will create, change and delete things there without showing you first.', ok: 'Stop asking', danger: true }))) return void (e.target.checked = true)
      change({ approval: e.target.checked ? 'ask' : 'auto' }, e.target)
    } })
    return h('div', {}, icon('plug', 18),
      h('div', { className: 'grow' }, h('span', { textContent: x.name }),
        h('small', { textContent: again ? 'Signed out. Connect again to keep using it.' : known?.description || x.url }),
        again ? '' : h('label', { className: 'plugin-ask', htmlFor: ask.id }, ask, ' Ask before it changes anything')),
      again ? button('Connect', e => connect({ ...known, ...x, auth: 'oauth' }, e.currentTarget), 'btn small primary')
        : h('input', { type: 'checkbox', className: 'switch', checked: x.enabled, ariaLabel: 'Use ' + x.name, onchange: e => change({ enabled: e.target.checked }, e.target) }),
      button('Remove', async () => {
        if (!(await c.ask({ title: `Remove ${x.name}?`, text: 'Online chat stops using it, and its sign-in is deleted.', ok: 'Remove', danger: true }))) return
        try {
          await c.api('plugin-remove', { id: x.id })
        } catch {
          return c.say('Could not remove the plugin. Check your connection.')
        }
        draw()
      }, 'btn small danger', { ariaLabel: 'Remove ' + x.name }))
  }
  const draw = () => {
    if (!c.state.session) return box.replaceChildren()
    const added = new Set()
    const mine = h('div') // the person's own plugins; the list of all plugins needs no waiting
    const directory = h('div', { className: 'plugin-list' })
    const fill = () => {
      const q = find.trim().toLowerCase()
      const hits = PLUGINS.filter(p => !added.has(p.url) && (!q || `${p.name} ${p.description} ${p.group}`.toLowerCase().includes(q)))
      const groups = [...new Set(hits.map(p => p.group))]
      directory.replaceChildren(...(hits.length ? groups.flatMap(g => [h('h3', { textContent: g }), rows(...hits.filter(p => p.group === g).map(p =>
        h('div', { title: 'Try: ' + p.starter }, h('span', { className: 'plugin-mark', ariaHidden: 'true', textContent: p.name[0] }), h('div', { className: 'grow' }, h('span', { textContent: p.name }), h('small', { textContent: p.description })),
          button('Connect', e => connect(p, e.currentTarget), 'btn small', { ariaLabel: 'Connect ' + p.name }))))]) : [h('p', { className: 'muted', textContent: 'No plugin matches. Add your own below.' })]))
    }
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => file.files[0] && open(file.files[0]) })
    box.replaceChildren(title(),
      h('p', { className: 'muted', textContent: 'Connect the services you use. You sign in on their own page; OCADE never sees your password. In online chat it uses them when they help, shows which one it used, and asks before it changes anything.' }),
      mine,
      h('input', { type: 'search', id: 'plugin-find', value: find, placeholder: 'Search plugins', ariaLabel: 'Search plugins', oninput: e => { find = e.target.value; fill() } }),
      directory,
      h('h3', { textContent: 'Your own' }),
      rows(h('div', {}, icon('plus', 18), h('div', { className: 'grow' }, h('span', { textContent: 'Add your own plugin' }), h('small', { textContent: 'Any public MCP server, with sign-in, a key or neither.' })), button('Add', () => form(null), 'btn small', { ariaLabel: 'Add your own plugin' })),
        h('div', {}, icon('file', 18), h('div', { className: 'grow' }, h('span', { textContent: 'Import plugin' }), h('small', {}, 'Open an ocade-plugin.json file. ', h('a', { href: '/docs/user-guide/features/app-plugins/', target: '_blank', rel: 'noopener', textContent: 'How to build a plugin' }))), file, button('Import', () => file.click(), 'btn small', { ariaLabel: 'Import plugin' }))))
    fill()
    return load(mine, { key: 'plugins', what: 'Reading your plugins…', kind: 'maybe', n: 0, size: list => list.length,
      get: () => answer(c.sb.from('ocade_app_connectors').select('id,name,url,enabled,status,approval,instructions,created_at').order('created_at')),
      draw: list => {
        added.clear()
        for (const x of list) added.add(x.url)
        fill()
        return list.length ? rows(...list.map(connectedRow)) : []
      } })
  }
  if (back && c.state.session) finish().then(draw)
  else draw()
  return box
}

// ---------- Settings ----------
// Eight places instead of a long list. Each part keeps its own address; the parts of one place are its tabs.
export const SECTIONS = [
  { id: 'general', group: 'General', title: 'General', draw: general },
  { id: 'language', group: 'General', title: 'Language', draw: language },
  { id: 'notifications', group: 'General', title: 'Notifications', draw: notifications },
  { id: 'shortcuts', group: 'General', title: 'Keyboard shortcuts', draw: shortcuts },
  { id: 'appearance', group: 'Appearance', title: 'Appearance', draw: appearance },
  { id: 'accessibility', group: 'Appearance', title: 'Accessibility', draw: accessibility },
  { id: 'profile', group: 'About you', title: 'Profile', draw: profile },
  { id: 'personalization', group: 'About you', title: 'Personalization', draw: personalization },
  { id: 'instructions', group: 'About you', title: 'Custom instructions', draw: instructions },
  { id: 'memory', group: 'About you', title: 'Memory', draw: el => memoryPanel(el, false) },
  { id: 'privacy', group: 'Privacy and data', title: 'Privacy', draw: privacy },
  { id: 'data', group: 'Privacy and data', title: 'Data controls', draw: data },
  { id: 'security', group: 'Privacy and data', title: 'Security', draw: security },
  { id: 'account', group: 'Account and plan', title: 'Account', draw: account },
  { id: 'usage', group: 'Account and plan', title: 'Usage', draw: usage },
  { id: 'subscription', group: 'Account and plan', title: 'Subscription', draw: subscription },
  { id: 'keys', group: 'Account and plan', title: 'API keys', draw: keysPanel },
  { id: 'offline', group: 'Offline chat', title: 'Offline intelligence', draw: offlineSection },
  { id: 'storage', group: 'Offline chat', title: 'Model storage', draw: storage },
  { id: 'control', group: 'OCADE Control', title: 'OCADE Control permissions', draw: controlPermissions },
  { id: 'help', group: 'Help', title: 'Help and support', draw: help },
  { id: 'about', group: 'Help', title: 'About OCADE', draw: about }
]
const GLYPH = { General: 'settings', Appearance: 'sun', 'About you': 'user', 'Privacy and data': 'shield', 'Account and plan': 'key', 'Offline chat': 'offline', 'OCADE Control': 'control', Help: 'chat' }
// Old addresses of two pages that OCADE Control's Manage menu opens.
const MOVED = { devices: '#/devices', apps: '#/apps' }
function settings(root, id) {
  if (MOVED[id]) return c.go(MOVED[id])
  const current = SECTIONS.find(s => s.id === id)
  const wide = !matchMedia('(max-width: 900px)').matches
  const shown = current || (wide ? SECTIONS[0] : null)
  const nav = h('nav', { className: 'settings-nav', ariaLabel: 'Settings sections' })
  for (const group of new Set(SECTIONS.map(s => s.group))) {
    const a = h('a', { href: '#/settings/' + SECTIONS.find(s => s.group === group).id }, icon(GLYPH[group], 17), h('span', { textContent: group }))
    if (group === shown?.group) a.setAttribute('aria-current', 'page')
    nav.append(a)
  }
  const body = h('div', { className: 'settings-body' })
  if (shown) {
    const parts = SECTIONS.filter(s => s.group === shown.group)
    if (!wide) body.append(h('a', { className: 'btn small', href: '#/settings' }, icon('back', 15), 'All settings'))
    body.append(h('h2', { textContent: shown.group }))
    if (parts.length > 1) body.append(h('div', { className: 'seg', role: 'tablist', ariaLabel: shown.group }, ...parts.map(s =>
      h('a', { role: 'tab', href: '#/settings/' + s.id, textContent: s.title, ariaSelected: String(s === shown) }))))
    const inner = h('div', { className: 'settings-body' })
    body.append(inner)
    shown.draw(inner)
  }
  root.append(h('div', { className: 'settings' + (current ? ' detail' : '') }, nav, body))
  body.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
}
const pref = (key, value) => {
  setPref(key, value)
  c.applyPrefs()
}
const account_ = () => c.state.store

function general(root) {
  const s = account_().settings()
  const view = localStorage.getItem('ocade.view') || 'auto'
  root.append(rows(
    choose('g-mode', 'New chats open in', 'The mode New chat uses from outside a chat.', s.defaultMode, [['online', 'Online chat'], ['offline', 'Offline chat']], v => account_().setSetting('defaultMode', v)),
    toggle('g-enter', 'Enter sends the message', 'Off: Enter adds a line and Ctrl+Enter sends.', prefs().enterSends, v => setPref('enterSends', v)),
    toggle('g-title', 'Name chats automatically', 'From the first message. You can rename any chat.', s.autoTitle, v => account_().setSetting('autoTitle', v)),
    choose('g-view', 'Layout', 'Automatic picks phone or computer from your device.', view, [['auto', 'Automatic'], ['phone', 'Phone'], ['pc', 'Computer']], v => {
      if (v === 'auto') localStorage.removeItem('ocade.view')
      else localStorage.setItem('ocade.view', v)
      location.reload()
    })))
}
const ACCENTS = [['#2c67c5', 'Blue'], ['#0d0d0d', 'Black'], ['#0d9488', 'Teal'], ['#7c3aed', 'Violet'], ['#dc2626', 'Red']]
function appearance(root) {
  const p = prefs()
  const swatches = h('div', { className: 'swatches', role: 'radiogroup', ariaLabel: 'Accent colour' })
  const drawSwatches = () => swatches.replaceChildren(...ACCENTS.map(([hex, name]) => {
    const b = h('button', { type: 'button', className: 'swatch', role: 'radio', ariaLabel: name, title: name, ariaChecked: String(prefs().accent === hex), onclick: () => { pref('accent', hex); drawSwatches() } })
    b.style.background = hex
    return b
  }), h('input', { type: 'color', value: prefs().accent, ariaLabel: 'Custom accent colour', title: 'Custom colour', onchange: e => { pref('accent', e.target.value); drawSwatches() } }))
  drawSwatches()
  root.append(rows(
    choose('a-theme', 'Theme', 'System follows your device setting.', p.theme, [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], v => pref('theme', v)),
    choose('a-glass', 'Glass', 'Frosted panels over a soft gradient.', p.glass, [['off', 'Off'], ['frost', 'Frost'], ['sky', 'Sky blue'], ['ice', 'Ice blue'], ['pearl', 'Pearl white'], ['ocean', 'Ocean'], ['lilac', 'Lilac'], ['mint', 'Mint'], ['peach', 'Peach'], ['sunrise', 'Sunrise'], ['aurora', 'Aurora'], ['dusk', 'Dusk']], v => pref('glass', v)),
    h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: 'Accent colour' }), h('small', { textContent: 'Used for primary buttons and selections.' })), swatches),
    choose('a-caret', 'Cursor colour in dark mode', 'Light mode always uses black.', p.caret, [['blue', 'Blue'], ['white', 'White']], v => pref('caret', v)),
    choose('a-font', 'Text size', '', p.fontSize, [['s', 'Small'], ['m', 'Default'], ['l', 'Large']], v => pref('fontSize', v)),
    choose('a-density', 'Density', 'Compact fits more on screen.', p.density, [['comfortable', 'Comfortable'], ['compact', 'Compact']], v => pref('density', v))),
    h('div', {}, button('Reset appearance', () => { for (const k of ['theme', 'glass', 'accent', 'caret', 'fontSize', 'density']) setPref(k, PREF_DEFAULTS[k]); c.applyPrefs(); c.refresh() })))
}
function personalization(root) {
  const s = account_().settings()
  const name = h('input', { id: 'p-name', value: s.name, maxLength: 60, placeholder: 'Your name', onchange: () => { account_().setSetting('name', name.value.trim()); c.useAccount(c.state.account) } })
  root.append(rows(
    h('div', { className: 'stack' }, h('label', { htmlFor: 'p-name', textContent: 'What should OCADE call you?' }), name),
    choose('p-voice', 'Tone', 'How OCADE talks to you. Also: /tone in the message box.', s.personality, [['default', 'Default'], ['friendly', 'Friendly'], ['professional', 'Professional'], ['strict', 'Strict'], ['romantic', 'Warm and affectionate'], ['debate', 'Debate partner']], v => account_().setSetting('personality', v)),
    choose('p-tone', 'Response length', 'Applies to online and offline chats.', s.tone, [['default', 'Default'], ['concise', 'Concise'], ['detailed', 'Detailed']], v => account_().setSetting('tone', v))),
    h('p', { className: 'muted', textContent: 'Personalization is part of your custom instructions and is sent with online chats while instructions are on.' }))
}
function instructions(root) {
  const s = account_().settings()
  const field = (id, label, hint, key) => {
    const area = h('textarea', { id, rows: 4, maxLength: 1500, value: s[key], placeholder: hint, onchange: () => { account_().setSetting(key, area.value.trim()); c.say('Saved') } })
    return h('div', { className: 'stack' }, h('label', { htmlFor: id, textContent: label }), area)
  }
  root.append(rows(
    toggle('i-on', 'Use custom instructions', 'Applies to new messages in online and offline chats.', s.instructionsOn, v => account_().setSetting('instructionsOn', v)),
    field('i-about', 'What should OCADE know about you?', 'e.g. I run a small bakery in Pune and work mostly on my phone.', 'about'),
    field('i-style', 'How should OCADE respond?', 'e.g. Use plain words, short paragraphs and bullet points for steps.', 'style')))
}
function accessibility(root) {
  const p = prefs()
  root.append(rows(
    choose('x-motion', 'Reduce motion', 'System follows your device setting.', p.reduceMotion, [['system', 'System'], ['reduce', 'Reduce'], ['full', 'Allow animations']], v => pref('reduceMotion', v)),
    toggle('x-contrast', 'Higher contrast', 'Stronger borders and text.', p.contrast, v => pref('contrast', v)),
    toggle('x-underline', 'Underline links', '', p.underlineLinks, v => pref('underlineLinks', v)),
    choose('x-font', 'Text size', '', p.fontSize, [['s', 'Small'], ['m', 'Default'], ['l', 'Large']], v => pref('fontSize', v)),
    toggle('x-read', 'Read every answer aloud', 'For listening instead of reading. OCADE speaks each reply when it finishes.', Boolean(p.autoRead), v => setPref('autoRead', v)),
    choose('x-rate', 'Speaking speed', '', String(p.voiceRate || '1.02'), [['0.8', 'Slow'], ['1.02', 'Normal'], ['1.25', 'Fast'], ['1.5', 'Very fast']], v => setPref('voiceRate', v))),
    h('p', { className: 'muted', textContent: 'Every action works from the keyboard. Press ? to see shortcuts.' }))
}
const LANGS = ['auto', ...LANGUAGES.map(([code]) => languageName(code))]
function language(root) {
  const s = account_().settings()
  root.append(rows(
    choose('l-ui', 'Interface language', 'The whole app, including right-to-left layouts. Translated on this device when your browser can; otherwise once online, then cached.', prefs().uiLang || 'en', LANGUAGES, v => { setPref('uiLang', v); c.applyLanguage() }),
    choose('l-reply', 'Reply language', 'Automatic replies in the language you write in.', s.replyLanguage, LANGS.map(l => [l, l === 'auto' ? 'Automatic' : l]), v => account_().setSetting('replyLanguage', v))))
}
function notifications(root) {
  const supported = 'Notification' in globalThis
  const state = supported ? Notification.permission : 'unsupported'
  root.append(rows(toggle('n-task', 'When an OCADE Control task finishes', supported ? state === 'denied' ? 'Blocked in your browser settings for ocade.in.' : 'Only while OCADE is open in another tab.' : 'This browser does not support notifications.',
    prefs().notify && state === 'granted', async v => {
      if (v && Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
        c.say('Notifications are blocked. Allow them for ocade.in in your browser settings.')
        return c.refresh()
      }
      setPref('notify', v)
    }, !supported || state === 'denied')), h('div'))
  const push = root.lastChild
  pushState().then(now => {
    if (now === 'unsupported') return
    const input = h('input', { type: 'checkbox', className: 'switch', id: 'n-push', checked: now === 'on', disabled: ['denied', 'install first'].includes(now), onchange: async () => {
      try {
        const on = (await setPush(c, input.checked)) === 'on'
        c.say(on ? 'You will be told when a task is done, failed or needs you.' : 'Notifications while OCADE is closed are off.')
      } catch (e) { input.checked = false; c.say(e.message) }
    } })
    push.replaceWith(rows(h('div', {}, h('label', { className: 'grow', htmlFor: 'n-push' }, h('span', { textContent: 'Also while OCADE is closed' }),
      h('small', { textContent: now === 'install first' ? 'On iPhone and iPad this works only after Share, Add to Home Screen.' : now === 'denied' ? 'Blocked in your browser settings for ocade.in.' : 'Done, needs you and failed. Where your system shows buttons, you can Allow or Deny right there.' })), input)))
  })
}
const SHORTCUTS = [['Search chats and commands', ['Ctrl', 'K']], ['New chat', ['Ctrl', 'Shift', 'O']], ['Show or hide the sidebar', ['Ctrl', 'Shift', 'S']], ['Attach files', ['Ctrl', 'U']],
  ['Send message', ['Enter']], ['New line', ['Shift', 'Enter']], ['Edit your last message', ['↑']], ['Stop generating', ['Esc']], ['Focus the message box', ['Shift', 'Esc']],
  ['Copy the last reply', ['Ctrl', 'Shift', ';']], ['Delete this chat', ['Ctrl', 'Shift', 'Backspace']], ['Show shortcuts', ['?']], ['Commands (/plan, /goal, /compact…)', ['/']], ['Mention an app or the whole PC', ['@']], ['Improve the prompt', ['Ctrl', 'E']], ['More tools for the message', ['Ctrl', '.']]]
function shortcuts(root) {
  root.append(h('div', { className: 'shortcuts' }, ...SHORTCUTS.flatMap(([label, keys]) => [h('span', { textContent: label }), h('span', {}, ...keys.map(k => h('kbd', { textContent: k })))])),
    h('p', { className: 'muted', textContent: 'On a Mac, use ⌘ instead of Ctrl.' }))
}
function privacy(root) {
  const s = account_().settings()
  root.append(
    section('Where your data goes', rows(
      line('Offline chats, files and memory', 'Stay in this browser. Offline chat never sends anything over the internet.'),
      line('Online chats', 'Your messages, including memory and instructions when they are on, go to OCADE\'s online model (Google Gemini through Supabase) to get an answer. The history stays in this browser unless you turn on Continue anywhere.'),
      line('OCADE Control', 'Tasks and their steps are stored in your OCADE account so your devices can run them.'))),
    c.state.session ? section('Chats on every device', rows(toggle('pv-sync', 'Continue anywhere', 'Keeps online and Control chats, with small attachments, in your OCADE account, so you can go on from another device. Turning it off deletes those copies.', syncOn(c), async v => {
      try { await setSync(c, v); c.say(v ? 'Chats now follow you to every device where you turn this on.' : 'The copies in your account were deleted.') } catch (e) { c.say(e.message); c.refresh() }
    }, !c.online()))) : '',
    section('Problem reports', rows(toggle('pv-crash', 'Send crash and error reports', 'Off unless you turn it on. A report has the error text and version. It never has your chats, files, name or account.', prefs().crashReports, v => setPref('crashReports', v)))),
    section('Controls', rows(
      toggle('pv-mem', 'Send memory with online chats', 'Off keeps memory for offline chats only.', account_().memory().online, v => account_().setMemory({ online: v })),
      toggle('pv-ins', 'Send custom instructions', 'Applies to online and offline chats.', s.instructionsOn, v => account_().setSetting('instructionsOn', v)))),
    h('p', {}, h('a', { href: '/what-leaves', target: '_blank', textContent: 'What leaves your device' }), ' · ', h('a', { href: '/privacy', target: '_blank', textContent: 'Read the privacy notice' })))
}
function data(root) {
  const s = account_()
  const exportAll = button('Export', async () => {
    const all = { exported: new Date().toISOString(), account: c.state.account.email, conversations: s.all().filter(x => !x.deletedAt), projects: s.folders(), memory: s.memory(), settings: s.settings() }
    c.download('ocade-export.json', new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }))
  })
  const archived = s.all().filter(x => x.archived && !x.deletedAt)
  const deleted = s.all().filter(x => x.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt)
  root.append(
    rows(line('Download my data', 'Everything in your OCADE account (devices, tasks, activity, memory, rules) and in this browser, as one JSON file.', button('Download my data', async () => {
      let account = null
      if (c.state.session) {
        const { data: mine, error } = await c.sb.rpc('ocade_app_my_data')
        if (error) return c.say('Your account data could not be read. Check your connection and try again.')
        account = mine
      }
      c.download('ocade-my-data.json', new Blob([JSON.stringify({ exported: new Date().toISOString(), account, thisBrowser: { conversations: s.all(), projects: s.folders(), memory: s.memory(), settings: s.settings() } }, null, 2)], { type: 'application/json' }))
    }, 'btn small primary')), line('Export chats', 'Chats, projects, memory and settings from this browser as JSON.', exportAll),
      line('Delete account', 'Deletes your account and everything in it, on every device.', button('Delete account', c.deleteAccount, 'btn small danger', { disabled: !c.state.session || !c.online() }))),
    chatManager(s),
    sharedLinks(),
    section(`Archived chats (${archived.length})`, archived.length ? rows(...archived.map(x => h('div', {}, h('a', { className: 'grow', href: `#/${x.mode}/${x.id}` }, h('span', { textContent: x.title }), h('small', { textContent: c.MODES[x.mode] })),
      button('Unarchive', () => { s.update(x.id, { archived: false }); c.refresh() })))) : h('p', { className: 'muted', textContent: 'No archived chats.' })),
    section(`Recently deleted (${deleted.length})`, h('p', { className: 'muted', textContent: 'Deleted chats are kept for 30 days, then removed for good.' }),
      deleted.length ? rows(...deleted.map(x => h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: x.title }), h('small', { textContent: `${c.MODES[x.mode]} · deleted ${date(x.deletedAt)}` })),
        button('Restore', () => { s.restore(x.id); c.refresh(); c.say('Chat restored') }),
        button('Delete now', async () => { if (await c.ask({ title: 'Delete permanently?', text: 'This chat cannot be recovered.', ok: 'Delete', danger: true })) { s.purge(x.id); c.refresh() } }, 'btn small danger')))) : ''),
    section('Danger zone', rows(
      line('Delete all chats', 'Moves every chat in all three modes to Recently deleted.', button('Delete all', async () => {
        if (!(await c.ask({ title: 'Delete all chats?', text: 'You can restore them from Recently deleted for 30 days.', ok: 'Delete all', danger: true }))) return
        for (const x of s.all()) if (!x.deletedAt) x.deletedAt = Date.now()
        s.save()
        c.refresh()
      }, 'btn small danger')),
      line('Remove all data from this browser', 'Chats, files, memory and settings for this account, and every document, picture, note and code project. Your OCADE account and devices are not affected.', button('Remove', async () => {
        if (!(await c.ask({ title: 'Remove everything from this browser?', text: 'This cannot be undone. Export first if you want a copy.', ok: 'Remove everything', danger: true }))) return
        await c.clearBrowser()
        location.reload()
      }, 'btn small danger')))))
}
/** Every chat in one list: search, select all, then delete, archive or export the selection. */
function chatManager(s) {
  const picked = new Set()
  const box = h('section', { className: 'section' })
  const q = h('input', { type: 'search', placeholder: 'Search chats', ariaLabel: 'Search chats to manage' })
  const draw = () => {
    const term = q.value.trim().toLowerCase()
    const chats = s.all().filter(x => !x.deletedAt && !x.temporary && (!term || x.title.toLowerCase().includes(term)))
    for (const id of picked) if (!chats.some(x => x.id === id)) picked.delete(id)
    const all = chats.length && chats.every(x => picked.has(x.id))
    const list = h('div', { className: 'rows chat-pick' }, ...chats.slice(0, 500).map(x => h('label', {},
      h('input', { type: 'checkbox', checked: picked.has(x.id), ariaLabel: 'Select ' + x.title, onchange: e => { e.target.checked ? picked.add(x.id) : picked.delete(x.id); draw() } }),
      h('span', { className: 'grow', textContent: x.title }), h('small', { className: 'muted', textContent: c.MODES[x.mode] }))))
    const act = (label, run, cls) => button(label, async () => { if (picked.size) { await run([...picked]); picked.clear(); c.refresh() } }, cls, { disabled: !picked.size })
    box.replaceChildren(h('h2', { textContent: `Manage chats (${chats.length})` }),
      h('div', { className: 'toolbar' }, q, button(all ? 'Select none' : 'Select all', () => { all ? picked.clear() : chats.forEach(x => picked.add(x.id)); draw() }),
        h('span', { className: 'muted', textContent: `${picked.size} selected` }),
        act('Archive', ids => ids.forEach(id => s.update(id, { archived: true }))),
        act('Export', ids => c.download('ocade-chats.json', new Blob([JSON.stringify(s.all().filter(x => ids.includes(x.id)), null, 2)], { type: 'application/json' }))),
        act('Delete', async ids => { if (await c.ask({ title: `Delete ${ids.length} chat(s)?`, text: 'They stay in Recently deleted for 30 days.', ok: 'Delete', danger: true })) ids.forEach(id => s.remove(id)) }, 'btn small danger')),
      list)
  }
  q.oninput = draw
  draw()
  return box
}
/** Links made with Share link: open or delete them. */
function sharedLinks() {
  const box = h('section', { className: 'section' }, h('h2', { textContent: 'Shared links' }))
  if (!c.state.session) return ''
  const list = h('div')
  box.append(list)
  load(list, { key: 'shares', what: 'Reading your shared links…', kind: 'links', n: 0, size: links => links.length, draw: (links, again) => {
    box.firstChild.textContent = `Shared links (${links.length})`
    return links.length ? rows(...links.map(l => h('div', {},
      h('a', { className: 'grow', href: '/s/' + l.id, target: '_blank', rel: 'noopener' }, h('span', { textContent: l.title }), h('small', { textContent: 'Shared ' + date(l.created_at) })),
      button('Delete link', async () => {
        const { error } = await c.sb.from('ocade_app_shares').delete().eq('id', l.id)
        if (error) return c.say('The link could not be deleted and still opens. Check your connection and try again.')
        c.say('Link deleted. It no longer opens.')
        again()
      }, 'btn small danger'))))
      : h('p', { className: 'muted', textContent: 'You have not shared any chats.' })
  }, get: () => answer(c.sb.from('ocade_app_shares').select('id,title,created_at').order('created_at', { ascending: false })).then(links => (Array.isArray(links) ? links : [])) })
  return box
}
function security(root) {
  const signedIn = Boolean(c.state.session)
  root.append(rows(
    line('Signed in as', c.state.account.email + (signedIn ? '' : ' (offline: not verified until you reconnect)')),
    line('Sign-in method', 'Google, a one-time email code, or a password if you set one.'),
    line('Password', 'Sign in with your email and a password. At least 10 characters; a long phrase is best.', button('Set password', async () => {
      const pw = await c.ask({ title: 'Set a password', input: 'New password', type: 'password', ok: 'Save password' })
      if (!pw) return
      if (pw.length < 10) return c.say('Use at least 10 characters.')
      const { error } = await c.sb.auth.updateUser({ password: pw })
      c.say(error ? (error.code === 'reauthentication_needed' ? 'For safety, sign in again with an email code, then set the password.' : 'The password was not saved: ' + error.message) : 'Password saved. You can now sign in with it.')
    }, 'btn small', { disabled: !signedIn || !c.online() })),
    line('Sign out on every device', 'Ends all your OCADE sessions, including other browsers.', button('Sign out everywhere', async () => {
      if (!(await c.ask({ title: 'Sign out everywhere?', text: 'You will need to sign in again on each device.', ok: 'Sign out everywhere', danger: true }))) return
      await c.signOutEverywhere()
    }, 'btn small danger', { disabled: !signedIn || !c.online() })),
    line('Paired devices', `${c.state.devices.length} device${c.state.devices.length === 1 ? '' : 's'} can run tasks for you.`, h('a', { className: 'btn small', href: '#/settings/devices', textContent: 'Review' })),
    c.state.staff ? line('Staff dashboard', 'Administration for staff and the owner.', h('a', { className: 'btn small', href: '/admin', textContent: 'Open' })) : ''))
}
function account(root) {
  const known = c.knownAccounts()
  root.append(
    rows(line('Email', c.state.account.email), line('Status', c.state.session ? 'Signed in' : 'Offline: using this browser\'s saved data'),
      line('Sign out', 'You can keep or remove this account\'s data in this browser.', button('Sign out', c.signOut, 'btn small', { disabled: !c.state.session })),
      line('Delete account', 'Permanently deletes your account, devices, tasks, memory and connectors everywhere, and this browser\'s data.', button('Delete account', c.deleteAccount, 'btn small danger', { disabled: !c.state.session || !c.online() }))),
    section('Accounts in this browser', h('p', { className: 'muted', textContent: 'Each account keeps its own chats, files and memory. Offline, you can open any of them here.' }),
      rows(...known.map(a => h('div', {}, h('span', { className: 'avatar', textContent: a.email[0].toUpperCase() }), h('div', { className: 'grow' }, h('span', { textContent: a.email }), h('small', { textContent: a.id === c.state.account.id ? 'In use' : 'Saved' })),
        a.id !== c.state.account.id && !c.state.session ? button('Use offline', () => c.useAccount(a)) : '',
        a.id !== c.state.account.id ? button('Forget', async () => {
          if (!(await c.ask({ title: `Forget ${a.email}?`, text: 'Removes its chats, files and memory from this browser.', ok: 'Forget', danger: true }))) return
          await c.forget(a.id)
          c.refresh()
        }, 'btn small danger') : '')))))
}
function profile(root) {
  const s = account_().settings()
  root.append(h('div', { className: 'row' }, h('span', { className: 'avatar', textContent: (s.name || c.state.account.email)[0].toUpperCase() }), h('div', {}, h('strong', { textContent: s.name || 'No display name' }), h('p', { className: 'muted', textContent: c.state.account.email }))))
  personalization(root)
}
function usage(root) {
  const box = h('div')
  root.append(box)
  if (!c.state.session || !c.online()) return box.append(rows(line('Usage', 'Connect to the internet to see your usage. Offline chat has no limit.')))
  return load(box, { key: 'usage', what: 'Reading your usage…', n: 5, draw: usageRows, get: async () => {
    await c.refreshUsage()
    if (!c.state.usage) throw new Error('no answer')
    return c.state.usage
  } })
}
function usageRows(u) {
  const convs = c.state.store.all().filter(x => !x.deletedAt)
  const bar = (label, kind) => {
    const pct = c.usedPct(kind)
    const meter = h('div', { className: 'meter' + (pct >= 90 ? ' hot' : ''), role: 'progressbar', ariaValueMin: 0, ariaValueMax: 100, ariaValueNow: pct, ariaLabel: label + ' used' }, h('div'))
    meter.firstChild.style.width = pct + '%'
    return h('div', { className: 'stack' }, h('div', { className: 'row' }, h('span', { className: 'grow', textContent: label }), h('strong', { textContent: pct + '% used' })), meter)
  }
  return rows(
    line('Plan', u.plan === 'pro' ? 'Pro' : 'Free'),
    bar('Online chat and pictures', 'chat'), bar('OCADE Control tasks', 'task'),
    h('small', { className: 'muted', textContent: `This window refills at ${c.resetAt()} (every 6 h 28 min). Offline chat is unlimited. With your own API key (Settings → API keys), online chat is not counted.` }),
    line('Chats in this browser', `${convs.filter(x => x.mode === 'online').length} online · ${convs.filter(x => x.mode === 'offline').length} offline · ${convs.filter(x => x.mode === 'control').length} Control`))
}
/** Everyone is on the free plan until payment exists, so there is nothing here to buy. */
// ---------- Bring your own key ----------
const BYOK_PROVIDERS = [['auto', 'Detect from the key'], ['gemini', 'Google Gemini'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic Claude'], ['xai', 'xAI Grok'],
  ['openrouter', 'OpenRouter'], ['groq', 'Groq'], ['deepseek', 'DeepSeek'], ['mistral', 'Mistral'], ['custom', 'Any OpenAI-compatible API']]
function subscription(root) {
  root.append(h('div', { className: 'plans' }, h('div', { className: 'plan-card current' }, h('strong', { textContent: c.state.usage?.plan === 'pro' ? 'Pro' : 'Free' }),
    h('ul', {}, ...['Online chat and pictures: a full allowance every 6 h 28 min', 'OCADE Control: a full allowance every 6 h 28 min', 'Offline chat: unlimited', 'Your own API key: online chat is not counted'].map(p => h('li', { textContent: p }))),
    h('span', { className: 'pill ok', textContent: 'Your plan' }))))
}
async function keysPanel(root) {
  const box = h('div')
  root.append(head('Use your own AI provider key for online chat and OCADE Control. It is tested, encrypted on the server and never shown again. Chats on your own key do not count against your plan.'), box)
  if (!c.state.session || !c.online()) return box.append(rows(line('Your key', 'Connect to the internet to manage keys.')))
  const panel = (state, draw) => {
    const provider = h('select', { id: 'byok-provider' }, ...BYOK_PROVIDERS.map(([v, t]) => h('option', { value: v, textContent: t })))
    const key = h('input', { id: 'byok-key', type: 'password', autocomplete: 'off', placeholder: 'Paste your API key', maxLength: 400 })
    const base = h('input', { id: 'byok-base', type: 'url', placeholder: 'https://api.example.com/v1', hidden: true })
    const model = h('select', { id: 'byok-model' }, h('option', { value: '', textContent: 'Test the key to choose a model' }))
    const result = h('p', { className: 'muted', role: 'status' })
    provider.onchange = () => { base.hidden = provider.value !== 'custom' }
    const body = () => ({ provider: provider.value === 'auto' ? undefined : provider.value, key: key.value.trim(), base_url: base.value.trim() || undefined, model: model.value || undefined, label: $label()?.value || undefined, expires_at: $expires()?.value || undefined })
    const $label = () => root.querySelector('#byok-label')
    const $expires = () => root.querySelector('#byok-expires')
    const run = async (route, label) => {
      if (!key.value.trim()) return (result.textContent = 'Paste a key first.')
      result.textContent = label
      try {
        const out = await c.api(route, body())
        result.textContent = (out.ok ? '✓ ' : '✗ ') + out.message + (out.saved ? ' Saved: OCADE now uses your key.' : '')
        if (out.models?.length && route === 'byok-test') model.replaceChildren(...out.models.map(m => h('option', { value: m, textContent: m })))
        if (out.saved) { key.value = ''; draw() }
      } catch (e) {
        result.textContent = e.message === 'choose_provider' ? 'Choose the provider: this key does not say which it is.' : e.message === 'feature_off' ? 'Own keys are turned off right now.' : e.message === 'too_many_keys' ? 'You can keep up to ten keys. Remove one first.' : 'That did not work: ' + e.message
      }
    }
    const label = h('input', { id: 'byok-label', placeholder: 'Label (optional), e.g. Work account', maxLength: 60 })
    const expires = h('input', { id: 'byok-expires', type: 'date' })
    const list = (state.keys || (state.key ? [state.key] : [])).map(k => line(`${k.label ? k.label + ' · ' : ''}${k.provider} ····${k.last_four}`,
      `${k.model || 'default model'} · ${k.status || ''}` + (k.expires_at ? (Date.parse(k.expires_at) < Date.now() ? ' · expired, skipped' : ' · expires ' + new Date(k.expires_at).toLocaleDateString()) : ''),
      h('span', { className: 'row' },
        h('input', { type: 'checkbox', className: 'switch', checked: k.enabled, ariaLabel: 'Use this key', onchange: async e => { await c.api('byok-update', { id: k.id, enabled: e.target.checked }).catch(() => c.say('The key could not be changed. Check your connection and try again.')); draw() } }),
        button('Remove', async () => {
          try { await c.api('byok-remove', { id: k.id }) } catch { return c.say('The key could not be removed and is still saved. Check your connection and try again.') }
          c.say('Key removed.')
          draw()
        }, 'btn small danger'))))
    return rows(
      ...(list.length ? list : [line('Your keys', state.enabled ? 'None. OCADE uses its own models.' : 'Own keys are turned off on OCADE right now.')]),
      list.length > 1 ? h('p', { className: 'muted', textContent: 'Several keys take turns; one that hits its limit rests and the next one answers.' }) : '',
      state.enabled ? h('div', { className: 'stack byok' }, h('label', { htmlFor: 'byok-provider', textContent: 'Provider' }), provider, h('label', { htmlFor: 'byok-key', textContent: 'API key' }), key, base,
        h('label', { htmlFor: 'byok-model', textContent: 'Model' }), model,
        h('label', { htmlFor: 'byok-label', textContent: 'Label' }), label,
        h('label', { htmlFor: 'byok-expires', textContent: 'Expires on (optional)' }), expires,
        h('div', { className: 'row' }, button('Test connection', e => busy(e.currentTarget, () => run('byok-test', 'Testing…'))), button('Save key', e => busy(e.currentTarget, () => run('byok-save', 'Testing and saving…')), 'btn small primary')), result) : '')
  }
  return load(box, { key: 'keys', what: 'Reading your keys…', kind: 'form', get: () => { c.readKey(); return c.api('byok-status', {}) }, draw: panel })
}
async function offlineSection(root) {
  const draw = async () => {
    const ready = await c.offline.isReady()
    const reason = ready ? '' : await c.offline.unsupportedReason()
    const m = c.offline.metrics
    const installing = c.state.installing
    root.replaceChildren(rows(
      line('Status', ready ? 'Installed. Offline chat works without internet.' : installing ? 'Downloading…' : reason || 'Not installed.',
        h('span', { className: 'pill ' + (ready ? 'ok' : installing ? 'run' : ''), textContent: ready ? 'Ready' : installing ? 'Downloading' : 'Not set up' })),
      line('Model', 'OCADE on-device model (text and images).'),
      line('Runtime', ready ? m.engine ? `Running on ${m.engine === 'gpu' ? 'the graphics processor (WebGPU)' : 'the processor (WebAssembly)'}${m.tokensPerSec ? `, ${m.tokensPerSec.toFixed(1)} tokens per second` : ''}.` : 'Loads the first time you send an offline message.' : '—'),
      installing ? h('div', { className: 'stack' }, h('span', { textContent: 'Downloading' }), h('div', { className: 'meter' }, h('div')), button('Pause download', () => installing.abort())) : '',
      h('div', {}, h('div', { className: 'grow' }, h('span', { textContent: ready ? 'Remove the model' : 'Install' }), h('small', { textContent: ready ? 'Frees its storage. Your offline chats are kept.' : 'Requires internet once. Interrupted downloads resume.' })),
        ready ? button('Remove', async () => { if (await c.removeOffline()) draw() }, 'btn small danger') : button('Download', () => c.setupOffline(), 'btn small primary', { disabled: Boolean(installing || reason) || !c.online() || !c.state.session })),
      ready ? line('Repair', 'If offline answers fail, download the model again.', button('Repair', async () => { if (await c.removeOffline()) c.setupOffline() }, 'btn small', { disabled: !c.online() })) : ''))
  }
  const onProgress = e => {
    const bar = root.querySelector('.meter > div')
    if (bar && e.detail) bar.style.width = e.detail.pct + '%'
    else draw()
  }
  document.addEventListener('ocade:offline-progress', onProgress)
  addEventListener('hashchange', () => document.removeEventListener('ocade:offline-progress', onProgress), { once: true })
  await draw()
}
async function storage(root) {
  const est = (await navigator.storage?.estimate?.()) ?? {}
  const persisted = (await navigator.storage?.persisted?.()) ?? false
  const model = (await c.offline.installedFiles()) || []
  const userFiles = await files.list(c.state.account.id).catch(() => [])
  const meter = h('div', { className: 'meter' }, h('div'))
  meter.firstChild.style.width = est.quota ? Math.min(100, (est.usage / est.quota) * 100) + '%' : '0'
  root.append(rows(
    h('div', { className: 'stack' }, h('div', { className: 'row' }, h('span', { className: 'grow', textContent: 'Browser storage used by ocade.in' }), h('strong', { textContent: est.quota ? `${size(est.usage)} of ${size(est.quota)}` : 'Unknown' })), meter),
    line('Offline model', model.length ? model.map(f => `${f.name} (${size(f.size)})`).join(', ') : 'Not installed'),
    line('Your files', `${userFiles.length} file${userFiles.length === 1 ? '' : 's'}, ${size(userFiles.reduce((n, f) => n + f.size, 0))}`, h('a', { className: 'btn small', href: '#/files', textContent: 'Manage' })),
    line('Keep storage', persisted ? 'The browser will not clear OCADE\'s data on its own.' : 'The browser may clear offline data when the device is low on space.',
      persisted ? '' : button('Keep', async () => { c.say((await navigator.storage.persist?.()) ? 'Storage will be kept.' : 'The browser declined. Installing the web app usually helps.'); c.refresh() }))))
}
function controlPermissions(root) {
  const s = account_().settings()
  const blocked = new Set(s.blocked)
  root.append(
    rows(
      toggle('cp-phone', 'Ask before sending a task to a phone', 'Phones are tapped and typed on directly.', s.confirmPhone, v => account_().setSetting('confirmPhone', v)),
      choose('cp-calls', 'Limit for each task', 'A task stops when it has used this many AI model calls. Saved skills use none.', String(prefs().maxCalls || ''), [['', 'No limit'], ['10', '10 calls'], ['25', '25 calls'], ['50', '50 calls'], ['100', '100 calls']], v => setPref('maxCalls', v ? Number(v) : 0)),
      toggle('cp-background', 'Work only in the background', 'OCADE never uses your mouse or keyboard and never brings a window to the front. A step that cannot be done that way is left out, and OCADE says so.', Boolean(prefs().background), v => setPref('background', v)),
      toggle('cp-race', 'Try two ways at once', 'For hard computer tasks: two methods work on separate copies, and the first checked result is kept. Uses about twice the model calls.', Boolean(prefs().race), v => setPref('race', v)),
      line('Always asked first', 'Paying, deleting, sending, changing passwords and administrator rights. No setting turns this off.'),
      line('Apps', 'Allow once, Always allow or Deny, for each app.', h('a', { className: 'btn small', href: '#/permissions', textContent: 'Review' })),
      line('Stopping', 'Stop everything in the app, Ctrl+Alt+Q or Pause on the computer, or Stop in the OCADE bubble on the phone. Every agent stops in under a second.')),
    section('Devices OCADE Control may use', deviceList(c.state.devices.length && rows(...c.state.devices.map(d => toggle('cp-' + d.id, d.name, d.platform, !blocked.has(d.id), v => {
      const next = new Set(account_().settings().blocked)
      v ? next.delete(d.id) : next.add(d.id)
      account_().setSetting('blocked', [...next])
    }))), empty('No devices connected', 'Connect a computer or phone to control it.', button('Connect a device', c.pair, 'btn small primary')), () => { c.refresh(); return [] })))
}
function help(root) {
  root.append(rows(
    line('Documentation', 'Guides for every OCADE feature.', h('a', { className: 'btn small', href: '/docs/', target: '_blank', textContent: 'Open' })),
    line('Keyboard shortcuts', '', h('a', { className: 'btn small', href: '#/settings/shortcuts', textContent: 'View' })),
    line('Report a problem', 'Describe what happened and what you expected.', h('a', { className: 'btn small', href: 'https://github.com/CARCC-OCADE/OCADE-AGI/issues', target: '_blank', rel: 'noopener', textContent: 'Open an issue' })),
    line('Security issues', 'Report privately, never in a public issue.', h('a', { className: 'btn small', href: 'mailto:security@carcc.com', textContent: 'Email' }))))
}
async function about(root) {
  const version = line('Version', '\u00a0')
  version.querySelector('small').className = 'sk-text'
  root.append(rows(
    line('OCADE', 'A personal AI agent by CARCC: online and offline chat, and control of your computers and phones.'),
    version,
    line('Privacy notice', '', h('a', { className: 'btn small', href: '/privacy', target: '_blank', textContent: 'Read' })),
    line('Open-source licences', 'The offline engine is llama.cpp through wllama (MIT).')))
  const text = await fetch('/investor-assets/release.txt').then(r => (r.ok ? r.text() : '')).catch(() => '')
  version.replaceWith(line('Version', text ? text.slice(0, 12) : 'Unknown'))
}
