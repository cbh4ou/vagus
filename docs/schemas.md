# Vagus Canonical JSON Contract Schemas (`v1`, Vagus `0.6.0`)

Single canonical wire contract serialized via `@derive(std.Json)` across all 13 Blood packages (`vagus_{core,signals,risk,engine,stats,report,lob,audit,rpc,abi,cli,server,mcp}`).

## Global Conventions

- **Schema version:** `"schema_version": "1.0"` on top-level specs and results.
- **Field naming:** `snake_case`. Floats (`f64`) must be finite; `*_frac` are dimensionless ratios (`0.15` = 15%); `*_bps` are basis points (`5.0` = 0.05%).
- **Timestamps:** `i64` UTC epoch nanoseconds (`~1.79e18` exceeds JS `Number.MAX_SAFE_INTEGER` — parse with `BigInt` in JS/Wasm clients).
- **Signed quantities:** Positive = long/buy, negative = short/sell, `0.0` = flat.
- **Optional fields:** Default-valued `@derive(std.Json)` fields remain backward-compatible with minimal v1.0 payloads.

---

## 1. `StrategySpec` & `SleeveSpec`

Full runnable examples live in [`examples/presets/`](../examples/presets/README.md) (e.g., [`tradfi_dual_momentum.json`](../examples/presets/tradfi_dual_momentum.json)).

| Field | Type | Req | Notes / Invariant |
| --- | --- | --- | --- |
| `schema_version` | `str` | yes | `"1.0"` |
| `id`, `name` | `str` | yes | Stable `[a-z0-9_-]+` ID and display name |
| `timeframe` | `str` | yes | `"1m"`, `"5m"`, `"15m"`, `"1h"`, `"4h"`, `"1d"`, `"1w"` |
| `annualization_bars` | `f64` | yes | e.g. `365.0` (crypto `1d`), `252.0` (ETF `1d`) |
| `initial_equity` | `f64` | yes | Starting capital (`> 0`) |
| `quote_currency` | `str` | yes | e.g. `"USD"`, `"USDC"` |
| `rebalance_every_bars` | `u64` | yes | Minimum bars between rebalances (`>= 1`) |
| `fill_timing` | `str` | yes | `"next_open"` \| `"next_close"` |
| `slippage_bps` | `f64` | yes | One-way slippage penalty in bps (`>= 0`) |
| `sleeves` | `Vec<SleeveSpec>` | yes | Non-empty sleeve list |
| `risk` | `RiskConfig` | yes | Portfolio risk governor configuration |
| `venues` | `Vec<VenueRules>` | yes | Per-symbol rules (with `"*"` fallback) |
| `root` | raw JSON `str` | no | Optional nested `StrategyNode` AST override (`omit_empty`) |

**`SleeveSpec`:** `id: str`, `name: str`, `kind: str` (`"trend_ema"` \| `"breakout_donchian"` \| `"mean_rev_rsi"` \| `"vol_carry"` \| `"buy_and_hold"` \| `"custom"`), `asset_class: str` (`"crypto_perp"` \| `"crypto_spot"` \| `"equity"` \| `"etf"` \| `"fx"` \| `"commodity"`), `symbols: Vec<str>`, `weight_frac: f64`, `enabled: bool`, `params: Vec<{ key: str, value: f64 }>`.

### Formula DSL & `StrategyNode.FilterRank` Expressions
- Anywhere an `Expr` is decoded (`decode_expr_cursor`, `eval_expr` `"expr"` / `"formula"`), callers may pass either a recursive JSON `Expr` object or a human-readable formula string parsed by `parse_expr_formula` (literals, unary `-`/`!`, binary `+ - * / ^`, comparisons `> >= < <=`, logical `&& ||`, parens, and 50+ TA-Lib/stats calls incl. `dema`, `tema`, `kama`, `sar`, `cci`, `willr`, `mfi`, `cmo`, `mom`, `trix`, `ultosc`, `aroon`, `stochrsi`, `ppo`, `bop`, `ad`, `adosc`, `cmf`, `natr`, `keltner`, `linearreg*`, `shift`/`lag`, `cross_above`/`cross_below`, `ext`/`external`).
- **Rolling pairwise stats (`Expr.BinaryRolling`):** `correl(x, y, n)`, `beta(x, y, n)`, `cov(x, y, n)`.
- **Native higher-timeframe (`Expr.Htf`):** `htf("<tf>", <expr>)` resamples `MarketView` causally via `resample_bars` and aligns back with `align_htf_causal` (zero look-ahead on partial bars).
- **`StrategyNode.Group` optimizers:** `WeightingMode` supports `Fixed`, `Equal`, `InverseVol`, `RiskParity`, `MinVariance`, `MeanVariance`, and `Hrp` (Ledoit–Wolf shrunk covariance).
- `StrategyNode.FilterRank` accepts optional `rank_expr: str = ""` and `filter_expr: str = ""` (formula string, or JSON object string starting with `{`). Placeholders `"$SYM"` and `"SELF"` are substituted per universe symbol via `substitute_expr_symbol`, precomputed in `IndicatorCache`, and evaluated strictly causally (boolean filter expressions default to `> 0.5` when `filter_min == 0.0`).

---

## 2. `BarSeries`, `Bar` & `ExternalSeries`

**`BarSeries`:** `symbol: str`, `asset_class: str`, `timeframe: str`, `bars: Vec<Bar>` (strictly ascending `open_ts_ns`/`close_ts_ns`).

| `Bar` Field | Type | Invariant |
| --- | --- | --- |
| `open_ts_ns`, `close_ts_ns` | `i64` | UTC epoch ns, `open_ts_ns < close_ts_ns` |
| `open`, `high`, `low`, `close` | `f64` | `0 < low <= open, close <= high` |
| `volume` | `f64` | `>= 0` (base asset units) |
| `funding_rate_bps` | `f64` | Charged to longs per bar (`0.0` for spot/TradFi) |

**`ExternalSeries`** (aligned macro/cycle/on-chain series co-permuted in MCPT & audits):

| Field | Type | Notes |
| --- | --- | --- |
| `name` | `str` | Feature identifier (e.g. `"DXY"`, `"VIX"`, `"FED_RATE"`) |
| `timestamps` | `Vec<i64>` | UTC epoch ns (aligned causally to bar close `<= ts`) |
| `values` | `Vec<f64>` | Feature values (`NaN` for missing/pre-start) |

Mixed JSONL files may interleave `BarSeries` and `ExternalSeries` records; RPC/MCP/CLI callers may also supply `external_series` / `external_path` / `--external` separately.

---

## 3. `AccountState` & `PositionState`

**`AccountState`:** `as_of_ts_ns: i64`, `cash: f64`, `equity: f64`, `peak_equity: f64`, `drawdown_frac: f64`, `realized_pnl: f64`, `unrealized_pnl: f64`, `fees_paid: f64`, `funding_paid: f64`, `halted: bool`, `positions: Vec<PositionState>`.

**`PositionState`:** `symbol: str`, `sleeve_id: str`, `qty: f64` (signed), `avg_entry_price: f64`, `mark_price: f64`, `notional: f64`, `unrealized_pnl: f64`.

---

## 4. `VenueRules`

| Field | Type | Req | Notes / `@std.Json(alias)` |
| --- | --- | --- | --- |
| `symbol`, `venue`, `asset_class` | `str` | yes | Symbol (`"*"` fallback), venue tag, asset class |
| `allow_short` | `bool` | yes | Permits negative target qty |
| `tick_size`, `lot_size` | `f64` | yes | Price & qty increments (`> 0`) |
| `min_qty`, `min_notional` | `f64` | yes | Minimum order qty and quote notional |
| `maker_fee_bps`, `taker_fee_bps` | `f64` | yes | Fee rates in bps (`>= 0`) |
| `max_leverage` | `f64` | yes | Symbol abs notional / equity cap (`> 0`) |
| `funding_interval_hours` | `u64` | yes | `0` for spot/TradFi; e.g. `1` or `8` for perps |
| `maint_margin_rate` | `f64` | no | Alias: `maintenance_margin_rate` (default `0.05`) |
| `lot_step`, `min_notional_usd` | `f64` | no | Optional overrides when `> 0` / `> min_notional` |
| `default_order_type` | `str` | no | Default `"market"` |
| `default_time_in_force` | `str` | no | Default `"GTC"` |
| `default_post_only` | `bool` | no | Default `false` |
| `default_max_slippage_bps` | `f64` | no | Default `0.0` |
| `default_exec_algo` | `str` | no | `"TWAP"`, `"VWAP"`, `"ICEBERG"`, or `""` |
| `short_borrow_apr_frac` | `f64` | no | Annualized borrow APR on short positions (`0.0` disables; accrued into `total_funding`) |

---

## 5. `RiskConfig`

| Field | Type | Req | Notes / `@std.Json(alias)` |
| --- | --- | --- | --- |
| `max_gross_leverage`, `max_net_leverage` | `f64` | yes | Gross `sum(|w|)` and net `|sum(w)|` caps |
| `max_symbol_weight_frac`, `max_sleeve_weight_frac` | `f64` | yes | Per-symbol and per-sleeve abs weight caps |
| `target_annual_vol_frac`, `vol_lookback_bars` | `f64`, `u64` | yes | `0.0` disables vol scaling |
| `max_drawdown_halt_frac` | `f64` | yes | Hard halt / flatten threshold in `(0, 1]` |
| `drawdown_throttle_start_frac`, `drawdown_throttle_min_scale` | `f64` | yes | Linear throttle ramp and floor before halt |
| `max_turnover_frac_per_bar`, `min_trade_notional` | `f64` | yes | One-way turnover cap & min trade size |
| `margin_ratio_floor` | `f64` | no | Optional perp MR floor (`0.0` disables) |
| `min_liq_buffer_pct` | `f64` | no | Alias: `min_liq_buffer_frac` |
| `drift_deadband_pct` | `f64` | no | Alias: `drift_deadband_frac` |
| `max_drawdown_halt_pct`, `min_notional_usd` | `f64` | no | Optional overrides (`0.0` disables) |
| `max_order_notional_usd` | `f64` | no | Phase 3 per-order cap (never clips Phase 1 flattens) |
| `daily_loss_limit_frac` | `f64` | no | Session loss halt threshold (`reduce_only` flatten) |
| `stop_loss_frac` | `f64` | no | Per-position stop-loss fraction (`0.0` disables; exit reason `sl_stop`) |
| `take_profit_frac` | `f64` | no | Per-position take-profit fraction (`0.0` disables; exit reason `tp_stop`) |
| `trailing_stop_frac` | `f64` | no | Per-position trailing-stop fraction off favorable extreme (`0.0` disables; `trailing_stop`) |
| `time_stop_bars` | `u64` | no | Max bars held before forced exit (`0` disables; `time_stop`) |
| `check_intraday_liq` | `bool` | no | Worst-case `low`/`high` intraday maintenance margin check (`exit_reason: "liquidation"`, halts) |
| `kill_switch` | `bool` | no | Forces Phase 1 `reduce_only` market `IOC` flattens only |

Stop evaluation is conservative (`sl_stop` → `trailing_stop` → `tp_stop` → `time_stop`, gap-open aware after entry bar, slippage + taker fees applied, bit-exact `< 1e-12` parity between `run_backtest_ast_mv` and `run_backtest_score_only`).

---

## 6. `ExecutionPlan` & `TradeIntent`

**`ExecutionPlan`:** `schema_version: str`, `strategy_id: str`, `as_of_ts_ns: i64`, `equity: f64`, `scale_applied: f64`, `gross_target_weight: f64`, `net_target_weight: f64`, `halted: bool`, `governor_notes: Vec<str>`, `intents: Vec<TradeIntent>`, `rejected: Vec<RejectedIntent>`, `kill_switch: bool = false`, `risk_gauges: Option<RiskGauges>`.

**`RiskGauges`:** `margin_ratio: f64`, `liq_buffer_pct: f64`, `drawdown_vs_hwm_pct: f64`, `gross_leverage: f64`, `net_exposure: f64`, `health_status: HealthStatus` (`"HEALTHY"` \| `"THROTTLED"` \| `"HALTED"` \| `"KILL_SWITCH"`).

| `TradeIntent` Field | Type | Default | Description |
| --- | --- | --- | --- |
| `symbol`, `venue`, `side` | `str` | — | Instrument, venue, `"buy"` \| `"sell"` |
| `order_type` | `str` | `"market"` | `"market"`, `"limit"`, `"stop"` (`"market"` on halts) |
| `qty`, `estimated_notional` | `f64` | — | Quantized to `lot_size` (`>= min_qty`, `>= min_notional`) |
| `limit_price`, `stop_price` | `f64` | `0.0` | Tick-rounded limit/trigger prices |
| `target_weight_frac`, `current_weight_frac` | `f64` | — | Post- and pre-trade signed weights |
| `reduce_only` | `bool` | `false` | `true` for all Phase 1 and halt/kill-switch intents |
| `reason` | `str` | — | Audit tag (e.g. `kill_switch_flatten`, `phase3_open`) |
| `phase` | `u64` | `3` | `1` (reduces/closes) strictly before `3` (opens/resizes) |
| `client_order_id` | `str` | `""` | Deterministic idempotency key (`vg_<hex16>`) |
| `time_in_force` | `str` | `"GTC"` | `"GTC"`, `"IOC"`, `"FOK"`, `"DAY"`, `"GTD"` (`"IOC"` on halts) |
| `post_only` | `bool` | `false` | Maker-only (`false` on halts) |
| `contingency`, `contingency_group` | `str` | `""` | `"OCO"`, `"OTO"`, or `""` + link ID |
| `max_slippage_bps` | `f64` | `0.0` | Slippage guard in bps |
| `exec_algo` | `str` | `""` | `"TWAP"`, `"VWAP"`, `"ICEBERG"`, or `""` (cleared on halts) |
| `position_side` | `str` | `"BOTH"` | `"BOTH"`, `"LONG"`, or `"SHORT"` |

---

## 7. `BacktestResult`, `EquityPoint` & `Attribution`

**`BacktestResult`:**
- Core: `schema_version`, `strategy_id`, `start_ts_ns`, `end_ts_ns`, `bars_evaluated`, `initial_equity`, `final_equity`, `metrics: PerfMetrics`, `equity_curve: Vec<EquityPoint>`, `trades: Vec<TradeFill>`, `sleeve_metrics: Vec<SleeveAttribution>`, `final_account: AccountState`, `warnings: Vec<str>`.
- Extensions (defaults included): `attribution: Option<Attribution>`, `benchmark_return_frac: f64`, `benchmark_sharpe: f64`, `benchmark_ew_curve: Vec<f64>`, `benchmark_primary_symbol: str`, `benchmark_primary_curve: Vec<f64>`, `benchmark_exp_matched_return_frac: f64`, `benchmark_vol_matched_return_frac: f64`, `after_tax_return_frac: f64`, `est_short_term_tax_paid: f64`, `top_drawdowns: Vec<DrawdownEpisode>`, `risk_gauges: Option<RiskGauges>`, `round_trip_trades: Vec<TradeRecord>`.

**`PerfMetrics`:** `total_return_frac`, `cagr_frac`, `annual_vol_frac`, `sharpe`, `sortino`, `calmar`, `max_drawdown_frac`, `max_drawdown_bars: u64`, `win_rate_frac`, `profit_factor`, `avg_trade_return_bps`, `total_turnover_frac`, `total_fees`, `total_funding`, `total_slippage`, `trade_count: u64`.

**`EquityPoint`:** `ts_ns: i64`, `equity`, `cash`, `drawdown_frac`, `gross_leverage`, `net_leverage`, `bar_return_frac`, plus telemetry defaults: `regime: str = ""`, `spot_frac: f64 = 0.0`, `cash_frac: f64 = 0.0`, `long_perp_frac: f64 = 0.0`, `short_perp_frac: f64 = 0.0`, `margin_ratio: f64 = 1.0`, `liq_buffer_pct: f64 = 1.0`.

**`TradeFill`:** `ts_ns: i64`, `symbol`, `sleeve_id`, `side`, `qty`, `fill_price`, `notional`, `fee`, `slippage_cost`, `realized_pnl`.

**`TradeRecord`:** `symbol`, `side`, `entry_ts_ns`, `exit_ts_ns`, `entry_bar`, `exit_bar`, `qty`, `entry_price`, `exit_price`, `gross_pnl`, `fees`, `funding`, `net_pnl`, `return_frac`, `hold_bars`, `mae_frac`, `mfe_frac`, `exit_reason`, `is_open`.

**`Attribution`:** `by_sleeve: Vec<SleeveAttribution>`, `by_asset: Vec<AssetAttribution>`, `by_regime: Vec<RegimeAttribution>`, `friction: FrictionAttribution`.

**`DrawdownEpisode`:** `peak_ts_ns`, `trough_ts_ns`, `recovery_ts_ns`, `depth_frac`, `duration_bars`.

---

## 8. Statistical Validation, Audit & Microstructure Contracts

### `McptResult` & `McptCurveBands` (`vagus_stats`)
- **`ext_perm_mode` (optional request field, default `"auto"`):**
  - `"auto"`: resolves to `"circular_shift"` when `ExternalSeries` are attached and the strategy AST contains stateful `IfElse` gates (`confirm_bars > 1` or non-zero hysteresis), else `"lockstep"`.
  - `"lockstep"`: permutes `ExternalSeries` with the exact same index map as OHLCV.
  - `"circular_shift"`: leaves OHLCV intact and circularly shifts each `ExternalSeries` by a random offset in `[min_shift .. n_bars - min_shift]`.
  - `"independent"`: permutes OHLCV with `seed` and `ExternalSeries` independently with `mix_seed(seed, 0x9E3779B9)`.
- **`McptResult`:** `schema_version`, `strategy_id`, `method` (`"bar_return_perm"` \| `"sign_flip"` \| `"block_bootstrap"`), `metric`, `seed: u64`, `permutations: u64`, `block_size: u64`, `observed_score`, `null_mean`, `null_std`, `null_p50`, `null_p95`, `null_p99`, `exceed_count: u64`, `p_value` (`(exceed_count + 1) / (permutations + 1)`), `deflated_sharpe`, `ci_lower_95`, `ci_upper_95`, `passed: bool`, `alpha: f64`, `histogram: Vec<HistogramBin>`, `null_scores_sample: Vec<f64>`, `wf_summary: Option<WalkForwardSummary>`, `ext_perm_mode: str = ""` (effective mode used).
- **`McptCurveBands`:** `n_bars: u64`, `timestamps: Vec<i64>`, `observed_curve: Vec<f64>`, `p05`/`p25`/`p50`/`p75`/`p95: Vec<f64>`, `sample_curves: Vec<Vec<f64>>`.

### `SplitEvalResult` (`vagus_stats`)
- Request params: `splitter` (`"is_oos"` \| `"rolling"` \| `"expanding"` \| `"purged_embargo"`), plus named fields `train_bars`, `test_bars`, `step_bars`, `min_train_bars`, `folds`, `purge_bars`, `embargo_bars` (legacy `param1`, `param2`, `param3` remain accepted as deprecated fallbacks).
- Response: `schema_version`, `strategy_id`, `splitter`, `fold_count`, `mean_train_sharpe`, `mean_test_sharpe`, `positive_test_fold_frac`, `stitched_oos_timestamps: Vec<i64>`, `stitched_oos_equity: Vec<f64>`, `stitched_oos_return_frac`, `stitched_oos_sharpe`, `stitched_oos_max_dd_frac`, `folds: Vec<SplitEvalFold>`.

### `AnalyticsReport` (`vagus_stats`)
`n_obs`, `annualization_bars`, `total_return`, `cagr`, `annual_vol`, `sharpe`, `sortino`, `calmar`, `max_drawdown`, `omega`, `ulcer_index`, `ulcer_performance_index`, `tail_ratio`, `kelly_criterion`, `var_95`, `cvar_95`, `recovery_factor`, `skew`, `kurtosis`, `has_benchmark`, `alpha`, `beta`, `monthly_returns: Vec<{ year, months, has_month, eoy }>`, `rolling_sharpe: Vec<f64>`, `rolling_sharpe_valid: Vec<bool>`.

### `CscvResult` (`vagus_stats`)
`n_trials`, `n_bars`, `n_blocks`, `combinations`, `pbo`, `prob_oos_loss`, `mean_is_sharpe`, `mean_oos_sharpe`, `median_logit`, `logits: Vec<f64>`.

### `SignalSkillResult` (`vagus_stats` / `eval_signal_skill`)
`n_valid`, `n_pos`, `n_on`, `n_off`, `base_rate`, `roc_auc`, `mean_fwd_on`, `mean_fwd_off`, `spread_on_off`, `precision`, `recall`, `hit_rate`, `ic_pearson`, `ic_spearman` (average-rank tie-handled Spearman correlation), `brier_score` (unit-interval signals scored directly; unbounded signals min-max normalized to `[0, 1]`), `brier_skill_score` (`1 - brier / (p̄(1-p̄))`), `buckets: Vec<{ lo, hi, count, pos_rate, mean_fwd_ret }>`.

### `AuditCheckSpec` & `AuditReport` (`vagus_audit`)
- **`AuditCheckSpec`:** `kind` (`"prefix_invariance"` \| `"min_trades"` \| `"min_bars"` \| `"psr"` \| `"min_trl"` \| `"dsr"` \| `"permutation"` \| `"split_eval"` \| `"friction_stress"` \| `"tail_concentration"` \| `"param_sensitivity"`), `label`, `cuts`, `tol`, `min_value`, `max_value`, `sr_benchmark_annual`, `confidence`, `n_trials`, `trial_sr_var`, `method`, `ext_perm_mode` (default `"auto"`), `permutations`, `block_size`, `mean_block_len`, `seed`, `metric`, `splitter`, `param1..3`, `min_pos_fold_frac`, `fee_mult`, `slip_mult`, `drop_top_frac`, `param_key`, `base_value`, `delta_frac`, `values: Vec<f64>` (when `kind == "dsr"` with `trial_sr_var <= 0.0`, non-empty `param_key`, and `values.len() >= 2`, computes empirical per-bar SR variance directly via `run_param_grid` and logs `trial_sr_var_used=...` in `detail`).
- **`AuditReport`:** `schema_version`, `strategy_id`, `checks_run`, `passed_count`, `failed_count`, `all_passed`, `results: Vec<{ kind, label, passed, observed, threshold, detail }>`.

### `vagus_options_json` (Black-Scholes Pricing & Greeks)
- Request: `{ "spot": f64, "strike": f64, "t_years": f64, "rate": f64 = 0.0, "kind": "call" | "put", "vol": f64?, "market_price": f64? }`.
- Response: `{ "ok": true, "price": f64, "iv": f64, "delta": f64, "gamma": f64, "theta": f64, "vega": f64, "rho": f64 }`.

### `vagus_optimize_weights_json` (Covariance Optimizers)
- Request: `{ "method": "min_variance" | "mean_variance" | "hrp", "returns_matrix"?: f64[][], "dataset"?: BarSeries[], "symbols"?: str[], "lookback"?: u64 = 60, "max_weight"?: f64 = 1.0, "risk_aversion"?: f64 = 2.0, "mu"?: f64[] }`.
- Response: `{ "ok": true, "method": str, "symbols": str[], "weights": f64[] }` (Ledoit–Wolf shrunk covariance).

### `vagus_run_portfolio_signals_json` (Multi-Asset Signal Portfolio)
- Request: `{ "dataset": BarSeries[], "config": PortfolioSignalConfig, "entries": map|array, "exits": map|array, "short_entries"?: map|array, "short_exits"?: map|array }` (values accept formula strings or JSON `Expr`).
- Response: `{ "ok": true, "result": PortfolioSignalResult }` (shared cash pool, `max_positions`, OHLC SL/TP/trailing/time stops, per-trade `TradeRecord`s).

### `LobReplayResult` (`vagus_lob`)
`symbol`, `events_processed`, `final_snapshot: LobSnapshot`, `fills: Vec<LobFill>`, `orders: Vec<LobOrder>`, `top_bids: Vec<BookLevel>`, `top_asks: Vec<BookLevel>`.

### `vagus_permute_bars_json`
Request: `{ "dataset": BarSeries[], "method": "bar_perm" | "block_perm" | "stationary_bootstrap", "seed": u64, "block_size": u64, "mean_block_len": f64 }`.
Response: `{ "ok": true, "method": str, "seed": u64, "series": BarSeries[] }`.
