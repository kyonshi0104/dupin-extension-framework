import { builtinModules } from 'node:module'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createAdapter } from '../adapter/index.ts'
import type { ExtensionDefinition } from '../core/extension.ts'
import type { Diagnostic } from '../manifest/index.ts'

export interface BuildOptions {
  /** Entry module that exports the adapter's named exports. Omit when `extension` is given. */
  readonly entry?: string
  /** An extension module (default export from `defineExtension`): the entry is generated for it. */
  readonly extension?: string
  readonly outfile: string
  readonly minify?: boolean
  readonly sourcemap?: boolean
}

export interface BuildResult {
  readonly ok: boolean
  readonly outfile: string
  readonly bytes: number
  readonly exports: string[]
  readonly diagnostics: Diagnostic[]
}

const builtins = new Set(builtinModules)
const isNodeBuiltin = (path: string) => path.startsWith('node:') || builtins.has(path) || builtins.has(path.split('/')[0]!)

/**
 * Bundle an extension to the single ESM file Dupin loads: only `dupin` stays external, Node
 * built-ins and unresolved imports fail the build, and the output is deterministic.
 */
export async function buildExtension(options: BuildOptions): Promise<BuildResult> {
  if (options.extension === undefined) return bundle(options, options.entry!)
  const dir = dirname(options.extension)
  const entry = join(dir, `.dupin-entry-${process.pid}.ts`)
  try {
    let source: string
    try {
      source = await entrySource(options.extension)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        ok: false,
        outfile: options.outfile,
        bytes: 0,
        exports: [],
        diagnostics: [{ severity: 'error', code: 'invalid-extension', message, hint: 'default-export the result of defineExtension() from the source file' }],
      }
    }
    await writeFile(entry, source)
    return await bundle(options, entry)
  } finally {
    await rm(entry, { force: true })
  }
}

/** The entry module for an extension: `createAdapter` plus exactly the exports the adapter provides. */
export async function entrySource(extensionPath: string): Promise<string> {
  const mod = (await import(resolve(extensionPath))) as { default?: ExtensionDefinition<any, any, any> }
  if (!mod.default || typeof mod.default !== 'object') {
    throw new Error(`${extensionPath} must export a defineExtension() result as its default export`)
  }
  const names = Object.keys(createAdapter(mod.default))
  return `import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from ${JSON.stringify(resolve(extensionPath))}

const adapter = createAdapter(extension, { host })

${names.map((n) => `export const ${n} = adapter.${n}`).join('\n')}
`
}

async function bundle(options: BuildOptions, entryPath: string): Promise<BuildResult> {
  const diagnostics: Diagnostic[] = []
  const fail = (code: string, message: string, hint?: string) =>
    diagnostics.push({ severity: 'error', code, message, ...(hint && { hint }) })

  const found = new Set<string>()
  const reportBuiltins = () => {
    for (const path of found) {
      fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
    }
  }
  const result = await Bun.build({
    plugins: [
      {
        name: 'dupin:no-node-builtins',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (!isNodeBuiltin(args.path)) return undefined
            found.add(args.path)
            return { path: args.path, namespace: 'dupin-blocked' }
          })
          build.onLoad({ filter: /.*/, namespace: 'dupin-blocked' }, () => ({ contents: 'export default {}', loader: 'js' }))
        },
      },
    ],
    entrypoints: [entryPath],
    target: 'browser',
    format: 'esm',
    external: ['dupin'],
    splitting: false,
    minify: options.minify ?? false,
    sourcemap: options.sourcemap ? 'external' : 'none',
  }).catch((error: unknown) => {
    const logs = error instanceof AggregateError ? error.errors.map(String) : [String(error)]
    if (!found.size) for (const log of logs) fail('build-failed', log)
    return undefined
  })
  if (found.size) {
    reportBuiltins()
    return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  }
  if (!result || !result.success) {
    for (const log of result?.logs ?? []) fail('build-failed', String(log.message))
    return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  }
  const output = result.outputs.find((o) => o.kind === 'entry-point')
  if (!output) {
    fail('no-output', 'the bundler produced no entry module')
    return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  }
  const code = await output.text()
  const scan = new Bun.Transpiler({ loader: 'js' }).scan(code)
  for (const { path } of scan.imports) {
    if (path === 'dupin') continue
    if (isNodeBuiltin(path)) fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
    else fail('unresolved-import', `the bundle still imports "${path}"`, 'only relative modules and "dupin" resolve at runtime')
  }
  const ok = diagnostics.length === 0
  if (ok) {
    await mkdir(dirname(options.outfile), { recursive: true })
    await writeFile(options.outfile, code)
    for (const extra of result.outputs.filter((o) => o.kind === 'sourcemap')) {
      await writeFile(`${options.outfile}.map`, await extra.text())
    }
  }
  return { ok, outfile: options.outfile, bytes: new TextEncoder().encode(code).length, exports: scan.exports, diagnostics }
}
