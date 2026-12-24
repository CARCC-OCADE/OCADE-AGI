// What OCADE can do with PDFs, for the shared list (actions.js). It all happens on this device (pdf-tools.js).
import { describe } from './actions.js'
import { blobOf } from './actions-picture.js'
import { files } from './store.js'

export const pdfThing = f => ({ kind: 'pdf', name: f.name, ref: { in: 'files', id: f.id } })
const TASKS = { join: 'join.pdf', take_pages: 'pages.pdf', turn: 'turned.pdf' }

describe('pdf', 'PDF', [{
  name: 'make_pdf',
  title: 'Making the PDF',
  about: 'Makes a new PDF from PDFs and pictures that are there: "join" puts them behind each other in the order given, "take_pages" keeps only some pages of one PDF, "turn" turns pages by 90 degrees. The files that were given stay as they are. It cannot sign and cannot change the text of a PDF.',
  words: 'पीडीएफ pdf merge combine join split extract pages rotate',
  input: {
    task: { type: 'string', enum: Object.keys(TASKS) },
    files: { type: 'array', minItems: 1, maxItems: 20, thing: ['pdf', 'picture'], items: { type: 'string' }, description: 'In their order.' },
    pages: { type: 'string', description: 'For take_pages and turn, such as 1-3,5. Left out: all', maxLength: 200 },
    name: { type: 'string', description: 'Its name', maxLength: 80 }
  },
  needs: ['task', 'files'],
  gives: 'pdf',
  effect: 'makes',
  async run({ task, files: ids, pages = '', name }, job) {
    const tools = await job.pdf()
    const given = await Promise.all(ids.map(async id => { const t = job.things.get(id); const blob = await blobOf(t); return { ...t, type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) } }))
    if (task !== 'join' && given[0].kind !== 'pdf') throw new Error(`${task} needs a PDF.`)
    const only = async p => (p.kind === 'pdf' ? p.bytes : tools.imagesToPdf([p]))
    let bytes
    try {
      bytes = task === 'join' ? await tools.merge(await Promise.all(given.map(only))) : task === 'take_pages' ? await tools.extract(given[0].bytes, pages) : await tools.rotate(given[0].bytes, 90, pages)
    } catch (e) { throw new Error(e.message === 'no_pages' ? `There are no pages ${pages}.` : 'One of the files is damaged or has a password.') }
    const file = new File([bytes], (name || given[0].name.replace(/\.\w+$/, '') || 'PDF').replace(/[\\/:*?"<>|]/g, ' ').replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' })
    const f = await files.add(job.account, file, job.temporary ? 'temporary' : 'made')
    const { pages: count } = await tools.info(bytes)
    return { text: `Made “${f.name}”.`, thing: { ...pdfThing(f), note: `${count} page${count === 1 ? '' : 's'}` }, undo: { id: f.id } }
  },
  check: async ({ thing }) => ((await files.get(thing.ref.id))?.size > 0 ? true : 'The PDF is empty.'),
  undo: ({ id }) => files.remove(id)
}])
