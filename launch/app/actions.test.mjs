// The shared list of actions: every description is complete, and nothing a model writes gets past the description.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EFFECTS, KINDS, action, actions, asksFirst, checkCall, declaration, describe, pick, sections } from './actions.js'
import './actions-files.js'
import './actions-draw.js'
import './actions-tool.js'

const things = new Map([['f1', { kind: 'picture', name: 'cat.png' }], ['r1', { kind: 'sheet', name: 'Budget' }]])
const offered = new Set(actions().map(a => a.name))

test('every action says what it takes, gives and does, and how to take it back', () => {
  assert.ok(actions().length >= 3)
  for (const a of actions()) {
    assert.ok(sections.has(a.section), a.name)
    assert.ok(a.about.length > 40 && a.title.length < 40, a.name)
    assert.ok(EFFECTS[a.effect] && (a.gives === 'answer' || KINDS[a.gives]), a.name)
    if (!['reads', 'opens'].includes(a.effect)) assert.ok(a.undo || a.forever, a.name + ' cannot be taken back and does not say so')
    if (['makes', 'changes'].includes(a.effect)) assert.equal(typeof a.check, 'function', a.name + ' does not look at what it made')
    const d = declaration(a)
    assert.equal(d.schema.type, 'object')
    assert.doesNotMatch(JSON.stringify(d), /"thing"/)
    assert.ok(JSON.stringify(d).length < 4000, a.name + ' costs too much on every message')
  }
})

test('a wrong description is refused when it is written', () => {
  const good = { name: 'do_it', title: 'Do it', about: 'Does it.', gives: 'answer', effect: 'reads', run() {} }
  const bad = (more, why) => assert.throws(() => describe('t', 'T', [{ ...good, ...more }]), why)
  bad({ name: 'It' }, /verb and an object/)
  bad({ effect: 'magic' }, /effect/)
  bad({ gives: 'gold' }, /gives/)
  bad({ effect: 'sends' }, /undo it or why/)
  bad({ needs: ['x'] }, /not described/)
  bad({ name: 'make_sheet' }, /Two actions/)
})

test('a call is checked and cleaned before it runs', () => {
  const ok = checkCall({ name: 'make_sheet', args: { name: 'A', sheets: [{ rows: [['a', 1], ['b', '=A1']] }], evil: 1 } }, offered, things)
  assert.deepEqual(ok.input, { name: 'A', sheets: [{ rows: [['a', '1'], ['b', '=A1']] }] })
  const wrong = (name, args) => checkCall({ name, args }, offered, things).wrong
  assert.match(wrong('make_sheet', { name: 'A' }), /sheets is missing/)
  assert.match(wrong('make_sheet', { name: 'A', sheets: 'x' }), /must be a list/)
  assert.match(wrong('make_picture', { prompt: 'x', shape: 'round' }), /one of: square/)
  assert.match(wrong('make_picture', { prompt: 'x'.repeat(2001) }), /too long/)
  assert.match(wrong('delete_everything', {}), /no such action/)
  assert.match(wrong('constructor', {}), /no such action/)
  assert.match(checkCall({ name: 'make_sheet', args: {} }, new Set(['find_files']), things).wrong, /no such action/)
  assert.match(wrong('make_picture', null), /prompt is missing/)
})

test('what asks first is decided by the description alone', () => {
  for (const effect of ['deletes', 'sends', 'pays', 'allows']) assert.equal(asksFirst({ effect, asks: false }), true)
  for (const effect of ['reads', 'makes', 'changes', 'opens']) assert.equal(asksFirst({ effect }), false)
})

test('the few actions that fit a wish come first', () => {
  const first = (wish, more) => pick(wish, more)[0]?.name
  assert.equal(first('make a photo of my shop'), 'make_picture')
  assert.equal(first('make a poster for my shop'), 'draw_picture')
  assert.equal(first('a short video about tea'), 'make_video')
  assert.equal(first('a budget table for March'), 'make_sheet')
  assert.equal(first('find my old files'), 'find_files')
  assert.deepEqual(pick('what is the capital of France?'), [])
  assert.equal(action('make_picture').section, 'picture')
})
