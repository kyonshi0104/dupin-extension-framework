# Quick start

This page takes you from nothing to an extension running in Dupin in about ten minutes. You need
[Bun](https://bun.sh) 1.3 or newer and Dupin installed on macOS (extensions only run on macOS).

::: warning Not on npm yet
`@dupin/framework` has not been published. Until it is, run the CLI from a clone of the repository; the project it
scaffolds then depends on that clone through a `file:` dependency. Once the package is published, the same commands will work through `bunx`.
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

Pick the template that is closest to what you want to build:

| Template | You get | Good for |
| --- | --- | --- |
| `basic` | One free-text `search` that answers with a row | Calculators, converters, lookups |
| `command` | A `shout` command with typed arguments, a short option and a suggestion for unfinished input | Anything driven by `command arg --option` |
| `memo` | Storage, a form, a detail view and a typed action | Anything that keeps data and has pages |

The scaffold contains:

```text
my-extension/
├── package.json        # name, the "dupin" manifest, scripts, "source": "src/extension.ts"
├── src/extension.ts    # your extension
├── tests/extension.test.ts
├── tsconfig.json
└── dupin.d.ts          # the Dupin SDK types
```

There is no entry file to write. `dupin-fw build` generates the module Dupin loads from `src/extension.ts`.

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

`search` receives the trimmed `query` (and `rawQuery`, `limit`, `prefs`, `storage`, `sdk`) and returns rows.
`row()` checks the limits Dupin would reject a whole answer for, such as a title over 512 bytes or containing a newline.
`text` is what Enter copies.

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

```sh
bun test
bun run typecheck
```

`createTestClient` runs your extension against an in-memory stand-in for the `dupin` module, so searches, actions, views and
forms can be tested without launching anything. See [Testing](testing.md).

## 5. Build and check

```sh
bun run build   # dupin-fw build: writes dist/main.js (minified, one ES module)
bun run check   # builds, then validates package.json and the entry's exports
```

`check` reports problems before Dupin does: a bad `name` or `keyword`, a missing capability, preferences that differ
from `definePreferences`, or a Node built-in that slipped into the bundle. See [Manifest and build](manifest-and-build.md).

## 6. Run it in Dupin

Dupin loads `dupin.main` from `package.json`, which the scaffold points at `dist/main.js`. With the Dupin CLI:

```sh
dupin ext check .       # Dupin loads the bundle in its own sandboxed host
dupin ext run . --query "Dupin"
dupin ext dev .         # keeps a live copy in the launcher and reloads on change
```

Open the launcher and type the keyword from your manifest (the `basic` template uses `hello`), a space, then a query.
While you work, `bunx dupin-fw dev` (or `bun src/cli/main.ts dev .` from the clone) rebuilds `dist/main.js` on every change under `src/`.

::: tip Commit `dist/`
Dupin installs extensions from Git without running a build, so `dist/main.js` must be committed.
:::

## 7. Grow it

Each step below is independent. Follow the link for the full specification.

**Add a typed action** — a row can run code when chosen, and the payload is checked at compile time and again at run time:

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

**Turn it into commands** — `translate Hello --lang fr` with typed `values`, subcommands and help while typing: [Commands](commands.md).

**Add pages and forms** — detail views, list pages and forms with typed values: [Views and forms](views-and-forms.md).

**Keep settings and data** — preferences, typed storage and a catalogue Dupin matches natively: [Preferences, storage and catalog](preferences-storage-catalog.md).

**Share behaviour** — logging, caching and guards as middleware, or packaged as a plugin: [Middleware and plugins](middleware-and-plugins.md).

**Port an existing extension** — [Migration](migration.md) walks through eight real ports verified against their original fixtures.

## Where things go wrong

| Symptom | Likely cause |
| --- | --- |
| `loading the module threw ReferenceError: TextEncoder is not defined` | Dupin's runtime has no `TextEncoder`, timers, `console` or `Intl`; remove them from your code or dependencies |
| `the bundle imports Node built-in "fs"` | A dependency needs Node; use the host services (`sdk.http`, `sdk.storage`, …) instead |
| `needs-consent` when a search runs | Declare the capability in `package.json`; the user then allows it once in Dupin |
| Nothing happens after the keyword | `keyword` must be one word without spaces; with `emptyQuery: true` the extension also answers an empty query |
| `dupin ext check` cannot find the module | `dupin.main` must point at the built file and that file must exist |
