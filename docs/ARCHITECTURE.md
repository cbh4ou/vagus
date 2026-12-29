# Vagus Architecture

Vagus is a zero-lookahead multi-sleeve TradFi & Crypto quantitative strategy engine, risk governor, statistical verifier (MCPT / DSR / walk-forward), and live web studio built in **Blood `v0.0.26`**.

## Guiding Principles

1. **Capability-isolated pure core (`caps: []`):** All market math, signal evaluation, risk governance, backtesting, statistical verification, chart/tearsheet rendering, and C/Wasm ABI bridges declare `caps: []` in their `package.blood`. Only thin outer shells (`vagus_cli`, `vagus_server`, `vagus_mcp`) hold host capabilities.
2. **Causal / zero-lookahead by construction:** Signals at step `t` only observe bars `<= t` (strictly closed at or before `decision_ts_ns`). Orders generated at close of bar `t` execute on bar `t + 1` (e.g., `next_open` or VWAP proxy) unless an explicit same-bar slippage model is selected.
3. **One engine across every surface:** The exact same Blood packages power the CLI, local web studio, MCP server, C shared library (`cdylib` + `--emit-header`), and freestanding WebAssembly module (`wasm32-unknown-unknown`).
4. **Deterministic verification:** Every randomized procedure (MCPT permutations, bootstrap CIs) takes an explicit `seed: u64`. All core invariants are tested with `pkg/verify` property tests and zero-allocation hot-path `@budget(max_heap_allocs: 0)` checks where appropriate.
5. **No unaudited crypto or TLS in production:** Vagus does not embed unaudited pure-Blood TLS or crypto for live exchange trading; external market-data fetchers and live order routers sit outside the pure core and exchange JSON contracts defined in [schemas.md](schemas.md).

## Package Graph & Capability Boundaries

```text
                        ┌──────────────────────┐
                        │     vagus_core       │  caps: []
                        │  types, JSON schema  │
                        └──────────┬───────────┘
           ┌───────────────────────┼───────────────────────┐
           ▼                       ▼                       ▼
   ┌───────────────┐       ┌───────────────┐       ┌───────────────┐
   │ vagus_signals │       │  vagus_risk   │       │  vagus_stats  │
   │   caps: []    │       │   caps: []    │       │   caps: []    │
   └───────┬───────┘       └───────┬───────┘       └───────┬───────┘
           └───────────┬───────────┘                       │
                       ▼                                   │
               ┌───────────────┐                           │
               │ vagus_engine  │  caps: []                 │
               │ causal sim    │                           │
               └───────┬───────┘                           │
                       └─────────────────┬─────────────────┘
                                         ▼
                                 ┌───────────────┐
                                 │ vagus_report  │  caps: []
                                 │ SVG & MD      │
                                 └───────┬───────┘
         ┌───────────────┬───────────────┼───────────────┐
         ▼               ▼               ▼               ▼
 ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
 │  vagus_abi   │ │  vagus_cli   │ │ vagus_server │ │  vagus_mcp   │
 │   caps: []   │ │ Fs/Env/Stdio │ │ HTTP/SSE UI  │ │ Stdio MCP    │
 │ C11 + Wasm32 │ │    /Clock    │ │  local only  │ │  for agents  │
 └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘
```

| Package | Caps | Responsibility |
| --- | --- | --- |
| `vagus_core` | `[]` | Shared structs/enums (`StrategySpec`, `BarSeries`, `AccountState`, `VenueRules`, `RiskConfig`, `ExecutionPlan`, `TradeIntent`, `BacktestResult`, `McptResult`), JSON codecs (`@derive(std.Json)`), validation helpers. |
| `vagus_signals` | `[]` | Streaming `O(1)` indicators (EMA, Wilder RSI/ATR, Bollinger, Donchian, Z-score, realized vol, funding/basis regime) and multi-sleeve target-weight generators. |
| `vagus_risk` | `[]` | Portfolio risk governor: per-symbol/sleeve caps, gross/net leverage caps, vol-targeting, drawdown throttle/circuit-breaker, kill-switch, venue tick/lot/min-notional rounding -> `ExecutionPlan`. |
| `vagus_engine` | `[]` | Zero-lookahead bar-by-bar multi-sleeve simulator with explicit fees (maker/taker bps), spread/slippage/impact bps, perp funding rates, equity/drawdown curve, and trade ledger. |
| `vagus_stats` | `[]` | Performance stats (CAGR, Sharpe, Sortino, Calmar, MaxDD, profit factor, expectancy, turnover), seeded MCPT (bar-return & sign/block permutation), DSR, bootstrap CIs, walk-forward splits. |
| `vagus_report` | `[]` | Deterministic SVG chart emission (equity curve, underwater drawdown, MCPT null histogram, sleeve attribution) and Markdown tearsheets (`pkg/md` / `pkg/svg`). |
| `vagus_abi` | `[]` | Non-generic `@export` entry points for `cdylib` (`--emit-header vagus.h`) and freestanding `wasm32-unknown-unknown` (`--emit cdylib`). Accepts/returns JSON bytes or flat `@repr(C)` structs. |
| `vagus_cli` | `[.Fs, .Env, .Stdio, .Clock]` | CLI (`backtest`, `mcpt`, `plan`, `report`, `schema`) reading CSV/JSON bar series and emitting JSON/Markdown/SVG. |
| `vagus_server` | `[.Clock, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio, .Env]` | Local-only web studio (`127.0.0.1`) serving live SVG/HTML dashboards, strategy explorer, and MCPT diagnostics over `pkg/http`. Must never allow untrusted handler traps (`try`/`catch`, `checked_*`, `get_view`). |
| `vagus_mcp` | `[.Fs, .Stdio, .Clock, .Env]` | Stdio MCP server exposing `vagus_backtest`, `vagus_mcpt`, `vagus_plan`, and `vagus_validate` tools to AI agents. |

## Blood `v0.0.26` Conventions & Guardrails

- **Toolchain pin:** `workspace.blood` pins `toolchain: "0.0.26"`.
- **Every member sets `caps`:** Omitting `caps` on a local workspace member grants all host capabilities even if a caller sets `Dep.caps: []`. Always declare `caps: []` explicitly on pure packages.
- **No external pinned `0.0.25` deps:** `qianorbit/pulse` currently pins `toolchain: "0.0.25"` and does not pass `blood check` on `0.0.26` without updating its lock/pin. Vagus uses integer UTC epoch nanoseconds (`i64`) directly inside `vagus_core`.
- **HTTP safety:** In `vagus_server`, runtime traps exit the whole server process with status `101`. Validate all inputs with `get_view`, `std.num.parse_*`, `try`/`catch`, and bounds-checked helpers before indexing or dividing.
- **Float & precision policy:** Use `f64` for indicators, returns, and statistical tests with explicit finiteness checks (reject `NaN`/`Inf` in inputs and outputs). Round order quantities and prices strictly to `VenueRules` (`lot_size`, `tick_size`, `min_notional`) before emitting `TradeIntent`.
- **JS/Wasm integer safety:** Unix nanosecond timestamps (`~1.79e18` in 2026) exceed JavaScript `Number.MAX_SAFE_INTEGER` (`9.007e15`). Native JSON uses `i64`; browser/Wasm consumers must parse timestamps with `BigInt` (or use `ts_ns_str` where documented).
- **Zero private refs:** This is a public repository. Keep all examples synthetic or derived from public market symbols (e.g., `BTC-PERP`, `ETH-PERP`, `SPY`, `QQQ`, `GLD`, `TLT`).
- **Silent pattern rule (`#7118`):** In `match`/`is`/`let`/`catch`, `{ CONST }` always binds a local variable, never a constant. Write `{ CONST: CONST }` when matching a constant.
- **Verification cadence:** Run `blood test <pkg>` in inner loops; run `blood check && blood lint` (and `blood build` for binaries/Wasm) as the finish gate.
