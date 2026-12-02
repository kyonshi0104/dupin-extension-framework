# API reference

An index of every public export with its signature and a one-line description. Each section links to the page that
explains it in depth. Unless noted, imports come from `@dupin/framework`.

Handlers receive **one object argument**. The exceptions are the raw `native` exports and the `defineCatalog` loader's
host-facing signature, which use Dupin's own shapes. Background on the argument shape and error handling is in
[Concepts](concepts.md).

## Extension

### `defineExtension`

```ts
function defineExtension<Pr, St, const Ps extends readonly Plugin[]>(
  definition: ExtensionDefinition<Pr, St, Ps>,
): ExtensionDefinition<Pr, St, Ps>
```

Returns its argument with inferred types. Fields: `name`, `preferences?`, `storage?`, `plugins?`, `middleware?`,
`commands?`, `actions?`, `views?`, `forms?`, `catalog?`, `search?`, `native?`. See [Concepts](concepts.md).

### `createAdapter`

```ts
function createAdapter(extension: ExtensionDefinition, options?: { host?: DupinSDK }): Adapter
```

Converts a definition into Dupin's named exports: `{ search?, items?, actions?, views?, events?, filters? }`. `host` is
`import * as host from 'dupin'` and becomes `sdk` in handlers; without it, touching `sdk` throws `UNSUPPORTED_API`.
Throws `DUPLICATE_ACTION` for duplicate action or view names. `dupin-fw build` calls it for you; see [Manifest and build](manifest-and-build.md).

### Search handler

```ts
search(args: SearchArgs<Pr, St> & PluginContext<Ps>): Rows | Promise<Rows>
// SearchArgs: { query, rawQuery, limit, prefs, storage, sdk }   Rows = SearchResult | Item[]
```

`query` is trimmed, `rawQuery` is as typed. With `commands` it runs when no command matches (hybrid mode) and, on an empty query,
its rows follow the command list. Without `search` an extension with commands is command-only.

### Types

`ExtensionDefinition`, `SearchArgs`, `NativeExports` (`items`, `events`, `filters`, `views`, `actions`: raw Dupin exports that win over
generated ones), `Rows`, `DupinSDK` (`typeof import('dupin')`), `Adapter`, `AdapterOptions`.

### `toItems`

```ts
function toItems(result: SearchResult | Item[]): Item[]
```

Flattens an answer (array, list or sectioned list) to rows; section titles become each row's `section`. Used by the test client.

## Errors

### `FrameworkError`

```ts
class FrameworkError extends Error {
  constructor(code: FrameworkErrorCode, message: string, details?: { id?: string; hint?: string }, options?: ErrorOptions)
  readonly code: FrameworkErrorCode
  readonly details: { id?: string; hint?: string }
  get userMessage(): string          // message without the "[CODE] " prefix
}
type FrameworkErrorCode =
  | 'COMMAND_NOT_FOUND' | 'INVALID_ARGUMENT' | 'MISSING_ARGUMENT' | 'DUPLICATE_ACTION'
  | 'INVALID_PAYLOAD' | 'PERMISSION_DENIED' | 'EXECUTION_FAILED' | 'UNSUPPORTED_API'
```

Thrown inside a search, view or action handler it becomes an error row (search, views) or a toast (actions). Other errors
propagate. `message` is `[CODE] text`. Code meanings and surfacing rules: [Concepts](concepts.md#how-errors-are-classified).

## Actions

### `defineAction`

```ts
defineAction({ name, title, input?, run }): ActionDef<S>
defineAction({ name, title, scalar, run }): ScalarActionDef<T>
```

`input` is a record of `{ type: 'string' | 'number' | 'boolean', required?, default? }`. `run({ input, ctx, prefs, sdk })`
returns an `ActionEffect` or nothing. Names match `[A-Za-z0-9_$]{1,64}`, data is limited to 4 KiB. Details: [Actions](actions.md).

### `ActionDef.with` / `ScalarActionDef.with`

```ts
with(payload: InferPayload<S>, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
```

Builds the serializable row action `{ title, run, data?, ...extra }`; `data` is omitted when the action has no `input`.
A scalar action's `with(value)` takes the bare value.

### Types

`ActionDef`, `ScalarActionDef`, `ActionLike`, `ActionOptions`, `ScalarActionOptions`, `ActionHandlerArgs`, and the schema helpers
`Schema`, `FieldSpec`, `InferInput` (what the handler sees), `InferPayload` (what callers pass).

### Row and effect helpers

```ts
function row<const T extends Item>(item: T): T                       // throws RangeError past Dupin's limits
function section<T extends Item>(title: string, items: T[]): { title: string; items: T[] }
const action: {
  copy(text: string, title?: string): Action        // title 'Copy'
  paste(text: string, title?: string): Action       // 'Paste'
  open(url: string, title?: string): Action         // 'Open'
  reveal(path: string, title?: string): Action      // 'Reveal in Finder'
}
function toast(text: string): ActionEffect
function hide(): ActionEffect
function pop(toastText?: string): ActionEffect
```

`row` checks: single-line `title` up to 512 bytes, `subtitle` up to 2048, `id` up to 128, at most 8 `actions`. The remaining
effects (`push`, `refresh`, `replaceState`, `fieldErrors`, `enter`, `paste`) are plain objects. See [Actions](actions.md).

## Commands

### `defineCommand`

```ts
defineCommand({ name, description?, args?, commands?, search?, suggest? }): CommandDef
```

`search({ values, path, query, rawQuery, limit, prefs, sdk })` runs for valid input and `suggest({ missing, partial, ... })`
for unfinished input. Argument specs: `{ type, required?, default?, description?, positional?, rest?, short?, validate? }`.
Errors: `INVALID_ARGUMENT` for a bad name, duplicate subcommand or bad `short`. See [Commands](commands.md).

### `parseArgs` and `tokenize`

```ts
function parseArgs(schema: ArgSchema, tokens: Token[], trailingSpace?: boolean): ParseResult<...>
// ParseResult = { status: 'valid'; values } | { status: 'incomplete'; partial; missing } | { status: 'invalid'; errors }
function tokenize(input: string): { tokens: Token[]; trailingSpace: boolean; unclosedQuote: boolean }
```

The building blocks the adapter uses; useful for unit-testing parsing. `tokenize` never throws. Types: `CommandDef`, `CommandOptions`,
`CommandSearchArgs`, `CommandSuggestArgs`, `ArgSchema`, `ArgSpec`, `ParseResult`, `ValidationError`. See [Commands](commands.md).

## Views and forms

```ts
defineView({ name, input?, render }): ViewDef
  .push(input, extra?: { title?, alternate? }): Action      // `.open` is an alias
  .effect(input, extra?: { title?, toast? }): ActionEffect  // a push effect for a handler
defineForm({ name, title, submitTitle?, input?, fields, defaults?, submit }): FormDef
  .push(input, extra?: { title? }): { title, push }
  .effect(input): ActionEffect
```

A form registers the view `name` and the action `name_submit`. `fields` take 1 to 16 entries (`text`, `textarea`, `checkbox`,
`select`); `values` are typed from them, and missing required text or unknown select values return `fieldErrors` automatically.
Page state is validated against `input` and limited to 16 KiB. Types: `ViewDef`, `ViewOptions`, `ViewArgs`, `FormDef`,
`FormOptions`, `FormFields`, `FormValues`, `FormSubmitArgs`. See [Views and forms](views-and-forms.md).

## Preferences, storage, catalog

```ts
definePreferences(declarations): PreferencesDef<V>
  .declarations: Record<string, PreferenceDeclaration>      // paste into dupin.preferences
  .parse(raw: Preferences): V                               // typed, invalid values fall back to defaults
defineStorage<T extends object>(): StorageDef<T>
  // use(sdk.storage) -> { get(key), set(key, value), delete(key), keys() }
defineCatalog(load: ({ cursor, reason, prefs, sdk }) => ItemsResult | Promise<ItemsResult>): CatalogDef
```

Preferences support `checkbox`, `select` and `number` only (at most 16); a `string` type throws `UNSUPPORTED_API`.
Typed storage keeps one keyed record per key and scans the store on reads, so keep key counts small. The catalog becomes
the `items` export. Types: `PreferencesDef`, `PrefSpec`, `PreferenceValues`, `StorageDef`, `TypedStorage`, `CatalogDef`,
`CatalogArgs`. See [Preferences, storage, catalog](preferences-storage-catalog.md).

## Middleware and plugins

```ts
defineMiddleware(fn: (ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown): Middleware
// MiddlewareContext: { kind: 'search' | 'action' | 'view' | 'items', name, query, prefs, sdk, vars }
definePlugin<E extends object>({ name, setup?(app: { use(m), addAction(a) }), context?(base: { query, prefs, sdk }): E }): Plugin<E>
```

Middleware wraps searches, actions, views and the catalog in an onion; not calling `next()` short-circuits, and calling it
twice throws. Plugin middleware runs before the extension's own. A plugin's `context()` fields are merged into handler
arguments and typed in `search`. Types: `Middleware`, `MiddlewareContext`, `Plugin`, `PluginApp`, `PluginBase`, `PluginContext`.
See [Middleware and plugins](middleware-and-plugins.md).

## Subpath `@dupin/framework/testing`

```ts
function createTestClient(extension, options?: { preferences?, limit?, http?, exec?, storage? }): TestClient
function createMockHost(options?: { http?, exec?, storage? }): MockHost
class MockDupinError extends Error { code: string }
```

`TestClient`: `adapter`, `host`, `search(q)`, `searchRaw(q)`, `action(def, payload)`, `run(name, data, ctx?)`,
`view(def, state?, query?)`, `submit(form, values, state?)`, `items(reason?, cursor?)`. `MockHost`: `sdk`, `requests`,
`stored()`, `invalidations()`. See [Testing](testing.md).

## Subpath `@dupin/framework/build`

```ts
function buildExtension(options: { entry?: string; extension?: string; outfile: string; minify?: boolean; sourcemap?: boolean }): Promise<BuildResult>
// BuildResult: { ok, outfile, bytes, exports, diagnostics }
function entrySource(extensionPath: string): Promise<string>
```

Bundles to a single ESM file with only `dupin` external. Any Node built-in import (including subpaths such as `fs/promises`)
or unresolved import fails with a diagnostic (`node-builtin`, `unresolved-import`). Pass `extension` (a module whose default
export is a `defineExtension()` result) to have the entry generated. Requires Bun. See [Manifest and build](manifest-and-build.md).

## Subpath `@dupin/framework/manifest`

```ts
function validateManifest(pkg: unknown, options?: { extension?, exports?, exists? }): Diagnostic[]
function manifestFromExtension(extension, init: { title; keyword; main?; icon?; emptyQuery?; capabilities? }): Manifest
function generateDocs(extension, title?: string): string
// Diagnostic: { severity: 'error' | 'warning', code, message, field?, hint? }
```

`validateManifest` checks `package.json` the way `dupin ext check` will. `manifestFromExtension` writes the `dupin` block
(preferences, a default 1 MiB storage quota when `storage` is defined, `emptyQuery` when there are commands).
`generateDocs` renders Markdown for commands, actions, views and preferences. See [Manifest and build](manifest-and-build.md).

## Subpath `@dupin/framework/cli`

```ts
function main(argv: string[]): Promise<number>      // exit code
```

The implementation of the `dupin-fw` command: `create`, `build`, `check`, `dev`, `types`, `test`, `docs`. See [CLI](cli.md).

## See also

- [Concepts](concepts.md)
- [Actions](actions.md)
- [Commands](commands.md)
- [Views and forms](views-and-forms.md)
- [Preferences, storage, catalog](preferences-storage-catalog.md)
- [Middleware and plugins](middleware-and-plugins.md)
- [Manifest and build](manifest-and-build.md)
- [CLI](cli.md)
- [Testing](testing.md)
