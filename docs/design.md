# Design notes

Constraints taken from the Dupin runtime (apiVersion 5) that shape the framework:

- Every call runs in a fresh engine. Module state is not shared; state travels through `ctx.state`, `cursor` and `storage`.
- `run` actions are an `actions` property name (`[A-Za-z0-9_$]{1,64}`) plus JSON `data` (4KiB). `action.with(payload)` therefore serializes to `{ run, data }` and never carries a function.
- The entry module uses named exports (`search`, `items`, `views`, `actions`, `events`, `filters`), never `default`. `createAdapter` produces them.
- `SearchContext` is `{ limit }`. There is no AbortSignal, timer or console, so the framework does not expose `signal` or `logger`.
- Capabilities are declared statically in `package.json`; the framework does not grant or infer them.
- Bundles must be a single ESM file with only `dupin` external and no Node built-ins. `bun build --target=browser --format=esm --external dupin` is verified to keep named exports.
