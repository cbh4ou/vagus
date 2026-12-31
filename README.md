# Vagus

[![CI](https://github.com/cbh4ou/vagus/actions/workflows/ci.yml/badge.svg)](https://github.com/cbh4ou/vagus/actions/workflows/ci.yml)
[![Pages](https://github.com/cbh4ou/vagus/actions/workflows/pages.yml/badge.svg)](https://github.com/cbh4ou/vagus/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Blood v0.0.28](https://img.shields.io/badge/blood-v0.0.28-8b1e3f.svg)](https://github.com/anomalyco/blood)

Vagus (`v0.6.0`) is a deterministic, capability-isolated (`caps: []`) quantitative backtesting, statistical validation, and risk-planning engine written in [Blood](https://github.com/anomalyco/blood). One pure-math core compiles to a native CLI, C11 shared library (`libvagus.so`), freestanding WebAssembly (`vagus.wasm`), stdio MCP server, and zero-dependency [`@vagus/ui`](packages/vagus-ui/README.md) Web Components.

**Live Browser Showcase & Workbench:** [https://cbh4ou.github.io/vagus/](https://cbh4ou.github.io/vagus/) (interactive product showcase + full 7-tab Wasm32 Workbench at `/studio.html`, no server required)

## Quick Start

Requires [Blood](https://github.com/anomalyco/blood) `v0.0.28` and Clang 16+ (plus `wasm-ld` for Wasm builds).

```sh
git clone https://github.com/cbh4ou/vagus.git && cd vagus
blood check && blood lint && blood test
blood build vagus_cli.main -o dist/vagus
./dist/vagus run examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --permutations 50 --workers 4
```

Example output (real Coinbase daily bars, 2021–2026):

```json
{"strategy_id":"crypto_binary_trend_rotation","bars":2182,"final_equity":379155.70,"total_return_frac":2.7916,"sharpe":0.7110,"max_drawdown_frac":0.4978,"after_tax_return_frac":1.8748,"trades":547,"mcpt":{"p_value":0.0196,"deflated_sharpe":0.2922,"permutations":50,"workers":4,"passed":true},"plan":null,"out_dir":""}
```

## Capabilities

- **Zero-lookahead strategy engine:** Declarative `StrategySpec` JSON, recursive expression AST (`expr.blood`), 25+ TA batch indicators, causal UTC OHLCV resampling (`1m..1w`), discrete signal & stateful order simulation, fees, funding, slippage, and `ExternalSeries` alignment.
- **Statistical validation:** Multicore IS/WF-MCPT (with `ExternalSeries` co-permutation), curve fan bands, PSR, MinTRL, DSR (classic & empirical), exact CSCV-PBO, parameter sweeps, WFO, CV splitters (`is_oos`, `rolling`, `expanding`, `purged_embargo`), return analytics, and Politis–Romano stationary bootstrap.
- **Zero-policy stress audits (`vagus_audit`):** Caller-configured checks (`prefix_invariance`, `psr`, `min_trl`, `dsr`, `permutation`, `split_eval`, `friction_stress`, `tail_concentration`, `param_sensitivity`) via `vagus audit` / `run_audit`.
- **Pre-trade risk governor (`vagus_risk`):** Drawdown throttle/halt, daily loss limit, max order notional, gross/net/symbol caps, perp margin/liq floors, and `kill_switch` emitting 3-phase `ExecutionPlan` JSON (`phase: 1` `reduce_only` closes strictly before `phase: 3` opens).
- **Optional L2 microstructure (`vagus_lob`):** Integer-tick `L2Book`, dual-clock latency, `RiskAdverse`/`PowerProb` queue models, `Gtc`/`Gtx`/`Ioc`/`Fok`, maker rebates & taker fees.
- **Every surface shares `vagus_rpc`:** Native CLI, 28-export C11 ABI (`libvagus.so` + `vagus.h` + `VGBN v1`), freestanding `vagus.wasm` (incl. `vagus_render_field_rgba`), Python `ctypes` SDK, 15-tool stdio MCP server, HTTP/WS Studio server, and standalone `@vagus/ui` Web Components.

### Limitations & Scope

- **No live execution or key custody:** Pure core packages enforce `caps: []` at compile time. Connect your venue, broker, OMS, or DEX via a thin Execution Router ([docs/routers.md](docs/routers.md)).
- **Alpha compiler:** Blood `v0.0.28` is pre-1.0; core math is guarded by unit, golden-number, and `pkg/verify` property tests.
- **Single-threaded Wasm:** Client-side `vagus.wasm` runs single-threaded; native CLI uses `std.tasks.PoolTasks` (`--workers`).

## Common Workflows

All bundled market data is real public historical OHLCV ([`examples/data/DATA_SOURCES.md`](examples/data/DATA_SOURCES.md)). Browse all examples in [`examples/README.md`](examples/README.md).

```sh
# 1. Kill-switch ExecutionPlan (every intent forced to phase 1, market IOC, reduce_only)
./dist/vagus plan examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl \
  --account examples/data/account_sample.json --kill-switch

# 2. Prefix-invariance (zero-lookahead) verification + MCPT
./dist/vagus verify examples/presets/tradfi_dual_momentum.json \
  --data examples/data/tradfi_etfs_real.jsonl --permutations 20

# 3. User-configured audit checklist, parameter sweep & WFO
./dist/vagus audit examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --checks examples/audit/sample_checks.json
./dist/vagus sweep examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --param gate_sma_len=50,100,150
./dist/vagus wfo examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --param gate_sma_len=50,100,150 --train 500 --test 180 --step 180

# 4. C11 shared library + Wasm + Python SDK (all 27 ABI exports wrapped)
blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so
blood build vagus_abi --emit cdylib --target wasm32-unknown -o dist/vagus.wasm
python3 examples/python/demo_executor.py --permutations 10
python3 examples/python/router_template.py

# 5. Web Studio (static Wasm bundle or live Blood HTTP/WS server)
./scripts/build_site.sh && python3 -m http.server 8080 -d _site
./dist/vagus serve --port 8787
```

For stdio MCP setup (`./dist/vagus mcp`) in Claude Code, Cursor, or OpenCode, see [`examples/mcp/README.md`](examples/mcp/README.md).

## CLI & Environment Reference

| Subcommand | Purpose / key flags |
| --- | --- |
| `run` | `vagus run <spec.json> --data <file.{jsonl,json,csv}> [--external <file>] [--out <dir>] [--permutations <N>] [--workers <W>] [--seed <S>] [--account <file>] [--save-db <db>]` |
| `plan` | `vagus plan <spec.json> --data <file> --account <file> [--venue <file>] [--kill-switch]` |
| `verify` | `vagus verify <spec.json> --data <file> [--external <file>] [--permutations <N>] [--seed <S>]` |
| `audit` | `vagus audit <spec.json> --data <file> --checks <checks.json> [--external <file>]` |
| `bench` | `vagus bench <spec.json> --data <file> [--external <file>] [--permutations 500] [--runs 5] [--workers <W>] [--seed <S>]` |
| `sweep` | `vagus sweep <spec.json> --data <file> --param <k=v1,v2,...> [--external <file>] [--metric sharpe]` |
| `wfo` | `vagus wfo <spec.json> --data <file> --param <k=v1,v2,...> [--external <file>] [--train 500 --test 180 --step 180] [--metric sharpe]` |
| `eval-expr` | `vagus eval-expr <request.json \| - \| --expr <json>>` |
| `history` | `vagus history <db>` |
| `tui` | `vagus tui <spec.json> --data <file> [--external <file>] [--snapshot] [--permutations <N>]` |
| `serve` | `vagus serve [--host 127.0.0.1] [--port 8787] [--studio <dir>] [--presets <dir>] [--data <dir>]` |
| `mcp` | `vagus mcp` (newline-delimited JSON-RPC 2.0 over stdio; 15 tools) |
| `version` / `help` | Print `vagus 0.6.0 (schema 1.0)` or CLI usage |

Env vars: `PORT` (binds `0.0.0.0:$PORT` for Cloud Run), `VAGUS_STUDIO_DIR`, `VAGUS_PRESETS_DIR`, `VAGUS_DATA_DIR`.

## Documentation

- [Architecture & Package Graph (14 packages, caps, routes, MCP tools)](docs/ARCHITECTURE.md)
- [Canonical JSON Schemas (`v1`)](docs/schemas.md)
- [Binary Columnar ABI (`VGBN v1`) & 27-Export Index](docs/binary_abi.md)
- [Extending Vagus (DSL, HTF, External Signals, Native Blood)](docs/EXTENDING.md)
- [Execution Routers](docs/routers.md) & [Reference Adapters (`ccxt`, `nautilus`, `ibkr`)](examples/routers/README.md)
- [Extending Examples](examples/extending/README.md) & [Benchmark Harness](benchmarks/README.md)
- [Roadmap (`v0.3.0` → `v1.0.0`)](docs/ROADMAP.md)
- [Contributing & Branching Rules](AGENTS.md)

## License

MIT — see [LICENSE](LICENSE).
