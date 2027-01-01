# Vagus Architecture (`v0.6.0`)

Single source of truth for Vagus's package graph, capability boundaries, CLI subcommands, HTTP/WS routes, MCP tools, and Blood `v0.0.28` conventions.

## Design Principles

1. **Capability-isolated pure core (`caps: []`):** All market math, signal evaluation, risk governance, backtesting, statistics, L2 LOB simulation, stress audits, report rendering, JSON RPC handlers, and C/Wasm ABI bridges declare `caps: []` (compile-time enforced: zero filesystem, network, clock, or key custody). Only thin outer shells (`vagus_cli`, `vagus_server`, `vagus_mcp`) hold host capabilities.
2. **Causal / zero-lookahead by construction:** Signals at step `t` only read bars `<= t`. Orders generated at bar `t` execute on bar `t + 1` (`next_open` or `next_close`).
3. **One engine, every surface:** Shared `vagus_rpc` routes the same pure core through the CLI, `vagus_server` HTTP/WS, `vagus_mcp` stdio, C11 `libvagus.so` (`vagus.h`), and freestanding `vagus.wasm`.
4. **Deterministic verification:** Every stochastic procedure accepts an explicit `seed: u64`; `vagus_audit` enforces zero hardcoded policy thresholds; core invariants are tested with `pkg/verify`.
5. **No unaudited crypto or TLS:** Live market-data fetchers and order routers live outside the pure core ([routers.md](routers.md)).

## Package Graph (14 packages)

```text
vagus_core ──┬─ vagus_signals ────┐
             ├─ vagus_risk ───────┼─ vagus_engine ─┬─ vagus_stats ─┬─ vagus_audit ─┐
             ├─ vagus_lob ────────┘                └───────────────┴───────────────┼─ vagus_rpc ─┬─ vagus_abi (C11/Wasm32)
             └─ vagus_report (leaf) ───────────────────────────────────────────────┘             ├─ vagus_cli (bsqlite)
                                                                                                 ├─ vagus_server (HTTP/WS)
packages/vagus-ui (standalone zero-dep ES-module Web Components)                                 └─ vagus_mcp (stdio MCP)
```

| Package | `caps` | Role |
| --- | --- | --- |
| `vagus_core` | `[]` | Canonical v1.0 types, `VAGUS_VERSION`, JSON/CSV codecs, `VGBN v1` codec, UTC `i64` ns time, civil-date & math helpers, PRNG, resampler. |
| `vagus_signals` | `[]` | Streaming indicators, 50+ TA-Lib kernels (`ta_series` + `ta_ext`), expression AST (`expr.blood`) + formula DSL (`expr_parser.blood`, `BinaryRolling`, `Htf`), Black-Scholes Greeks. |
| `vagus_risk` | `[]` | Vagal Brake gauges, zero-alloc `plan_rebalance_into`, covariance optimizers (`optimize.blood`: Ledoit–Wolf, `MinVariance`, `MeanVariance`, `Hrp`), halt/daily-loss/notional clamps, SL/TP/trailing/time stops, 3-phase `ExecutionPlan`. |
| `vagus_engine` | `[]` | Declarative AST evaluator (incl. `FilterRank.{rank_expr,filter_expr}`, `WeightingMode.{MinVariance,MeanVariance,Hrp}`, causal `Htf`), multi-sleeve simulator (borrow + intraday liq), `run_signals`, `run_orders`, `run_portfolio_signals`. |
| `vagus_stats` | `[]` | Multicore IS/WF-MCPT (w/ `ext_perm_mode`), curve fan bands, PSR/MinTRL/DSR, exact CSCV-PBO, sweeps, WFO, CV splitters, return analytics, stationary bootstrap. |
| `vagus_report` | `[]` | Pure leaf (`vagus_core` only): flexible JSON/JSONL/dataset parsers, dark-mode SVG dashboard & Markdown tearsheet renderers. |
| `vagus_lob` | `[]` | Optional integer-tick L2 order book, `RiskAdverse`/`PowerProb` queue models, dual-clock latency & fill replay. |
| `vagus_audit` | `[]` | Optional zero-hardcoded-policy stress harnesses (`prefix_invariance`, friction, tail, sensitivity, empirical DSR sweep variance, `ext_perm_mode`) and `run_audit_mv`. |
| `vagus_rpc` | `[]` | Shared pure JSON/binary RPC handlers (no `ffi:`, incl. `handle_options_json`, `handle_optimize_weights_json`, `handle_run_portfolio_signals_json`, `"formula"` alias). |
| `vagus_abi` | `[]` | Thin `@export` C11 `cdylib` (`vagus.h`) and freestanding `wasm32-unknown` (`vagus.wasm`) wrapper over `vagus_rpc` (ABI v2, 27 exports; [binary_abi.md](binary_abi.md)). |
| `vagus_cli` | `[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]` | Unified CLI, parallel `std.tasks.PoolTasks` MCPT runner, `bsqlite` history, TUI, and in-process `serve`/`mcp`. |
| `vagus_server` | `[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]` | Custom `std.sys.Net` HTTP/1.1 + RFC 6455 WebSocket server (`127.0.0.1:8787`, or `0.0.0.0:$PORT` for Cloud Run). |
| `vagus_mcp` | `[.Clock, .Env, .Fs, .Stdio]` | Stdio JSON-RPC 2.0 MCP server exposing 16 research, backtest, audit, options, optimizer, and planning tools. |
| `packages/vagus-ui` | JS (zero deps) | Standalone ES-module Web Components (`<vagus-compare-chart>`, `<vagus-split-explorer>`, `<vagus-monthly-heatmap>`, `<vagus-lob-ladder>`). |

## Surface Summary

- **CLI (`vagus_cli`):** `version`, `help`, `run`, `plan`, `verify`, `audit`, `bench`, `sweep`, `wfo`, `eval-expr` (incl. `--formula`), `history`, `tui`, `serve`, `mcp`. Dataset commands accept `--external <file>`; `verify`/`audit` accept `--ext-perm <lockstep|circular_shift|independent>`. Env vars: `PORT`, `VAGUS_STUDIO_DIR`, `VAGUS_PRESETS_DIR`, `VAGUS_DATA_DIR`.
- **HTTP/WS (`vagus_server`):** `GET /api/health`, `GET /api/presets`, `GET /api/dashboard.svg`, `POST /api/{run,plan,mcpt_curves,split_eval,analytics,lob_replay,audit,cscv_pbo,sweep,eval_expr,options,optimize,run_portfolio_signals}`, `WS /ws`, plus static Studio assets (11 presets, Formula/HTF DSL mode).
- **MCP (`vagus_mcp`):** `list_presets`, `validate_strategy`, `run_backtest`, `run_mcpt`, `run_mcpt_curves`, `run_split_eval`, `run_analytics`, `run_audit`, `compute_cscv_pbo`, `eval_signal_skill`, `permute_bars`, `plan_rebalance`, `render_dashboard_svg`, `price_option`, `optimize_weights`, `run_portfolio_signals`. Supports `ext_perm_mode`, opt-in `compact: true`, and `envelope: "v2"` ([`examples/mcp/README.md`](../examples/mcp/README.md)).

## Blood `v0.0.28` Guardrails

- **Toolchain & version:** `workspace.blood` pins `toolchain: "0.0.28"`. Release version lives in `vagus_core.VAGUS_VERSION` (`"0.6.0"`).
- **Explicit `caps`:** Every workspace member declares `caps` explicitly (omitted grants all host caps locally).
- **Timestamps:** UTC epoch `i64` nanoseconds (`~1.79e18` exceeds JS `Number.MAX_SAFE_INTEGER`); browser/Wasm callers must parse with `BigInt`.
- **Pattern rule (`#7118`):** `{ CONST }` in `match`/`is`/`let`/`catch` binds a local; write `{ CONST: CONST }` to match a constant.
- **Public-repo hygiene:** Zero secrets, credentials, or private references; use real public tickers (`BTC-USD`, `ETH-USD`, `SPY`, `QQQ`, `TLT`, `GLD`).
- **Verification cadence:** `blood test <pkg>` for inner loops; `blood check && blood lint && blood test` (sequentially) before merging.
