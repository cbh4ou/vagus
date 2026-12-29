# Vagus MCP Prototype Builder Guide

Connect Claude Code, Cursor, or OpenCode to `vagus mcp` over stdio so an AI agent can author, validate, backtest, MCPT-test, and rebalance strategies against the exact same capability-isolated (`caps: []`) Blood core used by the CLI and Web Studio.

## 1. Build the MCP Binary

```sh
blood build vagus_mcp.main -o ~/.local/bin/vagus-mcp
```

Or use the unified CLI entry point if you have `vagus` on your `PATH`:

```sh
vagus mcp
```

## 2. Configure Your Client

Copy [mcp.example.json](mcp.example.json) into your client's MCP configuration.

### Claude Code (`.mcp.json` or `claude mcp add`)

```sh
claude mcp add vagus -- vagus mcp
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "vagus": {
      "command": "vagus",
      "args": ["mcp"]
    }
  }
}
```

### OpenCode (`opencode.json`)

```json
{
  "mcp": {
    "vagus": {
      "type": "local",
      "command": ["vagus", "mcp"],
      "enabled": true
    }
  }
}
```

## 3. Core Tools Exposed

All tool inputs and outputs follow the canonical v1.0 contract in [docs/schemas.md](../../docs/schemas.md).

| Tool | Purpose |
| --- | --- |
| `vagus_validate` | Validate a `StrategySpec`, `AccountState`, or `VenueRules` JSON payload against v1.0 invariants (finite floats, ascending timestamps, valid caps). |
| `vagus_backtest` | Run a zero-lookahead multi-sleeve causal backtest and return `BacktestResult` (equity curve, fills, sleeve attribution, `PerfMetrics`). |
| `vagus_mcpt` | Run seeded Monte Carlo Permutation Testing (`IS-MCPT` / `WF-MCPT`) returning `McptResult` (`p_value`, `deflated_sharpe`, `ci_lower_95`, `ci_upper_95`, `null_scores_sample`). |
| `vagus_plan` | Feed a `StrategySpec` and `AccountState` through the Vagal Brake to emit a sequenced, venue-legal `ExecutionPlan` (`Phase 1` `reduce_only` closes/trims → `Phase 3` opens/resizes). |

## 4. Example Agent Prompts

- *"Load `examples/presets/crypto_binary_trend_rotation.json` and `examples/data/crypto_spot_real.jsonl`. Validate the spec, run a backtest, and tell me which regime drove the largest drawdown."*
- *"Run `run_mcpt` on `examples/presets/crypto_naive_rsi_fail.json` with `seed: 20260503`, `permutations: 500`, and `alpha: 0.05`. Summarize why the observed Sharpe fails to clear the null distribution."*
- *"Using `examples/data/account_sample.json`, call `plan_rebalance` once with `kill_switch: false` and once with `kill_switch: true`. Confirm every intent in the kill-switch plan has `reduce_only: true`."*

## 5. Safety Boundaries

- `vagus_mcp` holds only `[.Fs, .Stdio, .Clock, .Env]` — no network socket, no exchange keys, and no live order routing.
- Strategy math, risk governance, and statistical tests execute inside pure `caps: []` Blood packages, so agent-proposed parameters cannot escape the sandbox or bypass Vagal Brake invariants.
