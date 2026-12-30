# Vagus Examples

Runnable examples, real public market datasets, strategy presets, integrations, and the client-side web studio.

| Folder | What it demonstrates |
| --- | --- |
| [`data/`](data/README.md) | Real multi-year public OHLCV datasets (`crypto_spot_real.jsonl`, `tradfi_etfs_real.jsonl`), sample account state, and venue execution rules. |
| [`presets/`](presets/README.md) | Eleven ready-to-run `StrategySpec` JSON presets (classic trend/momentum, risk-parity/HRP+HTF, AST expr+stops, and fail cases). |
| [`audit/`](audit/README.md) | Sample user-configured `vagus audit` checklist demonstrating PSR, MinTRL, empirical DSR, prefix invariance, and stress checks. |
| [`python/`](python/README.md) | Zero-dependency Python `ctypes` C-ABI client (`VGBN v1` packer), JSON-vs-binary parity demo, and vendor-neutral `ExecutionRouter` template. |
| [`routers/`](routers/README.md) | Zero-dep reference execution router adapters for CCXT, NautilusTrader, and IBKR (`--dry-run`). |
| [`extending/`](extending/README.md) | 3-tier extension examples (Formula DSL & HTF, external signals + custom stats, pure Blood indicator template). |
| [`mcp/`](mcp/README.md) | Stdio MCP server setup for Claude Code, Cursor, and OpenCode (15 tools). |
| [`studio/`](studio/README.md) | Dark-mode Web Strategy Studio & Research Lab running pure-Blood `vagus.wasm` and `@vagus/ui` Web Components client-side. |
