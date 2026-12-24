// When nothing fits, OCADE writes a small program: one web page that runs in the closed canvas (canvas.js), without
// network, storage or the person's account.
import { describe } from './actions.js'
import { files } from './store.js'

export const toolThing = f => ({ kind: 'tool', name: f.name.replace(/\.html$/, ''), ref: { in: 'files', id: f.id } })

describe('tool', 'Small programs', [{
  name: 'make_tool',
  title: 'Writing the program',
  about: 'Makes one small web page that works by itself: a calculator, game, timer, converter, web page or interactive explanation. Give the whole page as one HTML document with its CSS and JavaScript inside. It has no internet and no storage, so nothing may be loaded from outside. Also use it when no other action can do what is wished.',
  words: 'code app website page program calculator game timer converter tool html script',
  input: { name: { type: 'string', description: 'Its name', maxLength: 60 }, html: { type: 'string', description: 'The whole HTML document' } },
  needs: ['name', 'html'],
  gives: 'tool',
  effect: 'makes',
  async run({ name, html }, job) {
    if (!/<\w+[\s>]/.test(html)) throw new Error('html must be a whole HTML document.')
    const f = await files.add(job.account, new File([html], name.replace(/[\\/:*?"<>|]/g, ' ').trim() + '.html', { type: 'text/html' }), job.temporary ? 'temporary' : 'made')
    return { text: `Made “${name}”.`, thing: toolThing(f), undo: { id: f.id } }
  },
  check: async ({ thing }) => ((await files.get(thing.ref.id))?.size > 0 ? true : 'The page is empty.'),
  undo: ({ id }) => files.remove(id)
}])
