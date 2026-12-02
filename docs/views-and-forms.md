# Views and forms

A **view** is a page Dupin opens above the result list when the user chooses a row action. A view can show a list, a detail pane or a form. `defineView` builds a typed page with a validated input. `defineForm` builds the common case of an input form: it generates both the form view and the action that receives the submitted values, and it validates the values for you.

## Minimal example

A list row opens a detail view, and another row opens a form. This is condensed from `examples/memo`.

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
          actions: [show.push({ id: r.id }, { title: 'Open' }), remove.with({ id: r.id }, { confirm: 'Delete this memo?' })],
        }),
      ),
    ]
  },
})
```

Register views in `views: [...]` and forms in `forms: [...]` of `defineExtension`. In your entry module you must export the generated `views` and `actions` (the `dupin-fw build` entry does this for you). `validateManifest` reports a `missing-export` error otherwise.

## How pages work in Dupin

- A row action of the shape `{ title, push: { view, state } }` opens `views[view]` on a new page. The framework builds this action with `.push()`.
- Dupin stores `state` (at most 16 KiB of JSON, nested at most 16 deep) with the page and passes it back as `ctx.state` to the view and to every action chosen on that page.
- At most **8 pages** can be open at once. Esc closes the top page.
- A view is run like `search`: again whenever the page's query (the text typed on the page) or state changes. It may only read, and write its own `storage`. It is stopped after **2 seconds**.
- Each call starts with a fresh JavaScript engine, so module variables do not persist. Keep what a page needs in its state.
- Action handlers (including form submits) may write, send requests and run programs. They are stopped after 30 seconds.

The framework does not count open pages and does not check nesting depth. It checks only the byte size of the state.

## `defineView`

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | The key in the `views` export. Must match `/^[A-Za-z0-9_$]{1,64}$/`. Otherwise a `FrameworkError` (`INVALID_ARGUMENT`) is thrown when the module loads. |
| `input` | `Schema` | `{}` | The shape of the page state. Each field is `{ type: 'string' \| 'number' \| 'boolean', required?, default? }`. |
| `render` | `(args) => View \| Promise<View>` | required | Builds the page. |

`render` receives:

| Field | Type | Meaning |
| --- | --- | --- |
| `input` | inferred from `input` | The page state, validated. Required fields and fields with a default are always present. |
| `ctx` | `ViewContext` | `{ query, state, preferences }`. `query` is what the user typed on the page. `state` is the raw state, `null` if none. |
| `prefs` | `Preferences` | The raw preferences (same as `ctx.preferences`). Use `definePreferences(...).parse(prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module. |

Plugin `context()` fields are merged into these arguments at runtime too.

### State validation

The page state is parsed against `input` every time the view renders:

| Problem | Error |
| --- | --- |
| State is not an object (or is an array) | `INVALID_PAYLOAD` |
| A key that is not in the schema | `INVALID_PAYLOAD` (`unknown field "x" in payload of "name"`) |
| A required field is missing (or `null`) with no default | `MISSING_ARGUMENT` |
| Wrong type, or a non-finite number | `INVALID_PAYLOAD` |

`null` or `undefined` state counts as `{}`. Defaults fill missing fields.

::: warning replaceState and schemas
`replaceState` swaps in new page state, and the view validates it against its schema on the next render. A state that does not match the schema renders as an error row. Keep any state you replace compatible with the view's `input`, or leave extra data out.
:::

### What a view can return

`render` returns Dupin's `View`: a list of rows, a list object, a detail, or a form.

| Return | Shape | Notes |
| --- | --- | --- |
| Rows | `Item[]` | The shortest way to show a list. |
| List | `{ items: Item[], emptyText? }` or `{ sections: Section[], emptyText? }` | Optional `type: 'list'`. `emptyText` is one line of at most 256 bytes shown while there are no items. Up to 50 items and 256 KiB of text. |
| Detail | `{ type: 'detail', title, markdown?, metadata?, image?, actions? }` | See the table below. |
| Form | `{ type: 'form', title, fields, submit, submitTitle? }` | Usually generated by `defineForm`. See [Writing a form by hand](#writing-a-form-by-hand). |

Detail fields:

| Field | Limit |
| --- | --- |
| `title` | One line, at most 512 bytes. |
| `markdown` | At most 32 KiB. Headings, paragraphs, emphasis, lists, inline and fenced code, and HTTP(S) links. |
| `metadata` | Up to 12 entries `{ label, text }`. `label` is one line of at most 64 bytes, `text` one line of at most 512 bytes. Shown above the Markdown. |
| `image` | A stored blob handle, shown large above the metadata. |
| `actions` | Up to 8 actions, run by Enter and ⌘K. |

The notes migration (`migrations/notes`) returns a detail with actions that push another view and run an action:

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

A view definition gives you three builders. Each one validates the input against the schema and checks the state size immediately, so errors surface where you build the action.

| Method | Returns | Use it |
| --- | --- | --- |
| `view.push(input, extra?)` | A row action `{ title, push: { view, state }, alternate? }` | In a row's `actions`. |
| `view.open(input, extra?)` | The same as `push` (alias). | |
| `view.effect(input, extra?)` | An effect `{ type: 'push', view, state, title?, toast? }` | As the return value of an action handler. |

`extra` options:

| Method | Option | Default | Meaning |
| --- | --- | --- | --- |
| `push` / `open` | `title` | `Open <name>` | The action's title. Dupin also uses it as the new page's title. |
| `push` / `open` | `alternate` | `false` | Makes ⌘Enter run this action. At most one action per item may be alternate. |
| `effect` | `title` | the extension's title | Title of the new page. |
| `effect` | `toast` | none | A one-line message shown after the page opens. |

The input type is `InferPayload`: only `required` fields without a default must be given. Missing a required field is a compile error (see `tests/types/api.test-d.ts`).

```ts
const detail = defineView({
  name: 'detail',
  input: { id: { type: 'string', required: true } },
  render: ({ input }) => ({ type: 'detail', title: input.id, markdown: `# ${input.id}` }),
})

detail.push({ id: '1' })
// { title: 'Open detail', push: { view: 'detail', state: { id: '1' } } }

detail.push({})  // type error: id is required
```

An action handler can open a page after doing work:

```ts
run: async ({ input, sdk }) => {
  const saved = await sdk.storage.put({ text: input.text })
  return detail.effect({ id: saved.id }, { toast: 'Saved' })
},
```

## `defineForm`

`defineForm` registers one view named `name` and one action named `<name>_submit`. You do not write the action or list it in `actions`.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | The view name. Same pattern as views. The submit action is `<name>_submit`, which must also fit in 64 characters. |
| `title` | `string` | required | The page title (one line, at most 512 bytes). |
| `submitTitle` | `string` | `Submit` (Dupin's default) | Text for the submit key. At most 128 bytes. |
| `input` | `Schema` | `{}` | Shape of the page state, as for views. Passed to `defaults` and `submit` as `input`. |
| `fields` | `Record<string, FormFieldSpec>` | required | 1 to 16 fields. The key is the field id. |
| `defaults` | `({ input, ctx, sdk }) => Partial<values>` | none | Initial values computed when the form renders. May be async. |
| `submit` | `(args) => ActionResult` | required | Called with validated values. May be async. |

Field ids must match `/^[A-Za-z0-9_-]{1,64}$/`. A wrong number of fields, a bad id or a `<name>_submit` that is not a valid action name throws `FrameworkError('INVALID_ARGUMENT')` when the module loads. Fields appear in object key order.

### Field types

| Field `type` | Own options | `values` type | Dupin behaviour |
| --- | --- | --- | --- |
| `text` | `title`, `required?`, `default?: string`, `placeholder?` | `string` | One line, up to 1 KiB. |
| `textarea` | `title`, `required?`, `default?: string`, `placeholder?` | `string` | Multi-line, up to 16 KiB. |
| `checkbox` | `title`, `default?: boolean` | `boolean` | |
| `select` | `title`, `options: { value, title }[]`, `default?: string` | union of the option `value` literals | 1 to 32 options with distinct values. The default is the first option when none is given. |

Dupin's field limits are one-line titles of at most 128 bytes and, for select options, values and titles of at most 128 bytes. The framework does not check these.

### Submit arguments

| Field | Meaning |
| --- | --- |
| `values` | The validated values, typed from `fields`. |
| `input` | The page state, validated against `input`. |
| `ctx` | `{ query, state, preferences }` of the page. |
| `prefs` | The raw preferences. |
| `sdk` | The host module. |

`submit` returns an `ActionResult`: an `ActionEffect` or nothing. Common results are `pop('Saved')` to close the page, `toast(...)`, `{ type: 'refresh' }`, `view.effect(...)`, or `{ type: 'fieldErrors', errors }` to show your own field errors.

### Automatic validation

When the user submits, `<name>_submit` validates each field before calling `submit`:

| Field | Rule | `fieldErrors` message |
| --- | --- | --- |
| `checkbox` | Anything other than `true` is `false`. It never errors. | |
| any other | The value must be a string. | `Invalid value` |
| `select` | The value must be one of the option values. | `Choose one of the options` |
| `text` / `textarea` with `required: true` | The trimmed value must not be empty. | `Required` |

If any field fails, `submit` is not called. The handler returns `{ type: 'fieldErrors', errors: { [id]: message } }` and Dupin shows each message next to its field. The messages are fixed English strings. For different or cross-field messages, return `fieldErrors` yourself from `submit`. A non-required text value is passed through as typed, including an empty string, and a required value is checked after trimming but passed untrimmed.

Each field error is one line of at most 256 bytes.

### Typed values

`values` is inferred from the field specs, so a select becomes a literal union:

```ts
const edit = defineForm({
  name: 'edit',
  title: 'Edit',
  fields: {
    title: { type: 'text', title: 'Title', required: true },
    kind: { type: 'select', title: 'Kind', options: [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }] },
    pin: { type: 'checkbox', title: 'Pin' },
  },
  submit: ({ values }) => {
    const kind: 'a' | 'b' = values.kind     // { title: string; kind: 'a' | 'b'; pin: boolean }
    return toast(`${values.title}:${kind}:${values.pin}`)
  },
})
```

Note that `required` only influences runtime validation. A text value is always typed `string`.

### Initial values with `defaults`

`defaults` runs when the form renders. A value you return overrides the field's `default`. Returning `undefined` for a field keeps the field's own default. Use it to edit an existing record, with the id carried in the page state:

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

rename.push({ id: 'abc' })           // row action: { title: 'Rename', push: { view: 'rename', state: { id: 'abc' } } }
```

### Opening a form

| Method | Returns |
| --- | --- |
| `form.push(input, { title? }?)` | `{ title, push: { view, state } }`. The title defaults to the form's `title`. There is no `alternate` option. |
| `form.effect(input)` | `{ type: 'push', view, state, title }` with the form's title. |

For a form with no `input`, call `form.push({})`.

### Writing a form by hand

`defineForm` does not cover every case: for instance a custom field-error check that needs storage, or a form whose fields depend on stored data. You can return a `form` view from `defineView` and handle the submit with `defineAction`. This is `migrations/notes`:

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

- Dupin calls `actions[submit](values, ctx)` with one value per field id. The action's `input` schema must list **every** field id. An id missing from the schema is an `INVALID_PAYLOAD` error (`unknown field`), shown as a toast.
- Dupin's own check is "required fields hold more than spaces". The empty string `''` would still pass the action's `required: true`. Trim and check yourself if it matters.
- The action's name (`save.name`) is the `submit` value. Register the action in `actions` and the view in `views`.
- Checkbox values arrive as booleans, selects as the chosen option `value`.
- Use `ctx.state` in the action to find out which record the form was opened for.

## Effects

An action or form submit returns an `ActionEffect` (or nothing). Dupin applies it **only while the page the action was chosen on is still on screen**.

| Effect | How to build it | What it does |
| --- | --- | --- |
| `toast` | `toast(text)` | Shows a one-line message (at most 512 bytes). |
| `hide` | `hide()` | Hides the panel. |
| `pop` | `pop()` or `pop('Saved')` | Closes the current page. The optional text is shown as a toast. |
| `push` | `view.effect(input, extra?)`, `form.effect(input)` | Opens a page above the current one (maximum 8 pages). |
| `refresh` | `{ type: 'refresh', toast? }` | Asks the page's view (or the search) again. Use it after a change the list should show. |
| `replaceState` | `{ type: 'replaceState', state, toast? }` | Gives the current page new state (at most 16 KiB of JSON), which asks its view again. |
| `fieldErrors` | `{ type: 'fieldErrors', errors }` | From a form's submit, shows an error next to each listed field. |
| `paste`, `enter` | `{ type: 'paste' }`, `{ type: 'enter', command, query? }` | Paste what the action copied, or enter another command. |

Only `toast`, `hide` and `pop` have helpers. Write `refresh` and `replaceState` as literals (the type is checked against Dupin's `ActionEffect`).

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

The rows you return from `search` or a view are Dupin `Item`s. `row()` checks the fields Dupin would reject the whole answer for.

| Item field | Limit |
| --- | --- |
| `title` | One line, at most 512 bytes. Checked by `row()`. |
| `subtitle` | At most 2,048 bytes. Checked by `row()`. |
| `id` | At most 128 bytes, unique among items. Checked by `row()`. |
| `actions` | At most 8, counting those `url` and `text` add. `row()` checks `actions.length`. |
| `accessories` | At most 3: `{ text }`, `{ tag }` (one line, up to 64 bytes), `{ freshness: Date.now()-style ms }`, `{ state: 'offline' \| 'stale' }`. |
| `detail` | `{ image?, markdown?, metadata? }`, a side pane shown while the row is selected. Markdown at most 32 KiB, metadata at most 12 entries. |
| `section` | The heading the item is listed under, at most 128 bytes. |

`row()` throws a `RangeError` when a checked field is too long, so an oversized title fails in your tests. Enter runs the row's first action (Open URL when `url` is set, then Copy when `text` is set, then `actions` in order), so put the `.push()` first when it should be the default.

Sections group rows. Both forms are valid:

```ts
return {
  sections: [
    { title: 'Notes', items: found.map((n) => row({ id: n.id, title: n.title, accessories: [{ tag: 'Pinned' }], actions: [read.push({ id: n.id }, { title: 'Read' })] })) },
    { title: 'New', items: [row({ id: 'new', title: 'New note', actions: [edit.push({}, { title: 'Write' })] })] },
  ],
}
```

The `section(title, items)` helper builds `{ title, items }`. `client.search()` flattens sections and sets each item's `section` to its section title unless the item already has one.

A row's `detail` pane is separate from a detail **view**: the pane previews the selected row in the list, and a detail view is a full page opened by `.push()`. `migrations/repo` sets `detail: { metadata: [...] }` on its catalogue items, and `migrations/notes` uses `{ tag: 'Pinned' }` accessories.

## Errors and how they surface

| Where | `FrameworkError` thrown | What the user sees |
| --- | --- | --- |
| Building a row in `search` (`view.push` with bad input or oversized state) | `INVALID_PAYLOAD` or `MISSING_ARGUMENT` | An error row (title = message, clipped to 500 UTF-8 bytes). |
| `render` (a view or a form) | Any, including state validation errors | An error row replaces the page. |
| An action or form `submit` | Any | A toast (clipped to 500 UTF-8 bytes). |
| Duplicate view names (views and forms share one namespace) | `DUPLICATE_ACTION` (`view "x" is registered twice`) | Thrown when `createAdapter` runs, so the build fails. |
| Duplicate action names, including a form's `<name>_submit` | `DUPLICATE_ACTION` | The same. |
| State larger than 16384 bytes (UTF-8 of the JSON) | `INVALID_PAYLOAD` (`payload of "x" exceeds 16384 bytes`) | As above, depending on where it was built. |
| Bad form definition (field count, field id, submit name) | `FrameworkError` (`INVALID_ARGUMENT`) | Thrown at module load. |

Errors that are not `FrameworkError` (a `RangeError` from `row()`, an `sdk` failure) propagate to Dupin, which reports them.

## Dupin runtime constraints

- Fresh engine on each view call: no module state. Put what the page needs in its state.
- Page state at most 16 KiB. Action `data` at most 4 KiB. Titles at most 512 bytes. At most 8 open pages.
- Views have a 2-second budget. Reads are fine. Writes should happen in actions.
- QuickJS: no `TextEncoder`, timers, `console` or `Intl`.
- Do not store large records in page state. Pass an `id` and read the record in `render`, as the notes migration does.

## Testing views and forms

`createTestClient` renders views and submits forms without Dupin. State is passed as-is (not JSON round-tripped for views). A view that throws a `FrameworkError` returns its error rows, as in Dupin.

| Call | Does |
| --- | --- |
| `client.view(def, state?, query?)` | Renders a `defineView` or `defineForm` page. Throws if the extension has no `views` or the name is unknown. |
| `client.submit(form, values, state?)` | Runs the form's submit through the real validation and returns the effect. |
| `client.action(def, payload)` | Runs an action with a validated payload. |
| `client.run(name, data, { query?, state? })` | Runs an action by name with raw data. Use it for hand-written forms. |

This is from `tests/unit/integration.test.ts`:

```ts
const client = createTestClient(ext)

expect(await client.view(detail, { id: '9' })).toMatchObject({ type: 'detail', title: '9' })
expect(await client.view(edit)).toMatchObject({
  type: 'form',
  submit: 'edit_submit',
  fields: [{ id: 'title' }, { id: 'kind' }, { id: 'pin' }],
})
expect(await client.submit(edit, { title: 'T', kind: 'b', pin: true })).toEqual({ type: 'toast', text: 'T:b:true' })
expect(await client.submit(edit, { title: ' ', kind: 'b', pin: false })).toEqual({
  type: 'fieldErrors',
  errors: { title: 'Required' },
})
expect(await client.submit(edit, { title: 'T', kind: 'zzz', pin: false })).toMatchObject({ type: 'fieldErrors' })

const rows = await client.search('')
expect(rows[0]?.actions?.[1]).toEqual({ title: 'Open detail', push: { view: 'detail', state: { id: '1' } } })
```

For a hand-written form, call `client.run('save', { title: 'x' }, { state: { id: 'abc' } })`. Check stored data with `client.host.stored()`.

## Gotchas

- Page state is validated against the view's `input` on every render. Unknown keys fail, so a `replaceState` with extra keys breaks a view with a schema.
- Views and forms share one name space. A form's `<name>_submit` also shares the action name space.
- `defineForm`'s `required` trims for the check but does not trim the value passed to `submit`.
- A form's select value is rejected unless it matches an option, so keep options and any stored value in sync.
- A hand-written form's action must list every form field in its `input`.
- Put `.push()` first in `actions` if you want Enter to open the page.
- `refresh` and `replaceState` have no helpers. Write them as literals.
- An effect is dropped if the user has already left the page it was chosen on.
- Do not put large data into state. 16 KiB is the limit, and each push also validates it.

## See also

- [Actions](actions.md) for `defineAction`, payload limits and effects
- [Commands](commands.md) for typed query input
- [Testing](testing.md) for the full test client
- [API overview](api.md)
