// Ready boards for daily life. Their words are in the language of the app (English or Hindi; day names in any language).
import { sizeText, uid } from './board-core.js'
import { words as word } from './board-words.js'

const S = { note: { s: 18 }, shape: { s: 18, sw: 2, f: 'soft' }, section: { s: 18, c: 'grey' }, text: { s: 32, c: 'ink' } }
const put = (type, t, x, y, w, h, extra) => ({ id: uid(), type, ...S[type], t: word(t), x, y, w, h, ...extra })
const title = t => sizeText(put('text', t, 0, -64, 0, 0))
const note = (t, x, y, c = 'amber', w = 130, h = 90) => put('note', t, x, y, w, h, { c })
const link = (a, b, extra) => ({ id: uid(), type: 'link', k: 'curve', c: 'grey', sw: 2, ends: 'none', a: { id: a.id, x: 0, y: 0 }, b: { id: b.id, x: 0, y: 0 }, ...extra })
const W = 300, H = 250, GAP = 20
/** Sections side by side in rows of `n`; each is [title, colour, [notes]]. */
const grid = (n, list) => list.flatMap(([t, c, notes = []], i) => {
  const x = (i % n) * (W + GAP), y = Math.floor(i / n) * (H + GAP)
  return [put('section', t, x, y, W, H, { c }), ...notes.map((m, k) => note(m, x + 14 + (k % 2) * 142, y + 46 + Math.floor(k / 2) * 98, c === 'grey' ? 'amber' : c))]
})
/** `narrow` is true on a phone: the parts then stand in two columns. */
export const READY = {
  week: { name: 'Weekly plan', make: narrow => [title('My week'), ...grid(narrow ? 2 : 4, [['This week', 'blue', ['Most important', 'Call or write to']],
    ...Array.from({ length: 7 }, (_, i) => [new Date(2024, 0, i + 1).toLocaleDateString(document.documentElement.lang || 'en', { weekday: 'long' }), i > 4 ? 'green' : 'grey'])])] },
  decision: { name: 'Decision', make: () => {
    const q = put('shape', 'What should we do?', 190, 0, 240, 120, { k: 'diamond', c: 'violet', w: 260, h: 150, x: 180 }), end = put('shape', 'My choice and why', 180, 560, 260, 100, { k: 'round', c: 'blue' })
    const side = (t, x, c) => [put('section', t, x, 230, W, H, { c }), note('Good about it', x + 14, 276, 'green'), note('Not so good', x + 156, 276, 'red'), note('What it costs', x + 14, 374, 'amber')]
    const a = side('First choice', 0, 'grey'), b = side('Second choice', 320, 'grey')
    return [a[0], b[0], ...a.slice(1), ...b.slice(1), q, end, note('Decide by', 480, 565, 'ink'), link(q, a[0], { ends: 'end' }), link(q, b[0], { ends: 'end' }), link(a[0], end, { ends: 'end' }), link(b[0], end, { ends: 'end' })]
  } },
  trip: { name: 'Trip', make: narrow => {
    const list = grid(narrow ? 2 : 3, [['Before we go', 'blue', ['Book tickets', 'Find a place to stay', 'Check documents']], ['Pack', 'green', ['Clothes', 'Chargers', 'Medicine']], ['Money', 'violet', ['Budget']], ...[1, 2, 3].map(n => ['Day ' + n, 'grey', ['Morning', 'Evening']])])
    return [title('Our trip'), ...list.map(o => (/^Day \d$/.test(o.t) ? { ...o, t: o.t.replace('Day', word('Day')) } : o))]
  } },
  study: { name: 'Study map', make: () => {
    const mid = put('shape', 'Topic', 300, 200, 200, 120, { k: 'ellipse', c: 'blue', f: 'solid', s: 24 })
    const arm = (t, x, y, c, nx) => { const o = put('shape', t, x, y, 180, 70, { k: 'round', c }), n = note('Example', nx, y - 10, c); return [o, n, link(mid, o), link(o, n)] }
    return [put('section', 'Ask myself', 90, 480, 620, 160, { c: 'grey' }), mid, ...arm('Main idea', 40, 70, 'green', -160), ...arm('Hard part', 40, 380, 'red', -160), ...arm('How it links', 580, 70, 'violet', 830), ...arm('Where I use it', 580, 380, 'amber', 830),
      ...['What is it?', 'Why does it matter?', 'Can I explain it?'].map((t, i) => note(t, 110 + i * 200, 524, 'ink', 180, 96))]
  } }
}
