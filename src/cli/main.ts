#!/usr/bin/env bun
import { existsSync, readdirSync, watch } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { buildExtension } from '../build/index.ts'
import { generateDocs, validateManifest, type Diagnostic } from '../manifest/index.ts'

const HELP = `dupin-fw <command> [dir]

  create <dir> [--template basic|command|memo]
                 scaffold a new extension package
  build  [dir]   bundle "source" into "dupin.main"
  check  [dir]   build, then validate package.json and the entry's exports
  dev    [dir]   rebuild on every change under src/
  types  [dir]   refresh dupin.d.ts
  test   [dir]   run bun test in the package
  docs   [dir]   print Markdown reference generated from src/extension.ts
`

const frameworkRoot = join(import.meta.dir, '../..')
const vendorTypes = join(frameworkRoot, 'vendor/dupin.d.ts')
/** From a source checkout the package is not on npm yet, so depend on the checkout itself. */
const frameworkSpec = existsSync(join(frameworkRoot, '.git')) ? `file:${frameworkRoot}` : 'latest'

interface Pkg {
  name?: string
  source?: string
  dupin?: { main?: string }
  [key: string]: unknown
}

async function readPackage(dir: string): Promise<Pkg> {
  return JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as Pkg
}

function print(diagnostics: readonly Diagnostic[]): void {
  for (const d of diagnostics) {
    const where = d.field ? ` (${d.field})` : ''
    console.error(`${d.severity === 'error' ? 'error' : 'warn '} ${d.code}: ${d.message}${where}${d.hint ? `\n       hint: ${d.hint}` : ''}`)
  }
}

async function build(dir: string, minify = true) {
  const pkg = await readPackage(dir)
  const source = join(dir, pkg.source ?? 'src/extension.ts')
  const outfile = join(dir, pkg.dupin?.main ?? 'dist/main.js')
  const isExtension = /(^|\/)extension\.(ts|mts|js|mjs)$/.test(source)
  const result = await buildExtension({ ...(isExtension ? { extension: source } : { entry: source }), outfile, minify })
  return { pkg, result }
}

const templatesDir = join(import.meta.dir, '../../templates')

interface TemplateInfo {
  description: string
  keyword: string
  dupin: Record<string, unknown>
}

async function templateInfo(name: string): Promise<TemplateInfo | undefined> {
  const file = join(templatesDir, name, 'template.json')
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as TemplateInfo) : undefined
}

async function templateNames(): Promise<string[]> {
  return readdirSync(templatesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
}

async function create(dir: string, templateName = 'basic'): Promise<number> {
  const info = await templateInfo(templateName)
  if (!info) {
    console.error(`unknown template "${templateName}"; choose one of: ${(await templateNames()).join(', ')}`)
    return 1
  }
  const name = basename(resolve(dir)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64) || 'my-extension'
  if (existsSync(join(dir, 'package.json'))) {
    console.error(`${dir}/package.json already exists`)
    return 1
  }
  await mkdir(join(dir, 'src'), { recursive: true })
  await mkdir(join(dir, 'tests'), { recursive: true })
  for (const file of ['src/extension.ts', 'tests/extension.test.ts']) {
    const text = (await readFile(join(templatesDir, templateName, file), 'utf8')).replaceAll('__NAME__', name)
    await writeFile(join(dir, file), text)
  }
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    name,
    version: '0.1.0',
    type: 'module',
    keywords: ['dupin-extension'],
    source: 'src/extension.ts',
    scripts: { build: 'dupin-fw build', check: 'dupin-fw check', dev: 'dupin-fw dev', test: 'bun test', typecheck: 'tsc --noEmit' },
    dependencies: { '@dupin/framework': frameworkSpec },
    devDependencies: { '@types/bun': 'latest', typescript: '^5.9.0' },
    dupin: { title: name, keyword: info.keyword, main: 'dist/main.js', ...info.dupin },
  }, null, 2) + '\n')
  await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2023', lib: ['ES2023'], module: 'ESNext', moduleResolution: 'bundler', types: ['bun'], strict: true, verbatimModuleSyntax: true, erasableSyntaxOnly: true, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true },
    include: ['src', 'tests', 'dupin.d.ts'],
  }, null, 2) + '\n')
  await copyFile(vendorTypes, join(dir, 'dupin.d.ts'))
  console.log(`created ${dir} from the "${templateName}" template\n  cd ${dir} && bun install && bun run build`)
  return 0
}

async function check(dir: string): Promise<number> {
  const { pkg, result } = await build(dir)
  print(result.diagnostics)
  if (!result.ok) return 1
  const source = join(dir, pkg.source ?? 'src/extension.ts')
  const extension = /(^|\/)extension\.(ts|mts|js|mjs)$/.test(source)
    ? ((await import(source)) as { default?: Parameters<typeof generateDocs>[0] }).default
    : undefined
  const diagnostics = validateManifest(pkg, {
    ...(extension && { extension }),
    exports: result.exports,
    exists: (path) => existsSync(join(dir, path)),
  })
  print(diagnostics)
  const errors = diagnostics.filter((d) => d.severity === 'error').length
  console.log(`${errors ? 'FAIL' : 'ok'}: ${result.bytes} bytes, exports: ${result.exports.join(', ') || 'none'}`)
  return errors ? 1 : 0
}

async function dev(dir: string): Promise<number> {
  const run = async () => {
    const { result } = await build(dir)
    print(result.diagnostics)
    console.log(result.ok ? `built ${result.bytes} bytes` : 'build failed; keeping the previous output')
  }
  await run()
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(join(dir, 'src'), { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(run, 100)
  })
  console.log('watching src/ — Ctrl+C to stop')
  await new Promise(() => {})
  return 0
}

export async function main(argv: string[]): Promise<number> {
  const [command, arg] = argv
  const dir = resolve(arg ?? '.')
  switch (command) {
    case 'create': {
      const at = argv.indexOf('--template')
      return arg && !arg.startsWith('-') ? create(arg, at >= 0 ? argv[at + 1] : undefined) : (console.error(HELP), 1)
    }
    case 'build': {
      const { result } = await build(dir, true)
      print(result.diagnostics)
      if (result.ok) console.log(`built ${result.outfile} (${result.bytes} bytes)`)
      return result.ok ? 0 : 1
    }
    case 'check':
      return check(dir)
    case 'dev':
      return dev(dir)
    case 'types':
      await copyFile(vendorTypes, join(dir, 'dupin.d.ts'))
      console.log('updated dupin.d.ts')
      return 0
    case 'docs': {
      const mod = (await import(join(dir, 'src/extension.ts'))) as { default: Parameters<typeof generateDocs>[0] }
      console.log(generateDocs(mod.default))
      return 0
    }
    case 'test': {
      const proc = Bun.spawn(['bun', 'test'], { cwd: dir, stdio: ['inherit', 'inherit', 'inherit'] })
      return proc.exited
    }
    default:
      console.log(HELP)
      return command ? 1 : 0
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
