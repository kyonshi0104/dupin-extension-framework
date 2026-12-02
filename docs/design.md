# Design Notes

`@dupin/framework` is shaped directly by the constraints of Dupin's extension runtime (`apiVersion: 5`):

- **Fresh engine per call:** Module-level state does not persist across invocations; state travels explicitly through `ctx.state`, `cursor`, and `storage`.
- **Serializable actions:** Row actions reference an `actions` property name (`[A-Za-z0-9_$]{1,64}`) plus JSON `data` (up to 4 KiB). `action.with(payload)` serializes to `{ run, data }` rather than carrying a closure.
- **Named exports:** Dupin loads named exports (`search`, `items`, `views`, `actions`, `events`, `filters`), never a `default` export. `createAdapter` produces these exports, and `dupin-fw build` generates the entry module.
- **Minimal runtime globals:** `SearchContext` only provides `{ limit }`, and QuickJS has no `AbortSignal`, timers, or `console`. The framework therefore omits `signal` and `logger`.
- **Static capabilities:** Permissions are declared in `package.json` and enforced by Dupin's consent model; the framework does not infer or grant them.
- **Single-file ESM bundles:** Bundles must be one ES module with only `'dupin'` external and no Node built-ins (`Bun.build` with `target: 'browser'`, `format: 'esm'`, `external: ['dupin']`).

## Key design decisions

- **Built-in flat schema:** Uses a lightweight schema (`string`, `number`, `boolean`, `required`, `default`) instead of Standard Schema or external validation libraries. With 4 KiB JSON payloads, a general-purpose validator would be larger than the entire framework runtime.
- **Custom query parser:** Roughly 150 lines tailored to launcher UX, where incomplete input is handled as `incomplete` (triggering suggestions) rather than a parse error.
- **Independent CLI (`dupin-fw`):** Complements `dupin ext` by bundling with Bun and generating the adapter entry, while emitting the exact single-ESM format Dupin expects.
- **Flat action namespace:** Action names serve as their IDs and must be unique per extension; duplicates throw `DUPLICATE_ACTION` during `createAdapter`.
- **Explicit host injection (`sdk`):** Handlers receive the `dupin` host module as `sdk` rather than importing `'dupin'` directly, enabling `createTestClient` to run under Bun without Dupin.
- **Scoped plugin context typing:** Plugin `context()` fields are inferred in free-text `search` and merged at runtime into commands, actions, and views.
- **Bundle size budget:** The entire public runtime API minifies to under 30 KiB (enforced by `tests/unit/tooling.test.ts`). Command parsing code is attached to `defineCommand` so extensions without commands tree-shake it out.
