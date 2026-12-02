import { camelCase, constantCase, kebabCase, pascalCase, snakeCase } from 'change-case'
import { defineExtension, row } from '@dupin/framework'

const CASES = [
  ['camelCase', camelCase],
  ['PascalCase', pascalCase],
  ['snake_case', snakeCase],
  ['kebab-case', kebabCase],
  ['CONSTANT_CASE', constantCase],
] as const

const charBytes = (char: string) => {
  const point = char.codePointAt(0) ?? 0
  return point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
}
const utf8Length = (text: string) => [...text].reduce((bytes, char) => bytes + charBytes(char), 0)

function clip(text: string, limit: number): string {
  if (utf8Length(text) <= limit) return text
  let budget = limit - charBytes('…')
  let clipped = ''
  for (const char of text) {
    budget -= charBytes(char)
    if (budget < 0) break
    clipped += char
  }
  return `${clipped}…`
}

export default defineExtension({
  name: 'change-case',
  search({ query }) {
    if (!query) return []
    return CASES.flatMap(([name, convert]) => {
      const converted = convert(query)
      if (!converted || utf8Length(converted) > 16 * 1024) return []
      return [row({ title: clip(converted, 512), subtitle: name, text: converted })]
    })
  },
})
