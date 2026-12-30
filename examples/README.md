# Vagus Examples

Runnable examples, real public market datasets, strategy presets, integrations, and the client-side web studio.

| Folder | What it demonstrates |
| --- | --- |
| [`data/`](data/README.md) | Real multi-year public OHLCV datasets (`crypto_spot_real.jsonl`, `tradfi_etfs_real.jsonl`), sample account state, and venue execution rules. |
| [`presets/`](presets/README.md) | Four ready-to-run `StrategySpec` JSON presets (2 classic trend/momentum baselines + 2 intentional fail cases). |
| [`audit/`](audit/README.md) | Sample user-configured `vagus audit` checklist demonstrating PSR, MinTRL, empirical DSR, prefix invariance, and stress checks. |
| [`python/`](python/README.md) | Zero-dependency Python `ctypes` C-ABI client (`VGBN v1` packer), JSON-vs-binary parity demo, and vendor-neutral `ExecutionRouter` template. |
| [`mcp/`](mcp/README.md) | Stdio MCP server setup for Claude Code, Cursor, and OpenCode so AI agents call Vagus instead of hand-coding quant math. |
| [`studio/`](studio/README.md) | Dark-mode Web Strategy Studio & Research Lab running pure-Blood `vagus.wasm` and `@vagus/ui` Web Components client-side. |
