# Testing

You can test a framework extension at three levels, from fastest to most faithful:

1. **Unit tests with `createTestClient`** run your search, actions, views, forms and catalogue under `bun test`, against an in-memory stand-in for Dupin's host module. No Dupin, no build, milliseconds per test.
2. **Type-level tests** use `// @ts-expect-error` and `tsc --noEmit` to prove that wrong payloads, missing fields and unknown keys do not compile.
3. **Fixtures replayed by `dupin ext test`** run the *built* bundle in Dupin's real, sandboxed QuickJS host, with host requests answered from the fixture and consent enforced by Dupin itself.

This page documents all three, the mock host in detail, and how to run them in CI.

## A minimal test

```ts
// tests/extension.test.ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('greets the query', async () => {
  const client = createTestClient(extension)
  expect((await client.search('Dupin'))[0]?.title).toBe('Hello, Dupin!')
})
```

`createTestClient(extension, options?)` takes the default export of `src/extension.ts`, builds the same adapter the bundle would (`createAdapter`) and wires it to a mock host. `bun test` finds `*.test.ts` files; `dupin-fw test` is `bun test` run in the package folder.

## `createTestClient`

```ts
import { createTestClient } from '@dupin/framework/testing'

const client = createTestClient(extension, {
  preferences: { lang: 'fr' },
  limit: 20,
  http: { 'https://api.example.com/x': { json: { ok: true } } },
  exec: { processes: { stdout: '1 0.0 10 init\n' } },
  storage: [{ title: 'Seed memo' }],
})
```

### Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `preferences` | `Preferences` (`Record<string, boolean \| string \| number>`) | `{}` | What every call sees as `ctx.preferences`. Passed raw, like Dupin does: `definePreferences().parse` still applies defaults and range checks inside your handlers, so you can pass partial or invalid values to test that. |
| `limit` | number | `50` | The `limit` of the search context (Dupin's maximum answer size). |
| `http` | `Record<string, HttpReply>` or `(url, init?) => HttpReply \| undefined` | none | Replies to `sdk.http.fetch`. See [http](#http). |
| `exec` | `Record<string, { code?, stdout?, stderr? }>` or `(profile, inputs?) => reply \| undefined` | none | Replies to `sdk.exec.run`, by profile name. See [exec](#exec). |
| `storage` | `Json[]` | `[]` | Records already stored when the test starts, oldest first. |

### The client

```ts
interface TestClient {
  adapter: Adapter       // the generated { search?, items?, actions?, views?, events?, filters? }
  host: MockHost         // the mock host and what it recorded
  search(query: string): Promise<Item[]>
  searchRaw(query: string): Promise<SearchResult>
  action(def, payload): Promise<ActionEffect | void>
  run(name: string, data: Json, ctx?: { query?: string; state?: Json }): Promise<ActionEffect | void>
  view(def, state?: Json, query?: string): Promise<View>
  submit(form, values: Record<string, Json>, state?: Json): Promise<ActionEffect | void>
  items(reason?: 'load' | 'more' | 'expired' | 'invalidated', cursor?: string | null): Promise<ItemsResult>
}
```

| Method | What it does |
| --- | --- |
| `search(query)` | Calls the extension's `search` and returns the rows. A sectioned answer is flattened and each row gets `section: <section title>` (a `section` already on the row wins). Arrays and `{ items }` answers are returned as rows. |
| `searchRaw(query)` | The answer exactly as `search` returned it: an array, `{ items }` or `{ sections }`. Use it to assert on section structure. |
| `action(def, payload)` | Takes an action defined with `defineAction`, builds the row action with `def.with(payload)`, extracts its `data`, round-trips it through JSON like Dupin does, and runs the handler. Returns the effect (`toast(...)`, `pop()`, ...) or `undefined`. |
| `run(name, data, ctx?)` | Runs an action by its registered name with raw data. Use it for form submissions, actions added by plugins, and to test malformed payloads. `ctx.query` and `ctx.state` default to `''` and `null`. |
| `view(def, state?, query?)` | Renders a view or form (`defineView` / `defineForm`). `state` is the page state (what a `push` carried), `null` by default. |
| `submit(form, values, state?)` | Runs a form's submit action (`<name>_submit`) with `values`, passing `state` as the page state. |
| `items(reason?, cursor?)` | Calls the catalogue loader (`defineCatalog`), `reason` `'load'` and `cursor` `null` by default. |

#### Behaviour worth knowing

- **Missing handlers throw plain errors**: `extension exports no search` (also `actions`, `views`, `items`) when the definition lacks that part, `no action named "x"` for an unknown action name and `no view named "x"` for an unknown view. They are ordinary `Error`s, not `FrameworkError`.
- **`action()` validates twice.** First `def.with(payload)` validates the payload and throws a `FrameworkError` synchronously (`INVALID_PAYLOAD`, `MISSING_ARGUMENT`); because `action` is not an `async` function, write `expect(() => client.action(save, bad)).toThrow()`, not `.rejects`. Then the handler validates the data again as Dupin would deliver it.
- **`run()` shows what Dupin shows.** A `FrameworkError` from the handler (including a bad payload) becomes the toast `{ type: 'toast', text }` that Dupin would display. Any other error is rethrown, which is how Dupin reports it as "*Name* failed". So `await expect(client.run('x', null)).rejects.toThrow('boom')` tests a thrown error, and `expect(await client.run(...)).toEqual({ type: 'toast', ... })` tests a framework error.
- **No-input actions.** `client.action(ping, {})` works: `with({})` omits `data`, the client sends `null`, and the handler sees an empty `input`. `client.run('ping', null)` is the same call by name. The row action that `with()` builds carries no `data` either, so what you test is what Dupin sends.
- **Scalar actions.** For `defineAction({ scalar: ... })` pass the bare value: `client.action(arrange, 'left-half')`. `run('arrange', 'left-half')` is equivalent.
- **Views report framework errors as rows.** A `FrameworkError` while rendering (for example a missing required state field) comes back as an array with one error row, as it would in Dupin.
- **Search with commands** follows the same routing as in production: hybrid mode, partial names, unfinished input, invalid input. Test them with queries like `'shout'`, `'sh'` and `'shout hi --times'`.
- **State lives in the host.** Storage, recorded requests and the invalidation counter persist across calls on the same client, like a real installation. Create a new client for a clean slate.
- `client.adapter` gives direct access to the generated exports, for example `client.adapter.search` is `undefined` for an extension without search (a handy assertion for catalogue-only extensions).

```ts
// no-input action, scalar action, framework error vs thrown error
const ping = defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') })
const arrange = defineAction({ name: 'arrange', title: 'A', scalar: { type: 'string', required: true }, run: ({ input }) => toast(input) })

const client = createTestClient(defineExtension({ name: 't', actions: [ping, arrange] }))
expect(await client.action(ping, {})).toEqual({ type: 'toast', text: 'pong' })
expect(await client.action(arrange, 'left-half')).toEqual({ type: 'toast', text: 'left-half' })
expect(await client.run('arrange', 5)).toEqual({ type: 'toast', text: '"value" of "arrange" must be string' })
```

## The mock host

`client.host` (also available alone as `createMockHost(options)`) is an in-memory implementation of Dupin's `dupin` module. It is what handlers receive as `sdk`.

```ts
interface MockHost {
  sdk: DupinSDK                                  // the stand-in for `import * as host from 'dupin'`
  requests: { url: string; method: string }[]    // every http.fetch, in order
  stored(): StoredRecord[]                       // a copy of the stored records, oldest first
  invalidations(): number                        // how many times sdk.items.invalidate() ran
}
```

`apiVersion` is `5`, and `DupinError` is the exported `MockDupinError` class, so `error instanceof sdk.DupinError` and `error.code` work in code under test.

### Services

| Service | In the mock host |
| --- | --- |
| `http` | Answered from `options.http`; anything else fails with `unavailable`. |
| `exec` | Answered from `options.exec`; anything else fails with `unavailable`. |
| `storage` | A working in-memory record store (below). |
| `items` | Only `invalidate()`, which increments the counter `host.invalidations()` reports. |
| `files`, `clipboard`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts`, `windows`, `context`, `apps`, `audio`, `bluetooth` | **Unavailable**: every call rejects with a `DupinError` whose `code` is `'unavailable'` and message `<service> is unavailable in the test host`. This is what `dupin ext run` does too. |

The mock host does not model declarations or consent: a call is never `undeclared`, `needs-consent` or `out-of-scope`. Test those paths with fixtures (below).

To exercise code that needs an unavailable service, replace it on the shared `sdk` object; handlers read services at call time:

```ts
Object.assign(client.host.sdk, {
  windows: { focused: async () => ({ frame: { x: 0, y: 0, width: 800, height: 600 } }), displays: async () => [], setFrame: async () => {} },
})
```

For anything larger, put the logic in plain functions that take the data they need and test those directly, as the `proc` and `port` examples do with their parsers.

### http

`options.http` is either a map from the **exact URL** (including the query string) to a reply, or a function `(url, init?) => reply | undefined` where `init` is `{ method?, body? }`.

| Reply field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `status` | number | `200` | The response status; `ok` is true for 2xx. |
| `json` | unknown | none | The body as JSON. `response.json()` returns it as is; `response.text()` returns `JSON.stringify(json)`. |
| `text` | string | `JSON.stringify(json ?? null)` | The body as text. `response.json()` parses it when no `json` was given. |
| `headers` | `Record<string, string>` | `{}` | Response headers. |

The response also has `url` (the requested URL), `redirected: false` and `truncated: false`. A request with no matching reply (or a function returning `undefined`) fails with `DupinError('unavailable', 'no mock reply for <url>')`.

Every `fetch` is recorded in `host.requests` as `{ url, method }` (method defaults to `GET`) *before* the reply is looked up, so failed lookups are recorded too. Headers and bodies are not recorded; use the function form to inspect `init`.

```ts
const client = createTestClient(extension, {
  http: {
    'https://api.example.com/x?q=hi': { json: { ok: true } },
    'https://api.example.com/gone': { status: 404, text: 'nope' },
  },
})
await client.search('hi')
expect(client.host.requests).toEqual([{ url: 'https://api.example.com/x?q=hi', method: 'GET' }])
```

Remember to use the *encoded* URL your code builds (`encodeURIComponent`), as in the translator example, whose replies are keyed by `...?q=Hello%20World&langpair=en|ja`.

### exec

`options.exec` maps a **profile name** (as declared under `capabilities.exec`) to `{ code?, stdout?, stderr? }`, or is a function `(profile, inputs?) => reply | undefined`. The mock returns `{ code: reply.code ?? 0, signal: null, timedOut: false, stdout: reply.stdout ?? '', stderr: reply.stderr ?? '' }`. A profile without a reply fails with `unavailable` (`no mock exec reply for <profile>`).

**Inputs must be text.** `sdk.exec.run(profile, inputs)` takes `Record<string, string>`; the mock, like Dupin, rejects any non-string input with `DupinError('invalid', '<key>: must be text.')`. Convert numbers first: `exec.run('identify', { pid: String(pid) })`. This catches a classic porting bug before it reaches Dupin.

The mock does not expand the profile's `args` template (it has none), so assert on `inputs` through the function form:

```ts
const seen: unknown[] = []
const client = createTestClient(extension, {
  exec: (profile, inputs) => {
    seen.push([profile, inputs])
    return profile === 'terminate' ? { code: 0 } : { stdout: '/Applications/Foo.app/Foo\n' }
  },
})
```

### storage

`sdk.storage` is a faithful in-memory model of Dupin's record store.

| Method | Behaviour |
| --- | --- |
| `put(data, { key? })` | Stores a record and returns it: `{ id, createdAt, data, blobs: [], key? }`. Ids are `r1`, `r2`, ... in creation order; `createdAt` is `new Date(n * 1000)` as ISO text, so it is deterministic. With `key`, any existing record with the same key is **replaced**: the old record is removed and the new one gets a new id and goes to the newest end. |
| `get(id)` | The record, or `undefined`. |
| `list({ limit?, before? })` | Records **newest first**. `limit` defaults to 50 and is capped at 200. `before` is a record id: the page starts after that record. The result is `{ records, next? }` where `next` is the id to pass as `before` when more records remain. |
| `delete(id)` | Removes the record and returns whether it existed. |
| `clear()` | Removes everything. |
| `usage()` | `{ records, bytes: 0, quotaBytes: 1048576 }`; `bytes` is not tracked. |
| `readBlob()` | Always rejects with `not-found`. Blobs are not modelled. |

The mock does not enforce `quotaBytes` (no `quota-exceeded`) and does not check that you declared `capabilities.storage`. `defineStorage<T>()` sits on top of this: each key is one keyed record `{ k, v }`, so `set` replaces the value, `get` and `keys` scan pages of 200, and `delete` finds the record and removes it.

`host.stored()` returns a copy of the records, oldest first, so `host.stored()[0]?.data` is the first thing stored; seed records through `options.storage`, and assert on writes afterwards:

```ts
const client = createTestClient(extension, { storage: [{ title: 'Seed' }] })
await client.run('new_memo_submit', { title: 'Tea', body: '' })
expect(client.host.stored().map((r) => (r.data as { title: string }).title)).toEqual(['Seed', 'Tea'])
```

### The invalidation counter

`sdk.items.invalidate()` is how an action or event tells Dupin to reload the `items` catalogue. The mock counts calls; assert with `host.invalidations()` after an action:

```ts
expect(await client.run('terminate', { pid: 42, name: 'Foo' })).toEqual({ type: 'toast', text: 'Sent TERM to 42' })
expect(client.host.invalidations()).toBe(1)
```

## Testing each part

### Commands and unfinished input

Commands are tested through `search`. Unfinished input is guidance, not an error, so assert on the rows:

```ts
const client = createTestClient(extension)
expect((await client.search('translate Hello World -l fr'))[0]?.title).toBe('Bonjour le monde')
expect((await client.search('translate'))[0]?.title).toBe('translate <text>')         // missing required argument
expect((await client.search('translate Hi -l english'))[0]?.title).toBe('language must be a two-letter code') // invalid
expect((await client.search('')).map((r) => r.title)).toEqual(['translate'])          // command list
expect(client.host.requests).toHaveLength(0)                                          // nothing was fetched
```

The last line is a useful habit: prove that guidance rows do not trigger network or process calls.

### Forms

```ts
const form = await client.view(createMemo)                          // a FormDef: type 'form', submit 'new_memo_submit'
expect(form).toMatchObject({ type: 'form', submit: 'new_memo_submit' })
expect(await client.submit(createMemo, { title: 'Tea', body: 'x' })).toEqual({ type: 'pop', toast: 'Saved' })
expect(await client.submit(createMemo, { title: ' ', body: '' })).toEqual({ type: 'fieldErrors', errors: { title: 'Required' } })
```

Form validation is part of the framework: required text that is blank gives `Required`, a non-string value gives `Invalid value`, and a select value outside its options gives `Choose one of the options`. Checkboxes are always booleans.

### Plugins and middleware

Middleware wraps search handlers, actions, views and the catalogue; `ctx.kind` is `'search' | 'action' | 'view' | 'items'`. Record calls in an array and assert on the order and on short-circuiting:

```ts
const log: string[] = []
const trace = defineMiddleware(async (ctx, next) => {
  log.push(`>${ctx.kind}:${ctx.name}`)
  const out = await next()
  log.push('<')
  return out
})
const client = createTestClient(defineExtension({ name: 't', middleware: [trace], actions: [save], search: () => [] }))
await client.search('hi')
await client.action(save, { text: 'a' })
expect(log).toEqual(['>search:search', '<', '>action:save', '<'])
```

A plugin's `context()` fields reach handlers at runtime; test them by asserting on the rows or toasts your handler produces from them, and pass `{ query }` through `client.run('name', null, { query: 'q' })` or `client.view(page, null, 'q')` when the context depends on the query. Plugin-added actions are reachable by name with `client.run`.

### Catalogues

`await client.items()` returns whatever your loader returned (an array, or `{ items, ttl, cursor, more }`), and `client.items('more', cursor)` tests paging. Combine it with `client.adapter.search` being `undefined` to document that the extension is catalogue-only.

### Preferences

Pass `preferences` to the client; an out-of-range or unknown value falls back to the declared default, which you can test directly: `createTestClient(ext, { preferences: { limit: 99 } })` with `limit` declared as `max: 10` sees the default.

## Type-level tests

The framework's guarantees are mostly compile-time, so test them at compile time. Write the code that must not compile, mark the line with `// @ts-expect-error`, and let `tsc --noEmit` fail if it *does* compile. Put them in a file `tests/types.test-d.ts` (not matched by `bun test`; included by the scaffolded `tsconfig.json` through `tests`):

```ts
import { defineAction } from '@dupin/framework'

const save = defineAction({
  name: 'save',
  title: 'Save',
  input: { text: { type: 'string', required: true } },
  run: ({ input }) => void (input.text satisfies string),
})

save.with({ text: 'Hello' })
// @ts-expect-error wrong type
save.with({ text: 123 })
// @ts-expect-error missing required field
save.with({})

const scalar = defineAction({ name: 's', title: 'S', scalar: { type: 'number', required: true }, run: ({ input }) => void (input satisfies number) })
scalar.with(1)
// @ts-expect-error a scalar action takes the bare value
scalar.with('x')
```

For exact types use an equality helper, and confirm the helper itself can fail:

```ts
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const assert = <T extends true>(_?: T) => {}

defineCommand({
  name: 'c',
  args: { a: { type: 'string', required: true }, b: { type: 'number', default: 1 }, c: { type: 'boolean' } },
  search({ values }) {
    assert<Equal<typeof values, { a: string; b: number; c?: boolean }>>()
    // @ts-expect-error the helper really detects a mismatch
    assert<Equal<typeof values, { a: number }>>()
    return []
  },
})
```

Run them with `bun run typecheck` (`tsc --noEmit`). The framework's own suite does exactly this in `tests/types/`.

## Fixtures for `dupin ext test`

Unit tests prove your logic; fixtures prove that the **built bundle** behaves the same in Dupin's real extension host, where consent, limits, row validation and the QuickJS runtime apply. `dupin ext test <dir>` replays every `fixtures/*.json` in name order.

```sh
dupin-fw build                 # fixtures run dist/main.js, they never rebuild
dupin ext test .
```

```text
ok fixtures/consent.json
ok fixtures/translate.json
2 fixtures: 2 passed, 0 failed
```

A failure prints the path in the outcome and both values, and the command exits `1`:

```text
FAIL fixtures/a.json
  step 1, query "hello big world":
    rows[0].title: expected "4 words", got "3 words"
1 fixture: 0 passed, 1 failed
```

Flags: `--update` rewrites every fixture whose steps all ran so that each step expects what it produced (only when that changes it; it prints `updated fixtures/x.json` and counts it as passed), and `--json` prints the report as JSON. Either way `test` exits non-zero when any fixture fails or cannot be read.

### Format summary

```json
{
  "fixture": 1,
  "description": "Translates with the preference language.",
  "environment": { "now": "2026-01-01T09:00:00Z", "timeZone": "UTC" },
  "preferences": { "lang": "ja" },
  "replies": {
    "http": [{ "request": { "method": "GET", "url": "https://api.example.com/x" }, "response": { "status": 200, "json": { "ok": true } } }],
    "consent": { "http:https://api.example.com": "allow" }
  },
  "steps": [
    { "query": "translate Hello", "expect": { "rows": [{ "id": "#0", "title": "Hello" }], "selected": 0 } }
  ]
}
```

| Key | Meaning |
| --- | --- |
| `fixture` | Required, the format version `1`. |
| `description` | Optional text for people. |
| `environment` | Optional. `now` (default `2026-01-01T09:00:00Z`, the clock never moves), `seed` (`Math.random`, default `1`), `timeZone` (default `UTC`), `locale` (`en-GB`), `theme` (`dark`) and `window` (`{ width: 680, scale: 2 }`) for `dupin ext render`. |
| `preferences` | Optional. What every call sees as `ctx.preferences`, over the declared defaults. |
| `replies` | Optional. What the host services answer, by service; see below. Left out, every host request fails as `unavailable`. |
| `steps` | Required, 1-64 steps, the first a `query`. |

**Steps** (exactly one action per step, plus an optional `expect`):

| Step | Does |
| --- | --- |
| `{ "query": "..." }` | Types a query after the keyword and waits for the answer. |
| `{ "select": 2 }` | Selects a row, counting from 0. |
| `{ "activate": "Copy" }` | Chooses the selected row's action by title or id (`copy`, `paste`, `open`, `action-<n>`). A `run` action calls your `actions` handler; a `push` opens its view; copy and open are recorded, never carried out. |
| `{ "event": "clipboard", "data": ... }` | Calls `events[event](data)`. |
| `{ "back": true }` | Closes the page on top, as Esc does. |
| `{ "fill": { "title": "Tea" } }` | Fills the form on screen by field id. |
| `{ "submit": true }` | Submits the form on screen. |

`expect` names any of `rows`, `selected`, `effect`, `toasts`, `panel`, `clipboard`, `windows`, `storage`, `invalidated`, `error` and `view`; only the named keys are compared, and a step with no `expect` just has to run. The cheapest way to author expectations is to write the steps and run `dupin ext test . --update`, then **review** the diff: `--update` records whatever your extension produced, bugs included.

A row in the outcome is shaped `{ id, title, subtitle, accessories, icon, section, detail, actions }`; its `id` is the item's own id or `#0`, `#1`, ... A `run` action appears as `{ "run": { "action": "arrange", "data": "left-half" }, "title": "Arrange" }`, which is a quick way to verify that your `with()` calls send the data you intended (including that no-input actions send no `data`).

### Replies

| `replies` key | Value |
| --- | --- |
| `http` | `[{ "request": { "method", "url" }, "response": { "status", "headers", "body" or "json" } }]`. `method` defaults to `GET`, `status` to `200`; the URL must match exactly; any other request fails with `network`. |
| `exec` | `[{ "profile", "args", "status", "stdout", "stderr" }]`. `profile` is the declared name (`@script:` included); `args`, if given, must equal the arguments after the inputs fill the template; nothing is run. |
| `storage` | The `data` of each record the package's storage holds when the fixture starts, oldest first. |
| `files`, `clipboard`, `dictionary`, `calculator`, `calendar`, `contacts`, `windows`, `context`, `audio` | Service-specific; see Dupin's extension testing documentation. |
| `consent` | Your decision for each declared scope, named as grant files name them (`http:https://api.example.com`, `exec:sockets`, `windows:arrange`): `"allow"`, `"deny"` (granted, then revoked) or `"pending"` (`needs-consent`). A scope left out is allowed; naming an undeclared scope is an error. |

Two things differ from the mock host, on purpose: every request still goes through Dupin's broker against the scopes your `package.json` declares (an undeclared origin or a method out of scope fails exactly as in the launcher), and `exec` replies can assert the final `args`, which checks your manifest's argument templates.

### Consent fixtures

Write one fixture per risky capability to check what the user sees before consent. The translator example keeps its request `pending`:

```json
{
  "fixture": 1,
  "description": "Until the network access is allowed, translating answers nothing and leaves the request to Dupin.",
  "replies": { "consent": { "http:https://api.mymemory.translated.net": "pending" } },
  "steps": [{ "query": "translate Hello" }]
}
```

An extension that does not catch the `DupinError` shows up as a `search-threw` error in the outcome (the step passes as long as it is what you expect). An extension that catches `needs-consent` and returns nothing, like the ported window manager, leaves the question to Dupin; its fixture expects only the chosen action's effect. See [Manifest and build](manifest-and-build.md#the-consent-model) for the error codes.

### Using fixtures from the framework repository

All examples and all eight migrated extensions have fixtures (`examples/*/fixtures`, `migrations/*/fixtures`), which are good templates for http, exec, storage, forms (`fill` and `submit`), consent and catalogue paging.

## The contract test

`bun run test:contract` runs `tests/contract/dupin-cli.test.ts`. For every package under `examples/` and `migrations/` it:

1. builds it with the framework CLI (`dupin-fw build`),
2. runs `dupin ext check <dir>` and expects exit `0`,
3. when the package has `fixtures/`, runs `dupin ext test <dir>` and expects exit `0`.

It also checks that `dupin-fw check` passes for every package without Dupin. The real Dupin binary is read from the `DUPIN_BIN` environment variable, defaulting to `/Applications/Dupin.app/Contents/MacOS/dupin`; **when no binary exists at that path the Dupin tests are skipped** (so Linux CI stays green), and only the `dupin-fw check` test runs.

```sh
DUPIN_BIN=/path/to/dupin bun run test:contract
```

Copy this pattern for your own package: build, `dupin ext check`, `dupin ext test`, guarded by an existence check on the binary.

## Continuous integration

- **Always, on any OS**: `bun install --frozen-lockfile`, `bun run typecheck` (also covers type-level tests), `bun test` (unit tests with the mock host) and `bun run check` (`dupin-fw check`: bundle plus manifest validation). None of these needs Dupin. This is what the framework's own CI runs (typecheck and `bun test` on Ubuntu).
- **Bundle freshness**: after `dupin-fw build`, run `git diff --exit-code dist`. The build is deterministic, so a diff means someone forgot to commit the bundle. Use the same Bun version locally and in CI.
- **On macOS runners with Dupin installed**: add `dupin ext check .` and `dupin ext test .`, plus `dupin ext types . --check` to catch a stale `dupin.d.ts`. Dupin only runs on macOS, so these steps cannot run on Linux.
- Keep one `consent` fixture per capability and one test of `validateManifest(pkg, { extension })`, so that adding a capability use without declaring it fails CI.

## Gotchas

- **The mock host is more permissive than Dupin**: no consent, no declarations, no quota, no limits (answer size, timeouts). A green unit test does not prove the extension works for a user; replay a fixture.
- **Unlisted services reject** with `unavailable`. If a handler touches `sdk.clipboard`, `sdk.windows` and friends, the test must stub them or avoid them.
- **`http` keys are exact URLs.** A reordered query string or an unencoded space misses the reply.
- **`exec` inputs must be strings.** `String(pid)`, not `pid`.
- **Do not import values from `'dupin'`** in `src/extension.ts` (not even in tests): Bun has no such package. Use `sdk`.
- **Module state does not survive a call in Dupin**, but it does in `bun test`. A module-level cache that passes unit tests will not work in the real runtime; fixtures catch it.
- **`client.action()` throws synchronously** for an invalid payload (see above).
- **Dupin's runtime has no `TextEncoder`, timers, `console` or `Intl`.** Bun does, so tests cannot catch use of them; `dupin ext check`/`test` will.
- **`--update` is not a review.** Read the diff.

## See also

- [Actions](actions.md), [Commands](commands.md) and [Views and forms](views-and-forms.md): what you are testing.
- [Manifest and build](manifest-and-build.md): `validateManifest`, the consent model and the runtime limits.
- [CLI](cli.md): `dupin-fw test`, `build`, `check` and the `dupin ext` commands.
- [Migration](migration.md): replaying the original extension's fixtures against a port.
