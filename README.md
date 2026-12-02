# @dupin/framework

A declarative, type-safe framework for [Dupin](https://dupin.app) extensions. It sits on top of the
existing extension SDK (apiVersion 5) and compiles to the plain `search` / `actions` / `views` / `items`
exports Dupin loads. Nothing in Dupin Core changes, and you can drop back to the raw SDK at any point
(`sdk`, `native`).

```ts
// src/extension.ts
import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    const count = query ? query.split(/\s+/u).length : 0
    return [row({ title: `${count} words`, text: String(count) })]
  },
})
```

`package.json` points `"source"` at `src/extension.ts`; `dupin-fw build` generates the entry module that Dupin loads
(`createAdapter` plus exactly the exports your extension provides: `search`, `items`, `actions`, `views`…), so there is no
boilerplate file. The generated entry is used when the source file is named `extension.ts` (or `.mts`, `.js`, `.mjs`) and
default-exports a `defineExtension()` result. Any other file name is bundled as your own entry, which must call
`createAdapter(extension, { host })` with `import * as host from 'dupin'` and export `search`, `actions`… itself.

## Quick start

The full walkthrough is on the [Quick start page](https://tanahiro2010.github.io/dupin-extension-framework/quick-start). In short:

```sh
# the package is not on npm yet: run the CLI from a clone of this repository
git clone https://github.com/tanahiro2010/dupin-extension-framework && cd dupin-extension-framework && bun install
bun src/cli/main.ts create ../my-extension --template basic   # or: command, memo
cd ../my-extension && bun install
bun test            # no Dupin needed
bun run check       # bundle + validate package.json
```

`dupin-fw` commands: `create`, `build`, `check`, `dev`, `types`, `test`, `docs`. (`docs` prints a Markdown reference generated from `src/extension.ts`.) The bundle is minified, one ESM file
(`dist/main.js`) — commit it, Dupin installs from Git without building.

## What you get

| Piece | API |
| --- | --- |
| Definition | `defineExtension`, `createAdapter` |
| Rows & effects | `row`, `section`, `action.copy/paste/open/reveal`, `toast`, `hide`, `pop` |
| Typed actions | `defineAction` → `action.with(payload)`; payloads are validated at runtime |
| Commands | `defineCommand` — positionals, `--long`/`-s`, rest args, subcommands, `suggest` for unfinished input |
| Views & forms | `defineView` (`push`/`effect`), `defineForm` (typed values, `fieldErrors`) |
| State | `definePreferences`, `defineStorage<T>()`, `defineCatalog` |
| Composition | `defineMiddleware`, `definePlugin` (typed context) |
| Tooling | `@dupin/framework/testing`, `/build`, `/manifest` |

Documentation site (VitePress): https://tanahiro2010.github.io/dupin-extension-framework/ — source in [docs/](docs). See [docs/api.md](docs/api.md), [docs/testing.md](docs/testing.md), [docs/migration.md](docs/migration.md),
[docs/compatibility.md](docs/compatibility.md) and [docs/design.md](docs/design.md). Working references
live in [`examples/`](examples): `word-count`, `qr`, `translator`, `memo`, `proc`. All eight upstream Dupin extensions were ported and verified against their original fixtures: see [docs/migration-report.md](docs/migration-report.md); measurements are in [docs/performance.md](docs/performance.md).

## Development

```sh
bun install
bun run typecheck && bun test
bun run test:contract   # builds examples and migrations and runs them through the real `dupin ext check/test`
bun run docs:dev        # VitePress dev server (docs:build for the static site)
```
