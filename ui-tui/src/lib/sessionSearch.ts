/** One `session.search` hit as the TUI reads it (the wire row from `tui_gateway/methods_session_search.py`). */
export interface SessionSearchHit {
  message_id?: null | number
  role?: null | string
  session_id?: null | string
  snippet?: null | string
  timestamp?: null | number
  title?: null | string
}

// The FTS snippet brackets each match with these markers; the TUI draws plain text.
const MATCH_MARKERS = /(>>>|<<<)/g

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The hit's snippet as one line of plain text. */
export const plainSnippet = (snippet: null | string | undefined) => squash((snippet ?? '').replace(MATCH_MARKERS, ''))

/**
 * One line per hit for the `/search` pager: the message's role and the session it is in, then its
 * snippet on the next line. A hit without a session id is still listed (its session cannot be opened).
 */
export function formatSessionHits(hits: readonly SessionSearchHit[]): string[] {
  return hits.map(hit => {
    const who = hit.role === 'user' ? 'You' : 'OCADE'
    const title = squash(hit.title ?? '') || '(untitled)'
    const id = hit.session_id ? `  ${hit.session_id}` : ''

    return `[${who}] ${title}${id}\n  ${plainSnippet(hit.snippet)}`
  })
}
