// What OCADE can do, in one list. Each section describes its own actions once, next to its own code, and hands them
// to describe(). The chat, the message box in a section and the tests all read this list, so an action works the same
// wherever it is asked for. This file holds the shape and the checks; it draws nothing and calls no model.
//
//   describe('office', 'Office', [{
//     name: 'make_sheet',                      verb and object; one name in the whole app
//     title: 'Make a spreadsheet',             what the person reads in the list of steps
//     about: 'Makes a workbook from rows…',    what it does and when to use it, in plain words, for the model
//     words: 'excel table csv',                more words a person may use for it
//     input: { name: { type: 'string' } },     JSON Schema for each input; `thing: ['sheet']` takes an earlier result or a file
//     needs: ['name'],                         the inputs it cannot do without
//     gives: 'sheet',                          a kind from KINDS, or 'answer' when it only tells something
//     effect: 'makes',                         see EFFECTS: this, not the model, decides whether OCADE asks first
//     leaves: 'the picture model',             who outside this device gets the input; leave it out when nobody does
//     ready: ctx => true,                      or plain words on what is missing (optional)
//     run: async (input, job) => result,       result: { text, thing?, undo? }
//     check: async (result, job) => true,      looks at what was really made; or plain words on what is wrong
//     undo: async (data, job) => {},           takes back `result.undo`, which is plain data, so it works after a reload too
//     forever: 'A sent message stays sent.'    instead of undo, when it cannot be taken back
//   }])
//
// A thing is something a step made or the person attached: { kind, name, ref: { in, id }, open?, openLabel?, note? }.
// `ref` says where the section saved it; `open` is its address in the app. The next step takes it by its id (r1, f1 …).

export const KINDS = { picture: 'Picture', sheet: 'Spreadsheet', doc: 'Document', deck: 'Slides', pdf: 'PDF', video: 'Video', board: 'Whiteboard', project: 'Code project',
  tool: 'Small program', notebook: 'Notebook', text: 'Text', file: 'File' }

/** What an action does to the person's things, and whether OCADE asks first. The model cannot change this. */
export const EFFECTS = {
  reads: { asks: false }, makes: { asks: false }, changes: { asks: false }, opens: { asks: false },
  deletes: { asks: true, button: 'Delete' }, sends: { asks: true, button: 'Send' }, pays: { asks: true, button: 'Pay' }, allows: { asks: true, button: 'Allow' }
}
const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object']

const all = new Map()
export const sections = new Map()

/** Adds a section's actions to the list. A description with a mistake stops the build's tests, not the person. */
export function describe(section, title, actions) {
  sections.set(section, title)
  for (const a of actions) {
    const wrong = flaw(a)
    if (wrong) throw new Error(`Action ${a?.name || '?'} of ${section}: ${wrong}`)
    if (all.has(a.name) && all.get(a.name).section !== section) throw new Error(`Two actions are called ${a.name}`)
    all.set(a.name, { input: {}, needs: [], ...a, section })
  }
  return actions
}
function flaw(a) {
  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(a.name || '')) return 'the name must be a verb and an object, like make_sheet'
  if (!a.title || !a.about || typeof a.run !== 'function') return 'title, about and run are needed'
  if (!EFFECTS[a.effect]) return 'effect must be one of ' + Object.keys(EFFECTS).join(', ')
  if (a.gives !== 'answer' && !KINDS[a.gives]) return 'gives must be a kind, or answer'
  if (['makes', 'changes', 'deletes', 'sends', 'pays', 'allows'].includes(a.effect) && !a.undo === !a.forever) return 'say either how to undo it or why it is forever'
  for (const [key, s] of Object.entries(a.input || {})) if (!TYPES.includes(s.type) || (s.thing && s.thing.some(k => !KINDS[k]))) return `input ${key} has no known type`
  return (a.needs || []).some(n => !a.input?.[n]) ? 'needs names an input that is not described' : ''
}

export const action = name => all.get(name)
export const actions = () => [...all.values()]
/** Whether OCADE must ask the person before this runs. Read from the description, never from the model's answer. */
export const asksFirst = a => EFFECTS[a.effect].asks

/** The usable actions: those whose section can work right now. */
export const usable = ctx => actions().filter(a => !a.ready || a.ready(ctx) === true)

/** An action as the model reads it. */
export function declaration(a) {
  const properties = Object.fromEntries(Object.entries(a.input).map(([k, { thing, ...s }]) =>
    [k, thing ? { ...s, description: `${s.description || ''} Give the id of a ${thing.map(t => KINDS[t].toLowerCase()).join(' or ')}, such as f1 or r1.`.trim() } : s]))
  const after = EFFECTS[a.effect].asks ? ' OCADE asks the person first.' : ''
  return { name: a.name, description: (a.about + after).slice(0, 1000), schema: { type: 'object', properties, ...(a.needs.length ? { required: a.needs } : {}) } }
}

const kindOf = v => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)
/** One value against its schema: the cleaned value, or an Error in plain words. Unknown fields are dropped. */
function fit(v, s, name) {
  if (s.type === 'integer' || s.type === 'number') {
    const n = typeof v === 'string' && v.trim() ? Number(v) : v
    if (typeof n !== 'number' || !Number.isFinite(n)) return new Error(`${name} must be a number`)
    if (s.minimum != null && n < s.minimum) return new Error(`${name} must be at least ${s.minimum}`)
    if (s.maximum != null && n > s.maximum) return new Error(`${name} must be at most ${s.maximum}`)
    return s.type === 'integer' ? Math.round(n) : n
  }
  if (s.type === 'string') {
    if (!['string', 'number', 'boolean'].includes(kindOf(v))) return new Error(`${name} must be text`)
    const t = String(v)
    if (s.enum && !s.enum.includes(t)) return new Error(`${name} must be one of: ${s.enum.join(', ')}`)
    return t.length > (s.maxLength || 60_000) ? new Error(`${name} is too long`) : t
  }
  if (s.type === 'boolean') return typeof v === 'boolean' ? v : /^(true|false)$/.test(v) ? v === 'true' : new Error(`${name} must be yes or no`)
  if (s.type === 'array') {
    if (!Array.isArray(v)) return new Error(`${name} must be a list`)
    if (v.length > (s.maxItems || 5000)) return new Error(`${name} has too many entries`)
    if (s.minItems && v.length < s.minItems) return new Error(`${name} needs at least ${s.minItems}`)
    if (!s.items) return v
    const out = v.map((x, i) => fit(x, s.items, `${name} ${i + 1}`))
    return out.find(x => x instanceof Error) || out
  }
  if (kindOf(v) !== 'object') return new Error(`${name} must be an object`)
  return s.properties ? fields(v, s.properties, s.required || []) : v
}
function fields(given, properties, required) {
  const out = {}
  for (const [k, s] of Object.entries(properties)) {
    if (!Object.hasOwn(given, k) || given[k] == null || (given[k] === '' && !required.includes(k))) {
      if (required.includes(k)) return new Error(`${k} is missing`)
      continue
    }
    const v = fit(given[k], s, k)
    if (v instanceof Error) return v
    out[k] = v
  }
  return out
}

/**
 * A call as the model wrote it, checked against the description before anything runs. `offered` holds the names the
 * model was given, `things` the results and files by id. Resolves { action, input } or { wrong } in plain words.
 */
export function checkCall(call, offered, things) {
  const a = action(String(call?.name))
  if (!a || !offered.has(a.name)) return { wrong: 'There is no such action here.' }
  const given = kindOf(call.args) === 'object' ? call.args : {}
  const input = fields(given, a.input, a.needs)
  if (input instanceof Error) return { action: a, wrong: input.message + '.' }
  for (const [k, s] of Object.entries(a.input)) {
    if (!s.thing || input[k] == null) continue
    for (const id of [].concat(input[k])) {
      const t = things.get(id)
      if (!t) return { action: a, wrong: `There is no file or result ${JSON.stringify(id).slice(0, 40)}. There is: ${[...things.keys()].join(', ') || 'nothing yet'}.` }
      if (!s.thing.includes(t.kind)) return { action: a, wrong: `${id} is a ${KINDS[t.kind].toLowerCase()}; ${a.name} takes a ${s.thing.map(x => KINDS[x].toLowerCase()).join(' or ')}.` }
    }
  }
  return { action: a, input }
}

const EVERYWHERE = new Set(['the', 'your', 'my', 'make', 'making', 'change', 'changing']) // these say nothing about which action is meant
const wordsOf = text => new Set((String(text).toLowerCase().normalize('NFKD').match(/[\p{L}\p{M}\p{N}]{2,}/gu) || []).filter(w => !EVERYWHERE.has(w)))
const stem = w => w.replace(/(ing|es|s|ed)$/, '')
/** The few actions that fit a wish, best first: by its words, by the files that came with it, by the section it was asked in. */
export function pick(wish, { from = actions(), kinds = [], section = '', most = 12 } = {}) {
  const asked = new Set([...wordsOf(wish)].map(stem))
  return from.map(a => {
    const own = new Set([...wordsOf(`${a.name.replace(/_/g, ' ')} ${a.title} ${a.words || ''}`)].map(stem))
    let score = [...own].filter(w => asked.has(w)).length * 2
    if (score && a.section === section) score += 2
    if (Object.values(a.input).some(s => s.thing?.some(k => kinds.includes(k)))) score += 2
    return [a, score]
  }).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).slice(0, most).map(([a]) => a)
}
