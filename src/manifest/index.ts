import type { Manifest } from 'dupin'
import type { ArgSchema } from '../command/parser.ts'
import type { ExtensionDefinition } from '../core/extension.ts'

export interface Diagnostic {
  readonly severity: 'error' | 'warning'
  readonly code: string
  readonly message: string
  readonly field?: string
  readonly hint?: string
}

const MANIFEST_KEYS = new Set([
  'title', 'keyword', 'icon', 'main', 'defaultSearch', 'emptyQuery', 'match',
  'preferences', 'capabilities', 'provides', 'shaders',
])
const CAPABILITIES = new Set([
  'http', 'files', 'exec', 'storage', 'clipboard', 'dictionary', 'calculator', 'snippets',
  'calendar', 'contacts', 'windows', 'context', 'apps', 'audio', 'bluetooth', 'rows', 'query',
])
const MAIN = /\.(js|mjs|ts|mts|tsx)$/
const bytes = (s: string) => new TextEncoder().encode(s).length

export interface ValidateOptions {
  /** The definition the package ships, to check the manifest against. */
  readonly extension?: ExtensionDefinition<any, any, any>
  /** Names the built entry module exports. */
  readonly exports?: readonly string[]
  /** Whether a file exists relative to the package, for `main` and `icon`. */
  readonly exists?: (path: string) => boolean
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Check a package.json the way `dupin ext check` will, before Dupin does. */
export function validateManifest(pkg: unknown, options: ValidateOptions = {}): Diagnostic[] {
  const out: Diagnostic[] = []
  const error = (code: string, message: string, field?: string, hint?: string) =>
    out.push({ severity: 'error', code, message, ...(field && { field }), ...(hint && { hint }) })
  const warn = (code: string, message: string, field?: string, hint?: string) =>
    out.push({ severity: 'warning', code, message, ...(field && { field }), ...(hint && { hint }) })

  if (!isObject(pkg)) {
    error('invalid-package', 'package.json must be an object')
    return out
  }
  const { name, version, dupin } = pkg
  if (typeof name !== 'string' || !/^[a-z0-9-]{1,64}$/.test(name)) {
    error('invalid-name', 'name must be 1-64 lowercase letters, digits or hyphens', 'name')
  }
  if (typeof version !== 'string' || version.length < 1 || version.length > 32 || /\s/.test(version)) {
    error('invalid-version', 'version must be 1-32 characters without spaces', 'version')
  }
  if (!isObject(dupin)) {
    error('missing-dupin', 'package.json has no "dupin" manifest', 'dupin')
    return out
  }
  for (const key of Object.keys(dupin)) {
    if (!MANIFEST_KEYS.has(key)) error('unknown-key', `unknown manifest key "${key}"`, `dupin.${key}`)
  }
  if (typeof dupin.title !== 'string' || dupin.title.length < 1 || dupin.title.length > 80) {
    error('invalid-title', 'title must be 1-80 characters', 'dupin.title')
  }
  const keyword = dupin.keyword
  if (keyword === undefined) {
    if (!dupin.shaders) error('missing-keyword', 'keyword is required', 'dupin.keyword')
  } else if (typeof keyword !== 'string' || keyword === '' || /\s/.test(keyword) || bytes(keyword) > 32) {
    error('invalid-keyword', 'keyword must be 1-32 bytes without spaces', 'dupin.keyword')
  }
  const main = dupin.main ?? 'main.js'
  if (typeof main !== 'string' || !MAIN.test(main)) {
    error('invalid-main', 'main must end in .js, .mjs, .ts, .mts or .tsx', 'dupin.main')
  } else if (options.exists && !options.exists(main)) {
    error('main-missing', `main "${main}" does not exist`, 'dupin.main', 'run the build and commit its output')
  }
  if (isObject(dupin.preferences) && Object.keys(dupin.preferences).length > 16) {
    error('too-many-preferences', 'at most 16 preferences', 'dupin.preferences')
  }
  const capabilities = isObject(dupin.capabilities) ? dupin.capabilities : {}
  for (const key of Object.keys(capabilities)) {
    if (!CAPABILITIES.has(key)) error('unknown-capability', `unknown capability "${key}"`, `dupin.capabilities.${key}`)
  }
  const storage = capabilities.storage
  if (storage !== undefined && !(isObject(storage) && typeof storage.quotaBytes === 'number')) {
    error('invalid-storage', 'storage needs a numeric quotaBytes', 'dupin.capabilities.storage')
  }
  if (Array.isArray(capabilities.http)) {
    for (const entry of capabilities.http as { origin?: unknown }[]) {
      if (typeof entry?.origin !== 'string' || !entry.origin.startsWith('https://')) {
        error('invalid-http-origin', 'http origins must be https://…', 'dupin.capabilities.http')
      }
    }
  }

  const ext = options.extension
  if (ext) {
    if (ext.storage && !storage) {
      error('storage-undeclared', 'the extension uses typed storage but declares no storage capability', 'dupin.capabilities.storage', 'add { "storage": { "quotaBytes": 1048576 } }')
    }
    if (ext.preferences && JSON.stringify(sortKeys(ext.preferences.declarations)) !== JSON.stringify(sortKeys(dupin.preferences ?? {}))) {
      error('preferences-mismatch', 'dupin.preferences differs from definePreferences()', 'dupin.preferences', 'paste preferences.declarations into package.json')
    }
    if (ext.commands?.length && dupin.emptyQuery !== true) {
      warn('empty-query', 'commands list themselves on an empty query only when emptyQuery is true', 'dupin.emptyQuery')
    }
  }
  if (options.exports) {
    const have = new Set(options.exports)
    const need = (feature: string, ...names: string[]) => {
      for (const n of names) if (!have.has(n)) error('missing-export', `the extension uses ${feature} but the entry does not export "${n}"`, undefined, `export const ${n} = adapter.${n}`)
    }
    if (ext?.search || ext?.commands?.length) need('search', 'search')
    if (ext?.actions?.length || ext?.forms?.length) need('actions', 'actions')
    if (ext?.views?.length || ext?.forms?.length) need('views', 'views')
    if (ext?.catalog) need('a catalog', 'items')
    if (!have.has('search') && !have.has('items')) error('no-entry', 'the entry must export search or items')
  }
  return out
}

function sortKeys(value: unknown): unknown {
  if (!isObject(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]))
}

export interface ManifestInit {
  readonly title: string
  readonly keyword: string
  readonly main?: NonNullable<Manifest['main']>
  readonly icon?: string
  readonly emptyQuery?: boolean
  readonly capabilities?: Manifest['capabilities']
}

/** Build the `dupin` block for package.json from the definition, so preferences are written once. */
export function manifestFromExtension(ext: ExtensionDefinition<any, any, any>, init: ManifestInit): Manifest {
  const capabilities = { ...init.capabilities }
  if (ext.storage && !capabilities.storage) capabilities.storage = { quotaBytes: 1048576 }
  return {
    title: init.title,
    keyword: init.keyword,
    ...(init.main && { main: init.main }),
    ...(init.icon && { icon: init.icon as never }),
    ...((init.emptyQuery ?? Boolean(ext.commands?.length)) && { emptyQuery: true }),
    ...(ext.preferences && { preferences: ext.preferences.declarations }),
    ...(Object.keys(capabilities).length && { capabilities }),
  }
}

const cell = (text: string | undefined) => (text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')

/** Markdown reference for an extension's commands, actions, views and preferences, from its definition. */
export function generateDocs(ext: ExtensionDefinition<any, any, any>, title = ext.name): string {
  const lines = [`# ${title}`, '']
  const commands = (list: NonNullable<ExtensionDefinition['commands']>, path: string[] = []): void => {
    for (const c of list) {
      const full = [...path, c.name]
      lines.push(`### \`${full.join(' ')}\``, '', c.description ?? '', '')
      const args = Object.entries(c.args as ArgSchema)
      if (args.length) {
        lines.push('| Argument | Type | Required | Default | Description |', '| --- | --- | --- | --- | --- |')
        for (const [name, a] of args) {
          const flags = [a.positional ? 'positional' : `--${name}`, a.short ? `-${a.short}` : '', a.rest ? 'rest' : ''].filter(Boolean).join(' ')
          lines.push(`| \`${name}\` (${flags}) | ${a.type} | ${a.required ? 'yes' : 'no'} | ${a.default === undefined ? '' : `\`${String(a.default)}\``} | ${cell(a.description)} |`)
        }
        lines.push('')
      }
      commands(c.commands ?? [], full)
    }
  }
  if (ext.commands?.length) {
    lines.push('## Commands', '')
    commands(ext.commands)
  }
  if (ext.actions?.length) {
    lines.push('## Actions', '', ...ext.actions.map((a) => `- \`${a.name}\` — ${a.title}`), '')
  }
  if (ext.forms?.length || ext.views?.length) {
    lines.push('## Pages', '', ...[...(ext.views ?? []), ...(ext.forms ?? [])].map((v) => `- \`${v.name}\``), '')
  }
  if (ext.preferences) {
    lines.push('## Preferences', '', '| Key | Title | Type | Default |', '| --- | --- | --- | --- |')
    for (const [key, p] of Object.entries(ext.preferences.declarations)) {
      const spec = p as { title: string; type: string; default: unknown }
      lines.push(`| \`${key}\` | ${cell(spec.title)} | ${spec.type} | \`${String(spec.default)}\` |`)
    }
    lines.push('')
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
