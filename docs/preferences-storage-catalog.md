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
| `'select'` | `title: string`, `options: readonly string[]`, `default: string` | Union of `options` literals |
| `'number'` | `title: string`, `min: number`, `max: number`, `default: number` | `number` |

| `PreferencesDef<V>` member | Description |
| --- | --- |
| `declarations` | The declaration record in Dupin's `PreferenceDeclaration` shape. |
| `parse(raw)` | Reads typed values from Dupin's raw `Preferences` object, falling back to each field's `default` if missing or out of range. |

### How `parse` behaves

`parse` never throws. For each declared key, it uses the raw value only if it passes validation; otherwise it returns `default`:

| `type` | Raw value is accepted when |
| --- | --- |
| `checkbox` | `typeof value === 'boolean'` |
| `select` | `typeof value === 'string'` and present in `options` |
| `number` | `typeof value === 'number'` and `min <= value <= max` |

Undeclared keys are dropped. `definePreferences` does not check that `default` itself is within `options` or `min..max` (Dupin validates the manifest on install).

### Where `prefs` is parsed

| Handler | `prefs` argument | Usage |
| --- | --- | --- |
| Free-text `search` | Parsed and typed (`PreferenceValues`) when `preferences` is set on `defineExtension` | Use directly |
| Command `search` / `suggest` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineAction` `run` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineView` `render`, form `submit` | Raw `Preferences` | Call `preferences.parse(prefs)` |
| `defineCatalog` loader | Raw `Preferences` | Call `preferences.parse(prefs)` |
| Middleware `ctx.prefs` | Raw `Preferences` | Call `preferences.parse(ctx.prefs)` |

Example from `migrations/repo`:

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

Dupin supports only `checkbox`, `select`, and `number` preferences—there is no free-text or secret preference type. `@dupin/framework` enforces this at both compile time and runtime: passing `type: 'string'` throws `FrameworkError('UNSUPPORTED_API')` at module load time.

| Use case | Recommended approach |
| --- | --- |
| Known set of options (language, editor, terminal) | `select` preference |
| Bounded numeric setting | `number` preference with `min` and `max` |
| Free-text user input | Command argument or [form](views-and-forms.md) field, optionally saved in storage |
| File or directory path | `files` capability scope (the user chooses the path during consent) |
| Remote service credentials | Use an `http` scope for unauthenticated APIs, or an `exec` profile for a pre-configured CLI (such as `ssh` with `sshAgent`). Do not store secrets in preferences or storage. |

### The 16-preference limit

Dupin allows at most 16 preferences. `definePreferences` throws `FrameworkError('UNSUPPORTED_API')` if more than 16 are declared, and `validateManifest` reports `too-many-preferences`.

### Manifest consistency

`dupin-fw check` (and `validateManifest(pkg, { extension })`) compares `dupin.preferences` in `package.json` against `extension.preferences.declarations`, ignoring object key order (while preserving `options` array order):

| Code | Severity | Meaning |
| --- | --- | --- |
| `preferences-mismatch` | error | `dupin.preferences` differs from `definePreferences()`. |
| `too-many-preferences` | error | More than 16 entries in `dupin.preferences`. |

Use `manifestFromExtension(ext, init)` to generate the `dupin` block from your definition without duplicating declarations.

## Typed storage

`defineStorage<T>()` provides a typed key-value interface (`get`, `set`, `delete`, `keys`) backed by Dupin's `storage` service.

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

`defineStorage<T extends object>()` returns a `StorageDef<T>`. In free-text `search`, `args.storage` is `TypedStorage<T>` (or `undefined` when no `storage` is defined on the extension):

| Method | Signature | Behavior |
| --- | --- | --- |
| `get` | `get<K extends keyof T & string>(key: K): Promise<T[K] \| undefined>` | Scans records for `key`; returns `undefined` if absent. |
| `set` | `set<K>(key: K, value: T[K]): Promise<void>` | Writes a keyed record, replacing any previous value for `key`. |
| `delete` | `delete<K>(key: K): Promise<boolean>` | Scans for `key`, deletes the record, and returns whether it existed. |
| `keys` | `keys(): Promise<(keyof T & string)[]>` | Scans all pages and returns all stored keys. |

### How it stores data

- Each key is stored as a record `{ k: key, v: value }` via `sdk.storage.put({ k, v }, { key })`, which replaces any existing record for that key.
- `get` and `delete` paginate through `sdk.storage.list({ limit: 200 })` until the key is found or pages are exhausted; `keys` reads all pages. Because reads are linear scans, keep the number of keys small.
- Records that do not match `{ k: string, v }` (for example, records written directly via `sdk.storage.put`) are ignored by typed storage but still count toward your quota.
- Values must be JSON-serializable. There is no runtime schema validation on read or write.

### Dupin storage limits

| Limit | Value |
| --- | --- |
| Quota | `quotaBytes` in manifest (1 byte to 64 MiB) |
| Total records | Up to 10,000 (within quota) |
| Single record (JSON + blobs) | Up to 1 MiB, up to 16 blobs |
| Key length (`put`) | Up to 256 bytes |
| `list` page size | Default 50, max 200 |
| Retention | Optional `retentionDays` (1–3,650) |
| Sync | Optional `"sync": true` (requests `storage:sync`) |

Exceeding `quotaBytes` rejects with `DupinError('quota-exceeded')`; records over 1 MiB reject with `DupinError('too-large')`. Storage reads and writes are allowed during `search` and count toward the 2-second budget.

### Manifest validation for storage

`validateManifest` reports `storage-undeclared` if `defineStorage()` is used without `dupin.capabilities.storage`, and `invalid-storage` if `quotaBytes` is missing or non-numeric. `manifestFromExtension` adds `{ quotaBytes: 1048576 }` by default when `storage` is defined.

### Typed storage vs. `sdk.storage`

| Use `defineStorage<T>()` for | Use `sdk.storage` directly for |
| --- | --- |
| Small sets of named settings or counters | Collections of records (notes, memos, history, bookmarks) |
| Key-based lookups in `search` | Newest-first listing or lookup by record `id` |
| | Blobs, `usage()`, or `clear()` |

::: warning Availability of `args.storage`
`args.storage` is injected only in free-text `search`. In actions, views, forms, commands, middleware, and catalogs, use `sdk.storage` directly—or call `myStorage.use(sdk.storage)` to obtain a `TypedStorage<T>` instance.
:::

## Catalog

`defineCatalog` implements Dupin's `items` export: a list of items that Dupin holds in memory and filters natively as the user types. Your loader only runs when Dupin has no cached items, when `ttl` expires, after `sdk.items.invalidate()`, when preferences change, or when loading the next page (`reason: 'more'`).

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

The generated entry exports `items` automatically when `catalog` is defined.

### Loader arguments

`defineCatalog(load)` receives:

| Argument | Type | Description |
| --- | --- | --- |
| `cursor` | `string \| null` | Cursor from the previous response, or `null` when Dupin holds no catalog. |
| `reason` | `'load' \| 'more' \| 'expired' \| 'invalidated'` | Why Dupin called the loader (`load`: initial load or preference change; `more`: previous response had `more: true`; `expired`: `ttl` elapsed; `invalidated`: `sdk.items.invalidate()` was called). |
| `prefs` | `Preferences` | Raw preferences. Call `preferences.parse(prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module (read-only host services and `storage` are permitted). |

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
| `id` | Required unique identifier used for updates and frecency ranking. |
| `aliases` | Up to 16 alternate names (up to 64 bytes each), matched with the same weight as `title`. |
| `keywords` | Up to 16 keywords (up to 64 bytes each), ranked below an equal `title` match. |
| `matchText` | Up to 64 KiB of hidden searchable text (used with `"match": "words"`). |
| `time` | Epoch milliseconds; Dupin prepends a relative timestamp to the subtitle. |

### Paging with `more`

Example from `migrations/proc`, loading processes in batches of 400:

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

### Invalidating the catalog

Call `sdk.items.invalidate()` from an action or event handler after modifying underlying data. Dupin will invoke the loader with `reason: 'invalidated'` before the next use. In tests, inspect `client.host.invalidations()`.

### Matching and `defaultSearch`

Two manifest fields in `package.json` control how Dupin matches catalog items (add them manually; `manifestFromExtension` does not generate them):

| Manifest key | Behavior |
| --- | --- |
| `match` | `'fuzzy'` (default) ranks items like apps; `'words'` matches items containing every typed word in catalog order. |
| `defaultSearch` | `true` includes catalog items in Dupin's main search alongside apps without exposing the query to your extension. |

### Behavior and errors

- A catalog-only extension exports `items` and omits `search`.
- `native.items` takes precedence over `catalog` if both are set.
- Middleware wraps catalog calls with `kind: 'items'`, `name: 'items'`, and `query: ''`.
- Unlike `search`, `actions`, and `views`, catalog loaders have **no `FrameworkError` translation**: any thrown error (including `FrameworkError` and `DupinError`) propagates directly to Dupin.

## Constraints and pitfalls

- **Raw `prefs`:** Only free-text `search` receives parsed `prefs`; call `preferences.parse(prefs)` in commands, actions, views, catalogs, and middleware.
- **Keep `package.json` in sync:** Update `dupin.preferences` when changing `definePreferences()` or `dupin-fw check` will fail with `preferences-mismatch`.
- **Linear scans in typed storage:** `get()` of a missing key scans every page of records.
- **Unique catalog IDs:** Every `CatalogueItem` must have a unique `id`.
- **Testing:** `createTestClient(ext).items('more', '400')` tests pagination; `client.host.stored()` inspects stored records. Note that the mock storage ignores `quotaBytes`.
- See [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance) for general QuickJS runtime limits.

## See also

- [Actions](actions.md)
- [Middleware and Plugins](middleware-and-plugins.md)
- [Testing](testing.md)
- [API Reference](api.md)
- [Compatibility](compatibility.md)
