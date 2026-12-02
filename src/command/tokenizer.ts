export interface Token {
  readonly value: string
  readonly start: number
  readonly end: number
  readonly quoted: boolean
}

export interface Tokenized {
  readonly tokens: Token[]
  /** The query ends in whitespace, so the last token is finished. */
  readonly trailingSpace: boolean
  /** A quote was opened and never closed; the last token is still being typed. */
  readonly unclosedQuote: boolean
}

const isSpace = (ch: string) => /\s/u.test(ch)

/** Split a query into tokens, honouring quotes and backslash escapes. Never throws. */
export function tokenize(input: string): Tokenized {
  const tokens: Token[] = []
  let value = ''
  let start = -1
  let quote: '"' | "'" | null = null
  let quoted = false
  let unclosedQuote = false
  const chars = Array.from(input)
  let offset = 0
  let index = 0

  const flush = (end: number) => {
    if (start >= 0) tokens.push({ value, start, end, quoted })
    value = ''
    start = -1
    quoted = false
  }

  for (; index < chars.length; index++) {
    const ch = chars[index]!
    const width = ch.length
    if (quote) {
      if (ch === quote) quote = null
      else if (ch === '\\' && quote === '"' && index + 1 < chars.length) {
        value += chars[++index]!
        offset += chars[index]!.length
      } else value += ch
    } else if (ch === '"' || ch === "'") {
      if (start < 0) start = offset
      quote = ch
      quoted = true
    } else if (ch === '\\' && index + 1 < chars.length) {
      if (start < 0) start = offset
      value += chars[++index]!
      offset += chars[index]!.length
    } else if (isSpace(ch)) {
      flush(offset)
    } else {
      if (start < 0) start = offset
      value += ch
    }
    offset += width
  }
  if (quote) unclosedQuote = true
  flush(offset)
  const last = chars[chars.length - 1]
  return { tokens, trailingSpace: last !== undefined && isSpace(last) && !quote, unclosedQuote }
}
