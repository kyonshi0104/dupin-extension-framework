import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Diagnostic } from '../manifest/index.ts'

export interface BuildOptions {
  /** Entry module that exports the adapter's named exports. */
  readonly entry: string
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

const NODE_BUILTIN = /^(node:|fs$|path$|os$|child_process$|crypto$|buffer$|stream$|util$|http$|https$|net$|url$|zlib$|events$|assert$|tls$|dns$|vm$|worker_threads$)/

/**
 * Bundle an extension to the single ESM file Dupin loads: only `dupin` stays external, Node
 * built-ins and unresolved imports fail the build, and the output is deterministic.
 */
export async function buildExtension(options: BuildOptions): Promise<BuildResult> {
  const diagnostics: Diagnostic[] = []
  const fail = (code: string, message: string, hint?: string) =>
    diagnostics.push({ severity: 'error', code, message, ...(hint && { hint }) })

  const builtins = new Set<string>()
  const result = await Bun.build({
    plugins: [
      {
        name: 'dupin:no-node-builtins',
        setup(build) {
          build.onResolve({ filter: NODE_BUILTIN }, (args) => {
            builtins.add(args.path)
            return { path: args.path, namespace: 'dupin-blocked' }
          })
          build.onLoad({ filter: /.*/, namespace: 'dupin-blocked' }, () => ({ contents: 'export default {}', loader: 'js' }))
        },
      },
    ],
    entrypoints: [options.entry],
    target: 'browser',
    format: 'esm',
    external: ['dupin'],
    splitting: false,
    minify: options.minify ?? false,
    sourcemap: options.sourcemap ? 'external' : 'none',
  }).catch((error: unknown) => {
    const logs = error instanceof AggregateError ? error.errors.map(String) : [String(error)]
    for (const log of logs) fail('build-failed', log)
    return undefined
  })
  if (!result || !result.success) {
    for (const log of result?.logs ?? []) fail('build-failed', String(log.message))
    return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  }
  for (const path of builtins) {
    fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
  }
  if (builtins.size) return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  const output = result.outputs.find((o) => o.kind === 'entry-point')
  if (!output) {
    fail('no-output', 'the bundler produced no entry module')
    return { ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics }
  }
  const code = await output.text()
  const scan = new Bun.Transpiler({ loader: 'js' }).scan(code)
  for (const { path } of scan.imports) {
    if (path === 'dupin') continue
    if (NODE_BUILTIN.test(path)) fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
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
