# CLI

`dupin-fw` is the command-line tool for `@dupin/framework`. It scaffolds projects, bundles `src/extension.ts` into the single ES module Dupin loads, validates `package.json`, watches for changes, refreshes SDK types, runs unit tests, and generates Markdown documentation. Dupin's own `dupin ext` CLI loads the built output to validate, test, and install it.

```sh
dupin-fw create my-ext --template basic   # scaffold a package
cd my-ext && bun install                  # install dependencies
dupin-fw check                            # build and validate package.json
bun test                                  # run unit tests without Dupin
dupin ext test .                          # replay fixtures in Dupin's runtime
```

## Running from a clone

`@dupin/framework` is **not published to npm yet**, so `bunx dupin-fw` is not available. Run the CLI from a local clone of the repository:

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework
bun install
bun src/cli/main.ts create ../my-extension --template basic
```

`package.json` exposes `src/cli/main.ts` as the `dupin-fw` binary (`#!/usr/bin/env bun`), which requires Bun. Throughout this page, `dupin-fw <command>` refers to `bun <path-to-clone>/src/cli/main.ts <command>` until the package is published.

When you scaffold a project from a Git clone of the framework, the generated `package.json` references the clone via `"@dupin/framework": "file:/abs/path/to/clone"`. Running `bun install` in the scaffolded project links `dupin-fw` into `node_modules/.bin`, enabling `bun run build` and `bun run check`.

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
- Running `dupin-fw` with no arguments prints usage and exits `0`. An unknown command prints usage to stdout and exits `1`.
- `--template` (for `create`) is the only CLI flag.

### Source and output resolution

`build`, `check`, and `dev` read `<dir>/package.json`:

| Field | Default | Description |
| --- | --- | --- |
| `source` | `src/extension.ts` | Entry file to bundle, relative to `<dir>`. |
| `dupin.main` | `dist/main.js` | Output bundle path, relative to `<dir>`. |

When `source` is named `extension.ts`, `extension.mts`, `extension.js`, or `extension.mjs`, the CLI generates the adapter entry automatically. Any other filename is bundled as a custom entry. See [Manifest and Build](manifest-and-build.md#the-generated-entry).

The CLI always minifies output and does not emit sourcemaps (call `buildExtension` directly if you need sourcemaps or unminified output).

## `create`

```sh
dupin-fw create <dir> [--template basic|command|memo]
```

Creates a new extension package in `<dir>` (default template: `basic`). `<dir>` must appear immediately after `create`.

The extension ID is derived from the final path segment of `<dir>`: lowercased, non-`[a-z0-9-]` runs replaced with `-`, truncated to 64 characters (falling back to `my-extension`). For example, `./My_Ext` becomes `my-ext`.

### Generated files

| File | Contents |
| --- | --- |
| `package.json` | Package metadata, `source: "src/extension.ts"`, scripts (`build`, `check`, `test`, `typecheck`), dependencies, and the `dupin` manifest. |
| `src/extension.ts` | Template extension with the extension name substituted. |
| `tests/extension.test.ts` | Starter unit test using [`createTestClient`](testing.md). |
| `tsconfig.json` | Strict TypeScript config targeting ES2023 (`verbatimModuleSyntax`, `erasableSyntaxOnly`, `noEmit`, Bun types). |
| `dupin.d.ts` | Copy of the framework's vendored Dupin SDK types (apiVersion 5). |

`create` does not generate `fixtures/`, `README.md`, `.gitignore`, or icons. If you add a `.gitignore`, keep `dist/` tracked.

### Templates

| Template | Keyword | Extra manifest keys | Includes |
| --- | --- | --- | --- |
| `basic` | `hello` | `emptyQuery: true` | Free-text `search` returning a greeting row and starter unit test. |
| `command` | `cmd` | `emptyQuery: true` | `shout` command with positional rest `text`, `--times`/`-t` option, and `suggest` handler. |
| `memo` | `memo` | `emptyQuery: true`, `capabilities.storage` (`quotaBytes: 1048576`) | `new_memo` form, `show` detail view, `remove` action with confirmation, and storage-backed `search`. |

### Exit codes

| Exit | Condition |
| --- | --- |
| `0` | Package created. |
| `1` | Missing `<dir>`, `<dir>/package.json` already exists, or unknown template name. |

`create` only checks for an existing `package.json`; run it in a new directory to avoid overwriting existing source files.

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

## `check`

```sh
dupin-fw check [dir]
```

Runs `build` (writing `dupin.main`), then calls [`validateManifest`](manifest-and-build.md#validatemanifest) on `package.json` with the bundle's exports, a file-existence check for `main`, and the default-exported definition (when `source` is named `extension.{ts,mts,js,mjs}`). Prints diagnostics to stderr and a summary line to stdout:

```text
ok: 9001 bytes, exports: actions, search, views
```

Exits `0` if the build succeeded with no manifest errors (warnings such as `empty-query` do not fail `check`), or `1` if the build failed or any error diagnostic was reported. Follow with `dupin ext check <dir>` to verify the bundle in Dupin's host.

## `dev`

```sh
dupin-fw dev [dir]
```

Runs an initial build, then watches `<dir>/src` recursively and rebuilds 100 ms after changes until interrupted (`Ctrl+C`). Failed rebuilds print diagnostics and keep the previous `dist/main.js`.

Only `src/` is watched; edits to `package.json` require a manual `dupin-fw build`.

## `types`

```sh
dupin-fw types [dir]
```

Copies the framework's vendored `vendor/dupin.d.ts` (apiVersion 5) to `<dir>/dupin.d.ts` and exits `0`. To copy types directly from your installed version of Dupin instead, run `dupin ext types <dir>` (or `dupin ext types <dir> --check` in CI).

## `test`

```sh
dupin-fw test [dir]
```

Spawns `bun test` in `<dir>` with inherited stdio and exits with Bun's exit code. Pass filters by running `bun test <pattern>` directly. Does not run `dupin ext test`.

## `docs`

```sh
dupin-fw docs [dir]
```

Imports `<dir>/src/extension.ts` (ignoring `package.json`'s `source` field) and prints [`generateDocs`](manifest-and-build.md#generatedocs) output to stdout:

```sh
dupin-fw docs . > COMMANDS.md
```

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
| `create` | `new <dir> [--ts \| --bundle]` | `dupin-fw create` scaffolds a framework project with unit tests; `dupin ext new` scaffolds a raw-SDK package with fixtures. |
| `build` | `build <dir> [--sourcemap]` | Bun bundler with generated adapter entry vs. Rolldown bundler without entry generation. Use `dupin-fw build`. |
| `check` | `check <dir> [--json]` | Fast framework pre-check vs. full validation in Dupin's extension host. Run both. |
| `dev` | `dev <dir> [--sourcemap]` | Rebuilds `dist/main.js` vs. Rolldown watch/publish. Use `dupin-fw dev` + `dupin ext install .`. |
| `types` | `types <dir> [--check] [--json]` | Vendored SDK snapshot vs. installed Dupin's types. |
| `test` | `test <dir> [--update] [--json]` | Unit tests with mock host vs. fixture replay in QuickJS. |
| `docs` | — | Markdown reference generator. |
| — | `run`, `render`, `install`, `list`, `sync`, `update`, `remove`, `eject`, `search`, `revision` | Dupin runtime and package management commands. |

### Why `dupin ext build` and `dupin ext dev` are the wrong tools here

Framework packages set `"source": "src/extension.ts"`. Whenever `source` is present, `dupin ext build` and `dupin ext dev` try to bundle it with Rolldown and do not generate the adapter entry:

- Without Rolldown installed, both fail with `Rolldown is neither in the package's node_modules nor on PATH, and source needs bundling`.
- Even with Rolldown installed, bundling `src/extension.ts` directly produces only a `default` export with no `search` or `items` for Dupin to load.

Always build with `dupin-fw build` / `dupin-fw dev`, and use the `dupin ext` commands that consume `dist/main.js` (`check`, `run`, `test`, `render`, `types`, `install`).

### Common `dupin ext` commands

| Command | Purpose |
| --- | --- |
| `dupin ext check <dir> [--json]` | Compiles and validates the built bundle and manifest in Dupin's host. |
| `dupin ext run <dir> --query Q [--json]` | Runs a single query from the terminal (host services fail as `unavailable`). |
| `dupin ext test <dir> [--update] [--json]` | Replays all `fixtures/*.json` files against `dist/main.js`. |
| `dupin ext render <dir> <fixture> <out.png> [--step N]` | Renders a fixture step to PNG. |
| `dupin ext types <dir> [--check]` | Updates or verifies `dupin.d.ts` against the installed Dupin. |
| `dupin ext install <dir or github:owner/repo[@ref]>` | Installs the extension into Dupin's extensions folder. |

## Recommended workflow

1. **Scaffold:** `dupin-fw create my-ext --template command && cd my-ext && bun install`.
2. **Develop with unit tests:** Edit `src/extension.ts` and `tests/extension.test.ts`, iterating with `bun test` (fast, no Dupin required).
3. **Keep `package.json` in sync:** Declare capabilities in `package.json` and add a `validateManifest(pkg, { extension })` test.
4. **Build and check:** Run `dupin-fw check`, then `dupin ext check .`. Run `dupin-fw dev` in a background terminal to rebuild on save.
5. **Add fixtures:** Create minimal `fixtures/*.json` files, populate expectations with `dupin ext test . --update`, and review the diff. Add consent fixtures for capabilities.
6. **Test in Dupin:** Run `dupin ext install .` to copy the package into Dupin's extensions folder (re-run after rebuilding).
7. **Release:** Run `dupin-fw build`, commit `dist/main.js`, tag a release (`v0.1.0`), push, and add the `dupin-extension` GitHub topic.

Example CI job (runs on Linux or macOS without Dupin):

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
- `dupin-fw build` and `check` always minify and overwrite `dupin.main`.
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
