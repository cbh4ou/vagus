# Example Strategy Presets

Declarative `StrategySpec` v1.0 JSON presets (ordered in `manifest.json`) spanning trend rotation, market-neutral long/short, volatility targeting, nested `StrategyNode` ASTs, risk parity, and intentional failure modes on real public Coinbase and Yahoo Finance ETF daily bars.

| Preset | Dataset | Archetype | Key Features |
| --- | --- | --- | --- |
| `crypto_binary_trend_rotation.json` | `crypto_spot_real.jsonl` | Trend Rotation | `BTC-USD > SMA(100)` gate (2% hysteresis) → Top-3 inverse-vol momentum, weekly rebalance. |
| `crypto_market_neutral_ls.json` | `crypto_spot_real.jsonl` | Market-Neutral L/S | `FilterRank { LongShort }`, top-3 long / bottom-3 short, 1.4× gross, ~0 net bias, perp margin/liq guards. |
| `crypto_vol_target_trend.json` | `crypto_spot_real.jsonl` | Vol-Target Trend | `EMA(14/60)` inverse-vol trend with causal 20d realized-vol targeting capped at 35% ann. vol. |
| `crypto_risk_scaled_ast.json` | `crypto_spot_real.jsonl` | AST `ScaleCap` | `StrategySpec.root` scaling gross exposure across 3 BTC `LogZScoreRisk` bands over a 50d `Breadth` gate. |
| `crypto_custom_expr_rank_ast.json` | `crypto_spot_real.jsonl` | Expr Rank | `FilterRank` w/ inline DSL `rank_expr` (`zscore(roc(close("$SYM"), 21), 60)`), `filter_expr` (`close("$SYM") > sma(..., 50)`), inverse-vol Top-3 & `RiskConfig` SL/TP/trailing/time stops. |
| `tradfi_dual_momentum.json` | `tradfi_etfs_real.jsonl` | Dual Momentum | `SPY`/`QQQ`/`EFA` top-2 momentum rotating defensively into `TLT`/`GLD`/`SHY`. |
| `tradfi_all_weather_risk_parity.json` | `tradfi_etfs_real.jsonl` | Risk Parity | `StrategySpec.root` `Group { RiskParity }` across `SPY`/`EFA`/`TLT`/`GLD`/`SHY`, 10% vol target, monthly. |
| `tradfi_macro_regime_barbell.json` | `tradfi_etfs_real.jsonl` | AST Barbell | `CapitalSplit` combining 70% `RelStrength(SPY, SHY)` regime switch with 30% `RollingVol` `ScaleCap`. |
| `tradfi_hrp_htf_optimizer.json` | `tradfi_etfs_real.jsonl` | HRP + HTF | `IfElse` on causal `htf("1w", close("SPY") > sma(close("SPY"), 20))` routing into `Group { Hrp }` (6 ETFs) or defensive `Group { MinVariance }` (`TLT`/`GLD`/`SHY`). |
| `crypto_unfiltered_chase_fail.json` | `crypto_spot_real.jsonl` | Fail Case | Daily Top-3 7d chase with no gate, rank buffer, or deadband (high turnover & drawdown). |
| `crypto_naive_rsi_fail.json` | `crypto_spot_real.jsonl` | Fail Case | Unfiltered `RSI(14) < 35` dip buyer illustrating unshielded mean-reversion drawdown risk. |

## Quick Usage

```sh
./dist/vagus run examples/presets/crypto_market_neutral_ls.json \
  --data examples/data/crypto_spot_real.jsonl --permutations 200 --workers 4
./dist/vagus verify examples/presets/tradfi_all_weather_risk_parity.json \
  --data examples/data/tradfi_etfs_real.jsonl --permutations 50
```
