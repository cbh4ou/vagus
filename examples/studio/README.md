# Vagus Web Strategy Studio

Dark-mode, zero-build, zero-dependency browser cockpit (`web/`) that runs compiled pure-Blood `vagus.wasm` directly client-side alongside composable [`@vagus/ui`](../../packages/vagus-ui/README.md) Web Components.

## What It Includes

- **Strategy Theater:** Equity + underwater drawdown chart, `Linear`/`Log` & `$`/`%` toggles, Vagal Brake sliders, Kill Switch, two-way Visual Builder ↔ JSON editor, Strategy A vs B comparison, CSV/JSONL drag-and-drop upload (`pkg/csv` in Wasm), MCPT histogram, and 4-panel Dashboard SVG export.
- **Research Lab (`@vagus/ui`):**
  - `<vagus-compare-chart>` — N-strategy & N-custom-benchmark comparison with MCPT `p05–p95` fan bands and sampled simulation paths.
  - `<vagus-split-explorer>` — Interactive `is_oos`, `rolling`, `expanding`, and `purged_embargo` CV explorer.
  - `<vagus-monthly-heatmap>` — Return analytics KPIs and Year × Month calendar heatmap.
  - `<vagus-lob-ladder>` — Sample L2 order-book depth ladder, queue model, and maker/taker fill replay.

## Run Locally

```sh
# Option A: Build static bundle (_site/) with Wasm + @vagus/ui (same as GitHub Pages)
./scripts/build_site.sh
python3 -m http.server 8080 -d _site

# Option B: Serve via live Blood HTTP/WS server
blood build vagus_cli.main -o dist/vagus
./dist/vagus serve --port 8787
```

Open `http://127.0.0.1:8080` (or `http://127.0.0.1:8787`). When neither `vagus serve` nor `vagus.wasm` is present, the studio transparently enters read-only **Data Inspector mode**.
