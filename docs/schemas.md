# Vagus Canonical JSON Contract Schemas (`v1`)

All packages (`vagus_core`, `vagus_signals`, `vagus_risk`, `vagus_engine`, `vagus_stats`, `vagus_report`, `vagus_abi`, `vagus_cli`, `vagus_server`, `vagus_mcp`) serialize and deserialize the **exact** field names, units, and types defined here using `@derive(std.Json)`.

## Global Conventions

- **Schema version:** `"schema_version": "1.0"` on top-level specs and results.
- **Field naming:** `snake_case`.
- **Timestamps:** `i64` UTC epoch nanoseconds (`ts_ns`, `open_ts_ns`, `close_ts_ns`, `as_of_ts_ns`).
  - *JS/Wasm note:* 2026 nanosecond timestamps (`~1.79e18`) exceed `Number.MAX_SAFE_INTEGER`. Use `BigInt` or lossless JSON parsers in JavaScript clients.
- **Ratios & percentages:**
  - `*_frac`: dimensionless fraction (e.g., `0.15` = 15%, `1.0` = 100%).
  - `*_bps`: basis points (e.g., `5.0` = 0.05% = 5 bps).
- **Money & prices:** `f64` denominated in `quote_currency` (default `"USD"`). All floats must be finite (`!is_nan && !is_infinite`).
- **Signed positions / deltas:** Positive = long/buy, negative = short/sell, `0.0` = flat.
- **Canonical enum wire strings:** `snake_case` (or documented explicitly per enum).

---

## 1. `StrategySpec`

Defines a multi-sleeve strategy configuration.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `schema_version` | `str` | yes | `"1.0"` |
| `id` | `str` | yes | Stable identifier (`[a-z0-9_-]+`) |
| `name` | `str` | yes | Human-readable display name |
| `timeframe` | `str` | yes | Bar cadence (e.g. `"1m"`, `"5m"`, `"15m"`, `"1h"`, `"4h"`, `"1d"`) |
| `annualization_bars` | `f64` | yes | Bars per year (`365*24=8760` for crypto `1h`, `252` for TradFi `1d`, etc.) |
| `initial_equity` | `f64` | yes | Starting capital in quote currency (`> 0`) |
| `quote_currency` | `str` | yes | e.g. `"USD"`, `"USDC"` |
| `rebalance_every_bars` | `u64` | yes | Minimum bar interval between rebalances (`>= 1`) |
| `fill_timing` | `str` | yes | `"next_open"` \| `"next_close"` |
| `slippage_bps` | `f64` | yes | One-way slippage penalty in bps (`>= 0`) |
| `sleeves` | `Vec<SleeveSpec>` | yes | Non-empty list of independent strategy sleeves |
| `risk` | `RiskConfig` | yes | Portfolio-level risk governor config |
| `venues` | `Vec<VenueRules>` | yes | Execution & fee rules keyed by `symbol` (or `default` fallback) |

### `SleeveSpec`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `id` | `str` | yes | Unique sleeve ID within strategy |
| `name` | `str` | yes | Display name |
| `kind` | `str` | yes | `"trend_ema"` \| `"breakout_donchian"` \| `"mean_rev_rsi"` \| `"vol_carry"` \| `"buy_and_hold"` \| `"custom"` |
| `asset_class` | `str` | yes | `"crypto_perp"` \| `"crypto_spot"` \| `"equity"` \| `"etf"` \| `"fx"` \| `"commodity"` |
| `symbols` | `Vec<str>` | yes | Non-empty list of traded symbols |
| `weight_frac` | `f64` | yes | Target capital allocation (`>= 0`, sum across enabled sleeves `<= max_gross_leverage` or normalized) |
| `enabled` | `bool` | yes | Toggle without removing config |
| `params` | `Vec<ParamKV>` | yes | Ordered key/value parameters (`key: str`, `value: f64`) to avoid unseeded maps |

```json
{
  "schema_version": "1.0",
  "id": "vagus_demo_balanced",
  "name": "Balanced TradFi + Crypto Demo",
  "timeframe": "1d",
  "annualization_bars": 252.0,
  "initial_equity": 100000.0,
  "quote_currency": "USD",
  "rebalance_every_bars": 1,
  "fill_timing": "next_open",
  "slippage_bps": 4.0,
  "sleeves": [
    {
      "id": "crypto_trend",
      "name": "Crypto EMA Trend",
      "kind": "trend_ema",
      "asset_class": "crypto_perp",
      "symbols": ["BTC-PERP", "ETH-PERP"],
      "weight_frac": 0.4,
      "enabled": true,
      "params": [
        { "key": "fast_len", "value": 12.0 },
        { "key": "slow_len", "value": 48.0 }
      ]
    },
    {
      "id": "equity_breakout",
      "name": "ETF Donchian Breakout",
      "kind": "breakout_donchian",
      "asset_class": "etf",
      "symbols": ["SPY", "GLD"],
      "weight_frac": 0.6,
      "enabled": true,
      "params": [
        { "key": "entry_len", "value": 20.0 },
        { "key": "exit_len", "value": 10.0 }
      ]
    }
  ],
  "risk": {
    "max_gross_leverage": 1.5,
    "max_net_leverage": 1.0,
    "max_symbol_weight_frac": 0.35,
    "max_sleeve_weight_frac": 0.65,
    "target_annual_vol_frac": 0.15,
    "vol_lookback_bars": 20,
    "max_drawdown_halt_frac": 0.2,
    "drawdown_throttle_start_frac": 0.1,
    "drawdown_throttle_min_scale": 0.25,
    "max_turnover_frac_per_bar": 0.5,
    "min_trade_notional": 100.0
  },
  "venues": [
    {
      "symbol": "BTC-PERP",
      "venue": "perp_sim",
      "asset_class": "crypto_perp",
      "allow_short": true,
      "tick_size": 0.1,
      "lot_size": 0.001,
      "min_qty": 0.001,
      "min_notional": 10.0,
      "maker_fee_bps": 2.0,
      "taker_fee_bps": 5.0,
      "max_leverage": 5.0,
      "funding_interval_hours": 8
    }
  ]
}
```

---

## 2. `BarSeries`

Strictly ascending OHLCV(+funding) bar history for one symbol.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `symbol` | `str` | yes | Instrument symbol (e.g. `"BTC-PERP"`, `"SPY"`) |
| `asset_class` | `str` | yes | Matches `VenueRules.asset_class` |
| `timeframe` | `str` | yes | Bar cadence (e.g. `"1h"`, `"1d"`) |
| `bars` | `Vec<Bar>` | yes | Strictly ascending by `open_ts_ns` and `close_ts_ns` |

### `Bar`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `open_ts_ns` | `i64` | yes | Bar open UTC epoch ns (`< close_ts_ns`) |
| `close_ts_ns` | `i64` | yes | Bar close UTC epoch ns (decision timestamp) |
| `open` | `f64` | yes | `> 0`, finite |
| `high` | `f64` | yes | `>= max(open, close)` and `>= low` |
| `low` | `f64` | yes | `> 0`, `<= min(open, close)` |
| `close` | `f64` | yes | `> 0`, finite |
| `volume` | `f64` | yes | `>= 0`, finite (base asset units) |
| `funding_rate_bps` | `f64` | yes | Funding charged to longs in bps for this bar (`0.0` for spot/TradFi) |

```json
{
  "symbol": "BTC-PERP",
  "asset_class": "crypto_perp",
  "timeframe": "1d",
  "bars": [
    {
      "open_ts_ns": 1735689600000000000,
      "close_ts_ns": 1735776000000000000,
      "open": 93500.0,
      "high": 95200.0,
      "low": 92900.0,
      "close": 94650.0,
      "volume": 12450.5,
      "funding_rate_bps": 1.0
    }
  ]
}
```

---

## 3. `AccountState`

Point-in-time portfolio snapshot fed into the risk governor and execution planner.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `as_of_ts_ns` | `i64` | yes | Snapshot timestamp (UTC epoch ns) |
| `cash` | `f64` | yes | Free/settled quote currency cash |
| `equity` | `f64` | yes | Mark-to-market total equity (`cash + unrealized_pnl`) |
| `peak_equity` | `f64` | yes | Historical high-water mark (`>= equity`) |
| `drawdown_frac` | `f64` | yes | `(peak_equity - equity) / peak_equity` in `[0, 1]` |
| `realized_pnl` | `f64` | yes | Cumulative realized PnL (after fees & funding) |
| `unrealized_pnl` | `f64` | yes | Current open mark-to-market PnL |
| `fees_paid` | `f64` | yes | Cumulative trading fees paid (positive cost) |
| `funding_paid` | `f64` | yes | Cumulative funding paid (positive = cost, negative = received) |
| `halted` | `bool` | yes | `true` if drawdown halt / kill-switch is active |
| `positions` | `Vec<PositionState>` | yes | Open positions (empty or non-zero `qty`) |

### `PositionState`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `symbol` | `str` | yes | Instrument symbol |
| `sleeve_id` | `str` | yes | Owning sleeve ID (or `"aggregate"`) |
| `qty` | `f64` | yes | Signed base quantity (`+` long, `-` short) |
| `avg_entry_price` | `f64` | yes | Volume-weighted average entry price (`> 0` when `qty != 0`) |
| `mark_price` | `f64` | yes | Current mark price (`> 0`) |
| `notional` | `f64` | yes | `qty * mark_price` (signed) |
| `unrealized_pnl` | `f64` | yes | `(mark_price - avg_entry_price) * qty` |

---

## 4. `VenueRules`

Per-symbol execution, sizing, fee, and leverage constraints.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `symbol` | `str` | yes | Instrument symbol (or `"*"` for fallback rule) |
| `venue` | `str` | yes | Venue identifier (e.g. `"perp_sim"`, `"equity_sim"`) |
| `asset_class` | `str` | yes | `"crypto_perp"` \| `"crypto_spot"` \| `"equity"` \| `"etf"` \| `"fx"` \| `"commodity"` |
| `allow_short` | `bool` | yes | Whether negative target quantities are permitted |
| `tick_size` | `f64` | yes | Price increment (`> 0`) |
| `lot_size` | `f64` | yes | Quantity increment (`> 0`) |
| `min_qty` | `f64` | yes | Minimum order quantity (`>= 0`) |
| `min_notional` | `f64` | yes | Minimum absolute order notional in quote currency (`>= 0`) |
| `maker_fee_bps` | `f64` | yes | Maker fee rate in bps (`>= 0`) |
| `taker_fee_bps` | `f64` | yes | Taker fee rate in bps (`>= 0`) |
| `max_leverage` | `f64` | yes | Symbol-level max abs notional / equity (`> 0`) |
| `funding_interval_hours` | `u64` | yes | `0` for spot/TradFi, e.g. `8` or `1` for perpetuals |
| `maint_margin_rate` | `f64` | no | Maintenance margin rate (default `0.05`) |
| `lot_step` | `f64` | no | Optional lot step alias overriding `lot_size` when `> 0` |
| `min_notional_usd` | `f64` | no | Optional min notional override when `> min_notional` |
| `default_order_type` | `str` | no | Default order type for normal rebalance intents (default `"market"`) |
| `default_time_in_force` | `str` | no | Default TIF for normal rebalance intents (default `"GTC"`) |
| `default_post_only` | `bool` | no | Default maker-only flag for normal rebalance intents (default `false`) |
| `default_max_slippage_bps` | `f64` | no | Default max slippage guard in bps (default `0.0`) |
| `default_exec_algo` | `str` | no | Optional default slicing hint (`"TWAP"`, `"VWAP"`, `"ICEBERG"`, default `""`) |

---

## 5. `RiskConfig`

Portfolio-level risk governor parameters.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `max_gross_leverage` | `f64` | yes | Sum of `|weight_i|` across symbols (`> 0`) |
| `max_net_leverage` | `f64` | yes | `|sum(weight_i)|` cap (`>= 0`) |
| `max_symbol_weight_frac` | `f64` | yes | Max `|weight|` per symbol (`> 0`) |
| `max_sleeve_weight_frac` | `f64` | yes | Max gross weight per sleeve (`> 0`) |
| `target_annual_vol_frac` | `f64` | yes | Portfolio vol target (`0.0` disables vol-scaling) |
| `vol_lookback_bars` | `u64` | yes | Trailing realized-vol window (`>= 2` when vol target active) |
| `max_drawdown_halt_frac` | `f64` | yes | Hard halt / flatten threshold in `(0, 1]` |
| `drawdown_throttle_start_frac` | `f64` | yes | Drawdown fraction where linear risk scaling begins |
| `drawdown_throttle_min_scale` | `f64` | yes | Floor multiplier applied before halt in `[0, 1]` |
| `max_turnover_frac_per_bar` | `f64` | yes | Max one-way turnover (`sum(|delta_w|)`) per rebalance bar |
| `min_trade_notional` | `f64` | yes | Suppress trades smaller than this quote value |
| `margin_ratio_floor` | `f64` | no | Optional perp margin-ratio floor (`0.0` disables; e.g. `0.50`) |
| `min_liq_buffer_pct` | `f64` | no | Optional perp liquidation-buffer floor (`0.0` disables) |
| `max_drawdown_halt_pct` | `f64` | no | Optional drawdown halt alias (`0.0` disables) |
| `kill_switch` | `bool` | no | Forces Phase 1 `reduce_only` market `IOC` flatten intents only |
| `drift_deadband_pct` | `f64` | no | Suppress rebalances smaller than this weight drift |
| `min_notional_usd` | `f64` | no | Optional min notional floor override (`0.0` disables) |
| `max_order_notional_usd` | `f64` | no | Optional Phase 3 per-order notional cap (`0.0` disables; never clips Phase 1 flattens) |
| `daily_loss_limit_frac` | `f64` | no | Optional session loss halt fraction (`0.0` disables; triggers `reduce_only` flatten) |

---

## 6. `ExecutionPlan` & `TradeIntent`

Output of `vagus_risk`: validated, rounded, venue-legal order intents ready for simulation or an external execution adapter.

### `ExecutionPlan`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `schema_version` | `str` | yes | `"1.0"` |
| `strategy_id` | `str` | yes | Source `StrategySpec.id` |
| `as_of_ts_ns` | `i64` | yes | Decision timestamp (strictly closed bar) |
| `equity` | `f64` | yes | Account equity used for sizing |
| `scale_applied` | `f64` | yes | Combined vol/drawdown/leverage scaling factor in `[0, 1+]` |
| `gross_target_weight` | `f64` | yes | Post-governor sum of `|target_weight|` |
| `net_target_weight` | `f64` | yes | Post-governor sum of `target_weight` |
| `halted` | `bool` | yes | `true` when drawdown circuit-breaker triggered |
| `governor_notes` | `Vec<str>` | yes | Human-readable explanations of every cap/clamp applied |
| `intents` | `Vec<TradeIntent>` | yes | Rounded, venue-legal order intents |
| `rejected` | `Vec<RejectedIntent>` | yes | Intents suppressed (`symbol`, `reason`, `raw_notional`) |

### `TradeIntent`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `symbol` | `str` | yes | Target instrument |
| `venue` | `str` | yes | Target venue from `VenueRules` |
| `side` | `str` | yes | `"buy"` \| `"sell"` |
| `order_type` | `str` | yes | `"market"` \| `"limit"` |
| `qty` | `f64` | yes | Strictly positive, quantized to `lot_size` (`>= min_qty`) |
| `limit_price` | `f64` | yes | Quantized to `tick_size` (`0.0` for market orders) |
| `estimated_notional` | `f64` | yes | `qty * ref_price` (`>= min_notional`) |
| `target_weight_frac` | `f64` | yes | Post-governor signed target weight |
| `current_weight_frac` | `f64` | yes | Pre-trade signed weight |
| `reduce_only` | `bool` | yes | `true` when strictly reducing existing exposure |
| `reason` | `str` | yes | e.g. `"rebalance"`, `"drawdown_halt"`, `"daily_loss_limit_halt"`, `"kill_switch_flatten"` |
| `phase` | `u64` | no | Execution stage (`1` = `reduce_only` trims/closes strictly before `3` = opens/resizes; default `3`) |
| `client_order_id` | `str` | no | Deterministic idempotency key (`vg_<hex16>`, default `""`) |
| `time_in_force` | `str` | no | `"GTC"`, `"IOC"`, `"FOK"`, `"DAY"`, `"GTD"` (default `"GTC"`; `"IOC"` on emergency halts) |
| `post_only` | `bool` | no | Maker-only flag (default `false`; forced `false` on emergency halts) |
| `stop_price` | `f64` | no | Trigger price for stop/stop-limit intents (default `0.0`) |
| `contingency` | `str` | no | Optional order relation (`"OCO"`, `"OTO"`, or `""`) |
| `contingency_group` | `str` | no | Optional group ID linking contingent orders (default `""`) |
| `max_slippage_bps` | `f64` | no | Optional slippage guard in bps (default `0.0`) |
| `exec_algo` | `str` | no | Optional slicing hint (`"TWAP"`, `"VWAP"`, `"ICEBERG"`, or `""`) |
| `position_side` | `str` | no | `"BOTH"` (one-way netting), `"LONG"`, or `"SHORT"` (default `"BOTH"`) |

---

## 7. `BacktestResult` & `McptResult`

### `BacktestResult`

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `schema_version` | `str` | yes | `"1.0"` |
| `strategy_id` | `str` | yes | Source `StrategySpec.id` |
| `start_ts_ns` | `i64` | yes | First evaluated bar timestamp |
| `end_ts_ns` | `i64` | yes | Final evaluated bar timestamp |
| `bars_evaluated` | `u64` | yes | Number of simulated bars |
| `initial_equity` | `f64` | yes | Starting capital |
| `final_equity` | `f64` | yes | Ending capital |
| `metrics` | `PerfMetrics` | yes | Summary performance statistics |
| `equity_curve` | `Vec<EquityPoint>` | yes | Per-bar equity/drawdown/exposure series |
| `trades` | `Vec<TradeFill>` | yes | Executed fills in chronological order |
| `sleeve_metrics` | `Vec<SleeveAttribution>` | yes | Per-sleeve PnL & return attribution |
| `final_account` | `AccountState` | yes | Terminal account state |
| `warnings` | `Vec<str>` | yes | Non-fatal alignment, data, or risk warnings |

### `PerfMetrics`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `total_return_frac` | `f64` | yes | `(final_equity / initial_equity) - 1.0` |
| `cagr_frac` | `f64` | yes | Annualized geometric return |
| `annual_vol_frac` | `f64` | yes | Annualized return volatility |
| `sharpe` | `f64` | yes | Annualized Sharpe ratio (0% risk-free baseline) |
| `sortino` | `f64` | yes | Annualized Sortino ratio |
| `calmar` | `f64` | yes | `cagr_frac / max_drawdown_frac` (`0.0` if drawdown is 0) |
| `max_drawdown_frac` | `f64` | yes | Peak-to-trough max drawdown in `[0, 1]` |
| `max_drawdown_bars` | `u64` | yes | Longest underwater duration in bars |
| `win_rate_frac` | `f64` | yes | Fraction of winning trades |
| `profit_factor` | `f64` | yes | Gross profit / gross loss (`0.0` if no losses) |
| `avg_trade_return_bps` | `f64` | yes | Mean trade return in bps |
| `total_turnover_frac` | `f64` | yes | Cumulative one-way turnover |
| `total_fees` | `f64` | yes | Total trading fees paid |
| `total_funding` | `f64` | yes | Total funding paid (positive = cost) |
| `total_slippage` | `f64` | yes | Total estimated slippage cost |
| `trade_count` | `u64` | yes | Total executed fills |

### `EquityPoint`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `ts_ns` | `i64` | yes | Bar close UTC epoch ns |
| `equity` | `f64` | yes | Total mark-to-market equity |
| `cash` | `f64` | yes | Cash balance |
| `drawdown_frac` | `f64` | yes | Drawdown at bar close in `[0, 1]` |
| `gross_leverage` | `f64` | yes | Gross exposure / equity |
| `net_leverage` | `f64` | yes | Net exposure / equity |
| `bar_return_frac` | `f64` | yes | Single-bar portfolio return |

### `TradeFill`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `ts_ns` | `i64` | yes | Execution bar timestamp |
| `symbol` | `str` | yes | Instrument symbol |
| `sleeve_id` | `str` | yes | Source sleeve ID (or `"aggregate"`) |
| `side` | `str` | yes | `"buy"` \| `"sell"` |
| `qty` | `f64` | yes | Executed positive quantity |
| `fill_price` | `f64` | yes | Slippage-adjusted fill price |
| `notional` | `f64` | yes | `qty * fill_price` |
| `fee` | `f64` | yes | Trading fee paid |
| `slippage_cost` | `f64` | yes | Estimated slippage cost |
| `realized_pnl` | `f64` | yes | Realized PnL from closing portion (before fee) |

### `SleeveAttribution`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `sleeve_id` | `str` | yes | Sleeve identifier |
| `realized_pnl` | `f64` | yes | Cumulative realized PnL attributed |
| `fees_paid` | `f64` | yes | Cumulative fees attributed |
| `turnover_frac` | `f64` | yes | Cumulative sleeve turnover |
| `trade_count` | `u64` | yes | Number of fills attributed |

### `McptResult`

Statistical anti-overfitting verification result from `vagus_stats`.

| Field | Type | Required | Description / Invariant |
| --- | --- | --- | --- |
| `schema_version` | `str` | yes | `"1.0"` |
| `strategy_id` | `str` | yes | Source `StrategySpec.id` |
| `method` | `str` | yes | `"bar_return_perm"` \| `"sign_flip"` \| `"block_bootstrap"` |
| `metric` | `str` | yes | Objective evaluated (e.g. `"sharpe"`, `"profit_factor"`, `"total_return_frac"`) |
| `seed` | `u64` | yes | Deterministic RNG seed |
| `permutations` | `u64` | yes | Number of permutation trials (`N >= 1`) |
| `block_size` | `u64` | yes | Block length for block methods (`1` for IID) |
| `observed_score` | `f64` | yes | Unpermuted strategy score |
| `null_mean` | `f64` | yes | Mean of permuted distribution |
| `null_std` | `f64` | yes | Stddev of permuted distribution |
| `null_p50` | `f64` | yes | Median of permuted scores |
| `null_p95` | `f64` | yes | 95th percentile of permuted scores |
| `null_p99` | `f64` | yes | 99th percentile of permuted scores |
| `exceed_count` | `u64` | yes | Count of null trials with `score >= observed_score` |
| `p_value` | `f64` | yes | `(exceed_count + 1) / (permutations + 1)` (Phipson-Smyth exact correction) |
| `deflated_sharpe` | `f64` | yes | Deflated Sharpe Ratio probability in `[0, 1]` |
| `ci_lower_95` | `f64` | yes | Bootstrap 2.5% lower bound on objective metric |
| `ci_upper_95` | `f64` | yes | Bootstrap 97.5% upper bound on objective metric |
| `passed` | `bool` | yes | `p_value < alpha` (default `alpha = 0.05`) |
| `alpha` | `f64` | yes | Significance threshold used |
| `null_scores_sample` | `Vec<f64>` | yes | Optional sample/full null distribution for histogram rendering |

---

## 8. Composable Validation Primitive: `vagus_permute_bars_json`

Generates synchronized multi-asset resampled bar paths directly from `vagus_stats` so researchers can compose custom null-hypothesis tests, Monte Carlo pipelines, or block-bootstrap checks outside Vagus's one-call MCPT wrappers.

Request JSON:
```json
{
  "dataset": [ /* BarSeries[] */ ],
  "method": "stationary_bootstrap",
  "seed": 20260101,
  "block_size": 5,
  "mean_block_len": 10.0
}
```
- `method`: `"bar_perm"` (default, i.i.d. synchronized bar return permutation), `"block_perm"` (fixed block permutation of length `block_size`), or `"stationary_bootstrap"` (Politis–Romano geometric block bootstrap with mean length `mean_block_len`).

Response JSON:
```json
{
  "ok": true,
  "method": "stationary_bootstrap",
  "seed": 20260101,
  "series": [ /* BarSeries[] */ ]
}
```
