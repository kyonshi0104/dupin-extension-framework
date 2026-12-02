import { copyFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const src = process.argv[2] ?? join(homedir(), 'dev/desktop/dupin/sdk/dupin.d.ts')
await copyFile(src, join(import.meta.dir, '../vendor/dupin.d.ts'))
console.log(`synced ${src}`)
