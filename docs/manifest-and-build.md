# Manifest and Build

A Dupin extension consists of a `package.json` containing a `dupin` **manifest**, plus a single JavaScript module that Dupin loads. Dupin reads the manifest as plain JSON before executing any code to determine how the extension is triggered and what `capabilities` it may request. This page documents the manifest schema, Dupin's consent model, the manifest helpers (`validateManifest`, `manifestFromExtension`, `generateDocs`), and `buildExtension`.

## A minimal package

```json
{
  "name": "word-count",
  "version": "0.1.0",
  "type": "module",
  "source": "src/extension.ts",
  "dupin": {
    "title": "Word Count",
    "keyword": "wc",
    "main": "dist/main.js"
  }
}
```

```ts
// src/extension.ts
import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search: ({ query }) => [row({ title: `${query.split(/\s+/u).length} words`, text: query })],
})
```

`bun run build` (`dupin-fw build`) bundles `src/extension.ts` into `dist/main.js`, and `dupin-fw check` builds and validates the manifest. Commit `dist/main.js`: Dupin installs extensions from Git without running a build step.

## Top-level `package.json` fields

Dupin reads three top-level keys outside `dupin`, and the framework reads `source`:

| Key | Required | Rule |
| --- | --- | --- |
| `name` | yes | Extension ID: 1–64 lowercase letters, digits, or hyphens (`^[a-z0-9-]{1,64}$`). Scoped names (`@scope/pkg`) are not allowed. |
| `version` | yes | 1–32 characters with no whitespace. |
| `keywords` | no | Include `"dupin-extension"` so `dupin ext search` can discover the repository. Added by `dupin-fw create`. |
| `source` | no | TypeScript entry point bundled into `dupin.main` by `dupin-fw build`. Ignored by Dupin itself. Defaults to `src/extension.ts`. |
| `dupin` | yes | The extension manifest (below). Other `package.json` keys (`scripts`, `dependencies`, etc.) are ignored by Dupin. |

## The `dupin` manifest

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `title` | `string` | required | Display name shown on the keyword chip and in Settings (1–80 characters). |
| `keyword` | `string` | required (see below) | Trigger word typed before a space (1–32 **UTF-8 bytes**, no whitespace). |
| `icon` | `string` | none | `sf:<name>` for an SF Symbol (1–64 ASCII letters, digits, and dots, such as `sf:puzzlepiece`), or a package-relative image path (`.png`, `.jpg`, `.jpeg`, `.svg`, `.pdf`, `.icns`). |
| `main` | `string` | `'main.js'` | Entry module exporting `search` or `items`. Must end in `.js`, `.mjs`, `.ts`, `.mts`, or `.tsx`. Conventionally `dist/main.js` for framework extensions. |
| `defaultSearch` | `boolean` | `false` | When `true`, includes `items` catalog entries in Dupin's main search alongside apps without exposing the query to your extension. |
| `emptyQuery` | `boolean` | `false` | When `true`, invokes `search` with `""` immediately after the keyword and space. Required for command extensions to show their command list. |
| `match` | `'fuzzy' \| 'words'` | `'fuzzy'` | Catalog matching mode: `fuzzy` ranks like apps; `words` retains items containing every typed word in catalog order. |
| `preferences` | `object` | none | Up to 16 user settings passed to every call. |
| `capabilities` | `object` | none | Maximum host permissions the extension may request. |
| `provides` | `object` | none | Filters and kind actions composable into Dupin's built-in sources (up to 8 filters and 8 actions per kind). |
| `shaders` | `object` | none | Up to 16 backdrop shaders (`{ "<name>": { "title": "...", "file": "shaders/x.wgsl" } }`; names of 1–64 lowercase letters, digits, or hyphens; files up to 32 KiB). |

Any other key inside `dupin` produces an `unknown-key` error.

### `keyword` and shader packs

`keyword` is required unless the package only defines `shaders`. A shader pack runs no code and may not set `main`, `defaultSearch`, `emptyQuery`, `match`, `preferences`, `capabilities`, or `provides`. (`validateManifest` allows a missing `keyword` when `dupin.shaders` is present; `dupin ext check` enforces the full shader-pack rules.) If a `keyword` conflicts with another command or extension, Dupin skips the extension and reports the conflict in Settings. Conflicts include a built-in command, a Dictionary alias, a web search keyword, or another extension.

### `emptyQuery` and commands

With `defineCommand`, an empty query renders the top-level command list. Because Dupin only calls `search` on an empty query when `emptyQuery` is `true`, command extensions should set `"emptyQuery": true`. Without it, a command extension looks dead until the user types a letter. `manifestFromExtension` sets this automatically when commands are present, and `validateManifest` emits an `empty-query` warning if it is missing. The `command` and `memo` templates already set `"emptyQuery": true`.

### `preferences`

Each entry is `{ title, type, default, ... }`:

| `type` | Extra fields | Value in `ctx.preferences` |
| --- | --- | --- |
| `checkbox` | `default: boolean` | `boolean` |
| `select` | `options: string[]`, `default: string` | One of `options` |
| `number` | `min`, `max`, `default` (numbers) | `number` within `[min, max]` |

Dupin has no string or secret preference type; keep secrets out of preferences. Declare preferences with `definePreferences(...)` and copy `.declarations` into `package.json` (or use `manifestFromExtension`); `validateManifest` catches drift as `preferences-mismatch`. See [Preferences, Storage, and Catalog](preferences-storage-catalog.md).

### `capabilities`

Extensions start with no host access. Each capability declared in `package.json` sets an upper bound; the user still grants or denies each scope individually (see [The consent model](#the-consent-model)).

| Capability | Shape | Limits and notes |
| --- | --- | --- |
| `http` | `[{ "origin": "https://api.github.com", "methods": ["GET"] }]` | Up to 32 entries. Lowercase `https://host[:port]` with no path and no `:443`. Methods: `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`. |
| `files` | `{ "notes": { "kind": "directory", "access": ["read", "list"], "path": "~/Notes" } }` | Up to 16 named scopes. `kind`: `file` or `directory`; `access`: `read` and/or `list`. `path` (absolute or `~/`) fixes the target; omit to let the user pick. |
| `exec` | `{ "sockets": { "program": "/usr/sbin/lsof", "args": ["-nP"], "output": true, "background": true } }` | Up to 16 named profiles. `args` templates accept `{input}` placeholders (one line each). `program` is an absolute path (or user-picked); `"@script:<name>": {}` references one of the user's script commands. `output` requests stdout and stderr; `outputBytes` (with `output`) caps each stream (default 64 KiB, max 1 MiB); `background` permits running during `search`; `sshAgent` hands a user-picked program `SSH_AUTH_SOCK`. |
| `storage` | `{ "quotaBytes": 1048576, "retentionDays": 30, "sync": false }` | Encrypted per-extension record store. `quotaBytes` required (1 byte–64 MiB); `retentionDays` 1–3,650; `sync: true` requests `storage:sync`. |
| `clipboard` | `["read", "write", "watch", "paste"]` | `paste` allows pasting into the frontmost app; without it, paste actions fall back to copying. |
| `dictionary` | `["lookup"]` | System dictionary lookup. |
| `calculator` | `["evaluate"]` | Expression evaluation. |
| `snippets` | `["write"]` | Modify user snippets (from user-triggered actions only). |
| `calendar` | `{ "access": ["read"], "pastDays": 0, "futureDays": 30 }` | Day counts: 0–366. |
| `contacts` | `["read"]` | Names, organizations, emails, and phone numbers. |
| `windows` | `["read", "arrange"]` | Lists displays and focused window; `arrange` moves windows (requires Accessibility). |
| `context` | `["frontmost", "document"]` | Frontmost app and active document when the panel opened. |
| `apps` | `["read", "control"]` | `control` hides, quits, and force-quits apps. |
| `audio` | `["read", "control"]` | Audio devices; `control` sets defaults, volume, and mute. |
| `bluetooth` | `["read", "connect"]` | Requires macOS Bluetooth permission. |
| `rows` | `{ "file": ["path"], "text": ["title", "text"] }` | Fields of Dupin's built-in row kinds (`text`, `url`, `file`, `app`) exposed to filters and kind actions. |
| `query` | `["read"]` | Query text beyond the keyword, for matchers and main search. |

`validateManifest` checks capability names and the shapes of `storage` and `http`. `dupin ext check` validates every field and reports the exact path (for example `dupin.capabilities.http[0].origin`).

::: tip Storage quota
`defineStorage` and the `memo` template default to `{ "storage": { "quotaBytes": 1048576 } }` (1 MiB). `quotaBytes` is what the user's disk will hold for your records; change it to what you need.
:::

## The consent model

Declaring a capability does not grant permission. Dupin enforces consent on every host call:

1. **Declarations are upper bounds.** Malformed, unknown, or out-of-range declarations cause Dupin to reject the package.
2. **Each resource is a separate scope.** Scopes are named individually in errors, Settings, and grant files (for example `http:https://api.github.com`, `files:notes`, `exec:git-status`, `script:open-in-zed`, `storage`, `storage:sync`, `clipboard:read`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts:read`, `windows:arrange`, `context:document`, `apps:control`, `audio:control`, `bluetooth:connect`, `rows:file`, `query`).
3. **Extensions with capabilities start disabled.** The first host request rejects with `disabled` and the panel offers **Turn on *Name*?**. Turning it on grants nothing.
4. **Each scope prompts once.** An undecided scope rejects with `needs-consent` and the panel shows **Allow *Name* to ...?** above the extension's rows; the user answers **Allow** or **Deny** (or **Request Access** for macOS TCC permissions such as Calendars, Contacts, Accessibility, Bluetooth, and clipboard reads).
5. **Grants are tied to package revisions.** Updating `package.json` or any module creates a new revision. Narrowed or unchanged scopes keep their grants; widened scopes prompt again; removed scopes are forgotten.
6. **Requests end with their call.** A request still running when its call ends asks nothing and stores nothing. Each request counts against its call's deadline: 2 seconds while the user types, 30 seconds for an action.

### While typing versus an action the user chose

Some host operations are allowed during `search` or view rendering; others require an explicit user action:

| Capability | Allowed while typing | Requires user action |
| --- | --- | --- |
| `http` | `GET`, `HEAD` | `POST`, `PUT`, `PATCH`, `DELETE` |
| `files` | `read`, `list` | — |
| `exec` | Profiles with `background: true` | All other profiles and scripts |
| `storage` | All operations (including writes) | — |
| `dictionary`, `calculator`, `calendar`, `contacts`, `context` | Reads | — |
| `windows` | `read` | `arrange` |
| `apps`, `audio`, `bluetooth` | `read` | `control`, `connect` |
| `snippets` | — | `write` |
| `clipboard` | `watch` | `read`, `write`, `paste` |

Calling an action-only operation during `search` rejects with `DupinError('needs-activation')`.

### Errors your code can branch on

Host requests reject with `sdk.DupinError` (always reference `sdk.DupinError` rather than importing from `'dupin'`; see [Gotchas](#gotchas)):

```ts
import { defineAction, toast } from '@dupin/framework'

const paste = defineAction({
  name: 'paste',
  title: 'Paste',
  async run({ sdk }) {
    try {
      return toast((await sdk.clipboard.readText()) ?? 'Nothing to paste')
    } catch (error) {
      if (error instanceof sdk.DupinError && error.code === 'needs-consent') {
        return toast(`Allow ${error.description} first`)
      }
      throw error
    }
  },
})
```

| `code` | Meaning |
| --- | --- |
| `needs-consent` | Scope is undecided, widened by a new revision, or awaiting macOS permission. `scope`, `description`, and `permission` identify what is needed. |
| `needs-activation` | Operation is only allowed from a user-triggered action. |
| `disabled` | Extension is disabled. |
| `revoked` | User revoked the scope or access changed mid-request. |
| `denied` | The user's configuration denies the scope. |
| `os-denied` | macOS denied the system permission. |
| `undeclared` | Scope is not declared in `package.json`. |
| `out-of-scope` | Request exceeds the declared bounds (wrong HTTP method, calendar range, off-screen window frame, etc.). |
| `quota-exceeded` | Storage write would exceed `quotaBytes`. |
| `invalid` | Malformed or out-of-range argument (for example, non-string `exec` input). |
| `too-many-calls` | More than 16 concurrent requests or 256 total requests in one call. |
| `too-large` | Request exceeds 2 MiB or response exceeds 4 MiB. |
| `unavailable` | Host service is unavailable (as in `dupin ext run` and `createTestClient`). |
| Service-specific | Such as `not-found`, `timeout`, `blocked-address`, `failed`. |

Consent is not simulated by `createTestClient`. To test `pending` or `deny` flows, write a fixture with `replies.consent` and run `dupin ext test` (see [Testing](testing.md#fixtures-for-dupin-ext-test)).

## `validateManifest`

```ts
import { validateManifest } from '@dupin/framework/manifest'

const diagnostics = validateManifest(pkg, {
  extension,                      // default export of src/extension.ts
  exports: ['search', 'actions'], // named exports of the built bundle
  exists: (path) => existsSync(join(dir, path)),
})
```

`validateManifest(pkg: unknown, options?: ValidateOptions): Diagnostic[]` never throws; it returns all diagnostics in order:

```ts
interface Diagnostic {
  severity: 'error' | 'warning'
  code: string
  message: string
  field?: string   // for example "dupin.keyword"
  hint?: string
}

interface ValidateOptions {
  extension?: ExtensionDefinition
  exports?: readonly string[]
  exists?: (path: string) => boolean
}
```

Checks run only when the corresponding option is provided (`extension` for definition checks, `exports` for export checks, `exists` for `main-missing`). Validation stops early on `invalid-package` or `missing-dupin`.

### Every diagnostic code

| Code | Severity | Cause | Fix |
| --- | --- | --- | --- |
| `invalid-package` | error | `pkg` is not an object. | Pass parsed `package.json`. |
| `invalid-name` | error | `name` does not match `^[a-z0-9-]{1,64}$`. | Use lowercase letters, digits, and hyphens only (no `@scope/`). |
| `invalid-version` | error | `version` missing, >32 chars, or contains whitespace. | Use a valid version string such as `0.1.0`. |
| `missing-dupin` | error | Missing `dupin` object. | Add the `dupin` manifest block. |
| `unknown-key` | error | A key inside `dupin` that is not one of the eleven known fields; `field` names it. | Remove or fix the key name. |
| `invalid-title` | error | `title` is not a string of 1–80 characters. | Provide a valid title. |
| `missing-keyword` | error | Neither `keyword` nor `shaders` is set. | Add `keyword`. |
| `invalid-keyword` | error | `keyword` is empty, has whitespace, is not a string, or exceeds 32 UTF-8 bytes (non-ASCII letters count for more than one). | Use a short ASCII word. |
| `invalid-main` | error | `main` does not end in `.js`, `.mjs`, `.ts`, `.mts`, or `.tsx`. | Point `main` at a valid module file. |
| `main-missing` | error | `exists(main)` returned `false`. | Run `bun run build` and ensure `dist/` is tracked. |
| `too-many-preferences` | error | More than 16 preferences. | Reduce to 16 or fewer. |
| `unknown-capability` | error | Capability name not in Dupin's 17 capabilities. | Check spelling against the capabilities table. |
| `invalid-storage` | error | `capabilities.storage` lacks a numeric `quotaBytes`. | Set `{ "quotaBytes": 1048576 }`. |
| `invalid-http-origin` | error | `http` entry `origin` does not start with `https://`. | Use an `https://` origin. |
| `storage-undeclared` | error | Extension uses `defineStorage()` without `capabilities.storage` (needs `extension`). | Add `capabilities.storage`. |
| `preferences-mismatch` | error | `dupin.preferences` differs (key order ignored) from `definePreferences().declarations` (needs `extension`). | Sync `dupin.preferences` with `.declarations`. |
| `empty-query` | warning | Extension has `commands` without `"emptyQuery": true` (needs `extension`). | Add `"emptyQuery": true`. |
| `missing-export` | error | Bundle `exports` is missing `search`, `actions`, `views`, or `items` required by `extension` (needs `extension` and `exports`). | Export the missing property or use the generated entry. |
| `no-entry` | error | `exports` has neither `search` nor `items` (needs `exports`). | Export `search` or `items`. |

### What it does not check

`validateManifest` is a fast pre-check, not a replacement for Dupin's validator. It does not validate `icon`, `match`, `defaultSearch`, individual preference schemas, HTTP method names, non-`storage`/`http` capability shapes, `provides`, or `shaders`. Always run `dupin ext check <dir>` before releasing.

`dupin-fw check` loads `src/extension.ts` (when the source filename is `extension.{ts,mts,js,mjs}`) and passes `extension`, `exports`, and `exists` to `validateManifest`, so from the CLI you get the structural checks, `main-missing`, `no-entry`, and the definition checks (`storage-undeclared`, `preferences-mismatch`, `empty-query`, `missing-export`). If the source file is not named `extension.*`, the definition is not loaded and those four do not run. You can also assert manifest consistency in unit tests:

```ts
import { expect, test } from 'bun:test'
import { validateManifest } from '@dupin/framework/manifest'
import pkg from '../package.json'
import extension from '../src/extension.ts'

test('manifest matches the definition', () => {
  expect(validateManifest(pkg, { extension }).filter((d) => d.severity === 'error')).toEqual([])
})
```

## `manifestFromExtension`

```ts
import { manifestFromExtension } from '@dupin/framework/manifest'

const dupin = manifestFromExtension(extension, {
  title: 'Translator',
  keyword: 'tr',
  main: 'dist/main.js',
  icon: 'sf:globe',
  emptyQuery: true,
  capabilities: {
    http: [{ origin: 'https://api.mymemory.translated.net', methods: ['GET'] }],
  },
})
```

`ManifestInit` accepts `{ title, keyword, main?, icon?, emptyQuery?, capabilities? }`:

- Copies `extension.preferences.declarations` into `preferences` when defined.
- Sets `emptyQuery: true` automatically when `extension.commands` is non-empty (pass `emptyQuery: false` to disable).
- Adds `capabilities.storage = { quotaBytes: 1048576 }` if `extension.storage` is defined and `capabilities.storage` is not provided.
- Never infers other capabilities from code and never writes `defaultSearch`, `match`, `provides`, or `shaders`.

## `generateDocs`

```ts
import { generateDocs } from '@dupin/framework/manifest'

const markdown = generateDocs(extension, 'Translator') // title defaults to extension.name
```

Returns a Markdown string derived from the definition, with these sections (each only when it has content):

1. `# <title>`.
2. `## Commands`: one `###` heading per command path (`memo add`), the command's description, and a table of its arguments with columns Argument (name plus `positional`, `--name`, `-s`, `rest`), Type, Required, Default, and Description. Subcommands follow their parent.
3. `## Actions`: one line per action, name and title.
4. `## Pages`: the names of views and forms.
5. `## Preferences`: key, title, type, and default.

`dupin-fw docs <dir>` prints it for `src/extension.ts`; pipe it into your README with `dupin-fw docs . > COMMANDS.md`.

## `buildExtension`

```ts
import { buildExtension } from '@dupin/framework/build'

const result = await buildExtension({
  extension: 'src/extension.ts',
  outfile: 'dist/main.js',
  minify: true,
})
if (!result.ok) console.error(result.diagnostics)
```

`buildExtension(options): Promise<BuildResult>` bundles an extension into a single ES module using `Bun.build` (`target: 'browser'`, `format: 'esm'`, `splitting: false`, `external: ['dupin']`). Only `dupin` stays external, because Dupin provides it at runtime.

### Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `entry` | `string` | none | Custom entry module exporting `search`, `actions`, etc. Ignored when `extension` is set. |
| `extension` | `string` | none | Module default-exporting a `defineExtension()` result; the entry is generated automatically. |
| `outfile` | `string` | required | Output path (parent directories are created automatically). |
| `minify` | `boolean` | `false` | Minify output (`dupin-fw build` and `check` pass `true`). |
| `sourcemap` | `boolean` | `false` | Write an external sourcemap to `<outfile>.map`; the bundle then ends with a `//# debugId=...` comment. The CLI never sets it. |

### Result

```ts
interface BuildResult {
  ok: boolean
  outfile: string
  bytes: number          // UTF-8 byte size of the bundle (0 on failure)
  exports: string[]      // named exports of the bundle
  diagnostics: Diagnostic[]
}
```

`outfile` is written only when `ok` is `true`, leaving any previous bundle intact on failure. If importing `extension` fails or the module has no default-exported object, `buildExtension` catches the error and returns `ok: false` with an `invalid-extension` diagnostic (`<path> must export a defineExtension() result as its default export`).

### The generated entry

When `extension` is passed, `buildExtension` writes a temporary `.dupin-entry-<pid>.ts` next to the source file, bundles it, and removes it in `finally`. The generated module looks like:

```ts
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from '/abs/path/to/src/extension.ts'

const adapter = createAdapter(extension, { host })

export const search = adapter.search
export const actions = adapter.actions
export const views = adapter.views
```

The export list is computed by importing your module in Bun and calling `createAdapter(definition)` once, so it contains exactly what the extension provides:

| Definition includes | Named export |
| --- | --- |
| `search` or at least one command | `search` |
| `catalog` or `native.items` | `items` |
| Any action, form, plugin action, or `native.actions` | `actions` |
| Any view, form, or `native.views` | `views` |
| `native.events` | `events` |
| `native.filters` | `filters` |

`entrySource(extensionPath)` is also exported from `@dupin/framework/build` and returns the generated text; it throws `"<path> must export a defineExtension() result as its default export"` when the module has no default-exported object.

### Which file name gets a generated entry

`dupin-fw build` and `check` inspect `source` in `package.json` (default `src/extension.ts`):

| Source filename | Behavior |
| --- | --- |
| `extension.ts`, `extension.mts`, `extension.js`, `extension.mjs` (in any directory) | Treated as an extension module (`buildExtension({ extension })`); entry is generated. |
| Anything else (`main.ts`, `index.ts`, etc.) | Treated as a custom entry (`buildExtension({ entry })`); must call `createAdapter(extension, { host })` and export Dupin's named exports itself. |

A hand-written entry looks like this:

```ts
// src/main.ts
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'

const adapter = createAdapter(extension, { host })
export const search = adapter.search
export const actions = adapter.actions
```

Use it when you need exports the generator does not know about, or when you port an extension that already has a `main.ts`.

### Rejected imports

After bundling, `buildExtension` scans the output and fails the build if anything other than relative code and `'dupin'` is imported. A failed build has `ok: false`, `bytes: 0`, and `exports: []`.

| Code | Cause | Fix |
| --- | --- | --- |
| `node-builtin` | Import of any Node built-in (`fs`, `node:fs`, `fs/promises`, `path/posix`, etc.) in your code or a dependency. One diagnostic per module. Built-ins are caught by a resolver plugin, so the failure appears even when a dependency only `require`s them lazily. | Use Dupin host services via `sdk` instead of Node APIs. |
| `unresolved-import` | Remaining non-`dupin` external import (for example a URL import such as `https://...`). | Bundle or remove the external import; only relative modules and `"dupin"` resolve at runtime. |
| `build-failed` | Bundler syntax error, missing file, or unresolved package (`Could not resolve: "left-pad". Maybe you need to "bun install"?`). One diagnostic per log message, no hint. | Check the error message or run `bun install`. |
| `no-output` | Bundler produced no entry module. | Report as a bug. |
| `invalid-extension` | `extension` module could not be imported or has no default-exported object. | Default-export the result of `defineExtension()`. |

### Determinism

Building the same sources twice gives byte-identical output (a test compares the `bytes` of two builds). The temporary entry filename, which contains the process ID, is resolved away and does not appear in the bundle. The CLI always minifies, which also removes the `// path` comments an unminified bundle carries (relative to the project root). Diffs of a committed `dist/main.js` are therefore meaningful, and CI can confirm the committed bundle is current by rebuilding and running `git diff --exit-code dist`. Build with the same Bun version in CI as locally: different bundler versions may print different code.

### Size

The entire public runtime API of `@dupin/framework` minifies to under 30 KiB (a test enforces it), so a minimal extension bundle is small. `dupin-fw check` prints the byte size.

## `source`, `main`, and committing `dist`

- `source` is the TypeScript input for `dupin-fw build`; `dupin.main` is where the bundle goes and what Dupin loads. Dupin ignores `source`.
- Dupin installs extensions from Git (`dupin ext install github:owner/repo`) without running any package manager or build scripts, so `dupin.main` must be committed; if it is missing, the install fails with a hint to build and commit. Keep `dist/` out of `.gitignore` (`dupin-fw create` does not write a `.gitignore`; if you add one, keep `dist/` tracked).
- Dupin's install checks enforce: valid `name` and `dupin` manifest; valid `main` file (not `.d.ts`); no symlinks, submodules, or `.git` directories; at most 1,024 files, 4 MiB per file, 16 MiB total; paths up to 512 bytes and 16 directories deep; the keyword is not already taken.
- Tag releases (for example `v1.0.0`); an install without a ref takes the newest version tag, else the default branch. Add the `dupin-extension` GitHub topic for discovery.
- `main` may also be TypeScript that Dupin runs as written (erasable syntax only), but that route cannot import `@dupin/framework` without bundling, so framework packages always ship the bundle.

## The QuickJS runtime

Dupin runs the module in QuickJS-ng, in a sandboxed process, with a fresh engine for every query, `items` call, view, action, and event:

- **Unavailable globals:** `Intl`, `TextEncoder`, timers (`setTimeout`, `setInterval`), `console`, `AbortSignal`, files, network, processes, and all Node APIs. Standard ES features (modules, `async`/`await`, `RegExp`, `Date`, `JSON`) are available, and everything else comes from the host module `dupin`: `http`, `files`, `exec`, `storage`, `clipboard`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts`, `windows`, `context`, `apps`, `audio`, `bluetooth`, `items`, `DupinError`, and `apiVersion` (5). The framework passes that module to handlers as `sdk`.
- **No cross-call state:** Module-level variables reset on every call. Persist state via `ctx.state`, `cursor`, or `storage`.
- **Imports:** Only relative modules of your own folder and `'dupin'` resolve at runtime. No bare package names, URLs, or absolute paths; that is why everything is bundled.

| Limit | Value |
| --- | --- |
| Timeout (`search`, `items`, compile) | 2 seconds |
| Timeout (action `run`) | 30 seconds |
| Heap | 16 MiB (64 MiB during compilation) |
| Stack | 512 KiB |
| Modules | 256 modules, 4 MiB |
| Promise jobs per call | 10,000 |
| Response size | 50 items / 256 KiB (`search`); 500 items / 1 MiB (`items`) |
| Catalog total | 10,000 items / 8 MiB per extension; 24 MiB across all extensions |
| Host requests | 16 concurrent, 256 per call, 2 MiB request / 4 MiB response |

A thrown error, a never-settling promise, an exhausted limit, or an invalid answer becomes a "*Name* failed" row; it never affects Dupin or other extensions. The framework's own helpers respect these rules: it counts UTF-8 bytes by hand (`byteLength`) instead of using `TextEncoder`, and `row()` throws early when a title passes 512 bytes, a subtitle 2,048, or an id 128, or when a row has more than 8 actions.

## How this relates to `dupin ext build`

Dupin's CLI includes `dupin ext build <dir>`, which bundles `source` with **Rolldown** (from the package's `node_modules/.bin/rolldown` or `PATH`; Dupin never downloads it) into `dupin.main`, using the same rules (one ES module, `dupin` external, Node built-ins fail). For `@dupin/framework` packages, use `dupin-fw build` (Bun) instead:

- `dupin-fw build` generates the adapter entry module with named exports; `dupin ext build` bundles `src/extension.ts` directly, leaving only a `default` export that Dupin cannot invoke.
- `dupin-fw build` does not require Rolldown. Running `dupin ext build` on a framework package without Rolldown fails with "Rolldown is neither in the package's node_modules nor on PATH, and `source` needs bundling".

For the same reason (`dupin ext dev` bundles with Rolldown when `source` is set), use `dupin-fw dev` instead of `dupin ext dev` to watch and rebuild `dist/main.js`. All `dupin ext` commands that read the built bundle (`check`, `run`, `test`, `render`, `types`, `install`) work normally. See [CLI](cli.md#recommended-workflow).

## Errors at a glance

| Source | Codes | Meaning |
| --- | --- | --- |
| `validateManifest` | See [Every diagnostic code](#every-diagnostic-code) | Manifest validation issues |
| `buildExtension` | `node-builtin`, `unresolved-import`, `build-failed`, `no-output`, `invalid-extension` | Bundle or extension loading failure |
| `entrySource` (direct call) | Throws `Error` | Module has no default-exported object or failed to import |
| `dupin ext check --json` | e.g. `invalid-manifest` with `field` and `hint` | Dupin's full host validation |

## Gotchas

- **Never import runtime values from `'dupin'` in `src/extension.ts`.** The generated entry, `buildExtension`, and `bun test` import `src/extension.ts` in Bun, which has no `'dupin'` package: the build fails with `Cannot find package 'dupin'`. Use `import type { ... } from 'dupin'` for types and access host services via `sdk` (`sdk.storage`, `sdk.exec`, `sdk.DupinError`, `sdk.items.invalidate()`). Only a hand-written entry file imports `* as host from 'dupin'`.
- **Top-level code in `extension.ts` runs in both Bun (at build time) and QuickJS (at runtime).** Avoid side effects and runtime-specific globals at module top level.
- **`keyword` is measured in UTF-8 bytes, not characters.** Multi-byte characters count for 2–4 bytes each toward the 32-byte limit; a 12-letter Japanese keyword is 36 bytes and is rejected.
- **A command extension needs `emptyQuery: true`** or its command list never shows.
- **`dupin ext check` loads `dist/main.js`; it does not rebuild.** Build first, or run `dupin-fw check`, which builds and then validates.
- **`defineExtension({ name })` is separate from `package.json`'s `name`.** Dupin uses `package.json`'s `name` as the extension ID.
- **`validateManifest` is a subset of Dupin's checks.** Always run `dupin ext check` before publishing.

## See also

- [CLI](cli.md)
- [Testing](testing.md)
- [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Migration](migration.md)
- [Compatibility](compatibility.md) and [Design Notes](design.md)
