# Compatibility

| Framework | Dupin | SDK apiVersion | Verified with |
| --- | --- | --- | --- |
| 0.1.x | 0.1.x | 5 | `dupin ext check` and `dupin ext test` on all examples (macOS) |

The framework consumes only the documented SDK. SDK types are vendored in `vendor/dupin.d.ts`
(`bun run sync-sdk` refreshes them). Dupin runs extensions on macOS only.

## Not supported by Dupin (so not exposed)

- `AbortSignal`, timers, debounce, `console`, `Intl`, `TextEncoder` — absent from the extension runtime.
- String and secret preferences — Dupin has `checkbox`, `select`, `number`. Keep secrets out of preferences.
- In-memory state across calls — every call runs in a fresh engine; use `state`, `cursor` or `storage`.
- Manifest generation of capabilities from usage — permissions are declared and consented to explicitly; `validateManifest` only checks consistency.
