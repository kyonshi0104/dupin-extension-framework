# Preferences, Storage, and Catalog

Three optional features connect your extension to state managed by Dupin:

- **Preferences (`definePreferences`):** User-configurable settings declared once in TypeScript and validated against `package.json`.
- **Typed storage (`defineStorage`):** A typed key-value wrapper over Dupin's encrypted record store.
- **Catalog (`defineCatalog`):** A list of items that Dupin caches in memory and matches natively as the user types.

[[toc]]

## Preferences

`definePreferences` declares up to 16 settings. The returned object provides `.declarations` (matching `dupin.preferences` in `package.json`) and `.parse(raw)` for type-safe reading with fallbacks.

### Minimal example

```ts
import { defineExtension, definePreferences, row } from '@dupin/framework'

const preferences = definePreferences({
  lang: { title: 'Language', type: 'select', options: ['ja', 'en'], default: 'ja' },
  limit: { title: 'Rows', type: 'number', min: 1, max: 10, default: 3 },
  loud: { title: 'Loud', type: 'checkbox', default: false },
})

export default defineExtension({
  name: 'demo',
  preferences,
  search({ prefs }) {
    // prefs: { lang: 'ja' | 'en'; limit: number; loud: boolean }
    return [row({ title: `${prefs.lang}:${prefs.limit}:${prefs.loud}` })]
  },
})
```

Copy `preferences.declarations` into `dupin.preferences` in `package.json`, or generate the manifest block with `manifestFromExtension` (see [Manifest consistency](#manifest-consistency)).

### Reference

`definePreferences(declarations)` accepts a record of preference keys to `PrefSpec`:

| `type` | Fields | Inferred value type |
| --- | --- | --- |
| `'checkbox'` | `title: string`, `default: boolean` | `boolean` |
| `'select'` | `title: string`, `options: readonly string[]`, `default: string` | Union of `options` literals (the declaration is a `const` generic, so literals are kept) |
| `'number'` | `title: string`, `min: number`, `max: number`, `default: number` | `number` |

| `PreferencesDef<V>` member | Description |
| --- | --- |
| `declarations` | The record you passed in, unchanged. It has the exact shape of Dupin's `PreferenceDeclaration`, so it can be pasted into `dupin.preferences`. |
| `parse(raw)` | Reads typed values from Dupin's raw `Preferences` object, falling back to each field's `default` if missing or out of range. Returns a value for every key. |

### How `parse` behaves

`parse` never throws. For each declared key, it uses the raw value only if it passes validation; otherwise it returns `default`:

| `type` | Raw value is accepted when |
| --- | --- |
| `checkbox` | `typeof value === 'boolean'` |
| `select` | `typeof value === 'string'` and present in `options` |
| `number` | `typeof value === 'number'` and `min <= value <= max` |

Undeclared keys are dropped. Dupin normally supplies a value or the default for every declared preference, so the fallback matters mostly after you edit a declaration (for example removing an option the user had chosen) or when running outside Dupin, such as in tests that pass `preferences: { limit: 99 }` and observe the default `3`.

`definePreferences` does not check that `default` itself is within `options` or `min..max`, and does not check `min <= max`. Dupin validates the manifest when the package is installed, so keep defaults valid. These types are exactly Dupin's `PreferenceDeclaration` (see `vendor/dupin.d.ts`); the framework adds no extra types.

### Where preferences arrive

| Handler | `prefs` argument | Usage |
| --- | --- | --- |
| Free-text `search` | Parsed and typed (`PreferenceValues`) when `preferences` is set on `defineExtension`; the raw object otherwise | Use directly |
| Command `search` / `suggest` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineAction` `run` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineView` `render`, form `submit` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineCatalog` loader | Raw `Preferences` | Call `preferences.parse(prefs)` |
| Middleware `ctx.prefs` | Raw `Preferences` | Call `preferences.parse(ctx.prefs)` |

The pattern from the `repo` migration (`migrations/repo`), which reads preferences in a catalog and in actions:

```ts
const preferenceDefs = definePreferences({
  editor: {
    title: 'Open in editor',
    type: 'select',
    options: ['Visual Studio Code', 'Cursor', 'Zed'],
    default: 'Visual Studio Code',
  },
  depth: { title: 'Folders deep to look', type: 'number', min: 1, max: 4, default: 3 },
})

type Prefs = ReturnType<typeof preferenceDefs.parse>

const openEditor = defineAction({
  name: 'openEditor',
  title: 'Open in editor',
  input: { path: { type: 'string', required: true } },
  async run({ input, prefs }) {
    const { editor } = preferenceDefs.parse(prefs)
    // ...
  },
})

export default defineExtension({
  name: 'repo',
  preferences: preferenceDefs,
  catalog: defineCatalog(({ prefs, sdk }) => load(sdk, preferenceDefs.parse(prefs))),
})
```

::: tip Hybrid extensions
In hybrid extensions (both `commands` and `search`), only the fallback `search` receives parsed `prefs`. Command handlers still receive raw `prefs`.
:::

When a user changes a preference in Dupin, Dupin reloads the catalog with `reason: 'load'`.

### No string or secret preferences

Dupin has exactly three preference types. There is no free-text type, so there is no place for an API key, a token, a path, or a host name. The framework mirrors that deliberately:

- The type system rejects `type: 'string'`.
- At runtime `definePreferences` throws `FrameworkError('UNSUPPORTED_API', 'preference "k": Dupin has no string preference type')` at module load, with the hint `use checkbox, select or number; keep secrets out of preferences`.

What to do instead:

| Use case | Recommended approach |
| --- | --- |
| Known set of options (language, editor, terminal) | `select` preference |
| Bounded numeric setting | `number` preference with `min` and `max` |
| Free-text user input | Command argument or [form](views-and-forms.md) field, optionally saved in storage |
| File or directory path | `files` capability scope (the user chooses the path during consent) |
| Remote service credentials | Use an `http` scope for unauthenticated APIs, or an `exec` profile for a pre-configured CLI (such as `ssh` with `sshAgent`). Do not store secrets in preferences or typed storage. |

### The 16-preference limit

Dupin allows at most 16 preferences. `definePreferences` throws `FrameworkError('UNSUPPORTED_API', 'Dupin allows at most 16 preferences')` when it is given more, and `validateManifest` reports `too-many-preferences` for a manifest with more than 16. The error is thrown when the module loads, so it surfaces at build or test time, not on a keystroke.

### Manifest consistency

`dupin-fw check` (and `validateManifest(pkg, { extension })`) compares `dupin.preferences` in `package.json` against `extension.preferences.declarations`, after sorting keys recursively, so object key order is ignored while `options` array order is significant (it is the order the user sees). Any difference in keys or values is an error:

| Code | Severity | Meaning |
| --- | --- | --- |
| `preferences-mismatch` | error | `dupin.preferences` differs from `definePreferences()`. Hint: paste `preferences.declarations` into package.json. |
| `too-many-preferences` | error | More than 16 entries in `dupin.preferences`. |

Use `manifestFromExtension(ext, init)` to generate the `dupin` block from your definition without duplicating declarations.

## Typed storage

`defineStorage<T>()` gives `search` a `storage` object with `get`, `set`, `delete`, and `keys`, typed by an interface you supply. It is built on the `storage` service of the Dupin SDK.

### Minimal example

```ts
import { defineExtension, defineStorage, row } from '@dupin/framework'

export default defineExtension({
  name: 'counter',
  storage: defineStorage<{ count: number; name: string }>(),
  async search({ storage }) {
    const n = ((await storage.get('count')) ?? 0) + 1
    await storage.set('count', n)
    return [row({ title: `Searched ${n} times` })]
  },
})
```

Declare the `storage` capability in `package.json`, for example:

```json
{ "capabilities": { "storage": { "quotaBytes": 1048576 } } }
```

### Reference

`defineStorage<T extends object>()` returns a `StorageDef<T>`. In free-text `search`, `args.storage` is `TypedStorage<T>` (or `undefined` when no `storage` is defined on the extension). Keys and values are type-checked: `storage.get('nope')` is a compile error when `nope` is not in `T`.

| Method | Signature | Behavior |
| --- | --- | --- |
| `get` | `get<K extends keyof T & string>(key: K): Promise<T[K] \| undefined>` | Scans records for `key`; returns `undefined` if absent. |
| `set` | `set<K>(key: K, value: T[K]): Promise<void>` | Writes a keyed record, replacing any previous value for `key`. |
| `delete` | `delete<K>(key: K): Promise<boolean>` | Scans for `key`, deletes the record, and returns whether it existed. |
| `keys` | `keys(): Promise<(keyof T & string)[]>` | Scans all pages and returns all stored keys. |

### How it stores data

- Each key is stored as a record `{ k: key, v: value }` via `sdk.storage.put({ k, v }, { key })`, With Dupin's `key` option the new record replaces the one stored for that key before, keeps its ID, and lists as the newest.
- `get` and `delete` paginate through `sdk.storage.list({ limit: 200 })` until the key is found or pages are exhausted; `keys` reads all pages. Because reads are linear scans, cost grows with the number of records, so keep the number of keys small.
- Records that do not match `{ k: string, v }` (for example, records written directly via `sdk.storage.put`) are ignored by typed storage but still count toward your quota.
- Values must be JSON-serializable. Storing `undefined`, functions, or class instances is not supported, and there is no runtime schema validation on read or write.

### Limits from the Dupin storage service

These come from the `storage` capability (see `vendor/dupin.d.ts`), not from the framework:

| Limit | Value |
| --- | --- |
| Quota | `quotaBytes` in manifest (1 byte to 64 MiB) |
| Total records | Up to 10,000 (within quota) |
| Single record (JSON + blobs) | Up to 1 MiB, up to 16 blobs |
| Key length (`put`) | Up to 256 bytes |
| `list` page size | Default 50, max 200 |
| Retention | Optional `retentionDays` (1–3,650) |
| Sync | Optional `"sync": true` (requests `storage:sync`) |

Exceeding `quotaBytes` rejects with `DupinError('quota-exceeded')`; records over 1 MiB reject with `DupinError('too-large')`. These are `DupinError`s thrown by the host, not `FrameworkError`s, so typed storage does not translate them. A `put` that does not fit deletes nothing. Storage reads and writes (writes included) are allowed while the user types, and count toward the call's deadline (2 seconds in `search`).

### The `storage` capability

`validateManifest` reports `storage-undeclared` if `defineStorage()` is used without `dupin.capabilities.storage` (hint: add `{ "storage": { "quotaBytes": 1048576 } }`), and `invalid-storage` if `quotaBytes` is missing or non-numeric. `manifestFromExtension` adds `{ quotaBytes: 1048576 }` by default when `storage` is defined and you did not set one.

At runtime, a user who has not allowed the scope makes the first request fail with `disabled` or `needs-consent`, and the panel shows the consent prompt. That error is a `DupinError` from the host.

### Typed storage or `sdk.storage`?

| Use `defineStorage<T>()` for | Use `sdk.storage` directly for |
| --- | --- |
| Small sets of named settings or counters | Collections of records (notes, memos, history, bookmarks) |
| Values you read back by key | Records you list newest first, or open by `id` |
| Code in `search` (typed `storage` is only given there) | Actions, views, and forms, which get `sdk` but not `storage` |
| | Blobs (`blobs` option), `usage()`, or `clear()` |

The `memo` example stores one record per memo with `sdk.storage.put`, lists with `sdk.storage.list`, and opens a record by its `id` in a view. The `notes` migration does the same with `{ key }` for stable identity. Both are collections, which typed storage does not suit.

::: warning Availability of `args.storage`
`args.storage` is injected only in free-text `search`. In actions, views, forms, commands, middleware, and catalogs, use `sdk.storage` directly—or call `myStorage.use(sdk.storage)` to obtain a `TypedStorage<T>` instance.
:::

## Catalog

`defineCatalog` implements Dupin's `items` export: a list of items that Dupin holds in memory and filters natively as the user types. Your loader only runs when Dupin has no cached items, when `ttl` expires, after `sdk.items.invalidate()`, when preferences change, or when loading the next page (`reason: 'more'`). It never sees what the user types.

### Minimal example

From `examples/proc`:

```ts
import { defineCatalog, defineExtension } from '@dupin/framework'

export default defineExtension({
  name: 'proc',
  actions: [terminate],
  catalog: defineCatalog(async ({ sdk }) => {
    const { stdout } = await sdk.exec.run('processes')
    return {
      ttl: 5,
      items: parse(stdout ?? '').map((p) => ({
        id: String(p.pid),
        title: p.comm,
        subtitle: `pid ${p.pid}`,
        keywords: [String(p.pid)],
        actions: [terminate.with({ pid: p.pid }, { confirm: `Terminate ${p.pid}?` })],
      })),
    }
  }),
})
```

The entry module must export `items`. The generated entry does this when `catalog` is defined; `validateManifest` reports `missing-export` when an extension with a catalog does not export `items`.

### Loader arguments

`defineCatalog(load)` takes one function. Unlike most framework handlers it does not get `query` (Dupin does the matching). It receives:

| Argument | Type | Description |
| --- | --- | --- |
| `cursor` | `string \| null` | Cursor from the previous response, or `null` when Dupin holds no catalog. |
| `reason` | `'load' \| 'more' \| 'expired' \| 'invalidated'` | Why Dupin called the loader (`load`: initial load or preference change; `more`: previous response had `more: true`; `expired`: `ttl` elapsed; `invalidated`: an action or event handler called `sdk.items.invalidate()`). |
| `prefs` | `Preferences` | Raw preferences. Call `preferences.parse(prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module. The catalog may read with host services and write `storage`, but may not do anything that needs an action the user chose. |

### Result shapes

Return an `ItemsResult` (or `Promise<ItemsResult>`):

| Form | Shape | Effect |
| --- | --- | --- |
| Array | `CatalogueItem[]` | Replaces the entire catalog. |
| List | `{ items, ttl?, cursor?, more? }` or `{ sections, ttl?, cursor?, more? }` | Replaces the catalog (or returns the first page when `more: true`). |
| Update | `{ type: 'update', prepend?, append?, replace?, remove?, ttl?, cursor?, more? }` | Incrementally updates the held catalog by item `id`. |

| Field | Type | Description |
| --- | --- | --- |
| `ttl` | `number` (1–86,400 s) | Seconds before Dupin refreshes the catalog. If omitted, reloads only on invalidation or preference change. |
| `cursor` | `string` (up to 256 bytes) | Passed back as `cursor` on the next call. |
| `more` | `boolean` | Prompts Dupin to call again immediately with `reason: 'more'` and the returned `cursor`. |
| `prepend` / `append` | `CatalogueItem[]` | Inserts new items before or after existing ones. |
| `replace` | `CatalogueItem[]` | Replaces existing items matching each item's `id`. |
| `remove` | `string[]` | Drops items by `id`. |

Dupin limits each response to 500 items (or 500 removals) and 1 MiB of text, and the total held catalog to 10,000 items and 8 MiB of text.

A `CatalogueItem` (Dupin's SDK type name) is an `Item` without `answer`, with a required `id` and optional matching metadata:

| Field | Description |
| --- | --- |
| `id` | Required unique identifier, kept as the list changes. Dupin applies updates and remembers picks by it. |
| `aliases` | Up to 16 alternate names (up to 64 bytes each), matched with the same weight as `title`. |
| `keywords` | Up to 16 keywords (up to 64 bytes each), ranked below an equal `title` match. |
| `matchText` | With `"match": "words"`, up to 64 KiB of extra text that finds the item but is never shown. |
| `time` | Epoch milliseconds; the subtitle starts with how long ago that was. |

### Paging with `more` and updates

The `proc` migration (`migrations/proc`) serves processes in parts of 400, using the cursor as the last PID and appending later parts:

```ts
catalog: defineCatalog(async ({ sdk, reason, cursor }) => {
  const after = reason === 'more' ? Number(cursor ?? 0) : 0
  const part = (await listProcesses(sdk)).filter((p) => p.pid > after).slice(0, 400)
  const items = part.map(toItem)
  const last = part.at(-1)?.pid ?? after
  const answer = { ttl: 2, cursor: String(last), more: hasPidsAfter(last) }
  return reason === 'more' ? { type: 'update', append: items, ...answer } : { items, ...answer }
})
```

The first part is a list that replaces the catalog; each `more` part is an update that appends.

### Invalidating

Call `sdk.items.invalidate()` from an action or event handler after it changes what the catalog lists. Dupin asks again, with `reason: 'invalidated'` and the previous cursor, before the next use. The `port` and `proc` migrations do this after terminating a process. In tests, inspect `client.host.invalidations()`.

### Matching and `defaultSearch`

Two manifest fields in `package.json` control how Dupin matches catalog items (add them manually; `manifestFromExtension` does not generate them):

| Manifest key | Behavior |
| --- | --- |
| `match` | `'fuzzy'` (default) ranks items like apps; `'words'` matches items containing every typed word in catalog order. |
| `defaultSearch` | `true` includes catalog items in Dupin's main search alongside apps without exposing the query to your extension. |

The `window-management` migration uses `"defaultSearch": true` with a catalog that has no I/O: a fixed list of commands with `keywords` for the spellings people type.

### Behaviour and edge cases

- A catalog-only extension exports `items` and omits `search`, unless the extension also has `search` or `commands`.
- `native.items` takes precedence over `catalog` if both are set.
- Middleware wraps catalog calls with `kind: 'items'`, `name: 'items'`, and `query: ''` (see [Middleware and Plugins](middleware-and-plugins.md)).
- Catalog items carry actions built with `.with(payload)`, so the 4 KiB action data limit applies per row action.
- `prefs` is raw, so remember to `parse` it.

### Errors

The search and view wrappers turn a `FrameworkError` into an error row, and the action wrapper into a toast. Catalog loaders have no such wrapper: any error thrown by the loader, including a `FrameworkError`, propagates to Dupin. Catch what you can handle and return an item that explains it, or let it fail. Host errors (`DupinError`, with codes such as `needs-consent`, `disabled`, `timeout`) are thrown as-is.

## Runtime constraints that matter here

The canonical list is in [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance). Specific to these features:

- Every call runs in a fresh engine, so module-level variables are lost. Persist with storage and carry paging state in `cursor`.
- There is no `TextEncoder`, timer, `console`, or `Intl`. Count UTF-8 bytes by hand when checking byte limits.
- Action data is limited to 4 KiB, page state to 16 KiB, and titles to 512 bytes. A `search` answer has a 2 second budget.
- `ttl` is at least 1 second; rely on `ttl` and `invalidate()` rather than refreshing more often than the data changes.

## Gotchas

- **Raw `prefs`:** Only free-text `search` receives parsed `prefs`; call `preferences.parse(prefs)` in commands, actions, views, catalogs, and middleware.
- **Keep `package.json` in sync:** Update `dupin.preferences` when changing `definePreferences()` or `dupin-fw check` will fail with `preferences-mismatch`.
- **Linear scans in typed storage:** `get()` of a missing key scans every page of records.
- **Unique catalog IDs:** Every `CatalogueItem` must have a unique `id`; duplicates are your bug.
- **Preference declarations:** `definePreferences` throws at module load for more than 16 entries or `type: 'string'`.
- **Testing:** `createTestClient(ext).items('more', '400')` tests pagination; `client.host.stored()` inspects stored records. Note that the mock storage ignores `quotaBytes`.

## See also

- [Actions](actions.md)
- [Middleware and Plugins](middleware-and-plugins.md)
- [Testing](testing.md)
- [API Reference](api.md)
- [Compatibility](compatibility.md)
