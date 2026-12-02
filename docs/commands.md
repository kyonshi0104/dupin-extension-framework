# Commands

Commands turn the text typed after your extension's keyword into structured, validated input. You declare a command with a name and an argument schema (`defineCommand`). The framework tokenizes the query, finds the command, parses `--options` and positional words, and calls your `search` handler only when the input is complete and valid. While the user is still typing it calls `suggest`, or shows a default hint row. Mistakes become readable error rows, never exceptions.

A command extension has three modes, decided by what you pass to `defineExtension`:

| `commands` | `search` | Mode | Behaviour |
| --- | --- | --- | --- |
| no | yes | free text | Every query goes to `search`. |
| yes | no | command | Every query is routed to a command. |
| yes | yes | hybrid | A query that starts with a command name goes to that command. Anything else goes to `search`. |

## Minimal example

This is `examples/translator`. It is a command-only extension with one command.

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
  suggest: ({ missing }) => [row({ title: `translate <${missing[0]}>`, subtitle: 'Type the text to translate' })],
  async search({ values, prefs, sdk }) {
    const lang = values.lang ?? preferences.parse(prefs).lang
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(values.text)}&langpair=${values.from}|${lang}`
    const body = (await (await sdk.http.fetch(url)).json()) as { responseData?: { translatedText?: string } }
    const text = body.responseData?.translatedText
    return text ? [row({ title: text, subtitle: `${values.from} → ${lang}`, text })] : [row({ title: 'No translation found' })]
  },
})

export default defineExtension({ name: 'translator', preferences, commands: [translate] })
```

The user can type any of these:

```text
translate Hello World            # text = "Hello World", from = "en"
translate Hello World -l fr      # lang = "fr"
translate "Hello, World" --from=de --lang en
```

## Reference

### `defineCommand(options)`

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | required | The word the user types. See the name rules below. |
| `description` | `string` | none | Shown as the row subtitle in command lists and in the default "missing argument" row. |
| `args` | `ArgSchema` | `{}` | Argument schema, keyed by argument name. See the [ArgSpec reference](#argspec-reference). |
| `commands` | `CommandDef[]` | none | Subcommands. See [Nested commands](#nested-commands). |
| `search` | `(args) => Rows` | none | Called when the input is valid. |
| `suggest` | `(args) => Rows` | none | Called when the input is incomplete. |

`Rows` is `Item[]` or a `SearchResult` (`{ items }` or `{ sections }`). Both handlers may be async.

**Command names** must match `/^[^\s"'\\-][^\s"'\\]*$/u`. They cannot be empty, cannot start with `-`, and cannot contain whitespace, quotes or a backslash. Unicode names such as `翻訳` are fine. Matching is case-sensitive.

### Handler arguments

`search` receives:

| Field | Type | Meaning |
| --- | --- | --- |
| `values` | inferred from `args` | The parsed arguments. See the typing rules below. |
| `query` | `string` | The whole query, trimmed. It includes the command name. |
| `rawQuery` | `string` | The query exactly as Dupin passed it. |
| `path` | `readonly string[]` | Command names from the root, such as `['memo', 'add']`. |
| `prefs` | `Preferences` | The **raw** preference object from Dupin. Call `definePreferences(...).parse(prefs)` to get typed values, as the example does. |
| `sdk` | `DupinSDK` | The host module you gave `createAdapter`. |
| `limit` | `number` | How many rows Dupin will show, at most 50. |
| plugin fields | | Whatever your plugins' `context()` returned. |

`suggest` receives the same fields except `values`, plus:

| Field | Type | Meaning |
| --- | --- | --- |
| `missing` | `readonly string[]` | Names still needed. Required arguments without a value, or an option that is still waiting for its value. |
| `partial` | `Partial<values>` | What parsed so far, with defaults filled in. |

Two differences from a free-text `search`: command handlers get the raw `prefs`, and they get no typed `storage` argument. Use `sdk.storage` directly.

`values` is typed from the schema. An argument with `required: true` or a `default` is always present. Every other argument is optional (`values.lang` above is `string | undefined`). An argument with a `default` is never reported as missing.

### ArgSpec reference

An `ArgSchema` maps each argument name to an `ArgSpec`. The name is the long option: `lang` is typed as `--lang`.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `type` | `'string' \| 'number' \| 'boolean'` | required | How the text is converted. |
| `required` | `boolean` | `false` | A missing value makes the parse `incomplete`. A `default` satisfies it. |
| `default` | matches `type` | none | Used when the user gives no value. Defaults are not passed through `validate`. |
| `description` | `string` | none | Documentation for your own code. The framework does not currently display it. |
| `positional` | `boolean` | `false` | The argument can also be filled by a bare word, in declaration order. |
| `rest` | `boolean` | `false` | A positional that collects every remaining positional word, joined by single spaces. |
| `short` | `string` | none | A one-letter alias used as `-l`. |
| `validate` | `(value) => string \| void` | none | Return a message to reject the converted value. |

Type conversion:

| Type | Accepted text | Failure message |
| --- | --- | --- |
| `string` | Anything. | None. |
| `number` | Anything `Number()` accepts and that is finite. `42`, `-3.5`, `1e3` and `0x10` pass. Empty text, `abc`, `Infinity` and `NaN` do not. | `"n" must be a number` |
| `boolean` | `true`, `yes`, `on`, `1`, `false`, `no`, `off`, `0`, case-insensitive. | `"fast" must be true or false` |

`validate` runs after conversion. You get a real `number` or `boolean`. Annotate the parameter to keep inference happy: `validate: (v: string) => …`. A thrown exception is not caught.

### Option syntax

| Form | Meaning |
| --- | --- |
| `--name value` | Long option. The next token is consumed as the value, whatever it looks like. |
| `--name=value` | Inline value. Everything after the first `=` is the value, so `--q=a=b` gives `a=b`. |
| `-l value`, `-l=value` | Short alias, declared with `short`. |
| `--fast` | A boolean option with no inline value is set to `true`. It does not consume the next word. |
| `--fast=false` | A boolean with an explicit value. |
| `--` | Ends option parsing. Every later word is positional, even `--raw`. |
| `"--raw"` | A quoted token is never an option. It is a positional word. |

How the parser tells an option from a word:

- A token is an option only if it matches `-` or `--` followed by a character that is not a digit, whitespace or `-`. So `-5`, `-1.5` and `-` are plain words and negative numbers work as values (`--n -5` and `n=-5` also work).
- Short options are single letters only. `-lfr` and combined flags like `-fx` are not supported. They are reported as `unknown option`.
- There is no `--no-flag` form. Use `--flag=false`.
- `--fast false` sets `fast` to `true` and then treats `false` as a positional word.
- Repeating an option keeps the last value.
- Options and positionals may be mixed freely: `Hello -l fr World` gives `text = "Hello World"`.

Positional rules: positionals are filled in declaration order. A non-`rest` positional takes exactly one word. A `rest` positional takes all remaining positional words joined with single spaces. The joined text is converted and validated once. A word with no positional left to take it is an error, `unexpected argument "x"`.

## How the adapter routes a query

For a query, the adapter tokenizes the raw text and routes it through the command tree. The first matching rule applies:

| Situation | Example | Result |
| --- | --- | --- |
| Empty or whitespace-only query | `` | One row per top-level command (title = name, subtitle = description). In hybrid mode your `search` rows follow them. |
| The last word is a half-typed command name | `tr` | The matching commands as rows, with a parent prefix inside nested trees (`memo add`). In hybrid mode `search` is **not** called. |
| The first word is not a command, and no command name starts with it | `nothing here` | Hybrid: `search` runs with the whole query. Command-only: a `COMMAND_NOT_FOUND` error row (`Unknown command "nothing"`, hint `try one of the commands below`) followed by the command list. |
| The first word is a command | `translate Hi` | The rest is parsed against the command's `args`. See below. |

Details:

- A word that exactly names a command is always a command, even with no trailing space. `memo` is the `memo` command with no arguments. `tr` is only a partial match, because it is not a full name.
- The partial rule applies only while the user is typing the last word (no trailing space). `memo a` lists `memo add`. `memo a ` (with a space) goes to the `memo` command, and `a` is parsed as its argument.
- A command whose arguments are free text can be hijacked by a prefix match inside its own subcommands. If `memo` has a subcommand `add`, then `memo a` offers `memo add`.
- Hybrid mode never runs `search` for a half-typed command name. Typing `tr` shows `translate`, not free-text results for "tr".

### What a found command produces

After the command is found, the remaining tokens are parsed (see [ParseResult](#parseresult)). The adapter then acts on the status:

| Status | Condition | Rows |
| --- | --- | --- |
| `invalid` | Any conversion, validation, unknown-option or unexpected-argument error | One row per error: title = message, subtitle = `path` plus ` --arg` when the error is about one argument (for example `translate --lang`). `search` and `suggest` are not called. |
| `incomplete` | A required argument is missing, or an option has no value yet | If the command has subcommands and nothing was typed after its name: the subcommand list. Otherwise `suggest(...)` when defined. Otherwise one default row `path <firstMissing>` with the description as subtitle. |
| `valid` | Everything parsed | `search(...)` when defined. Otherwise the subcommand list. A valid command with neither `search` nor subcommands yields no rows. |

A command with subcommands and no `search` is therefore a pure grouping node. Typing its name lists its children.

::: tip Empty query in hybrid mode
On an empty query your `search` rows follow the command rows. Any answer shape works: sectioned answers are flattened, with each row's `section` set from its section title.
:::

### Nested commands

`commands` builds a tree. Routing walks as deep as the words match exact names. Only the deepest command's `args` are parsed, so arguments are not inherited from the parent. `path` is the chain of names.

```ts
const add = defineCommand({
  name: 'add',
  args: { text: { type: 'string', positional: true, required: true, rest: true } },
  search: ({ values }) => [row({ title: `Add ${values.text}` })],
})
const list = defineCommand({ name: 'list', search: () => [row({ title: 'All memos' })] })
const memo = defineCommand({ name: 'memo', description: 'Memos', commands: [add, list] })

defineExtension({ name: 'memo', commands: [memo] })
```

| Query | Result |
| --- | --- |
| `` | `memo` |
| `memo` | `memo add`, `memo list` |
| `memo a` | `memo add` (partial) |
| `memo add Hello World` | `add.search` with `values.text = "Hello World"`, `path = ['memo', 'add']` |
| `memo add` | default row `memo add <text>` (or `add.suggest`) |
| `memo zzz` | `memo` has no args, so an error row `unexpected argument "zzz"` |

## The tokenizer

`tokenize(input)` splits a query into tokens and never throws. It returns:

| Field | Meaning |
| --- | --- |
| `tokens` | `{ value, start, end, quoted }[]`. `start` and `end` are offsets in UTF-16 code units of the raw input. `quoted` is true if any part of the token was quoted. |
| `trailingSpace` | The query ends in whitespace outside a quote, so the last token is finished. |
| `unclosedQuote` | A quote was opened and never closed. |

Rules:

- Tokens are separated by Unicode whitespace (`\s`), including full-width spaces.
- `"…"` and `'…'` group words. The quotes are removed. Quotes may appear mid-word: `ab"c d"e` is one token `abc de`. An empty pair `""` produces an empty, quoted token.
- Inside double quotes, `\` escapes the next character (`"say \"hi\""`). Inside single quotes a backslash is literal.
- Outside quotes, `\` escapes the next character, so `a\ b` is one token. A trailing lone backslash is kept literally.
- `--` is not special to the tokenizer. The parser handles it.
- Unicode is untouched: `こんにちは 世界` gives two tokens.
- An **unclosed quote** does not fail. The text typed so far becomes the last token, `unclosedQuote` is `true` and `trailingSpace` is `false`. The adapter treats it as unfinished typing. Since `parseArgs` ignores `unclosedQuote`, you only see the effect through `trailingSpace`.
- Because a query ending in whitespace has `trailingSpace = true`, `a\ ` (escaped space at the end) also reports `true`. It is a harmless edge case.

```ts
import { tokenize } from '@dupin/framework'

tokenize('a "b c" d\\ e').tokens.map((t) => t.value) // ['a', 'b c', 'd e']
tokenize("it's").unclosedQuote                       // true
tokenize('こんにちは 世界 ').trailingSpace             // true
tokenize('   ').tokens                               // []
```

## ParseResult

`parseArgs(schema, tokens, trailingSpace = true)` returns one of three results.

```ts
type ParseResult<T> =
  | { status: 'valid'; values: T }
  | { status: 'incomplete'; partial: Partial<T>; missing: string[] }
  | { status: 'invalid'; errors: ValidationError[] }

interface ValidationError { code: FrameworkErrorCode; arg?: string; message: string }
```

- **`valid`**: all required arguments are present. `values` includes defaults for omitted arguments.
- **`incomplete`**: the user simply has not finished. This is never an error. It happens in three cases:
  1. A required argument has no value and no default.
  2. An option is the last token and has no value yet (`--lang`). The option's name is in `missing`.
  3. The last token is a prefix of a real long option and has no trailing space (`--la` waits for `lang`). The prefix is not resolved. With a following word or a trailing space it becomes an `unknown option` error.
- **`invalid`**: at least one error. `code` is always `INVALID_ARGUMENT`. Errors are collected, not thrown, and take priority over `incomplete`. The possible messages are `"x" must be a number`, `"x" must be true or false`, your `validate` message, `unknown option "--nope"` and `unexpected argument "x"`.

Defaults are applied only when there are no errors. The `trailingSpace` flag matters only for the "still typing an option name" decision. It defaults to `true`, meaning "finished".

`validate` is **not** run for a boolean flag given without a value (`--fast`), because that sets `true` directly. It is run for `--fast=yes`.

## Parsing and routing outside the adapter

`tokenize` and `parseArgs` are exported from `@dupin/framework`, together with the types `ArgSchema`, `ArgSpec`, `ParseResult` and `ValidationError`. You can use them for your own parsing (for example inside an action):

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

parse('Hello World')            // { status: 'valid', values: { text: 'Hello World', lang: 'ja' } }
parse('Hi --lang=de --fast -- --raw')
                                // valid: { text: 'Hi --raw', lang: 'de', fast: true }
parse('')                       // incomplete, missing: ['text']
parse('Hello --lang')           // incomplete, missing: ['lang']
parse('x --n abc')              // invalid: errors[0].arg === 'n'
```

`route` and the `Token`, `Tokenized` and `Route` types are exported too, for tools that need the same routing as the adapter.

## Definition-time validation

`defineCommand` throws a `FrameworkError` with code `INVALID_ARGUMENT` when the module loads, so mistakes fail fast in `dupin-fw build` and in tests:

| Check | Message |
| --- | --- |
| Name does not match the name pattern (empty, leading `-`, whitespace, quote, backslash) | `invalid command name "-x"` |
| Two subcommands share a name | `duplicate subcommand "list" in "a"` |
| A `short` is not exactly one character, or two arguments in one command share a `short` | `invalid or duplicate short alias for "x"` |

Top-level command names are not checked for duplicates. The first one wins.

## The `emptyQuery` manifest flag

Dupin calls `search` with an empty query only if the manifest sets `emptyQuery: true`. Without it the command list never appears when the user has typed only the keyword. Set it in `package.json`:

```json
{ "dupin": { "keyword": "tr", "title": "Translator", "emptyQuery": true } }
```

`manifestFromExtension(ext, init)` sets `emptyQuery: true` automatically when the extension has commands, unless `init.emptyQuery` says otherwise. `validateManifest` emits an `empty-query` warning when an extension with commands has no `emptyQuery: true`. The `dupin-fw` CLI does not edit a hand-written `package.json`.

## Errors and how they surface

| Where | What happens |
| --- | --- |
| Parse problems | Rows (see the table above). No exception is involved. |
| Unknown command in command-only mode | One `COMMAND_NOT_FOUND` row followed by the command list. |
| `FrameworkError` thrown inside `search` or `suggest` | Becomes one row: title = message (clipped to 500 UTF-8 bytes, whitespace collapsed), subtitle = `hint` when present. |
| Any other error (including `row()`'s `RangeError` for oversized fields) | Propagates, and Dupin reports it. |
| Using `sdk` with no `host` passed to `createAdapter` | `UNSUPPORTED_API` row. |

`MISSING_ARGUMENT` is raised by `defineView`, `defineAction` and form payload checks, never by command parsing.

## Dupin runtime constraints

- Each `search` call runs in a fresh JavaScript engine. Module-level variables do not persist, so keep state in `storage` or preferences.
- `search` has a 2-second budget. Slow network calls in `search` risk being cut off. Prefer `suggest` for guidance and keep valid-input handlers fast.
- At most 50 rows, 256 KiB in total. Titles are one line of at most 512 bytes. `row()` checks this and throws a `RangeError` on violations.
- QuickJS: no `TextEncoder`, timers, `console` or `Intl`. Do not use them in handlers or in `validate`.
- Handlers run on every keystroke, so they must only read. Do writes in actions.

## Testing commands

`createTestClient` runs the real adapter against a mock host. `client.search(q)` returns rows with sections flattened, and `client.searchRaw(q)` returns the answer as-is. This is `examples/translator/tests/extension.test.ts`:

```ts
import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

const http = {
  'https://api.mymemory.translated.net/get?q=Hello%20World&langpair=en|ja': {
    json: { responseData: { translatedText: 'こんにちは世界' } },
  },
}

test('valid, incomplete and invalid input', async () => {
  const client = createTestClient(extension, { http })
  expect((await client.search('translate Hello World'))[0]?.title).toBe('こんにちは世界')
  expect((await client.search('translate'))[0]?.title).toBe('translate <text>')
  expect((await client.search('translate Hi -l english'))[0]?.title).toBe('language must be a two-letter code')
  expect((await client.search('')).map((r) => r.title)).toEqual(['translate'])
})
```

Pass `preferences` to `createTestClient` to test preference-dependent behaviour. `client.host.requests` records HTTP calls, which lets you assert that incomplete and invalid input did not hit the network. For finer-grained tests, call `tokenize` and `parseArgs` directly (see `tests/unit/command.test.ts`). The test client does not read your manifest, so it shows the command list on an empty query regardless of `emptyQuery`.

## Gotchas

- `search` is the "valid" handler and `suggest` is the "unfinished" handler. `suggest` has no `values`.
- `prefs` in command handlers is raw. Use `definePreferences(...).parse(prefs)`.
- `--flag value` does not set a boolean to `value`. Write `--flag=false`.
- Negative numbers work (`-5`). Quoted words are never options. After `--` nothing is.
- Add `as const` to a schema you pass to standalone `parseArgs` so literal types are kept (`defineCommand` already does this).
- A required argument with a `default` can never be missing. The default fills it.
- `description` on an argument is currently documentation only.
- In hybrid mode a half-typed command name hides free-text results. Choose command names that do not collide with common search words.
- Empty-query `search` must return an array in hybrid mode (see the warning above).

## See also

- [Actions](actions.md) for running side effects from rows
- [Views and forms](views-and-forms.md) for pages opened from rows
- [Testing](testing.md) for the full test client
- [API overview](api.md)
