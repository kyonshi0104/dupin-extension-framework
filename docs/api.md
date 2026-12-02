# API

All imports come from `@dupin/framework` unless noted. Handlers receive one object argument, except the raw `native` exports and the `defineCatalog` loader, which use Dupin's own signatures.

## Extension

```ts
defineExtension({
  name, preferences?, storage?, plugins?, middleware?,
  commands?, actions?, views?, forms?, catalog?, search?, native?,
})
```

`search({ query, rawQuery, limit, prefs, storage, sdk, ...pluginContext })` — `query` is trimmed, `rawQuery`
is what Dupin passed. With `commands`, `search` runs when no command matches (hybrid mode) and, on an empty query, its rows follow the
command list; it does not run for a half-typed command name. Without `search` the extension is command-only; without
`commands` it is free text.

`dupin-fw build` calls `createAdapter` for you. Written by hand, `createAdapter(extension, { host })` returns `{ search?, items?, actions?, views?, events?, filters? }` — export
them by name from the entry module. `host` is `import * as host from 'dupin'`; it becomes `sdk` in handlers.
`native` merges raw SDK exports (`items`, `events`, `filters`, `views`, `actions`) over the generated ones.

Framework errors (`FrameworkError`) thrown inside a handler become a row (search/view) or a toast (action);
other errors propagate so Dupin reports them.

## Actions

```ts
const save = defineAction({
  name: 'save', title: 'Save',
  input: { text: { type: 'string', required: true } },
  run: ({ input, ctx, prefs, sdk }) => toast(`saved ${input.text}`),
})
save.with({ text: 'hi' }, { confirm: 'Sure?' })  // → { title, run: 'save', data: { text: 'hi' }, confirm: 'Sure?' }
```

`with()` takes `{ title?, confirm?, alternate? }` as its second argument and omits `data` for an action without `input`.
When the whole `data` is one value, use `defineAction({ name, title, scalar: { type: 'string', required: true }, run })`:
`input` is then the bare value and `.with(value)` sends it as `data`.

Field types are `string | number | boolean` with `required` / `default`. A field with a `default` is optional for
callers and always present in `input`. Names match `[A-Za-z0-9_$]{1,64}`, payloads are limited to 4 KiB. Closures are never
sent to Dupin: handlers are registered by name and the row carries only `{ run, data }`.

## Commands

```ts
defineCommand({
  name: 'translate', description,
  args: { text: { type: 'string', positional: true, required: true, rest: true },
          lang: { type: 'string', short: 'l', default: 'ja', validate: (v: string) => … } },
  commands: [/* subcommands */],
  suggest({ missing, partial, … }) {},   // input is unfinished
  search({ values, path, … }) {},        // input is valid
})
```

Parsing is `valid | incomplete | invalid` (`parseArgs`). Unfinished input — a missing required argument, an
option awaiting its value, a half-typed `--la` or command name — is never an error. Quotes, `\` escapes, `--` and
`--name=value` are supported; Unicode is untouched. Set `emptyQuery: true` in the manifest so the command list shows on an empty query.

## Views and forms

`defineView({ name, input?, render })` → `.push(input)` (row action; `.open` is an alias), `.effect(input)` (from a handler).
`defineForm({ name, title, submitTitle?, input?, fields, defaults?, submit })` registers the view `name` and the action `name_submit`;
`values` are typed from `fields` (select values become a literal union). Missing required text and unknown select
values are returned as `fieldErrors` automatically.

## Preferences, storage, catalog

- `definePreferences({...})` supports Dupin's `checkbox`, `select`, `number` only; `.declarations` is the manifest block.
- `defineStorage<{ key: Type }>()` → `storage.get/set/delete/keys`. Each key is a keyed record; reads scan the store, so keep key counts small and use `sdk.storage` for collections.
- `defineCatalog(({ cursor, reason, prefs, sdk }) => ItemsResult)` becomes the `items` export.

## Middleware and plugins

`defineMiddleware(async (ctx, next) => …)` wraps search handlers, actions, views and the catalog; `ctx.kind` tells them
apart, and not calling `next()` short-circuits. `definePlugin({ name, setup(app), context(base) })` can add middleware
and actions, and its `context()` fields are merged into handler arguments and inferred into the type of `search`.

## Manifest, build, test

- `@dupin/framework/manifest`: `validateManifest(pkg, { extension, exports, exists })`, `manifestFromExtension(ext, init)`.
- `@dupin/framework/build`: `buildExtension({ entry | extension, outfile, minify?, sourcemap? })` — single ESM file, only `dupin` external.
  Pass `extension` (a module that default-exports `defineExtension()`) to have the entry generated. Any import of a Node
  built-in (including subpaths such as `fs/promises`) and any unresolved import fails the build.
- `@dupin/framework/testing`: see [testing.md](testing.md).
