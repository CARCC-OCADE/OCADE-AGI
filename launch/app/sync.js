// Continue anywhere: when the person turns it on, chats are kept in their OCADE account too, so a chat or task started
// on the phone goes on at the computer. Off by default. Offline chats and temporary chats never leave this browser.
import { files } from './store.js'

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
const shared = c => !c.temporary && c.mode !== 'offline'

export function startSync(ctx) {
  const { sb, state } = ctx
  const known = new Map() // chat id -> the version both sides have
  let busy = false
  async function pull(store, account) {
    const { data, error } = await sb.from('ocade_app_chats').select('id,data,updated').order('updated', { ascending: false }).limit(300)
    if (error || store !== state.store) return false // another account signed in meanwhile
    const gone = data.filter(row => store.purged(row.id)).map(row => row.id)
    if (gone.length) await sb.from('ocade_app_chats').delete().in('id', gone)
    let changed = false
    for (const row of data) {
      if (gone.includes(row.id)) continue
      known.set(row.id, row.updated)
      const mine = store.get(row.id)
      if (mine && mine.updated >= row.updated) continue
      store.adopt(await unpack(account, { ...row.data, id: row.id, updated: row.updated }))
      changed = true
    }
    if (changed) document.dispatchEvent(new CustomEvent('ocade:synced'))
    return true
  }
  async function push(store) {
    const due = store.all().filter(c => shared(c) && c.messages.length && known.get(c.id) !== c.updated).slice(0, 20)
    if (!due.length) return
    const rows = await Promise.all(due.map(async ({ id, updated, ...data }) => ({ id, updated, data: await withFiles(data) })))
    if (store !== state.store) return
    const { error } = await sb.from('ocade_app_chats').upsert(rows)
    if (!error) for (const c of due) known.set(c.id, c.updated)
  }
  return async function sync() {
    if (!syncOn(ctx) || busy || !state.session || !navigator.onLine) return
    busy = true
    const { store } = state
    try { if (await pull(store, state.account.id)) await push(store) } finally { busy = false }
  }
}
/** Turning it off also deletes the copies in the account. */
export async function setSync(ctx, on) {
  if (on) return void localStorage.setItem(KEY, ctx.state.session.user.id)
  const { error } = await ctx.sb.from('ocade_app_chats').delete().eq('user_id', ctx.state.session.user.id)
  if (error) throw new Error('The copies in your account could not be deleted. Check your connection and try again.')
  localStorage.removeItem(KEY)
}
