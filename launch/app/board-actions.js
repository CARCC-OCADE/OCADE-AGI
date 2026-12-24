// What OCADE's assistant may do with boards, as plain functions: each takes { ctx, office } and its inputs, and resolves to
// { result, undo }. `undo` takes the change back, or is null when nothing was changed. Nothing here sends, pays or asks a
// model; the caller shows the person what will happen first. An open board changes on screen, as one undo step.
import { bounds, uid, union } from './board-core.js'
import { blank, createBoard, listBoards, openBoard, removeBoard, saveBoard } from './board-io.js'
import { READY } from './board-ready.js'
import { KINDS, asText, draft, fileFrom, outline } from './board-turn.js'

const COLOR = ['ink', 'grey', 'blue', 'green', 'amber', 'red', 'violet']
const read = objects => ({ objects, map: new Map(objects.map(o => [o.id, o])) })

/** `openNow(id)` gives the board that is on screen, or null. */
export function boardActions(openNow) {
  const load = async (ctx, id) => {
    const now = openNow(id)
    if (now) return { name: now.name, ...read(now.S.objects), save: async (list, label) => { now.commit(label, list); await now.flush() } }
    const file = await openBoard(id, ctx.state.account.id)
    if (!file) throw new Error('This board is not on this device.')
    return { name: file.record.name, ...read(file.data.objects), save: list => saveBoard(id, { ...file.data, objects: list }) }
  }
  return {
    /** All boards: [{ id, name, changed }]. */
    list: async ({ ctx }) => ({ result: (await listBoards(ctx.state.account.id)).map(f => ({ id: f.id, name: f.name, changed: f.updated || f.added })), undo: null }),
    /** One board as text. */
    async read({ ctx }, { id }) {
      const b = await load(ctx, id)
      return { result: { name: b.name, text: asText(outline(b.objects, b.map, b.name)) }, undo: null }
    },
    /** A new board, empty or a ready one (`ready`: week, decision, trip or study). */
    async create({ ctx }, { name, ready }) {
      if (ready && !Object.hasOwn(READY, ready)) throw new Error('There is no such ready board.')
      const file = await createBoard(ctx.state.account.id, String(name || READY[ready]?.name || 'Board').slice(0, 120), { ...blank(), objects: ready ? READY[ready].make(innerWidth < 700) : [] })
      return { result: { id: file.id, name: file.name }, undo: () => removeBoard(file.id) }
    },
    /** Sticky notes below what is there. `notes`: [{ text, color }], `arrows`: [[from, to, label]] by place in `notes`. */
    async add({ ctx }, { id, notes, arrows = [] }) {
      if (!Array.isArray(notes) || !notes.length || notes.length > 100) throw new Error('Give 1 to 100 notes.')
      const b = await load(ctx, id), box = union(b.objects.map(o => bounds(o, b.map))) || { x: 0, y2: -40 }, n = Math.min(5, Math.ceil(Math.sqrt(notes.length)))
      const made = notes.map((x, i) => ({ id: uid(), type: 'note', c: COLOR.includes(x.color) ? x.color : 'amber', s: 18, t: String(x.text || '').slice(0, 2000), x: box.x + (i % n) * 230, y: box.y2 + 40 + Math.floor(i / n) * 220, w: 170, h: 170 }))
      const links = arrows.filter(([p, q]) => made[p] && made[q] && p !== q).map(([p, q, t]) => ({ id: uid(), type: 'link', k: 'curve', c: 'ink', sw: 2, ends: 'end', t: String(t || '').slice(0, 200), a: { id: made[p].id, x: 0, y: 0 }, b: { id: made[q].id, x: 0, y: 0 } }))
      const mine = new Set([...made, ...links].map(o => o.id))
      await b.save([...b.objects, ...made, ...links], 'Add')
      return { result: { notes: made.length, arrows: links.length }, undo: async () => {
        const later = await load(ctx, id)
        await later.save(later.objects.filter(o => !mine.has(o.id) && !(o.type === 'link' && (mine.has(o.a.id) || mine.has(o.b.id)))), 'Delete')
      } }
    },
    /** A document, slides or task list from a board (`kind`: doc, deck, tasks), or the text of a Control task (control), which
     * is only returned. `text` replaces the draft made here, for example with one the person has accepted. */
    async turn({ ctx, office }, { id, kind, text }) {
      if (!Object.hasOwn(KINDS, kind)) throw new Error('Choose doc, deck, tasks or control.')
      const b = await load(ctx, id), md = text || draft(kind, outline(b.objects, b.map, b.name))
      if (kind === 'control') return { result: { text: md }, undo: null }
      const file = fileFrom(ctx, office, kind, md, b.name)
      await office.store.put(file)
      return { result: { id: file.id, name: file.name, open: '#/business?open=' + file.id }, undo: () => office.store.remove(file.id) }
    }
  }
}
