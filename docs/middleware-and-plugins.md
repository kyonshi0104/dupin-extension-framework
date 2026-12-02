# Middleware and plugins

**Middleware** is a function that wraps every handler the framework generates: it runs before the handler, decides whether the handler runs at all, and can inspect or replace what it returns. A **plugin** bundles reusable behaviour: middleware, extra actions, and extra fields merged into the arguments your handlers receive. Both are optional fields of [`defineExtension`](api.md), and both run entirely inside the adapter, so they add nothing to extensions that do not use them.

[[toc]]

## Middleware

### Minimal example

```ts
import { defineExtension, defineMiddleware, row } from '@dupin/framework'

const blockEmpty = defineMiddleware((ctx, next) =>
  ctx.kind === 'search' && ctx.query === 'blocked' ? [row({ title: 'Blocked' })] : next(),
)

export default defineExtension({
  name: 'demo',
  middleware: [blockEmpty],
  search: ({ query }) => [row({ title: query })],
})
```

`middleware` is an ordered array. `defineMiddleware(fn)` returns `fn` unchanged; it exists only for type inference.

### Reference

A middleware has the type `(ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown`.

| `ctx` field | Type | Meaning |
| --- | --- | --- |
| `kind` | `'search' \| 'action' \| 'view' \| 'items'` | Which kind of handler is being wrapped |
| `name` | `string` | See the table below |
| `query` | `string` | See the table below |
| `prefs` | `Preferences` | The **raw** preferences Dupin passed to the call (not parsed). Use `definePreferences(...).parse(ctx.prefs)` if you need types |
| `sdk` | `DupinSDK` | The host module given to `createAdapter` (`import * as host from 'dupin'`) |
| `vars` | `Record<string, unknown>` | Scratch space shared by the middleware of **one call**. A fresh `{}` is made for every call |

What `kind`, `name` and `query` are for each wrapped handler:

| Handler | `kind` | `name` | `query` |
| --- | --- | --- | --- |
| Extension-level `search` | `search` | `'search'` | the trimmed query |
| A command's `search` | `search` | the command path joined with spaces, such as `'git status'` | the trimmed query |
| A command's `suggest` | `search` | the command path joined with spaces | the trimmed query |
| An action (including plugin actions and a form's `<name>_submit` action) | `action` | the action's `run` name | `ctx.query` of the action call, as Dupin gave it |
| A view or form page | `view` | the view or form name | `ctx.query` of the view call |
| The catalog loader | `items` | `'items'` | `''` (the catalog never sees a query) |

`next()` runs the rest of the chain and then the handler, and resolves to the handler's result. The result is typed `unknown`: a search handler returns rows, an action returns an effect or nothing, a view returns a `View`, and the catalog returns an `ItemsResult`. Narrow on `ctx.kind` before touching it, and when you replace a result, return the shape that kind expects.

### Onion order

Middleware runs in array order on the way in and in reverse on the way out. From the integration tests:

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

Plugin middleware always comes before the extension's own `middleware` (see [Ordering](#ordering-conflicts-and-duplicates)).

### Short-circuiting

A middleware that does not call `next()` stops the chain: inner middleware and the handler never run, and whatever it returns is the result. Return the right shape for the kind: rows for `search` and `view`, an effect such as `toast('...')` for `action`, items for `items`.

```ts
const readOnly = defineMiddleware((ctx, next) =>
  ctx.kind === 'action' && ctx.prefs.readOnly === true ? toast('Read-only mode is on') : next(),
)
```

Calling `next()` twice in one middleware throws a plain `Error('next() called more than once')`. It is not a `FrameworkError`, so it is not turned into a toast or a row; it propagates to Dupin as a failure.

### What is wrapped, and what is not

Read from `src/adapter/index.ts`:

| Wrapped | Not wrapped |
| --- | --- |
| The extension-level `search` handler (free text, and the hybrid fallback) | The command listing rows (empty query, partial command, unknown command, invalid arguments, the "missing argument" hint row, a sub-command list) |
| Every command `search` | `native` exports (`native.items`, `native.actions`, `native.views`, `events`, `filters`) |
| Every command `suggest` | Plugin `context()` and `setup()` calls |
| Every action: your actions, plugin actions, and form submit actions | |
| Every view and form page | |
| The catalog loader | |

Because the command listing rows are built before any handler runs, a "block everything" middleware does not hide them. If you must gate commands, check in the handler or filter in `search`.

A fresh `vars` object is created per wrapped call; nothing is shared between calls, between handlers of one search (command search and the free-text fallback never both run for one keystroke), or across Dupin invocations. Each call starts a fresh engine, so module-level variables in your middleware do not survive either.

When no middleware is registered the adapter calls the handler directly (`Promise.resolve().then(run)`), so there is no overhead.

### Error behaviour

Middleware sits inside the adapter's error translation. A `FrameworkError` thrown by a middleware or by the handler is translated by the wrapper outside the chain:

| Kind | A thrown `FrameworkError` becomes |
| --- | --- |
| `search` (free text and commands) | One error row: title is the message without its `[CODE]` prefix, clipped to 500 UTF-8 bytes; subtitle is `details.hint` when set |
| `view` | The same error row |
| `action` | A toast with the message, clipped to 500 UTF-8 bytes |
| `items` | Nothing: the error propagates to Dupin |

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

The framework error codes are `COMMAND_NOT_FOUND`, `INVALID_ARGUMENT`, `MISSING_ARGUMENT`, `DUPLICATE_ACTION`, `INVALID_PAYLOAD`, `PERMISSION_DENIED`, `EXECUTION_FAILED` and `UNSUPPORTED_API`. `PERMISSION_DENIED` and `EXECUTION_FAILED` are not raised by the framework itself; they are there for you to use from middleware and handlers.

### Examples

#### Timing without `console`

The runtime has no `console` and no timers, so there is nowhere to log to. `Date.now()` works. Record timings where Dupin lets you keep data, in the package's own storage (needs the `storage` capability), and never let the recording break the call:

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

Keep in mind that a `search` call has a 2 second budget in total, and everything your middleware awaits counts against it.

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

This is only a sketch of the pattern: typed storage scans the record store for each `get`, entries are never evicted by this code, and each record is limited to 1 MiB, so cache sparingly or use `retentionDays` in the manifest to age records out. Only cache what is JSON-safe.

#### Availability and permission checks

The `storage` and other capabilities may be off or unanswered. A middleware can check once and show a clear message instead of a raw host error:

```ts
const needsStorage = defineMiddleware(async (ctx, next) => {
  if (ctx.kind === 'items') return next()
  try {
    await ctx.sdk.storage.usage()
  } catch (error) {
    if (error instanceof ctx.sdk.DupinError && (error.code === 'disabled' || error.code === 'needs-consent')) {
      throw new FrameworkError('PERMISSION_DENIED', 'Storage is not allowed yet', { hint: 'Allow it in the panel' })
    }
    throw error
  }
  return next()
})
```

For a preference-based gate, use `ctx.prefs` as in the read-only example above.

### Runtime constraints

- Fresh engine per call: no module state, so `vars` is the only per-call sharing and anything else must go through storage.
- No `TextEncoder`, timers, `console` or `Intl` in the middleware or anything it imports.
- Action data is limited to 4 KiB, page state to 16 KiB, titles to 512 bytes; middleware that rewrites results must respect the same limits.
- A `search` call has a 2 second budget; slow middleware makes every keystroke slow.

## Plugins

A plugin is a plain object created with `definePlugin`:

```ts
import { definePlugin, defineAction, toast } from '@dupin/framework'

const stamp = definePlugin({
  name: 'stamp',
  context: ({ query }) => ({ stamp: `s-${query}` }),
  setup(app) {
    app.addAction(defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') }))
  },
})
```

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | `string` | Identifies the plugin. Not used by the runtime beyond identification |
| `setup(app)` | `(app: PluginApp) => void`, optional | Called once, when `createAdapter` builds the adapter |
| `context(base)` | `(base: PluginBase) => E`, optional | Returns extra fields merged into the handler arguments of every call |

`PluginApp` has two methods:

| Method | Meaning |
| --- | --- |
| `use(middleware)` | Adds middleware, in call order |
| `addAction(action)` | Registers an action as if the extension listed it in `actions` |

`PluginBase`, the argument of `context`, is `{ query: string; prefs: Preferences; sdk: DupinSDK }`, where `prefs` is raw. Register plugins with `plugins: [stamp]` in `defineExtension`.

### How plugin context reaches handlers

`context(base)` is called on every call, and its return values are merged into the arguments in plugin order (`Object.assign`, so a later plugin wins on a shared key):

| Handler | Receives the plugin fields | Typed |
| --- | --- | --- |
| Extension-level `search` | yes | **yes**, inferred from the `plugins` tuple |
| Command `search` / `suggest` | yes | no |
| Action `run` | yes | no |
| View `render` and form `submit` | yes | no |
| Catalog loader | no | n/a |

Only the extension-level `search` sees the plugin's fields in its types. For the others the fields exist at runtime but are not in the argument type, so assert them yourself, the way the tests do:

```ts
const act = defineAction({
  name: 'act',
  title: 'Act',
  run: (args) => toast((args as unknown as { tag: string }).tag),
})
```

The `base` a plugin sees depends on the handler: for search it is the trimmed query and raw preferences; for actions and views it is `ctx.query` and `ctx.preferences` as Dupin gave them. The catalog does not get plugin fields.

Type inference needs the plugins in a tuple on the extension (`defineExtension` uses a `const` generic); a plugin with no `context` contributes nothing.

```ts
export default defineExtension({
  name: 't',
  plugins: [stamp],
  search({ stamp }) {
    const s: string = stamp   // typed
    return [row({ title: s })]
  },
})
```

### Ordering, conflicts and duplicates

- **Middleware order.** `setup` runs for each plugin in array order, and the middleware each registers with `use` is queued in that order. The extension's own `middleware` array is appended after all plugin middleware, so plugins are the outermost layers.
- **Actions.** Registered in the order: the extension's `actions`, then plugin actions, then form submit actions. Two with the same `run` name make `createAdapter` throw `FrameworkError('DUPLICATE_ACTION', 'action "x" is registered twice')`. Views and forms share one namespace and throw `DUPLICATE_ACTION` too.
- **Context fields.** Plugin fields are spread **before** the framework's own fields, so a plugin can never replace `query`, `rawQuery`, `prefs`, `storage` or `sdk` in `search`, `values`, `path`, `prefs` or `sdk` in command handlers, or `input`, `ctx`, `sdk` and `prefs` in actions and views; the framework's value wins. Pick distinctive names so your field is not silently shadowed.
- **Errors in `context()`.** It runs outside the middleware chain. A `FrameworkError` it throws is translated like any other (row for search and views, toast for actions), but middleware does not see it.
- **No host.** If you built the adapter without `{ host }`, `base.sdk` is a proxy that throws `UNSUPPORTED_API` on any property access. Read from it lazily.

### Testing a plugin

Use the same test client as for an extension: build a small extension around the plugin and call the handlers.

```ts
import { createTestClient } from '@dupin/framework/testing'
import { defineExtension, row } from '@dupin/framework'

test('stamp plugin', async () => {
  const client = createTestClient(
    defineExtension({
      name: 't',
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

- Middleware results are `unknown`. A short-circuit that returns the wrong shape for its `kind` fails inside Dupin, not at compile time.
- The catalog is wrapped with `kind: 'items'` and `query: ''`, but plugin context is not merged into it.
- Command listing rows (partial, unknown, invalid) bypass middleware.
- `ctx.prefs` and `base.prefs` are raw.
- A thrown `FrameworkError` from the catalog is not translated.
- A plugin field with the same name as a framework field is shadowed by the framework's value.
- The same action `run` name in an extension and a plugin throws `DUPLICATE_ACTION` at startup.
- No `console`: record diagnostics in storage or return them in the result.

## See also

- [Preferences, storage and catalog](preferences-storage-catalog.md)
- [Actions](actions.md)
- [Testing](testing.md)
- [API overview](api.md)
- [Design](design.md)
