# Example Strategy Presets

Declarative `StrategySpec` v1.0 JSON presets showcasing both realistic baselines and intentional failure modes (to test overfitting detection and drawdown reporting).

| Preset | Dataset | Purpose |
| --- | --- | --- |
| `crypto_binary_trend_rotation.json` | `crypto_spot_real.jsonl` | **Baseline:** `BTC-USD > SMA(100)` gate with 2% hysteresis → Top-3 inverse-vol momentum, weekly rebalance. |
| `tradfi_dual_momentum.json` | `tradfi_etfs_real.jsonl` | **Baseline:** Classic `SPY`/`QQQ`/`EFA` top-2 dual momentum rotating defensively to `TLT`/`GLD`/`SHY`. |
| `crypto_unfiltered_chase_fail.json` | `crypto_spot_real.jsonl` | **Fail case:** Daily Top-3 7-day chase with no trend gate, rank buffer, or deadband (high turnover & drawdown). |
| `crypto_naive_rsi_fail.json` | `crypto_spot_real.jsonl` | **Fail case:** Unfiltered `RSI(14) < 35` dip buyer illustrating poor risk-adjusted out-of-sample stats. |

## Quick Usage

```sh
./dist/vagus verify examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl --permutations 50
./dist/vagus run examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl \
  --permutations 200 --workers 4
```
