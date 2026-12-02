# Actions

An action is a named handler that Dupin runs when the user chooses a row action or submits a form. Because every Dupin
call runs in a fresh engine, an action is never a closure: a row carries only the action's *name* and a small JSON
*payload*, and Dupin calls the handler back by name later. `defineAction` gives you a typed way to build that row action
(`.with(payload)`) and a validated handler on the other side (`run`).

## Minimal example

```ts
import { action, defineAction, defineExtension, row, toast } from '@dupin/framework'

const copyLink = defineAction({
  name: 'copy_link',
  title: 'Copy image link',
  input: { text: { type: 'string', required: true }, size: { type: 'number', default: 300 } },
  async run({ input, sdk }) {
    await sdk.clipboard.writeText(`https://example.com/qr?size=${input.size}&data=${encodeURIComponent(input.text)}`)
    return toast('Link copied')
  },
})

export default defineExtension({
  name: 'qr',
  actions: [copyLink],                       // register the handler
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

`copyLink.with({ text: query })` produces `{ title: 'Copy image link', run: 'copy_link', data: { text: '...', size: 300 } }`.
Registering the definition in `actions` is what makes Dupin able to call `copy_link` back.

## Reference

### `defineAction` options (object input)

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | The key in Dupin's `actions` export and the `run` value of the row action. Must match `[A-Za-z0-9_$]{1,64}`. Unique per extension |
| `title` | `string` | required | The default label of the row action (one line, up to 512 bytes) |
| `input` | `Schema` | `{}` | The payload fields. Omit for an action that needs no data |
| `run` | `(args) => ActionEffect \| void \| Promise<...>` | required | The handler |

### `defineAction` options (scalar input)

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name`, `title`, `run` | as above | required | `run` receives the bare value as `input` |
| `scalar` | `FieldSpec` | required | Describes the whole `data` value; it is a single `{ type, required?, default? }` |

### Handler arguments

`run` receives one object:

| Member | Type | Meaning |
| --- | --- | --- |
| `input` | `InferInput<S>` (or the scalar's type) | Validated payload, defaults applied |
| `ctx` | `ActionContext` | Dupin's frozen context: `query` and `state` of the page the action was chosen on (`''` and `null` elsewhere), and `preferences` |
| `prefs` | `Preferences` | The raw `ctx.preferences`; not parsed through `definePreferences` |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter` |
| plugin fields | | Anything returned by plugins' `context()` (not reflected in the type; see [Middleware and plugins](middleware-and-plugins.md)) |

Dupin stops an action handler after 30 seconds. Unlike `search`, an action may write, send and run programs.

### Field types

A schema is a record of field name to `FieldSpec`:

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `type` | `'string' \| 'number' \| 'boolean'` | required | The JSON type of the field. Numbers must be finite |
| `required` | `boolean` | `false` | The caller must supply a value (unless there is a `default`) |
| `default` | matches `type` | none | Used when the payload omits the field (or sends `null`) |

There are no arrays, objects, enums or nullable types. Encode richer data as a string (for example an id you look up
again, or a JSON string you parse yourself) and keep the total under 4 KiB.

### `InferInput` versus `InferPayload`

The same schema yields two types, which differ only for fields with a default:

| Field spec | In `input` (handler) | In `.with(payload)` (caller) |
| --- | --- | --- |
| `{ type: 'string', required: true }` | `string` | `string`, mandatory |
| `{ type: 'string' }` | `string \| undefined` | optional |
| `{ type: 'number', default: 300 }` | `number`, always present | optional |
| `{ type: 'string', required: true, default: 'x' }` | `string`, always present | optional |

```ts
const save = defineAction({
  name: 'save',
  title: 'Save memo',
  input: { text: { type: 'string', required: true }, pinned: { type: 'boolean', default: false } },
  run: ({ input }) => toast(`saved ${input.text} ${input.pinned}`),   // pinned: boolean
})

save.with({ text: 'hi' })               // ok, pinned defaults to false
// save.with({ pinned: true })          // type error: text is required
```

Both helper types are exported (`InferInput`, `InferPayload`) for when you write wrappers.

### `.with(payload, extra?)`

Builds the serializable row action:

```ts
save.with({ text: 'hi' }, { title: 'Pin it', confirm: 'Save this memo?', alternate: true })
// { title: 'Pin it', run: 'save', data: { text: 'hi', pinned: false }, confirm: 'Save this memo?', alternate: true }
```

| `extra` key | Type | Meaning in Dupin |
| --- | --- | --- |
| `title` | `string` | Overrides the action's `title` for this row |
| `confirm` | `string` | Dupin asks first (one line); the action title is the button and Cancel is selected |
| `alternate` | `boolean` | Command-Enter chooses this action. At most one action per item |

Behaviour:

- `payload` is validated and normalised by the same rules the handler uses, so `data` already contains defaults. A bad
  payload throws immediately, inside the code that builds the row.
- When the schema has no fields, `data` is **omitted** from the row action (Dupin passes `null` to the handler).
- For a scalar action `.with(value)` takes the bare value and sends it as `data`.
- The extras are spread into the result as given. Do not pass keys other than the three above.

## Scalar actions

Use `scalar` when the whole `data` is a single value, not an object. The handler's `input` is that value.

```ts
const arrange = defineAction({
  name: 'arrange',
  title: 'Arrange',
  scalar: { type: 'string', required: true },
  run: ({ input }) => toast(`arranged ${input}`),     // input: string
})

arrange.with('left-half')
// { title: 'Arrange', run: 'arrange', data: 'left-half' }
```

Internally the value is checked as a one-field schema, so the errors read `"value" is required for "arrange"` and
`"value" of "arrange" must be string`. `required` and `default` work as for fields. Size is checked on the JSON of the value.

## Name rules and registration

Names must match `[A-Za-z0-9_$]{1,64}`; anything else throws `FrameworkError('INVALID_ARGUMENT')` from `defineAction`
itself. The name is the identity: it is the key Dupin looks up when a row action is chosen.

`createAdapter` collects handlers from three places into one table:

1. `defineExtension({ actions })`
2. actions added by plugins through `app.addAction(...)`
3. each form's submit action, named `<form name>_submit`

If two registrations share a name, `createAdapter` throws `DUPLICATE_ACTION` (`action "save" is registered twice`).
Registering the same definition twice triggers it too. Views and forms share a separate namespace with the same code:
`view "x" is registered twice`.

A name present in `native.actions` is merged over the generated table and wins, silently.

## Validation at run time

Dupin hands the handler whatever JSON the row carried, so the adapter validates again before `run` is called.

| Situation | Error code | Message |
| --- | --- | --- |
| `data` is not an object (array, string, number, boolean) | `INVALID_PAYLOAD` | `payload of "save" must be an object` |
| `data` is `null` or absent | none (treated as `{}`) | required fields then fail as below |
| A key not in the schema | `INVALID_PAYLOAD` | `unknown field "x" in payload of "save"` |
| A required field missing (or `null`) and no default | `MISSING_ARGUMENT` | `"text" is required for "save"` |
| Wrong JSON type, or non-finite number | `INVALID_PAYLOAD` | `"text" of "save" must be string` |
| `JSON.stringify(data)` over 4096 bytes (UTF-8) | `INVALID_PAYLOAD` | `payload of "save" exceeds 4096 bytes` (raised by `.with()`) |

`undefined` and `null` both count as "absent", so a default applies to either. Extra unknown keys are rejected rather
than ignored, which catches renamed fields after an upgrade.

### How errors surface

- Thrown from **`.with()`** (while building rows in `search` or a view): a `FrameworkError`, so it becomes an error row
  with the message as title.
- Thrown while the action **runs** (validation, or a `FrameworkError` you throw in `run`): the adapter returns
  `{ type: 'toast', text }` where `text` is the message without its `[CODE]` prefix, clipped to 500 UTF-8 bytes.
- Any **other exception** (a `DupinError` from `sdk.http`, a `TypeError`) is not caught and reaches Dupin as an error.

Throw a `FrameworkError` yourself when the user should simply see a sentence:

```ts
run: async ({ input }) => {
  if (input.text.trim() === '') throw new FrameworkError('INVALID_ARGUMENT', 'Nothing to save')
  return toast('Saved')
}
```

## Return values: effects and helpers

A handler returns an `ActionEffect`, or nothing. With no effect Dupin does nothing further. Three helpers cover most
needs:

| Helper | Returns | Meaning |
| --- | --- | --- |
| `toast(text)` | `{ type: 'toast', text }` | Show one line (up to 512 bytes) |
| `hide()` | `{ type: 'hide' }` | Hide the panel, as copying does |
| `pop(toastText?)` | `{ type: 'pop' }` or `{ type: 'pop', toast }` | Close the page the action was chosen on, optionally with a toast |

Every other effect is a plain object. All are Dupin's `ActionEffect` types:

| Effect | Shape | Meaning |
| --- | --- | --- |
| toast | `{ type: 'toast', text }` | Show a line |
| hide | `{ type: 'hide' }` | Hide the panel |
| paste | `{ type: 'paste' }` | Hide and paste what the action put on the clipboard into the app in front (needs Accessibility, and the `clipboard: ['paste']` scope) |
| push | `{ type: 'push', view, title?, state?, toast? }` | Open a view on a new page above the current one. Prefer `myView.effect(input)` |
| pop | `{ type: 'pop', toast? }` | Close the current page |
| refresh | `{ type: 'refresh', toast? }` | Ask the page's view (or the search) again |
| replaceState | `{ type: 'replaceState', state, toast? }` | Give the page new state (up to 16 KiB JSON); this asks its view again |
| fieldErrors | `{ type: 'fieldErrors', errors: Record<string, string> }` | From a form submit: show a problem per field (one line, up to 256 bytes each) |
| enter | `{ type: 'enter', command, query? }` | Switch to another command, by alias or package name, with `query` typed after its keyword |

Effects that move or change a page accept a `toast`. An effect lands **only while the page it was chosen on is still on
screen**; if the user navigated away, it is dropped.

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

Opening a view or form from an action uses the definition's `effect` method, which validates the state for you:

```ts
return detail.effect({ id: input.id }, { toast: 'Created' })   // a push effect
```

See [Views and forms](views-and-forms.md) for `push`, `effect` and form submit handlers.

## Action rows: `action.copy`, `paste`, `open`, `reveal`

Not every row action needs a handler. Dupin runs these itself, without calling your extension:

| Helper | Result | Default title | Notes |
| --- | --- | --- | --- |
| `action.copy(text, title?)` | `{ title, copy: text }` | `Copy` | 1 byte to 64 KiB of text |
| `action.paste(text, title?)` | `{ title, paste: text }` | `Paste` | Needs the `clipboard: ['paste']` scope, otherwise it copies |
| `action.open(url, title?)` | `{ title, open: url }` | `Open` | Opens the URL |
| `action.reveal(path, title?)` | `{ title, reveal: path }` | `Reveal in Finder` | Absolute path; shows it in Finder, opens nothing |

A row has at most eight actions, counting the ones Dupin adds for `url` and `text`; `row()` throws a `RangeError` above
eight. Enter runs the first action (`url`, then `text`, then `actions` in order).

## Testing an action

`createTestClient` runs the real adapter against a mock host and JSON round-trips the payload, exactly as Dupin does.

```ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension, { save } from '../src/extension.ts'   // `save` is exported from your extension module

test('save validates and runs', async () => {
  const client = createTestClient(extension)
  // typed: payload is checked against the schema, then sent as data
  await client.action(save, { text: 'hi' })
  // raw: send arbitrary data to a name, with an optional page context
  expect(await client.run('save', { text: 1 })).toMatchObject({ type: 'toast', text: expect.stringContaining('must be string') })
  expect(await client.run('save', null, { query: 'q', state: { id: 1 } })).toMatchObject({ type: 'toast' })
})
```

`client.action(def, payload)` calls `def.with(payload)` and runs the resulting `data`; `client.run(name, data, { query?, state? })`
skips `.with()`, which is how you test the run-time validation. Unlisted host services fail as `unavailable`; give the client
`http`, `exec` or `storage` options as needed ([Testing](testing.md)). Type-level behaviour is checked with
`// @ts-expect-error` under `bun run typecheck`.

## Dupin runtime constraints that matter

- A new engine per call: nothing from `search` is available in `run`. Put an id in `data` and reload.
- `data` is at most 4 KiB of JSON, nested at most 16 deep. The framework enforces the size (4096 bytes of UTF-8) in `.with()`
  and fails with `INVALID_PAYLOAD`; it does not check nesting, which a flat schema cannot exceed.
- Titles and `confirm` are one line; row titles are 512 bytes.
- No `TextEncoder`, timers, `console` or `Intl` inside handlers. A handler may use `await` freely, but cannot wait on a timer.
- A handler runs for at most 30 seconds.

## Gotchas

- Forgetting to list an action in `defineExtension({ actions })`: `.with()` still builds the row, but Dupin calls a name
  that does not exist. Test with `client.action(...)`.
- The `data` you read is a copy. Mutating `input` does nothing for the next call.
- `prefs` in an action is the raw preference object. Use `extension.preferences.parse(prefs)` for typed values.
- `with()` rejects unknown fields too, so passing extra properties from a bigger object fails; pick the fields.
- Do not reuse an action name for a form's submit: `defineForm({ name: 'edit' })` already registers `edit_submit`.
- A boolean field only accepts real booleans; `'true'` fails validation.
- An action with no `input` carries no `data` at all; its handler's `input` is `{}`.

## See also

- [Concepts](concepts.md) for why actions are names plus data
- [Views and forms](views-and-forms.md) for `push`, `effect`, `fieldErrors`
- [Commands](commands.md) for producing rows from typed arguments
- [Middleware and plugins](middleware-and-plugins.md) for `addAction` and wrapping handlers
- [Testing](testing.md)
- [API reference](api.md)
