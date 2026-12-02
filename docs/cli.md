# CLI

`dupin-fw` is the command-line tool for `@dupin/framework`. It scaffolds projects, bundles `src/extension.ts` into the single ES module Dupin loads, validates `package.json`, watches for changes, refreshes SDK types, runs unit tests, and generates Markdown documentation. Dupin's own `dupin ext` CLI loads the built output to validate, test, and install it.

```sh
dupin-fw create my-ext --template basic   # scaffold a package
cd my-ext && bun install                  # install dependencies
dupin-fw check                            # build and validate package.json
bun test                                  # run unit tests without Dupin
dupin ext test .                          # replay fixtures in Dupin's runtime
```

## Running it from a clone

`@dupin/framework` is **not published to npm yet**, so `bunx dupin-fw` is not available. Run the CLI from a local clone of the repository:

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework
bun install
bun src/cli/main.ts create ../my-extension --template basic
```

`package.json` declares `src/cli/main.ts` as the `dupin-fw` binary (`"bin": { "dupin-fw": "./src/cli/main.ts" }`) with a `#!/usr/bin/env bun` shebang, which requires Bun. Throughout this page, `dupin-fw <command>` refers to `bun <path-to-clone>/src/cli/main.ts <command>` until the package is published.

When you scaffold a project from a Git clone of the framework (the clone has a `.git` folder), the generated `package.json` references the clone via `"@dupin/framework": "file:/abs/path/to/clone"`. Running `bun install` in the scaffolded project links the clone's `dupin-fw` bin into `node_modules/.bin`, enabling `bun run build` and `bun run check`. Outside a clone the dependency would be `"latest"`. If you move or delete the clone, edit that path.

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

- `[dir]` defaults to the current working directory (`.`).
- Running `dupin-fw` with no command prints usage and exits `0`. An unknown command prints usage to stdout and exits `1`.
- There are no global flags: `--template` is the only option, and only `create` reads it.

### How the source and the output are found

`build`, `check`, and `dev` read `<dir>/package.json`:

| Field | Default | Description |
| --- | --- | --- |
| `source` | `src/extension.ts` | Entry file to bundle, relative to `<dir>`. |
| `dupin.main` | `dist/main.js` | Output bundle path, relative to `<dir>`. |

When `source` is named `extension.ts`, `extension.mts`, `extension.js`, or `extension.mjs` (in any folder), it must default-export a `defineExtension()` result and the CLI generates the adapter entry automatically. Any other filename is bundled as a custom entry. See [Manifest and Build](manifest-and-build.md#the-generated-entry).

The CLI always minifies output and does not emit sourcemaps (call `buildExtension` directly if you need sourcemaps or unminified output).

## `create`

```sh
dupin-fw create <dir> [--template basic|command|memo]
```

Creates a new extension package in `<dir>` (created if needed; default template: `basic`). `<dir>` must appear immediately after `create`; `--template` may follow.

The extension ID is derived from the final path segment of `<dir>`: lowercased, non-`[a-z0-9-]` runs replaced with `-`, truncated to 64 characters (falling back to `my-extension` when nothing is left). For example, `./My_Ext` becomes `my-ext`. The ID is used for `package.json`'s `name`, the manifest `title`, and the `name` in `defineExtension`.

### Generated files

| File | Contents |
| --- | --- |
| `package.json` | `name`, `version: "0.1.0"`, `type: "module"`, `keywords: ["dupin-extension"]`, `source: "src/extension.ts"`, scripts `build` (`dupin-fw build`), `check` (`dupin-fw check`), `test` (`bun test`), and `typecheck` (`tsc --noEmit`), the framework dependency, `@types/bun` and `typescript` as dev dependencies, and the `dupin` manifest: `title` (the ID), `keyword`, `main: "dist/main.js"`, plus the template's extra keys. |
| `src/extension.ts` | Template extension with the extension name substituted. |
| `tests/extension.test.ts` | Starter unit test using [`createTestClient`](testing.md). |
| `tsconfig.json` | Strict TypeScript config: ES2023, bundler module resolution, `strict`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit`, Bun types, including `src`, `tests`, and `dupin.d.ts`. |
| `dupin.d.ts` | Copy of the framework's vendored Dupin SDK types (apiVersion 5). |

`create` does not generate `fixtures/`, `README.md`, `.gitignore`, or icons. Add those yourself; keep `dist/` out of any `.gitignore`.

### Templates

| Template | Keyword | Extra manifest keys | Includes |
| --- | --- | --- | --- |
| `basic` | `hello` | `emptyQuery: true` | Free-text `search` that answers `Hello, <query>!` (or `Type something`) with one row whose `text` is the query. Test: the greeting. |
| `command` | `cmd` | `emptyQuery: true` | `shout` command with positional rest `text`, a numeric `--times`/`-t` option (default `1`), and a `suggest` handler for unfinished input. Test: running the command, the suggestion row, and the partial name `sh`. |
| `memo` | `memo` | `emptyQuery: true`, `capabilities.storage` (`quotaBytes: 1048576`) | `new_memo` form that stores a memo with `sdk.storage.put`, `show` detail view, typed `remove` delete action with confirmation, and a `search` that lists and filters stored memos. Test: create, find, view, and delete. |

### Output and exit codes

```text
created ./my-ext from the "basic" template
  cd ./my-ext && bun install && bun run build
```

| Exit | Condition |
| --- | --- |
| `0` | Package created. |
| `1` | No `<dir>` (usage printed to stderr), `<dir>/package.json` already exists, or unknown template name (`unknown template "nope"; choose one of: basic, memo, command`). Nothing is written in the last two cases. |

`create` only guards against an existing `package.json`; it overwrites `src/extension.ts`, `tests/extension.test.ts`, `tsconfig.json`, and `dupin.d.ts` if they exist. Run it in a fresh folder.

After creating: `cd`, `bun install`, `bun test` (works without Dupin), `bun run check`. Rename the `keyword` and `title` in `package.json` before you share the package.

## `build`

```sh
dupin-fw build [dir]
```

Bundles `source` into `dupin.main` (minified single ES module, `dupin` external). Diagnostics print to stderr:

```text
error node-builtin: the bundle imports Node built-in "node:fs"
       hint: Dupin extensions have no Node APIs; use the host services
```

On success, prints `built <path> (<n> bytes)` to stdout and exits `0`. On any build error, leaves any existing output file untouched and exits `1`. See [Rejected imports](manifest-and-build.md#rejected-imports) for diagnostic codes.

An `extension.ts` with no default-exported `defineExtension()` result is reported as an `invalid-extension` diagnostic (`<path> must export a defineExtension() result as its default export`). A missing or invalid `package.json` still surfaces as an uncaught error with a stack trace. A value import from `'dupin'` in `src/extension.ts` (instead of `import type`) fails at this stage with `Cannot find package 'dupin'`; see the [gotchas](manifest-and-build.md#gotchas).

## `check`

```sh
dupin-fw check [dir]
```

Runs `build` (writing `dupin.main`), then calls [`validateManifest`](manifest-and-build.md#validatemanifest) on `package.json` with the bundle's exports, a file-existence check for `main`, and the default-exported definition (when `source` is named `extension.{ts,mts,js,mjs}`). Build errors and manifest diagnostics print to stderr as `error <code>: <message> (<field>)` or `warn  <code>: ...` with an indented `hint:` line, followed by one summary line on stdout:

```text
ok: 9001 bytes, exports: actions, search, views
```

or `FAIL: <n> bytes, exports: ...`. When the build fails, nothing else is checked. The definition-level checks are `storage-undeclared`, `preferences-mismatch`, `empty-query`, and `missing-export` (see [Manifest and build](manifest-and-build.md#what-it-does-not-check)). `check` does not load the bundle in Dupin.

Exits `0` if the build succeeded with no manifest errors (warnings such as `empty-query` do not fail `check`), or `1` if the build failed or any error diagnostic was reported. Follow with `dupin ext check <dir>` to verify the bundle in Dupin's host.

## `dev`

```sh
dupin-fw dev [dir]
```

Runs an initial build, then watches `<dir>/src` recursively and rebuilds 100 ms after the last change until interrupted (`Ctrl+C`). The first line after the initial build is `watching src/ — Ctrl+C to stop`. Each rebuild prints either `built <n> bytes` or the diagnostics followed by `build failed; keeping the previous output`; a failed build never replaces the last good `dist/main.js`.

Only `src/` is watched, so changes to `package.json` or to files outside `src/` need a manual `dupin-fw build`. `dev` only rebuilds; it does not install the result into Dupin (see the [workflow](#recommended-workflow)). It exits only when interrupted.

## `types`

```sh
dupin-fw types [dir]
```

Copies the framework's vendored `vendor/dupin.d.ts` (apiVersion 5) to `<dir>/dupin.d.ts`, prints `updated dupin.d.ts`, and exits `0`. This is the SDK snapshot the framework was built against (refreshed in the framework repository with `bun run sync-sdk`), not necessarily the one your installed Dupin ships. To copy types directly from your installed version of Dupin instead, run `dupin ext types <dir>`; add `--check` to fail with `types-outdated` in CI when the file is stale. The file is generated: keep your own declarations elsewhere.

## `test`

```sh
dupin-fw test [dir]
```

Spawns `bun test` in `<dir>` with inherited stdio and exits with Bun's exit code. It is exactly `cd <dir> && bun test`; it takes no filters (run `bun test <pattern>` yourself for that). Does not run `dupin ext test`. See [Testing](testing.md).

## `docs`

```sh
dupin-fw docs [dir]
```

Imports `<dir>/src/extension.ts` (ignoring `package.json`'s `source` field) and prints [`generateDocs`](manifest-and-build.md#generatedocs) output to stdout:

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

Redirect it into a file to keep a command reference in your README:

```sh
dupin-fw docs . > COMMANDS.md
```

Exits `0`; a module without a default export fails with a stack trace.

## Exit code summary

| Command | `0` | `1` |
| --- | --- | --- |
| *(none)* | Usage printed | — |
| Unknown command | — | Usage printed |
| `create` | Created | Missing `<dir>`, existing `package.json`, or unknown template |
| `build` | Bundle written | Build error |
| `check` | No errors | Build or manifest error |
| `dev` | After interrupt | — |
| `types` | Always | — |
| `docs` | Always | — |
| `test` | Bun exit code | Bun exit code |

## Relationship with `dupin ext`

| `dupin-fw` | `dupin ext` | Difference |
| --- | --- | --- |
| `create` | `new <dir> [--ts \| --bundle]` | `dupin-fw create` scaffolds a framework project with a unit test but no fixtures; `dupin ext new` scaffolds a raw-SDK package with a fixture and a `README.md`. |
| `build` | `build <dir> [--sourcemap]` | Bun bundler with generated adapter entry vs. Rolldown bundler without entry generation. Use `dupin-fw build`. |
| `check` | `check <dir> [--json]` | Fast framework pre-check vs. full validation in Dupin's extension host. Run both. |
| `dev` | `dev <dir> [--sourcemap]` | `dupin-fw dev` only rebuilds `dist/`; `dupin ext dev` publishes a live copy to the extensions folder. Use `dupin-fw dev` + `dupin ext install .`. |
| `types` | `types <dir> [--check] [--json]` | Vendored SDK snapshot vs. installed Dupin's types. |
| `test` | `test <dir> [--update] [--json]` | Unit tests with mock host vs. fixture replay in QuickJS. |
| `docs` | none | Markdown reference generator. |
| none | `run`, `render`, `install`, `list`, `sync`, `update`, `remove`, `eject`, `search`, `revision` | Dupin runtime and package management commands. |

### Why `dupin ext build` and `dupin ext dev` are the wrong tools here

Dupin ships its own CLI, `dupin ext`, for any extension regardless of how it was written. The two tools overlap only in building.

Framework packages set `"source": "src/extension.ts"`. Whenever `source` is present, `dupin ext build` and `dupin ext dev` try to bundle it with Rolldown and do not generate the adapter entry:

- Without Rolldown installed, both fail with `dupin: package.json: `source` Rolldown is neither in the package's node_modules nor on PATH, and `source` needs bundling` (`dupin ext dev` then prints "Waiting for the next change" and publishes nothing).
- Even with Rolldown installed, bundling `src/extension.ts` directly produces only a `default` export with no `search` or `items` for Dupin to load.

Always build with `dupin-fw build` / `dupin-fw dev`, and use the `dupin ext` commands that consume `dist/main.js` (`check`, `run`, `test`, `render`, `types`, `install`).

`dupin ext check`, `run`, `test`, and `render` need `dist/main.js` to exist and be current; they never rebuild.

### The `dupin ext` commands you will use

| Command | Purpose and output |
| --- | --- |
| `dupin ext check <dir> [--json]` | Loads and compiles the package in the extension host and validates the bundle and manifest. Prints ``Memo 0.1.0 answers `memo` with search``; on a problem exits `1` with `dupin: package.json: ...` and a `hint:`. `--json` prints `{ "diagnostic": { code, message, file, field, hint }, "error": ... }` on failure, or `{ id, keyword, exports, typesOutdated, ... }` on success. |
| `dupin ext run <dir> --query Q [--json]` | Answers one query as the launcher would and prints the rows with their sections and actions (host services fail as `unavailable`). |
| `dupin ext test <dir> [--update] [--json]` | Replays every `fixtures/*.json` against `dist/main.js` and compares each step with its `expect`. Prints `ok fixtures/x.json` or `FAIL ...` with the differing paths, then `N fixtures: P passed, F failed`; exits `1` when any failed. |
| `dupin ext render <dir> <fixture> <out.png> [--step N]` | Renders the panel after a fixture step as a PNG. |
| `dupin ext types <dir> [--check]` | Updates or verifies `dupin.d.ts` against the installed Dupin. |
| `dupin ext install <dir or github:owner/repo[@ref]>` | Installs the extension into Dupin's extensions folder. A folder is copied as it is now. |

The fixture format and `dupin ext test` flow are described in [Testing](testing.md#fixtures-for-dupin-ext-test).

## Recommended workflow

1. **Scaffold:** `dupin-fw create my-ext --template command && cd my-ext && bun install`.
2. **Develop with unit tests:** Edit `src/extension.ts` and `tests/extension.test.ts`, iterating with `bun test` (or leave `dupin-fw test` in a terminal). This loop needs neither a build nor Dupin and is the fastest.
3. **Keep `package.json` in sync:** Declare capabilities in `package.json` (`manifestFromExtension` can generate the block) and add a `validateManifest(pkg, { extension })` test.
4. **Build and check:** Run `dupin-fw check`, then `dupin ext check .`, which loads the bundle in Dupin's real extension host. Run `dupin-fw dev` in a background terminal to rebuild on save.
5. **Add fixtures:** Hand-write the smallest fixture, `{ "fixture": 1, "steps": [{ "query": "hello" }] }`, in `fixtures/`, then populate the `expect` blocks with `dupin ext test . --update` and review the diff, because `--update` records whatever the extension produced. Add `replies` for http, exec, and storage, and a `consent` fixture for each capability.
6. **Test in Dupin:** Run `dupin ext install .` to copy the package into Dupin's extensions folder (turn on **Extensions folder** in Settings and allow the scopes the panel asks for). Re-run it after rebuilding; `dupin ext dev` is not an option for framework packages, as explained above.
7. **Release:** Run `dupin-fw build`, commit `dist/main.js`, tag a release (`v0.1.0`), push, and add the `dupin-extension` GitHub topic. People install with `dupin ext install github:you/my-ext`.

Example CI job (runs without Dupin; the `dupin ext` steps need the Dupin app and therefore macOS):

```yaml
- run: bun install --frozen-lockfile
- run: bunx tsc --noEmit
- run: bun test
- run: bun run check
- run: git diff --exit-code dist   # verify committed bundle is up to date
```

See [Testing](testing.md#continuous-integration) for adding macOS `dupin ext` steps.

## Gotchas

- `create` requires `<dir>` before `--template`: `create --template memo ./x` fails with exit `1`.
- `dupin-fw build` and `check` always minify and always overwrite `dupin.main`.
- `dupin-fw check` skips definition-level checks (`storage-undeclared`, `preferences-mismatch`, `empty-query`, `missing-export`) if `source` is not named `extension.{ts,mts,js,mjs}`, and does not replace `dupin ext check`.
- `dupin-fw docs` always reads `src/extension.ts`, ignoring `package.json`'s `source`.
- `dupin-fw dev` watches only `src/`.
- `dupin-fw types` copies the framework's vendored SDK snapshot, which may differ from your installed Dupin; use `dupin ext types` when in doubt.
- Do not commit a `file:` dependency pointing to your local framework clone in a published extension.

## See also

- [Manifest and Build](manifest-and-build.md)
- [Testing](testing.md)
- [Migration](migration.md)
- [Quick Start](quick-start.md)
