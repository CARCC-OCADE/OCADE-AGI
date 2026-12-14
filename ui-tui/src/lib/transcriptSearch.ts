import type { Msg } from '../types.js'

import { pagerMessages } from './transcriptPager.js'

export interface TranscriptMatch {
  /** 1-based position among the prompts and replies (`pagerMessages`), the number `/find` prints. */
  number: number
  role: 'assistant' | 'user'
  /** The matched message's text, cut to a window around the first match with `…` where it was cut. */
  snippet: string
}

const SNIPPET_RADIUS = 40

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** A window of `text` around the first case-insensitive occurrence of `needle` (which is in `text`). */
function snippetAround(text: string, needle: string): string {
  const flat = squash(text)
  const at = flat.toLowerCase().indexOf(needle)
  const start = Math.max(0, at - SNIPPET_RADIUS)
  const end = Math.min(flat.length, at + needle.length + SNIPPET_RADIUS)

  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

/**
 * Case-insensitive substring search over the session's prompts and replies. Tool rows, panels and
 * slash echoes are not searched, so a match is always text the user or the model actually wrote.
 * Returns at most `limit` matches in transcript order; a blank query matches nothing.
 */
export function findInTranscript(items: readonly Msg[], query: string, limit = 50): TranscriptMatch[] {
  // Both sides are whitespace-squashed, so a query that spans a wrapped line still matches.
  const needle = squash(query).toLowerCase()

  if (!needle) {
    return []
  }

  const matches: TranscriptMatch[] = []

  pagerMessages(items).forEach((msg, index) => {
    if (matches.length < limit && squash(msg.text).toLowerCase().includes(needle)) {
      matches.push({
        number: index + 1,
        role: msg.role === 'user' ? 'user' : 'assistant',
        snippet: snippetAround(msg.text, needle)
      })
    }
  })

  return matches
}
