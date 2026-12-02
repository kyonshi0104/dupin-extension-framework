# Views and Forms

A **view** is a page Dupin pushes above the result list when the user chooses a row action. A view can render a list, a detail pane, or a form. `defineView` defines a page with typed, validated state. `defineForm` handles the common form case by registering both the form view and its submit action, with built-in field validation and typed form values.

## Minimal example

A list row opens a detail view, and another row opens a form (condensed from `examples/memo`):

```ts
import { defineAction, defineExtension, defineForm, defineView, pop, row } from '@dupin/framework'

const create = defineForm({
  name: 'new_memo',
  title: 'New memo',
  fields: {
    title: { type: 'text', title: 'Title', required: true },
    body: { type: 'textarea', title: 'Body' },
  },
  async submit({ values, sdk }) {
    await sdk.storage.put({ title: values.title, body: values.body })
    return pop('Saved')
  },
})

const show = defineView({
  name: 'show',
  input: { id: { type: 'string', required: true } },
  async render({ input, sdk }) {
    const record = await sdk.storage.get(input.id)
    if (!record) return [row({ title: 'This memo no longer exists' })]
    const memo = record.data as unknown as { title: string; body: string }
    return { type: 'detail', title: memo.title, markdown: memo.body }
  },
})

const remove = defineAction({
  name: 'remove',
  title: 'Delete',
  input: { id: { type: 'string', required: true } },
  async run({ input, sdk }) {
    await sdk.storage.delete(input.id)
    return { type: 'refresh', toast: 'Deleted' }
  },
})

export default defineExtension({
  name: 'memo',
  forms: [create],
  views: [show],
  actions: [remove],
  async search({ sdk }) {
    const { records } = await sdk.storage.list({ limit: 50 })
    return [
      row({ title: 'New memo', actions: [create.push({})] }),
      ...records.map((r) =>
        row({
          title: (r.data as { title: string }).title,
          actions: [
            show.push({ id: r.id }, { title: 'Open' }),
            remove.with({ id: r.id }, { confirm: 'Delete this memo?' }),
          ],
        }),
      ),
    ]
  },
})
```

Register views in `views: [...]` and forms in `forms: [...]` on `defineExtension`. In your entry module you must export the generated `views` and `actions` (the `dupin-fw build` entry for `src/extension.ts` does this for you); `validateManifest` reports a `missing-export` error otherwise.

## How pages work in Dupin

- A row action `{ title, push: { view, state } }` opens `views[view]` on a new page. Build these with `.push()`.
- Dupin stores `state` (at most 16 KiB JSON, nested at most 16 levels deep) with the page and passes it back as `ctx.state` to the view and to actions triggered from that page.
- Up to **8 pages** can be open at once. Pressing Esc closes the top page.
- Like `search`, a view runs again whenever the page's query (the text typed on the page) or state changes. It may only read, and write its own `storage`, and it is stopped after **2 seconds**.
- Each call starts with a fresh JavaScript engine, so module variables do not persist. Keep what a page needs in its state.
- Action handlers (including form submits) can write, send requests, and run programs. They are stopped after **30 seconds**.

The framework validates the serialized byte size of page state (16,384 UTF-8 bytes), but does not track open page count or nesting depth.

## `defineView`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | required | Key in Dupin's `views` export. Must match `/^[A-Za-z0-9_$]{1,64}$/` (throws `FrameworkError('INVALID_ARGUMENT')` at module load otherwise). |
| `input` | `Schema` | `{}` | Page state schema (`string`, `number`, or `boolean` fields with optional `required` and `default`). |
| `render` | `(args) => View \| Promise<View>` | required | Renders the page. |

`render` receives:

| Field | Type | Description |
| --- | --- | --- |
| `input` | `InferInput<S>` | Validated page state with defaults applied. |
| `ctx` | `ViewContext` | `{ query, state, preferences }`. `query` is the text typed on the page; `state` is the raw state (`null` if none). |
| `prefs` | `Preferences` | Raw preferences (`ctx.preferences`). Call `preferences.parse(prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter`. |
| Plugin fields | — | Fields returned by plugins' `context()` (available at runtime). |

### State validation

Page state is validated against `input` on every render:

| Condition | Error code |
| --- | --- |
| State is not a plain object (or is an array) | `INVALID_PAYLOAD` |
| Unknown key not declared in `input` | `INVALID_PAYLOAD` (`unknown field "x" in payload of "<name>"`) |
| Required field missing (or `null`) with no default | `MISSING_ARGUMENT` |
| Wrong type or non-finite number | `INVALID_PAYLOAD` |

`null` or `undefined` state is treated as `{}` and filled with defaults.

::: warning `replaceState` and view schemas
When an action returns `{ type: 'replaceState', state }`, Dupin re-renders the view with the new state and the framework validates it against `input` again. Passing unknown keys or missing required fields causes the view to render an error row.
:::

### What a view can return

`render` returns a Dupin `View`:

| Kind | Shape | Notes |
| --- | --- | --- |
| Rows | `Item[]` | Shorthand for a list view. |
| List | `{ items: Item[], emptyText? }` or `{ sections: Section[], emptyText? }` | Optional `type: 'list'`. `emptyText` is a single line (up to 256 bytes) shown when empty. Up to 50 items and 256 KiB total text. |
| Detail | `{ type: 'detail', title, markdown?, metadata?, image?, actions? }` | Full-page detail view (see limits below). |
| Form | `{ type: 'form', title, fields, submit, submitTitle? }` | Usually built with `defineForm`; see [Writing a form by hand](#writing-a-form-by-hand). |

Detail view limits:

| Field | Limit |
| --- | --- |
| `title` | Single line, up to 512 bytes. |
| `markdown` | Up to 32 KiB (headings, paragraphs, emphasis, lists, inline/fenced code, HTTP(S) links). |
| `metadata` | Up to 12 `{ label, text }` entries (`label` up to 64 bytes, `text` up to 512 bytes, single line). Shown above Markdown. |
| `image` | Stored blob handle, displayed above metadata. |
| `actions` | Up to 8 actions, triggered by Enter and ⌘K. |

Example from `migrations/notes`:

```ts
return {
  type: 'detail',
  title: note.title,
  markdown: note.body,
  metadata: [
    { label: 'Created', text: createdAt.slice(0, 10) },
    { label: 'Pinned', text: note.pinned ? 'Yes' : 'No' },
  ],
  actions: [
    edit.push({ id }, { title: 'Edit' }),
    ...(note.body ? [action.copy(note.body, 'Copy Text')] : []),
    remove.with({ id }, { confirm: 'Delete this note?' }),
  ],
}
```

### Opening a view

Each `ViewDef` provides three builders that validate `input` and enforce the 16 KiB state limit immediately:

| Method | Returns | Used in |
| --- | --- | --- |
| `view.push(input, extra?)` | `{ title, push: { view, state }, alternate? }` | A row's `actions` array |
| `view.open(input, extra?)` | Alias for `push` | A row's `actions` array |
| `view.effect(input, extra?)` | `{ type: 'push', view, state, title?, toast? }` | Return value of an action handler |

`extra` options:

| Method | Option | Default | Description |
| --- | --- | --- | --- |
| `push` / `open` | `title` | `Open <name>` | Row action label and title of the opened page. |
| `push` / `open` | `alternate` | `false` | Makes ⌘Enter trigger this action (at most one per row). |
| `effect` | `title` | Extension title | Title of the opened page. |
| `effect` | `toast` | none | Single-line toast shown after opening the page. |

The `input` parameter uses `InferPayload<S>`, so only required fields without a default must be passed:

```ts
const detail = defineView({
  name: 'detail',
  input: { id: { type: 'string', required: true } },
  render: ({ input }) => ({ type: 'detail', title: input.id, markdown: `# ${input.id}` }),
})

detail.push({ id: '1' })
// { title: 'Open detail', push: { view: 'detail', state: { id: '1' } } }

// detail.push({}) // type error: id is required
```

Missing a required field is a compile error (see `tests/types/api.test-d.ts`).

Opening a view from an action handler:

```ts
async run({ input, sdk }) {
  const saved = await sdk.storage.put({ text: input.text })
  return detail.effect({ id: saved.id }, { toast: 'Saved' })
}
```

## `defineForm`

`defineForm` registers a view named `name` and a submit action named `<name>_submit`. You do not need to define or register the submit action separately.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | required | View name (`[A-Za-z0-9_$]{1,64}`). Because `<name>_submit` must also fit within 64 characters, `name` can be at most 57 characters. |
| `title` | `string` | required | Page title (single line, up to 512 bytes). |
| `submitTitle` | `string` | `'Submit'` (Dupin default) | Submit button label (up to 128 bytes). |
| `input` | `Schema` | `{}` | Page state schema passed to `defaults` and `submit` as `input`. |
| `fields` | `Record<string, FormFieldSpec>` | required | 1 to 16 fields. Object keys become field IDs and determine display order. |
| `defaults` | `({ input, ctx, sdk }) => Partial<values>` | none | Computes initial field values on render. May be async. |
| `submit` | `(args) => ActionResult` | required | Runs with validated `values`. May be async. |

Field IDs must match `/^[A-Za-z0-9_-]{1,64}$/`. Invalid field counts, invalid field IDs, or an invalid `<name>_submit` name throw `FrameworkError('INVALID_ARGUMENT')` at module load time.

### Field types

| `type` | Options | `values` type | Dupin behavior |
| --- | --- | --- | --- |
| `text` | `title`, `required?`, `default?: string`, `placeholder?` | `string` | Single line, up to 1 KiB. |
| `textarea` | `title`, `required?`, `default?: string`, `placeholder?` | `string` | Multi-line, up to 16 KiB. |
| `checkbox` | `title`, `default?: boolean` | `boolean` | Boolean toggle. |
| `select` | `title`, `options: { value, title }[]`, `default?: string` | Union of option `value` literals | 1 to 32 options with distinct values; defaults to the first option if omitted. |

Dupin limits field titles and select option values/titles to 128 bytes (single line); the framework does not check these limits.

### Submit arguments

| Field | Description |
| --- | --- |
| `values` | Validated form values, typed from `fields`. |
| `input` | Page state validated against `input`. |
| `ctx` | Page context `{ query, state, preferences }`. |
| `prefs` | Raw preferences. |
| `sdk` | The host module. |

`submit` returns an `ActionEffect` or `void`, such as `pop('Saved')`, `toast(...)`, `{ type: 'refresh' }`, `view.effect(...)`, or `{ type: 'fieldErrors', errors }`.

### Automatic validation

Before calling `submit`, `<name>_submit` validates every field:

| Field | Validation rule | `fieldErrors` message |
| --- | --- | --- |
| `checkbox` | Any value other than `true` becomes `false` (never fails). | — |
| `text`, `textarea`, `select` | Must be a `string`. | `Invalid value` |
| `select` | Must match one of the declared option values. | `Choose one of the options` |
| `text` / `textarea` (`required: true`) | `value.trim()` must be non-empty. | `Required` |

If any field fails, `submit` is not called and Dupin displays the returned `{ type: 'fieldErrors', errors }` next to each field. Note that required text fields are trimmed for the emptiness check, but the untrimmed string is passed to `submit`. The messages are fixed English strings; for different or cross-field messages, return `{ type: 'fieldErrors', errors }` from `submit` (each message is a single line, up to 256 bytes). A non-required text value is passed through as typed, including an empty string.

### Typed values

`values` is inferred directly from `fields`, including literal union types for `select`:

```ts
const edit = defineForm({
  name: 'edit',
  title: 'Edit',
  fields: {
    title: { type: 'text', title: 'Title', required: true },
    kind: {
      type: 'select',
      title: 'Kind',
      options: [
        { value: 'a', title: 'A' },
        { value: 'b', title: 'B' },
      ],
    },
    pin: { type: 'checkbox', title: 'Pin' },
  },
  submit: ({ values }) => {
    const kind: 'a' | 'b' = values.kind // values: { title: string; kind: 'a' | 'b'; pin: boolean }
    return toast(`${values.title}:${kind}:${values.pin}`)
  },
})
```

Note that `required` affects runtime validation only; text fields are always typed as `string`.

### Initial values with `defaults`

`defaults` runs when the form renders. A value you return overrides the field's `default`, and returning `undefined` for a field keeps its own default. Use it to edit an existing record, with the ID carried in the page state:

```ts
const rename = defineForm({
  name: 'rename',
  title: 'Rename',
  input: { id: { type: 'string', required: true } },
  fields: { title: { type: 'text', title: 'Title', required: true } },
  async defaults({ input, sdk }) {
    const record = await sdk.storage.get(input.id)
    return { title: (record?.data as { title?: string } | undefined)?.title ?? '' }
  },
  async submit({ values, input, sdk }) {
    await sdk.storage.put({ title: values.title }, { key: input.id })
    return pop('Renamed')
  },
})

rename.push({ id: 'abc' })
// row action: { title: 'Rename', push: { view: 'rename', state: { id: 'abc' } } }
```

### Opening a form

| Method | Returns |
| --- | --- |
| `form.push(input, { title? }?)` | `{ title, push: { view, state } }`. Defaults to the form's `title`. Does not accept `alternate`. |
| `form.effect(input)` | `{ type: 'push', view, state, title }` using the form's `title`. |

For a form without `input`, call `form.push({})`.

### Writing a form by hand

`defineForm` does not cover every case: for instance a custom field-error check that needs storage, or a form whose fields or title depend on stored data. You can return a `form` view from `defineView` and handle the submit with `defineAction`. This is `migrations/notes`:

```ts
const edit = defineView({
  name: 'edit',
  input: { id: { type: 'string' }, title: { type: 'string' } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined
    const note = stored ? asStored(stored).data : { title: input.title ?? '', body: '', pinned: false, label: 'none' }
    return {
      type: 'form',
      title: stored ? 'Edit Note' : 'New Note',
      submit: save.name,
      submitTitle: 'Save',
      fields: [
        { type: 'text', id: 'title', title: 'Title', required: true, default: note.title, placeholder: 'What is it about?' },
        { type: 'textarea', id: 'body', title: 'Note', default: note.body },
        { type: 'checkbox', id: 'pinned', title: 'Pinned', default: note.pinned },
        { type: 'select', id: 'label', title: 'Label', options: LABELS, default: note.label },
      ],
    }
  },
})

const save = defineAction({
  name: 'save',
  title: 'Save',
  input: {
    title: { type: 'string', required: true },
    body: { type: 'string', default: '' },
    pinned: { type: 'boolean', default: false },
    label: { type: 'string', default: 'none' },
  },
  async run({ input, ctx, sdk }) {
    // ctx.state is the page state, here { id?: string }
    // ...
    if (duplicate) return { type: 'fieldErrors', errors: { title: 'Another note has this title' } }
    // ...
    return pop(editing ? 'Saved' : 'Note added')
  },
})
```

Rules for the hand-written form:

- Dupin calls `actions[submit](values, ctx)` with one value per field ID. The action's `input` schema must list **every** field ID. An ID missing from the schema is an `INVALID_PAYLOAD` error (`unknown field`), shown as a toast.
- Dupin's own check is "required fields hold more than spaces". The empty string `''` would still pass the action's `required: true` (action schemas treat `''` as a valid `string`). Trim and check yourself if it matters.
- The action's name (`save.name`) is the `submit` value. Register the action in `actions` and the view in `views`.
- Checkbox values arrive as booleans, and selects as the chosen option `value`.
- Use `ctx.state` in the action to find out which record the form was opened for.

## Effects

Action and form submit handlers return an `ActionEffect` (or nothing). Dupin applies it **only while the page the action was chosen on is still on screen**; an effect is dropped if the user has already left that page.

| Effect | Builder / Shape | Behavior |
| --- | --- | --- |
| `toast` | `toast(text)` | Shows a one-line message (at most 512 bytes). |
| `hide` | `hide()` | Hides the panel. |
| `pop` | `pop()` or `pop('Saved')` | Closes the current page, optionally with a toast. |
| `push` | `view.effect(input, extra?)`, `form.effect(input)` | Pushes a new page (up to 8 open). |
| `refresh` | `{ type: 'refresh', toast? }` | Asks the page's view (or the search) again. Use it after a change the list should show. |
| `replaceState` | `{ type: 'replaceState', state, toast? }` | Updates the current page's state (up to 16 KiB JSON) and re-renders. |
| `fieldErrors` | `{ type: 'fieldErrors', errors }` | Shows inline errors next to form fields. |
| `paste` / `enter` | `{ type: 'paste' }`, `{ type: 'enter', command, query? }` | Pastes what the action copied, or enters another command. |

Only `toast`, `hide`, and `pop` have helpers. Write `refresh` and `replaceState` as literals (the type is checked against Dupin's `ActionEffect`).

`replaceState` is how you build a page that changes without reopening:

```ts
const next = defineAction({
  name: 'next',
  title: 'Next page',
  input: { page: { type: 'number', required: true } },
  run: ({ input }) => ({ type: 'replaceState', state: { page: input.page + 1 } }),
})
```

The page's view must accept that state in its `input` (`{ page: { type: 'number', default: 0 } }`).

## Rows that lead to views

The rows you return from `search` or a view are Dupin `Item` objects. `row()` checks the fields Dupin would reject the whole answer for:

| Field | Limit |
| --- | --- |
| `title` | Single line, up to 512 bytes (checked by `row()`). |
| `subtitle` | Up to 2,048 bytes (checked by `row()`). |
| `id` | Up to 128 bytes, unique per response (checked by `row()`). |
| `actions` | Up to 8, including implicit `url` and `text` actions (`row()` checks `actions.length`). |
| `accessories` | Up to 3: `{ text }`, `{ tag }` (single line, up to 64 bytes), `{ freshness: Date.now()-style ms }`, or `{ state: 'offline' \| 'stale' }`. |
| `detail` | `{ image?, markdown?, metadata? }`, a side preview pane shown while the row is selected. Markdown up to 32 KiB, metadata up to 12 entries. |
| `section` | Section heading, up to 128 bytes. |

`row()` throws a `RangeError` when a checked field is too long, so an oversized title fails in your tests. Enter runs the row's first action (Open URL when `url` is set, then Copy when `text` is set, then `actions` in order), so put the `.push()` first when it should be the default.

Sections group rows. Use the `section(title, items)` helper (which builds `{ title, items }`) or plain `{ sections: [...] }` objects:

```ts
return {
  sections: [
    {
      title: 'Notes',
      items: found.map((n) =>
        row({
          id: n.id,
          title: n.title,
          accessories: [{ tag: 'Pinned' }],
          actions: [read.push({ id: n.id }, { title: 'Read' })],
        }),
      ),
    },
    {
      title: 'New',
      items: [row({ id: 'new', title: 'New note', actions: [edit.push({}, { title: 'Write' })] })],
    },
  ],
}
```

`client.search()` flattens sections and sets each item's `section` to its section title unless the item already has one.

A row's `detail` pane is separate from a detail **view**: the pane previews the selected row in the list, and a detail view is a full page opened by `.push()`. `migrations/repo` sets `detail: { metadata: [...] }` on its catalog items, and `migrations/notes` uses `{ tag: 'Pinned' }` accessories.

## Errors and how they surface

| Where | `FrameworkError` thrown | What the user sees |
| --- | --- | --- |
| Building a row in `search` (`view.push` / `form.push` with bad input or oversized state) | `INVALID_PAYLOAD` or `MISSING_ARGUMENT` | An error row (title = message, clipped to 500 UTF-8 bytes). |
| `render` (a view or a form) | Any, including state validation errors | An error row replaces the page. |
| An action or form `submit` | Any | A toast (clipped to 500 UTF-8 bytes). |
| Duplicate view names (views and forms share one namespace) | `DUPLICATE_ACTION` (`view "x" is registered twice`) | Thrown when `createAdapter` runs, so the build fails. |
| Duplicate action names, including a form's `<name>_submit` | `DUPLICATE_ACTION` | The same. |
| State larger than 16,384 bytes (UTF-8 of the JSON) | `INVALID_PAYLOAD` (`payload of "x" exceeds 16384 bytes`) | As above, depending on where it was built. |
| Bad `defineForm` definition (field count, field ID, submit name) | `FrameworkError('INVALID_ARGUMENT')` | Thrown at module load. |

Errors that are not `FrameworkError` (a `RangeError` from `row()`, an `sdk` failure) propagate to Dupin, which reports them.

## Testing views and forms

`createTestClient` renders views and submits forms without Dupin. State is passed as-is (views are not JSON round-tripped). A view that throws a `FrameworkError` returns its error rows, as in Dupin.

| Method | Behavior |
| --- | --- |
| `client.view(def, state?, query?)` | Renders a `defineView` or `defineForm` page. Throws if the extension has no `views` or the name is unknown. |
| `client.submit(form, values, state?)` | Runs the form's submit through the real validation and returns the effect. |
| `client.action(def, payload)` | Runs an action with a validated payload. |
| `client.run(name, data, { query?, state? })` | Runs an action by name with raw data (useful for hand-written forms). |

```ts
const client = createTestClient(ext)

expect(await client.view(detail, { id: '9' })).toMatchObject({ type: 'detail', title: '9' })
expect(await client.view(edit)).toMatchObject({
  type: 'form',
  submit: 'edit_submit',
  fields: [{ id: 'title' }, { id: 'kind' }, { id: 'pin' }],
})
expect(await client.submit(edit, { title: 'T', kind: 'b', pin: true })).toEqual({
  type: 'toast',
  text: 'T:b:true',
})
expect(await client.submit(edit, { title: ' ', kind: 'b', pin: false })).toEqual({
  type: 'fieldErrors',
  errors: { title: 'Required' },
})
expect(await client.submit(edit, { title: 'T', kind: 'zzz', pin: false })).toMatchObject({ type: 'fieldErrors' })

const rows = await client.search('')
expect(rows[0]?.actions?.[1]).toEqual({ title: 'Open detail', push: { view: 'detail', state: { id: '1' } } })
```

For a hand-written form, call `client.run('save', { title: 'x' }, { state: { id: 'abc' } })`. Check stored data with `client.host.stored()`.

## Dupin runtime constraints

The shared constraints (fresh engine per call, no `TextEncoder`, timers, `console`, or `Intl`, size limits) are in [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance). Specific to views and forms:

- Page state is at most 16 KiB (`data` of an action is at most 4 KiB), and there can be at most 8 open pages.
- Views have a 2-second budget. Reads are fine; writes should happen in actions.
- Do not store large records in page state. Pass an ID and read the record in `render`, as the notes migration does.

## Gotchas

- Page state is validated against the view's `input` on every render. Unknown keys fail, so a `replaceState` with extra keys breaks a view that has a schema.
- Views and forms share one namespace, and a form's `<name>_submit` shares the action namespace.
- `defineForm`'s `required` trims the value for the check but does not trim the value passed to `submit`.
- A form's select value is rejected unless it matches an option, so keep options and any stored value in sync.
- A hand-written form's action must list every form field in its `input`.
- Place `.push()` first in `actions` if you want Enter to open the page.
- `refresh` and `replaceState` have no helpers. Write them as literals.
- An effect is dropped if the user has already left the page it was chosen on.
- Do not put large data into state: 16 KiB is the limit, and each push also validates it.

## See also

- [Actions](actions.md)
- [Commands](commands.md)
- [Testing](testing.md)
- [API Reference](api.md)
