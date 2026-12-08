import { describe, expect, it } from 'vitest'

import { formatBlueprintSlot } from './blueprint-slot'

// Reference POSIX shlex.split for the subset the formatter emits: whitespace-separated words,
// double-quoted spans where `\` escapes only `\` and `"`, and a bare backslash escaping the next char.
function posixSplit(input: string): string[] {
  const words: string[] = []
  let current = ''
  let inWord = false
  let quoted = false

  for (let i = 0; i < input.length; i++) {
    const c = input[i]

    if (quoted) {
      if (c === '"') {quoted = false}
      else if (c === '\\' && (input[i + 1] === '\\' || input[i + 1] === '"')) {current += input[++i]}
      else {current += c}
    } else if (c === '"') {
      quoted = true
      inWord = true
    } else if (c === '\\') {
      current += input[++i] ?? ''
      inWord = true
    } else if (/\s/.test(c)) {
      if (inWord) {words.push(current)}
      current = ''
      inWord = false
    } else {
      current += c
      inWord = true
    }
  }

  if (quoted) {throw new Error('unbalanced quote')}

  if (inWord) {words.push(current)}

  return words
}

const VALUES = [
  'plain',
  'two words',
  'say "hi" now',
  'quote"no-space',
  "it's",
  'C:\\Users\\Ada\\notes.txt',
  'C:\\Program Files\\App\\run.exe',
  'ends with backslash\\',
  '',
  'a=b'
]

describe('formatBlueprintSlot', () => {
  it.each(VALUES)('round-trips %j through shlex-style splitting', value => {
    const command = `/blueprint demo ${formatBlueprintSlot('path', value)} ${formatBlueprintSlot('next', 'x')}`

    expect(posixSplit(command)).toEqual(['/blueprint', 'demo', `path=${value}`, 'next=x'])
  })

  it('leaves ordinary values unquoted', () => {
    expect(formatBlueprintSlot('k', 'plain')).toBe('k=plain')
  })
})
