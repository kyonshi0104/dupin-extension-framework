# @dupin/framework

A declarative, type-safe TypeScript framework for [Dupin](https://dupin.app) extensions.

`@dupin/framework` builds on top of the Dupin extension SDK (apiVersion 5) and compiles to the standard named exports (`search`, `items`, `actions`, `views`, `events`, `filters`) that Dupin loads. Nothing in Dupin Core changes, and you can access the raw SDK at any time through `sdk` and `native`.

```ts
// src/extension.ts
import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    if (!query) return []
    const count = query.split(/\s+/u).length
    return [row({ title: `${count} words`, text: String(count) })]
  },
})
```

Point `"source"` in `package.json` at `src/extension.ts`, and `dupin-fw build` generates the entry module that Dupin loads (`createAdapter` plus only the exports your extension provides). Automatic entry generation applies when the source file is named `extension.ts` (or `.mts`, `.js`, `.mjs`) and default-exports a `defineExtension()` result. Any other filename is bundled as a custom entry that must call `createAdapter(extension, { host })` with `import * as host from 'dupin'` and export `search`, `actions`, etc. directly.

## Quick start

See the full walkthrough in the [Quick Start guide](https://tanahiro2010.github.io/dupin-extension-framework/quick-start).

`@dupin/framework` is not published to npm yet, so run the CLI from a clone of this repository:

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework && bun install
bun src/cli/main.ts create ../my-extension --template basic   # or: command, memo
cd ../my-extension && bun install
bun test            # run unit tests without Dupin
bun run check       # bundle + validate package.json
```

Available `dupin-fw` commands: `create`, `build`, `check`, `dev`, `types`, `test`, and `docs` (`docs` prints a Markdown reference generated from `src/extension.ts`). The build produces a single minified ES module (`dist/main.js`). Commit `dist/main.js` to your repository—Dupin installs extensions directly from Git without running a build step.

## What you get

| Area | API |
| --- | --- |
| Extension | `defineExtension`, `createAdapter` |
| Rows & effects | `row`, `section`, `action.copy` / `paste` / `open` / `reveal`, `toast`, `hide`, `pop` |
| Typed actions | `defineAction`, `action.with(payload)` (compile-time and runtime validation) |
| Commands | `defineCommand` (positionals, `--long`/`-s` options, rest args, subcommands, `suggest`) |
| Views & forms | `defineView` (`push`, `open`, `effect`), `defineForm` (typed values, `fieldErrors`) |
| State & catalog | `definePreferences`, `defineStorage<T>()`, `defineCatalog` |
| Composition | `defineMiddleware`, `definePlugin` |
| Tooling | `@dupin/framework/testing`, `@dupin/framework/build`, `@dupin/framework/manifest`, `@dupin/framework/cli` |

## Documentation & examples

- **Documentation site:** https://tanahiro2010.github.io/dupin-extension-framework/ (source in [`docs/`](docs))
- **Key pages:** [Quick Start](docs/quick-start.md), [Concepts](docs/concepts.md), [API Reference](docs/api.md), [Testing](docs/testing.md), [Migration](docs/migration.md), [Compatibility](docs/compatibility.md), [Design Notes](docs/design.md)
- **Examples:** [`examples/`](examples) (`word-count`, `qr`, `translator`, `memo`, `proc`)
- **Upstream ports & benchmarks:** All eight upstream Dupin extensions were ported and verified against their original fixtures in [`migrations/`](migrations). See [Migration Report](docs/migration-report.md) and [Performance](docs/performance.md).

## Development

```sh
bun install
bun run typecheck && bun test
bun run test:contract   # builds examples and migrations, then runs dupin ext check/test
bun run docs:dev        # start the VitePress dev server (docs:build for the static site)
```
