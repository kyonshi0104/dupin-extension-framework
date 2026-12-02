# Migration Report

All eight extensions from `examples/extensions` in the upstream Dupin repository (`apiVersion: 5`) were ported to `@dupin/framework` under [`migrations/`](../migrations). Each port is verified by replaying the **original extension's unmodified fixtures** against the migrated bundle using `dupin ext test`, confirming identical outcomes (rows, actions, effects, toasts, and storage).

| Extension | Fixtures replayed | Original passes | Migrated passes | Notes |
| --- | ---: | :---: | :---: | --- |
| word-count (`word-count-js`) | 1 (added for this report) | yes | yes | |
| notes (`notes-js`) | 1 | yes | yes | Forms as raw `View`s, typed save/remove actions |
| port | 5 | yes | yes | |
| proc | 4 | yes | yes | |
| window-management | 6 | yes | yes | Scalar action payload |
| audio | 8 | yes | yes | |
| change-case | 2 | yes | yes | Bundled npm dependency |
| repo | 2 | yes | yes | Preferences migrated to `definePreferences` |

Run `bun run test:contract` to re-run all checks, and `bun run loc` to regenerate the size comparison table.

## Code size comparison

| Extension | Raw SDK (lines) | Framework: logic | Framework: entry | Lines | Characters |
| --- | ---: | ---: | ---: | ---: | ---: |
| word-count | 8 | 9 | 0 | +13% | +23% |
| notes | 133 | 140 | 0 | +5% | +11% |
| port | 119 | 90 | 0 | -24% | -7% |
| proc | 250 | 176 | 0 | -30% | -8% |
| window-management | 145 | 106 | 0 | -27% | -3% |
| audio | 196 | 142 | 0 | -28% | -4% |
| change-case | 41 | 36 | 0 | -12% | -13% |
| repo | 439 | 442 | 0 | +1% | +7% |

Line counts measure non-blank, non-comment source lines. Entry lines are `0` because `dupin-fw build` generates the entry module. Character counts strip comments and collapse whitespace so formatting differences do not skew results.

**The original target of a 30% code reduction was not met.** Only `proc` reaches −30% by lines, and by characters no port goes below −13% while three grew slightly. These extensions are dominated by domain logic (parsers, process/window rules, Git scanning) that a framework does not eliminate, and for tiny extensions the `defineExtension` wrapper offsets the removed entry file. The practical benefits gained across all eight ports were:

- Typed and validated action payloads, view state, and form values.
- Compile-time checking of action and view names across rows, `actions`, and `views`.
- Fast unit testing via `createTestClient` without launching Dupin.
- Startup detection of duplicate action and view names.
- Single-source preference declarations (`definePreferences`) validated against `package.json`.

## Framework improvements driven by the migrations

- `action.with()` omits `data` when an action has no `input` schema (caught by `proc` fixtures comparing action payloads).
- Added `defineAction({ scalar })` for actions whose entire `data` is a single primitive value (needed by `window-management`).
- Added automatic entry generation to remove 5–7 lines of entry boilerplate per extension, and ensured command parsing code is tree-shaken out when unused.
- Replaced `TextEncoder` with a manual UTF-8 byte counter (`byteLength`) after verifying QuickJS lacks `TextEncoder`.
