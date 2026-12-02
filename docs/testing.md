# Testing

You can test a `@dupin/framework` extension at three levels:

1. **Unit tests with `createTestClient`:** Run `search`, actions, views, forms, and catalogs under `bun test` against an in-memory mock host. No Dupin installation or build step is required.
2. **Type-level tests:** Use `// @ts-expect-error` with `tsc --noEmit` to verify that invalid payloads, missing required fields, and unknown keys fail at compile time.
3. **Fixtures with `dupin ext test`:** Replay JSON fixtures against the built `dist/main.js` bundle inside Dupin's sandboxed QuickJS runtime, with real consent and size-limit enforcement.

## Minimal test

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

`createTestClient(extension, options?)` builds the same adapter as `dupin-fw build` and connects it to an in-memory mock host. Run tests with `bun test` (or `dupin-fw test`).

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

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `preferences` | `Preferences` (`Record<string, boolean \| string \| number>`) | `{}` | Raw preferences passed to handlers (`definePreferences().parse` still applies defaults and range checks). |
| `limit` | `number` | `50` | Row limit passed to `search` (Dupin's maximum is 50). |
| `http` | `Record<string, HttpReply>` or `(url, init?) => HttpReply \| undefined` | none | Mock replies for `sdk.http.fetch`. See [http](#http). |
| `exec` | `Record<string, { code?, stdout?, stderr? }>` or `(profile, inputs?) => reply \| undefined` | none | Mock replies for `sdk.exec.run` by profile name. See [exec](#exec). |
| `storage` | `Json[]` | `[]` | Initial records in mock storage, oldest first. |

### Client methods

```ts
interface TestClient {
  adapter: Adapter       // generated { search?, items?, actions?, views?, events?, filters? }
  host: MockHost         // mock host and recorded calls
  search(query: string): Promise<Item[]>
  searchRaw(query: string): Promise<SearchResult>
  action(def, payload): Promise<ActionEffect | void>
  run(name: string, data: Json, ctx?: { query?: string; state?: Json }): Promise<ActionEffect | void>
  view(def, state?: Json, query?: string): Promise<View>
  submit(form, values: Record<string, Json>, state?: Json): Promise<ActionEffect | void>
  items(reason?: 'load' | 'more' | 'expired' | 'invalidated', cursor?: string | null): Promise<ItemsResult>
}
```

| Method | Behavior |
| --- | --- |
| `search(query)` | Runs `search` and flattens sections into `Item[]`, setting each row's `section` to its section title unless already set. |
| `searchRaw(query)` | Returns the raw `SearchResult` (`Item[]`, `{ items }`, or `{ sections }`). |
| `action(def, payload)` | Calls `def.with(payload)`, JSON round-trips `data`, and invokes the action handler. |
| `run(name, data, ctx?)` | Invokes a registered action by name with raw `data` (JSON round-tripped). Useful for plugin actions, hand-written forms, and invalid-payload tests. `ctx.query` defaults to `''` and `ctx.state` to `null`. |
| `view(def, state?, query?)` | Renders a `defineView` or `defineForm` page (`state` defaults to `null`, `query` to `''`). |
| `submit(form, values, state?)` | Invokes `<form.name>_submit` with `values` and optional page `state`. |
| `items(reason?, cursor?)` | Invokes the catalog loader (`reason` defaults to `'load'`, `cursor` to `null`). |

### Key behaviors

- **Missing exports throw plain `Error`:** Calling a method for an omitted export throws `extension exports no search` (or `actions`, `views`, `items`), `no action named "<name>"`, or `no view named "<name>"`.
- **`action()` throws synchronously on bad payloads:** `def.with(payload)` runs before the async handler, so assert with `expect(() => client.action(save, bad)).toThrow()` rather than `.rejects`.
- **`run()` mirrors Dupin's error translation:** A `FrameworkError` thrown in `run` (including payload validation failures) resolves to `{ type: 'toast', text }`; any other error rejects.
- **No-input and scalar actions:** Call `client.action(ping, {})` (or `client.run('ping', null)`) for actions without `input`, and `client.action(arrange, 'left-half')` for scalar actions.
- **Views translate `FrameworkError` to error rows:** Missing or invalid state returns a single-item error row array.
- **State persists per client instance:** Mock storage, `host.requests`, and `host.invalidations()` persist across calls on the same client. Create a fresh client for isolation.

```ts
const ping = defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') })
const arrange = defineAction({
  name: 'arrange',
  title: 'Arrange',
  scalar: { type: 'string', required: true },
  run: ({ input }) => toast(input),
})

const client = createTestClient(defineExtension({ name: 't', actions: [ping, arrange] }))
expect(await client.action(ping, {})).toEqual({ type: 'toast', text: 'pong' })
expect(await client.action(arrange, 'left-half')).toEqual({ type: 'toast', text: 'left-half' })
expect(await client.run('arrange', 5)).toEqual({
  type: 'toast',
  text: '"value" of "arrange" must be string',
})
```

## The mock host

`client.host` (also available standalone via `createMockHost(options)`) implements an in-memory version of Dupin's `dupin` module (`apiVersion: 5` and `DupinError: MockDupinError`):

```ts
interface MockHost {
  sdk: DupinSDK
  requests: { url: string; method: string }[]
  stored(): StoredRecord[]
  invalidations(): number
}
```

### Supported services

| Service | Mock host behavior |
| --- | --- |
| `http` | Answered from `options.http`; unmatched URLs reject with `unavailable`. |
| `exec` | Answered from `options.exec`; unmatched profiles reject with `unavailable`. |
| `storage` | In-memory record store (details below). |
| `items` | `invalidate()` increments `host.invalidations()`. |
| `files`, `clipboard`, `dictionary`, `calculator`, `snippets`, `calendar`, `contacts`, `windows`, `context`, `apps`, `audio`, `bluetooth` | Reject with `MockDupinError('unavailable', '<service> is unavailable in the test host')`. |

The mock host does not enforce manifest declarations or user consent. Use `dupin ext test` fixtures to test consent flows.

To test handlers that call an unmocked service, stub it directly on `client.host.sdk`:

```ts
Object.assign(client.host.sdk, {
  windows: {
    focused: async () => ({ frame: { x: 0, y: 0, width: 800, height: 600 } }),
    displays: async () => [],
    setFrame: async () => {},
  },
})
```

### `http`

Pass either a map of **exact URLs** (including query strings) to `HttpReply`, or a function `(url, init?) => HttpReply | undefined` (`init` is `{ method?, body? }`):

| Reply field | Type | Default | Description |
| --- | --- | --- | --- |
| `status` | `number` | `200` | HTTP status (`ok` is `true` for 2xx). |
| `json` | `unknown` | none | Returned by `response.json()`; `response.text()` returns `JSON.stringify(json)`. |
| `text` | `string` | `JSON.stringify(json ?? null)` | Returned by `response.text()`; parsed by `response.json()` when `json` is omitted. |
| `headers` | `Record<string, string>` | `{}` | Response headers. |

Every `fetch` call is recorded in `host.requests` as `{ url, method }` before looking up the reply. Missing replies reject with `MockDupinError('unavailable', 'no mock reply for <url>')`.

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

### `exec`

Map a profile name to `{ code?, stdout?, stderr? }` or pass `(profile, inputs?) => reply | undefined`. Defaults are `code: 0`, `stdout: ''`, `stderr: ''`, `signal: null`, and `timedOut: false`.

Non-string values in `inputs` reject with `MockDupinError('invalid', '<key>: must be text.')`, catching numeric inputs such as `{ pid: 42 }` before they reach Dupin (use `String(pid)`).

```ts
const seen: unknown[] = []
const client = createTestClient(extension, {
  exec: (profile, inputs) => {
    seen.push([profile, inputs])
    return profile === 'terminate' ? { code: 0 } : { stdout: '/Applications/Foo.app/Foo\n' }
  },
})
```

### `storage`

In-memory implementation of Dupin's record store:

| Method | Behavior |
| --- | --- |
| `put(data, { key? })` | Stores `{ id, createdAt, data, blobs: [], key? }` with deterministic IDs (`r1`, `r2`, ...) and timestamps. Providing `key` replaces any existing record with that key and moves it to the newest end. |
| `get(id)` | Returns the record or `undefined`. |
| `list({ limit?, before? })` | Returns records newest-first (`limit` defaults to 50, max 200) as `{ records, next? }`. |
| `delete(id)` | Deletes the record and returns whether it existed. |
| `clear()` | Removes all records. |
| `usage()` | Returns `{ entries, bytes: 0, quotaBytes: 1048576 }` (`bytes` is not tracked). |
| `readBlob()` | Rejects with `MockDupinError('not-found', 'no such blob')` (blobs are not modeled). |

`client.host.stored()` returns a shallow copy of stored records oldest-first:

```ts
const client = createTestClient(extension, { storage: [{ title: 'Seed' }] })
await client.run('new_memo_submit', { title: 'Tea', body: '' })
expect(client.host.stored().map((r) => (r.data as { title: string }).title)).toEqual(['Seed', 'Tea'])
```

### `invalidations()`

Assert that an action invalidated the catalog:

```ts
expect(await client.run('terminate', { pid: 42, name: 'Foo' })).toEqual({
  type: 'toast',
  text: 'Sent TERM to 42',
})
expect(client.host.invalidations()).toBe(1)
```

## Testing individual features

### Commands

```ts
const client = createTestClient(extension)
expect((await client.search('translate Hello World -l fr'))[0]?.title).toBe('Bonjour le monde')
expect((await client.search('translate'))[0]?.title).toBe('translate <text>')
expect((await client.search('translate Hi -l english'))[0]?.title).toBe('language must be a two-letter code')
expect((await client.search('')).map((r) => r.title)).toEqual(['translate'])
expect(client.host.requests).toHaveLength(0) // verify incomplete/invalid input made no HTTP calls
```

### Forms

```ts
const form = await client.view(createMemo)
expect(form).toMatchObject({ type: 'form', submit: 'new_memo_submit' })
expect(await client.submit(createMemo, { title: 'Tea', body: 'x' })).toEqual({
  type: 'pop',
  toast: 'Saved',
})
expect(await client.submit(createMemo, { title: ' ', body: '' })).toEqual({
  type: 'fieldErrors',
  errors: { title: 'Required' },
})
```

### Middleware and plugins

```ts
const log: string[] = []
const trace = defineMiddleware(async (ctx, next) => {
  log.push(`>${ctx.kind}:${ctx.name}`)
  const out = await next()
  log.push('<')
  return out
})
const client = createTestClient(
  defineExtension({ name: 't', middleware: [trace], actions: [save], search: () => [] }),
)
await client.search('hi')
await client.action(save, { text: 'a' })
expect(log).toEqual(['>search:search', '<', '>action:save', '<'])
```

### Catalogs and preferences

- Call `await client.items()` and `await client.items('more', cursor)` to test catalog loading and pagination. Check `expect(client.adapter.search).toBeUndefined()` for catalog-only extensions.
- Pass `preferences` in `createTestClient` options to test preference parsing and out-of-range fallbacks.

## Type-level tests

Verify compile-time guarantees in `tests/types.test-d.ts` (checked by `tsc --noEmit` and skipped by `bun test`) using `// @ts-expect-error`:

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
```

Run type-level tests with `bun run typecheck`.

## Fixtures for `dupin ext test`

Fixtures test the **built bundle** (`dist/main.js`) inside Dupin's real QuickJS runtime, verifying manifest validation, consent rules, size limits, and QuickJS compatibility. `dupin ext test <dir>` replays every `fixtures/*.json` file in alphabetical order:

```sh
dupin-fw build                 # fixtures run dist/main.js without rebuilding
dupin ext test .
```

Pass `--update` to record actual outputs into `expect` blocks (always review the diff), or `--json` for machine-readable output.

### Fixture format

```json
{
  "fixture": 1,
  "description": "Translates with the preference language.",
  "environment": { "now": "2026-01-01T09:00:00Z", "timeZone": "UTC" },
  "preferences": { "lang": "ja" },
  "replies": {
    "http": [
      {
        "request": { "method": "GET", "url": "https://api.example.com/x" },
        "response": { "status": 200, "json": { "ok": true } }
      }
    ],
    "consent": { "http:https://api.example.com": "allow" }
  },
  "steps": [
    {
      "query": "translate Hello",
      "expect": { "rows": [{ "id": "#0", "title": "Hello" }], "selected": 0 }
    }
  ]
}
```

| Field | Description |
| --- | --- |
| `fixture` | Required format version (`1`). |
| `description` | Optional human-readable description. |
| `environment` | Optional clock/render settings (`now`, `seed`, `timeZone`, `locale`, `theme`, `window`). |
| `preferences` | Overrides over declared preference defaults. |
| `replies` | Mock host replies (`http`, `exec`, `storage`, `consent`, and other services). Unspecified services fail as `unavailable`. |
| `steps` | 1–64 steps (`query`, `select`, `activate`, `event`, `back`, `fill`, `submit`), each with an optional `expect`. |

### Consent fixtures

Test how your extension behaves before a scope is granted by setting `"pending"` or `"deny"` in `replies.consent`:

```json
{
  "fixture": 1,
  "description": "Until network access is allowed, translating leaves the prompt to Dupin.",
  "replies": { "consent": { "http:https://api.mymemory.translated.net": "pending" } },
  "steps": [{ "query": "translate Hello" }]
}
```

See `examples/*/fixtures` and `migrations/*/fixtures` for working examples covering HTTP, exec, storage, forms, consent, and catalog pagination.

## Contract tests

In this repository, `bun run test:contract` (`tests/contract/dupin-cli.test.ts`) builds every package in `examples/` and `migrations/`, runs `dupin-fw check`, and—when Dupin is installed—runs `dupin ext check` and `dupin ext test`. The Dupin binary path is read from `DUPIN_BIN` (default `/Applications/Dupin.app/Contents/MacOS/dupin`); if absent, only `dupin-fw check` runs so Linux CI stays green:

```sh
DUPIN_BIN=/path/to/dupin bun run test:contract
```

## Continuous integration

- **All platforms (Linux/macOS):** Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun test`, `bun run check`, and `git diff --exit-code dist` (to verify the committed bundle is up to date using the same Bun version).
- **macOS runners with Dupin:** Add `dupin ext check .`, `dupin ext test .`, and `dupin ext types . --check`.

## Gotchas

- **The mock host is more permissive than Dupin:** It does not enforce consent, manifest declarations, storage quotas, answer size limits, or timeouts. Always verify with `dupin ext test`.
- **Module state persists in `bun test`, not in Dupin:** A module-level cache that passes unit tests will reset on every call in Dupin.
- **QuickJS globals:** Bun provides `TextEncoder`, `console`, timers, and `Intl`, whereas Dupin's QuickJS runtime does not. `dupin ext check` and `dupin ext test` catch accidental usage.
- **Exact URL matching:** `options.http` keys must match the exact encoded URL your code passes to `sdk.http.fetch`.
- **Never import values from `'dupin'`:** Bun has no `'dupin'` package; access host services through `sdk`.

## See also

- [Actions](actions.md), [Commands](commands.md), and [Views and Forms](views-and-forms.md)
- [Manifest and Build](manifest-and-build.md)
- [CLI](cli.md)
- [Migration](migration.md)
