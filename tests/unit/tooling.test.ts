import { expect, test } from 'bun:test'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildExtension } from '../../src/build/index.ts'
import { defineExtension, definePreferences, defineStorage, row } from '../../src/index.ts'
import { manifestFromExtension, validateManifest } from '../../src/manifest/index.ts'
import { tokenize } from '../../src/command/tokenizer.ts'
import { parseArgs } from '../../src/command/parser.ts'

const good = { name: 'demo', version: '0.1.0', dupin: { title: 'Demo', keyword: 'demo' } }
const codes = (pkg: unknown, opts = {}) => validateManifest(pkg, opts).map((d) => d.code)

test('manifest validation catches common mistakes', () => {
  expect(codes(good)).toEqual([])
  expect(codes({ ...good, name: 'Bad Name' })).toContain('invalid-name')
  expect(codes({ ...good, dupin: { title: 'x' } })).toContain('missing-keyword')
  expect(codes({ ...good, dupin: { ...good.dupin, keyword: 'two words' } })).toContain('invalid-keyword')
  expect(codes({ ...good, dupin: { ...good.dupin, extra: 1 } })).toContain('unknown-key')
  expect(codes({ ...good, dupin: { ...good.dupin, capabilities: { nope: 1 } } })).toContain('unknown-capability')
  expect(codes({ ...good, dupin: { ...good.dupin, capabilities: { http: [{ origin: 'http://x', methods: ['GET'] }] } } })).toContain('invalid-http-origin')
  expect(codes({ name: 'x' })).toContain('missing-dupin')
})

test('manifest is checked against the definition', () => {
  const prefs = definePreferences({ loud: { title: 'Loud', type: 'checkbox', default: false } })
  const ext = defineExtension({ name: 'demo', preferences: prefs, storage: defineStorage<{ a: number }>(), search: () => [row({ title: 'x' })] })
  expect(codes(good, { extension: ext })).toEqual(expect.arrayContaining(['storage-undeclared', 'preferences-mismatch']))
  const generated = manifestFromExtension(ext, { title: 'Demo', keyword: 'demo' })
  expect(codes({ ...good, dupin: generated }, { extension: ext })).toEqual([])
  expect(codes(good, { exports: ['actions'], extension: defineExtension({ name: 'd', search: () => [] }) })).toEqual(expect.arrayContaining(['missing-export', 'no-entry']))
})

test('build bundles one ESM file and rejects Node built-ins', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dfw-'))
  await mkdir(join(dir, 'src'))
  await writeFile(join(dir, 'src/ok.ts'), `import { defineExtension, createAdapter, row } from ${JSON.stringify(join(import.meta.dir, '../../src/index.ts'))}
export const search = createAdapter(defineExtension({ name: 'x', search: () => [row({ title: 'x' })] })).search`)
  const ok = await buildExtension({ entry: join(dir, 'src/ok.ts'), outfile: join(dir, 'dist/main.js') })
  expect(ok.ok).toBe(true)
  expect(ok.exports).toEqual(['search'])
  const again = await buildExtension({ entry: join(dir, 'src/ok.ts'), outfile: join(dir, 'dist/again.js') })
  expect(again.bytes).toBe(ok.bytes)

  await writeFile(join(dir, 'src/bad.ts'), `import { readFileSync } from 'node:fs'\nexport const search = () => [{ title: readFileSync('/x', 'utf8') }]`)
  const bad = await buildExtension({ entry: join(dir, 'src/bad.ts'), outfile: join(dir, 'dist/bad.js') })
  expect(bad.ok).toBe(false)
  expect(bad.diagnostics[0]?.code).toMatch(/node-builtin|build-failed/)

  await writeFile(join(dir, 'src/sub.ts'), `import { readFile } from 'fs/promises'\nexport const search = () => [{ title: String(readFile) }]`)
  const sub = await buildExtension({ entry: join(dir, 'src/sub.ts'), outfile: join(dir, 'dist/sub.js') })
  expect(sub.ok).toBe(false)
  expect(sub.diagnostics[0]?.code).toBe('node-builtin')
})

test('runtime bundle stays within the 30 KiB budget', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dfw-size-'))
  const entry = join(dir, 'entry.ts')
  await writeFile(entry, `export * from ${JSON.stringify(join(import.meta.dir, '../../src/index.ts'))}`)
  const result = await buildExtension({ entry, outfile: join(dir, 'out.js'), minify: true })
  expect(result.ok).toBe(true)
  expect(result.bytes).toBeLessThan(30 * 1024)
})

test('parsing a simple query is fast (p95 under 1ms)', () => {
  const args = { text: { type: 'string', positional: true, required: true, rest: true }, lang: { type: 'string', default: 'ja', short: 'l' } } as const
  const samples: number[] = []
  for (let i = 0; i < 2000; i++) {
    const start = performance.now()
    const t = tokenize('Hello World --lang en')
    parseArgs(args, t.tokens, t.trailingSpace)
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  expect(samples[Math.floor(samples.length * 0.95)]!).toBeLessThan(1)
})

test('docs are generated from the definition', async () => {
  const { generateDocs } = await import('../../src/manifest/index.ts')
  const { defineCommand } = await import('../../src/index.ts')
  const md = generateDocs(
    defineExtension({
      name: 'demo',
      preferences: definePreferences({ loud: { title: 'Loud', type: 'checkbox', default: false } }),
      commands: [defineCommand({ name: 'say', description: 'Say it', args: { text: { type: 'string', positional: true, required: true, rest: true } } })],
    }),
    'Demo',
  )
  expect(md).toContain('### `say`')
  expect(md).toContain('| `text` (positional rest) | string | yes |')
  expect(md).toContain('| `loud` | Loud | checkbox | `false` |')
})

test('a source without a default-exported extension is a diagnostic, not a crash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dfw-noext-'))
  await writeFile(join(dir, 'extension.ts'), 'export const nothing = 1\n')
  const result = await buildExtension({ extension: join(dir, 'extension.ts'), outfile: join(dir, 'out.js') })
  expect(result.ok).toBe(false)
  expect(result.diagnostics[0]?.code).toBe('invalid-extension')
})

test('dupin-fw check validates the package against its definition', async () => {
  const { main } = await import('../../src/cli/main.ts')
  const dir = await mkdtemp(join(tmpdir(), 'dfw-check-'))
  await mkdir(join(dir, 'src'))
  const root = join(import.meta.dir, '../../src/index.ts')
  await writeFile(join(dir, 'src/extension.ts'), `import { defineExtension, defineStorage, row } from ${JSON.stringify(root)}\nexport default defineExtension({ name: 'x', storage: defineStorage<{ a: number }>(), search: () => [row({ title: 'x' })] })\n`)
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '0.1.0', source: 'src/extension.ts', dupin: { title: 'X', keyword: 'x', main: 'dist/main.js' } }))
  expect(await main(['check', dir])).toBe(1)
})
