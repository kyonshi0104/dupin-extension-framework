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

`defineMiddleware(fn)` returns `fn` unchanged and provides type inference for `ctx` and `next`.

### Reference

A middleware function has the signature `(ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown`:

| `ctx` field | Type | Description |
| --- | --- | --- |
| `kind` | `'search' \| 'action' \| 'view' \| 'items'` | Kind of handler being executed. |
| `name` | `string` | Handler identifier (see table below). |
| `query` | `string` | Current query string (see table below). |
| `prefs` | `Preferences` | Raw preferences from Dupin. Call `preferences.parse(ctx.prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter`. |
| `vars` | `Record<string, unknown>` | Per-call scratch object shared across middleware in a single invocation. |

Values of `kind`, `name`, and `query` by handler:

| Handler | `kind` | `name` | `query` |
| --- | --- | --- | --- |
| Free-text `search` | `'search'` | `'search'` | Trimmed query |
| Command `search` | `'search'` | Command path joined with spaces (for example `'git status'`) | Trimmed query |
| Command `suggest` | `'search'` | Command path joined with spaces | Trimmed query |
| Action (extension, plugin, or form `<name>_submit`) | `'action'` | Action's `name` | `ctx.query` from Dupin |
| View or form render | `'view'` | View or form `name` | `ctx.query` from Dupin |
| Catalog loader | `'items'` | `'items'` | `''` |

`next()` executes the remaining middleware and the handler, resolving to `unknown`. Narrow on `ctx.kind` before inspecting or replacing the return value so it matches the expected return shape.

### Execution order

Middleware runs in array order on the way in and reverse order on the way out:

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

Plugin middleware always runs before the extension's `middleware` array (see [Ordering, conflicts, and duplicates](#ordering-conflicts-and-duplicates)).

### Short-circuiting

Returning a value without calling `next()` skips inner middleware and the handler. Return the shape expected for `ctx.kind` (rows for `search`/`view`, an `ActionEffect` or `void` for `action`, or an `ItemsResult` for `items`):

```ts
const readOnly = defineMiddleware((ctx, next) =>
  ctx.kind === 'action' && ctx.prefs.readOnly === true ? toast('Read-only mode is on') : next(),
)
```

Calling `next()` more than once in the same middleware throws `Error('next() called more than once')`. Because it is a plain `Error` rather than a `FrameworkError`, it propagates to Dupin.

### Scope of middleware

| Wrapped | Not wrapped |
| --- | --- |
| Free-text `search` (including hybrid fallback) | Built-in command list rows (empty query, partial command, unknown command, invalid argument errors, default missing-argument hint, subcommand listings) |
| Command `search` and `suggest` | `native` exports (`native.items`, `native.actions`, `native.views`, `events`, `filters`) |
| Extension actions, plugin actions, and form submit actions | Plugin `setup()` and `context()` calls |
| Views and form renders | |
| Catalog loader (`defineCatalog`) | |

Because built-in command list rows are generated before any handler runs, middleware cannot intercept or hide them.

When no middleware is registered, the adapter invokes handlers directly with no wrapper overhead.

### Error handling

Middleware executes inside the adapter's `FrameworkError` boundary:

| `kind` | Thrown `FrameworkError` becomes |
| --- | --- |
| `'search'` | Single error row (title clipped to 500 UTF-8 bytes; subtitle from `details.hint`) |
| `'view'` | Single error row |
| `'action'` | Toast message (clipped to 500 UTF-8 bytes) |
| `'items'` | Propagates uncaught to Dupin |

Other errors (`TypeError`, `DupinError`, etc.) propagate unless caught in middleware. You can translate host errors into user-friendly `FrameworkError` instances inside middleware:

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

`PERMISSION_DENIED` and `EXECUTION_FAILED` are never thrown by the framework itself; they are reserved for your middleware and handlers.

### Patterns

#### Recording slow calls without `console`

Dupin's runtime has no `console` or timers, but `Date.now()` is available. With the `storage` capability, you can record slow calls without affecting the user-visible result:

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

#### Caching search results in typed storage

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

Note that `defineStorage` scans records on each `get()`, records are capped at 1 MiB, and this snippet does not evict expired entries—use `retentionDays` in `package.json` or keep cached entries small.

#### Capability checks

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
| `name` | `string` | Plugin identifier. |
| `setup(app)` | `(app: PluginApp) => void` (optional) | Called once when `createAdapter` initializes the extension. |
| `context(base)` | `(base: PluginBase) => E` (optional) | Returns extra properties merged into handler arguments on every call. |

`PluginApp` methods:

| Method | Description |
| --- | --- |
| `use(middleware)` | Appends middleware to the plugin middleware list. |
| `addAction(action)` | Registers an action alongside the extension's own `actions`. |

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

In free-text `search`, plugin context fields are inferred automatically:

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

### Ordering, conflicts, and duplicates

- **Middleware order:** `setup` runs for each plugin in array order, followed by the extension's `middleware` array. Plugin middleware is therefore the outermost layer.
- **Action names:** Actions are registered from `extension.actions`, then plugin actions, then form `<name>_submit` actions. Duplicate names throw `FrameworkError('DUPLICATE_ACTION')` in `createAdapter`.
- **Context field precedence:** Plugin fields are spread **before** framework fields, so a plugin cannot override `query`, `rawQuery`, `limit`, `prefs`, `storage`, `sdk`, `values`, `path`, `input`, or `ctx`. Choose distinct property names.
- **Errors in `context()`:** `context()` runs outside the middleware chain. A `FrameworkError` thrown inside `context()` is still converted to a row or toast by the adapter, but middleware will not see it.
- **Missing host:** Without `{ host }` in `createAdapter`, accessing any property on `base.sdk` throws `UNSUPPORTED_API`. Read `base.sdk` lazily when needed.

### Testing plugins

Wrap the plugin in a minimal `defineExtension` and test it with `createTestClient`:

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

Pass `{ query }` via `client.run('name', null, { query: 'q' })` or `client.view(page, null, 'q')` when testing query-dependent plugin context.

## Constraints and pitfalls

- **Untyped middleware return values:** Returning the wrong shape when short-circuiting fails at runtime in Dupin rather than at compile time.
- **2-second search budget:** Every `await` inside middleware counts against the `search` timeout. See [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance) for general QuickJS constraints.
- **Catalog behavior:** Catalog loaders are wrapped by middleware (`kind: 'items'`, `query: ''`), do not receive plugin context fields, and do not translate `FrameworkError`.
- **Command listing bypass:** Built-in command list and parse-error rows bypass middleware.
- **Raw `prefs`:** Both `ctx.prefs` and `base.prefs` are raw Dupin preferences.

## See also

- [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Actions](actions.md)
- [Testing](testing.md)
- [API Reference](api.md)
- [Design Notes](design.md)
