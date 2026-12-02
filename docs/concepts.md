# Concepts

This page explains how `@dupin/framework` turns a declarative extension definition into the exports Dupin runs, how Dupin's execution model shapes the API, and how errors and escape hatches work. Read it once before the feature pages; the rest of the documentation assumes this model.

## The layers

A framework extension consists of four layers, each depending only on the layer below it:

```text
Dupin runtime (QuickJS, apiVersion 5)
  calls named exports of one ESM file: search, items, actions, views, events, filters
        ^
Generated entry module            (written by dupin-fw build)
  import * as host from 'dupin'
  const adapter = createAdapter(extension, { host })
  export const search = adapter.search  ...
        ^
createAdapter(extension, { host })
  routes queries, validates payloads, runs middleware/plugins, translates FrameworkError
        ^
Your definitions
  defineExtension({ commands, actions, views, forms, preferences, storage, catalog, search, ... })
```

- **Dupin runtime:** Loads the single ES module specified by `dupin.main` in `package.json` and calls its *named* exports (Dupin does not read a `default` export). Every call—a search, an action, a view render, or an `items` load—runs in a fresh JavaScript engine.
- **Generated entry:** `dupin-fw build` (or `buildExtension({ extension })`) imports `src/extension.ts`, checks which exports `createAdapter` produces, and bundles an entry that exports only those names. Only `dupin` remains external. If you prefer to write the entry yourself, see the example below.
- **`createAdapter`:** The only piece that touches Dupin's types. It bridges your definition to Dupin's runtime signatures. It returns an `Adapter` object with optional `search`, `items`, `actions`, `views`, `events`, and `filters` properties.
- **Your definitions:** Plain data and handler functions with no direct runtime import of `dupin`, which lets [`createTestClient`](testing.md) run them against an in-memory mock host.

If you prefer to write the entry module manually instead of using `src/extension.ts` with `dupin-fw build`:

```ts
// src/main.ts
import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'

const adapter = createAdapter(extension, { host })

export const search = adapter.search
export const actions = adapter.actions
export const views = adapter.views
```

::: warning Export only defined properties
Export only the names the adapter actually produces. For example, `adapter.actions` is `undefined` when no actions, forms, or `native.actions` are defined, and exporting an `undefined` handler causes a validation error in Dupin. The generated entry avoids this by exporting only `Object.keys(createAdapter(extension))`.
:::

## What an extension is

`defineExtension` returns its argument unchanged with full type inference. Each field maps to Dupin's exports as follows:

| Field | Type | Maps to |
| --- | --- | --- |
| `name` | `string` | Used by `generateDocs`; not sent to Dupin |
| `preferences` | `PreferencesDef` | Typed `prefs` in free-text `search`; `.declarations` provides the manifest block |
| `storage` | `StorageDef` | Typed `storage` argument in free-text `search` |
| `plugins` | `Plugin[]` | Middleware, extra actions, and extra context fields |
| `middleware` | `Middleware[]` | Wraps search, action, view, and catalog calls (runs after plugin middleware) |
| `commands` | `CommandDef[]` | `search` export (command routing, argument parsing, suggestions) |
| `search` | function | `search` export; acts as the fallback handler when combined with `commands` |
| `actions` | `ActionLike[]` | Entries in the `actions` export, keyed by action name |
| `views` | `ViewDef[]` | Entries in the `views` export |
| `forms` | `FormDef[]` | A view named `name` and a submit action named `<name>_submit` |
| `catalog` | `CatalogDef` | `items` export |
| `native` | `NativeExports` | Raw `items`, `events`, `filters`, `views`, and `actions`, merged over generated exports |

Dupin's `events` and `filters` exports do not have framework wrappers; pass them through `native` and the adapter forwards them unchanged.

The adapter includes `search` only when `search` or at least one command is defined, `actions` when at least one action (including form submits, plugin actions, or `native.actions`) exists, and `views` when a view, form, or `native.views` exists.

## The execution model: a fresh engine per call

Dupin starts a fresh QuickJS engine for every invocation. This has three practical implications:

- **Module-level variables do not persist.** A module-level `let counter = 0` resets to `0` on every call. A cache populated during `search` is gone by the time the user triggers an action.
- **Top-level code runs on every call.** Heavy imports and initialization work count toward the 2-second `search` budget. The framework keeps its runtime small (under 30 KiB minified for the entire public API) for this reason.
- **State must travel through explicit channels:**

| Channel | Scope | Limit | Use for |
| --- | --- | --- | --- |
| Action `data` | Single row action | 4 KiB JSON | Identifying what an action should act on |
| Page state (`ctx.state`, view `input`) | Single pushed page | 16 KiB JSON | Data displayed by a view; updated via `replaceState` |
| `items` `cursor` | Catalog | String (up to 256 bytes) | Resuming a paged catalog load |
| `storage` / `sdk.storage` | Extension, persistent | Manifest `quotaBytes` | Persistent data across calls |
| Preferences | User settings | Up to 16 declarations | Extension configuration |

Because rows are serialized to JSON and passed to Dupin, a row cannot hold a JavaScript closure: a row never says "run this closure". Instead, a row references an action by name and JSON payload (`{ run: 'remove', data: { id: 'r7' } }`), and Dupin invokes that handler later in a new engine.

### The handler argument shape

Every framework handler receives a single object argument rather than positional parameters:

| Member | Available in | Meaning |
| --- | --- | --- |
| `input` | Actions, views, forms | Validated payload (action `data` or page state) |
| `ctx` | Actions, views, forms | Dupin's frozen context: `{ query, state, preferences }` |
| `prefs` | All handlers | User preferences (see note below) |
| `sdk` | All handlers | The `host` module passed to `createAdapter` |
| `query`, `rawQuery`, `limit` | `search`, commands | Trimmed query, untrimmed query, and row limit |
| `storage` | Free-text `search` | Typed storage instance when `storage` is defined |
| Plugin fields | All handlers except catalog (at runtime) | Fields returned by `Plugin.context()` |

Signatures by handler kind:

```ts
search({ query, rawQuery, limit, prefs, storage, sdk, ...pluginContext })
command.search({ values, path, query, rawQuery, limit, prefs, sdk, ...pluginContext })
command.suggest({ missing, partial, path, query, rawQuery, limit, prefs, sdk, ...pluginContext })
defineAction({ run({ input, ctx, prefs, sdk, ...pluginContext }) {} })
defineView({ render({ input, ctx, prefs, sdk, ...pluginContext }) {} })
defineForm({ submit({ values, input, ctx, prefs, sdk, ...pluginContext }) {} })
defineCatalog(({ cursor, reason, prefs, sdk }) => items)
```

Two important details:

- **`prefs` is automatically parsed only in free-text `search`.** When `preferences: definePreferences(...)` is set, free-text `search` receives the typed, defaulted object. In commands, actions, views, forms, catalog loaders, and middleware, `prefs` is Dupin's raw `ctx.preferences`. Call `preferences.parse(prefs)` in those handlers (or keep the definition in a module-level constant and call `.parse(prefs)` inside the handler). See [Preferences, Storage, and Catalog](preferences-storage-catalog.md).
- **Plugin context fields are typed only in free-text `search`.** Other handlers (except catalog) still receive those fields at runtime, but their TypeScript signatures do not include them. See [Middleware and Plugins](middleware-and-plugins.md).

### Why actions are names plus JSON data, never closures

When a user selects a row action, Dupin invokes `actions[run](data, ctx)` in a fresh engine. `defineAction` keeps both sides of that boundary aligned:

```ts
const remove = defineAction({
  name: 'remove',
  title: 'Delete',
  input: { id: { type: 'string', required: true } },
  async run({ input, sdk }) {
    await sdk.storage.delete(input.id)
    return { type: 'refresh', toast: 'Deleted' }
  },
})

remove.with({ id: 'r7' }, { confirm: 'Delete this memo?' })
// { title: 'Delete', run: 'remove', data: { id: 'r7' }, confirm: 'Delete this memo?' }
```

A function cannot cross the boundary between engines, so the framework makes the only representable thing the easy thing. `.with()` validates the payload when building the row, so a typo fails in `search`, where you can see it. The adapter validates again when Dupin invokes the action, because that data crossed a process boundary, and the handler receives it re-validated in a brand new engine. See [Actions](actions.md).

## How errors are classified

`FrameworkError` extends `Error`. Its `message` is formatted as `[CODE] text`, `code` is a `FrameworkErrorCode`, `details` holds optional `id` and `hint` fields, and `userMessage` returns the text without the `[CODE] ` prefix.

| Code | Raised when | Typical audience |
| --- | --- | --- |
| `COMMAND_NOT_FOUND` | The first word matches no command and no `search` fallback exists (rendered as a row) | User |
| `INVALID_ARGUMENT` | Command argument coercion/validation fails (rendered as rows), or a definition is invalid (bad action/view/form/command name, invalid form field count/IDs, duplicate subcommand, invalid or duplicate `short` alias) | User (parse) or developer (definition) |
| `MISSING_ARGUMENT` | A required action, view, or form state field is missing | Developer |
| `INVALID_PAYLOAD` | A payload is not an object, contains an unknown field, has a wrong type, or exceeds its byte limit | Developer |
| `DUPLICATE_ACTION` | Two actions (or two views, or a form and an action) register the same name | Developer |
| `UNSUPPORTED_API` | Using a feature Dupin does not support (such as a `string` preference or >16 preferences), or accessing `sdk` without passing `host` | Developer |
| `PERMISSION_DENIED` | Reserved for your own handlers and middleware (never thrown by the framework) | User / Developer |
| `EXECUTION_FAILED` | Reserved for your own handlers and middleware (never thrown by the framework) | User / Developer |

Definition-time errors (`defineAction`, `defineCommand`, `defineForm`, `definePreferences`, and duplicate registrations in `createAdapter`) throw immediately when the module loads, so builds and tests catch them early. Note that `row()` limit violations throw a standard `RangeError` rather than `FrameworkError`.

### How an error becomes a row or a toast

The adapter catches only **`FrameworkError`** instances:

| Entry point | Thrown `FrameworkError` becomes |
| --- | --- |
| `search` (free-text, command `search`, `suggest`) | A single row: `title` is `userMessage` (whitespace collapsed, clipped to 500 UTF-8 bytes), `subtitle` is `details.hint` (clipped to 2,000 UTF-8 bytes) |
| View or form render | The same single error row |
| Action or form submit | `{ type: 'toast', text: userMessage }` (clipped to 500 UTF-8 bytes) |
| Catalog `items` | Not caught; propagates directly to Dupin |

All other errors (`TypeError`, `RangeError`, `DupinError` from host services, etc.) propagate uncaught so Dupin reports them with its own diagnostics. To show a user-facing message for an expected host error, catch it and throw a `FrameworkError` or return a row/toast:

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

::: tip Byte clipping
The adapter clips error titles and toasts to 500 UTF-8 bytes (and hint subtitles to 2,000 UTF-8 bytes) using its own UTF-8 byte counter (`clipBytes`), appending `…` without splitting multi-byte characters. This keeps translated error messages within Dupin's 512-byte title/toast and 2,048-byte subtitle limits.
:::

## What the framework deliberately does not expose

`@dupin/framework` mirrors the Dupin QuickJS runtime rather than abstracting over missing platform APIs:

| Omitted feature | Reason | Alternative |
| --- | --- | --- |
| `AbortSignal` / cancellation | Dupin's `SearchContext` only provides `{ limit }` | Keep `search` fast (within the 2 s budget); return early on empty queries |
| Timers (`setTimeout`, `setInterval`) | Not available in Dupin's QuickJS runtime | Use `refresh` effects or let Dupin re-invoke views on state/query changes |
| `logger` / `console` | Dupin provides no console | Return rows or toasts; inspect output with `dupin ext test` fixtures |
| `TextEncoder`, `Intl` | Not available in Dupin's runtime | The framework counts UTF-8 bytes manually; avoid these APIs in your code and dependencies |
| Node built-ins | No Node runtime exists | Use host services through `sdk`; `dupin-fw build` rejects Node built-in imports |
| Dynamic capability grants | Capabilities must be declared statically in `package.json` | Declare them in the manifest; see [Manifest and Build](manifest-and-build.md) |
| Closures in rows | Rows must serialize to JSON | Use named actions (`defineAction`) with JSON payloads |
| Persistent module state | Fresh QuickJS engine per call | Use `ctx.state`, `cursor`, or `storage` |
| Complex nested schemas | A 4 KiB payload cannot afford a validator library; payloads are capped at 4 KiB JSON | Use flat `string`, `number`, and `boolean` fields, or encode structured data as a JSON string |

## Escape hatches

You can drop down to the raw Dupin SDK at any time through two escape hatches:

- **`sdk`:** The `host` module (`import * as host from 'dupin'`) passed to `createAdapter`. Every handler receives it, giving direct access to `sdk.storage`, `sdk.http`, `sdk.exec`, `sdk.clipboard`, `sdk.items.invalidate()`, `sdk.DupinError`, and all other Dupin host services. Accessing a property on `sdk` when `{ host }` was not passed throws `UNSUPPORTED_API` with a hint. In unit tests, `createTestClient` provides a mock host automatically, so the same handlers run unchanged.
- **`native`:** Merges raw Dupin exports over framework-generated ones:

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

For `actions` and `views`, `native` entries are spread after generated ones, so a `native` entry with the same key overrides the generated one. For `items`, `native.items` takes precedence over `catalog`. `events` and `filters` come exclusively from `native`.

## Dupin runtime constraints at a glance

| Constraint | Value |
| --- | --- |
| Engine | Fresh QuickJS engine per call; no `TextEncoder`, timers, `console`, or `Intl` |
| Action `data` | At most 4 KiB JSON, nested at most 16 levels deep |
| Page state | At most 16 KiB JSON, nested at most 16 levels deep, at most 8 pages open |
| Titles | Single line, at most 512 bytes |
| Row fields | `subtitle` up to 2,048 bytes; `id` up to 128 bytes; at most 8 actions |
| Search | At most 50 rows, 256 KiB total text, 2 s timeout |
| Action handler | 30 s timeout |
| Action / view names | `[A-Za-z0-9_$]{1,64}` |
| Preferences | At most 16; `checkbox`, `select`, and `number` only |
| Catalog | At most 10,000 items |

## Gotchas

- Do not store state in module-level variables; it is lost between calls.
- Do not put secrets, large blobs, or full datasets into action `data`; pass an ID and reload from `storage`.
- `prefs` is automatically parsed only in free-text `search`; call `preferences.parse(prefs)` in all other handlers.
- Only `FrameworkError` is converted into a row or toast; other exceptions propagate to Dupin.
- Names are global per kind: extension actions, plugin actions, and form `<name>_submit` actions share one namespace, while views and forms share another.
- Action effects are applied only if the page where the action was triggered is still open.

## See also

- [Actions](actions.md)
- [Commands](commands.md)
- [Views and Forms](views-and-forms.md)
- [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Middleware and Plugins](middleware-and-plugins.md)
- [Manifest and Build](manifest-and-build.md) and [CLI](cli.md)
- [Testing](testing.md)
- [API Reference](api.md)
