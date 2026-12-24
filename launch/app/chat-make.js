// Making things from the chat: a wish with "+", a command (/image, /doc …) or plain words becomes a finished picture,
// document, spreadsheet, set of slides or small program in the answer. The next sentence changes that same thing.
import { action, actions, pick } from './actions.js'
import './actions-app.js'
import './actions-draw.js'
import './actions-pdf.js'
import './actions-tool.js'
import { boxThing, officeKind, officeThing, readOffice } from './actions-office.js'
import { fileThing } from './actions-files.js'
import { shrink } from './actions-picture.js'
import { base64, inspect } from './intake.js'
import { load } from './saved.js'
import { files } from './store.js'
import { final, work } from './work.js'

/** What the person can choose in "+": the action that makes it, its name and the hint in the message box. */
export const MAKES = {
  picture: { title: 'Picture', icon: 'image', ask: 'Describe the picture', action: 'make_picture' },
  video: { title: 'Video', icon: 'play', ask: 'What should the video show?', action: 'make_video' },
  doc: { title: 'Document', icon: 'file', ask: 'What should the document say?', action: 'make_doc' },
  sheet: { title: 'Spreadsheet', icon: 'grid', ask: 'What should the spreadsheet hold?', action: 'make_sheet' },
  deck: { title: 'Slides', icon: 'monitor', ask: 'What are the slides about?', action: 'make_deck' },
  tool: { title: 'Code', icon: 'code', ask: 'Describe the app or page', action: 'make_tool' }
}
const CHANGE = { video: 'change_video', doc: 'change_doc', sheet: 'change_sheet', deck: 'change_deck' }
const VERB = /(?<!\p{L})(make|create|build|draw|design|generate|paint|sketch|write|prepare|draft|turn|convert|compose|code|animate|merge|join|combine|split|extract|rotate)(?!\p{L})|बना\p{M}*|लिख\p{M}*|तैयार/giu

// Drawn from code these come out exact, sharp and with the right words in them; a picture model only paints something like them.
const DRAWN = /(?<!\p{L})(charts?|graphs?|diagrams?|flow ?charts?|timelines?|infographics?|posters?|banners?|flyers?|invitations?|logos?|icons?|badges?|certificates?|cards?|patterns?)(?!\p{L})|चार्ट|पोस्टर|लोगो|आरेख/iu
const changes = t => (t.kind === 'picture' ? [t.drawn ? 'change_drawing' : 'change_picture'] : CHANGE[t.kind] ? [CHANGE[t.kind]] : [])

const lastUser = conv => conv.messages.findLast(m => m.role === 'user')
/** The things of the chat, newest first; what the person brought along with this message comes before all. */
const madeIn = (conv, before) => [...(before.with || []), ...conv.messages.slice(0, conv.messages.indexOf(before)).reverse().flatMap(m => [...(m.made || []), ...(m.with || [])])]

/** What this chat's newest message asks for: { offer: names, must }, or null for an ordinary answer. Costs nothing: no model is asked. */
export function wanted(conv) {
  const m = lastUser(conv)
  if (!m) return null
  const pictures = m.files?.some(f => f.kind === 'image')
  const wish = m.text || ''
  // Which way a picture is made is OCADE's choice, never a question to the person.
  if (m.make === 'picture') return { offer: [...(DRAWN.test(wish) ? ['draw_picture'] : ['make_picture']), ...(pictures ? ['change_picture'] : [])], must: true }
  if (m.make) return { offer: [MAKES[m.make].action], must: true }
  const [open] = madeIn(conv, m)
  const offer = open ? changes(open) : []
  if (new RegExp(VERB).test(wish)) offer.push(...pick(wish.replace(VERB, ' '), { from: actions().filter(a => (a.name.startsWith('make_') && (a.name !== 'make_pdf' || m.files?.some(f => ['pdf', 'image'].includes(f.kind)))) || a.name === 'draw_picture'), most: 4 }).map(a => a.name))
  if (/(?<!\p{L})(find|look|search|open|show|use|from|with)(?!\p{L}).*(?<!\p{L})my(?!\p{L}).*(?<!\p{L})(files?|documents?|spreadsheets?|sheets?|slides|pictures?|photos?|videos?|reports?|letters?|budgets?|invoices?)(?!\p{L})/iu.test(wish)) offer.push('find_files')
  if (/(?<!\p{L})remember(?!\p{L})(?!.*\?)|याद रख/iu.test(wish)) offer.push('remember_this')
  // An attached Word, Excel or PowerPoint file is changed as a copy; only what is asked for changes.
  if (/(?<!\p{L})(change|edit|update|add|remove|delete|replace|translate|shorten|correct|fix|rewrite|sort|rename|fill|insert)(?!\p{L})|बदल|जोड़|हटा|सुधार/iu.test(wish)) for (const f of m.files || []) if (officeKind(f.name)) offer.push(CHANGE[officeKind(f.name)])
  if (pictures && /(?<!\p{L})(change|edit|remove|replace|add|crop|bright|dark|colou?r|background)/iu.test(wish)) offer.push('change_picture')
  return offer.length ? { offer: [...new Set(offer)], must: false } : null
}

/** Everything the actions can use: f1… came with this message, `open` was made last, e1… are earlier things. */
async function thingsFor(conv, m, job) {
  const things = new Map()
  const given = []
  for (const [i, f] of (m.files || []).entries()) {
    const record = await files.get(f.id)
    if (!record) throw final(`${f.name} is not on this device any more. Add it again.`)
    const file = new File([record.blob], f.name, { type: f.type })
    if (f.kind === 'stored') throw final(`${f.name} cannot be read here: it is damaged, or a kind of file OCADE keeps closed. Add it in another form.`)
    given.push({ file, kind: f.kind })
    things.set('f' + (i + 1), await boxThing({ file, kind: f.kind, text: f.kind === 'text' ? (await inspect(file)).text : '' }, job)
      .catch(e => { throw final(`${f.name} could not be opened: ${e.message}. Save it again and add the new copy.`) }))
  }
  const seen = new Set()
  let n = 0
  for (const t of madeIn(conv, m)) {
    if (seen.has(t.ref.id) || n > 4) continue
    seen.add(t.ref.id)
    const now = await load(t)
    if (!now) continue
    things.set(n ? 'e' + n : 'open', t.ref.in === 'office' ? { ...officeThing(now), stamp: now.updated } : t.kind === 'tool' ? { ...t, text: await now.blob.text() }
      : t.ref.in === 'studio' ? t : now.scene ? { ...fileThing(now), code: true, text: 'Its code:\n' + now.scene.code } : fileThing(now))
    n++
  }
  await readOffice(things, job)
  return { things, given }
}

/** Fulfils the newest message of `conv` and writes the outcome into the answer `m`. */
export async function make(ctx, conv, m, want, signal, step) {
  const user = lastUser(conv)
  const wish = user.text || 'Make what fits the attached file best.'
  const job = { api: ctx.call, markdown: ctx.markdown, maker: ctx.maker, pdf: ctx.pdf, account: ctx.state.account.id, temporary: Boolean(conv.temporary), model: ctx.prefs().model, signal, wish, step, memory: memoryOf(ctx),
    allow: a => ctx.ask({ title: a.title + '?', text: a.forever || '', ok: 'Continue' }) }
  step('Reading…', undefined, user.make)
  const { things, given } = await thingsFor(conv, user, job)
  // A picture that was asked for by name needs no plan: its words are the wish.
  const direct = want.must && want.offer.length === 1 && want.offer[0] === 'make_picture'
  const done = direct ? await alone(action('make_picture'), { prompt: wish.slice(0, 2000) }, { ...job, things })
    : await work({ wish, offer: want.offer.map(action), things, must: want.must, read: list => { delete job.data; return readOffice(list, job) },
      files: await Promise.all(given.filter(g => g.kind === 'pdf' || g.kind === 'image').map(async g => {
        const blob = g.kind === 'image' ? await shrink(g.file) : g.file
        return { name: g.file.name, type: blob.type || 'application/pdf', data: await base64(blob) }
      })),
      history: conv.messages.slice(0, conv.messages.indexOf(user)).filter(x => x.text).map(x => ({ role: x.role, text: x.text })),
      about: things.has('open') ? '`open` is what you made last in this chat. The person means it unless they say otherwise: change it instead of making it again.' : '' }, job)
  m.text = done.say || (done.made.length ? 'Here it is.' : 'Done.')
  if (done.made.length) m.made = [...new Map(done.made.map(t => [t.ref.id, { kind: t.kind, name: t.name, ref: t.ref, ...(t.note ? { note: t.note } : {}), ...(t.drawn ? { drawn: true } : {}) }])).values()]
  if (done.did.length) m.did = done.did.map(d => ({ name: d.action.name, undo: d.undo }))
  const notes = [...(done.notes || []), job.key === 'own' && 'Made with your own API key.'].filter(Boolean)
  if (notes.length) m.notes = notes
}
async function alone(a, input, job) {
  job.step(a.title + '…', undefined, a.gives)
  const result = await a.run(input, job)
  const good = await a.check(result, job)
  if (good === true) return { say: '', made: [result.thing], did: [{ action: a, undo: result.undo }] }
  await a.undo(result.undo, job)
  throw final(good)
}

const memoryOf = ctx => ({ get: () => ctx.state.store.memory(), set: patch => ctx.state.store.setMemory(patch) })
/** Takes back what an answer did, newest first. It works after a reload too. */
export async function takeBack(ctx, m) {
  for (const d of [...(m.did || [])].reverse()) await action(d.name)?.undo?.(d.undo, { memory: memoryOf(ctx) })
  // What was only changed is still there, as it was before.
  const left = []
  for (const t of m.made || []) if (await load(t)) left.push(t)
  m.made = left
  delete m.did
}
