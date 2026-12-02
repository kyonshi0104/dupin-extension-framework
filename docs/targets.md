# Numeric Targets

Revised engineering targets based on measurements in [Migration Report](migration-report.md) and [Performance](performance.md):

| Original target | Measured | Revised target |
| --- | --- | --- |
| Basic extension code −30% vs. raw SDK | Eight upstream extensions: −30% to +13% by lines, −13% to +23% by characters | Within ±25% characters of raw SDK for extensions up to 150 lines, with **0 lines of entry boilerplate** (met via entry generation). Evaluate the framework on type safety and testability rather than code size. |
| Minimal extension in ≤ 20 lines | `word-count` is 9 lines | Keep (met). |
| Added overhead p95 ≤ 1 ms on synchronous `search` | Cold per-call on Dupin: median **+0.88 ms** (95% CI +0.65 to +1.19); p95 not measurable (CI ±8 ms) | Median added overhead ≤ 1.5 ms on Dupin (300 interleaved runs with bootstrap CI). Report p95 with CI without gating on it until Dupin exposes per-call timing. |
| Core bundle ≤ 30 KiB minified | Whole public runtime API under 30 KiB; example bundles 4.6–11 KB | Keep (met). |
| Simple query parse p95 ≤ 1 ms | Well under 1 ms (asserted in unit tests) | Keep (met). |
| Memory measured on Dupin | Extension host +1.5 MiB (105.3 to 106.8 MiB median); `dupin ext run` +0.5 MiB peak RSS | Added extension host memory ≤ 5 MiB (met). |
| At least 4 upstream extensions migrated | 8 of 8 upstream extensions migrated and verified against original fixtures | Keep (met). |
