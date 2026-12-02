# Performance

Measured on macOS (Apple silicon), Bun 1.4.5, Dupin 0.1.0, one machine. Numbers vary run to run (see the noise note);
treat them as orders of magnitude. Reproduce with `bun run bench` and the commands below.

## On the Dupin runtime

Dupin evaluates a fresh engine for every call, so per-query cost is dominated by loading the bundle. Measured with
`/usr/bin/time -l dupin ext run <dir> --query "the quick brown fox jumps over the lazy dog"`: 60 runs per extension
after a warm-up, the two extensions interleaved to reduce drift. Each run also starts the extension host, so the absolute
time is mostly process start.

| Extension | bundle | median | p95 | peak RSS (median) |
| --- | ---: | ---: | ---: | ---: |
| raw SDK word-count (`word-count-js`) | 0.2 KB | 26.4 ms | 29.9 ms | 18.6 MiB |
| framework word-count (migrated) | 4.6 KB min | 27.5 ms | 29.4 ms | 19.1 MiB |
| **difference** | | **+1.1 ms** | **−0.5 ms** | **+0.5 MiB** |

**Noise:** an earlier, non-interleaved run of the same comparison (before the command runtime was split out and the entry
was generated, 7.5 KB bundle) gave +1.7 ms at the median and +2.9 ms at p95. Run-to-run spread on this machine is a couple of
milliseconds, larger than the spec's +1 ms p95 budget, so this measurement can show the added cost is of the order of 1 ms,
not that it is below 1 ms. The overhead is the compile and evaluation of the bundled framework code, which is why the bundle
only contains what the extension uses (commands, for instance, are bundled only by extensions that define a command).
The peak RSS is of the `dupin ext run` process, not of Dupin's long-lived extension host.

## In-process (Bun, warm)

`bun run bench`: adapter overhead around a word-count `search`, 20,000 calls — about **0.25 µs** at p50 and p95 over
calling the same logic directly. Parsing a typical command line (`tokenize` + `parseArgs`) stays under 1 ms at p95
(asserted in `tests/unit/tooling.test.ts`).

## Bundle size

The whole public runtime API minified is under 30 KiB (asserted in `tests/unit/tooling.test.ts`). Example bundles are
4.6–11 KB minified.
