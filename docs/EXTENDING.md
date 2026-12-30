# Extending Vagus (`v0.6.0`)

Vagus keeps its core minimal and capability-isolated (`caps: []`) while exposing three progressive extension tiers — from zero-recompile formula strings up to native Blood kernels.

## Tier 1 — Zero-Recompile Formula DSL & HTF

Anywhere Vagus accepts an `Expr` (`eval_expr`, `IndicatorSpec.Expr`, `FilterRank.rank_expr`, `FilterRank.filter_expr`, `run_portfolio_signals`), you can pass a formula string parsed by `parse_expr_formula` (`packages/vagus_signals/expr_parser.blood`) or a JSON AST object.

- **Syntax:** numeric/string literals, bare identifiers (`$SYM`, `SELF`), unary `-`/`!`, binary `+ - * / ^` (right-assoc `^`), comparisons `> >= < <=`, logical `&& ||`, parens, and TA/stats function calls.
- **Cross-sectional placeholders:** Inside `FilterRank.{rank_expr, filter_expr}`, `"$SYM"` and `"SELF"` are substituted per universe symbol, precomputed once in `IndicatorCache`, and evaluated causally.
- **Rolling pairwise stats (`Expr.BinaryRolling`):** `correl(x, y, n)`, `beta(x, y, n)`, `cov(x, y, n)`.
- **Native higher-timeframe (`Expr.Htf`):** `htf("1w", close("BTC-USD") > sma(close("BTC-USD"), 20))` causally resamples `MarketView` via `resample_bars`, evaluates the inner expression on HTF bars, and aligns back via `align_htf_causal` (zero look-ahead on partial mid-week bars).

### Built-In TA-Lib Coverage (50+ pure `caps: []` kernels)

| Category | Built-In Kernels (`ta_series.blood` + `ta_ext.blood`) |
| --- | --- |
| **Overlap (11)** | `sma`, `ema`, `wma`, `hma`, `dema`, `tema`, `kama`, `midpoint`, `midprice`, `sar`, `vwap` |
| **Momentum (16)** | `rsi`, `macd`, `roc`, `rocp`, `cci`, `willr`, `mfi`, `cmo`, `mom`, `trix`, `ultosc`, `aroon`, `stoch`, `stochrsi`, `ppo`, `bop` |
| **Volume (4)** | `obv`, `ad`, `adosc`, `cmf` |
| **Volatility (8)** | `trange`, `atr`, `natr`, `bbands`, `keltner`, `donchian`, `supertrend`, `adx` |
| **Stats & Regression (13)** | `sum`, `var`, `stddev`, `zscore`, `pct_rank`, `rolling_min`, `rolling_max`, `linearreg`, `linearreg_slope`, `linearreg_r2`, `correl`, `cov`, `beta` |

*Deliberate omission:* ~60 legacy `CDL*` candlestick pattern heuristics are intentionally omitted to keep the core lean; build custom bar-pattern conditions directly with the formula DSL (`close(s) > open(s) && ...`).

Runnable example: [`examples/extending/01_formula_dsl_custom_factor.py`](../examples/extending/01_formula_dsl_custom_factor.py).

## Tier 2 — External Signals, Custom Stats & Custom Routers

1. **Inject external signals (`ExternalSeries`):** Compute ML predictions, macro regimes, or on-chain factors in Python/SQL/Rust and pass them via `external_series` / `--external` / mixed JSONL (`docs/schemas.md#2-barseries-bar--externalseries`). Vagus aligns causally (`ts <= bar.close_ts_ns`).
2. **Test timing edge rigorously (`ext_perm_mode`):**
   - `"lockstep"` (default): permutes `ExternalSeries` with the same bar-index map as OHLCV.
   - `"circular_shift"`: leaves OHLCV untouched and circularly shifts `ExternalSeries` — directly tests whether the external feature carries timing alpha.
   - `"independent"`: permutes OHLCV and `ExternalSeries` independently (`mix_seed(seed, 0x9E3779B9)`).
3. **Custom post-backtest stats:** Consume `BacktestResult.{equity_curve, trades, round_trip_trades, attribution}` directly in Python/JS for proprietary risk metrics, cluster analysis, or reporting.
4. **Custom venue routers:** Subclass `ExecutionRouter` (`examples/python/router_template.py`) — see reference adapters in [`examples/routers/`](../examples/routers/README.md) (`ccxt_router.py`, `nautilus_router.py`, `ibkr_router.py`) and invariants in [`docs/routers.md`](routers.md).

Runnable example: [`examples/extending/02_external_signal_and_custom_stats.py`](../examples/extending/02_external_signal_and_custom_stats.py).

## Tier 3 — Native Blood Extensions (`caps: []`)

1. **Stateful indicator (`packages/vagus_signals/`):**
   - Implement a pure `SignalSeries -> SignalSeries` kernel in `ta_ext.blood` (or a new sibling module), preserving `valid[i]` warmup semantics and zero `unsafe`.
   - Register it in `expr.blood` (`expr_key`, `encode_expr`, `decode_expr_cursor`), `expr_parser.blood` (`parse_expr_formula`, `substitute_expr_symbol`), and `vagus_engine/eval.blood` (`eval_expr_memo`).
   - Add golden-number + prefix-invariance tests in `signals_tests.blood` / `engine_tests.blood`.
2. **Portfolio optimizer (`packages/vagus_risk/optimize.blood`):**
   - Accept shrunk covariance `cov: [Vec<f64>]` and `max_weight: f64`, return normalized box-constrained `Vec<f64>` (`sum == 1.0`, `0 <= w_i <= max_weight`).
   - Add a `WeightingMode` variant in `vagus_engine/ast.blood`, dispatch in `eval.blood`, and expose in `vagus_rpc.handle_optimize_weights_json`.
3. **Custom audit check (`packages/vagus_audit/`):**
   - Add a `kind` arm in `runner.blood` (`eval_single_check_mv`) returning `AuditCheckOutcome { kind, label, passed, observed, threshold, detail }`, keeping thresholds caller-supplied (zero hardcoded policy).
4. **Verify sequentially:** `blood check && blood lint && blood test`.

Template: [`examples/extending/03_custom_blood_indicator_template.blood`](../examples/extending/03_custom_blood_indicator_template.blood).
