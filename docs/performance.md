# Performance

Measured on macOS (Apple silicon), Bun 1.4.5, Dupin 0.1.0. Numbers are from one machine and one run each; treat them as
orders of magnitude, not guarantees. Reproduce with `bun run bench` and the commands below.

## On the Dupin runtime

Dupin evaluates a fresh engine for every call, so per-query cost is dominated by loading the bundle. Measured with
`dupin ext run <dir> --query "the quick brown fox jumps over the lazy dog"` (40 runs after a warm-up; each run also
starts the extension host, so the absolute time is mostly process start):

| Extension | median | p95 |
| --- | ---: | ---: |
| raw SDK word-count (`word-count-js`, 0.2 KB) | 23.3 ms | 24.9 ms |
| framework word-count (migrated, 7.5 KB unminified) | 25.0 ms | 27.8 ms |
| **difference** | **+1.7 ms** | **+2.9 ms** |

This misses the spec's "+1 ms at p95" target for the **cold, per-call** path on Dupin. The extra time is compiling and
evaluating the bundled framework code (7.5 KB unminified versus 0.2 KB); `dupin-fw build` minifies, which
shrinks it. Memory use on Dupin was **not measured**.

## In-process (Bun, warm)

`bun run bench`: adapter overhead around a word-count `search`, 20,000 calls — about **0.25 µs** at p50 and p95
over calling the same logic directly. Parsing a typical command line (`tokenize` + `parseArgs`) stays under 1 ms at p95
(asserted in `tests/unit/tooling.test.ts`).

## Bundle size

The whole public runtime API minified is under 30 KiB (asserted in `tests/unit/tooling.test.ts`). A single-feature
bundle is much smaller; tree shaking removes what you do not import.
