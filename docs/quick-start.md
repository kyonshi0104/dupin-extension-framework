# Quick Start

This guide walks you through creating, testing, building, and running a Dupin extension with `@dupin/framework`.

## Prerequisites

- [Bun](https://bun.sh) 1.3 or newer
- Dupin installed on macOS (Dupin runs extensions on macOS only; unit tests and builds work on any OS)

::: warning Not on npm yet
`@dupin/framework` is not published to npm yet. Run the CLI from a clone of the repository; the generated project links to that clone via a `file:` dependency. Once published, the same commands will work with `bunx`.
:::

## 1. Get the framework

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework
bun install
```

## 2. Scaffold an extension

```sh
bun src/cli/main.ts create ../my-extension --template basic
cd ../my-extension
bun install
```

Choose the template closest to what you are building:

| Template | Includes | Good for |
| --- | --- | --- |
| `basic` | A free-text `search` handler returning a row | Calculators, converters, simple lookups |
| `command` | A `shout` command with typed arguments, a short option, and `suggest` for incomplete input | Command-style interfaces (`command arg --option`) |
| `memo` | Storage, a form, a detail view, and a typed delete action | Extensions that persist data and open pages |

The generated project has the following structure:

```text
my-extension/
├── package.json            # package metadata, "dupin" manifest, scripts, "source": "src/extension.ts"
├── src/extension.ts        # your extension definition
├── tests/extension.test.ts # unit tests using createTestClient
├── tsconfig.json
└── dupin.d.ts              # vendored Dupin SDK types (apiVersion 5)
```

You do not need to write an entry file. `dupin-fw build` generates the module Dupin loads from `src/extension.ts`.

## 3. Read the extension

```ts
// src/extension.ts
import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'my-extension',
  search({ query }) {
    return [row({ title: query ? `Hello, ${query}!` : 'Type something', text: query })]
  },
})
```

`search` receives the trimmed `query` (along with `rawQuery`, `limit`, `prefs`, `storage`, and `sdk`) and returns rows. `row()` validates Dupin's limits early (such as a single-line title of at most 512 bytes), and `text` sets what pressing Enter copies to the clipboard.

## 4. Test it without Dupin

```ts
// tests/extension.test.ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('greets the query', async () => {
  const client = createTestClient(extension)
  expect((await client.search('Dupin'))[0]?.title).toBe('Hello, Dupin!')
})
```

Run the tests and type checker:

```sh
bun test
bun run typecheck
```

`createTestClient` runs your extension against an in-memory mock of the `dupin` module, so you can test searches, actions, views, and forms without launching Dupin. See [Testing](testing.md) for details.

## 5. Build and check

```sh
bun run build   # runs dupin-fw build -> writes dist/main.js (single minified ES module)
bun run check   # builds, then validates package.json and the bundle's exports
```

`bun run check` catches common issues before Dupin loads the bundle: an invalid `name` or `keyword`, typed storage used without a `storage` capability, `preferences` that drift from `definePreferences`, a missing `emptyQuery` for commands, or Node built-in imports that slipped into the bundle. See [Manifest and Build](manifest-and-build.md).

## 6. Run it in Dupin

Dupin loads the file specified by `dupin.main` in `package.json` (`dist/main.js` by default). Verify and run the built bundle with the Dupin CLI:

Run these from the extension directory (`my-extension/`), not from the framework clone:

```sh
dupin ext check .                 # loads the bundle in Dupin's sandboxed host
dupin ext run . --query "Dupin"   # runs a single query from the terminal
dupin ext test .                  # replays fixtures/*.json, if you wrote any
```

While iterating, keep the bundle fresh with the project's `dev` script:

```sh
bun run dev    # dupin-fw dev: rebuilds dist/main.js whenever a file under src/ changes
```

`dupin ext check`, `run` and `test` read the built `dist/main.js`, so a rebuild is all they need. To use the extension from the launcher, install the folder as a local extension with `dupin ext install .` (see Dupin's distribution docs), then open the launcher and type the keyword from your manifest (`hello` for the `basic` template), a space and a query.

Do not use `dupin ext dev` for framework packages; see [CLI](cli.md#why-dupin-ext-build-and-dupin-ext-dev-are-the-wrong-tools-here) for why.

::: tip Running the CLI from the clone
`dupin-fw` is linked into the project's `node_modules/.bin`, so `bun run build`, `bun run check` and `bun run dev` work inside the extension. Calling `bun src/cli/main.ts <command> <dir>` from the framework clone also works, but the directory argument must then name the extension (`bun src/cli/main.ts dev ../my-extension`); a bare `.` would be the clone itself.
:::

::: tip Commit `dist/main.js`
Dupin installs extensions directly from Git without running a build step, so commit `dist/main.js` to your repository.
:::

## 7. Grow it

Each feature below can be added independently:

- **Typed actions** — Run code when the user selects a row action, with compile-time and runtime payload validation:

  ```ts
  import { defineAction, defineExtension, row, toast } from '@dupin/framework'

  const copyTwice = defineAction({
    name: 'copy_twice',
    title: 'Copy twice',
    input: { text: { type: 'string', required: true } },
    run: ({ input }) => toast(`${input.text} ${input.text}`),
  })

  export default defineExtension({
    name: 'my-extension',
    actions: [copyTwice],
    search: ({ query }) => [row({ title: query, actions: [copyTwice.with({ text: query })] })],
  })
  ```

  See [Actions](actions.md).

- **Commands** — Parse positional arguments, flags, subcommands, and incomplete input: [Commands](commands.md).
- **Views and forms** — Open detail views, list pages, and typed forms: [Views and Forms](views-and-forms.md).
- **Preferences, storage, and catalog** — Declare user settings, typed key-value storage, and native-matched catalogs: [Preferences, Storage, and Catalog](preferences-storage-catalog.md).
- **Middleware and plugins** — Share cross-cutting logic across handlers: [Middleware and Plugins](middleware-and-plugins.md).
- **Migrating an existing extension** — Port a raw-SDK extension step by step: [Migration](migration.md).

## Where things go wrong

| Symptom | Likely cause |
| --- | --- |
| `loading the module threw ReferenceError: TextEncoder is not defined` | Dupin's QuickJS runtime has no `TextEncoder`, timers, `console`, or `Intl`. Remove them from your code or dependencies. |
| `the bundle imports Node built-in "fs"` | Your code or a dependency imports a Node built-in. Use Dupin's host services (`sdk.http`, `sdk.storage`, etc.) instead. |
| `needs-consent` when a search runs | Declare the capability in `package.json`, then allow the scope in Dupin. |
| Nothing happens after typing the keyword | `keyword` must be a single word without spaces. Set `"emptyQuery": true` in `package.json` if the extension should respond before the user types a query. |
| `dupin ext check` cannot find the module | Ensure `dupin.main` points to the built file (`dist/main.js`) and run `bun run build`. |
