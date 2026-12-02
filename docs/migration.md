# Migrating a Raw-SDK Extension

Because `@dupin/framework` compiles to the same `search`, `items`, `actions`, `views`, `events`, and `filters` exports Dupin already loads, you can migrate an existing extension incrementally. Keep unsupported or unported exports in `native`, and verify behavior at every step by replaying the original extension's fixtures with `dupin ext test`.

This guide uses real before-and-after examples from the eight ported upstream extensions in [`migrations/`](https://github.com/tanahiro2010/dupin-extension-framework/tree/main/migrations).

## Overview

1. Establish a baseline: verify the original extension passes `dupin ext check` and `dupin ext test`.
2. Update `package.json` (`source`, `dupin.main`, `@dupin/framework` dependency).
3. Move `search` into `defineExtension`.
4. Convert `actions` to `defineAction` and `.with()`.
5. Convert `views` and forms to `defineView` and `defineForm`.
6. Convert `items` to `defineCatalog`.
7. Convert manual preference reads to `definePreferences`.
8. Switch to the generated entry (or pass remaining raw exports via `native`).
9. Replay the original fixtures against the built bundle.

You do not have to do all of it. After step 2 the package already builds, and every later step is optional.

## Concept mapping

| Raw Dupin SDK | `@dupin/framework` |
| --- | --- |
| `export function search(query, ctx)` | `defineExtension({ search({ query, rawQuery, limit, prefs, sdk }) {} })`. `query` is already trimmed; `rawQuery` is what Dupin passed. |
| `import { storage, http, exec, ... } from 'dupin'` | `sdk.storage`, `sdk.http`, `sdk.exec`, ... in handlers (never import values from `'dupin'` in `extension.ts`) |
| `items.invalidate()` from `'dupin'` | `sdk.items.invalidate()` |
| `error instanceof DupinError` | `error instanceof sdk.DupinError` |
| `{ title, run: 'name', data: {...} }` | `myAction.with({...}, { title?, confirm?, alternate? })` |
| `export const actions = { name(data, ctx) {} }` | `defineAction({ name, title, input, run({ input, ctx, prefs, sdk }) {} })` in `actions: [...]` |
| `data` that is one bare value (a string ID) | `defineAction({ scalar: { type: 'string', required: true }, ... })` + `.with(value)` |
| `{ title, copy }`, `paste`, `open`, `reveal` | `action.copy(text, title?)`, `action.paste`, `action.open`, `action.reveal` |
| `{ type: 'toast', text }`, `{ type: 'hide' }`, `{ type: 'pop', toast }` | `toast(text)`, `hide()`, `pop(toast?)` |
| `{ title, push: { view: 'name', state } }` | `myView.push(input, { title })` |
| `{ type: 'push', view, state, title }` | `myView.effect(input, { title, toast })` |
| `export const views = { name(ctx) {} }` reading `ctx.state` by hand | `defineView({ name, input, render({ input, ctx, prefs, sdk }) {} })`; `state` is validated into typed `input` |
| A form view plus a `save` action reading raw values | `defineForm({ name, title, fields, submit({ values, input, ctx, sdk }) {} })`; it registers the view `name` and the action `name_submit` and validates required fields |
| `ctx.preferences.x` with manual defaults | `definePreferences({...})` and `prefs.x` (typed, defaulted, range-checked; auto-parsed in free-text `search`) |
| `export async function items(ctx)` | `catalog: defineCatalog(({ cursor, reason, prefs, sdk }) => ItemsResult)` |
| `export const events`, `export const filters` | `native: { events, filters }` |
| A hand-written `main.ts` with named exports | Nothing: `dupin-fw build` generates the entry for `src/extension.ts` |
| `"dupin": { "main": "main.ts" }` | `"source": "src/extension.ts"` and `"dupin": { "main": "dist/main.js" }` |
| `try { ... } catch { return toast }` for your own validation | Throw `FrameworkError`: search and views show an error row, actions show a toast |

Plain Dupin row fields (`id`, `title`, `subtitle`, `accessories`, `keywords`, `time`, sections, details, ...) are unchanged: `row()` just returns the object after checking Dupin's limits (title 512 bytes on one line, subtitle 2,048, id 128, at most 8 actions).

## Step 0: baseline

Before touching anything, make sure the original passes its own fixtures with the installed Dupin:

```sh
dupin ext check path/to/original
dupin ext test path/to/original
```

If the original has no fixtures, write them first (see [Testing](testing.md#fixtures-for-dupin-ext-test): hand-write `{ "fixture": 1, "steps": [{ "query": "..." }] }` and run `dupin ext test --update`). The fixtures are your safety net for every later step. All eight upstream examples ship fixtures, except `word-count-js`, for which one was written.

## Step 1: set up the package

In the original, `package.json` points `dupin.main` at the source (`main.ts`, which Dupin can run as written). A framework package builds a bundle instead, so `dupin-fw build` bundles `src/extension.ts` into `dist/main.js`:

```diff
 {
   "name": "port",
   "version": "0.1.0",
+  "type": "module",
+  "source": "src/extension.ts",
+  "dependencies": { "@dupin/framework": "file:../../dupin-extension-framework" },
   "dupin": {
     "title": "Ports",
     "keyword": "port",
-    "main": "main.ts",
+    "main": "dist/main.js",
     "capabilities": { "exec": { ... } }
   }
 }
```

Everything else in the manifest is copied verbatim: the diff of the migrated `port`, `proc` and `window-management` manifests against the originals is exactly `main`, `source` and `type`. The framework does not generate capabilities; they stay declared by hand (see [Manifest and Build](manifest-and-build.md#capabilities)). Copy `tsconfig.json` and `dupin.d.ts` from a `dupin-fw create` scaffold, move your code to `src/extension.ts`, and run `bun install`.

If the original is a plain `search` extension, the whole port can be this small. The upstream `word-count-js` is:

```js
// Before (raw SDK: main.js)
export function search(query) {
  const input = query.trim()
  if (!input) return []
  const count = input.split(/\s+/u).length
  return [{ title: `${count} words`, text: String(count) }]
}
```

```ts
// After (src/extension.ts)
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

`query.trim()` disappeared because the framework trims for you; use `rawQuery` if you need the exact untrimmed string. The extension is 13% longer in lines (8 to 9 lines of logic plus the import and `defineExtension` wrapper), which is the honest cost of the wrapper for very small extensions; see the [migration report](migration-report.md).

## Step 2: actions

A raw action is a property of the exported `actions` object, and rows refer to it by a string with an untyped `data`. Replace both with `defineAction` and `.with()` (abridged from `port`):

```ts
// Before
export const actions: Actions = {
  async terminate(data) {
    const { pid, name } = data as unknown as Target
    if (!Number.isInteger(pid) || pid <= 1) {
      return { type: 'toast', text: `Dupin doesn't signal ${name}` }
    }
    const identified = await exec.run('identify', { pid: String(pid) })
    // ...
    const sent = await exec.run('terminate', { pid: String(pid) })
    catalogue.invalidate()
    return { type: 'toast', text: sent.code === 0 ? `Asked ${name} (${pid}) to quit` : `Couldn't signal ${name} (${pid})` }
  },
}
```

```ts
// After
const terminate = defineAction({
  name: 'terminate',
  title: 'Terminate',
  input: { pid: { type: 'number', required: true }, name: { type: 'string', required: true } },
  async run({ input: { pid, name }, sdk }) {
    if (!Number.isInteger(pid) || pid <= 1) return toast(`Dupin doesn't signal ${name}`)
    const identified = await sdk.exec.run('identify', { pid: String(pid) })
    // ...
    const sent = await sdk.exec.run('terminate', { pid: String(pid) })
    sdk.items.invalidate()
    return toast(sent.code === 0 ? `Asked ${name} (${pid}) to quit` : `Couldn't signal ${name} (${pid})`)
  },
})

// In a row: typed, validated, and impossible to misspell
terminate.with({ pid, name: command }, { confirm: `Terminate ${command}, which listens on ${port}?` })

export default defineExtension({ name: 'port', actions: [terminate], /* ... */ })
```

What changed and why it matters:

- `pid` and `name` are declared once; `.with({ pid: 'x' })` is a compile error, and a hand-edited bad payload from Dupin becomes a toast instead of a crash.
- The `as unknown as Target` cast is gone, because `input` is typed from the schema (`required` fields and fields with a `default` are always present).
- `catalogue.invalidate()` became `sdk.items.invalidate()`, and `{ type: 'toast' }` became `toast()`.
- Duplicate action names now fail at startup (`DUPLICATE_ACTION`) rather than silently shadowing each other.
- Payloads are capped at 4 KiB, and names must match `[A-Za-z0-9_$]{1,64}`.

### Actions without input

The original `proc` row has `{ title: 'Open Activity Monitor', run: 'activityMonitor' }`, with no `data`. In the framework, `defineAction` without `input` produces exactly that:

```ts
const activityMonitor = defineAction({
  name: 'activityMonitor',
  title: 'Open Activity Monitor',
  async run({ sdk }) {
    await run(sdk, 'activity-monitor')
    return { type: 'hide' }
  },
})
// in a row
activityMonitor.with({}) // { title: 'Open Activity Monitor', run: 'activityMonitor' } (no data)
```

This is not cosmetic: an earlier version sent `data: {}`, and the `proc` fixtures, which compare the chosen action exactly, caught the difference. The framework now omits `data` for an empty schema. If you hand-build rows, do the same.

### Scalar `data`

`window-management` passes the layout ID as the whole `data`: `{ title: 'Arrange', run: 'arrange', data: id }`, and reads `COMMANDS.find(([id]) => id === data)`. An object `input` cannot express that, so use `scalar`:

```ts
const arrange = defineAction({
  name: 'arrange',
  title: 'Arrange',
  scalar: { type: 'string', required: true },
  async run({ input, sdk }) {          // input is a string
    const command = COMMANDS.find(([id]) => id === input)
    // ...
  },
})

// in the catalog
actions: [arrange.with(id)] // { title: 'Arrange', run: 'arrange', data: 'left-half' }
```

The row is byte-identical to the original, so the original fixture (`"run": { "action": "arrange", "data": "left-half" }`) still matches.

## Step 3: views and forms

The upstream `notes-js` extension builds its pages by hand: a `views` object that digs IDs out of `ctx.state` with an `idOf` helper, a form view whose `submit` names the action `save`, and `save(values, ctx)` that casts the values.

```js
// Before (abridged)
function idOf(state) {
  return state && typeof state === 'object' && !Array.isArray(state) && typeof state.id === 'string' ? state.id : undefined
}
export const views = {
  async note(ctx) {
    const id = idOf(ctx.state)
    const stored = id && (await storage.get(id))
    if (!stored) return { type: 'list', items: [], emptyText: 'This note was deleted.' }
    // ... { type: 'detail', ..., actions: [{ title: 'Edit', push: { view: 'edit', state: { id: stored.id } } }, ...] }
  },
}
```

```ts
// After (abridged)
const read = defineView({
  name: 'note',
  input: { id: { type: 'string' } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined
    if (!stored) return { type: 'list', items: [], emptyText: 'This note was deleted.' }
    return {
      type: 'detail',
      title: note.title,
      markdown: note.body,
      actions: [edit.push({ id }, { title: 'Edit' })],
    }
  },
})
```

`input` replaces `idOf`: it is parsed from `ctx.state` with the same schema type system as actions, so `input.id` is `string | undefined` and unknown keys are rejected. `edit.push({ id }, { title: 'Edit' })` replaces the hand-written `push`. Inside an action, `view.effect(input, { title })` replaces `{ type: 'push', view, state, title }`, as `proc`'s `details` action does:

```ts
return details.effect({ ...input, command: cut(command, 12 * 1024), ...(folder && { folder }) }, { title: input.name })
```

### Raw views stay raw when they must

The `notes` port keeps its edit form as a `defineView` that returns a raw `{ type: 'form', ... }` page, because the form's initial values depend on stored data and the original's field set must match the fixture exactly. Its submit button names the typed action: `submit: save.name`. A `defineView` can return any `View` Dupin accepts, so you can adopt typed state and typed actions without changing a page's shape.

For a straightforward form, use `defineForm`: it registers the view and `<name>_submit`, types `values` from the fields (a select becomes a union of its option values), and returns `fieldErrors` itself for blank required text and for unknown select values. See [Views and Forms](views-and-forms.md) and the `memo` template.

## Step 4: the catalogue

Replace `export async function items(ctx)` with `defineCatalog` (`port` returns `{ items: rows, ttl: 2 }` from `items()`):

```ts
catalog: defineCatalog(async ({ sdk, reason, cursor }) => {
  // return CatalogueItem[], { items, ttl?, cursor?, more? }, or { type: 'update', ... }
  return { items, ttl: 2 }
})
```

The loader receives `{ cursor, reason, prefs, sdk }`; `proc` uses `reason` and `cursor` for paging (`reason === 'more'` returns `{ type: 'update', append: items, ... }`). A loader may return a plain array, as `window-management`'s does. The generated entry exports it as `items`; do not also export a hand-written `items`.

## Step 5: preferences

Replace ad-hoc `ctx.preferences` reads (such as `ctx.preferences.lang ?? 'ja'`) with `definePreferences(...)` and `prefs.lang`. Copy `.declarations` into `dupin.preferences` so `validateManifest(pkg, { extension })` catches drift. Only `checkbox`, `select`, and `number` exist, as in Dupin. The `repo` port, which has the most preferences, kept its logic almost line for line and gained typed `prefs`.

## Step 6: entry and `native`

With the source named `src/extension.ts` and a default-exported `defineExtension(...)`, `dupin-fw build` generates the entry: `createAdapter` plus exactly the exports your definition provides. The hand-written `main.ts` files of the originals (5 to 7 lines each) disappear. Any other source name is bundled as your own entry, which must call `createAdapter(extension, { host })` and export `search`, `actions`, and so on itself (see [Manifest and Build](manifest-and-build.md#which-file-name-gets-a-generated-entry)).

### Migrating incrementally with `native`

`native` merges raw SDK exports over the generated ones, which lets you port in slices. Anything Dupin accepts but the framework does not wrap (`events`, `filters`) is passed through as is:

```ts
import type { Filters } from 'dupin'
import { defineExtension } from '@dupin/framework'

// a pure filter: needs no host service, so it can live in extension.ts
const filters: Filters = {
  byLength: (input) => input.candidates.map((candidate, index) => ({ index, score: candidate.title.length })),
}

export default defineExtension({
  name: 'demo',
  search({ query }) { /* already ported */ },
  native: { filters },
})
```

Rules (from `createAdapter`):

| `native` key | Behavior |
| --- | --- |
| `items` | Used instead of `catalog` when both exist. Exported as `items`. |
| `actions` | Merged over framework actions (same-named native action wins). |
| `views` | Merged over framework views (same-named native view wins). |
| `events` | Exported as `events` as is. The framework has no wrapper for events yet. |
| `filters` | Exported as `filters` as is. |

Native handlers keep Dupin's own signatures, `(data, ctx)` and so on, and get no `sdk`, validation, or middleware. Because `extension.ts` must not import values from `'dupin'`, a native handler that needs a host service (an `events.clipboard` handler that calls `items.invalidate()`, say) has to live in a file that the entry imports. The simplest incremental route is therefore to keep a hand-written entry during the migration: name the source `src/main.ts`, call `createAdapter(extension, { host })` for the ported parts, and re-export the rest unchanged:

```ts
// src/main.ts: your own entry during a partial migration
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'
export { events, filters } from './legacy.ts' // untouched raw exports, free to import from 'dupin'

const adapter = createAdapter(extension, { host })
export const search = adapter.search
export const actions = adapter.actions
```

Export only the names the adapter provides (a catalog adds `export const items = adapter.items`); the generated entry does this for you. Move each export out of `legacy.ts` into `extension.ts` as you port it. The repository's tests do not exercise `native` with events or filters, so test these paths with fixtures (`{ "event": "..." }` steps) against the built bundle.

## Step 7: verify equivalence with the original fixtures

The strongest check is to run the original extension's own fixtures against the migrated bundle. Fixtures describe behavior (rows, actions, effects, toasts, storage), not implementation, so passing them unchanged is evidence that the port is equivalent.

```sh
dupin-fw build path/to/port
cp -r path/to/original/fixtures path/to/port/fixtures # or keep them identical
dupin ext check path/to/port
dupin ext test path/to/port
```

```text
ok fixtures/actions.json
ok fixtures/copy.json
ok fixtures/empty.json
ok fixtures/list.json
ok fixtures/open.json
5 fixtures: 5 passed, 0 failed
```

The migrated `port`, `proc`, `window-management`, and `notes` fixtures are byte-identical to the originals' (`diff -r` is empty). Never run `--update` during a migration: it rewrites the expectations to whatever the port produces and hides a regression. A failing step names the path and both values (`rows[0].actions[3].run.data: expected {...}, got {...}`), which is usually the quickest way to spot a changed payload.

`bun run test:contract` in the framework repository repeats this for all eight ports. Alongside, write `createTestClient` unit tests for the logic (the originals could only be exercised through fixtures); see [Testing](testing.md).

## Pitfalls found while migrating

- **`exec` inputs must be text.** `sdk.exec.run('identify', { pid: pid })` fails with `invalid: pid: must be text.`. Always use `String(pid)`. The mock host enforces this too, so unit tests catch it.
- **Actions without input send no `data`.** Rows built by hand with `data: {}` differ from rows built by `with()`, and fixtures compare them exactly. Use `.with({})` and never add `data` yourself.
- **Scalar `data` needs `scalar`.** An object schema cannot receive a bare string; the failure is the toast `payload of "arrange" must be an object`.
- **Schemas have no `null` and no objects.** A field that was `string | null` (`proc`'s `folder`) becomes an optional string that you omit when absent: `...(folder && { folder })`. Compound state must be flattened or serialized.
- **Framework errors versus thrown errors.** A `FrameworkError` (bad payload, unknown command, a `UNSUPPORTED_API` from a missing host) is turned into an error row (search, views) or a toast (actions). Any other thrown error propagates, and Dupin shows "*Name* failed". If the original returned a friendly toast for an expected failure, keep returning it; do not turn it into a `throw`. The `proc` port keeps the original's thrown `Error` (`<profile> exited <code>`) for a failed `ps` listing.
- **Consent is not an error to throw.** The original `window-management` catches `needs-consent` and returns nothing, so Dupin can show its own question. Keep that: `if (error instanceof sdk.DupinError && error.code === 'needs-consent') return`.
- **No value imports from `'dupin'`.** `import { windows, DupinError } from 'dupin'` in `extension.ts` breaks the build (Bun has no such package). Type imports are fine; services come through `sdk`.
- **Module state does not persist.** Neither the original nor the port may keep a cache in a module variable across calls; each call runs in a fresh engine. Use `state`, `cursor`, or `storage`.
- **`TextEncoder` does not exist in Dupin.** The framework counts UTF-8 bytes by hand, and your helpers must too (the `change-case` port carries its own `utf8Length`).
- **`query` is trimmed.** If your original distinguished `' '` from `''`, use `rawQuery`.
- **Dependencies are bundled.** An npm dependency (the `change-case` port) is fine if it does not import Node built-ins; otherwise the build fails with `node-builtin` naming them.
- **Keep the keyword and the manifest.** Dupin ties grants to the package revision. A port that keeps the same declared scopes keeps the user's consent, while one that widens them asks again.

## Leaving the framework

The output is plain SDK code, so you can always go back:

1. Run `dupin-fw build` once and commit the generated `dist/main.js` (use `buildExtension({ extension, outfile, minify: false })` from `@dupin/framework/build` for readable output; it carries `// path` comments per source file).
2. Remove `"source"` from `package.json` (or keep it for reference) and keep `"dupin": { "main": "dist/main.js" }`, or copy the bundle to `main.js`/`main.mjs` at the package root and set `main` accordingly.
3. Remove `@dupin/framework` from `dependencies`. The bundle does not need it at runtime; Dupin only needs `dupin.main` and `package.json`.
4. From here you maintain the bundle by hand. It is minified by default, and the framework's runtime (under 30 KiB minified) is inlined.

Because you can leave at any time, a partial migration is never a one-way door.

## See also

- [Migration Report](migration-report.md): the eight ports, fixtures replayed, size measurements, and the framework changes the ports caused
- [Actions](actions.md), [Views and Forms](views-and-forms.md), and [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Manifest and Build](manifest-and-build.md)
- [Testing](testing.md) and [CLI](cli.md)
