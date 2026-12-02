# Preferences, storage and catalog

Three small features connect an extension to what Dupin holds on its behalf. **Preferences** are the settings the user edits in Dupin, declared once in TypeScript and read back with types. **Typed storage** is a key-value view over the package's encrypted record store. A **catalog** is a list of items that Dupin keeps, matches natively as the user types, and asks you to refresh only when needed. All three are optional fields of [`defineExtension`](api.md).

[[toc]]

## Preferences

`definePreferences` declares up to 16 settings. The same object gives you the block for `package.json` (`.declarations`) and a typed reader (`.parse`).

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

Paste `preferences.declarations` into `dupin.preferences` of `package.json`, or generate the whole `dupin` block with `manifestFromExtension` (see [Manifest consistency](#manifest-consistency)).

### Reference

`definePreferences(declarations)` takes a record from preference key to spec and returns a `PreferencesDef`.

| Spec `type` | Fields | Value type |
| --- | --- | --- |
| `'checkbox'` | `title: string`, `default: boolean` | `boolean` |
| `'select'` | `title: string`, `options: readonly string[]`, `default: string` | the union of `options` (the declaration is a `const` generic, so literals are kept) |
| `'number'` | `title: string`, `min: number`, `max: number`, `default: number` | `number` |

| Member of `PreferencesDef<V>` | Meaning |
| --- | --- |
| `declarations` | The record you passed in, unchanged. It has the exact shape of Dupin's `PreferenceDeclaration`, so it can be pasted into `dupin.preferences`. |
| `parse(raw)` | Reads typed values from the raw `Preferences` object Dupin hands each call. Returns a value for every key. |

These types are exactly Dupin's `PreferenceDeclaration` (see `vendor/dupin.d.ts`): the framework adds no extra types.

### How `parse` behaves

`parse` never throws. For every declared key it checks the raw value and falls back to that key's `default` when the check fails:

| Type | The raw value is used only when |
| --- | --- |
| `checkbox` | it is a boolean |
| `select` | it is a string and is one of `options` |
| `number` | it is a number with `min <= value <= max` |

Keys that are not declared are dropped from the result. Dupin normally supplies a value or the default for every declared preference, so the fallback matters mostly after you edit a declaration (for example removing an option the user had chosen) or when running outside Dupin, such as in tests that pass `preferences: { limit: 99 }` and observe the default `3`.

`definePreferences` does not validate that `default` is itself one of `options` or inside `min..max`, and does not check `min <= max`. Dupin validates the manifest when the package is installed, so keep defaults valid.

### Where preferences arrive

The shape of `prefs` depends on the handler:

| Handler | `prefs` is | What to do |
| --- | --- | --- |
| Extension-level `search` | **Parsed and typed** (`PreferenceValues`) when the extension has `preferences`; the raw object otherwise | Use directly |
| Command `search` / `suggest` | Raw `Preferences` (`Readonly<Record<string, Json>>`) | `preferences.parse(prefs)` |
| `defineAction` `run` | Raw | `preferences.parse(prefs)` |
| `defineView` `render`, form `submit` | Raw | `preferences.parse(prefs)` |
| `defineCatalog` loader | Raw | `preferences.parse(prefs)` |
| Middleware `ctx.prefs` | Raw | `preferences.parse(ctx.prefs)` |

The pattern from the `repo` migration, which reads preferences in a catalog and in actions:

```ts
const preferenceDefs = definePreferences({
  editor: { title: 'Open in editor', type: 'select', options: ['Visual Studio Code', 'Cursor', 'Zed'], default: 'Visual Studio Code' },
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

::: tip
Hybrid extensions with commands: the command handlers do **not** receive parsed values even though the extension declares `preferences`. Only the free-text `search` does.
:::

When a preference changes, Dupin asks the catalog again with `reason: 'load'`.

### No string or secret preferences

Dupin has exactly three preference types. There is no free-text type, so there is no place for an API key, a token, a path or a host name. The framework mirrors that deliberately:

- The type system rejects `type: 'string'`.
- At runtime `definePreferences` throws `FrameworkError('UNSUPPORTED_API', 'preference "k": Dupin has no string preference type')` with the hint `use checkbox, select or number; keep secrets out of preferences`.

What to do instead:

| Need | Approach |
| --- | --- |
| Pick one of a few known values (a language, an editor, a terminal) | `select` |
| A bounded numeric setting | `number` with `min` and `max` |
| A free-text value the user types per use | A command argument or a [form](api.md) field, optionally remembered in typed storage |
| A path or folder | A `files` capability scope: the user picks the path when allowing it |
| A credential for a remote service | Prefer an `http` capability against an origin that needs no secret, or an `exec` profile of a program the user already configured (such as `ssh` with `sshAgent`). Do not store secrets in preferences or typed storage |

### The 16-preference limit

Dupin allows at most 16 preferences. `definePreferences` throws `FrameworkError('UNSUPPORTED_API', 'Dupin allows at most 16 preferences')` when it is given more, and `validateManifest` reports `too-many-preferences` for a manifest with more than 16. The error is thrown when the module loads, which is what you want: it surfaces at build or test time, not on a keystroke.

### Manifest consistency

`dupin-fw check` (and `validateManifest(pkg, { extension })`) compares `dupin.preferences` in `package.json` with `extension.preferences.declarations`, after sorting keys recursively. Any difference in keys or values is an error:

| Code | Severity | Meaning |
| --- | --- | --- |
| `preferences-mismatch` | error | `dupin.preferences` differs from `definePreferences()`. Hint: paste `preferences.declarations` into package.json. |
| `too-many-preferences` | error | More than 16 entries in `dupin.preferences`. |

Array order inside `options` is significant (it is the order the user sees), only object key order is ignored. `manifestFromExtension(ext, init)` builds the `dupin` block including `preferences`, so you write them once.

## Typed storage

`defineStorage<T>()` gives search a `storage` object with `get`, `set`, `delete` and `keys`, typed by an interface you supply. It is built on the `storage` service of the Dupin SDK.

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

The package needs the `storage` capability, for example `"capabilities": { "storage": { "quotaBytes": 1048576 } }`.

### Reference

`defineStorage<T extends object>()` returns a `StorageDef<T>`. In `search`, `args.storage` is a `TypedStorage<T>` (it is `undefined` when the extension declares no `storage`):

| Method | Signature | Behaviour |
| --- | --- | --- |
| `get` | `get<K extends keyof T & string>(key: K): Promise<T[K] \| undefined>` | Scans for the record with that key; `undefined` when absent. |
| `set` | `set<K>(key: K, value: T[K]): Promise<void>` | Writes one keyed record, replacing any previous value. |
| `delete` | `delete<K>(key: K): Promise<boolean>` | Scans for the record, deletes it, resolves to whether something was deleted. |
| `keys` | `keys(): Promise<(keyof T & string)[]>` | Scans all pages and lists every key present. |

Keys and values are type-checked: `storage.get('nope')` is a compile error when `nope` is not in `T`.

### How it stores data

- Each key is one record `{ k: key, v: value }`. `set` calls `sdk.storage.put({ k, v }, { key })`. With Dupin's `key` option the new record replaces the one stored for that key before, keeps its ID and lists as the newest.
- Reads scan. `get` and `delete` page through `sdk.storage.list({ limit: 200 })` (200 is the maximum Dupin allows) until the key is found or the pages run out. `keys` always reads every page. Cost grows with the number of records, so keep the key count small.
- Records that are not `{ k: string, v }` objects (for example ones written with `sdk.storage.put` elsewhere in the same package) are ignored by the typed view but still occupy the store.
- Values must be JSON. Storing `undefined`, functions or class instances is not supported; there is no runtime validation.

### Limits from the Dupin storage service

These come from the `storage` capability (see `vendor/dupin.d.ts` and Dupin's extension permissions guide), not from the framework:

| Limit | Value |
| --- | --- |
| Quota | `quotaBytes` in the manifest, from 1 byte to 64 MiB |
| Records kept | Up to 10,000, within the quota |
| One record (JSON plus blobs) | At most 1 MiB, up to 16 blobs |
| Key passed to `put` | Up to 256 bytes |
| `list` page | 50 by default, 200 at most |
| Retention | Optional `retentionDays` (1 to 3,650): older records are deleted |
| Sync | Optional `"sync": true`, which asks for `storage:sync` |

A `put` that does not fit fails with `quota-exceeded` and deletes nothing; one over 1 MiB fails with `too-large`. These are `DupinError`s thrown by the host, not `FrameworkError`s, so the typed storage does not translate them.

The `storage` capability is usable while the user types, writes included, and its requests count against the call's deadline (2 seconds in `search`).

### The `storage` capability

`validateManifest` raises `storage-undeclared` when the extension defines `storage` but `dupin.capabilities.storage` is missing (hint: add `{ "storage": { "quotaBytes": 1048576 } }`), and `invalid-storage` when the declaration has no numeric `quotaBytes`. `manifestFromExtension` adds `{ quotaBytes: 1048576 }` for you when the extension defines storage and you did not set one.

At runtime, a user who has not allowed the scope makes the first request fail with `disabled` or `needs-consent`; the panel shows the consent prompt. That error is a `DupinError` from the host.

### Typed storage or `sdk.storage`?

| Use typed storage for | Use `sdk.storage` directly for |
| --- | --- |
| A handful of named settings or counters | A collection of records (notes, history, bookmarks) |
| Values you read back by key | Records you list newest first, or open by `id` |
| Code in `search` (typed `storage` is only given there) | Actions, views and forms, which get `sdk` but not `storage` |
| | Blobs (`blobs` option), `usage()`, `clear()` |

The `memo` example stores one record per memo with `sdk.storage.put`, lists with `sdk.storage.list`, and opens a record by its `id` in a view. The `notes` migration does the same with `{ key }` for stable identity. Both are collections, which is the case typed storage does not suit.

::: warning
Typed storage is only available as `args.storage` in the extension-level `search`. In actions, views, forms, commands, middleware and the catalog use `sdk.storage` (or `extension.storage.use(sdk.storage)` in your own helper).
:::

## Catalog

`defineCatalog` declares the `items` export: a list Dupin holds in memory and matches natively as the user types. Your loader runs only when Dupin has nothing, when a `ttl` expires, when you call `items.invalidate()`, when preferences change, or for the next part of a paged answer. It never sees what the user types.

### Minimal example

From `examples/proc`:

```ts
import { defineAction, defineCatalog, defineExtension, toast } from '@dupin/framework'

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

The entry module must export `items`. The generated entry does this when the extension has a `catalog`; `validateManifest` reports `missing-export` when an extension with a catalog does not export `items`.

### Loader arguments

`defineCatalog(load)` takes one function. Unlike most framework handlers it does not get `query` (Dupin does the matching).

| Argument | Type | Meaning |
| --- | --- | --- |
| `cursor` | `string \| null` | The `cursor` of the previous answer, or `null` when Dupin holds no catalogue |
| `reason` | `'load' \| 'more' \| 'expired' \| 'invalidated'` | `load`: Dupin holds nothing (first use, or a preference changed). `more`: the previous answer had `more: true`. `expired`: its `ttl` passed. `invalidated`: an action or event handler called `items.invalidate()` |
| `prefs` | `Preferences` | **Raw** preferences. Use `definePreferences(...).parse(prefs)` for types |
| `sdk` | `DupinSDK` | The host module. The catalog may read with host services and write `storage`, but not do anything that needs an action the user chose |

### Result shapes

The loader returns an `ItemsResult` (or a promise of one), in one of three forms:

| Form | Shape | Effect |
| --- | --- | --- |
| Array | `CatalogueItem[]` | The whole catalogue, replacing what Dupin holds |
| List | `{ items, ttl?, cursor?, more? }` or `{ sections, ttl?, cursor?, more? }` | The whole catalogue, or its first part when `more: true`. `type: 'list'` is optional |
| Update | `{ type: 'update', prepend?, append?, replace?, remove?, ttl?, cursor?, more? }` | Changes to what Dupin holds, by item `id` |

| Field | Type | Meaning |
| --- | --- | --- |
| `ttl` | seconds, 1 to 86,400 | Dupin asks again after this long. Without it, only when invalidated (or on a preference change) |
| `cursor` | string, up to 256 bytes | Handed back as `ctx.cursor` next time |
| `more` | boolean | Ask again at once, with `cursor`, for the next part |
| `prepend` | `CatalogueItem[]` | Items Dupin does not hold yet, before the others, in this order |
| `append` | `CatalogueItem[]` | Items Dupin does not hold yet, after the others |
| `replace` | `CatalogueItem[]` | Items that take the place of the ones with their `id` |
| `remove` | `string[]` | The `id` of each item to drop |

Limits: up to 500 items (or 500 removals) and 1 MiB of text in one answer; up to 10,000 items and 8 MiB of text held overall.

A `CatalogueItem` is a search `Item` without `answer`, with a required `id` and these extras:

| Field | Meaning |
| --- | --- |
| `id` | Required. Kept as the list changes; Dupin applies updates and remembers picks by it |
| `aliases` | Up to 16 other names of up to 64 bytes, matched as the title is |
| `keywords` | Up to 16 words of up to 64 bytes, matched below an equal title match |
| `matchText` | With `"match": "words"`, up to 64 KiB of extra text that finds the item but never shows |
| `time` | Milliseconds since the epoch; the subtitle starts with how long ago that was |

### Paging with `more` and updates

The `proc` migration serves processes in parts of 400, using the cursor as the last PID and appending later parts:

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

The first part is a list that replaces the catalogue; each `more` part is an update that appends.

### Invalidating

Call `sdk.items.invalidate()` from an action (or event handler) after it changes what the catalog lists. Dupin asks again, with `reason: 'invalidated'` and the previous cursor, before the next use. The `port` and `proc` migrations do this after terminating a process. In tests, `client.host.invalidations()` returns how many times it was called.

### Matching and `defaultSearch`

Matching is done by Dupin. Two manifest keys shape it (neither is written by the framework; add them to `package.json` yourself):

| Manifest key | Meaning |
| --- | --- |
| `match` | `'fuzzy'` ranks items as apps are ranked; `'words'` keeps items holding every typed word, in catalogue order |
| `defaultSearch` | `true` lists the catalogue in the main search too, ranked with apps. The package never sees what is typed there |

The `window-management` migration uses `"defaultSearch": true` with a catalog that has no I/O: a fixed list of commands with `keywords` for the spellings people type.

### Behaviour and edge cases

- A catalog-only extension exports no `search`. The adapter exposes `items` and omits `search` unless the extension also has `search` or `commands`.
- `native.items` wins over a catalog if both are set.
- Middleware wraps the catalog with `kind: 'items'`, `name: 'items'`, `query: ''` (see [Middleware and plugins](middleware-and-plugins.md)).
- Catalog items carry actions built with `.with(payload)`, so the action data limit of 4 KiB applies per row action.
- `prefs` is raw, so remember to `parse` it.

### Errors

The search and view wrappers turn a `FrameworkError` into an error row, and the action wrapper into a toast. The catalog has no such wrapper: any error thrown by the loader, including a `FrameworkError`, propagates to Dupin. Catch what you can handle and return an item that explains it, or let it fail. Errors from the host (`DupinError`, with codes such as `needs-consent`, `disabled`, `timeout`) are thrown as-is.

## Runtime constraints that matter here

- Every call runs in a fresh engine, so module-level variables are lost. Persist with storage; carry paging state in `cursor`.
- There is no `TextEncoder`, timer, `console` or `Intl`. Count UTF-8 bytes by hand when checking byte limits.
- Action data is limited to 4 KiB and page state to 16 KiB; titles to 512 bytes. A `search` answer has a 2 second budget.
- `ttl` is at least 1 second; rely on `ttl` and `invalidate()` rather than refreshing more often than the data changes.

## Gotchas

- Command, action, view and catalog `prefs` are raw; only free-text `search` gets parsed preferences.
- `definePreferences` throws at module load for more than 16 entries or `type: 'string'`.
- Edit `package.json` after changing a preference declaration, or `dupin-fw check` reports `preferences-mismatch`.
- Typed storage scans all pages for a miss, so `get` of an absent key costs a full scan.
- A catalog item needs an `id`; duplicates are your bug.
- Tests: `createTestClient(ext).items('more', '400')` exercises paging; `client.host.stored()` shows records, and mock `storage` ignores quota.

## See also

- [Actions](actions.md)
- [Middleware and plugins](middleware-and-plugins.md)
- [Testing](testing.md)
- [API overview](api.md)
- [Compatibility](compatibility.md)
