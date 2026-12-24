// Everything the app keeps lives in this browser, under the account it belongs to: conversations
// (online, offline and OCADE Control kept apart), projects, memory and per-account settings in
// localStorage; file bytes in IndexedDB. Nothing here talks to the network.
export const MODES = ['online', 'offline', 'control']
const TRASH_DAYS = 30
const uid = () => crypto.randomUUID()
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
/** Writes, and on a full quota says so instead of losing the write silently. */
const write = (key, value) => writeText(key, JSON.stringify(value))
const writeText = (key, text) => {
  try {
    localStorage.setItem(key, text)
    return true
  } catch {
    dispatchEvent(new CustomEvent('ocade:quota'))
    return false
  }
}

// ---------- device preferences (shared by every account in this browser) ----------
export const PREF_DEFAULTS = {
  theme: 'system', accent: '#2c67c5', fontSize: 'm', density: 'comfortable', reduceMotion: 'system', caret: 'blue', glass: 'off',
  contrast: false, underlineLinks: false, enterSends: true, sidebar: true, notify: false, model: 'ocade'
}
export const prefs = () => {
  const saved = read('ocade.prefs', {})
  if (!saved.accentChosen) delete saved.accent // only a colour the person picked outlives a new default
  return { ...PREF_DEFAULTS, ...saved }
}
export const setPref = (key, value) => write('ocade.prefs', { ...prefs(), [key]: value, ...(key === 'accent' ? { accentChosen: true } : {}) })

/** The version of a chat. A new name, a pin, the archive and the bin are changes too, but do not move it up the list. */
export const version = c => Math.max(c.updated, c.changed || 0)

/** One chat changed in two tabs: a field changed only there is taken; messages added on both sides are all kept. The
 * objects stay the same ones, because an answer being written holds on to them. */
function merge(mine, theirs, was) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const keep = same(mine.messages, was.messages)
  const own = new Map(mine.messages.map(m => [m.id, m]))
  const before = new Set((was.messages || []).map(m => m.id))
  const messages = keep
    ? theirs.messages.map(m => Object.assign(own.get(m.id) || {}, m))
    : [...mine.messages, ...theirs.messages.filter(m => !own.has(m.id) && !before.has(m.id))]
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) if (key !== 'messages' && same(mine[key], was[key])) mine[key] = theirs[key]
  mine.updated = Math.max(mine.updated, theirs.updated)
  mine.messages = messages
}

// ---------- one account's data ----------
export function accountStore(accountId) {
  const k = name => `ocade.v2.${accountId}.${name}`
  // Several tabs share one saved list. `shared` is that list as this tab last saw it, one JSON text per chat; what differs
  // from it on either side is a change, so a save takes the other tabs' changes in instead of writing over them.
  const KEY = k('convos')
  let raw = localStorage.getItem(KEY)
  let convos = read(KEY, [])
  let shared = new Map(convos.map(c => [c.id, JSON.stringify(c)]))
  /** Takes in what other tabs saved since. Returns the ids of the chats that changed here. */
  function pull() {
    const now = localStorage.getItem(KEY)
    const changed = new Set()
    if (now === raw) return changed
    let theirs
    try { theirs = JSON.parse(now) || [] } catch { return changed }
    const next = new Map(theirs.map(c => [c.id, JSON.stringify(c)]))
    const mine = new Map(convos.map(c => [c.id, c]))
    for (const c of theirs) {
      const was = shared.get(c.id)
      if (was === next.get(c.id) || (was && !mine.has(c.id))) continue // unchanged there, or removed here
      if (mine.has(c.id)) merge(mine.get(c.id), c, was ? JSON.parse(was) : {})
      else convos.unshift(c)
      changed.add(c.id)
    }
    convos = convos.filter(c => {
      const gone = shared.has(c.id) && !next.has(c.id)
      if (gone) changed.add(c.id)
      return !gone
    })
    raw = now
    shared = next
    return changed
  }
  function save() {
    pull()
    // Temporary chats live only in this tab: never written, never listed.
    const next = new Map(convos.filter(c => !c.temporary).map(c => [c.id, JSON.stringify(c)]))
    const text = `[${[...next.values()].join(',')}]`
    try {
      localStorage.setItem(KEY, text)
    } catch {
      dispatchEvent(new CustomEvent('ocade:quota'))
      return false
    }
    raw = text
    shared = next
    return true
  }
  // Remove what has sat in Recently deleted longer than the trash keeps it.
  const cutoff = Date.now() - TRASH_DAYS * 864e5
  if (convos.some(c => c.deletedAt && c.deletedAt < cutoff)) {
    write(k('purged'), [...read(k('purged'), []), ...convos.filter(c => c.deletedAt && c.deletedAt < cutoff).map(c => c.id)].slice(-1000))
    convos = convos.filter(c => !(c.deletedAt && c.deletedAt < cutoff))
    save()
  }
  // The earlier app kept one offline transcript per account: bring it in once as a conversation.
  const legacy = read('ocade.offline.chat.' + accountId, null)
  if (Array.isArray(legacy) && legacy.length) {
    const now = Date.now()
    convos.unshift({
      id: uid(), mode: 'offline', title: autoTitle(legacy.find(m => m.role === 'user')?.text || 'Offline chat'), titleAuto: true,
      created: now, updated: now, messages: legacy.map(m => ({ id: uid(), role: m.role, text: m.text, at: now }))
    })
    save()
    localStorage.removeItem('ocade.offline.chat.' + accountId)
  }
  const api = {
    id: accountId,
    all: () => convos,
    get: id => convos.find(c => c.id === id),
    list(mode, { archived = false, deleted = false } = {}) {
      return convos
        .filter(c => !c.temporary && (!mode || c.mode === mode) && Boolean(c.deletedAt) === deleted && (deleted || Boolean(c.archived) === archived))
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated)
    },
    create(mode, extra = {}) {
      const now = Date.now()
      const c = { id: uid(), mode, title: 'New chat', titleAuto: true, created: now, updated: now, messages: [], ...extra }
      convos.unshift(c)
      save()
      return c
    },
    update(id, patch) {
      const c = api.get(id)
      if (!c) return
      Object.assign(c, patch)
      if (!('updated' in patch) && !['pinned', 'archived', 'folder', 'deletedAt', 'title'].some(p => p in patch)) c.updated = Date.now()
      if (!('folder' in patch)) c.changed = Date.now() // projects are this browser's own
      save()
      return c
    },
    /** A chat that arrived from another device replaces the older copy here. */
    adopt(c) {
      const old = api.get(c.id)
      if (!old) convos.unshift(c)
      else { // the same object: the chat on screen holds on to it
        for (const key of Object.keys(old)) delete old[key]
        Object.assign(old, c)
      }
      save()
    },
    /** A chat that was written in here and on another device: the messages of both stay. `before` are the ids both sides
     * had: what one side removed since then stays removed. The chat stays the same object, for an answer being written. */
    join(theirs, before = []) {
      const c = api.get(theirs.id)
      const had = new Set(before), here = new Set(c.messages.map(m => m.id)), there = new Set(theirs.messages.map(m => m.id))
      const { messages, updated, ...rest } = theirs
      if (version(theirs) > version(c)) Object.assign(c, rest)
      const added = messages.filter(m => !here.has(m.id) && !had.has(m.id))
      c.messages = [...c.messages.filter(m => there.has(m.id) || !had.has(m.id)), ...added]
      if (added.length) c.messages.sort((a, b) => a.at - b.at)
      c.updated = Math.max(Date.now(), version(theirs) + 1, version(c) + 1) // a new version, for every device
      save()
    },
    /** Another tab saved its chats. */
    pull,
    touch: id => api.update(id, { updated: Date.now() }),
    save,
    remove: id => api.update(id, { deletedAt: Date.now() }),
    restore: id => api.update(id, { deletedAt: null }),
    /** Chats removed for good: a copy in the account must go too, not come back. */
    purged: id => read(k('purged'), []).includes(id),
    purge(id) {
      api.purgeAll(c => c.id === id)
    },
    purgeAll(filter = () => true) {
      write(k('purged'), [...read(k('purged'), []), ...convos.filter(filter).map(c => c.id)].slice(-1000))
      convos = convos.filter(c => !filter(c))
      save()
    },
    /** A new conversation with the messages up to and including `messageId`. */
    branch(id, messageId) {
      const src = api.get(id)
      const at = src.messages.findIndex(m => m.id === messageId)
      const messages = structuredClone(src.messages.slice(0, at + 1)).map(m => ({ ...m, id: uid(), taskId: undefined }))
      return api.create(src.mode, { title: src.title + ' (branch)', titleAuto: false, folder: src.folder, messages, branchOf: id, ...(src.temporary ? { temporary: true } : {}) })
    },
    // Projects group conversations from any mode.
    folders: () => read(k('folders'), []),
    addFolder(name) {
      const f = { id: uid(), name: name.slice(0, 60) }
      write(k('folders'), [...api.folders(), f])
      return f
    },
    renameFolder: (id, name) => write(k('folders'), api.folders().map(f => (f.id === id ? { ...f, name: name.slice(0, 60) } : f))),
    removeFolder(id) {
      write(k('folders'), api.folders().filter(f => f.id !== id))
      for (const c of convos) if (c.folder === id) c.folder = null
      save()
    },
    // Memory and per-account preferences.
    memory: () => ({ enabled: true, online: true, offline: true, items: [], ...read(k('memory'), {}) }),
    setMemory: patch => write(k('memory'), { ...api.memory(), ...patch }),
    settings: () => ({ name: '', instructionsOn: true, about: '', style: '', tone: 'default', personality: 'default', replyLanguage: 'auto', keepOnline: true,
      confirmPhone: true, blocked: [], autoTitle: true, defaultMode: 'online', ...read(k('settings'), {}) }),
    setSetting: (key, value) => write(k('settings'), { ...api.settings(), [key]: value }),
    draft: key => localStorage.getItem(k('draft.' + key)) || '',
    setDraft: (key, text) => (text ? writeText(k('draft.' + key), text.slice(0, 20000)) : localStorage.removeItem(k('draft.' + key))),
    /** Removes everything this account keeps in this browser. */
    wipe() {
      for (const key of Object.keys(localStorage)) if (key.startsWith(`ocade.v2.${accountId}.`)) localStorage.removeItem(key)
      convos = []
      return files.clear(accountId)
    }
  }
  return api
}

/** The letter in a person's round picture. It may be an emoji, which is more than one unit of a string. */
export const initial = name => [...String(name || '').trim()][0]?.toUpperCase() || '?'

/** First words of the first message, so lists stay scannable without a model call. */
export function autoTitle(text) {
  const clean = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>[\]()]/g, '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'New chat'
  const words = clean.split(' ').slice(0, 7).join(' ')
  return (words.length > 48 ? words.slice(0, 47) + '…' : words).replace(/^./, c => c.toUpperCase())
}

// ---------- what belongs to the person but to no account: documents, pictures, code, study notes, form details, recipes ----------
// Kept after a sign-out: how this browser is set up. Everything else named ocade.* goes, so a new store is private by default.
const SETUP = /^ocade\.(v2\.|i18n\.|offline\.|toured\.|(accounts|view|intro|filesLayout)$)/
/** Removes that work from this browser, whoever made it. */
export async function wipeWork() {
  for (const key of Object.keys(localStorage)) if (key.startsWith('ocade.') && !SETUP.test(key)) localStorage.removeItem(key)
  await Promise.all(['ocade-office', 'ocade-studio', 'ocade-madee', 'ocade-board'].map(name => new Promise((resolve, reject) => {
    const open = indexedDB.open(name)
    open.onupgradeneeded = () => open.transaction.abort() // there was none: leave none behind
    open.onerror = e => { e.preventDefault(); resolve() }
    open.onsuccess = () => {
      const db = open.result
      const stores = [...db.objectStoreNames]
      if (!stores.length) { db.close(); return resolve() }
      const t = db.transaction(stores, 'readwrite')
      for (const s of stores) t.objectStore(s).clear()
      t.oncomplete = () => { db.close(); resolve() }
      t.onerror = t.onabort = () => { db.close(); reject(t.error) }
    }
  })))
}

// ---------- files: bytes in IndexedDB, keyed per account ----------
let dbPromise
const db = () =>
  (dbPromise ||= new Promise((resolve, reject) => {
    const open = indexedDB.open('ocade-files', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' }).createIndex('account', 'account')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  }))
const tx = async (mode, fn) => {
  const store = (await db()).transaction('files', mode).objectStore('files')
  return new Promise((resolve, reject) => {
    const req = fn(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
/** Safari's private windows refuse to store a file as it is, but take its bytes. */
async function keep(record) {
  try {
    await tx('readwrite', s => s.put(record))
  } catch {
    const { blob, ...rest } = record
    const bytes = await blob.arrayBuffer()
    await tx('readwrite', s => s.put({ ...rest, bytes }))
  }
}
const whole = r => {
  if (!r?.bytes) return r
  const { bytes, ...rest } = r
  return { ...rest, blob: new File([bytes], r.name, { type: r.type }) }
}
const held = new Map() // files of temporary chats: in this tab's memory only
export const files = {
  async add(account, file, source = 'upload') {
    const record = { id: uid(), account, name: file.name || 'file', type: file.type || 'application/octet-stream', size: file.size,
      added: Date.now(), source, favorite: false, folder: '', blob: file }
    if (source === 'temporary') held.set(record.id, record)
    else await keep(record)
    return record
  },
  /** A file that came along with a synced chat, under the id its message names. */
  async receive(account, { id, name, type, size }, blob) {
    if (!(await files.get(id))) await keep({ id, account, name, type, size, added: Date.now(), source: 'chat', favorite: false, folder: '', blob })
  },
  list: async account => (await tx('readonly', s => s.index('account').getAll(account))).map(whole),
  get: async id => held.get(id) || whole(await tx('readonly', s => s.get(id))),
  async update(id, patch) {
    const record = await files.get(id)
    if (record) await keep({ ...record, ...patch })
  },
  remove: id => tx('readwrite', s => s.delete(id)),
  async clear(account) {
    for (const f of await files.list(account)) await files.remove(f.id)
  }
}
