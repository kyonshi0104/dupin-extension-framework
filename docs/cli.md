# CLI

`dupin-fw` is the framework's command-line tool. It scaffolds a package, bundles `src/extension.ts` into the single module Dupin loads, validates the manifest, rebuilds on change, refreshes the SDK types, runs your tests and prints a Markdown reference of your extension. It works on the package as a project; Dupin's own `dupin ext` CLI then loads the *built* output the way the launcher does. The two are meant to be used together.

```sh
dupin-fw create my-ext --template basic   # scaffold
cd my-ext && bun install                  # install dependencies
dupin-fw check                            # build and validate package.json
bun test                                  # unit tests, no Dupin needed
dupin ext test .                          # replay fixtures in the real runtime
```

## Running it from a clone

`@dupin/framework` is **not published to npm yet**, so there is no `bunx dupin-fw`. Run the CLI from a clone of the repository:

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework
bun install
bun src/cli/main.ts create ../my-extension --template basic
```

`bun src/cli/main.ts` is `dupin-fw`; `package.json` declares it as `"bin": { "dupin-fw": "./src/cli/main.ts" }` with a `#!/usr/bin/env bun` shebang, so Bun is required. Everywhere below, `dupin-fw <command>` means `bun <path-to-clone>/src/cli/main.ts <command>` until the package is published.

When a package is scaffolded from a clone (the clone has a `.git` folder), the generated `package.json` depends on that clone through `"@dupin/framework": "file:/abs/path/to/clone"`, and `bun install` links the clone's `dupin-fw` bin into the project's `node_modules/.bin`. That is what makes the scaffolded scripts (`bun run build`, `bun run check`) work. Outside a clone the dependency would be `"latest"`. If you move or delete the clone, edit that path.

## Synopsis

```text
dupin-fw <command> [dir]

  create <dir> [--template basic|command|memo]
                 scaffold a new extension package
  build  [dir]   bundle "source" into "dupin.main"
  check  [dir]   build, then validate package.json and the entry's exports
  dev    [dir]   rebuild on every change under src/
  types  [dir]   refresh dupin.d.ts
  test   [dir]   run bun test in the package
  docs   [dir]   print Markdown reference generated from src/extension.ts
```

- `[dir]` is the package folder and defaults to the current directory.
- Running with no command prints the usage and exits `0`. An unknown command prints the usage to stdout and exits `1`.
- There are no global flags: `--template` is the only option, and only `create` reads it.

### How the source and the output are found

`build`, `check` and `dev` read `<dir>/package.json` and use two fields:

| Field | Default | Meaning |
| --- | --- | --- |
| `source` | `src/extension.ts` | The file to bundle, relative to `<dir>`. |
| `dupin.main` | `dist/main.js` | The file to write, relative to `<dir>`. |

If the source's file name is `extension.ts`, `extension.mts`, `extension.js` or `extension.mjs` (in any folder), it must default-export a `defineExtension()` result and the CLI generates the entry for it. Any other file name is bundled as your own entry. Details and the list of generated exports are in [Manifest and build](manifest-and-build.md#the-generated-entry).

The bundle is always **minified**, and the CLI never writes a sourcemap (use `buildExtension` directly if you want one).

## `create`

```sh
dupin-fw create <dir> [--template basic|command|memo]
```

Scaffolds a package in `<dir>` (created if needed). `<dir>` must come right after `create`; `--template` may follow. The default template is `basic`.

**The package id.** The id is the last segment of `<dir>`, lowercased, with every run of characters outside `[a-z0-9-]` replaced by `-`, cut to 64 characters, falling back to `my-extension` when nothing is left. So `./My_Ext` becomes `my-ext`. It is used for `package.json`'s `name`, the manifest `title` and the `name` in `defineExtension`.

**What it writes**

| File | Contents |
| --- | --- |
| `package.json` | `name`, `version: "0.1.0"`, `type: "module"`, `keywords: ["dupin-extension"]`, `source: "src/extension.ts"`, scripts `build` (`dupin-fw build`), `check` (`dupin-fw check`), `test` (`bun test`) and `typecheck` (`tsc --noEmit`), the framework dependency, `@types/bun` and `typescript` as dev dependencies, and the `dupin` manifest: `title` (the id), `keyword`, `main: "dist/main.js"` plus the template's extra keys. |
| `src/extension.ts` | The template's extension, with the id substituted. |
| `tests/extension.test.ts` | A runnable test using [`createTestClient`](testing.md). |
| `tsconfig.json` | ES2023, bundler module resolution, `strict`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit`, types `bun`, including `src`, `tests` and `dupin.d.ts`. |
| `dupin.d.ts` | A copy of the framework's vendored Dupin SDK types (apiVersion 5). |

It does **not** write `fixtures/`, a `README.md`, a `.gitignore` or an icon. Add those yourself; keep `dist/` out of any `.gitignore`.

**Templates**

| Template | Keyword | Extra manifest keys | Contains |
| --- | --- | --- | --- |
| `basic` | `hello` | `emptyQuery: true` | A free-text `search` that answers `Hello, <query>!` (or `Type something`) with one row whose `text` is the query. Test: the greeting. |
| `command` | `cmd` | `emptyQuery: true` | One command, `shout`, with a positional rest argument `text`, a numeric option `--times`/`-t` (default `1`) and a `suggest` handler for unfinished input. Test: running the command, the suggestion row and the partial name `sh`. |
| `memo` | `memo` | `emptyQuery: true`, `capabilities.storage` with `quotaBytes: 1048576` | A form (`new_memo`) that stores a memo with `sdk.storage.put`, a detail view (`show`), a typed delete action (`remove`) with a confirmation, and a `search` that lists and filters stored memos. Test: create, find, view and delete. |

**Output and exit codes**

```text
created ./my-ext from the "basic" template
  cd ./my-ext && bun install && bun run build
```

| Exit | When |
| --- | --- |
| `0` | Created. |
| `1` | No `<dir>` (usage printed to stderr), `<dir>/package.json` already exists, or the template is unknown (`unknown template "nope"; choose one of: basic, memo, command`). Nothing is written in the last two cases. |

`create` only guards against an existing `package.json`; it overwrites `src/extension.ts`, `tests/extension.test.ts`, `tsconfig.json` and `dupin.d.ts` if they exist. Run it in a fresh folder.

**After creating**: `cd`, `bun install`, `bun test` (works without Dupin), `bun run check`. Rename the `keyword` and `title` in `package.json` before you share the package.

## `build`

```sh
dupin-fw build [dir]
```

Bundles `source` into `dupin.main` (minified, single ES module, `dupin` external) and writes it. Build diagnostics go to stderr, one per problem:

```text
error node-builtin: the bundle imports Node built-in "node:fs"
       hint: Dupin extensions have no Node APIs; use the host services
```

On success it prints `built <path> (<n> bytes)` to stdout. Exit `0` on success, `1` when the build produced any error diagnostic (and then nothing is written). Diagnostic codes are listed in [Manifest and build](manifest-and-build.md#rejected-imports).

An `extension.ts` that has no default-exported `defineExtension()` result is reported as an `invalid-extension` diagnostic (`<path> must export a defineExtension() result as its default export`). A missing or invalid `package.json` still surfaces as an uncaught error with a stack trace. A value import from `'dupin'` in `src/extension.ts` (instead of `import type`) fails at this stage with `Cannot find package 'dupin'`; see the [gotchas](manifest-and-build.md#gotchas).

## `check`

```sh
dupin-fw check [dir]
```

Runs the same build as `build` (it writes `dupin.main` too), then calls [`validateManifest`](manifest-and-build.md#validatemanifest) on `package.json` with the bundle's exports and a file-exists test for `main`. Build errors and manifest diagnostics are printed to stderr as `error <code>: <message> (<field>)` or `warn  <code>: ...` with an indented `hint:` line, then one summary line to stdout:

```text
ok: 9001 bytes, exports: actions, search, views
```

or `FAIL: <n> bytes, exports: ...`.

| Exit | When |
| --- | --- |
| `0` | The build succeeded and there are no manifest **errors**. Warnings (for example `empty-query`) do not fail it. |
| `1` | The build failed (nothing else is checked), or any manifest diagnostic has `error` severity. |

`check` loads your `src/extension.ts` and passes the definition to `validateManifest`, so it also reports `storage-undeclared`, `preferences-mismatch`, `empty-query` and `missing-export` (see [Manifest and build](manifest-and-build.md#what-it-does-not-check)). It does not load the bundle in Dupin; for that run `dupin ext check <dir>`.

## `dev`

```sh
dupin-fw dev [dir]
```

Builds once, then watches `<dir>/src` (recursively) and rebuilds 100 ms after the last change, until you press Ctrl+C. Each rebuild prints either `built <n> bytes` or the diagnostics followed by `build failed; keeping the previous output`; a failed build never replaces the last good `dist/main.js`. The first line after the initial build is `watching src/ — Ctrl+C to stop`.

Notes: only `src/` is watched, so changes to `package.json` or to files outside `src/` need a manual `dupin-fw build`. `dev` only rebuilds; it does not install the result into Dupin (see the [workflow](#recommended-workflow)). It exits only when interrupted.

## `types`

```sh
dupin-fw types [dir]
```

Copies the framework's vendored `vendor/dupin.d.ts` to `<dir>/dupin.d.ts` and prints `updated dupin.d.ts`. Exit `0`. This is the SDK snapshot the framework was built against (apiVersion 5, refreshed in the framework repository with `bun run sync-sdk`), not necessarily the one your installed Dupin ships. To take the types from the installed Dupin instead, run `dupin ext types <dir>`; add `--check` to fail with `types-outdated` in CI when the file is stale. The file is generated: keep your own declarations elsewhere.

## `test`

```sh
dupin-fw test [dir]
```

Runs `bun test` with `<dir>` as the working directory, passing stdin, stdout and stderr straight through, and exits with Bun's exit code. It is exactly `cd <dir> && bun test`; it takes no filters (run `bun test <pattern>` yourself for that). It does not run `dupin ext test`. See [Testing](testing.md).

## `docs`

```sh
dupin-fw docs [dir]
```

Imports `<dir>/src/extension.ts` (this path is fixed; `source` is not consulted), takes its default export and prints [`generateDocs`](manifest-and-build.md#generatedocs) to stdout:

```text
# translator

## Commands

### `translate`

Translate text

| Argument | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `text` (positional rest) | string | yes |  |  |
| `lang` (--lang -l) | string | no |  |  |
| `from` (--from) | string | no | `en` |  |

## Preferences

| Key | Title | Type | Default |
| --- | --- | --- | --- |
| `lang` | Default language | select | `ja` |
```

Redirect it into a file to keep a command reference in your README: `dupin-fw docs . > COMMANDS.md`. Exit `0`; a module without a default export fails with a stack trace.

## Exit code summary

| Command | `0` | `1` |
| --- | --- | --- |
| *(none)* | usage printed | |
| unknown command | | usage printed |
| `create` | created | missing dir, existing `package.json`, unknown template |
| `build` | written | any build error |
| `check` | no errors | build failed or manifest error |
| `dev` | only after interrupt | |
| `types` | always | |
| `docs` | always | |
| `test` | Bun's code | Bun's code |

## Relationship with `dupin ext`

Dupin ships its own CLI, `dupin ext`, for any extension regardless of how it was written. The two tools overlap only in building:

| `dupin-fw` | `dupin ext` | Notes |
| --- | --- | --- |
| `create` | `new <dir> [--ts \| --bundle]` | `new` writes a raw-SDK package with a fixture and a `README.md`; `create` writes a framework package with a test but no fixtures. |
| `build` | `build <dir> [--sourcemap]` | Different bundlers (Bun vs Rolldown). Use `dupin-fw build` for framework packages; see below. |
| `check` | `check <dir> [--json]` | `dupin-fw check` bundles and runs the framework's pre-checks, `dupin ext check` loads the built module in the real extension host and validates the whole manifest. Run both. |
| `dev` | `dev <dir> [--sourcemap]` | `dupin-fw dev` only rebuilds `dist/`; `dupin ext dev` publishes a live copy to the extensions folder. |
| `types` | `types <dir> [--check] [--json]` | Vendored snapshot vs the installed Dupin's. |
| `test` | `test <dir> [--update] [--json]` | `bun test` (your unit tests, mock host) vs fixture replay in the real runtime. |
| `docs` | none | |
| none | `run`, `render`, `install`, `list`, `sync`, `update`, `remove`, `eject`, `search`, `revision` | |

### Why `dupin ext build` and `dupin ext dev` are the wrong tools here

Framework packages set `source` to `src/extension.ts`. `dupin ext build` and `dupin ext dev` bundle `source` with Rolldown whenever it is set, and neither knows about the generated entry. Without Rolldown installed, both fail:

```text
dupin: package.json: `source` Rolldown is neither in the package's node_modules nor on PATH, and `source` needs bundling
```

(`dupin ext dev` then prints "Waiting for the next change" and publishes nothing.) With Rolldown installed they would bundle the file as written, which has only a default export and no `search` or `items`. Use `dupin-fw build` / `dupin-fw dev` to produce `dist/main.js`, and use the `dupin ext` commands that only *read* the built output: `check`, `run`, `test`, `render`, `types`, `install`.

`dupin ext check`, `run`, `test` and `render` need `dist/main.js` to exist and be current; they never rebuild.

### The `dupin ext` commands you will use

| Command | Does | Output and exit code |
| --- | --- | --- |
| `dupin ext check <dir> [--json]` | Loads and compiles the package in the extension host and says what it exports. | `Memo 0.1.0 answers `memo` with search`; exit `1` with `dupin: package.json: ...` and a `hint:` on a problem. `--json` prints `{ "diagnostic": { code, message, file, field, hint }, "error": ... }` on failure, or `{ id, keyword, exports, typesOutdated, ... }` on success. |
| `dupin ext run <dir> --query Q [--json]` | Answers one query as the launcher would. Host requests fail as `unavailable`. | The rows with their sections and actions. |
| `dupin ext test <dir> [--update] [--json]` | Replays every `fixtures/*.json` and compares each step with its `expect`. | `ok fixtures/x.json` or `FAIL ...` with the differing paths, then `N fixtures: P passed, F failed`; exit `1` when any failed. |
| `dupin ext render <dir> <fixture> <out.png> [--step N]` | Renders the panel after a fixture step as a PNG. | |
| `dupin ext types <dir> [--check]` | Replaces `dupin.d.ts` with the installed Dupin's. | |
| `dupin ext install <dir or github:owner/repo[@ref]>` | Installs into the extensions folder. A folder is copied as it is now. | |

The fixture format and `dupin ext test` flow are described in [Testing](testing.md#fixtures-for-dupin-ext-test).

## Recommended workflow

1. **Scaffold.** `dupin-fw create my-ext --template command`, then `cd my-ext && bun install`.
2. **Write logic against the mock host.** Edit `src/extension.ts` and `tests/extension.test.ts`; run `bun test` (or leave `dupin-fw test` in a terminal). This loop needs neither a build nor Dupin and is the fastest.
3. **Keep the manifest honest.** Declare capabilities in `package.json` (`manifestFromExtension` can generate the block) and add a test that calls `validateManifest(pkg, { extension })`.
4. **Build and check.** `dupin-fw check` bundles and runs the framework's validation; then `dupin ext check .` loads the bundle in Dupin's real extension host. Keep `dupin-fw dev` running in a second terminal to rebuild `dist/main.js` on every save.
5. **Record fixtures.** Hand-write the smallest fixture, `{ "fixture": 1, "steps": [{ "query": "hello" }] }`, in `fixtures/`, then `dupin ext test . --update` fills in the `expect` blocks; review the diff, because `--update` records whatever the extension produced. Add `replies` for http, exec and storage, and a `consent` fixture for each capability.
6. **Run it for real.** `dupin ext install .` copies the package into the extensions folder (turn on **Extensions folder** in Settings and allow the scopes the panel asks for). Re-run it after rebuilding; `dupin ext dev` is not an option for framework packages, as explained above.
7. **Release.** `dupin-fw build`, commit `dist/main.js`, tag `v0.1.0`, push, add the `dupin-extension` GitHub topic. People install with `dupin ext install github:you/my-ext`.

A compact CI job, for a framework package with fixtures, runs on macOS only if it needs Dupin:

```yaml
- run: bun install --frozen-lockfile
- run: bunx tsc --noEmit
- run: bun test
- run: bun run check
- run: git diff --exit-code dist   # the committed bundle is current
```

The `dupin ext` steps need the Dupin app; see [Testing](testing.md#continuous-integration).

## Gotchas

- `create <dir>` takes the directory first; `create --template memo ./x` prints usage and exits `1`.
- `dupin-fw build` and `check` always minify and always overwrite `dupin.main`.
- `check` only runs checks it can do without your definition; follow it with `dupin ext check`.
- `docs` ignores `source` and always reads `src/extension.ts`.
- `dev` only watches `src/`.
- `dupin-fw types` copies the framework's snapshot of the SDK types, which may lag behind the installed Dupin; use `dupin ext types` when in doubt.
- The scaffolded `file:` dependency points at your clone; do not commit it to a package you share until the framework is published.

## See also

- [Manifest and build](manifest-and-build.md): the manifest, diagnostics and the build rules behind `build` and `check`.
- [Testing](testing.md): `bun test` with the mock host, and `dupin ext test` fixtures.
- [Migration](migration.md): porting a raw-SDK extension and replaying its fixtures.
- [Quick start](quick-start.md): the shortest path from nothing to a running extension.
