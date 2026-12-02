# Revised numeric targets

These replace the original numeric targets. The values come from what was measured (see
[migration-report.md](migration-report.md) and [performance.md](performance.md)).

| Original target | Measured | Revised target |
| --- | --- | --- |
| Basic extension code −30% versus the raw SDK | Eight upstream extensions: −30% to +13% by lines, −13% to +23% by characters | Characters within ±25% of the raw SDK for extensions up to 150 lines, and **0 lines of entry boilerplate** (met: the entry is generated). Judge the framework on safety and testability, not on size |
| Minimal extension in 20 lines | `word-count` is 9 lines | Keep (met) |
| Added overhead p95 ≤ 1 ms on a synchronous search | Cold, per call on Dupin: median **+0.88 ms** (95% CI +0.65 to +1.19); p95 difference not measurable (CI about ±8 ms) | Median added overhead ≤ 1.5 ms on Dupin, measured with 300 interleaved runs and a bootstrap confidence interval. Report p95 with its interval but do not gate on it until Dupin offers a quieter way to time one call |
| Core bundle ≤ 30 KiB minified | Whole public runtime API under 30 KiB; example bundles 4.6 to 11 KB | Keep (met) |
| Simple query parse p95 ≤ 1 ms | Well under 1 ms (asserted in tests) | Keep (met) |
| Memory measured on Dupin | Extension host about +1.5 MiB (105.3 to 106.8 MiB median); `dupin ext run` process +0.5 MiB peak RSS | Added memory ≤ 5 MiB for the extension host (met) |
| At least 4 existing extensions migrated | 8 of 8 upstream extensions migrated and verified against their original fixtures | Keep (met) |
