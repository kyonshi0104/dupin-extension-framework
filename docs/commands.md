# Commands

`defineCommand` parses the text typed after your extension's keyword into structured, validated arguments. The framework tokenizes the query, matches the command or subcommand, parses positional arguments and `--options`, and invokes your `search` handler only when the input is complete and valid. While the user is still typing, it calls `suggest` (or renders a default hint row). Invalid arguments render as readable error rows instead of throwing exceptions.

An extension operates in one of three modes depending on what you pass to `defineExtension`:

| `commands` | `search` | Mode | Behavior |
| --- | --- | --- | --- |
| no | yes | Free text | Every query goes to `search`. |
| yes | no | Command | Every query is routed to a command. |
| yes | yes | Hybrid | Queries starting with a command name go to that command; everything else falls back to `search`. |

## Minimal example

Condensed from `examples/translator` (command-only mode with one command):

```ts
import { defineCommand, defineExtension, definePreferences, row } from '@dupin/framework'

export const preferences = definePreferences({
  lang: { title: 'Default language', type: 'select', options: ['ja', 'en', 'fr', 'de'], default: 'ja' },
})

const translate = defineCommand({
  name: 'translate',
  description: 'Translate text',
  args: {
    text: { type: 'string', positional: true, required: true, rest: true },
    lang: {
      type: 'string',
      short: 'l',
      validate: (v: string) => (/^[a-z]{2}$/.test(v) ? undefined : 'language must be a two-letter code'),
    },
    from: { type: 'string', default: 'en' },
  },
  suggest: ({ missing }) => [
    row({ title: `translate <${missing[0]}>`, subtitle: 'Type the text to translate' }),
  ],
  async search({ values, prefs, sdk }) {
    const lang = values.lang ?? preferences.parse(prefs).lang
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(values.text)}&langpair=${values.from}|${lang}`
    const body = (await (await sdk.http.fetch(url)).json()) as {
      responseData?: { translatedText?: string }
    }
    const text = body.responseData?.translatedText
    return text
      ? [row({ title: text, subtitle: `${values.from} → ${lang}`, text })]
      : [row({ title: 'No translation found' })]
  },
})

export default defineExtension({ name: 'translator', preferences, commands: [translate] })
```

All of these queries are valid:

```text
translate Hello World            # text = "Hello World", from = "en"
translate Hello World -l fr      # lang = "fr"
translate "Hello, World" --from=de --lang en
```

## Reference

### `defineCommand(options)`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | required | Word the user types. See name rules below. |
| `description` | `string` | none | Shown as the row subtitle in command lists and default missing-argument rows. |
| `args` | `ArgSchema` | `{}` | Argument schema keyed by argument name. See [ArgSpec reference](#argspec-reference). |
| `commands` | `CommandDef[]` | none | Nested subcommands. See [Nested commands](#nested-commands). |
| `search` | `(args) => Rows` | none | Called when input is complete and valid. May be async. |
| `suggest` | `(args) => Rows` | none | Called when input is incomplete. May be async. |

`Rows` is `Item[]` or a `SearchResult` (`{ items }` or `{ sections }`).

**Command names** must match `/^[^\s"'\\-][^\s"'\\]*$/u`. They cannot be empty, start with `-`, or contain whitespace, quotes, or backslashes. Unicode names (such as `翻訳`) are allowed. Matching is case-sensitive.

### Handler arguments

`search` receives:

| Field | Type | Description |
| --- | --- | --- |
| `values` | inferred from `args` | Parsed argument values. Required arguments and arguments with a `default` are always present; others are optional. |
| `query` | `string` | Trimmed query string, including the command name. |
| `rawQuery` | `string` | Untrimmed query string as passed by Dupin. |
| `path` | `readonly string[]` | Matched command names from root to leaf (for example `['memo', 'add']`). |
| `prefs` | `Preferences` | Raw preferences from Dupin. Call `preferences.parse(prefs)` for typed values. |
| `sdk` | `DupinSDK` | The host module passed to `createAdapter`. |
| `limit` | `number` | Maximum rows Dupin will display (up to 50). |
| Plugin fields | — | Fields returned by plugins' `context()` (at runtime). |

`suggest` receives the same fields except `values`, plus:

| Field | Type | Description |
| --- | --- | --- |
| `missing` | `readonly string[]` | Required argument names without a value, or an option still waiting for its value. |
| `partial` | `Partial<values>` | Arguments parsed so far, with defaults applied. |

Unlike free-text `search`, command handlers receive raw `prefs` and no typed `storage` argument (use `sdk.storage` directly).

### ArgSpec reference

An `ArgSchema` maps argument names to `ArgSpec` definitions. The key name is also the long option name (`lang` becomes `--lang`).

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | `'string' \| 'number' \| 'boolean'` | required | Target type for coercion. |
| `required` | `boolean` | `false` | Missing value marks the parse `incomplete`. Satisfied by `default`. |
| `default` | matches `type` | none | Value used when omitted. Defaults are not passed to `validate`. |
| `description` | `string` | none | Used by `generateDocs`; not displayed in Dupin rows. |
| `positional` | `boolean` | `false` | Allows filling from bare words in declaration order. |
| `rest` | `boolean` | `false` | Positional argument that collects all remaining positional words joined by single spaces. |
| `short` | `string` | none | Single-character alias used as `-l`. |
| `validate` | `(value) => string \| void` | none | Return an error message string to reject the coerced value. |

Type coercion rules:

| Type | Accepted values | Error message |
| --- | --- | --- |
| `string` | Any text | — |
| `number` | Any finite value accepted by `Number()` (`42`, `-3.5`, `1e3`, `0x10`). Rejects empty string, `abc`, `Infinity`, and `NaN`. | `"n" must be a number` |
| `boolean` | `true`, `yes`, `on`, `1`, `false`, `no`, `off`, `0` (case-insensitive) | `"fast" must be true or false` |

`validate` runs after coercion and receives the typed value. Annotate its parameter explicitly (for example `validate: (v: string) => ...`) so TypeScript preserves inference. Exceptions thrown inside `validate` are not caught.

### Option syntax

| Syntax | Behavior |
| --- | --- |
| `--name value` | Long option consuming the next token as its value, whatever it looks like. |
| `--name=value` | Inline value (everything after the first `=`, so `--q=a=b` yields `a=b`). |
| `-l value`, `-l=value` | Short alias declared via `short`. |
| `--fast` | Boolean option without an inline value sets `true` and does not consume the next token. |
| `--fast=false` | Boolean option with an explicit value. |
| `--` | Stops option parsing; all subsequent tokens are treated as positional arguments. |
| `"--raw"` | Quoted tokens are always treated as positional words, never options. |

Parsing rules:

- A token is treated as an option only if it starts with `-` or `--` followed by a character that is not a digit, whitespace, or `-`. Negative numbers (`-5`, `-1.5`) and bare `-` are treated as plain values, so `--n -5` and `--n=-5` both work.
- Short options are single characters only. Combined flags (`-fx`) and attached values (`-lfr`) are not supported and report `unknown option`.
- There is no `--no-flag` negation syntax; use `--flag=false`.
- `--fast false` sets `fast` to `true` and treats `false` as a positional word.
- Repeating an option keeps the last value.
- Options and positional arguments can be freely interleaved (`Hello -l fr World` yields `text = "Hello World"`).
- Positional arguments are filled in declaration order. A non-`rest` positional consumes one word; a `rest` positional joins all remaining positional words with single spaces, then coerces and validates once. Extra positional words report `unexpected argument "<word>"`.

## How the adapter routes a query

For each query, the adapter tokenizes the raw input and routes it through the command tree:

| Query state | Example | Result |
| --- | --- | --- |
| Empty or whitespace-only | `` | One row per top-level command (`title` = name, `subtitle` = description). In hybrid mode, rows from `search` follow. |
| Last word is a prefix of a command name (no trailing space) | `tr` | Matching commands as rows, prefixed with parent path for nested commands (`memo add`). In hybrid mode, `search` is not called. |
| First word matches no command and no prefix | `nothing here` | Hybrid mode: calls `search` with the full query. Command-only mode: renders a `COMMAND_NOT_FOUND` row (`Unknown command "nothing"`, hint `try one of the commands below`) followed by the command list. |
| Exact command match | `translate Hi` | Remaining tokens are parsed against the command's `args` (see below). |

Routing nuances:

- An exact command match always resolves to that command, even without a trailing space (`memo` runs `memo`; `tr` is a partial match for `translate`).
- Partial prefix matching only applies while typing the last token with no trailing space. `memo a` suggests `memo add`; `memo a ` (with a trailing space) routes to `memo` with `a` as an argument.
- A command with subcommands can also be matched by a prefix of one of its subcommands: if `memo` has a subcommand `add`, then `memo a` offers `memo add` instead of treating `a` as free text for `memo`.
- In hybrid mode, partial command matches take priority over free-text `search`: typing `tr` shows `translate`, not free-text results for "tr". Choose command names that do not collide with common free-text prefixes.

### What a found command produces

Once a command is matched, the remaining tokens are passed to `parseArgs` (see [ParseResult](#parseresult)):

| Parse status | Condition | Output rows |
| --- | --- | --- |
| `invalid` | Coercion, validation, unknown-option, or unexpected-argument error | One row per error (`title` = message, `subtitle` = `<path>` or `<path> --<arg>`). Neither `search` nor `suggest` runs. |
| `incomplete` | Missing required argument, option waiting for value, or partial long option | Subcommand list if the command has subcommands and no trailing tokens; otherwise `suggest(...)` if defined; otherwise a single row `<path> <firstMissing>` with `description` as subtitle. |
| `valid` | All required arguments present and valid | `search(...)` if defined; otherwise the subcommand list (or `[]` if there are no subcommands). |

A command with `commands` and no `search` acts as a grouping node whose name lists its subcommands.

::: tip Empty query in hybrid mode
On an empty query in hybrid mode, rows returned by your fallback `search` are appended after the command list. Any `SearchResult` shape works: sectioned results are flattened with each row's `section` set to its section title.
:::

### Nested commands

Nest commands via `commands`. Routing descends as far as exact names match. Only the matched leaf command's `args` are parsed (parent arguments are not inherited), and `path` contains the matched chain of names.

```ts
const add = defineCommand({
  name: 'add',
  args: { text: { type: 'string', positional: true, required: true, rest: true } },
  search: ({ values }) => [row({ title: `Add ${values.text}` })],
})
const list = defineCommand({
  name: 'list',
  search: () => [row({ title: 'All memos' })],
})
const memo = defineCommand({
  name: 'memo',
  description: 'Memos',
  commands: [add, list],
})

export default defineExtension({ name: 'memo', commands: [memo] })
```

| Query | Result |
| --- | --- |
| `` | `memo` |
| `memo` | `memo add`, `memo list` |
| `memo a` | `memo add` (partial match) |
| `memo add Hello World` | `add.search` with `values.text = "Hello World"`, `path = ['memo', 'add']` |
| `memo add` | Default hint row `memo add <text>` (or `add.suggest`) |
| `memo zzz` | Error row: `unexpected argument "zzz"` |

## The tokenizer

`tokenize(input)` splits a query string into tokens and never throws:

| Field | Description |
| --- | --- |
| `tokens` | Array of `{ value, start, end, quoted }`. `start` and `end` are UTF-16 code-unit offsets; `quoted` is `true` if any part of the token was quoted. |
| `trailingSpace` | `true` if the input ends with unquoted whitespace (indicating the last token is complete). |
| `unclosedQuote` | `true` if a quote was opened and not closed. |

Rules:

- Tokens are split on Unicode whitespace (`\s`), including full-width spaces.
- `"..."` and `'...'` group words and are stripped from `value`. Quotes can appear mid-word (`ab"c d"e` produces `abc de`), and `""` produces an empty quoted token.
- Backslash escapes the next character outside quotes (`a\ b` -> `a b`) and inside double quotes (`"say \"hi\""`). Inside single quotes, backslashes are literal. A trailing lone backslash is kept as-is.
- `--` has no special meaning to `tokenize`; `parseArgs` handles it.
- Unicode is left untouched: `こんにちは 世界` gives two tokens.
- Unclosed quotes do not fail: the text so far becomes the final token with `unclosedQuote: true` and `trailingSpace: false`. The adapter treats this as unfinished typing. `parseArgs` ignores `unclosedQuote`, so you only see the effect through `trailingSpace`.
- A query ending in whitespace has `trailingSpace = true`, so `a\ ` (an escaped space at the end) also reports `true`. This is a harmless edge case.

```ts
import { tokenize } from '@dupin/framework'

tokenize('a "b c" d\\ e').tokens.map((t) => t.value) // ['a', 'b c', 'd e']
tokenize("it's").unclosedQuote                       // true
tokenize('こんにちは 世界 ').trailingSpace             // true
tokenize('   ').tokens                               // []
```

## ParseResult

`parseArgs(schema, tokens, trailingSpace = true)` returns a discriminated union:

```ts
type ParseResult<T> =
  | { status: 'valid'; values: T }
  | { status: 'incomplete'; partial: Partial<T>; missing: string[] }
  | { status: 'invalid'; errors: ValidationError[] }

interface ValidationError {
  code: FrameworkErrorCode
  arg?: string
  message: string
}
```

- **`valid`:** All required arguments are present, with defaults filled in for omitted optional arguments.
- **`incomplete`:** Input is unfinished rather than erroneous. Returned when:
  1. A required argument has no value and no default.
  2. The last token is an option waiting for its value (`--lang`); the option's name is listed in `missing`.
  3. The last token is a prefix of a declared long option with no trailing space (`--la` for `lang`). The prefix is not resolved; adding a trailing space or another word turns it into `unknown option`.
- **`invalid`:** One or more errors were collected, not thrown (`code` is always `'INVALID_ARGUMENT'`). `invalid` takes precedence over `incomplete`. The possible messages are `"x" must be a number`, `"x" must be true or false`, your `validate` message, `unknown option "--nope"`, and `unexpected argument "x"`.

Defaults are applied only when there are no errors. The `trailingSpace` flag matters only for the "still typing an option name" decision; it defaults to `true`, meaning "finished". `validate` is skipped for bare boolean flags (`--fast`), since they assign `true` directly, but runs for explicit values (`--fast=yes`).

## Parsing and routing outside the adapter

`tokenize`, `parseArgs`, and `route` (along with their types `Token`, `Tokenized`, `Route`, `ArgSchema`, `ArgSpec`, `ParseResult`, and `ValidationError`) are exported from `@dupin/framework` for your own parsing (for example inside an action), for tools that need the same routing as the adapter, or for unit testing:

```ts
import { parseArgs, tokenize } from '@dupin/framework'

const args = {
  text: { type: 'string', positional: true, required: true, rest: true },
  lang: { type: 'string', default: 'ja', short: 'l' },
  fast: { type: 'boolean' },
  n: { type: 'number' },
} as const

const parse = (q: string) => {
  const t = tokenize(q)
  return parseArgs(args, t.tokens, t.trailingSpace)
}

parse('Hello World')                 // { status: 'valid', values: { text: 'Hello World', lang: 'ja' } }
parse('Hi --lang=de --fast -- --raw') // { status: 'valid', values: { text: 'Hi --raw', lang: 'de', fast: true } }
parse('')                            // { status: 'incomplete', missing: ['text'], ... }
parse('Hello --lang')                // { status: 'incomplete', missing: ['lang'], ... }
parse('x --n abc')                   // { status: 'invalid', errors: [{ arg: 'n', ... }] }
```

## Definition-time validation

`defineCommand` throws `FrameworkError('INVALID_ARGUMENT')` at module load time for invalid definitions, so mistakes fail fast in `dupin-fw build` and in tests:

| Violation | Error message |
| --- | --- |
| Invalid command name (empty, leading `-`, whitespace, quotes, backslash) | `invalid command name "-x"` |
| Duplicate subcommand name | `duplicate subcommand "list" in "a"` |
| `short` is not a single character, or duplicate `short` within one command | `invalid or duplicate short alias for "x"` |

Duplicate top-level command names are not checked; the first match wins.

## The `emptyQuery` manifest flag

Dupin invokes `search` with an empty query only when `"emptyQuery": true` is set in `package.json`. Without it, typing the keyword alone does not show your command list:

```json
{ "dupin": { "keyword": "tr", "title": "Translator", "emptyQuery": true } }
```

`manifestFromExtension` sets `emptyQuery: true` automatically when commands are present (unless overridden), and `validateManifest` emits an `empty-query` warning if it is missing. The `dupin-fw` CLI does not edit a hand-written `package.json`.

## Errors and how they surface

| Source | Behavior |
| --- | --- |
| Argument parse errors | Rendered as error rows; no exception is thrown. |
| Unknown command (command-only mode) | One `COMMAND_NOT_FOUND` row followed by the command list. |
| `FrameworkError` thrown in `search` or `suggest` | Rendered as one error row (title clipped to 500 UTF-8 bytes with whitespace collapsed, subtitle from `hint` when present). |
| Any other error (including `RangeError` from `row()` for oversized fields) | Propagates to Dupin. |
| Accessing `sdk` without `{ host }` | Rendered as an `UNSUPPORTED_API` row. |

`MISSING_ARGUMENT` is raised by `defineView`, `defineAction`, and form payload checks, never by command parsing.

## Dupin runtime constraints

The general limits are in the [constraints table](concepts.md#dupin-runtime-constraints-at-a-glance). The ones that matter most for commands:

- `search` has a 2-second budget, and handlers run on every keystroke, so they must only read. Slow network calls in `search` risk being cut off; prefer `suggest` for guidance, keep valid-input handlers fast, and do writes in actions.
- Each call runs in a fresh engine, so module-level variables do not persist; keep state in `storage` or preferences.
- QuickJS has no `TextEncoder`, timers, `console`, or `Intl`; do not use them in handlers or in `validate`.
- At most 50 rows and 256 KiB in total; titles are one line of at most 512 bytes. `row()` throws a `RangeError` on violations.

## Testing commands

`createTestClient` runs the real adapter against a mock host. `client.search(q)` returns rows with sections flattened, and `client.searchRaw(q)` returns the answer as is. This is condensed from `examples/translator/tests/extension.test.ts`:

```ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

const http = {
  'https://api.mymemory.translated.net/get?q=Hello%20World&langpair=en|ja': {
    json: { responseData: { translatedText: 'こんにちは世界' } },
  },
}

test('handles valid, incomplete, and invalid input', async () => {
  const client = createTestClient(extension, { http })
  expect((await client.search('translate Hello World'))[0]?.title).toBe('こんにちは世界')
  expect((await client.search('translate'))[0]?.title).toBe('translate <text>')
  expect((await client.search('translate Hi -l english'))[0]?.title).toBe('language must be a two-letter code')
  expect((await client.search('')).map((r) => r.title)).toEqual(['translate'])
})
```

Pass `preferences` to `createTestClient` to test preference-dependent behavior. For finer-grained tests, call `tokenize` and `parseArgs` directly (see `tests/unit/command.test.ts`). Check `client.host.requests` to verify that incomplete and invalid queries do not trigger network or `exec` calls. Note that `createTestClient` does not read `package.json`, so `client.search('')` returns the command list regardless of `emptyQuery`.

## Gotchas

- **Handler roles:** `search` is the "valid" handler and `suggest` is the "unfinished" handler; `suggest` has no `values`.
- **2-second search budget:** `search` runs on every keystroke and must stay read-only and fast. Use `suggest` for guidance and avoid network calls on incomplete input. See [Concepts](concepts.md#dupin-runtime-constraints-at-a-glance) for general QuickJS constraints.
- **Raw `prefs`:** Command handlers receive raw `prefs`; call `preferences.parse(prefs)`.
- **Boolean flags:** `--flag false` sets `flag` to `true` and treats `false` as a positional argument; use `--flag=false`.
- **Negative numbers and quoting:** Negative numbers work (`-5`), quoted words are never options, and after `--` nothing is.
- **`description`:** An argument's `description` is used only by `generateDocs`; it is not shown in Dupin rows.
- **Standalone `parseArgs`:** Add `as const` to schemas passed directly to `parseArgs` so literal types are preserved (`defineCommand` handles this automatically).
- **Required with default:** An argument with both `required: true` and `default` is never reported as missing.
- **Hybrid prefix collisions:** In hybrid mode, a partial command name suppresses fallback `search` results.

## See also

- [Actions](actions.md)
- [Views and Forms](views-and-forms.md)
- [Testing](testing.md)
- [API Reference](api.md)
