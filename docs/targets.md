# Proposed revision of the spec's numeric targets

Proposal only. `spec.md` is untouched; these values come from what was measured (see
[migration-report.md](migration-report.md) and [performance.md](performance.md)).

| spec target | Measured | Proposed target |
| --- | --- | --- |
| §18: basic extension code −30% versus the raw SDK | Eight upstream extensions: −30% to +13% by lines, −13% to +23% by characters | Characters within ±25% of the raw SDK for extensions up to 150 lines, and **0 lines of entry boilerplate** (met: the entry is generated). Judge the framework on safety and testability, not on size |
| §18: minimal extension in 20 lines | `word-count` is 9 lines | Keep (met) |
| §14: added overhead p95 ≤ 1 ms on a synchronous search | Cold, per call on Dupin: median **+0.88 ms** (95% CI +0.65 to +1.19); p95 difference not measurable (CI about ±8 ms) | Median added overhead ≤ 1.5 ms on Dupin, measured with 300 interleaved runs and a bootstrap confidence interval. Report p95 with its interval but do not gate on it until Dupin offers a quieter way to time one call |
| §14: core bundle ≤ 30 KiB minified | Whole public runtime API under 30 KiB; example bundles 4.6 to 11 KB | Keep (met) |
| §14: simple query parse p95 ≤ 1 ms | Well under 1 ms (asserted in tests) | Keep (met) |
| §14: memory use measured on Dupin | +0.5 MiB peak RSS for `dupin ext run`; the long-lived extension host was not measured | Add a measurement of the extension host once Dupin exposes it |
| §18: ≥ 4 existing extensions migrated | 8 of 8 upstream extensions migrated and verified against their original fixtures | Keep (met) |
