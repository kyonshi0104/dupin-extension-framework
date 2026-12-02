# Concepts

This page explains how `@dupin/framework` turns a declarative definition into something Dupin can run, why the API is
shaped the way it is, and what you give up (on purpose) compared with a general-purpose framework. Read it once before
the feature pages; the rest of the documentation assumes this model.

## The layers

An extension is built from four layers. Each one only knows about the layer directly below it.

```text
Dupin runtime (QuickJS, apiVersion 5)
  calls the named exports of one ESM file: search, items, actions, views, events, filters
        ^
generated entry module            (dupin-fw build writes it; you rarely see it)
  import * as host from 'dupin'
  const adapter = createAdapter(extension, { host })
  export const search = adapter.search  ...
        ^
createAdapter(extension, { host })
  routes the query, validates payloads, runs middleware and plugins, turns FrameworkError into rows and toasts
        ^
your definitions
  defineExtension({ commands, actions, views, forms, preferences, storage, catalog, search, ... })
```

- **Dupin runtime.** Loads the bundle named by `dupin.main` in `package.json` and calls its *named* exports. Dupin
  never reads a `default` export. Every call (one search, one action, one view render, one `items` load) runs in a
  fresh JavaScript engine.
- **Generated entry.** `dupin-fw build` (or `buildExtension({ extension })`) imports your `src/extension.ts`, asks
  `createAdapter` which exports it would provide, and writes an entry that exports exactly those names. Only `dupin`
  stays external in the bundle. If you prefer to write the entry yourself, see the example below.
- **`createAdapter`.** The only piece that touches Dupin's types. It returns an `Adapter`, an object with optional
  `search`, `items`, `actions`, `views`, `events` and `filters` properties, each in Dupin's own signature.
- **Your definitions.** Plain data plus handlers. Nothing in them depends on Dupin being present, which is why
  [`createTestClient`](testing.md) can run them against a mock host.

A hand-written entry looks like this:

```ts
// src/main.ts (only when you do not use `src/extension.ts` + dupin-fw)
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'

const adapter = createAdapter(extension, { host })

export const search = adapter.search
export const actions = adapter.actions
export const views = adapter.views
```

::: warning
Export only the names the adapter actually provides. `adapter.actions` is `undefined` when no action, form or native
`actions` exist, and an export Dupin cannot call is a mistake in the entry. The generated entry avoids this by writing
`export const ...` for exactly `Object.keys(createAdapter(extension))`.
:::

## What an extension is

`defineExtension` returns its argument unchanged (with types inferred). The fields map onto Dupin's exports like this.

| Field | Type | Becomes |
| --- | --- | --- |
| `name` | `string` | Used in generated docs; not sent to Dupin |
| `preferences` | `PreferencesDef` | Typed `prefs` for free-text `search`; `.declarations` is the manifest block |
| `storage` | `StorageDef` | Typed `storage` argument of `search` |
| `plugins` | `Plugin[]` | Middleware, extra actions and extra handler arguments |
| `middleware` | `Middleware[]` | Wraps search, action, view and catalog calls, after plugin middleware |
| `commands` | `CommandDef[]` | The `search` export (routing, parsing, suggestions) |
| `search` | function | The `search` export; with `commands`, the fallback handler |
| `actions` | `ActionLike[]` | Entries of the `actions` export, keyed by action name |
| `views` | `ViewDef[]` | Entries of the `views` export |
| `forms` | `FormDef[]` | A view named `name` and an action named `name_submit` |
| `catalog` | `CatalogDef` | The `items` export |
| `native` | `NativeExports` | Raw `items`, `events`, `filters`, `views`, `actions`; merged over generated ones |

Dupin's `events` and `filters` exports have no framework wrapper. You provide them through `native` and the adapter
passes them through untouched.

The adapter returns a `search` export only when you defined `search` or at least one command. It returns `actions` when at
least one action (including a form's submit action or a plugin's action) is registered or `native.actions` exists, and
`views` when a view, a form or `native.views` exists.

## The execution model: a fresh engine per call

Dupin starts a new JavaScript engine for every call. Consequences:

- **Module-level variables do not persist.** A `let counter = 0` at the top of your file is `0` on every call. A cache
  you fill in `search` is gone when the user presses Enter on a row. Do not build designs around it.
- **Top-level work is paid every time.** Heavy imports and large tables are re-evaluated per call; the 2 second search
  budget includes that. The framework keeps its own runtime small (the whole public API minifies below 30 KiB) for this reason.
- **State travels in explicit channels.**

| Channel | Scope | Limit | Use for |
| --- | --- | --- | --- |
| Action `data` | One row action | 4 KiB JSON | Telling a handler what to do and to what |
| Page state (`ctx.state`, view `input`) | One pushed page | 16 KiB JSON | What a page shows; changed with `replaceState` |
| `items` `cursor` | The catalog | A string | Resuming a paged catalog load |
| `storage` / `sdk.storage` | The extension, persistent | Manifest `quotaBytes` | Anything that must outlive a call |
| Preferences | The user's settings | 16 declarations | Configuration |

So a row never says "run this closure"; it says "run the action named `remove` with data `{ id: 'r7' }`". The handler
gets its data back, re-validated, in a brand new engine.

### The handler argument shape

Every framework handler receives **one object**, never positional arguments. The common members:

| Member | Where | Meaning |
| --- | --- | --- |
| `input` | actions, views, forms | Validated payload (action `data`, or page state for views) |
| `ctx` | actions, views | Dupin's frozen context: `{ query, state, preferences }` |
| `prefs` | everywhere | The user's preferences (see below) |
| `sdk` | everywhere | The `host` module you passed to `createAdapter` |
| `query`, `rawQuery`, `limit` | `search`, commands | The trimmed query, the query as typed, the row limit |
| `storage` | free-text `search` | Typed storage, when `storage` is defined |
| plugin fields | all handlers at run time | Whatever `Plugin.context()` returned, merged in |

Per kind, the shape is:

```ts
search({ query, rawQuery, limit, prefs, storage, sdk, ...pluginContext })
command.search({ values, path, query, rawQuery, limit, prefs, sdk, ...pluginContext })
command.suggest({ missing, partial, path, query, rawQuery, limit, prefs, sdk, ...pluginContext })
defineAction({ run({ input, ctx, prefs, sdk, ...pluginContext }) {} })
defineView({ render({ input, ctx, prefs, sdk, ...pluginContext }) {} })
defineForm({ submit({ values, input, ctx, prefs, sdk, ...pluginContext }) {} })
defineCatalog(({ cursor, reason, prefs, sdk }) => items)
```

Two details are easy to miss:

- **`prefs` is parsed only in free-text `search`.** There, with `preferences: definePreferences(...)` set, `prefs`
  is the typed object with defaults filled in. Everywhere else (command handlers, actions, views, forms, catalog)
  `prefs` is Dupin's raw `ctx.preferences`. Call `extension.preferences.parse(prefs)` yourself, or keep the definition
  in a module-level constant and call `.parse(prefs)` in the handler. See [Preferences, storage, catalog](preferences-storage-catalog.md).
- **Plugin fields are typed only in `search`.** `search`'s argument type includes `PluginContext<Ps>`; the other
  handlers receive the same fields at run time, but their TypeScript types do not mention them. See
  [Middleware and plugins](middleware-and-plugins.md).

### Why actions are names plus JSON data, never closures

A row is serialized to JSON and handed to Dupin, which keeps it while the user browses. Later, in another engine,
Dupin calls `actions[run](data, ctx)`. A function cannot cross that boundary, so the framework makes the only
representable thing the easy thing:

```ts
const remove = defineAction({
  name: 'remove',
  title: 'Delete',
  input: { id: { type: 'string', required: true } },
  run: async ({ input, sdk }) => {
    await sdk.storage.delete(input.id)
    return { type: 'refresh', toast: 'Deleted' }
  },
})

remove.with({ id: 'r7' }, { confirm: 'Delete this memo?' })
// { title: 'Delete', run: 'remove', data: { id: 'r7' }, confirm: 'Delete this memo?' }
```

`.with()` validates the payload when the row is built (so a typo fails in `search`, where you can see it), and the
adapter validates again when Dupin calls back, because that data crossed a process boundary. See [Actions](actions.md).

## How errors are classified

`FrameworkError` extends `Error`. Its message is `[CODE] text`, `code` is a `FrameworkErrorCode`, `details` holds
an optional `id` (the name involved) and `hint`, and `userMessage` is the text without the `[CODE] ` prefix.

| Code | Raised when | Typical audience |
| --- | --- | --- |
| `COMMAND_NOT_FOUND` | The first word matches no command and there is no `search` fallback. The adapter shows it as a row | User |
| `INVALID_ARGUMENT` | A command argument fails type coercion or `validate` (shown as rows); also definition mistakes: bad action/view/form/command name, duplicate subcommand, bad or duplicate `short` alias | User (parse) or developer (definition) |
| `MISSING_ARGUMENT` | A required action/view/form field is absent from the payload or page state | Developer |
| `INVALID_PAYLOAD` | A payload is not an object, has an unknown field, a wrongly typed field, or exceeds its size limit | Developer |
| `DUPLICATE_ACTION` | Two actions (or two views, or a form and an action) register the same name | Developer |
| `UNSUPPORTED_API` | You used something Dupin lacks (a `string` preference, more than 16 preferences) or touched `sdk` without passing `host` | Developer |
| `PERMISSION_DENIED` | Never thrown by the framework. Reserved for your own code | You decide |
| `EXECUTION_FAILED` | Never thrown by the framework. Reserved for your own code | You decide |

Developer errors thrown while *defining* things (`defineAction` with a bad name, `defineForm` with 17 fields,
`createAdapter` with duplicates) throw immediately at module load, so the bundle fails on the first call and your tests
catch them. Note that a few definition limits throw a plain `RangeError` instead of a `FrameworkError`: `row()` limits and
`defineForm` field count/ids.

### How an error becomes a row or a toast

The adapter wraps each entry point in `try/catch` and only converts **`FrameworkError`** instances:

| Entry point | A thrown `FrameworkError` becomes |
| --- | --- |
| `search` (free text, command handler, suggest) | One row: `title` is `userMessage` clipped to 500 UTF-8 bytes (whitespace collapsed), `subtitle` is `details.hint` |
| view / form render | The same single error row (a list view) |
| action / form submit | `{ type: 'toast', text: userMessage }`, text clipped to 500 UTF-8 bytes |
| catalog `items` | Not converted; the error propagates |

Any other error (a `TypeError`, a `DupinError` from a host service, a thrown string) is **not** caught: it propagates so
Dupin reports it with its own diagnostics. If a host failure is something the user can act on, catch it and rethrow a
`FrameworkError`, or return a row yourself:

```ts
import { FrameworkError } from '@dupin/framework'

try {
  return await load(sdk)
} catch (error) {
  if (error instanceof sdk.DupinError && error.code === 'out-of-scope') {
    throw new FrameworkError('PERMISSION_DENIED', 'Allow network access for this extension', {
      hint: 'Open Dupin settings',
    })
  }
  throw error
}
```

::: tip
Message length is counted in UTF-16 characters by the adapter, while Dupin's limits are in bytes (512 for a title or
toast). Keep user-facing messages short, especially in languages with multi-byte characters.
:::

## What the framework deliberately does not expose

| Missing | Why | Do instead |
| --- | --- | --- |
| `AbortSignal` / cancellation | Dupin's `SearchContext` is `{ limit }`; there is no signal to forward | Keep each search fast and bounded (2 s budget); skip work when `query` is empty |
| Timers (`setTimeout`, `setInterval`) | QuickJS in Dupin has none | Re-render happens when Dupin asks the view again; use `refresh` effects |
| `logger` / `console` | Dupin provides no console | Return a row or toast; use `dupin ext test` fixtures to inspect output |
| `TextEncoder`, `Intl` | Absent from the runtime | The framework uses its own UTF-8 byte counter; avoid them in your code and dependencies |
| Node built-ins | There is no Node | Use host services through `sdk`; the build fails on any built-in import |
| Granting capabilities | Declared statically in `package.json` | Write them in the manifest; see [Manifest and build](manifest-and-build.md) |
| Closures in rows | They cannot be serialized | Named actions with JSON data |
| Module-level state | Fresh engine per call | `ctx.state`, `cursor`, `storage` |
| Rich schemas | A 4 KiB payload cannot afford a validator library | Fields of `string`, `number`, `boolean`, or encode structure in a string |

## Escape hatches

You are never locked in. Two seams exist for anything the framework does not wrap.

**`sdk`** is the `host` module (`import * as host from 'dupin'`) you passed to `createAdapter`. Every handler receives
it, so `sdk.storage`, `sdk.http`, `sdk.exec`, `sdk.clipboard`, `sdk.items.invalidate()` and `sdk.DupinError` are all
available, with Dupin's own types. Without `{ host }`, touching any property throws `UNSUPPORTED_API` with a hint. In
tests `createTestClient` supplies a mock host, so the same handlers run unchanged.

**`native`** merges raw Dupin exports over the generated ones:

```ts
import { defineExtension } from '@dupin/framework'

export default defineExtension({
  name: 'clip',
  search: () => [],
  native: {
    events: { clipboard: async (change) => { /* ... */ } },
    filters: { /* Dupin filters */ },
    actions: { legacy: (data, ctx) => ({ type: 'toast', text: 'hi' }) },
  },
})
```

For `actions` and `views`, native entries are spread **after** generated ones, so a native entry with the same key wins.
For `items`, `native.items` wins over a `catalog`. `events` and `filters` come from `native` only.

## Dupin runtime constraints at a glance

| Constraint | Value |
| --- | --- |
| Engine | Fresh per call, QuickJS; no `TextEncoder`, timers, `console`, `Intl` |
| Action `data` | 4 KiB JSON, nested at most 16 deep |
| Page state | 16 KiB JSON, nested at most 16 deep, at most 8 pages open |
| Titles | One line, 512 bytes |
| Row `subtitle` | 2,048 bytes; `id` 128 bytes; at most 8 actions |
| Search | At most 50 rows, 256 KiB of text, about 2 s |
| Action handler | Stopped after 30 s |
| Action name | `[A-Za-z0-9_$]{1,64}` |
| Preferences | At most 16; `checkbox`, `select`, `number` only |
| Catalog | At most 10,000 items |

## Gotchas

- Do not keep state in module variables; it vanishes between the search and the action.
- Do not put secrets, big blobs or whole result sets in action `data`; pass an id and reload.
- `prefs` is typed only in free-text `search`; parse it yourself elsewhere.
- Only `FrameworkError` is turned into a row or toast. Other exceptions surface as Dupin errors.
- Registered names are global per kind: an action, a plugin action and a form's `name_submit` share one namespace, and a
  view and a form share the view namespace.
- An effect lands only if the page it was chosen on is still on screen.

## See also

- [Actions](actions.md) for the action API in depth
- [Commands](commands.md) for routing and unfinished input
- [Views and forms](views-and-forms.md)
- [Preferences, storage, catalog](preferences-storage-catalog.md)
- [Middleware and plugins](middleware-and-plugins.md)
- [Manifest and build](manifest-and-build.md) and [CLI](cli.md)
- [Testing](testing.md)
- [API reference](api.md)
