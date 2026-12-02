# Design notes

Constraints taken from the Dupin runtime (apiVersion 5) that shape the framework:

- Every call runs in a fresh engine. Module state is not shared; state travels through `ctx.state`, `cursor` and `storage`.
- `run` actions are an `actions` property name (`[A-Za-z0-9_$]{1,64}`) plus JSON `data` (4KiB). `action.with(payload)` therefore serializes to `{ run, data }` and never carries a function.
- The entry module uses named exports (`search`, `items`, `views`, `actions`, `events`, `filters`), never `default`. `createAdapter` produces them.
- `SearchContext` is `{ limit }`. There is no AbortSignal, timer or console, so the framework does not expose `signal` or `logger`.
- Capabilities are declared statically in `package.json`; the framework does not grant or infer them.
- Bundles must be a single ESM file with only `dupin` external and no Node built-ins (any import of a built-in, including subpaths such as `fs/promises`, fails the build). `bun build --target=browser --format=esm --external dupin` is verified to keep named exports.

## Decisions on the open design questions

- **Schema**: a small built-in schema (`string`/`number`/`boolean`, `required`, `default`) instead of Standard Schema. Payloads are 4 KiB JSON, so a validator library would cost more bytes than the whole framework. Revisit if users need richer types.
- **Query parser**: custom, about 150 lines; Gunshi/Commander parsers have no notion of unfinished input.
- **Distribution**: an independent package; `dupin-fw` complements `dupin ext` (it uses Bun to bundle, `dupin ext build` uses Rolldown; both emit the same single-ESM shape).
- **Action IDs**: the action name is the ID and must be unique per extension; duplicates throw `DUPLICATE_ACTION` at adapter creation.
- **Context**: `logger` and `signal` from the original design notes (section 9) are not exposed because the runtime offers neither. `sdk` is the explicit `host` module.
- **Plugin context** is typed in `search` only; commands, actions and views receive the merged fields at runtime.
- **Bundle size**: the whole public runtime API minifies to under 30 KiB (enforced in `tests/unit/tooling.test.ts`).
