// What OCADE can do with the person's files on this device, for the shared list (actions.js).
import { describe } from './actions.js'
import { files } from './store.js'
import { store as office } from './office-home.js'
import { officeThing } from './actions-office.js'
import { pictureThing } from './actions-studio.js'

const kind = f => (f.type.startsWith('image/') ? 'picture' : f.type.startsWith('video/') ? 'video' : f.type === 'application/pdf' ? 'pdf' : /^text\/|json|csv/.test(f.type) ? 'text' : 'file')
/** A file in the person's files as a thing of its real kind. */
export const fileThing = f => (kind(f) === 'picture' ? pictureThing(f) : { kind: kind(f), name: f.name, ref: { in: 'files', id: f.id }, open: '#/files', openLabel: 'Show in Files' })

describe('files', 'Files', [{
  name: 'find_files',
  title: 'Look through your files',
  about: 'Finds files on this device by words in their names: attachments, pictures, and the documents, spreadsheets and slides in Office. Gives their ids, to use in other actions. Leave the words out to see the newest.',
  words: 'search open my old last yesterday document list which',
  input: { words: { type: 'string', description: 'Words from the name', maxLength: 200 } },
  gives: 'answer',
  effect: 'reads',
  async run({ words = '' }, job) {
    const want = words.toLowerCase().split(/\s+/).filter(Boolean)
    const every = [...(await files.list(job.account)).map(f => ({ at: f.added, thing: fileThing(f) })), ...(await office.all()).map(f => ({ at: f.updated, thing: officeThing(f) }))]
    const found = every.filter(x => want.every(w => x.thing.name.toLowerCase().includes(w))).sort((a, b) => b.at - a.at).slice(0, 12)
    return { text: found.length ? `Found ${found.length}.` : words ? `No file name contains “${words}”.` : 'There are no files on this device yet.', things: found.map(x => x.thing) }
  }
}])
