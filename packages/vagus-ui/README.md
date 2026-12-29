# `@vagus/ui`

Zero-dependency, zero-build ES-module Web Components (`HTMLElement` + Shadow DOM) for rendering Vagus's pure-Blood JSON outputs in any browser page, report, or AI-generated dashboard.

## Components

| Tag | Import | Purpose |
| --- | --- | --- |
| `<vagus-compare-chart>` | `./vagus-compare-chart.js` | N-strategy & N-custom-benchmark dual-pane equity + drawdown Canvas chart with optional MCPT percentile fan (`p05–p95`) and spaghetti simulation paths. |
| `<vagus-split-explorer>` | `./vagus-split-explorer.js` | Interactive `is_oos`, `rolling`, `expanding`, and `purged_embargo` window explorer emitting `vagus-split-run` events and rendering fold timelines + stitched OOS equity. |
| `<vagus-monthly-heatmap>` | `./vagus-monthly-heatmap.js` | Return analytics KPI strip (`Sharpe`, `Sortino`, `Omega`, `UPI`, `Tail Ratio`, `Kelly`, `VaR/CVaR`, `Alpha/Beta`) + Year × Month calendar heatmap. |
| `<vagus-lob-ladder>` | `./vagus-lob-ladder.js` | L2 market-by-price depth ladder, microprice/imbalance header, and maker/taker fill tape from `vagus_lob_replay_json`. |

## Quick Usage

```html
<script type="module">
  import "./packages/vagus-ui/index.js";

  const chart = document.querySelector("#cmp");
  chart.data = {
    timestamps: [...], // i64 UTC ns strings/numbers/BigInts
    strategies: [{ id: "s1", name: "Trend", curve: [100000, ...], metrics: { sharpe: 0.71, total_return_frac: 2.79, max_drawdown_frac: 0.49 } }],
    benchmarks: [{ id: "bm", name: "EW Basket", curve: [100000, ...], dashed: true }],
    mcptBands: null, // optional McptCurveBands from vagus_mcpt_curves_json
  };
</script>
<vagus-compare-chart id="cmp"></vagus-compare-chart>
```

## Events

- `<vagus-split-explorer>` dispatches `vagus-split-run` (`bubbles: true, composed: true`) with:
  `detail: { splitter, param1, param2, param3 }` matching `vagus_split_eval_json`.
