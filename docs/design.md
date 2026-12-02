# Design Notes

`@dupin/framework` is shaped directly by the constraints of Dupin's extension runtime (`apiVersion: 5`):

- **Fresh engine per call:** Module-level state does not persist across invocations; state travels explicitly through `ctx.state`, `cursor`, and `storage`.
- **Serializable actions:** Row actions reference an `actions` property name (`[A-Za-z0-9_$]{1,64}`) plus JSON `data` (up to 4 KiB). `action.with(payload)` serializes to `{ run, data }` rather than carrying a closure.
- **Named exports:** Dupin loads named exports (`search`, `items`, `views`, `actions`, `events`, `filters`), never a `default` export. `createAdapter` produces these exports, and `dupin-fw build` generates the entry module.
- **Minimal runtime globals:** `SearchContext` only provides `{ limit }`, and QuickJS has no `AbortSignal`, timers, or `console`. The framework therefore omits `signal` and `logger`.
- **Static capabilities:** Permissions are declared in `package.json` and enforced by Dupin's consent model; the framework does not infer or grant them.
- **Single-file ESM bundles:** Bundles must be one ES module with only `'dupin'` external and no Node built-ins Any import of a built-in, including subpaths such as `fs/promises`, fails the build. `bun build --target=browser --format=esm --external dupin` is verified to keep named exports.

## Decisions on the open design questions

- **Built-in flat schema:** Uses a lightweight schema (`string`, `number`, `boolean`, `required`, `default`) instead of Standard Schema or external validation libraries. With 4 KiB JSON payloads, a general-purpose validator would cost more bytes than the whole framework. Revisit if users need richer types.
- **Custom query parser:** Roughly 150 lines tailored to launcher UX, where incomplete input is handled as `incomplete` (triggering suggestions) rather than a parse error. Gunshi and Commander parsers have no notion of unfinished input.
- **Independent CLI (`dupin-fw`):** Complements `dupin ext` by bundling with Bun (`dupin ext build` uses Rolldown) and generating the adapter entry; both emit the same single-ESM shape.
- **Flat action namespace:** Action names serve as their IDs and must be unique per extension; duplicates throw `DUPLICATE_ACTION` during `createAdapter`.
- **Explicit host injection (`sdk`):** Handlers receive the `dupin` host module as `sdk` rather than importing `'dupin'` directly, enabling `createTestClient` to run under Bun without Dupin. The `logger` and `signal` from the original design notes (section 9) are not exposed because the runtime offers neither.
- **Scoped plugin context typing:** Plugin `context()` fields are typed in `search` only; commands, actions, and views receive the merged fields at runtime.
- **Bundle size budget:** The entire public runtime API minifies to under 30 KiB (enforced by `tests/unit/tooling.test.ts`). Command parsing code is attached to `defineCommand` so extensions without commands tree-shake it out.
