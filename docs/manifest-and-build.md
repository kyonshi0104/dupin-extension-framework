# Manifest and build

A Dupin extension is a folder with a `package.json` whose `dupin` key is the **manifest**, plus one JavaScript module that Dupin loads. The manifest is read as plain JSON before any code runs; it says how the extension is invoked and, through `capabilities`, the most it may ever do. This page covers every manifest field, the consent model that sits on top of `capabilities`, the helpers the framework offers for keeping the manifest honest (`validateManifest`, `manifestFromExtension`, `generateDocs`), and `buildExtension`, which turns your TypeScript into the single ES module Dupin runs.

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

`bun run build` (that is, `dupin-fw build`) bundles `src/extension.ts` into `dist/main.js`; `dupin-fw check` builds and validates the manifest. Commit `dist/main.js`: Dupin installs from Git and never runs a build.

## Top-level `package.json` fields

Dupin reads three keys outside `dupin`, and the framework adds one.

| Key | Required | Rule |
| --- | --- | --- |
| `name` | yes | The extension's id: 1-64 lowercase letters, digits or hyphens (`^[a-z0-9-]{1,64}$`). No npm scopes, so `@scope/pkg` is invalid. |
| `version` | yes | 1-32 characters, no whitespace. |
| `keywords` | no | Include `"dupin-extension"` so GitHub discovery (`dupin ext search`) lists the repository. `dupin-fw create` writes it. |
| `source` | no | The TypeScript entry that `dupin-fw build` (and `dupin ext build`) bundles into `dupin.main`. Dupin itself ignores it. Defaults to `src/extension.ts` in `dupin-fw build`. |
| `dupin` | yes | The manifest, below. Every other key (`scripts`, `dependencies`, ...) is ignored by Dupin. |

## The `dupin` manifest

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `title` | string | required | Shown on the keyword chip and in Settings. 1-80 characters. |
| `keyword` | string | required (see below) | What the user types, then a space, to reach the extension. 1-32 **bytes**, no whitespace. |
| `icon` | string | none | `sf:` plus an SF Symbol name (1-64 ASCII letters, digits and dots, for example `sf:puzzlepiece`), or an image file inside the package (`.png`, `.jpg`, `.jpeg`, `.svg`, `.pdf`, `.icns`). |
| `main` | string | `main.js` | The module that exports `search` or `items`. Must end in `.js`, `.mjs`, `.ts`, `.mts` or `.tsx`. With the framework this is the build output, conventionally `dist/main.js`. |
| `defaultSearch` | boolean | `false` | `true` lists the `items` catalogue in the main search too, ranked with apps, without the extension seeing what is typed there. |
| `emptyQuery` | boolean | `false` | `true` calls `search` with an empty query as soon as the keyword is typed. Needed for a command extension to show its command list (see below). |
| `match` | `'fuzzy'` \| `'words'` | `'fuzzy'` | How the `items` catalogue is matched. `fuzzy` ranks like apps; `words` keeps items that contain every typed word, in catalogue order, as a history is searched. |
| `preferences` | object | none | Up to 16 choices that every call receives. See below. |
| `capabilities` | object | none | The most the extension may do. See below. |
| `provides` | object | none | Filters and kind actions that the user's `[advanced]` config may compose into Dupin's own sources. Up to 8 filters and 8 actions per kind. |
| `shaders` | object | none | Up to 16 backdrop shaders: `{ "<name>": { "title": "...", "file": "shaders/x.wgsl" } }`, names of 1-64 lowercase letters, digits or hyphens, files up to 32 KiB. |

Any other key inside `dupin` is an error (`unknown-key`).

### `keyword` and shader packs

`keyword` is required unless the package only contributes `shaders`. A package without a keyword is a **shader pack**: it runs no code, so it needs no `main` and may not set `main`, `defaultSearch`, `emptyQuery`, `match`, `preferences`, `capabilities` or `provides`. `validateManifest` accepts a missing keyword when `dupin.shaders` is present; it does not enforce the "no code keys" half of that rule, Dupin's own `dupin ext check` does. A keyword that another command already uses (a built-in, a Dictionary alias, a web search keyword, another extension) makes Dupin skip the extension and report it in Settings.

### `emptyQuery` and commands

With `defineCommand`, an empty query lists the commands. Dupin only calls `search` for an empty query when `emptyQuery` is `true`, so a command extension without it looks dead until the user types a letter. `manifestFromExtension` sets it for you whenever the definition has `commands`, and `validateManifest` warns (`empty-query`) when it is missing. The `command` and `memo` templates already set `"emptyQuery": true`.

### `preferences`

Each entry is `{ title, type, default, ... }` with `type` one of:

| `type` | Extra fields | Value in `ctx.preferences` |
| --- | --- | --- |
| `checkbox` | `default: boolean` | `boolean` |
| `select` | `options: string[]`, `default: string` | one of `options` |
| `number` | `min`, `max`, `default` (numbers) | `number` within range |

There is no string or secret type; keep secrets out of preferences. Write the declarations once with `definePreferences(...)` and paste its `.declarations` into `package.json` (or generate the block with `manifestFromExtension`); `validateManifest` then reports any drift between the two as `preferences-mismatch`. More in [Preferences, storage, catalog](preferences-storage-catalog.md).

### `capabilities`

An extension reaches nothing on its own. Each capability below is declared statically and is a *ceiling*: the user still has to allow every scope (see [the consent model](#the-consent-model)).

| Capability | Shape | Limits and notes |
| --- | --- | --- |
| `http` | `[{ "origin": "https://api.github.com", "methods": ["GET"] }]` | Up to 32 entries. Origins are lowercase `https://host[:port]` with no path and no `:443`. Methods from `GET HEAD POST PUT PATCH DELETE`. |
| `files` | `{ "notes": { "kind": "directory", "access": ["read", "list"], "path": "~/Notes" } }` | Up to 16 named scopes. `kind` is `file` or `directory`; `access` is `read` and/or `list`. `path` (absolute or under `~/`) fixes the target; without it the user picks one. |
| `exec` | `{ "sockets": { "program": "/usr/sbin/lsof", "args": ["-nP"], "output": true, "background": true } }` | Up to 16 named profiles. `args` is a template whose `{input}` placeholders take one line of text each. `program` is an absolute path (or the user picks one); `"@script:<name>": {}` refers to one of the user's script commands. `output` asks for stdout and stderr; `outputBytes` (with `output`) caps each stream, 64 KiB by default and 1 MiB at most; `background` lets the profile run while the user types; `sshAgent` hands a picked program `SSH_AUTH_SOCK`. |
| `storage` | `{ "quotaBytes": 1048576, "retentionDays": 30, "sync": false }` | Encrypted records private to the package. `quotaBytes` is required (1 byte to 64 MiB). `retentionDays` is 1-3650. `sync: true` asks for `storage:sync`. |
| `clipboard` | `["read", "write", "watch", "paste"]` | `paste` lets a row's `paste` action paste into the front app; without it Dupin copies. |
| `dictionary` | `["lookup"]` | |
| `calculator` | `["evaluate"]` | |
| `snippets` | `["write"]` | Change the user's snippets, from an action the user chose. |
| `calendar` | `{ "access": ["read"], "pastDays": 0, "futureDays": 30 }` | Both day counts are 0-366. |
| `contacts` | `["read"]` | Names, organisations, emails and phone numbers. |
| `windows` | `["read", "arrange"]` | `read` lists displays and the focused window; `arrange` moves it. Needs Accessibility. |
| `context` | `["frontmost", "document"]` | The app in front, and the file its window showed, when the panel opened. |
| `apps` | `["read", "control"]` | `control` hides, quits and force-quits apps. |
| `audio` | `["read", "control"]` | Sound outputs and inputs; `control` chooses defaults and sets volume or mute. |
| `bluetooth` | `["read", "connect"]` | Needs macOS Bluetooth access. |
| `rows` | `{ "file": ["path"], "text": ["title", "text"] }` | Fields of Dupin's own row kinds (`text`, `url`, `file`, `app`) that your filters and kind actions may receive. |
| `query` | `["read"]` | What is typed beyond the keyword, for matchers and the main search. |

`validateManifest` checks the names of the capabilities and the shapes of `storage` and `http`; Dupin's `dupin ext check` validates every field and reports the exact path (for example `dupin.capabilities.http[0].origin`).

::: tip The storage quota
`quotaBytes` is what the user's disk will hold for your records. The framework's memo template and the `defineStorage` helper both assume `{ "storage": { "quotaBytes": 1048576 } }` (1 MiB); change it to what you need.
:::

## The consent model

Declaring a capability does not grant it. Dupin checks every host request against the declaration, the version the user allowed and the user's choices.

1. **A declaration is the most an extension can get.** Anything malformed, unknown or out of range rejects the package with a diagnostic naming the field.
2. **Each item is its own scope.** One origin, one named folder, one exec profile. A scope's name is how errors, Settings and grant files refer to it: `http:https://api.github.com`, `files:notes`, `exec:git-status`, `script:open-in-zed`, `storage`, `storage:sync`, `clipboard:read`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts:read`, `windows:arrange`, `context:document`, `apps:control`, `audio:control`, `bluetooth:connect`, `rows:file`, `query`.
3. **The extension starts off.** An extension that declares capabilities is off until the user turns it on; its first request fails with `disabled` and the panel offers **Turn on *Name*?**. Turning it on grants nothing.
4. **Each scope asks once.** A request for an undecided scope fails with `needs-consent` and the panel shows **Allow *Name* to ...?** above the extension's rows. The user answers **Allow** or **Deny**. A request that needs macOS access (Calendars, Contacts, Accessibility, Bluetooth, clipboard reads) offers **Request Access** instead.
5. **Choices belong to a version.** Any change to `package.json` or a module is a new revision. A revision that declares a scope no wider keeps the choice; one that widens it asks again; one that drops it forgets it.
6. **Requests end with their call.** A request still running when its call ends asks nothing and stores nothing.

### While typing versus an action the user chose

Some capabilities are usable while the user types (a query is running), others only from an action the user explicitly chose (an Enter on a row):

| Capability | While typing | Needs an action the user chose |
| --- | --- | --- |
| `http` | `GET`, `HEAD` | any other method |
| `files` | read, list | |
| `exec` | profiles with `background: true` | any other program or script |
| `storage` | everything, writes included | |
| `dictionary`, `calculator`, `calendar`, `contacts`, `context` | reads | |
| `windows` | reading | moving a window |
| `apps`, `audio`, `bluetooth` | reading | control, connect |
| `snippets` | | changing snippets |
| `clipboard` | watching | reading, writing, pasting |

A call attempted in the wrong phase fails with `needs-activation`.

### Errors your code can branch on

A failed host request rejects with a `DupinError` whose `code` you can test. Use `sdk.DupinError` (not an import of `dupin`, see [gotchas](#gotchas)):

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
| `needs-consent` | The scope is undecided, a revision widened it, or macOS has not been asked. Dupin shows the request in the panel. `scope`, `description` and `permission` on the error say what is missing. |
| `needs-activation` | Only an action the user chose may do this. |
| `disabled` | The extension is off. |
| `revoked` | The user revoked the scope, or its access changed while the request ran. |
| `denied` | The user's configuration denies the scope. |
| `os-denied` | macOS denied the access. |
| `undeclared` | The package does not declare this scope (an origin it never listed). |
| `out-of-scope` | The request goes beyond the declaration: another method, a wider calendar window, a window frame off every display. |
| `quota-exceeded` | A storage write would pass `quotaBytes`. |
| `invalid` | An argument is malformed or out of range, for example a non-text `exec` input. |
| `too-many-calls` | More than 16 requests wait at once, or one call made more than 256. |
| `too-large` | A request or result exceeds 2 MiB out or 4 MiB back. |
| `unavailable` | No service answers here, as in `dupin ext run` and in the framework's test host. |
| service codes | For example `not-found`, `timeout`, `blocked-address`, `failed`. |

A request counts against its call's deadline: 2 seconds while the user types, 30 seconds for an action.

Consent is not simulated by `createTestClient`. To see how your extension behaves while a scope is `pending` or `deny`, write a fixture with `replies.consent` and replay it with `dupin ext test` (see [Testing](testing.md#fixtures-for-dupin-ext-test)).

## `validateManifest`

```ts
import { validateManifest } from '@dupin/framework/manifest'

const diagnostics = validateManifest(pkg, {
  extension,                      // the default export of src/extension.ts
  exports: ['search', 'actions'], // names the built entry exports
  exists: (path) => existsSync(join(dir, path)),
})
```

Signature: `validateManifest(pkg: unknown, options?: ValidateOptions): Diagnostic[]`. It never throws; it returns every problem it finds, in order.

```ts
interface Diagnostic {
  severity: 'error' | 'warning'
  code: string
  message: string
  field?: string   // for example "dupin.keyword"
  hint?: string
}

interface ValidateOptions {
  extension?: ExtensionDefinition   // check the manifest against the definition
  exports?: readonly string[]       // names the built entry module exports
  exists?: (path: string) => boolean // for `main`
}
```

Each check runs only when the information is available: the definition checks need `extension`, the entry checks need `exports`, and `main-missing` needs `exists`. After `invalid-package` and `missing-dupin` it stops, because nothing else can be checked.

### Every diagnostic code

| Code | Sev. | Cause | Fix |
| --- | --- | --- | --- |
| `invalid-package` | error | `pkg` is not an object. | Pass the parsed `package.json`. |
| `invalid-name` | error | `name` is not 1-64 lowercase letters, digits or hyphens. | Rename; no uppercase, spaces, underscores or `@scope/`. |
| `invalid-version` | error | `version` missing, empty, over 32 characters or contains whitespace. | Use something like `0.1.0`. |
| `missing-dupin` | error | No `dupin` object. | Add the manifest. |
| `unknown-key` | error | A key inside `dupin` that is not one of the eleven known fields. `field` names it. | Remove or fix the typo. |
| `invalid-title` | error | `title` is not a string of 1-80 characters. | Shorten or add it. |
| `missing-keyword` | error | No `keyword` and no `shaders`. | Add `keyword`. |
| `invalid-keyword` | error | `keyword` is empty, contains whitespace, is not a string, or exceeds 32 **bytes** (non-ASCII letters count for more than one). | Use a short ASCII word. |
| `invalid-main` | error | `main` does not end in `.js`, `.mjs`, `.ts`, `.mts` or `.tsx`. | Point it at the module. |
| `main-missing` | error | `exists(main)` is false. Hint: run the build and commit its output. | `bun run build`; make sure `dist/` is not git-ignored. |
| `too-many-preferences` | error | More than 16 preferences. | Remove some. |
| `unknown-capability` | error | A capability name outside the 17 known ones. | Fix the name (see the table above). |
| `invalid-storage` | error | `storage` is not an object with a numeric `quotaBytes`. | `{ "quotaBytes": 1048576 }`. |
| `invalid-http-origin` | error | An `http` entry whose `origin` is not a string starting with `https://`. | Use `https://host`. |
| `storage-undeclared` | error | The definition has `defineStorage()` storage but there is no `capabilities.storage`. Needs `extension`. | Add `{ "storage": { "quotaBytes": 1048576 } }`. |
| `preferences-mismatch` | error | `dupin.preferences` differs (key order ignored) from `definePreferences().declarations`. Needs `extension`. | Paste `declarations` into `package.json`. |
| `empty-query` | **warning** | The definition has `commands` and `emptyQuery` is not `true`. Needs `extension`. | Set `"emptyQuery": true`. |
| `missing-export` | error | The definition uses search/commands, actions/forms, views/forms or a catalog, but `exports` lacks `search`, `actions`, `views` or `items` respectively. Needs `extension` and `exports`. | Export it, or use the generated entry. |
| `no-entry` | error | `exports` has neither `search` nor `items`. Needs `exports`. | Export one of them. |

### What it does not check

`validateManifest` is a fast, framework-side pre-check, not a replacement for Dupin. It does not validate `icon`, `match`, `defaultSearch`, the shape of individual preferences, the contents of the capabilities other than `storage` and `http` origins, HTTP method names, `provides` or `shaders`. Run `dupin ext check <dir>` for the full validation.

The `dupin-fw check` command loads `src/extension.ts` and calls `validateManifest` with `extension`, `exports` and `exists`, so from the CLI you get the structural checks, `main-missing`, `no-entry` and the definition checks (`storage-undeclared`, `preferences-mismatch`, `empty-query`, `missing-export`). If your source file is not named `extension.ts` the definition is not loaded and those four do not run. You can also assert the same in a test, which keeps the check in CI:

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

manifestFromExtension(extension, {
  title: 'Translator',
  keyword: 'tr',
  main: 'dist/main.js',
  icon: 'sf:globe',
  emptyQuery: true,
  capabilities: { http: [{ origin: 'https://api.mymemory.translated.net', methods: ['GET'] }] },
})
```

It returns the `dupin` block, so preferences are written once. `ManifestInit` is `{ title, keyword, main?, icon?, emptyQuery?, capabilities? }`.

- `preferences` comes from `extension.preferences.declarations` when the definition has preferences.
- `emptyQuery` defaults to `true` when the definition has `commands`; pass `emptyQuery: false` to force it off. When there are no commands it is only written if you pass `true`.
- If the definition uses `defineStorage()` and you did not declare `storage`, it adds `{ quotaBytes: 1048576 }`. An explicit `capabilities.storage` is kept as given.
- It never infers other capabilities from your code: permissions are declared explicitly. It also never writes `defaultSearch`, `match`, `provides` or `shaders`.

Paste the result into `package.json` once, or print it from a script. A typical guard is the test above, which turns drift into a failing build.

## `generateDocs`

```ts
import { generateDocs } from '@dupin/framework/manifest'

generateDocs(extension, 'Translator') // title defaults to extension.name
```

Returns a Markdown string, derived from the definition, with these sections (each only when it has content):

1. `# <title>`.
2. `## Commands`: one `###` heading per command path (`memo add`), the command's description, and a table of its arguments with columns Argument (name plus `positional`, `--name`, `-s`, `rest`), Type, Required, Default and Description. Subcommands follow their parent.
3. `## Actions`: one line per action, name and title.
4. `## Pages`: the names of views and forms.
5. `## Preferences`: key, title, type and default.

`dupin-fw docs <dir>` prints it for `src/extension.ts`. Pipe it into your README: `bun src/cli/main.ts docs . > COMMANDS.md`.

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

`buildExtension(options): Promise<BuildResult>` bundles an extension into the single ES module Dupin loads, using `Bun.build` with `target: 'browser'`, `format: 'esm'` and no code splitting. Only `dupin` stays external, because Dupin provides it at runtime.

### Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `entry` | string | none | A module that already exports the adapter's named exports (`search`, `actions`, ...). Use this or `extension`. |
| `extension` | string | none | A module that default-exports `defineExtension(...)`. The entry is generated for it. When given, `entry` is ignored. |
| `outfile` | string | required | Where to write the bundle. The directory is created if needed. |
| `minify` | boolean | `false` | Minify the output. `dupin-fw build` and `check` always pass `true`. |
| `sourcemap` | boolean | `false` | Also write `<outfile>.map` next to the bundle. The bundle then ends with a `//# debugId=...` comment. The CLI never sets it. |

### Result

```ts
interface BuildResult {
  ok: boolean
  outfile: string
  bytes: number          // UTF-8 size of the bundle, 0 when the build failed
  exports: string[]      // named exports of the bundle, for example ['actions', 'search']
  diagnostics: Diagnostic[]
}
```

Nothing is written to `outfile` unless `ok` is `true`, so a failed build leaves the previous output intact. A build that throws before bundling (see `entrySource` below) rejects instead of returning diagnostics.

### The generated entry

With `extension`, the framework generates a temporary module next to your source, `.dupin-entry-<pid>.ts`, bundles it, and removes it. For an extension that provides `search`, `actions` and `views`, it is equivalent to:

```ts
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from '/abs/path/to/src/extension.ts'

const adapter = createAdapter(extension, { host })

export const search = adapter.search
export const actions = adapter.actions
export const views = adapter.views
```

The export list is computed by importing your module in Bun and calling `createAdapter(definition)` once, so it contains **exactly** what the extension provides:

| Definition has | Export |
| --- | --- |
| `search` or at least one command | `search` |
| `catalog`, or `native.items` | `items` |
| any action, form, plugin action or `native.actions` | `actions` |
| any view, form or `native.views` | `views` |
| `native.events` | `events` |
| `native.filters` | `filters` |

`entrySource(extensionPath)` is exported too and returns that text; it throws `"<path> must export a defineExtension() result as its default export"` when the module has no default-exported object.

### Which file name gets a generated entry

`dupin-fw build` and `check` read `source` from `package.json` (default `src/extension.ts`) and decide by file name:

| Source file name | Treated as |
| --- | --- |
| `extension.ts`, `extension.mts`, `extension.js`, `extension.mjs` (in any directory) | An extension module: `buildExtension({ extension })`, entry generated. |
| anything else (`main.ts`, `index.ts`, ...) | Your own entry: `buildExtension({ entry })`. It must export `search`, `actions`, ... itself, typically by calling `createAdapter(extension, { host })`. |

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

After bundling, the framework inspects the output and fails the build when anything other than relative code and `dupin` is imported.

| Code | When | Hint |
| --- | --- | --- |
| `node-builtin` | Any import of a Node built-in: `fs`, `node:fs`, subpaths such as `fs/promises` or `path/posix`, in your code or in a dependency. One diagnostic per module. | Dupin extensions have no Node APIs; use the host services. |
| `unresolved-import` | The bundled output still imports something other than `dupin` that the bundler left alone, for example a URL import (`https://...`). | Only relative modules and `"dupin"` resolve at runtime. |
| `build-failed` | The bundler reported an error: a syntax error, a missing file, or a package it cannot resolve (`Could not resolve: "left-pad". Maybe you need to "bun install"?`). One diagnostic per log message, no hint. | Read the message; run `bun install` for a missing dependency. |
| `no-output` | The bundler produced no entry module. | Report it; this should not happen. |
| `invalid-extension` | With `extension`, the module has no default export, or it is not an object (`<path> must export a defineExtension() result as its default export`). | Default-export the result of `defineExtension()`. |

Built-ins are caught by a resolver plugin, so the failure appears even when a dependency only `require`s them lazily. The result has `ok: false`, `bytes: 0` and `exports: []`.

### Determinism

Building the same sources twice gives byte-identical output (a test compares the `bytes` of two builds). The temporary entry's name, which contains the process ID, is resolved away and does not appear in the bundle. The CLI always minifies, which also removes the `// path` comments an unminified bundle carries (those are relative to the project root). That makes diffs of a committed `dist/main.js` meaningful, and lets CI confirm the committed bundle is current by rebuilding and running `git diff --exit-code dist`. Build with the same Bun version in CI as locally: different bundler versions may print different code.

### Size

The whole public runtime API of the framework minifies to under 30 KiB (a test enforces it), so a minimal extension bundle is small. `dupin-fw check` prints the byte size.

## `source`, `main` and committing `dist`

- `source` is the TypeScript entry for the bundler; `dupin.main` is where the bundle goes, and what Dupin loads. Dupin ignores `source`.
- Dupin installs an extension from a Git repository (`dupin ext install github:owner/repo`) and **never runs anything from it**: no package manager, no scripts, no build. Whatever `dupin.main` points at must be committed. If it is missing, the install fails with a hint to build and commit.
- Do not git-ignore `dist/`. `dupin-fw create` does not write a `.gitignore`; if you add one, keep `dist/` tracked.
- An install checks: valid `dupin` key and `name`; `main` is a `.js`, `.mjs`, `.ts`, `.mts` or `.tsx` file (not a declaration file); no symbolic links, submodules or `.git` folders; at most 1,024 files, 4 MiB per file and 16 MiB in all, paths up to 512 bytes and 16 folders deep; the keyword is not already taken.
- Tag releases (`v1.0.0`); an install without a ref takes the newest version tag, else the default branch. Add the `dupin-extension` GitHub topic for discovery.
- `main` may also be TypeScript that Dupin runs as written (erasable syntax only), but that route cannot import `@dupin/framework` without bundling, so framework packages always ship the bundle.

## The QuickJS runtime

Dupin runs the module in QuickJS-ng, in a sandboxed process, with a fresh engine for every query, `items` call, view, action and event. What that means for your code and your dependencies:

**Not available**: `Intl`, `TextEncoder`, timers (`setTimeout`, `setInterval`), `console`, `AbortSignal`, files, network, processes and every Node API. Everything else comes from the host module `dupin`: `http`, `files`, `exec`, `storage`, `clipboard`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts`, `windows`, `context`, `apps`, `audio`, `bluetooth`, `items`, `DupinError` and `apiVersion` (5). The framework passes that module to handlers as `sdk`. The language itself has modules, `async`/`await`, regular expressions, `Date` and `JSON`.

**No state between calls.** Module-level variables do not survive. State travels in `ctx.state` (views), `cursor` (catalogue) and `storage`.

**Imports** resolve only to relative modules of your own folder and to `dupin`. No bare package names, URLs or absolute paths; that is why everything is bundled.

| Limit | Value |
| --- | --- |
| Time per query, `items` load or compile | 2 seconds |
| Time per `run` action | 30 seconds |
| Heap | 16 MiB (64 MiB while compiling) |
| Stack | 512 KiB |
| Modules | 256 modules, 4 MiB |
| Promise jobs per call | 10,000 |
| One answer | 50 items and 256 KiB (for `items`: 500 items and 1 MiB) |
| A catalogue | 10,000 items and 8 MiB of text; 24 MiB across all extensions |
| Host requests | 16 pending at once, 256 per call, 2 MiB out / 4 MiB back |

A thrown error, a never-settling promise, an exhausted limit or an invalid answer becomes a "*Name* failed" row; it never affects Dupin or other extensions. The framework's own helpers respect these rules: it counts UTF-8 bytes by hand (`byteLength`) instead of using `TextEncoder`, and `row()` throws early when a title passes 512 bytes, a subtitle 2,048 or an id 128, or when a row has more than 8 actions.

## How this relates to `dupin ext build`

Dupin's own CLI has a bundler too: `dupin ext build <dir>` bundles `source` with **Rolldown** (from the package's `node_modules/.bin/rolldown` or `PATH`; Dupin never downloads it) into `dupin.main`, using the same rules (one ES module, `dupin` external, Node built-ins fail). `dupin-fw build` is the framework's counterpart using **Bun**, and it is the one to use for framework packages, for two reasons:

- It generates the entry (`createAdapter` plus the right exports). `dupin ext build` bundles `source` as is, and `src/extension.ts` only has a default export, so the result would have no `search` or `items` for Dupin to find.
- It does not need Rolldown. Running `dupin ext build` on a framework package without Rolldown fails with "Rolldown is neither in the package's node_modules nor on PATH, and `source` needs bundling".

The same applies to `dupin ext dev`: when `source` is set it bundles with Rolldown, so for a framework package use `dupin-fw dev` to rebuild and see [CLI](cli.md#recommended-workflow) for how to combine the two tools. The commands that only *load* the built output work as they do for any package: `dupin ext check`, `dupin ext run`, `dupin ext test`, `dupin ext render` and `dupin ext types`.

## Errors at a glance

| Where | Code | Meaning |
| --- | --- | --- |
| `validateManifest` | see [the table](#every-diagnostic-code) | Manifest problems. |
| `buildExtension` | `node-builtin`, `unresolved-import`, `build-failed`, `no-output`, `invalid-extension` | The bundle cannot run in Dupin. |
| `buildExtension` (throws) | none | The `extension` module has no default-exported definition, or importing it failed. |
| Dupin (`dupin ext check --json`) | for example `invalid-manifest` with `field` and `hint` | Dupin's full validation. |

## Gotchas

- **Do not import values from `'dupin'` in `src/extension.ts`.** The generated entry imports your module in Bun to learn its exports, and Bun has no package called `dupin`: the build fails with `Cannot find package 'dupin'` (and so does `bun test`). Use `import type { ... } from 'dupin'` for types and reach the services through `sdk` in handlers (`sdk.storage`, `sdk.exec`, `sdk.DupinError`, `sdk.items.invalidate()`). Only a hand-written entry file imports `* as host from 'dupin'`.
- **Top-level code of `extension.ts` runs at build time in Bun as well as in QuickJS.** Keep it free of side effects and of Node-only or QuickJS-only assumptions.
- **`keyword` is limited in bytes, not characters.** A 12-letter Japanese keyword is 36 bytes and is rejected.
- **A command extension needs `emptyQuery: true`** or its command list never shows.
- **`dupin ext check` loads `dist/main.js`; it does not rebuild.** Build first, or run `dupin-fw check`, which builds and then validates.
- **The extension's `name` in `defineExtension({ name })` is not the package id.** The id is `package.json`'s `name`.
- **Not every manifest rule is checked by `validateManifest`.** Always run `dupin ext check` before releasing.

## See also

- [CLI](cli.md): `dupin-fw build`, `check`, `dev`, `types`, `docs`.
- [Testing](testing.md): the mock host, fixtures and consent replays.
- [Preferences, storage, catalog](preferences-storage-catalog.md): the helpers behind `preferences`, `storage` and `items`.
- [Migration](migration.md): porting a raw-SDK extension, including its manifest.
- [Compatibility](compatibility.md) and [Design notes](design.md): why the runtime constraints shape the API.
