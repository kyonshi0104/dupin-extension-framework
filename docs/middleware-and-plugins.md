# Middleware and Plugins

**Middleware** wraps framework-managed handlers in an onion-style pipeline: it runs before a handler, can short-circuit execution, and can inspect or replace the return value. A **plugin** packages reusable middleware, actions, and handler context fields into a single object. Both are optional on [`defineExtension`](api.md) and add no overhead when unused.

[[toc]]

## Middleware

### Minimal example

```ts
import { defineExtension, defineMiddleware, row } from '@dupin/framework'

const blockWord = defineMiddleware((ctx, next) =>
  ctx.kind === 'search' && ctx.query === 'blocked' ? [row({ title: 'Blocked' })] : next(),
)

export default defineExtension({
  name: 'demo',
  middleware: [blockWord],
  search: ({ query }) => [row({ title: query })],
})
```

`middleware` is an ordered array. `defineMiddleware(fn)` returns `fn` unchanged and exists only for type inference of `ctx` and `next`.

### Reference

A middleware function has the signature `(ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown`:

| `ctx` field | Type | Description |
| --- | --- | --- |
| `kind` | `'search' \| 'action' \| 'view' \| 'items'` | Kind of handler being executed. |
| `name` | `string` | Handler identifier (see table below). |
| `query` | `string` | Current query string (see table below). |
| `prefs` | `Preferences` | The raw preferences Dupin passed to the call (not parsed). Use `definePreferences(...).parse(ctx.prefs)` if you need types. |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter` (`import * as host from 'dupin'`). |
| `vars` | `Record<string, unknown>` | Scratch space shared by the middleware of one call. A fresh `{}` is made for every call. |

Values of `kind`, `name`, and `query` by handler:

| Handler | `kind` | `name` | `query` |
| --- | --- | --- | --- |
| Free-text `search` | `'search'` | `'search'` | Trimmed query |
| Command `search` | `'search'` | Command path joined with spaces (for example `'git status'`) | Trimmed query |
| Command `suggest` | `'search'` | Command path joined with spaces | Trimmed query |
| Action (extension, plugin, or form `<name>_submit`) | `'action'` | Action's `run` name | `ctx.query` of the action call, as Dupin gave it |
| View or form render | `'view'` | View or form `name` | `ctx.query` of the view call |
| Catalog loader | `'items'` | `'items'` | `''` (the catalog never sees a query) |

`next()` executes the remaining middleware and the handler, resolving to the handler's result, typed `unknown`: a search handler returns rows, an action returns an effect or nothing, a view returns a `View`, and the catalog returns an `ItemsResult`. Narrow on `ctx.kind` before inspecting or replacing the result, and when you replace it, return the shape that kind expects.

### Onion order

Middleware runs in array order on the way in and reverse order on the way out (from the integration tests):

```ts
const mw = (name: string) =>
  defineMiddleware(async (ctx, next) => {
    log.push(`>${name}:${ctx.kind}`)
    const out = await next()
    log.push(`<${name}`)
    return out
  })

// middleware: [mw('a'), mw('b')]  ->  ['>a:search', '>b:search', '<b', '<a']
```

Plugin middleware always runs before the extension's `middleware` array (see [Ordering, conflicts and duplicates](#ordering-conflicts-and-duplicates)).

### Short-circuiting

A middleware that does not call `next()` stops the chain: inner middleware and the handler never run, and whatever it returns is the result. Return the shape expected for `ctx.kind` (rows for `search`/`view`, an `ActionEffect` or `void` for `action`, or an `ItemsResult` for `items`):

```ts
const readOnly = defineMiddleware((ctx, next) =>
  ctx.kind === 'action' && ctx.prefs.readOnly === true ? toast('Read-only mode is on') : next(),
)
```

Calling `next()` more than once in the same middleware throws `Error('next() called more than once')`. It is not a `FrameworkError`, so it is not turned into a toast or a row; it propagates to Dupin as a failure.

### What is wrapped, and what is not

| Wrapped | Not wrapped |
| --- | --- |
| Free-text `search` (including hybrid fallback) | Built-in command list rows (empty query, partial command, unknown command, invalid argument errors, default missing-argument hint, subcommand listings) |
| Command `search` and `suggest` | `native` exports (`native.items`, `native.actions`, `native.views`, `events`, `filters`) |
| Extension actions, plugin actions, and form submit actions | Plugin `setup()` and `context()` calls |
| Views and form renders | |
| Catalog loader (`defineCatalog`) | |

Because built-in command list rows are generated before any handler runs, a "block everything" middleware does not hide them, and middleware cannot intercept them. If you must gate commands, check in the handler or filter in `search`.

A fresh `vars` object is created per wrapped call; nothing is shared between calls, between handlers of one search (command search and the free-text fallback never both run for one keystroke), or across Dupin invocations. Each call starts a fresh engine, so module-level variables in your middleware do not survive either.

When no middleware is registered, the adapter calls the handler directly (`Promise.resolve().then(run)`), so there is no overhead.

### Error behaviour

Middleware sits inside the adapter's error translation. A `FrameworkError` thrown by a middleware or by the handler is translated by the wrapper outside the chain:

| `kind` | Thrown `FrameworkError` becomes |
| --- | --- |
| `'search'` | Single error row: title is the message without its `[CODE]` prefix, clipped to 500 UTF-8 bytes; subtitle is `details.hint` when set |
| `'view'` | Single error row |
| `'action'` | Toast message (clipped to 500 UTF-8 bytes) |
| `'items'` | Nothing: the error propagates to Dupin |

Any other error (a `TypeError`, a `DupinError` from the host, the `next() called more than once` error) is rethrown and reaches Dupin. A middleware can catch errors from `next()` to translate them:

```ts
import { defineMiddleware, FrameworkError } from '@dupin/framework'

const friendlyErrors = defineMiddleware(async (ctx, next) => {
  try {
    return await next()
  } catch (error) {
    if (error instanceof ctx.sdk.DupinError && error.code === 'needs-consent') {
      throw new FrameworkError('PERMISSION_DENIED', 'Allow this extension in Dupin first', {
        hint: 'Open the panel and answer the permission prompt',
      })
    }
    throw error
  }
})
```

The framework error codes are `COMMAND_NOT_FOUND`, `INVALID_ARGUMENT`, `MISSING_ARGUMENT`, `DUPLICATE_ACTION`, `INVALID_PAYLOAD`, `PERMISSION_DENIED`, `EXECUTION_FAILED`, and `UNSUPPORTED_API`. `PERMISSION_DENIED` and `EXECUTION_FAILED` are never thrown by the framework itself; they are reserved for your middleware and handlers.

### Examples

#### Timing without `console`

The runtime has no `console` and no timers, so there is nowhere to log to, but `Date.now()` works. Record timings where Dupin lets you keep data, in the package's own storage (needs the `storage` capability), and never let the recording break the call:

```ts
const timing = defineMiddleware(async (ctx, next) => {
  const started = Date.now()
  try {
    return await next()
  } finally {
    const ms = Date.now() - started
    ctx.vars.ms = ms
    if (ms > 500) {
      await ctx.sdk.storage
        .put({ kind: ctx.kind, name: ctx.name, ms }, { key: `slow:${ctx.kind}:${ctx.name}` })
        .catch(() => undefined)
    }
  }
})
```

A `search` call has a 2 second budget in total, and everything your middleware awaits counts against it.

#### Caching search rows in typed storage

```ts
import type { Json } from 'dupin'
import { defineMiddleware, defineStorage } from '@dupin/framework'

const cache = defineStorage<Record<string, { at: number; rows: Json }>>()
const MAX_AGE_MS = 60_000

const cached = defineMiddleware(async (ctx, next) => {
  if (ctx.kind !== 'search' || ctx.query === '') return next()
  const store = cache.use(ctx.sdk.storage)
  const key = `${ctx.name}:${ctx.query}`
  const hit = await store.get(key)
  if (hit && Date.now() - hit.at < MAX_AGE_MS) return hit.rows
  const rows = await next()
  await store.set(key, { at: Date.now(), rows: rows as Json })
  return rows
})
```

This is only a sketch of the pattern: `defineStorage` scans the record store on each `get()`, this code never evicts entries, and each record is limited to 1 MiB, so cache sparingly or use `retentionDays` in the manifest to age records out. Only cache what is JSON-safe.

#### Availability and permission checks

The `storage` and other capabilities may be off or unanswered. A middleware can check once and show a clear message instead of a raw host error:

```ts
const needsStorage = defineMiddleware(async (ctx, next) => {
  if (ctx.kind === 'items') return next()
  try {
    await ctx.sdk.storage.usage()
  } catch (error) {
    if (error instanceof ctx.sdk.DupinError && (error.code === 'disabled' || error.code === 'needs-consent')) {
      throw new FrameworkError('PERMISSION_DENIED', 'Storage is not allowed yet', {
        hint: 'Allow it in the panel',
      })
    }
    throw error
  }
  return next()
})
```

For a preference-based gate, use `ctx.prefs` as in the read-only example above.

### Runtime constraints

The canonical list is in [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance). Specific to middleware:

- Fresh engine per call: no module state, so `vars` is the only per-call sharing and anything else must go through storage.
- No `TextEncoder`, timers, `console`, or `Intl` in the middleware or anything it imports.
- Middleware that rewrites results must respect the same limits (action data 4 KiB, page state 16 KiB, titles 512 bytes).
- A `search` call has a 2 second budget; slow middleware makes every keystroke slow.

## Plugins

Create reusable plugins with `definePlugin`:

```ts
import { defineAction, definePlugin, toast } from '@dupin/framework'

const stamp = definePlugin({
  name: 'stamp',
  context: ({ query }) => ({ stamp: `s-${query}` }),
  setup(app) {
    app.addAction(defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') }))
  },
})
```

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | Identifies the plugin. Not used by the runtime beyond identification. |
| `setup(app)` | `(app: PluginApp) => void` (optional) | Called once when `createAdapter` initializes the extension. |
| `context(base)` | `(base: PluginBase) => E` (optional) | Returns extra properties merged into handler arguments on every call. |

`PluginApp` methods:

| Method | Description |
| --- | --- |
| `use(middleware)` | Adds middleware, in call order. |
| `addAction(action)` | Registers an action as if the extension listed it in `actions`. |

`PluginBase` is `{ query: string; prefs: Preferences; sdk: DupinSDK }` (with raw `prefs`). Register plugins via `plugins: [stamp]` on `defineExtension`.

### How plugin context reaches handlers

`context(base)` runs on every call and its return values are merged in plugin order (`Object.assign`, so later plugins win on overlapping keys):

| Handler | Receives plugin fields at runtime | Reflected in TypeScript types |
| --- | --- | --- |
| Free-text `search` | Yes | Yes (inferred from the `plugins` tuple) |
| Command `search` / `suggest` | Yes | No |
| Action `run` | Yes | No |
| View `render` and form `submit` | Yes | No |
| Catalog loader | No | N/A |

For handlers other than free-text `search`, assert the extra fields explicitly:

```ts
const act = defineAction({
  name: 'act',
  title: 'Act',
  run: (args) => toast((args as unknown as { tag: string }).tag),
})
```

Only free-text `search` sees the plugin fields in its types; for the others the fields exist at runtime but not in the argument type. The `base` a plugin sees depends on the handler: for search it is the trimmed query and raw preferences; for actions and views it is `ctx.query` and `ctx.preferences` as Dupin gave them. The catalog gets no plugin fields.

Type inference needs the plugins in a tuple on the extension (`defineExtension` uses a `const` generic); a plugin with no `context` contributes nothing. In free-text `search`, plugin context fields are inferred automatically:

```ts
export default defineExtension({
  name: 'demo',
  plugins: [stamp],
  search({ stamp }) {
    const s: string = stamp
    return [row({ title: s })]
  },
})
```

### Ordering, conflicts and duplicates

- **Middleware order:** `setup` runs for each plugin in array order, and the middleware each registers with `use` is queued in that order. The extension's own `middleware` array is appended after all plugin middleware, so plugins are the outermost layers.
- **Action names:** Actions are registered from `extension.actions`, then plugin actions, then form `<name>_submit` actions. Two actions with the same `run` name make `createAdapter` throw `FrameworkError('DUPLICATE_ACTION', 'action "x" is registered twice')`. Views and forms share one namespace and throw `DUPLICATE_ACTION` too.
- **Context field precedence:** Plugin fields are spread **before** framework fields, so a plugin can never replace `query`, `rawQuery`, `limit`, `prefs`, `storage`, or `sdk` in `search`; `values`, `path`, `prefs`, or `sdk` in command handlers; or `input`, `ctx`, `sdk`, or `prefs` in actions and views. The framework's value wins and the plugin's is silently shadowed, so choose distinct property names.
- **Errors in `context()`:** `context()` runs outside the middleware chain. A `FrameworkError` thrown inside `context()` is still converted to a row or toast by the adapter, but middleware will not see it.
- **Missing host:** Without `{ host }` in `createAdapter`, accessing any property on `base.sdk` throws `UNSUPPORTED_API`. Read `base.sdk` lazily when needed.

### Testing a plugin

Use the same test client as for an extension: wrap the plugin in a minimal `defineExtension` and call the handlers with `createTestClient`:

```ts
import { expect, test } from 'bun:test'
import { defineExtension, row } from '@dupin/framework'
import { createTestClient } from '@dupin/framework/testing'

test('stamp plugin', async () => {
  const client = createTestClient(
    defineExtension({
      name: 'demo',
      plugins: [stamp],
      search({ stamp }) {
        return [row({ title: stamp })]
      },
    }),
  )
  expect((await client.search('x'))[0]?.title).toBe('s-x')
  expect(await client.run('ping', null)).toEqual({ type: 'toast', text: 'pong' })
})
```

`client.run(name, data, { query })` passes the `query` into `context(base)` for actions, and `client.view(def, state, query)` does the same for views. `client.host` is the mock host, so middleware that uses storage can be checked with `client.host.stored()`. See [Testing](testing.md).

## Gotchas

- **Untyped middleware return values:** Middleware results are `unknown`. A short-circuit that returns the wrong shape for its `kind` fails inside Dupin, not at compile time.
- **2-second search budget:** Every `await` inside middleware counts against the `search` timeout. See [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance) for general QuickJS constraints.
- **Catalog behavior:** Catalog loaders are wrapped by middleware (`kind: 'items'`, `query: ''`), do not receive plugin context fields, and do not translate `FrameworkError`.
- **Command listing bypass:** Built-in command list and parse-error rows bypass middleware.
- **Raw `prefs`:** Both `ctx.prefs` and `base.prefs` are raw Dupin preferences.
- **Shadowed plugin fields:** A plugin field with the same name as a framework field is shadowed by the framework's value.
- **Duplicate action names:** The same action `run` name in an extension and a plugin throws `DUPLICATE_ACTION` at startup.
- **No `console`:** Record diagnostics in storage or return them in the result.

## See also

- [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Actions](actions.md)
- [Testing](testing.md)
- [API Reference](api.md)
- [Design Notes](design.md)
