# Migrating a Raw-SDK Extension

Because `@dupin/framework` compiles to the same `search`, `items`, `actions`, `views`, `events`, and `filters` exports Dupin already loads, you can migrate an existing extension incrementally. Keep unsupported or unported exports in `native`, and verify behavior at every step by replaying the original extension's fixtures with `dupin ext test`.

This guide uses real before-and-after examples from the eight ported upstream extensions in [`migrations/`](https://github.com/tanahiro2010/dupin-extension-framework/tree/main/migrations).

## Migration steps

1. Establish a baseline: verify the original extension passes `dupin ext check` and `dupin ext test`.
2. Update `package.json` (`source`, `dupin.main`, `@dupin/framework` dependency).
3. Move `search` into `defineExtension`.
4. Convert `actions` to `defineAction` and `.with()`.
5. Convert `views` and forms to `defineView` and `defineForm`.
6. Convert `items` to `defineCatalog`.
7. Convert manual preference reads to `definePreferences`.
8. Switch to the generated entry (or pass remaining raw exports via `native`).
9. Replay the original fixtures against the built bundle.

Every step after step 2 is optional—you can adopt only the parts you want.

## Concept mapping

| Raw Dupin SDK | `@dupin/framework` |
| --- | --- |
| `export function search(query, ctx)` | `defineExtension({ search({ query, rawQuery, limit, prefs, sdk }) {} })` (`query` is trimmed) |
| `import { storage, http, exec, ... } from 'dupin'` | `sdk.storage`, `sdk.http`, `sdk.exec`, ... in handlers (never import values from `'dupin'` in `extension.ts`) |
| `items.invalidate()` from `'dupin'` | `sdk.items.invalidate()` |
| `error instanceof DupinError` | `error instanceof sdk.DupinError` |
| `{ title, run: 'name', data: {...} }` | `myAction.with({...}, { title?, confirm?, alternate? })` |
| `export const actions = { name(data, ctx) {} }` | `defineAction({ name, title, input, run({ input, ctx, prefs, sdk }) {} })` in `actions: [...]` |
| Bare primitive `data` (e.g. string ID) | `defineAction({ scalar: { type: 'string', required: true }, ... })` + `.with(value)` |
| `{ title, copy }`, `paste`, `open`, `reveal` | `action.copy`, `action.paste`, `action.open`, `action.reveal` |
| `{ type: 'toast' }`, `{ type: 'hide' }`, `{ type: 'pop' }` | `toast(text)`, `hide()`, `pop(toast?)` |
| `{ title, push: { view: 'name', state } }` | `myView.push(input, { title })` |
| `{ type: 'push', view, state, title }` | `myView.effect(input, { title, toast })` |
| `export const views = { name(ctx) {} }` | `defineView({ name, input, render({ input, ctx, prefs, sdk }) {} })` |
| Manual form view + submit action | `defineForm({ name, title, fields, submit({ values, input, ctx, sdk }) {} })` |
| `ctx.preferences.x ?? default` | `definePreferences({...})` and `preferences.parse(prefs)` (auto-parsed in free-text `search`) |
| `export async function items(ctx)` | `catalog: defineCatalog(({ cursor, reason, prefs, sdk }) => ItemsResult)` |
| `export const events`, `export const filters` | `native: { events, filters }` |
| Hand-written entry with named exports | Generated automatically by `dupin-fw build` for `src/extension.ts` |
| `"dupin": { "main": "main.ts" }` | `"source": "src/extension.ts"` and `"dupin": { "main": "dist/main.js" }` |

## Step 0: Record a baseline

Confirm the original extension passes its fixtures before making changes:

```sh
dupin ext check path/to/original
dupin ext test path/to/original
```

If the original has no fixtures, create a minimal `fixtures/*.json` file and run `dupin ext test --update` first.

## Step 1: Set up `package.json`

Update `package.json` so `dupin-fw build` bundles `src/extension.ts` into `dist/main.js`:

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

Keep all other manifest fields (`capabilities`, `keyword`, `title`, `preferences`, etc.) intact. Copy `tsconfig.json` and `dupin.d.ts` from a `dupin-fw create` scaffold, move your code to `src/extension.ts`, and run `bun install`.

For a simple `search` extension (`word-count`):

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

`query` is already trimmed; use `rawQuery` if you need the exact untrimmed string.

## Step 2: Migrate actions

Replace raw `actions` entries and hand-built `{ run, data }` objects with `defineAction` and `.with()` (abridged from `port`):

```ts
// Before
export const actions: Actions = {
  async terminate(data) {
    const { pid, name } = data as unknown as Target
    if (!Number.isInteger(pid) || pid <= 1) {
      return { type: 'toast', text: `Dupin doesn't signal ${name}` }
    }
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
    const sent = await sdk.exec.run('terminate', { pid: String(pid) })
    sdk.items.invalidate()
    return toast(sent.code === 0 ? `Asked ${name} (${pid}) to quit` : `Couldn't signal ${name} (${pid})`)
  },
})

// In a row:
terminate.with({ pid, name: command }, { confirm: `Terminate ${command}, which listens on ${port}?` })
```

### Actions without input

`defineAction` without `input` omits `data` from the generated row action (matching raw rows like `{ title: 'Open Activity Monitor', run: 'activityMonitor' }`):

```ts
const activityMonitor = defineAction({
  name: 'activityMonitor',
  title: 'Open Activity Monitor',
  async run({ sdk }) {
    await run(sdk, 'activity-monitor')
    return hide()
  },
})

activityMonitor.with({}) // { title: 'Open Activity Monitor', run: 'activityMonitor' }
```

### Scalar `data`

If an existing action expects a bare primitive `data` value (like `window-management`'s layout ID), use `scalar`:

```ts
const arrange = defineAction({
  name: 'arrange',
  title: 'Arrange',
  scalar: { type: 'string', required: true },
  async run({ input, sdk }) {
    const command = COMMANDS.find(([id]) => id === input)
    // ...
  },
})

arrange.with(id) // { title: 'Arrange', run: 'arrange', data: 'left-half' }
```

## Step 3: Migrate views and forms

Replace manual `ctx.state` parsing with `defineView({ input })` (abridged from `notes`):

```ts
// After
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

For standard forms, use `defineForm` (which registers both the view and `<name>_submit`). If an existing form needs dynamic titles or must match an existing submit action name for fixtures (as in `migrations/notes`), return a raw `{ type: 'form', ... }` object from `defineView` and point `submit` at `save.name`.

## Step 4: Migrate the catalog

Replace `export async function items(ctx)` with `defineCatalog`:

```ts
catalog: defineCatalog(async ({ sdk, reason, cursor }) => {
  // return CatalogueItem[], { items, ttl?, cursor?, more? }, or { type: 'update', ... }
  return { items, ttl: 2 }
})
```

## Step 5: Migrate preferences

Replace ad-hoc `ctx.preferences` reads with `definePreferences(...)`. Copy `.declarations` into `dupin.preferences` so `validateManifest(pkg, { extension })` catches drift.

## Step 6: Entry generation and `native`

Once your code lives in `src/extension.ts` and default-exports `defineExtension(...)`, `dupin-fw build` generates the entry module automatically.

For `events`, `filters`, or partially migrated exports, use `native`:

| `native` key | Behavior |
| --- | --- |
| `items` | Overrides `catalog` when both exist. |
| `actions` | Merged over framework actions (same-named native action wins). |
| `views` | Merged over framework views (same-named native view wins). |
| `events` | Exported as-is. |
| `filters` | Exported as-is. |

Because `src/extension.ts` must not import runtime values from `'dupin'`, if a legacy `events` or `actions` handler still imports from `'dupin'`, keep a custom entry file (`"source": "src/main.ts"`) during migration:

```ts
// src/main.ts
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'
export { events, filters } from './legacy.ts'

const adapter = createAdapter(extension, { host })
export const search = adapter.search
export const actions = adapter.actions
```

## Step 7: Verify with original fixtures

Replay the original extension's unmodified fixtures against your built bundle:

```sh
dupin-fw build path/to/port
dupin ext check path/to/port
dupin ext test path/to/port
```

Do not run `--update` during migration—passing the original fixtures unchanged confirms behavioral equivalence.

## Common pitfalls during migration

- **`exec` inputs must be strings:** Pass `{ pid: String(pid) }`, not `{ pid }`.
- **Empty-input actions omit `data`:** Use `.with({})` so fixtures comparing action payloads match.
- **Bare primitive `data` needs `scalar`:** Object schemas reject bare strings with `payload of "<name>" must be an object`.
- **No `null` or nested objects in schemas:** Omit optional fields instead of passing `null` (`...(folder && { folder })`), and flatten or JSON-encode nested state.
- **`FrameworkError` vs. thrown errors:** `FrameworkError` turns into an error row or toast; other errors propagate to Dupin as `"<Name> failed"`. Preserve explicit `toast(...)` returns for expected errors, and keep `if (error instanceof sdk.DupinError && error.code === 'needs-consent') return` where the original let Dupin prompt for consent.
- **No value imports from `'dupin'` in `extension.ts`:** Use `import type` for types and `sdk` for host services.
- **No `TextEncoder` in QuickJS:** Count UTF-8 bytes manually if your extension checks byte limits.
- **Keep the same manifest scopes:** Keeping `capabilities` unchanged preserves existing user consent grants across revisions.

## Leaving the framework

Because `dupin-fw build` outputs a standalone ES module using only Dupin's standard SDK:

1. Run `dupin-fw build` (or `buildExtension({ extension, outfile, minify: false })` for readable output).
2. Remove `"source"` from `package.json` and keep `"dupin": { "main": "dist/main.js" }`.
3. Remove `@dupin/framework` from `dependencies`.

## See also

- [Migration Report](migration-report.md)
- [Actions](actions.md), [Views and Forms](views-and-forms.md), and [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Manifest and Build](manifest-and-build.md)
- [Testing](testing.md) and [CLI](cli.md)
