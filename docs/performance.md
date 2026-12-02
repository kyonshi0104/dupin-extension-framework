# Performance

Measured on macOS (Apple silicon) with Bun 1.4.5 and Dupin 0.1.0 on a single machine. Numbers vary across runs; treat them as orders of magnitude. Reproduce the in-process benchmark with `bun run bench`.

## On the Dupin runtime

Because Dupin starts a fresh QuickJS engine for every call, per-query latency is dominated by loading and evaluating the bundle. Measured via `/usr/bin/time -l dupin ext run <dir> --query "the quick brown fox jumps over the lazy dog"` with 60 interleaved runs per extension after warm-up (absolute times include extension host process startup):

| Extension | Bundle | Median | p95 | Peak RSS (median) |
| --- | ---: | ---: | ---: | ---: |
| Raw SDK word-count (`word-count-js`) | 0.2 KB | 26.4 ms | 29.9 ms | 18.6 MiB |
| Framework word-count (migrated) | 4.6 KB min | 27.5 ms | 29.4 ms | 19.1 MiB |
| **Difference** | | **+1.1 ms** | **−0.5 ms** | **+0.5 MiB** |

**Extended run** (300 interleaved runs per extension after warm-up, with bootstrap 95% confidence intervals for the difference):

| Metric | Raw SDK | Framework | Difference (95% CI) |
| --- | ---: | ---: | --- |
| Median | 25.55 ms | 26.44 ms | **+0.88 ms** (+0.65 to +1.19) |
| p95 | 33.70 ms | 37.24 ms | +3.55 ms (−6.57 to +9.69) |

Cold per-call overhead is approximately **+0.9 ms at the median**. **The p95 target is not demonstrated:** run-to-run tail latency variance produces a ±8 ms confidence interval, which neither confirms nor rules out a +1 ms p95 difference. Overhead comes primarily from compiling and evaluating the bundled framework code, which is why unused subsystems (such as command parsing) are tree-shaken out.

**Extension host memory:** Sampled with `ps` during `dupin ext run` (40 runs each): raw SDK `word-count` 105.3 MiB median vs. framework `word-count` 106.8 MiB median (about **+1.5 MiB**).

## In-process (Bun, warm)

`bun run bench` measures adapter overhead around a word-count `search` over 20,000 calls: approximately **0.25 µs** at p50 and p95 compared to calling the function directly. Command parsing (`tokenize` + `parseArgs`) stays well under 1 ms at p95 (asserted in `tests/unit/tooling.test.ts`).

## Bundle size

The entire public runtime API minifies to under 30 KiB (enforced by `tests/unit/tooling.test.ts`). Example extension bundles range from 4.6 KB to 11 KB minified.
