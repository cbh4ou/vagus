# Vagus

Zero-lookahead multi-sleeve TradFi & Crypto quantitative strategy engine, risk governor, Monte Carlo Permutation Test (MCPT) verifier, and live web studio written in [Blood](https://github.com/anomalyco/blood) (`v0.0.26`).

## Design Principles

- **Provably pure core (`caps: []`):** Signals, risk governance, backtest execution, statistical verification, chart/report generation, and the Wasm/C ABI bridge declare zero host capabilities — no filesystem, no network, no ambient clock.
- **Zero-lookahead by construction:** Every bar step exposes only data strictly available at `bar.close_ts_ns` for signal evaluation; orders fill on subsequent execution bars under explicit venue rules, fees, slippage, and funding.
- **One engine, every surface:** The exact same Blood core powers the CLI, local web studio, MCP stdio server, C shared library (`cdylib` + generated header), and freestanding WebAssembly module (`wasm32-unknown-unknown`).
- **Anti-overfitting built in:** Seeded MCPT, deflated Sharpe ratio (DSR), walk-forward evaluation, and bootstrap confidence intervals are first-class outputs, not afterthoughts.

## Workspace Layout

```text
packages/
  vagus_core/      # Pure domain types & canonical JSON contracts (caps: [])
  vagus_signals/   # Streaming zero-lookahead indicators & sleeve signal generators (caps: [])
  vagus_risk/      # Portfolio risk governor, drawdown/exposure caps & venue rounding (caps: [])
  vagus_engine/    # Multi-sleeve causal backtester & fill/fee/funding simulator (caps: [])
  vagus_stats/     # Seeded MCPT, DSR, bootstrap CIs & risk-adjusted metrics (caps: [])
  vagus_report/    # SVG chart & Markdown tearsheet renderer (caps: [])
  vagus_abi/       # Freestanding Wasm32 & C11 ABI exports (caps: [])
  vagus_cli/       # CLI runner (backtest, mcpt, plan, inspect)
  vagus_server/    # Local web studio HTTP/SSE server
  vagus_mcp/       # Stdio MCP server for AI agents
docs/
  ARCHITECTURE.md  # Capability boundaries, module graph & Blood v0.0.26 conventions
  schemas.md       # Canonical JSON contract schemas shared across all packages
```

## Quick Start

Requires [Blood](https://blood-lang.org) `0.0.26`, Clang 16+, and `wasm-ld` (for Wasm builds).

```sh
blood check
blood test
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Shared JSON Contract Schemas](docs/schemas.md)

## License

MIT — see [LICENSE](LICENSE).
