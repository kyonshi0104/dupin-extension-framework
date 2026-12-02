import { expect, test } from 'bun:test'
import { defineCommand } from '../../src/command/define.ts'
import { parseArgs } from '../../src/command/parser.ts'
import { route } from '../../src/command/router.ts'
import { tokenize } from '../../src/command/tokenizer.ts'

const args = {
  text: { type: 'string', positional: true, required: true, rest: true },
  lang: { type: 'string', default: 'ja', short: 'l' },
  fast: { type: 'boolean' },
  n: { type: 'number' },
} as const

const parse = (q: string) => {
  const t = tokenize(q)
  return parseArgs(args, t.tokens, t.trailingSpace)
}

test('tokenizer handles quotes, escapes and Unicode', () => {
  expect(tokenize('a "b c" d\\ e').tokens.map((t) => t.value)).toEqual(['a', 'b c', 'd e'])
  expect(tokenize("it's").unclosedQuote).toBe(true)
  expect(tokenize('こんにちは 世界 ').trailingSpace).toBe(true)
  expect(tokenize('').tokens).toEqual([])
  expect(tokenize('   ').tokens).toEqual([])
})

test('parse: positional rest, options and short aliases', () => {
  expect(parse('Hello World')).toEqual({ status: 'valid', values: { text: 'Hello World', lang: 'ja' } })
  expect(parse('Hello World --lang en')).toMatchObject({ values: { text: 'Hello World', lang: 'en' } })
  expect(parse('Hello -l fr World')).toMatchObject({ values: { text: 'Hello World', lang: 'fr' } })
  expect(parse('Hi --lang=de --fast -- --raw')).toMatchObject({
    status: 'valid',
    values: { text: 'Hi --raw', lang: 'de', fast: true },
  })
  expect(parse('x --n 42')).toMatchObject({ values: { n: 42 } })
})

test('parse: incomplete input is not an error', () => {
  expect(parse('')).toMatchObject({ status: 'incomplete', missing: ['text'] })
  expect(parse('Hello --lang')).toMatchObject({ status: 'incomplete', missing: ['lang'] })
  expect(parse('Hello --la')).toMatchObject({ status: 'incomplete' })
})

test('parse: invalid input reports errors', () => {
  expect(parse('x --n abc')).toMatchObject({ status: 'invalid', errors: [{ code: 'INVALID_ARGUMENT', arg: 'n' }] })
  expect(parse('x --nope 1')).toMatchObject({ status: 'invalid' })
})

test('parse: custom validation', () => {
  const t = tokenize('5')
  const r = parseArgs({ n: { type: 'number', positional: true, validate: (v: number) => (v > 3 ? 'too big' : undefined) } }, t.tokens)
  expect(r).toMatchObject({ status: 'invalid', errors: [{ message: 'too big' }] })
})

const add = defineCommand({ name: 'add', args: { text: { type: 'string', positional: true, rest: true, required: true } } })
const list = defineCommand({ name: 'list' })
const memo = defineCommand({ name: 'memo', commands: [add, list] })
const translate = defineCommand({ name: 'translate', args })

test('router resolves nested commands and partial names', () => {
  const root = [memo, translate]
  expect(route(root, tokenize(''))).toEqual({ kind: 'empty' })
  expect(route(root, tokenize('tr'))).toMatchObject({ kind: 'partial', prefix: 'tr' })
  expect(route(root, tokenize('memo a'))).toMatchObject({ kind: 'partial', parent: memo })
  expect(route(root, tokenize('memo add Hello World'))).toMatchObject({
    kind: 'found',
    path: ['memo', 'add'],
    rest: [{ value: 'Hello' }, { value: 'World' }],
  })
  expect(route(root, tokenize('memo list'))).toMatchObject({ kind: 'found', path: ['memo', 'list'] })
  expect(route(root, tokenize('nothing here'))).toEqual({ kind: 'unknown', word: 'nothing' })
  expect(route(root, tokenize('memo '))).toMatchObject({ kind: 'found', path: ['memo'], rest: [] })
})

test('defineCommand rejects bad definitions', () => {
  expect(() => defineCommand({ name: '-x' })).toThrow()
  expect(() => defineCommand({ name: 'a', commands: [list, list] })).toThrow()
  expect(() => defineCommand({ name: 'a', args: { x: { type: 'string', short: 'ab' } } })).toThrow()
})
