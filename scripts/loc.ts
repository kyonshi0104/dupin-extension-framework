import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const upstream = process.env.DUPIN_REPO ?? join(homedir(), 'dev/desktop/dupin')
const pairs: [string, string, string[]][] = [
  ['word-count', 'word-count-js', ['main.js']],
  ['notes', 'notes-js', ['main.js']],
  ['port', 'port', ['main.ts']],
  ['proc', 'proc', ['main.ts', 'ps.ts']],
  ['window-management', 'window-management', ['main.ts']],
  ['audio', 'audio', ['main.ts']],
  ['change-case', 'change-case', ['src/main.ts']],
  ['repo', 'repo', ['main.ts']],
]

/** Non-blank, non-comment lines: the code a maintainer reads. */
function count(text: string): number {
  let inBlock = false
  let n = 0
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (inBlock) {
      if (line.includes('*/')) inBlock = false
      continue
    }
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlock = true
      continue
    }
    if (line === '' || line.startsWith('//')) continue
    n++
  }
  return n
}

/** Characters after dropping comments and collapsing whitespace, so formatting style does not skew the comparison. */
function chars(text: string): number {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s+/g, ' ').trim().length
}

const sumChars = (dir: string, files: string[]) => files.reduce((t, f) => t + chars(readFileSync(join(dir, f), 'utf8')), 0)
const sum = (dir: string, files: string[]) => files.reduce((t, f) => t + count(readFileSync(join(dir, f), 'utf8')), 0)
const rows = pairs.map(([name, original, files]) => {
  const migrated = readdirSync(join('migrations', name, 'src'))
  const before = sum(join(upstream, 'examples/extensions', original), files)
  const after = sum(join('migrations', name, 'src'), migrated)
  const main = 0
  const charsBefore = sumChars(join(upstream, 'examples/extensions', original), files)
  const charsAfter = sumChars(join('migrations', name, 'src'), migrated)
  return { name, before, after, main, total: after + main, charsBefore, charsAfter }
})
console.log('| Extension | Raw SDK (lines) | Framework: logic | Framework: entry | Lines | Characters |')
console.log('| --- | ---: | ---: | ---: | ---: | ---: |')
for (const r of rows) {
  const change = Math.round(((r.total - r.before) / r.before) * 100)
  console.log(`| ${r.name} | ${r.before} | ${r.after} | ${r.main} | ${change > 0 ? '+' : ''}${change}% | ${Math.round(((r.charsAfter - r.charsBefore) / r.charsBefore) * 100)}% |`)
}
