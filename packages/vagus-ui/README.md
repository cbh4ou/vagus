# `@vagus/ui`

Zero-dependency, zero-build ES-module Web Components (`HTMLElement` + Shadow DOM) for rendering Vagus JSON outputs in any browser page, report, or dashboard.

| Tag | File | Purpose |
| --- | --- | --- |
| `<vagus-compare-chart>` | `vagus-compare-chart.js` | N-strategy & benchmark dual-pane equity + drawdown chart with MCPT `p05–p95` bands, optional `regimes`, `cursorIndex`, `haltThreshold`, `holdingsAtBar`, and persistent `scale`/`unit` attributes. |
| `<vagus-split-explorer>` | `vagus-split-explorer.js` | `is_oos`, `rolling`, `expanding`, and `purged_embargo` CV explorer; renders fold timelines + stitched OOS equity. |
| `<vagus-monthly-heatmap>` | `vagus-monthly-heatmap.js` | Return analytics KPI strip + Year × Month calendar heatmap. |
| `<vagus-lob-ladder>` | `vagus-lob-ladder.js` | L2 depth ladder, microprice/imbalance header, and maker/taker fill tape (`Δt` relative timestamps). |

Shared helpers (`nsToIsoDate`, `fmtSignedPct`, `toBigIntNs`, `fmtRelativeNs`) live in `tokens.js`.

## Usage

```html
<script type="module">
  import "./packages/vagus-ui/index.js";
  document.querySelector("#cmp").data = {
    timestamps: [...], // i64 UTC ns strings/numbers/BigInts
    strategies: [{ id: "s1", name: "Trend", curve: [100000, ...], metrics: { sharpe: 0.71, total_return_frac: 2.79, max_drawdown_frac: 0.49 } }],
    benchmarks: [{ id: "bm", name: "EW Basket", curve: [100000, ...], dashed: true }],
    mcptBands: null,
  };
</script>
<vagus-compare-chart id="cmp"></vagus-compare-chart>
```

`<vagus-split-explorer>` dispatches `vagus-split-run` (`bubbles: true, composed: true`) with named fields `{ splitter, train_bars, test_bars, step_bars, min_train_bars, folds, purge_bars, embargo_bars }` plus legacy `param1..3`.
