# Migration report

All eight extensions in `examples/extensions` of the Dupin repository (apiVersion 5) were ported to the framework in
[`migrations/`](../migrations). Each port is verified by replaying the **original extension's own fixtures** against the
migrated bundle with the real `dupin ext test`, so identical outcomes (rows, actions, effects, toasts, storage) are
checked by Dupin itself, not by this repository.

| Extension | Fixtures replayed | Original passes | Migrated passes | Notes |
| --- | ---: | :---: | :---: | --- |
| word-count (`word-count-js`) | 1 (written for this report) | yes | yes | |
| notes (`notes-js`) | 1 | yes | yes | forms as raw `View`s, typed save/remove actions |
| port | 5 | yes | yes | |
| proc | 4 | yes | yes | |
| window-management | 6 | yes | yes | scalar action payload |
| audio | 8 | yes | yes | |
| change-case | 2 | yes | yes | npm dependency bundled |
| repo | 2 | yes | yes | logic carried over almost as is; preferences from `definePreferences` |

`bun run test:contract` repeats the check; `bun run loc` regenerates the size table.

## Size

| Extension | Raw SDK (lines) | Framework: logic | Framework: entry | Lines | Characters |
| --- | ---: | ---: | ---: | ---: | ---: |
| word-count | 8 | 9 | 0 | +13% | 23% |
| notes | 133 | 140 | 0 | +5% | 11% |
| port | 119 | 90 | 0 | -24% | -7% |
| proc | 250 | 176 | 0 | -30% | -8% |
| window-management | 145 | 106 | 0 | -27% | -3% |
| audio | 196 | 142 | 0 | -28% | -4% |
| change-case | 41 | 36 | 0 | -12% | -13% |
| repo | 439 | 442 | 0 | +1% | 7% |

Lines are non-blank, non-comment source lines of the extension. The migrated packages have no entry file: `dupin-fw build`
generates it. Characters are counted after dropping comments and collapsing whitespace, so formatting style does not matter.

**The original goal of a 30% reduction was not met.** By lines only `proc` reaches −30%, and by characters nothing gets
below −13% while three of eight grew. These extensions are logic-heavy (parsers, process and window rules, git scanning),
which the framework does not replace; for tiny extensions the `defineExtension` wrapper and imports cost about what the
hand-written entry did. What the ports gained instead:

- action payloads, view state and form values are typed and validated (a wrong payload is a compile error, a bad one a toast);
- action and view names are no longer stringly-typed across rows, `actions` and `views`;
- the logic runs under `createTestClient` without Dupin (the originals could only be exercised through fixtures);
- duplicate action names fail at start-up;
- preferences are declared once (`definePreferences`) and checked against `package.json` by `validateManifest`.

## Framework changes found by migrating

- `action.with()` omits `data` for actions without input, as hand-written rows do (the `proc` fixtures caught `data: {}`).
- Actions whose `data` is one bare value (`window-management`) needed `defineAction({ scalar })`.
- The generated entry removed the hand-written `main.ts` (5-7 lines each), and command code is bundled only by extensions that use commands.
- Dupin's runtime has no `TextEncoder` (found earlier, by loading an example in Dupin).
