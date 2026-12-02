# Migration report

Four existing Dupin extensions (from `examples/extensions` in the Dupin repository, apiVersion 5) were ported to the
framework in [`migrations/`](../migrations). Each port is verified by replaying the **original extension's own
fixtures** against the migrated bundle with the real `dupin ext test`, so identical outcomes (rows, actions, effects,
toasts, storage) are checked by Dupin itself, not by this repository.

| Extension | Fixtures replayed | Original passes | Migrated passes |
| --- | ---: | :---: | :---: |
| word-count (`word-count-js`) | 1 (written for this report) | yes | yes |
| notes (`notes-js`) | 1 | yes | yes |
| port | 5 | yes | yes |
| proc | 4 | yes | yes |

`bun run test:contract` repeats this check; `bun run loc` regenerates the size table.

## Size

| Extension | Raw SDK (lines) | Framework: logic | Framework: entry | Lines | Characters |
| --- | ---: | ---: | ---: | ---: | ---: |
| word-count | 8 | 9 | 5 | +75% | 119% |
| notes | 133 | 140 | 7 | +11% | 18% |
| port | 119 | 90 | 6 | -19% | -1% |
| proc | 250 | 176 | 7 | -27% | -5% |

Lines are non-blank, non-comment source lines of the extension (the migrated entry file is shown separately and included
in the change). Characters are counted after dropping comments and collapsing whitespace, so formatting style does not matter.

**The spec's goal of a 30% reduction was not met on these extensions.** They are logic-heavy (parsers, process rules,
form handling), which the framework does not replace; for tiny extensions the entry file and the
`createAdapter` call add code. What the ports gained instead:

- action payloads, view state and form values are typed and validated (a wrong payload is a compile error, a bad one a toast);
- action and view names are no longer stringly-typed across rows, `actions` and `views`;
- the logic runs under `createTestClient` without Dupin (the original `proc` could only be exercised through fixtures);
- duplicate action names fail at start-up.

## Framework changes found by migrating

- `action.with()` omits `data` for actions without input, as hand-written rows do (the `proc` fixtures caught `data: {}`).
- Dupin's runtime has no `TextEncoder` (found earlier, by loading an example in Dupin).

## Not migrated

`repo` (477 lines), `audio`, `window-management` and `change-case` were not ported.
