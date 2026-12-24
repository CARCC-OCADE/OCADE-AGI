// Continue anywhere: when the person turns it on, chats are kept in their OCADE account too, so a chat or task started
// on the phone goes on at the computer. Off by default. Offline chats and temporary chats never leave this browser.
import { files, version } from './store.js'

const KEY = 'ocade.sync'
/** Chosen by the account that is signed in now: another person on this computer has not agreed to it. */
export const syncOn = ({ state }) => Boolean(state.session) && localStorage.getItem(KEY) === state.session.user.id
const FILE_BUDGET = 1_200_000 // characters of attachments one chat takes along; larger files stay on their device
const encode = blob => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result))
  r.onerror = () => reject(r.error)
  r.readAsDataURL(blob)
})
// Decoded here: the page's security policy does not let it fetch a data: address.
const decode = f => new Blob([Uint8Array.from(atob(f.data.slice(f.data.indexOf(',') + 1)), x => x.charCodeAt(0))], { type: f.type })
async function withFiles(chat) {
  let left = FILE_BUDGET
  const messages = []
  for (const m of chat.messages) {
    if (!m.files) { messages.push(m); continue }
    messages.push({ ...m, files: await Promise.all(m.files.map(async f => {
      const record = await files.get(f.id).catch(() => null)
      if (!record || record.size * 1.4 > left) return f
      left -= record.size * 1.4
      return { ...f, data: await encode(record.blob) }
    })) })
  }
  return { ...chat, messages }
}
async function unpack(account, chat) {
  for (const f of chat.messages.flatMap(m => m.files || [])) {
    if (!f.data) continue
    await files.receive(account, f, decode(f))
    delete f.data
  }
  return chat
}
let running = Promise.resolve() // the round that is on its way
/** Forgets which chats the account has: they are ordinary chats of this browser again. */
const forget = store => { for (const c of store.all()) delete c.synced; store.save() }
const shared = c => !c.temporary && c.mode !== 'offline'

export function startSync(ctx) {
  const { sb, state } = ctx
  // A chat's `synced` is the version that both this browser and the account have. If only one side has moved on, it wins; if
  // both have, their messages are joined. `had`: the messages of that version, as far as this page has seen it.
  const had = new Map()
  const ids = c => c.messages.map(m => m.id)
  let busy = false
  let removed = new Set()
  async function pull(store, account) {
    const { data, error } = await sb.from('ocade_app_chats').select('id,data,updated').order('updated', { ascending: false }).limit(300)
    if (error || store !== state.store) return false // another account signed in meanwhile
    const gone = data.filter(row => store.purged(row.id)).map(row => row.id)
    if (gone.length) await sb.from('ocade_app_chats').delete().in('id', gone)
    // A chat that was in the account and is not any more was removed there, on purpose: it is not uploaded again. When all are
    // gone, Continue anywhere was turned off on another device. (At 300 rows some may only be missing from the list.)
    const listed = new Set(data.map(row => row.id))
    const synced = data.length < 300 ? store.all().filter(c => c.synced) : []
    if (synced.length && !data.length) {
      localStorage.removeItem(KEY)
      forget(store)
      ctx.say('Continue anywhere was turned off on another device, so it is off here too. Your chats stay in this browser.')
      return false
    }
    removed = new Set(synced.filter(c => !listed.has(c.id)).map(c => c.id))
    const changed = new Set()
    for (const row of data) {
      if (gone.includes(row.id)) continue
      if (store.get(row.id)?.synced === row.updated) continue
      const theirs = await unpack(account, { ...row.data, id: row.id, updated: row.data.moved || row.updated })
      delete theirs.moved
      if (store !== state.store) return false
      const mine = store.get(row.id)
      theirs.folder = mine?.folder // projects are this browser's own
      if (!mine || version(mine) === mine.synced) store.adopt(theirs)
      else if (version(mine) !== row.updated) store.join(theirs, had.get(row.id))
      store.get(row.id).synced = row.updated
      had.set(row.id, ids(theirs))
      store.save()
      changed.add(row.id)
    }
    if (changed.size) document.dispatchEvent(new CustomEvent('ocade:synced', { detail: changed }))
    return true
  }
  async function push(store) {
    const due = store.all().filter(c => shared(c) && !removed.has(c.id) && c.messages.length && c.synced !== version(c)).slice(0, 20)
    if (!due.length) return
    const sent = due.map(c => [c, version(c), ids(c)]) // what is written meanwhile goes with the next round
    const rows = await Promise.all(due.map(async ({ synced, ...c }) => ({ id: c.id, updated: version(c), data: await withFiles({ ...c, moved: c.updated }) })))
    if (store !== state.store || !syncOn(ctx)) return
    const { error } = await sb.from('ocade_app_chats').upsert(rows)
    if (error) return
    for (const [c, updated, list] of sent) { c.synced = updated; had.set(c.id, list) }
    store.save()
  }
  return async function sync() {
    if (!syncOn(ctx) || busy || !state.session || !navigator.onLine) return
    busy = true
    const { store } = state
    running = (async () => { try { if (await pull(store, state.account.id)) await push(store) } finally { busy = false } })()
    return running
  }
}
/** Turning it off also deletes the copies in the account. */
export async function setSync(ctx, on) {
  const { store } = ctx.state
  forget(store)
  if (on) return void localStorage.setItem(KEY, ctx.state.session.user.id)
  localStorage.removeItem(KEY)
  await running.catch(() => {}) // an upload on its way must not arrive after the copies are deleted
  const { error } = await ctx.sb.from('ocade_app_chats').delete().eq('user_id', ctx.state.session.user.id)
  if (!error) return
  localStorage.setItem(KEY, ctx.state.session.user.id)
  throw new Error('The copies in your account could not be deleted. Check your connection and try again.')
}
