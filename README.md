# Vagus

[![CI](https://github.com/cbh4ou/vagus/actions/workflows/ci.yml/badge.svg)](https://github.com/cbh4ou/vagus/actions/workflows/ci.yml)
[![Pages](https://github.com/cbh4ou/vagus/actions/workflows/pages.yml/badge.svg)](https://github.com/cbh4ou/vagus/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Blood v0.0.26](https://img.shields.io/badge/blood-v0.0.26-8b1e3f.svg)](https://github.com/anomalyco/blood)

Vagus is a deterministic, capability-isolated (`caps: []`) quantitative backtesting, statistical validation, and risk-planning engine written in [Blood](https://github.com/anomalyco/blood), compiling to a native CLI, C11 shared library, and client-side WebAssembly module.

It is built for quant developers, Python/JS engineers, and AI-agent workflows that want to define strategies declaratively instead of hand-coding backtest loops and risk checks. One compiled pure-math core runs identically across the CLI, Python (`libvagus.so`), browser Wasm, and stdio MCP — eliminating research-to-live math drift while deliberately keeping exchange keys and live order routing outside the core.

**Live Browser Studio:** [https://cbh4ou.github.io/vagus/](https://cbh4ou.github.io/vagus/) (runs client-side WebAssembly, no server required)

## Quick Start

Requires [Blood](https://github.com/anomalyco/blood) `v0.0.26` and Clang 16+ (plus `wasm-ld` for Wasm builds).

```sh
git clone https://github.com/cbh4ou/vagus.git && cd vagus
blood test
blood build vagus_cli.main -o dist/vagus
./dist/vagus run examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --permutations 50 --workers 4
```

Example output (real multi-year Coinbase daily bars, 2021–2026):

```json
{"strategy_id":"crypto_binary_trend_rotation","bars":2182,"final_equity":379155.70,"total_return_frac":2.7916,"sharpe":0.7110,"max_drawdown_frac":0.4978,"after_tax_return_frac":1.8748,"trades":547,"mcpt":{"p_value":0.0196,"deflated_sharpe":0.2922,"permutations":50,"workers":4,"passed":true},"plan":null,"out_dir":""}
```

## Capabilities

- **Zero-lookahead strategy engine (`vagus_signals`, `vagus_engine`):** Declarative multi-sleeve `StrategySpec` JSON, recursive expression AST (`expr.blood`), 25+ warmup-preserving TA batch indicators, causal UTC OHLCV resampling (`1m..1w`), discrete signal and stateful order simulation (`market`, `limit`, `stop`, `stop_trail`, `bracket`, `oco_group`), fees, funding, and slippage.
- **Statistical validation (`vagus_stats`):** Seeded multicore IS-MCPT and WF-MCPT, Deflated Sharpe Ratio (`deflated_sharpe` and empirical-variance `deflated_sharpe_empirical`), Probabilistic Sharpe Ratio (`probabilistic_sharpe`), Min Track Record Length (`min_track_record_length`), exact CSCV / Probability of Backtest Overfitting (`vagus_cscv_pbo_json`), parameter grid sweeps (`sweep`), walk-forward optimization (`wfo`), CV splitters (`is_oos`, `rolling`, `expanding`, `purged_embargo`), return analytics with monthly returns, and composable path generators (`vagus_permute_bars_json`: `bar_perm`, `block_perm`, `stationary_bootstrap`).
- **User-configured audits & stress harnesses (`vagus_audit`):** Optional `caps: []` package exposing `check_prefix_invariance`, `run_friction_stress`, `run_tail_concentration`, `run_param_sensitivity`, and `run_audit` (`vagus audit` / `vagus_audit_json`) — zero hardcoded policies; callers supply the exact checks and thresholds appropriate for their strategy ([`examples/audit/README.md`](examples/audit/README.md)).
- **Pre-trade risk governor & canonical plans (`vagus_risk`):** Pure-math checks (drawdown throttle/halt, daily loss limit, max order notional, gross/net/symbol caps, optional perp margin and liquidation floors, `kill_switch`) emitting 3-phase `ExecutionPlan` JSON (`phase: 1` `reduce_only` closes strictly precede `phase: 3` opens) with FIX/OMS-style `TradeIntent` fields (`time_in_force`, `post_only`, `stop_price`, `contingency`, `max_slippage_bps`, `exec_algo`, `position_side`, `client_order_id`).
- **Optional L2 microstructure simulator (`vagus_lob`):** Integer-tick `L2Book`, dual-clock entry/response latency, `RiskAdverse` and `PowerProb` queue models, `Gtc`/`Gtx`/`Ioc`/`Fok`, maker rebates, and taker fees (`vagus_lob_replay_json`).
- **Multiple runtime surfaces:** Native CLI (`dist/vagus`), C11 shared library + header (`dist/libvagus.so`, `dist/vagus.h`), zero-dependency Python `ctypes` bridge with `VGBN v1` binary columnar encoding, freestanding `dist/vagus.wasm`, stdio MCP server (`vagus mcp`), and zero-dependency ES-module Web Components ([`packages/vagus-ui/`](packages/vagus-ui/README.md)).

### Limitations & Scope

- **No built-in live exchange execution or key custody:** Because pure core packages enforce `caps: []` at compile time, Vagus never opens sockets, stores API keys, or signs live orders. Connect it to your exchange, broker, OMS, or DEX via a thin Execution Router ([docs/routers.md](docs/routers.md)).
- **Blood compiler is alpha (`v0.0.26`):** Core math is guarded by 78 zero-dependency unit, golden-number, and property tests (`blood test`) to catch compiler regressions.
- **Wasm bundle size:** Uncompressed `dist/vagus.wasm` is `1,545,037 B` (~`1.55 MB`), suitable for web apps and workers rather than tiny edge snippets.
- **CLI version string:** `./dist/vagus version` currently prints `vagus 0.2.0 (schema 1.0)`.

## Real Examples

All bundled data under [`examples/data/`](examples/data/README.md) is real public historical OHLCV (see [`examples/data/DATA_SOURCES.md`](examples/data/DATA_SOURCES.md)). Browse all examples in [`examples/README.md`](examples/README.md).

### 1. Kill-Switch Risk Plan (`vagus plan`)

```sh
./dist/vagus plan examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl \
  --account examples/data/account_sample.json --kill-switch
```

Every emitted intent is forced to `phase: 1`, `order_type: "market"`, `time_in_force: "IOC"`, `reduce_only: true`, and `health_status: "KILL_SWITCH"` (abbreviated to the key fields of the returned JSON):

```json
{
  "halted": true,
  "kill_switch": true,
  "scale_applied": 0.0,
  "governor_notes": ["kill_switch_active: emitting reduce_only flatten intents only"],
  "intents": [
    {"symbol": "BTC-USD", "side": "sell", "order_type": "market", "qty": 0.7295, "reduce_only": true, "phase": 1, "time_in_force": "IOC", "reason": "kill_switch_flatten", "client_order_id": "vg_f63e3913bb73af70"},
    {"symbol": "ETH-USD", "side": "sell", "order_type": "market", "qty": 12.9459, "reduce_only": true, "phase": 1, "time_in_force": "IOC", "reason": "kill_switch_flatten", "client_order_id": "vg_825e6e315af68057"},
    {"symbol": "SOL-USD", "side": "sell", "order_type": "market", "qty": 165.75, "reduce_only": true, "phase": 1, "time_in_force": "IOC", "reason": "kill_switch_flatten", "client_order_id": "vg_8d0bdc8e78d5e3f5"}
  ],
  "risk_gauges": {"health_status": "KILL_SWITCH", "margin_ratio": 1.0, "liq_buffer_pct": 1.0}
}
```

### 2. Prefix-Invariance Check (`vagus verify`)

Verifies that evaluating `bars[0..t]` matches `bars[0..T]` at bar `t` (no look-ahead) alongside seeded MCPT:

```sh
./dist/vagus verify examples/presets/tradfi_dual_momentum.json \
  --data examples/data/tradfi_etfs_real.jsonl --permutations 20
```

```json
{"strategy_id":"tradfi_dual_momentum","prefix_invariant":true,"cuts_checked":3,"mismatch_bar":-1,"mcpt_p_value":0.2857,"mcpt_deflated_sharpe":0.4257,"mcpt_passed":false,"verified":true}
```

### 3. Parameter Sweep & Walk-Forward Optimization

```sh
./dist/vagus sweep examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --param gate_sma_len=50,100,150
```

```json
{"schema_version":"1.0","strategy_id":"crypto_binary_trend_rotation","param_key":"gate_sma_len","metric":"sharpe","best_value":100.0,"best_score":0.7110169501634265,"rows":[{"overrides":[{"key":"gate_sma_len","value":50.0}],"score":0.6881065901909471},{"overrides":[{"key":"gate_sma_len","value":100.0}],"score":0.7110169501634265},{"overrides":[{"key":"gate_sma_len","value":150.0}],"score":0.6371503261736988}]}
```

### 4. Python C-ABI Bridge & Execution Router

Build the C11 shared library once:

```sh
blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so
```

Then run the included demos ([`examples/python/README.md`](examples/python/README.md)):

```sh
python3 examples/python/demo_executor.py --permutations 10
python3 examples/python/router_template.py
```

Or call `VagusClient` directly from Python (uses only the standard library `ctypes`):

```python
import json
from pathlib import Path
from vagus import VagusClient

spec = json.loads(Path("examples/presets/tradfi_dual_momentum.json").read_text())
bars = [json.loads(l) for l in Path("examples/data/tradfi_etfs_real.jsonl").read_text().splitlines() if l.strip()]
acct = {
    "as_of_ts_ns": 0, "cash": 100000.0, "equity": 100000.0, "peak_equity": 100000.0,
    "drawdown_frac": 0.0, "realized_pnl": 0.0, "unrealized_pnl": 0.0,
    "fees_paid": 0.0, "funding_paid": 0.0, "halted": False, "positions": [],
}

with VagusClient() as client:
    plan = client.plan_rebalance(spec, bars, acct)
    perm = client.permute_bars(bars[:1], method="stationary_bootstrap", seed=42, mean_block_len=10.0)
    first = plan["intents"][0]
    print(f"ABI v{client.abi_version()} | intents={len(plan['intents'])} | first={first['side']} {first['qty']} {first['symbol']} | bootstrap_bars={len(perm['series'][0]['bars'])}")
```

Output:

```text
ABI v2 | intents=6 | first=buy 14.0 SPY | bootstrap_bars=2009
```

### 5. Local Web Studio (`@vagus/ui`) & MCP Server

```sh
# Static bundle with vagus.wasm + packages/vagus-ui/ (same layout as GitHub Pages)
./scripts/build_site.sh
python3 -m http.server 8080 -d _site

# Or serve via the built-in Blood HTTP/WS server
./dist/vagus serve --port 8787
```

For Claude Code, Cursor, or OpenCode stdio MCP setup (`./dist/vagus mcp`), see [`examples/mcp/README.md`](examples/mcp/README.md).

## Configuration

### CLI Subcommands & Flags

Verified from [`packages/vagus_cli/main.blood`](packages/vagus_cli/main.blood):

| Subcommand | Usage & key flags |
| --- | --- |
| `run` | `vagus run <strategy.json> --data <file.{jsonl,json,csv}> [--out <dir>] [--permutations <N>] [--workers <W>] [--seed <S>] [--account <file.json>] [--save-db <path>]` |
| `plan` | `vagus plan <strategy.json> --data <file> --account <account.json> [--venue <venue.json>] [--kill-switch]` |
| `verify` | `vagus verify <strategy.json> --data <file> [--permutations <N>] [--seed <S>]` |
| `audit` | `vagus audit <strategy.json> --data <file> --checks <checks.json>` |
| `bench` | `vagus bench <strategy.json> --data <file> [--permutations 500] [--runs 5] [--workers <W>] [--seed <S>]` |
| `sweep` | `vagus sweep <strategy.json> --data <file> --param <key=v1,v2,...> [--metric sharpe]` |
| `wfo` | `vagus wfo <strategy.json> --data <file> --param <key=v1,v2,...> [--train 500 --test 180 --step 180] [--metric sharpe]` |
| `eval-expr` | `vagus eval-expr <request.json>` |
| `history` | `vagus history <db>` |
| `serve` | `vagus serve [--host 127.0.0.1] [--port 8787] [--studio examples/studio/web] [--presets examples/presets] [--data examples/data]` |
| `mcp` | `vagus mcp` (newline-delimited JSON-RPC 2.0 over stdio) |
| `version` | `vagus version` |

### Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | If set (non-empty), `vagus serve` binds `0.0.0.0:$PORT` instead of `127.0.0.1:8787`. |
| `VAGUS_STUDIO_DIR` | `examples/studio/web` (fallback `./_site`) | Overrides the static directory served by `vagus serve`. |

### Contract Files

- `StrategySpec`, `RiskConfig`, `VenueRules`, `AccountState`, `ExecutionPlan`, `TradeIntent`, `BacktestResult`, `McptResult`, and `vagus_permute_bars_json`: see [`docs/schemas.md`](docs/schemas.md).
- Binary columnar input container (`VGBN v1`): see [`docs/binary_abi.md`](docs/binary_abi.md).
- Execution router invariants and `TradeIntent` field mapping: see [`docs/routers.md`](docs/routers.md).
- Blood toolchain pin (`toolchain: "0.0.26"`): [`workspace.blood`](workspace.blood).

## Development Setup

### Workspace Layout

| Package | `caps` | Role |
| --- | --- | --- |
| `packages/vagus_core` | `[]` | Canonical v1.0 domain types, JSON/CSV codecs, `VGBN v1` codec, UTC `i64` ns time, PRNG, resampler. |
| `packages/vagus_signals` | `[]` | Streaming indicators, expression AST (`expr.blood`), 25+ TA batch kernels, Black-Scholes Greeks. |
| `packages/vagus_risk` | `[]` | Vagal Brake gauges, risk presets, halt/daily-loss/notional clamps, 3-phase `ExecutionPlan` planner. |
| `packages/vagus_engine` | `[]` | Declarative strategy AST evaluator, causal multi-sleeve simulator, discrete `run_signals` & `run_orders`. |
| `packages/vagus_stats` | `[]` | IS/WF-MCPT, curve fan bands, DSR, sweeps, WFO, CV splitters, return analytics, stationary bootstrap. |
| `packages/vagus_report` | `[]` | Flexible JSON/dataset parsers, deterministic SVG dashboard and Markdown tearsheet emission. |
| `packages/vagus_lob` | `[]` | Optional integer-tick L2 order book, queue-position models, and dual-clock fill simulator. |
| `packages/vagus_audit` | `[]` | Optional zero-hardcoded-policy stress harnesses (`prefix_invariance`, friction, tail, sensitivity) and `run_audit`. |
| `packages/vagus_abi` | `[]` | Non-generic `@export` C11 `cdylib` (`vagus.h`) and freestanding `wasm32-unknown` (`vagus.wasm`) exports (ABI v2). |
| `packages/vagus_cli` | `[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]` | CLI entry point, parallel MCPT runner, `bsqlite` run history. |
| `packages/vagus_server` | `[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]` | HTTP/1.1 + WebSocket server for Vagus Studio and `@vagus/ui`. |
| `packages/vagus_mcp` | `[.Clock, .Env, .Fs, .Stdio]` | Stdio MCP server exposing Vagus tools to AI agents. |
| `packages/vagus-ui` | JS (zero deps) | Standalone ES-module Web Components (`<vagus-compare-chart>`, `<vagus-split-explorer>`, `<vagus-monthly-heatmap>`, `<vagus-lob-ladder>`). |

### Check, Lint, Test & Build

Run Blood commands sequentially in one directory (avoid concurrent Blood invocations in the same checkout):

```sh
blood check && blood lint && blood test
mkdir -p dist
blood build vagus_cli.main -o dist/vagus
blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so
blood build vagus_abi --emit cdylib --target wasm32-unknown -o dist/vagus.wasm
```

Contribution conventions, capability boundaries, and branching workflow (`dev` → PR → protected `main`) are documented in [`AGENTS.md`](AGENTS.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## License

MIT — see [LICENSE](LICENSE).
