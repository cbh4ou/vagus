# Vagus MCP Guide

Connect Claude Code, Cursor, or OpenCode to `vagus mcp` over stdio to validate, backtest, audit, MCPT-test, and rebalance strategies against Vagus's pure `caps: []` core ([`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md)).

## Setup

Build `dist/vagus` (`blood build vagus_cli.main -o dist/vagus`) and configure your client using [mcp.example.json](mcp.example.json):

```sh
# Claude Code
claude mcp add vagus -- vagus mcp
```

Cursor (`.cursor/mcp.json`) / OpenCode (`opencode.json`): run `"command": "vagus", "args": ["mcp"]` (or `"command": ["vagus", "mcp"]`).

| Env Var | Default | Purpose |
| --- | --- | --- |
| `VAGUS_PRESETS_DIR` | `examples/presets` | Directory searched by `list_presets` and `preset` fallback. |
| `VAGUS_DATA_DIR` | `examples/data` | Default dataset directory when `data_path` is omitted. |

## Common Agent Options

- **`preset`:** Optional preset name (without `.json`) resolved from `VAGUS_PRESETS_DIR`.
- **`external_series` / `external_path`:** Optional aligned `ExternalSeries[]` (co-permuted in MCPT/audit).
- **`ext_perm_mode`:** Optional `"lockstep"` (default) \| `"circular_shift"` \| `"independent"` on `run_mcpt`, `run_mcpt_curves`, and `run_audit`.
- **`compact: true` (opt-in):** Trims per-bar curves/trades/sample paths into token-light summary JSON.
- **`envelope: "v2"` (opt-in):** Wraps replies in `{"ok":true,"tool":"<name>","data":<payload>}` or `{"ok":false,"error":"..."}` on errors.

## Tools (15)

Schemas follow [`docs/schemas.md`](../../docs/schemas.md).

| Tool | Purpose |
| --- | --- |
| `list_presets` | List preset JSON files in `VAGUS_PRESETS_DIR`. |
| `validate_strategy` | Validate `StrategySpec` object, JSON string, or `strategy_path`. |
| `run_backtest` | Zero-lookahead backtest (`.json`/`.jsonl`/`.csv` + optional `ExternalSeries`/`permutations`/`compact`). |
| `run_mcpt` | Seeded IS-MCPT (`p_value`, DSR, CIs, histogram; co-permutes `ExternalSeries`). |
| `run_mcpt_curves` | IS-MCPT with `p05–p95` fan bands & sample paths, or WF-MCPT. |
| `run_split_eval` | CV split eval (`is_oos`, `rolling`, `expanding`, `purged_embargo`) with named split params (`train_bars`, `test_bars`, `step_bars`, `min_train_bars`, `folds`, `purge_bars`, `embargo_bars`; deprecated `param1..3` fallback). |
| `run_analytics` | Return analytics (`Sharpe`, `Sortino`, `Omega`, `UPI`, `Tail Ratio`, `Kelly`, `VaR/CVaR`, `Alpha/Beta`, monthly returns). |
| `run_audit` | User-configured `AuditCheckSpec[]` (`checks` or `checks_path`, `ext_perm_mode`, empirical DSR `values`; empty fails unless `allow_empty: true`). |
| `compute_cscv_pbo` | Exact CSCV / Probability of Backtest Overfitting over `trial_returns`. |
| `permute_bars` | Resampled bars (`bar_perm`, `block_perm`, `stationary_bootstrap`). |
| `plan_rebalance` | Vagal-Brake-guarded `ExecutionPlan` (`kill_switch` supported). |
| `render_dashboard_svg` | 4-panel dark-mode `1200×720` Portfolio Dashboard SVG. |
| `price_option` | Black-Scholes pricing, implied volatility, and Greeks (`spot`, `strike`, `t_years`, `rate`, `kind`, `vol` \| `market_price`). |
| `optimize_weights` | Ledoit–Wolf shrunk covariance optimizers (`min_variance`, `mean_variance`, `hrp`) from `returns_matrix` or `dataset`. |
| `run_portfolio_signals` | Multi-asset discrete signal portfolio simulator with formula/JSON entries, exits, and OHLC stops. |

## Example Prompts

- *"Validate `examples/presets/crypto_binary_trend_rotation.json` and run `run_backtest` with `compact: true` on `examples/data/crypto_spot_real.jsonl`."*
- *"Run `run_mcpt` on `examples/presets/crypto_naive_rsi_fail.json` (`seed: 20260503`, `permutations: 500`, `envelope: "v2"`)."*
- *"Call `plan_rebalance` using `examples/data/account_sample.json` with `kill_switch: false` and `kill_switch: true`."*

## Safety

`vagus_mcp` holds only `[.Clock, .Env, .Fs, .Stdio]` — no network sockets, exchange keys, or live order routing.
