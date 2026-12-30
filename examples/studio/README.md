# Vagus Web Strategy Studio

Dark-mode, zero-build, zero-dependency browser cockpit (`web/`) running compiled pure-Blood `vagus.wasm` client-side alongside [`@vagus/ui`](../../packages/vagus-ui/README.md) Web Components.

- **Strategy Theater:** Unified `<vagus-compare-chart>` hero chart (`Linear`/`Log`, `$`/`%`), Vagal Brake sliders, Kill Switch, Visual Builder ↔ JSON editor (`studio_builder.js`), A-vs-B comparison, CSV/JSONL upload (`pkg/csv` in Wasm), MCPT histogram, and SVG export.
- **Research Lab (`research_lab.js`):** `<vagus-compare-chart>` (with `EW Basket` + `mcptBands`), `<vagus-split-explorer>`, `<vagus-monthly-heatmap>`, and `<vagus-lob-ladder>` (calls `POST /api/lob_replay` or `vagus_lob_replay_json`).

## Run Locally

```sh
./scripts/build_site.sh && python3 -m http.server 8080 -d _site   # static Wasm bundle
./dist/vagus serve --port 8787                                    # live Blood HTTP/WS server
```

Falls back cleanly to read-only **Data Inspector mode** when neither `vagus serve` nor `vagus.wasm` is present.
