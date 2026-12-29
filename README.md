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

## Showcase Examples

Everything under `examples/` is clean, anonymized, and reproducible:

- **Strategy presets** ([examples/presets/](examples/presets/)):
  - [`h5_spot_perp_ls.json`](examples/presets/h5_spot_perp_ls.json) — Spot BTC + Free USDC + Crypto alt L/S perps (`PUMP`, `VVV`, `ETH`, `SOL` vs `XRP`, `SUI`) + TradFi metal perps (`XYZ-GOLD`, `XYZ-SILVER`), MR `0.50` floor, `25%` HWM halt, kill switch.
  - [`tradfi_dual_momentum.json`](examples/presets/tradfi_dual_momentum.json) — `SPY` / `QQQ` / `EFA` / `TLT` / `GLD` / `SHY` dual momentum with macro filter & hysteresis.
  - [`macro_3state_rotation.json`](examples/presets/macro_3state_rotation.json) — 3-state macro rotation (BTC Accumulation → Top-K Momentum w/ rank buffer & inverse-vol → Cash) with synchronized MCPT config.
- **Deterministic sample datasets** ([examples/data/](examples/data/)):
  - Regenerate anytime with `python3 examples/data/generate_sample_data.py` (zero third-party dependencies):
    - `crypto_tradfi_multi.jsonl` (10 symbols × 365 daily bars across 6 regimes, including crash wicks & funding shifts)
    - `tradfi_etfs.jsonl` (6 ETFs × 504 daily bars with equity drawdown & bond/gold flight-to-safety)
    - `account_h5.json` (`$100,000` anonymized sample account snapshot)
    - `venue_rules.json` (18 venue execution & maintenance-margin rules)
- **Web Strategy Theater** ([examples/studio/web/](examples/studio/web/)) — dark-mode vanilla ES-module cockpit (zero npm/bundler).
- **MCP Guide** ([examples/mcp/README.md](examples/mcp/README.md)) — Claude Code, Cursor, and OpenCode setup.

## Quick Start

Requires [Blood](https://github.com/anomalyco/blood) `v0.0.26`, Clang 16+, and `wasm-ld` (for Wasm builds).

### Verify the Workspace

```sh
blood check && blood lint
blood test
```

### 1. CLI

```sh
blood build vagus_cli.main -o vagus
./vagus backtest --strategy examples/presets/h5_spot_perp_ls.json --data examples/data/crypto_tradfi_multi.jsonl
./vagus mcpt     --strategy examples/presets/macro_3state_rotation.json --data examples/data/crypto_tradfi_multi.jsonl
./vagus plan     --strategy examples/presets/h5_spot_perp_ls.json --account examples/data/account_h5.json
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
- [MCP Prototype Builder Guide](examples/mcp/README.md)

## License

MIT — see [LICENSE](LICENSE).
