# Actions

An action is a named handler that Dupin invokes when the user selects a row action or submits a form. Because Dupin runs every call in a fresh JavaScript engine, a row cannot carry a closure—it carries only an action name and a small JSON payload. `defineAction` provides a type-safe builder (`.with(payload)`) for rows and runtime payload validation for the handler (`run`).

## Minimal example

```ts
import { action, defineAction, defineExtension, row, toast } from '@dupin/framework'

const copyLink = defineAction({
  name: 'copy_link',
  title: 'Copy image link',
  input: {
    text: { type: 'string', required: true },
    size: { type: 'number', default: 300 },
  },
  async run({ input, sdk }) {
    await sdk.clipboard.writeText(
      `https://example.com/qr?size=${input.size}&data=${encodeURIComponent(input.text)}`,
    )
    return toast('Link copied')
  },
})

export default defineExtension({
  name: 'qr',
  actions: [copyLink],
  search({ query }) {
    if (!query) return []
    return [
      row({
        title: `QR code for "${query}"`,
        actions: [copyLink.with({ text: query }), action.copy(query, 'Copy text')],
      }),
    ]
  },
})
```

`copyLink.with({ text: query })` returns `{ title: 'Copy image link', run: 'copy_link', data: { text: '...', size: 300 } }`. Registering `copyLink` in `defineExtension({ actions })` exposes `copy_link` in Dupin's `actions` export.

## Reference

### `defineAction` options (object input)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | required | Key in Dupin's `actions` export and `run` value in row actions. Must match `[A-Za-z0-9_$]{1,64}` and be unique per extension. |
| `title` | `string` | required | Default label for the row action (single line, up to 512 bytes). |
| `input` | `Schema` | `{}` | Payload field definitions. Omit for actions that take no payload. |
| `run` | `(args) => ActionEffect \| void \| Promise<...>` | required | Action handler. |

### `defineAction` options (scalar input)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name`, `title`, `run` | same as above | required | `run` receives the bare scalar value as `input`. |
| `scalar` | `FieldSpec` | required | Describes the entire `data` value as a single `{ type, required?, default? }` spec. |

### Handler arguments

`run` receives a single object:

| Member | Type | Description |
| --- | --- | --- |
| `input` | `InferInput<S>` (or scalar type) | Validated payload with defaults applied. |
| `ctx` | `ActionContext` | Dupin's frozen context: `query` and `state` of the page where the action was triggered (`''` and `null` otherwise), plus `preferences`. |
| `prefs` | `Preferences` | Raw `ctx.preferences` (not parsed through `definePreferences`). |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter`. |
| Plugin fields | — | Fields returned by plugins' `context()` (available at runtime; see [Middleware and Plugins](middleware-and-plugins.md)). |

Dupin enforces a 30-second timeout on action handlers. Unlike `search`, action handlers may perform writes, send mutating HTTP requests, and run programs.

### Field types

An object schema maps field names to `FieldSpec` objects:

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | `'string' \| 'number' \| 'boolean'` | required | JSON type of the field. Numbers must be finite. |
| `required` | `boolean` | `false` | Caller must supply a value unless `default` is set. |
| `default` | matches `type` | none | Fallback value used when the field is omitted or `null`. |

Arrays, nested objects, enums, and nullable types are not supported by the schema. For richer data, pass a lookup ID or a JSON-encoded string, keeping the serialized payload under 4 KiB.

### `InferInput` versus `InferPayload`

A schema produces two types that differ for fields with a `default`:

| Field spec | `InferInput` (inside `run`) | `InferPayload` (argument to `.with()`) |
| --- | --- | --- |
| `{ type: 'string', required: true }` | `string` | `string` (required) |
| `{ type: 'string' }` | `string \| undefined` | `string` (optional) |
| `{ type: 'number', default: 300 }` | `number` | `number` (optional) |
| `{ type: 'string', required: true, default: 'x' }` | `string` | `string` (optional) |

```ts
const save = defineAction({
  name: 'save',
  title: 'Save memo',
  input: {
    text: { type: 'string', required: true },
    pinned: { type: 'boolean', default: false },
  },
  run: ({ input }) => toast(`saved ${input.text} ${input.pinned}`), // input.pinned is boolean
})

save.with({ text: 'hi' })       // valid: pinned defaults to false
// save.with({ pinned: true })  // type error: text is required
```

Both `InferInput` and `InferPayload` are exported from `@dupin/framework`.

### `.with(payload, extra?)`

Builds a serializable Dupin row action:

```ts
save.with({ text: 'hi' }, { title: 'Pin it', confirm: 'Save this memo?', alternate: true })
// { title: 'Pin it', run: 'save', data: { text: 'hi', pinned: false }, confirm: 'Save this memo?', alternate: true }
```

| `extra` key | Type | Meaning in Dupin |
| --- | --- | --- |
| `title` | `string` | Overrides the action's default `title` for this row. |
| `confirm` | `string` | Prompts the user with a single-line confirmation dialog (the action title is the confirm button; Cancel is selected by default). |
| `alternate` | `boolean` | Makes ⌘Enter trigger this action. At most one action per row can be `alternate`. |

Behavior:

- `payload` is validated and normalized immediately using the same rules as `run`, so defaults are already applied in `data`. An invalid payload throws right where the row is constructed.
- When the schema has no fields, `data` is omitted from the row action (Dupin passes `null` to the handler).
- For a scalar action, `.with(value)` accepts the bare value and puts it directly in `data`.
- Only `title`, `confirm`, and `alternate` are copied from `extra` into the resulting row action; `undefined` values are omitted.

## Scalar actions

Use `scalar` when `data` is a single primitive value rather than an object:

```ts
const arrange = defineAction({
  name: 'arrange',
  title: 'Arrange',
  scalar: { type: 'string', required: true },
  run: ({ input }) => toast(`arranged ${input}`), // input: string
})

arrange.with('left-half')
// { title: 'Arrange', run: 'arrange', data: 'left-half' }
```

Internally, scalar values are validated as a single-field schema named `value`, so validation errors read `"value" is required for "arrange"` and `"value" of "arrange" must be string`. Size is checked on the JSON representation of the value.

## Name rules and registration

Action names must match `[A-Za-z0-9_$]{1,64}`. The name is the identity: it is the key Dupin looks up when a row action is chosen. Invalid names throw `FrameworkError('INVALID_ARGUMENT')` from `defineAction` at module load time.

`createAdapter` registers actions from three sources into a single table:

1. `defineExtension({ actions })`
2. Actions added by plugins via `app.addAction(...)`
3. Each form's submit action, named `<form name>_submit`

Registering two actions with the same name (or registering the same action twice) throws `FrameworkError('DUPLICATE_ACTION', 'action "<name>" is registered twice')` when `createAdapter` runs. Views and forms share a separate namespace that throws the same error code (`view "<name>" is registered twice`).

Any key present in `native.actions` overrides the generated entry silently.

## Validation at run time

Because `data` crosses a serialization boundary through Dupin, the adapter validates it again before calling `run`:

| Condition | Error code | Message |
| --- | --- | --- |
| `data` is not a plain object (array, string, number, boolean) | `INVALID_PAYLOAD` | `payload of "save" must be an object` |
| `data` is `null` or `undefined` | — (treated as `{}`) | Missing required fields fail as below |
| Key not in schema | `INVALID_PAYLOAD` | `unknown field "x" in payload of "save"` |
| Required field missing (or `null`) with no default | `MISSING_ARGUMENT` | `"text" is required for "save"` |
| Wrong JSON type or non-finite number | `INVALID_PAYLOAD` | `"text" of "save" must be string` |
| `JSON.stringify(data)` exceeds 4,096 UTF-8 bytes | `INVALID_PAYLOAD` | `payload of "save" exceeds 4096 bytes` (checked in `.with()`) |

Both `undefined` and `null` count as absent, so defaults apply to either. Unknown keys are rejected rather than stripped, catching schema drift after upgrades.

### How errors surface

- **Thrown from `.with()`** (while building rows in `search` or a view): caught as a `FrameworkError` and rendered as an error row.
- **Thrown while `run` executes** (validation error or a `FrameworkError` you throw): returned as `{ type: 'toast', text }` without the `[CODE]` prefix, clipped to 500 UTF-8 bytes.
- **Any other exception** (`DupinError`, `TypeError`, etc.): propagates uncaught to Dupin.

Throw a `FrameworkError` when you want to display a short message to the user:

```ts
run: async ({ input }) => {
  if (input.text.trim() === '') {
    throw new FrameworkError('INVALID_ARGUMENT', 'Nothing to save')
  }
  return toast('Saved')
}
```

## Return values: effects and helpers

A handler returns an `ActionEffect` or `void`. Returning nothing tells Dupin to take no further UI action. Three helper functions cover the most common effects:

| Helper | Returns | Behavior |
| --- | --- | --- |
| `toast(text)` | `{ type: 'toast', text }` | Shows a single-line message (up to 512 bytes). |
| `hide()` | `{ type: 'hide' }` | Hides the Dupin panel. |
| `pop(toastText?)` | `{ type: 'pop' }` or `{ type: 'pop', toast }` | Closes the current page, optionally showing a toast. |

All other effects are plain Dupin `ActionEffect` objects:

| Effect | Shape | Behavior |
| --- | --- | --- |
| `toast` | `{ type: 'toast', text }` | Shows a single-line message. |
| `hide` | `{ type: 'hide' }` | Hides the panel. |
| `paste` | `{ type: 'paste' }` | Hides the panel and pastes clipboard content into the frontmost app (requires Accessibility and `clipboard: ['paste']`). |
| `push` | `{ type: 'push', view, title?, state?, toast? }` | Opens a view on a new page. Prefer `myView.effect(input)`. |
| `pop` | `{ type: 'pop', toast? }` | Closes the current page. |
| `refresh` | `{ type: 'refresh', toast? }` | Re-runs the current view or search. |
| `replaceState` | `{ type: 'replaceState', state, toast? }` | Replaces the current page's state (up to 16 KiB JSON) and re-renders the view. |
| `fieldErrors` | `{ type: 'fieldErrors', errors: Record<string, string> }` | Displays per-field validation errors on a form (single line, up to 256 bytes each). |
| `enter` | `{ type: 'enter', command, query? }` | Switches to another command (by alias or package name) with an optional pre-filled `query`. |

Effects that move or change a page (`push`, `pop`, `refresh`, `replaceState`) also accept a `toast`. An effect lands only while the page where the action was triggered is still on screen; if the user has navigated away, Dupin drops the effect.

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
```

To open a view or form from an action handler, use its `.effect()` method so the state is validated:

```ts
return detail.effect({ id: input.id }, { toast: 'Created' })
```

See [Views and Forms](views-and-forms.md) for details on `push`, `effect`, and form submissions.

## Action rows: `action.copy`, `paste`, `open`, `reveal`

Not every row action needs a custom handler. Dupin executes these built-in actions directly without invoking your extension:

| Helper | Result | Default title | Notes |
| --- | --- | --- | --- |
| `action.copy(text, title?)` | `{ title, copy: text }` | `Copy` | 1 byte to 64 KiB of text. |
| `action.paste(text, title?)` | `{ title, paste: text }` | `Paste` | Requires `clipboard: ['paste']`; otherwise falls back to copying. |
| `action.open(url, title?)` | `{ title, open: url }` | `Open` | Opens the URL. |
| `action.reveal(path, title?)` | `{ title, reveal: path }` | `Reveal in Finder` | Absolute path; selects the file in Finder without opening it. |

A row can have at most 8 actions, including the implicit actions Dupin adds for `url` and `text`. `row()` throws a `RangeError` if `actions.length > 8`. Pressing Enter runs the first action (`url`, then `text`, then `actions` in order).

## Testing an action

`createTestClient` runs the real adapter against a mock host and JSON round-trips payloads just like Dupin:

```ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension, { save } from '../src/extension.ts'

test('save validates and runs', async () => {
  const client = createTestClient(extension)

  // Typed: validates via .with(), then runs the handler
  await client.action(save, { text: 'hi' })

  // Raw: skips .with() to test runtime validation and page context
  expect(await client.run('save', { text: 1 })).toMatchObject({
    type: 'toast',
    text: expect.stringContaining('must be string'),
  })
  expect(await client.run('save', null, { query: 'q', state: { id: 1 } })).toMatchObject({
    type: 'toast',
  })
})
```

`client.action(def, payload)` calls `def.with(payload)` and runs the resulting `data`; `client.run(name, data, { query?, state? })` skips `.with()`, which is how you test the run-time validation. Unlisted host services fail as `unavailable`; give the client `http`, `exec` or `storage` options as needed (see [Testing](testing.md)). Type-level behavior is checked with `// @ts-expect-error` under `bun run typecheck`.

## Dupin runtime constraints that matter

The general table is in [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance). Those that bite actions:

- **New engine per call:** nothing from `search` is available in `run`. Put an ID in `data` and reload (for example from `sdk.storage`).
- **Payload size:** `data` is at most 4 KiB of JSON, nested at most 16 deep. The framework enforces the size (4096 UTF-8 bytes) in `.with()` and fails with `INVALID_PAYLOAD`; it does not check nesting, which a flat schema cannot exceed.
- **One line:** titles and `confirm` are single lines; row titles are 512 bytes.
- **Missing globals:** no `TextEncoder`, timers, `console` or `Intl` inside handlers. A handler may use `await` freely, but cannot wait on a timer.
- **Timeout:** a handler runs for at most 30 seconds.

## Gotchas

- **Unregistered actions:** forgetting to add an action to `defineExtension({ actions })` still lets `.with()` build a row, but Dupin calls a name that does not exist. Testing with `client.action(...)` catches this.
- **Copies:** the `data` you read is a copy. Mutating `input` does nothing for the next call.
- **Raw `prefs`:** `prefs` in `run` is the raw preference object. Use `extension.preferences.parse(prefs)` for typed values.
- **Strict fields:** `.with()` rejects unknown fields too, so passing extra properties from a bigger object fails; pick the fields.
- **Form submit names:** `defineForm({ name: 'edit' })` already registers `edit_submit`; do not reuse that name for an action.
- **Booleans:** a boolean field only accepts real booleans; `'true'` fails validation.
- **Empty schemas:** an action with no `input` carries no `data` at all; its handler's `input` is `{}`.

## See also

- [Concepts](concepts.md)
- [Views and Forms](views-and-forms.md)
- [Commands](commands.md)
- [Middleware and Plugins](middleware-and-plugins.md)
- [Testing](testing.md)
- [API Reference](api.md)
