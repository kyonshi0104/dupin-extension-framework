import { expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../src/cli/main.ts'
import { validateManifest } from '../../src/manifest/index.ts'

const templates = readdirSync(join(import.meta.dir, '../../templates'))

test('there are at least three starter templates', () => {
  expect(templates.sort()).toEqual(['basic', 'command', 'memo'])
})

for (const template of templates) {
  test(`create --template ${template} scaffolds a valid package`, async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'dfw-tpl-')), `my-${template}`)
    expect(await main(['create', dir, '--template', template])).toBe(0)
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
    expect(pkg.name).toBe(`my-${template}`)
    expect(validateManifest(pkg, { exists: () => true }).filter((d) => d.severity === 'error')).toEqual([])
    for (const file of ['src/extension.ts', 'tests/extension.test.ts', 'tsconfig.json', 'dupin.d.ts']) {
      expect(existsSync(join(dir, file))).toBe(true)
    }
    expect(existsSync(join(dir, 'src/main.ts'))).toBe(false)
    expect(pkg.source).toBe('src/extension.ts')
    expect(await readFile(join(dir, 'src/extension.ts'), 'utf8')).not.toContain('__NAME__')
  })
}

test('an unknown template fails without writing anything', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'dfw-tpl-')), 'x')
  expect(await main(['create', dir, '--template', 'nope'])).toBe(1)
  expect(existsSync(dir)).toBe(false)
})
