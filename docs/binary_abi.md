# Vagus Binary Columnar ABI (`VGBN v1`) & Export Index

Zero-copy, little-endian, 8-byte-aligned columnar market-data container for **Blood `vagus_abi` (ABI v2, `0.6.0`)**, **Wasm32 (`wasm32-unknown`)**, **C11 (`libvagus.so`)**, **Python (`numpy.frombuffer`)**, and **JS (`BigInt64Array` / `Float64Array`)**.

## 1. Byte Layout (`VGBN v1`)

### Header (`28 bytes`, offset `0..28`)

| Offset | Field | Type | Value / Invariant |
| --- | --- | --- | --- |
| `0..4` | `magic` | `[u8; 4]` | ASCII `"VGBN"` (`0x56, 0x47, 0x42, 0x4E`) |
| `4..8` | `version` | `u32` LE | `1` |
| `8..12` | `flags` | `u32` LE | `0` (readers reject non-zero) |
| `12..16` | `n_syms` | `u32` LE | Instrument count (`>= 1`) |
| `16..20` | `n_bars` | `u32` LE | Aligned timeline length (`>= 1`) |
| `20..24` | `n_ext` | `u32` LE | Optional external feature series count (`>= 0`) |
| `24..28` | `reserved` | `u32` LE | `0` |

### Variable Metadata + Padding (starting at offset `28`)

1. **Symbols (`n_syms` entries):** `(len: u16 LE, name: [u8; len])` UTF-8 (e.g. `"BTC-USD"`, `"SPY"`).
2. **External series names (`n_ext` entries):** `(name_len: u16 LE, name: [u8; name_len])` UTF-8 (e.g. `"DXY"`, `"VIX"`).
3. **Alignment pad:** `(8 - (offset % 8)) % 8` zero bytes so `data_offset % 8 == 0`.

### Aligned Numeric Arrays (`data_offset`, row-major `sym_idx * n_bars + bar_idx`)

Let `N = n_syms * n_bars`. Total size: `data_offset + 8 * n_bars + 48 * N + 8 * n_ext * n_bars`.

| Order | Array | Type | Count | Notes |
| --- | --- | --- | --- | --- |
| 1 | `timestamps` | `i64` LE | `n_bars` | Strictly ascending UTC epoch `close_ts_ns` |
| 2–5 | `opens`, `highs`, `lows`, `closes` | `f64` LE | `N` each | `0.0` pre-listing; causal forward-fill after listing |
| 6 | `volumes` | `f64` LE | `N` | `0.0` when unlisted or forward-filled |
| 7 | `fundings` | `f64` LE | `N` | Perp funding rate in bps (`0.0` for spot/TradFi) |
| 8 | `ext_values` | `f64` LE | `n_ext * n_bars` | Aligned external series; `NaN` for missing/pre-start |

Decoders must validate magic/version/flags, overflow-safe byte counts, exact `total_bytes == buf.len()`, valid UTF-8 names, and strictly ascending `timestamps`.

## 2. Export Index (`packages/vagus_abi/lib.blood` — 27 `@export` symbols)

Caller-owned two-call buffer convention: `needed = vagus_*(..., out_ptr, out_len)`. If `needed > out_len`, reallocate to `needed` bytes and retry. In Wasm32 use `blood_alloc(size, 16) >>> 0` and `blood_free(ptr, size)`.

| Export | Signature | Purpose |
| --- | --- | --- |
| `vagus_abi_version` | `() -> u32` | Returns `2` (unchanged by additive `v0.4–v0.6` exports). |
| `vagus_version` | `(out) -> u64` | Writes `"0.6.0 (schema 1.0)"`. |
| `vagus_run_bin` | `(req, bin, out) -> u64` | Backtest + optional MCPT from JSON request + `VGBN v1` buffer. |
| `vagus_parse_csv_json` | `(in, out) -> u64` | Parse OHLCV CSV via `pkg/csv` into `BarSeries[]` JSON. |
| `vagus_csv_to_bin` | `(in, out) -> u64` | Parse OHLCV CSV directly into a `VGBN v1` buffer. |
| `vagus_validate_json` | `(in, out) -> u64` | Validate `StrategySpec` JSON invariants. |
| `vagus_run_json` | `(in, out) -> u64` | Run causal backtest (+ optional MCPT) from JSON request. |
| `vagus_plan_json` | `(in, out) -> u64` | Compute Vagal-Brake-guarded `ExecutionPlan`. |
| `vagus_sweep_json` | `(in, out) -> u64` | Parameter grid sweep (`GridResult`). |
| `vagus_wfo_json` | `(in, out) -> u64` | Rolling walk-forward optimization (`WfoResult`). |
| `vagus_mcpt_curves_json` | `(in, out) -> u64` | IS/WF-MCPT with percentile fan bands (`McptCurveBands`). |
| `vagus_split_eval_json` | `(in, out) -> u64` | CV split evaluation (`SplitEvalResult`, named params + `param1..3`). |
| `vagus_analytics_json` | `(in, out) -> u64` | Return analytics & monthly heatmap (`AnalyticsReport`). |
| `vagus_permute_bars_json` | `(in, out) -> u64` | `bar_perm`, `block_perm`, or `stationary_bootstrap` generator. |
| `vagus_cscv_pbo_json` | `(in, out) -> u64` | Exact CSCV / Probability of Backtest Overfitting (`CscvResult`). |
| `vagus_audit_json` | `(in, out) -> u64` | User-configured stress audit (`AuditReport`, `ExternalSeries`-aware). |
| `vagus_eval_expr_json` | `(in, out) -> u64` | Evaluate `expr.blood` JSON AST or `parse_expr_formula` string (`"expr"` / `"formula"`). |
| `vagus_eval_weights_json` | `(in, out) -> u64` | Evaluate strategy AST target weights without full simulation. |
| `vagus_run_signals_json` | `(in, out) -> u64` | Discrete signal backtest simulator. |
| `vagus_run_orders_json` | `(in, out) -> u64` | Stateful order simulator (`market`, `limit`, `stop`, `bracket`, `oco`). |
| `vagus_resample_json` | `(in, out) -> u64` | Causal UTC OHLCV resampler (`1m..1w`). |
| `vagus_lob_replay_json` | `(in, out) -> u64` | Integer-tick L2 order-book replay (`LobReplayResult`). |
| `vagus_options_json` | `(in, out) -> u64` | Black-Scholes pricing, implied volatility, and Greeks (`delta`/`gamma`/`theta`/`vega`/`rho`). |
| `vagus_optimize_weights_json` | `(in, out) -> u64` | Covariance optimizers (`min_variance`, `mean_variance`, `hrp`, Ledoit–Wolf shrinkage). |
| `vagus_run_portfolio_signals_json` | `(in, out) -> u64` | Multi-asset discrete signal portfolio simulator (`run_portfolio_signals`). |
| `vagus_dashboard_svg_json` | `(in, out) -> u64` | 4-panel dark-mode `1200x720` Dashboard SVG XML. |
| `vagus_tearsheet_md_json` | `(in, out) -> u64` | Markdown tearsheet report. |

All 27 exports are wrapped in `examples/python/vagus.py` (`VagusClient`, incl. `options(...)`, `optimize_weights(...)`, `run_portfolio_signals(...)`).
