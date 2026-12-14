import { describe, expect, it } from 'vitest'

import { findInTranscript } from '../lib/transcriptSearch.js'
import type { Msg } from '../types.js'

const transcript: Msg[] = [
  { role: 'user', text: 'Explain the Rollout plan' },
  { kind: 'panel', role: 'assistant', text: 'rollout panel that must not match' } as Msg,
  { role: 'assistant', text: 'The rollout starts Monday.\nThen we widen it.' },
  { role: 'user', text: '' },
  { role: 'user', text: 'unrelated question' },
  {
    role: 'assistant',
    text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor: the ROLLOUT note sits here, and a long tail follows it so the window is cut on both sides.'
  }
]

describe('findInTranscript', () => {
  it('matches case-insensitively and numbers hits like /history does (prompts and replies only)', () => {
    const matches = findInTranscript(transcript, 'rollout')

    // The panel and the empty prompt are not numbered, so the replies are #2 and #4.
    expect(matches.map(m => [m.number, m.role])).toEqual([
      [1, 'user'],
      [2, 'assistant'],
      [4, 'assistant']
    ])
  })

  it('never searches panels, slash echoes or empty rows', () => {
    expect(findInTranscript(transcript, 'must not match')).toEqual([])
  })

  it('squashes whitespace so a phrase across a wrapped line still matches', () => {
    expect(findInTranscript(transcript, 'widen   it')).toHaveLength(1)
    expect(findInTranscript(transcript, 'starts Monday. Then')[0]?.number).toBe(2)
  })

  it('cuts the snippet around the first match and marks the cut with an ellipsis', () => {
    const [, , long] = findInTranscript(transcript, 'rollout')

    expect(long?.snippet.startsWith('…')).toBe(true)
    expect(long?.snippet.endsWith('…')).toBe(true)
    expect(long?.snippet).toContain('ROLLOUT')
    expect(long!.snippet.length).toBeLessThan(120)
  })

  it('returns nothing for a blank query and honours the limit', () => {
    expect(findInTranscript(transcript, '   ')).toEqual([])
    expect(findInTranscript(transcript, 'rollout', 2).map(m => m.number)).toEqual([1, 2])
  })
})
