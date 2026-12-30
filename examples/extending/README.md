# Extending Vagus Examples

Companion code for [`docs/EXTENDING.md`](../../docs/EXTENDING.md) covering all three extension tiers on real bundled datasets.

| File | Tier | What it demonstrates |
| --- | --- | --- |
| [`01_formula_dsl_custom_factor.py`](01_formula_dsl_custom_factor.py) | Tier 1 | Evaluates HTF (`htf("1w", ...)`), regression (`linearreg_r2`), and correlation (`correl`) formulas via `VagusClient.eval_expr` and runs a `FilterRank.rank_expr` backtest. |
| [`02_external_signal_and_custom_stats.py`](02_external_signal_and_custom_stats.py) | Tier 2 | Builds a causal Python vol-regime `ExternalSeries`, tests timing edge with `ext_perm_mode="circular_shift"`, and computes custom post-backtest metrics on `BacktestResult`. |
| [`03_custom_blood_indicator_template.blood`](03_custom_blood_indicator_template.blood) | Tier 3 | Pure `caps: []` Blood template showing a warmup-preserving stateful indicator (EMA-smoothed ATR-normalized momentum) + custom `AuditCheckOutcome` check. |

## Run

Requires `dist/libvagus.so` (`blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so`):

```sh
python3 examples/extending/01_formula_dsl_custom_factor.py
python3 examples/extending/02_external_signal_and_custom_stats.py
```
