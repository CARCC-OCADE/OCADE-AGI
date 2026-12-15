import { describe, expect, it } from 'vitest'

import { formatSessionHits, plainSnippet } from '../lib/sessionSearch.js'

describe('formatSessionHits', () => {
  it('names the speaker and the session, then shows the snippet without FTS match markers', () => {
    const [line] = formatSessionHits([
      {
        message_id: 7,
        role: 'assistant',
        session_id: 'sess-abc',
        snippet: 'the >>>rollout<<< starts  Monday',
        title: '  Launch   notes '
      }
    ])

    expect(line).toBe('[OCADE] Launch notes  sess-abc\n  the rollout starts Monday')
  })

  it('labels a user prompt as You and an untitled session as untitled', () => {
    const [line] = formatSessionHits([{ role: 'user', session_id: 's1', snippet: 'hi', title: '' }])

    expect(line).toBe('[You] (untitled)  s1\n  hi')
  })

  it('still lists a hit with no session id, without an id column', () => {
    expect(formatSessionHits([{ role: 'user', snippet: 'orphan', title: 'T' }])).toEqual(['[You] T\n  orphan'])
  })

  it('returns no lines for no hits', () => {
    expect(formatSessionHits([])).toEqual([])
  })
})

describe('plainSnippet', () => {
  it('drops both marker kinds and collapses whitespace, and tolerates a missing snippet', () => {
    expect(plainSnippet('a >>>b<<< <<<c>>>\n d')).toBe('a b c d')
    expect(plainSnippet(null)).toBe('')
  })
})
