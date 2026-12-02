# API Reference

Index of all public exports from `@dupin/framework` and its subpaths. Unless noted otherwise, import from `@dupin/framework`.

All framework handlers receive a **single object argument**. The exceptions are the raw `native` exports and the `defineCatalog` loader's host-facing signature, which use Dupin's own shapes. See [Concepts](concepts.md) for the execution model, argument shapes, and error handling.

## Extension

### `defineExtension`

```ts
function defineExtension<Pr = {}, St = undefined, const Ps extends readonly Plugin<any>[] = []>(
  definition: ExtensionDefinition<Pr, St, Ps>,
): ExtensionDefinition<Pr, St, Ps>
```

Returns `definition` unchanged with inferred types. Fields: `name`, `preferences?`, `storage?`, `plugins?`, `middleware?`, `commands?`, `actions?`, `views?`, `forms?`, `catalog?`, `search?`, `native?`. See [Concepts](concepts.md).

### `createAdapter`

```ts
function createAdapter(extension: ExtensionDefinition, options?: AdapterOptions): Adapter
// AdapterOptions: { host?: DupinSDK }
// Adapter: { search?, items?, actions?, views?, events?, filters? }
```

Converts an extension definition into Dupin's named exports. Pass `import * as host from 'dupin'` as `options.host` to enable `sdk` in handlers; omitting `host` causes any property access on `sdk` to throw `UNSUPPORTED_API`. Throws `DUPLICATE_ACTION` on duplicate action or view names. `dupin-fw build` calls this automatically for `src/extension.ts`. See [Manifest and Build](manifest-and-build.md).

### `search` handler

```ts
search(args: SearchArgs<Pr, St> & PluginContext<Ps>): Rows | Promise<Rows>
// SearchArgs: { query, rawQuery, limit, prefs, storage, sdk }
// Rows = SearchResult | Item[]
```

`query` is trimmed; `rawQuery` is untrimmed. When combined with `commands`, `search` acts as the hybrid fallback handler: it runs when no command matches and, on an empty query, its rows follow the command list. Without `search`, an extension with commands is command-only.

### `toItems`

```ts
function toItems(result: SearchResult | Item[]): Item[]
```

Flattens `Item[]`, `{ items }`, or `{ sections }` into a flat `Item[]`, applying each section's title to its items' `section` field unless already set. Used by the test client.

### Types

`ExtensionDefinition`, `SearchArgs`, `NativeExports` (`items`, `events`, `filters`, `views`, `actions`: raw Dupin exports that win over generated ones), `Rows`, `DupinSDK` (`typeof import('dupin')`), `Adapter`, `AdapterOptions`.

## Errors

### `FrameworkError`

```ts
class FrameworkError extends Error {
  constructor(
    code: FrameworkErrorCode,
    message: string,
    details?: { id?: string; hint?: string },
    options?: ErrorOptions,
  )
  readonly code: FrameworkErrorCode
  readonly details: { id?: string; hint?: string }
  get userMessage(): string // message without the "[CODE] " prefix
}

type FrameworkErrorCode =
  | 'COMMAND_NOT_FOUND'
  | 'INVALID_ARGUMENT'
  | 'MISSING_ARGUMENT'
  | 'DUPLICATE_ACTION'
  | 'INVALID_PAYLOAD'
  | 'PERMISSION_DENIED'
  | 'EXECUTION_FAILED'
  | 'UNSUPPORTED_API'
```

`message` is `[CODE] text`. Thrown inside `search`, view, or action handlers, `FrameworkError` is converted into an error row (search/views) or toast (actions). Other exceptions propagate to Dupin. See [Concepts](concepts.md#how-errors-are-classified).

## Actions

### `defineAction`

```ts
defineAction({ name, title, input?, run }): ActionDef<S>
defineAction({ name, title, scalar, run }): ScalarActionDef<T>
```

`input` maps field names to `{ type: 'string' | 'number' | 'boolean', required?, default? }`. `run({ input, ctx, prefs, sdk })` returns an `ActionEffect` or `void`. Names must match `[A-Za-z0-9_$]{1,64}`; payloads are capped at 4 KiB. See [Actions](actions.md).

### `ActionDef.with` / `ScalarActionDef.with`

```ts
with(payload: InferPayload<S>, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
```

Builds a serializable row action `{ title, run, data?, ...extra }`. Omits `data` when the action has no `input`. For scalar actions, `.with(value)` accepts the bare value. Only `title`, `confirm` and `alternate` are copied from `extra`.

### Row and effect helpers

```ts
function row<const T extends Item>(item: T): T // throws RangeError if limits are exceeded
function section<T extends Item>(title: string, items: T[]): { title: string; items: T[] }

const action: {
  copy(text: string, title?: string): Action    // default title: 'Copy'
  paste(text: string, title?: string): Action   // default title: 'Paste'
  open(url: string, title?: string): Action     // default title: 'Open'
  reveal(path: string, title?: string): Action  // default title: 'Reveal in Finder'
}

function toast(text: string): ActionEffect
function hide(): ActionEffect
function pop(toastText?: string): ActionEffect
```

`row()` enforces Dupin's limits: single-line `title` ≤ 512 bytes, `subtitle` ≤ 2,048 bytes, `id` ≤ 128 bytes, and at most 8 `actions`. Other effects (`push`, `refresh`, `replaceState`, `fieldErrors`, `enter`, `paste`) are plain objects. See [Actions](actions.md).

### Types

`ActionDef`, `ScalarActionDef`, `ActionLike`, `ActionOptions`, `ScalarActionOptions`, `ActionHandlerArgs`, `Schema`, `FieldSpec`, `InferInput`, `InferPayload`.

## Commands

### `defineCommand`

```ts
defineCommand({ name, description?, args?, commands?, search?, suggest? }): CommandDef
```

`search({ values, path, query, rawQuery, limit, prefs, sdk })` handles valid input; `suggest({ missing, partial, ... })` handles incomplete input. Throws `INVALID_ARGUMENT` at load time for invalid names, duplicate subcommands, or invalid/duplicate `short` aliases. See [Commands](commands.md).

### `parseArgs` and `tokenize`

```ts
function tokenize(input: string): Tokenized
// Tokenized: { tokens: Token[]; trailingSpace: boolean; unclosedQuote: boolean }

function route(commands: readonly CommandDef[], input: Tokenized): Route
// Route: { kind: 'empty' } | { kind: 'partial'; ... } | { kind: 'found'; ... } | { kind: 'unknown'; word: string }

function parseArgs(schema: ArgSchema, tokens: readonly Token[], trailingSpace?: boolean): ParseResult<...>
// ParseResult: { status: 'valid'; values } | { status: 'incomplete'; partial; missing } | { status: 'invalid'; errors }
```

The building blocks the adapter uses, useful for unit-testing parsing. `tokenize` never throws. See [Commands](commands.md).

### Types

`CommandDef`, `CommandOptions`, `CommandSearchArgs`, `CommandSuggestArgs`, `ArgSchema`, `ArgSpec`, `ParseResult`, `ValidationError`, `Token`, `Tokenized`, `Route`.

## Views and forms

```ts
defineView({ name, input?, render }): ViewDef
  .push(input, extra?: { title?: string; alternate?: boolean }): Action
  .open(input, extra?: { title?: string; alternate?: boolean }): Action // alias of push
  .effect(input, extra?: { title?: string; toast?: string }): ActionEffect

defineForm({ name, title, submitTitle?, input?, fields, defaults?, submit }): FormDef
  .push(input, extra?: { title?: string }): { title: string; push: { view: string; state: Json } }
  .effect(input): ActionEffect
```

`defineForm` registers both view `name` and submit action `<name>_submit`, supporting 1–16 fields (`text`, `textarea`, `checkbox`, `select`) with built-in `fieldErrors` validation. Page state is validated against `input` and capped at 16 KiB. See [Views and Forms](views-and-forms.md).

### Types

`ViewDef`, `ViewOptions`, `ViewArgs`, `FormDef`, `FormOptions`, `FormFields`, `FormValues`, `FormSubmitArgs`.

## Preferences, storage, catalog

```ts
definePreferences(declarations): PreferencesDef<V>
  .declarations: Record<string, PreferenceDeclaration> // paste into dupin.preferences
  .parse(raw: Preferences): V // typed; invalid values fall back to defaults

defineStorage<T extends object>(): StorageDef<T>
  .use(backend: DupinSDK['storage']): TypedStorage<T> // { get, set, delete, keys }

defineCatalog(load: (args: CatalogArgs) => ItemsResult | Promise<ItemsResult>): CatalogDef
// CatalogArgs: { cursor, reason, prefs, sdk }
```

Preferences support `checkbox`, `select`, and `number` only (up to 16; `string` throws `UNSUPPORTED_API`). Typed storage stores one keyed record per key and scans the store on reads, so keep key counts small. Catalog maps to Dupin's `items` export. See [Preferences, Storage, and Catalog](preferences-storage-catalog.md).

### Types

`PreferencesDef`, `PrefSpec`, `PreferenceValues`, `StorageDef`, `TypedStorage`, `CatalogDef`, `CatalogArgs`.

## Middleware and plugins

```ts
defineMiddleware(fn: (ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown): Middleware
// MiddlewareContext: { kind: 'search' | 'action' | 'view' | 'items', name, query, prefs, sdk, vars }

definePlugin<E extends object>({
  name,
  setup?(app: PluginApp): void,          // app: { use(m), addAction(a) }
  context?(base: PluginBase): E,         // base: { query, prefs, sdk }
}): Plugin<E>
```

Middleware wraps searches, actions, views, and catalog loads in onion order (plugin middleware runs before the extension's own and so outermost); not calling `next()` short-circuits, and calling it twice throws. Plugin `context()` fields are merged into handler arguments (except catalog) and inferred in free-text `search`. See [Middleware and Plugins](middleware-and-plugins.md).

### Types

`Middleware`, `MiddlewareContext`, `Plugin`, `PluginApp`, `PluginBase`, `PluginContext`.

## Subpath `@dupin/framework/testing`

```ts
function createTestClient(extension: ExtensionDefinition, options?: TestClientOptions): TestClient
function createMockHost(options?: MockHostOptions): MockHost
class MockDupinError extends Error { readonly code: string }
```

- `TestClient`: `adapter`, `host`, `search(q)`, `searchRaw(q)`, `action(def, payload)`, `run(name, data, ctx?)`, `view(def, state?, query?)`, `submit(form, values, state?)`, `items(reason?, cursor?)`.
- `MockHost`: `sdk`, `requests`, `stored()`, `invalidations()`.
- Types: `TestClient`, `TestClientOptions`, `MockHost`, `MockHostOptions`, `HttpReply`.

See [Testing](testing.md).

## Subpath `@dupin/framework/build`

```ts
function buildExtension(options: BuildOptions): Promise<BuildResult>
function entrySource(extensionPath: string): Promise<string>
```

- `BuildOptions`: `{ entry?, extension?, outfile, minify?, sourcemap? }`.
- `BuildResult`: `{ ok, outfile, bytes, exports, diagnostics }`.
- Bundles to a single ES module with only `'dupin'` external; any Node built-in import (including subpaths such as `fs/promises`) fails with `node-builtin`, and unresolved imports with `unresolved-import`. Pass `extension` (a module whose default export is a `defineExtension()` result) to have the entry generated. Requires Bun.

See [Manifest and Build](manifest-and-build.md).

## Subpath `@dupin/framework/manifest`

```ts
function validateManifest(pkg: unknown, options?: ValidateOptions): Diagnostic[]
function manifestFromExtension(extension: ExtensionDefinition, init: ManifestInit): Manifest
function generateDocs(extension: ExtensionDefinition, title?: string): string
```

- `validateManifest` checks `package.json` the way `dupin ext check` will. `manifestFromExtension` writes the `dupin` block (preferences, a default 1 MiB storage quota when `storage` is defined, `emptyQuery` when there are commands). `generateDocs` renders Markdown for commands, actions, views and preferences.
- Types: `Diagnostic` (`{ severity: 'error' | 'warning', code, message, field?, hint? }`), `ValidateOptions` (`{ extension?, exports?, exists? }`), `ManifestInit`.

See [Manifest and Build](manifest-and-build.md).

## Subpath `@dupin/framework/cli`

```ts
function main(argv: string[]): Promise<number> // returns exit code
```

Programmatic entry point for the `dupin-fw` CLI (`create`, `build`, `check`, `dev`, `types`, `test`, `docs`). See [CLI](cli.md).

## See also

- [Concepts](concepts.md)
- [Actions](actions.md), [Commands](commands.md), and [Views and Forms](views-and-forms.md)
- [Preferences, Storage, and Catalog](preferences-storage-catalog.md)
- [Middleware and Plugins](middleware-and-plugins.md)
- [Manifest and Build](manifest-and-build.md), [CLI](cli.md), and [Testing](testing.md)
