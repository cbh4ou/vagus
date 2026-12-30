# Vagus Roadmap (`v0.3.0` → `v1.0.0`)

Concrete technical milestones from shipped `v0.3.0` to `v1.0.0` Stable LTS.

## `v0.3.0` — Shipped

- **Capability-isolated core (`caps: []`):** 10 pure Blood packages (`vagus_core`, `vagus_signals`, `vagus_risk`, `vagus_engine`, `vagus_stats`, `vagus_report`, `vagus_lob`, `vagus_audit`, `vagus_rpc`, `vagus_abi`) + 3 thin I/O shells (`vagus_cli`, `vagus_server`, `vagus_mcp`) + standalone zero-dependency ES-module `@vagus/ui`.
- **Wire & ABI surface:** `StrategySpec` v1.0 JSON contracts ([`schemas.md`](schemas.md)), `VGBN v1` aligned binary columnar container, and C11/Wasm32 ABI v2 (24 `@export` symbols, wrapped 1:1 in `examples/python/vagus.py`).
- **Validation & microstructure:** Multicore `std.tasks.PoolTasks` IS/WF-MCPT, curve fan bands, PSR/MinTRL/DSR, exact CSCV-PBO, CV splitters, return analytics, stationary bootstrap, user-configured `vagus_audit`, and optional integer-tick `vagus_lob`.
- **Agent & web surfaces:** 12-tool stdio MCP server (opt-in `compact: true`, `envelope: "v2"`, named split params, `ExternalSeries` parity), 9 real-data presets, 7-tab Wasm32 Quant Workbench, and live GitHub Pages deployment.

## `v0.4.0` — Shipped

- **Formula DSL parser (`vagus_signals/expr_parser.blood`):** Pure recursive-descent `parse_expr_formula` covering arithmetic, comparisons, logical ops, indicator calls, and `substitute_expr_symbol`, wired into `decode_expr_cursor` alongside backward-compatible JSON AST objects.
- **Custom cross-sectional expressions (`vagus_engine`):** `FilterRank.rank_expr` and `FilterRank.filter_expr` with per-symbol `$SYM` / `SELF` substitution, `IndicatorCache` precomputation, and strictly causal evaluation.
- **Multi-asset position stops (`vagus_core`, `vagus_engine`):** `RiskConfig.{stop_loss_frac, take_profit_frac, trailing_stop_frac, time_stop_bars}` with conservative SL-before-TP OHLC ordering, realistic slippage/taker fees, `TradeRecord.exit_reason`, and `< 1e-12` `score_only` parity.
- **`ExternalSeries` null-hypothesis modes:** `lockstep` (default), `circular_shift`, and `independent` permutation/bootstrap modes (`permute_market_view_mode_into`, `stationary_bootstrap_market_view_mode_into`).
- **Audit empirical DSR wiring:** Compute empirical sweep variance directly inside `vagus_audit` rather than requiring precomputed `trial_sr_var`.
- **Black-Scholes Greeks surface:** `vagus_options_json` (25th export, ABI v2 unchanged), `POST /api/options`, MCP `price_option` (13th tool), and Python `VagusClient.options(...)`.
- **Presets & Studio:** 10th real-data preset (`crypto_custom_expr_rank_ast.json`), Studio `Formula` / `JSON` mode, `audit-ext-perm` selector, and closed-trade `Exit` reason badges.

## `v0.5.0` — Shipped (Portfolio Construction & Realism)

- **TA-Lib closure (`vagus_signals/ta_ext.blood`):** 50+ pure `caps: []` institutional kernels + `Expr.BinaryRolling` (`correl`/`beta`/`cov`) + `Expr.Htf` (`htf("1w", ...)` with causal `align_htf_causal`).
- **Covariance-matrix optimizers (`vagus_risk/optimize.blood`):** Ledoit–Wolf shrunk covariance, `optimize_min_variance`, `optimize_mean_variance`, and López de Prado `optimize_hrp`, wired into `WeightingMode.{MinVariance,MeanVariance,Hrp}`.
- **Multi-asset discrete simulator (`vagus_engine/signals_engine.blood`):** `run_portfolio_signals` with shared cash pool, `max_positions`, and OHLC SL/TP/trailing/time stops.
- **Borrow & liquidation realism:** `VenueRules.short_borrow_apr_frac` short borrow accrual and `RiskConfig.check_intraday_liq` worst-case `low`/`high` intraday liquidation (`score_only` parity `< 1e-12`).

## `v0.6.0` — Shipped (Ecosystem & Benchmarks)

- **Surfaces & Preset #11:** `vagus_optimize_weights_json` (26th export), `vagus_run_portfolio_signals_json` (27th export), `POST /api/{optimize,run_portfolio_signals}`, MCP tools `optimize_weights` / `run_portfolio_signals` (15 tools), `tradfi_hrp_htf_optimizer.json`, and Studio HTF/regression/correlation chips.
- **External router adapters (outside pure core):** Reference zero-dep adapters in `examples/routers/` (`ccxt_router.py`, `nautilus_router.py`, `ibkr_router.py`).
- **Reproducible benchmark harness & extension guide:** `benchmarks/run_benchmarks.py` (CLI 1w/4w, Python C-ABI JSON vs `VGBN v1`, Node.js Wasm32, optional `numba`/`talib`/`vectorbt`), `docs/EXTENDING.md`, and `examples/extending/`.

## `v1.0.0` — Stable LTS (Exit Criteria)

- **Compiler stability gate:** Blood compiler reaches `1.0` with no breaking language/store vintage churn.
- **Frozen compatibility contracts:** Semver stability guarantees for `StrategySpec v1.0`, `VGBN v1`, C-ABI exports, and `vagus_rpc` envelopes.
- **Exhaustive differential & property testing:** Expanded `pkg/verify` shrinking property suites plus continuous differential fuzzing against independent reference implementations (`< 1e-12` parity on core kernels).
- **Cross-platform determinism:** Automated CI matrix proving bit-identical backtest and seeded MCPT results across Linux (`x86_64`, `arm64`), macOS (`arm64`), and freestanding `wasm32-unknown`.
- **Published security & audit boundary:** Formal threat model documenting `caps: []` compile-time guarantees, unaudited-crypto exclusions, and router trust boundaries.

## Post-`v1.0.0` — Distribution & Packaging

- **Packaged registry artifacts (deferred until Blood is stable):** Prebuilt PyPI wheels (`vagus-quant`, bundling `libvagus` + `VGBN v1` packer), npm packages (`@vagus/ui`, `@vagus/wasm`), and Blood package registry publication — deferred past `v1.0.0` to avoid pre-1.0 cross-platform wheel and toolchain churn.

## Explicit Non-Goals

- **No live order routing or key custody inside the pure core:** All `caps: []` packages remain free of sockets, API keys, signing, and exchange SDKs.
- **No built-in TLS clients or exchange data fetchers:** Market-data ingestion and venue connectivity stay in caller scripts or external adapters.
- **No hardcoded strategy audit policy:** `vagus_audit` provides composable primitives; callers define every threshold, trial count, and acceptance rule.
