# Vagus Wasm32 Quant Workbench

Zero-build, zero-dependency browser workbench (`web/`) running pure-Blood `vagus.wasm` client-side with [`@vagus/ui`](../../packages/vagus-ui/README.md) Web Components.

| Tab | Key | Backed By |
| --- | --- | --- |
| **Overview** | `1` | `vagus_run_bin` (`VGBN v1`), `vagus_analytics_json` — equity/DD chart, regime scrubber, monthly matrix, benchmarks & top drawdowns. |
| **Audit & PBO** | `2` | `vagus_audit_json`, `vagus_sweep_json`, `vagus_cscv_pbo_json` — editable 12-check scorecard, parameter sweep, exact CSCV-PBO & logit histogram. |
| **MCPT & Splits** | `3` | `vagus_mcpt_curves_json`, `vagus_split_eval_json` — N-strategy compare, MCPT fan & paths, null histogram, CV split explorer. |
| **Signal DSL** | `4` | `vagus_eval_expr_json` — causal expression presets, live JSON editor, dual-pane plot & quantile stats. |
| **Risk & LOB** | `5` | `vagus_plan_json`, `vagus_lob_replay_json` — allocation, positions, sequenced `ExecutionPlan` + kill switch, L2 replay (`RiskAdverse`/`PowerProb`). |

Persistent rail: Visual/JSON `StrategySpec` editor, `Vagal Brake` sliders & kill switch, CSV/JSONL upload (`vagus_parse_csv_json`), Dashboard SVG export, and CLI/MCP/Python snippet modal.

```sh
./scripts/build_site.sh && python3 -m http.server 8080 -d _site   # static Wasm32 bundle
./dist/vagus serve --port 8787                                    # live HTTP/WS server
```
