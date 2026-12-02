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

**Rigorous run** (300 interleaved runs per extension after a warm-up, bootstrap 95% confidence intervals of the
difference; the 60-run table above is the earlier, coarser measurement):

| | raw SDK | framework | difference (95% CI) |
| --- | ---: | ---: | ---: |
| median | 25.55 ms | 26.44 ms | **+0.88 ms** (+0.65 to +1.19) |
| p95 | 33.70 ms | 37.24 ms | +3.55 ms (−6.57 to +9.69) |

The cost on the cold, per-call path is about **0.9 ms at the median**, which is inside the original +1 ms budget only
barely and only at the median. **The p95 target is not demonstrated:** tail latency on this machine varies by several
milliseconds between runs, so the p95 difference has a confidence interval roughly ±8 ms wide and neither confirms nor
rules out +1 ms. The overhead is the compile and evaluation of the bundled framework code, which is why the bundle only
contains what the extension uses (commands, for instance, are bundled only by extensions that define a command). The peak
RSS above is of the `dupin ext run` process.

**Extension host memory** (sampled with `ps` while `dupin ext run` executed, 40 runs each; the `--extension-host` process was
seen in every run): raw SDK word-count 105.3 MiB median, framework word-count 106.8 MiB, so about **+1.5 MiB**.

## In-process (Bun, warm)

`bun run bench`: adapter overhead around a word-count `search`, 20,000 calls — about **0.25 µs** at p50 and p95 over
calling the same logic directly. Parsing a typical command line (`tokenize` + `parseArgs`) stays under 1 ms at p95
(asserted in `tests/unit/tooling.test.ts`).

## Bundle size

The whole public runtime API minified is under 30 KiB (asserted in `tests/unit/tooling.test.ts`). Example bundles are
4.6–11 KB minified.
