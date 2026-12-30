# Vagus Product Showcase & Wasm32 Quant Workbench

Zero-build, zero-dependency static web bundle (`web/`) powered by pure-Blood `vagus.wasm` client-side (29 exports, including `vagus_render_field_rgba` and `vagus_scene_data_json`) with [`@vagus/ui`](../../packages/vagus-ui/README.md) Web Components and 11 real-data strategy presets ([`examples/presets/manifest.json`](../presets/manifest.json)).

- **`index.html`** — Interactive product showcase: live Blood Wasm32 RGBA/WebGL2 field canvas (`mcpt_density`, `vol_surface`, `lob_heat`), 4 role-based quant desks (Fixed Income & Macro, Crypto Perps, Equities & Multi-Factor, Microstructure), 5-surface code switcher, capability isolation diagram, benchmarks, and filterable preset launcher.
- **`studio.html`** — Full 7-tab Quant Workbench (supports `?preset=<id>&tab=<tab>` deep-links from the showcase):

| Tab | Key | Backed By |
| --- | --- | --- |
| **Overview** | `1` | `vagus_run_bin` (`VGBN v1`), `vagus_analytics_json` — equity/DD chart, regime scrubber, monthly matrix, benchmarks & top drawdowns. |
| **Tearsheet** | `2` | `vagus_analytics_json`, `vagus_tearsheet_md_json` — archetype switcher, live HTML/MD/Print exports, log/linear equity + top-5 DD, EOY bars, rolling Sharpe/Vol/Beta, Gaussian return dist (VaR/CVaR), horizon quantiles, monthly matrix, Strategy vs BM table. |
| **Attribution** | `3` | `vagus_eval_weights_json`, `BacktestResult.{attribution,round_trip_trades}` — target weight stack & leverage ribbon, asset/regime/friction attribution, Pearson correlation matrix, MAE/MFE scatter, round-trip dist & top/worst closed trades with compact `exit_reason` badges (`sl_stop` / `tp_stop` / `trailing_stop` / `time_stop` / `liquidation` / `close` / `reduce` / `flip`). |
| **Audit & WFO** | `4` | `vagus_audit_json`, `vagus_sweep_json`, `vagus_cscv_pbo_json`, `vagus_wfo_json` — editable 12-check scorecard with `ext_perm_mode` selector (`lockstep` / `circular_shift` / `independent`), parameter sweep, exact CSCV-PBO & logit histogram, rolling walk-forward optimization. |
| **MCPT & Splits** | `5` | `vagus_mcpt_curves_json`, `vagus_split_eval_json`, `vagus_permute_bars_json` — N-strategy compare, MCPT fan & paths, null histogram, CV split explorer, synthetic bar permutation inspector (autocorrelation & vol-clustering). |
| **Signal & Stops** | `6` | `vagus_eval_expr_json`, `vagus_run_signals_json` — causal expression presets with `Formula` (default) / `JSON` toggle & one-click chips (incl. `htf("1w", ...)`, `linearreg_r2`, `correl`), dual-pane plot & quantiles, discrete SL/TP/trailing-stop simulator with MAE/MFE scatter. |
| **Risk & LOB** | `7` | `vagus_plan_json`, `vagus_lob_replay_json` — allocation, positions, sequenced `ExecutionPlan` + kill switch, L2 replay (`RiskAdverse`/`PowerProb`). |

Persistent rail: Visual/JSON `StrategySpec` editor (with AST `root` override banner), `Pre-Trade Risk Controls` sliders & kill switch, CSV/JSONL upload (`vagus_parse_csv_json`), Dashboard SVG export, and CLI/MCP/Python snippet modal. Engine client also exposes `priceOption(payload)` (`/api/options` / `vagus_options_json`), `optimizeWeights(payload)` (`/api/optimize` / `vagus_optimize_weights_json`), `runPortfolioSignals(payload)` (`/api/run_portfolio_signals` / `vagus_run_portfolio_signals_json`), and `getSceneData(payload)` (`vagus_scene_data_json`).

```sh
./scripts/build_site.sh && python3 -m http.server 8080 -d _site   # static Wasm32 bundle
./dist/vagus serve --port 8787                                    # live HTTP/WS server
```
