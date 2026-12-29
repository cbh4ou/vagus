# User-Configured Strategy Audits (`vagus audit`)

Vagus enforces **zero hardcoded audit policy**. Every check and threshold is supplied by you in a JSON array matching your strategy's cadence, turnover, and research trial count.

| File | Purpose |
| --- | --- |
| `sample_checks.json` | Example checklist combining `prefix_invariance`, `min_trades`, `psr`, `min_trl`, `dsr` (explicit `n_trials`), `friction_stress`, and `tail_concentration`. |

## Available Check Kinds

- `prefix_invariance` — verifies truncating bars at `cuts` produces identical equity (`tol`).
- `min_trades` / `min_bars` — enforces minimum sample size (`min_value`).
- `psr` — Bailey–López de Prado Probabilistic Sharpe Ratio (`sr_benchmark_annual`, `min_value`).
- `min_trl` — Minimum Track Record Length in bars (`sr_benchmark_annual`, `confidence`, optional `max_value` ratio).
- `dsr` — Deflated Sharpe Ratio using explicit `n_trials` and optional empirical `trial_sr_var` (`min_value`).
- `permutation` — `bar_perm`, `block_perm`, or `stationary_bootstrap` p-value test (`permutations`, `max_value`).
- `split_eval` — CV split check (`splitter`, `param1..3`, `min_value`, optional `min_pos_fold_frac`).
- `friction_stress` — re-runs strategy with `fee_mult` and `slip_mult` multipliers (`min_value` Sharpe).
- `tail_concentration` — drops top `drop_top_frac` of bar returns (`min_value` Sharpe).
- `param_sensitivity` — nudges `param_key` around `base_value` by `±delta_frac` (`min_value` retention ratio).

## Run

```sh
./dist/vagus audit examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl \
  --checks examples/audit/sample_checks.json
```
