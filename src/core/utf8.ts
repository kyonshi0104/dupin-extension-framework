/** UTF-8 byte length. Dupin's runtime has no TextEncoder, so count code points by hand. */
export function byteLength(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/** Truncate to at most `limit` UTF-8 bytes without splitting a character, adding an ellipsis when cut. */
export function clipBytes(text: string, limit: number): string {
  if (byteLength(text) <= limit) return text
  let out = ''
  let used = byteLength('…')
  for (const char of text) {
    const next = byteLength(char)
    if (used + next > limit) break
    out += char
    used += next
  }
  return `${out}…`
}
