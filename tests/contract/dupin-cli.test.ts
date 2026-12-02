import { expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { main } from '../../src/cli/main.ts'

const DUPIN = process.env.DUPIN_BIN ?? '/Applications/Dupin.app/Contents/MacOS/dupin'
const root = join(import.meta.dir, '../../examples')
const examples = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)

// SDK contract: every example must build and load in the real Dupin extension host.
// Skipped where Dupin is not installed (e.g. CI on Linux).
const contract = existsSync(DUPIN) ? test : test.skip

for (const name of examples) {
  contract(`dupin ext check + test accepts examples/${name}`, async () => {
    const dir = join(root, name)
    expect(await main(['build', dir])).toBe(0)
    const check = Bun.spawnSync([DUPIN, 'ext', 'check', dir])
    expect(check.exitCode, check.stderr.toString()).toBe(0)
    if (existsSync(join(dir, 'fixtures'))) {
      const test = Bun.spawnSync([DUPIN, 'ext', 'test', dir])
      expect(test.exitCode, test.stdout.toString()).toBe(0)
    }
  })
}

test('framework check passes for every example without Dupin', async () => {
  for (const name of examples) expect(await main(['check', join(root, name)])).toBe(0)
})
