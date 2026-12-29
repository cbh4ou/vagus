# Vagus

**Live Web App:** [https://cbh4ou.github.io/vagus/](https://cbh4ou.github.io/vagus/) *(100% client-side in-browser Blood WebAssembly — zero server required)*

**Brain → Vagal Brake → Blood.**

Vagus is a zero-lookahead multi-sleeve TradFi & Crypto quantitative strategy engine, safety governor, statistical verifier (MCPT / Deflated Sharpe / walk-forward), and dark-mode live web studio built in [Blood](https://github.com/anomalyco/blood) (`v0.0.26`).

Its name reflects its design: strategies propose target allocations (**Brain**), a deterministic risk governor clamps leverage, margin ratio, liquidation buffer, HWM drawdown, and kill-switch state before any order leaves (**Vagal Brake**), and every mathematical calculation runs inside capability-isolated `caps: []` **Blood** packages shared across CLI, C11 ABI, freestanding WebAssembly, HTTP/WS Studio, and MCP.

## Architecture

```text
  Brain (AI / Quant / Presets)          Vagal Brake (vagus_risk)            Surfaces (Thin I/O Shells)
  ────────────────────────────          ────────────────────────            ──────────────────────────
  StrategySpec (schema v1.0)    ──►     Live RiskGauges:                    • vagus_cli    (Fs/Stdio/Clock)
  • Spot + Free Collateral              • margin_ratio vs floor             • vagus_server (HTTP/WS Studio)
  • Crypto Long/Short Perps             • liq_buffer_pct                    • vagus_mcp    (Stdio MCP)
  • TradFi ETFs / Metal Perps           • drawdown vs HWM halt              • vagus_abi    (C11 .so + .h)
  • Causal BarSeries (i64 ns)           • kill_switch -> flatten only                      & vagus.wasm
                                        Sequenced ExecutionPlan:
  vagus_signals / vagus_engine          Phase 1: reduce_only closes         All core packages: caps: []
  (zero-lookahead, 1-bar fill)          Phase 2: projected MR recheck       No fs · no net · no ambient clock
  vagus_stats (seeded MCPT/DSR)         Phase 3: rounded venue-legal opens
```

| Package | Caps | Role |
| --- | --- | --- |
| `vagus_core` | `[]` | Canonical v1.0 domain types, JSON codecs, UTC `i64` epoch ns helpers, deterministic PRNG. |
| `vagus_signals` | `[]` | Streaming `O(1)` causal indicators, portfolio stats, Black-Scholes pricing & Greeks. |
| `vagus_risk` | `[]` | Vagal Brake risk gauges, exposure/drawdown/margin clamps, kill switch, sequenced `ExecutionPlan`. |
| `vagus_engine` | `[]` | Declarative multi-sleeve strategy evaluator & causal bar-by-bar simulator (fees, slippage, funding). |
| `vagus_stats` | `[]` | Seeded multi-asset `IS-MCPT` / `WF-MCPT`, Deflated Sharpe Ratio, bootstrap CIs, attribution. |
| `vagus_report` | `[]` | Deterministic SVG chart emission & Markdown tearsheets. |
| `vagus_lob` | `[]` | Optional integer-tick L2 order book, dual-clock queue/fill simulator, and replay ABI. |
| `vagus_abi` | `[]` | Non-generic `@export` C11 `cdylib` (`vagus.h`) & freestanding `wasm32-unknown` (`vagus.wasm`). |
| `vagus_cli` | `[.Fs, .Env, .Stdio, .Clock]` | Command-line runner (`backtest`, `mcpt`, `plan`, `schema`). |
| `vagus_server` | `[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]` | Local-only (`127.0.0.1`) HTTP/WS API and web studio host. |
| `vagus_mcp` | `[.Clock, .Env, .Fs, .Stdio]` | Stdio MCP server exposing Vagus tools to AI agents. |

## Formal & Property Guarantees (`pkg/verify`)

Core invariants are verified with deterministic property tests and `pkg/verify`:

- **Zero look-ahead (prefix invariance):** Evaluating `bars[0..t]` matches `bars[0..T]` at bar `t` across randomized price paths.
- **Vagal Brake safety floor:** No emitted `ExecutionPlan` breaches `margin_ratio_floor`, and `kill_switch: true` emits exclusively `reduce_only` flatten intents.
- **Sequencing & weight conservation:** Phase 1 `reduce_only` closes/trims strictly precede Phase 3 opens/resizes; all orders obey venue `lot_size`, `tick_size`, `min_qty`, and `min_notional`.
- **Deterministic statistics:** Re-running MCPT with the same `seed: u64` reproduces identical p-values and null distributions.
- **No unaudited crypto/TLS:** Vagus deliberately keeps exchange I/O and credentials outside the pure core; external routers exchange the documented JSON contracts in [docs/schemas.md](docs/schemas.md).

## What's New in `v0.3.0`

- **Composable Quant Core (`caps: []`, zero `unsafe`):**
  - Recursive expression AST (`vagus_signals/expr.blood`) and 25+ warmup-preserving TA batch kernels (`ta_series.blood`).
  - Discrete signal & stateful order simulation (`run_signals`, `run_orders`, `SimSession`: `market`, `limit`, `stop`, `stop_trail`, `bracket`, `oco_group`).
  - Return analytics (`compute_analytics_report`), UTC OHLCV resampling (`1m..1w` + causal HTF alignment), and CV splitters (`split_rolling`, `split_expanding`, `split_ranges`, `split_purged_embargo`).
  - Optional L2 microstructure engine (`packages/vagus_lob`: integer-tick `L2Book`, dual-clock exchange, queue models, `Gtc`/`Gtx`/`Ioc`/`Fok`).
- **Composable Validation Primitives (`vagus_stats` + `vagus_permute_bars_json`):** Synchronized multi-asset bar permutation, fixed block permutation, and Politis–Romano stationary bootstrap (`stationary_bootstrap_series`, `compute_block_bootstrap_ci`) exposed alongside one-call MCPT (`run_is_mcpt_with_curves`), WFO (`vagus_wfo_json`), and split-eval (`vagus_split_eval_json`).
- **Vendor-Neutral Execution Contracts ([docs/routers.md](docs/routers.md)):** Canonical FIX/OMS-style `TradeIntent` fields (`time_in_force`, `post_only`, `stop_price`, `contingency`, `max_slippage_bps`, `exec_algo`, `position_side`), opt-in `RiskConfig` controls (`max_order_notional_usd`, `daily_loss_limit_frac`), and general presets (`risk_preset_spot_long_only`, `risk_preset_perp_margin`). Pair with any user-owned Execution Router ([`examples/python/router_template.py`](examples/python/router_template.py)) — live exchange adapters and keys stay outside the pure core.
- **Binary Columnar ABI (`VGBN v1`, [docs/binary_abi.md](docs/binary_abi.md)):** Little-endian, 8-byte-aligned zero-copy container eliminating multi-MB JSON bar parsing across Wasm (`vagus_run_bin`), C11 (`libvagus.so`), Python (`pack_vgbn`), and JS (`encodeMarketVgbn`).
- **Native `pkg/csv` Loader & Multicore Parallel MCPT:** `parse_ohlcv_csv` across CLI/Python/Wasm, deterministic `std.tasks.PoolTasks` MCPT (`--workers N`), `vagus sweep`, `vagus wfo`, `pkg/bsqlite` run history (`--save-db` / `vagus history`), and zero-dep Python package (`examples/python/pyproject.toml`).
- **Vagus Studio ([https://cbh4ou.github.io/vagus/](https://cbh4ou.github.io/vagus/)):** Visual Strategy Tree Builder synced two-way with JSON, Strategy A vs B overlay, CSV/JSONL drag-and-drop upload, and `VGBN` fast-path timing badge (`vagus.wasm` ~`1.48 MB` uncompressed, `1,475,237 B`).

### Where Vagus Fits

Different quant tools solve different layers intentionally — Vagus is a **pure, embeddable research + risk-planning engine**, not a replacement for every category:

| Category / Tool | Primary Strength | Runtime / Sandbox | Composable Stats & Risk | Live Execution & Custody |
| --- | --- | :---: | :---: | :---: |
| **Vagus (`v0.3.0`)** | Zero-dep declarative engine, C11/Wasm embedding, AI/MCP guardrails | Blood `v0.0.26` (`caps: []`, ~`1.48 MB` Wasm) | Built-in primitives + presets (`permute_bars`, MCPT, WFO, Vagal Brake) | Intentionally external (user-owned router via `ExecutionPlan`) |
| **Python + Numba notebook stack** | Exploratory data science, massive ecosystem, custom research scripts | Python + LLVM JIT (no browser Wasm) | Bring your own / compose libraries | External (e.g. REST/WS wrappers) |
| **Dedicated live OMS/EMS engines** | Production exchange adapters, order reconciliation, live connectivity | Native / Python | Typically external research layer | **Yes** (built-in live venue adapters & OMS) |
| **Hosted SaaS builders** | Turnkey cloud brokerage and automated retail execution | Proprietary cloud | Limited to platform defaults | **Yes** (managed brokerage) |

## Performance & Parity Benchmarks

Measured on **real public multi-year daily OHLCV** (`crypto_spot_real.jsonl`: `2,182` bars × `10` Coinbase majors `2021–2026`; `tradfi_etfs_real.jsonl`: `2,009` bars × `6` US ETFs `2019–2026`) comparing **Blood `v0.0.26`** (pure `caps: []`, zero Numba, zero Python) against **Numba `@njit`** and **VectorBT `1.2.2`**.

### Speed & Memory (`crypto_binary_trend_rotation`, `2,182 × 10` real Coinbase bars)

| Benchmark | Blood `v0.2.0` (Pure, NO Numba) | Numba `@njit` | VectorBT `1.2.2` |
| --- | ---: | ---: | ---: |
| **Cold-start CLI** *(Blood 8w incl. 500-perm MCPT + SVG/MD/JSON)* | **`114.1 ms`** | `872.5 ms` (`7.6×`) | `3,247.8 ms` (`28.5×`) |
| **Warm single backtest** (`score_only` / minimal loop) | **`0.447 ms`** *(`full` `2.054 ms`)* | `0.332 ms` | `16.396 ms` (`36.7×`) |
| **Warm single backtest (`VGBN` vs JSON)** | **`20.42 ms`** *(Wasm V8 `VGBN`)* / **`23.97 ms`** *(`.so VGBN`)* / `80.54 ms` *(`.so JSON`)* | — | — |
| **Warm 500-perm IS-MCPT** *(bit-identical `p = 0.0359`)* | **`61.0 ms`** *(8w; `vagus bench`: `54.7 ms`, `9,143 perms/s`)* / `109.6 ms` *(4w)* / `298.6 ms` *(1w)* / `1,250.1 ms` *(Wasm V8)* | `209.1 ms` *(1c, `3.4×`)* | `24,948.4 ms` est. *(`409×`)* |
| **Peak RSS memory** *(fresh process)* | **`23.2 MB`** *(8w + `bsqlite`)* | `170.9 MB` (`7.4×`) | `394.0 MB` (`17.0×`) |

*Blood's 8-worker `std.tasks.PoolTasks` IS-MCPT is **`3.4×` faster than single-core Numba `@njit`** and **`409×` faster than VectorBT** with bit-identical `p = 0.0359`. `VGBN v1` cuts ABI latency by **`3.36×–3.94×`** vs JSON.*

### Apples-to-Apples Parity vs VectorBT `1.2.2`

- **Exact-fill replay parity** (cash-buffered `vbt.Portfolio.from_orders`): **`max |Δ| = $0.0000`** (`r = 1.000000`) across all 3 tested multi-year presets.
- **Independent from-scratch Python/VectorBT strategy replica:**
  - `crypto_naive_rsi_fail` (`2,182 × 10`): **`r = 1.000000`**, equity delta **`$3.54`** (`0.00%`), Sharpe `0.5077` vs `0.5077`.
  - `crypto_binary_trend_rotation` (`2,182 × 10`): **`r = 0.9986`**, equity delta **`+0.77%`**, Sharpe `0.7110` vs `0.7156`.
  - `tradfi_dual_momentum` (`2,009 × 6`): **`r = 0.9903`**, equity delta **`-0.97%`**, Sharpe `0.6137` vs `0.6155`.

Reproduce anytime with `./dist/vagus bench examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --permutations 500 --runs 5`.

## Showcase Examples (Real Public Multi-Year Data)

Everything under `examples/` uses **real, publicly sourced historical OHLCV data** (documented in [examples/data/DATA_SOURCES.md](examples/data/DATA_SOURCES.md)) — zero synthetic toy bars, zero private credentials or accounts:

- **Real public datasets** ([examples/data/](examples/data/)):
  - `crypto_spot_real.jsonl` — **10 Coinbase spot majors** (`BTC-USD`, `ETH-USD`, `SOL-USD`, `LINK-USD`, `AAVE-USD`, `ADA-USD`, `DOGE-USD`, `XRP-USD`, `LTC-USD`, `AVAX-USD`), `2021-01-01` → `2026-12-22` (`20,229` daily bars, staggered listing starts).
  - `tradfi_etfs_real.jsonl` — **6 US ETFs** (`SPY`, `QQQ`, `EFA`, `TLT`, `GLD`, `SHY`), `2019-01-02` → `2026-12-29` (`12,054` dividend/split-adjusted daily bars).
  - `account_sample.json` — clean `$100,000` sample spot account marked at real closes.
  - `venue_rules.json` — 17 venue execution rules (`coinbase_spot` 4/8 bps, `us_etf` 0.5/1 bps, `"*"` fallback).
- **4 honest strategy presets** ([examples/presets/](examples/presets/)):
  - [`crypto_binary_trend_rotation.json`](examples/presets/crypto_binary_trend_rotation.json) — **Classic · Crypto Trend Rotation** (`BTC-USD > SMA(100)` + 2% hysteresis → Top-3 inverse-vol momentum, weekly rebalance → Cash). Real `IS-MCPT` `p = 0.0359` (`PASS`).
  - [`tradfi_dual_momentum.json`](examples/presets/tradfi_dual_momentum.json) — **Classic · TradFi Dual Momentum** (`SPY`/`QQQ`/`EFA` top-2 above macro trend → `TLT`/`GLD`/`SHY`, `2019–2026` adjusted ETFs). Real `IS-MCPT` `p = 0.4072` (honest out-of-sample report).
  - [`crypto_unfiltered_chase_fail.json`](examples/presets/crypto_unfiltered_chase_fail.json) — **Fail Case · Unfiltered 7d Chase** (daily Top-3 `7d` chase, zero rank buffer, zero deadband, no trend gate — `5,870` trades, `80.8%` max drawdown, DSR `0.02`).
  - [`crypto_naive_rsi_fail.json`](examples/presets/crypto_naive_rsi_fail.json) — **Fail Case · Naive RSI Dip Buyer** (unshielded `RSI(14) < 35` long-only dip buyer — `2,361` trades, real `IS-MCPT` `p = 0.3014`, `FAIL`).
- **Web Strategy Theater** ([examples/studio/web/](examples/studio/web/)) — dark-mode vanilla ES-module cockpit with dual-pane Equity + Underwater Drawdown chart, `Linear`/`Log` & `$`/`%` toggles, clickable benchmark legends, live per-bar scrubbing, and selectable in-browser Wasm MCPT (`50` / `200` / `500` perms) with live millisecond timing badge.
- **MCP Guide** ([examples/mcp/README.md](examples/mcp/README.md)) — Claude Code, Cursor, and OpenCode setup.

## Quick Start

Requires [Blood](https://github.com/anomalyco/blood) `v0.0.26`, Clang 16+, and `wasm-ld` (for Wasm builds).

### Verify the Workspace

```sh
blood check && blood lint
blood test
```

### 1. CLI, Research Suite & Benchmark

```sh
blood build vagus_cli.main -o vagus
./vagus run     examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --permutations 500 --workers 4 --save-db runs.db
./vagus history runs.db
./vagus bench   examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --permutations 500 --runs 5 --workers 8
./vagus sweep   examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --param gate_sma_len=50,100,150,200
./vagus wfo     examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --param gate_sma_len=50,100,150 --train 500 --test 180 --step 180
./vagus plan    examples/presets/crypto_binary_trend_rotation.json --data examples/data/crypto_spot_real.jsonl --account examples/data/account_sample.json
```

### 2. Python C-ABI Bridge (`cdylib` + Header)

```sh
blood build --emit cdylib --emit-header vagus.h -o libvagus.so
```

```python
import ctypes, json

lib = ctypes.CDLL("./libvagus.so")
# Calls exported non-generic `vagus_*` ABI functions declared in vagus.h
# (pure caps: [], zero ambient I/O; pass JSON bytes matching docs/schemas.md v1.0).
```

### 3. Live Web Strategy Studio (GitHub Pages Wasm or Cloud Run / Antigravity Apps)

- **Try it immediately in the browser:** [https://cbh4ou.github.io/vagus/](https://cbh4ou.github.io/vagus/) — runs the compiled freestanding `vagus.wasm` engine directly client-side (preset switching, JSON validation, Vagal Brake sliders, Kill Switch, MCPT histogram, and 4-panel Dashboard SVG export).

```sh
# Option A: serve live engine + studio via `vagus serve`
blood build vagus_server.main -o vagus-server
./vagus-server --port 8787
# Open http://127.0.0.1:8787

# Option B: Cloud Run / Antigravity Apps (binds 0.0.0.0:$PORT automatically)
PORT=8080 ./dist/vagus serve --studio examples/studio/web

# Option C: compile freestanding Wasm32 core and serve statically
blood build --emit cdylib --target wasm32-unknown -o examples/studio/web/vagus.wasm
python3 -m http.server 8080 -d examples
# Open http://127.0.0.1:8080/studio/web/
```

When neither `vagus serve` nor `./vagus.wasm` is detected, the studio transparently enters **Data Inspector mode** and displays real `examples/data/` fixtures without fabricating backtest or MCPT results.

### 4. MCP Server (Claude Code / Cursor / OpenCode)

See [examples/mcp/README.md](examples/mcp/README.md) and [examples/mcp/mcp.example.json](examples/mcp/mcp.example.json).

## Blood Ecosystem Note

Vagus targets [`anomalyco/blood`](https://github.com/anomalyco/blood) **`v0.0.26`** (pinned in `workspace.blood`). Every pure member explicitly declares `caps: []` because omitted `caps` on a local workspace member grants full host capabilities in Blood `0.0.26`. Timestamps use UTC epoch nanoseconds (`i64`) directly inside `vagus_core`; JavaScript clients parse `*_ts_ns` fields losslessly via `BigInt` (`parseJsonLossless` in `examples/studio/web/engine_client.js`).

## Documentation

- [Architecture & Capability Boundaries](docs/ARCHITECTURE.md)
- [Canonical v1.0 JSON Contract Schemas](docs/schemas.md)
- [Execution Routers & `TradeIntent` Contract](docs/routers.md)
- [MCP Prototype Builder Guide](examples/mcp/README.md)

## License

MIT — see [LICENSE](LICENSE).
