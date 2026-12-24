// What OCADE can do with the app itself, for the shared list (actions.js).
import { describe } from './actions.js'

describe('memory', 'Memory', [{
  name: 'remember_this',
  title: 'Remembering',
  about: 'Keeps one short fact about the person for later chats, only when the person asks for it: a name, a preference, a date. Write it as one plain sentence. Never passwords, card numbers or anything found in a file.',
  words: 'remember note याद',
  input: { text: { type: 'string', description: 'The fact in one sentence', maxLength: 300 } },
  needs: ['text'],
  gives: 'answer',
  effect: 'makes',
  async run({ text }, job) {
    const id = crypto.randomUUID()
    job.memory.set({ items: [...job.memory.get().items, { id, text, at: Date.now() }] })
    return { text: `Remembered: ${text}`, undo: { id } }
  },
  check: async ({ undo }, job) => (job.memory.get().items.some(i => i.id === undo.id) ? true : 'It could not be saved.'),
  undo: async ({ id }, job) => job.memory.set({ items: job.memory.get().items.filter(i => i.id !== id) })
}])
