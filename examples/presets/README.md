# Example Strategy Presets

Declarative `StrategySpec` v1.0 JSON presets curated in `manifest.json` across 5 institutional desks (`equity_pod`, `rates_credit`, `macro_cta`, `crypto`, `fail`), evaluated on real adjusted public daily bars (`examples/data/`).

| Preset | Group | Dataset | Signal / AST Summary | Final Eq | Ret % | CAGR % | Sharpe | MDD % | Trades | Halted | MCPT p (N=80) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | ---: |
| `eqmn_residual_momentum.json` | `equity_pod` | `equities_sectors_real.jsonl` | `ZScoreNeutral` (`inv_vol`, `1.6x` gross, weekly, 10% halt): `sma(beta_resid(rocp($SYM,1), rocp(SPY,1), 60), 63)` | `$108,264.34` | `+8.26%` | `+1.00%` | `0.248` | `11.74%` | `328` | Yes | `0.0617` |
| `eqmn_short_term_reversal.json` | `equity_pod` | `equities_sectors_real.jsonl` | `ZScoreNeutral` (`1.4x` gross, 2d, `0.45` inertia, 10% halt): `-zscore(rocp($SYM,5), 60) / natr($SYM,20)` | `$104,946.53` | `+4.95%` | `+0.61%` | `0.173` | `10.11%` | `3,100` | Yes | `0.1111` |
| `eqmn_low_beta_bab.json` | `equity_pod` | `equities_sectors_real.jsonl` | `ZScoreNeutral` (`inv_vol`, `1.4x` gross, monthly, 10% halt): `-beta(rocp($SYM,1), rocp(SPY,1), 120)` | `$95,106.11` | `-4.89%` | `-0.63%` | `-0.094` | `16.14%` | `122` | Yes | `0.2593` |
| `fi_rates_curve_credit_rv.json` | `rates_credit` | `rates_credit_real.jsonl` | `CapitalSplit`: 55% `IfElse(spread_zscore(HYG,IEF,60) > -1)` `Hrp`/`MinVariance` + 45% curve RV `ZScoreNeutral` (`rocp(63)/natr(20)`) | `$96,045.27` | `-3.95%` | `-0.50%` | `-0.190` | `15.40%` | `841` | No | `0.9877` |
| `fi_breakeven_credit_spread.json` | `rates_credit` | `rates_credit_real.jsonl` | `ZScoreNeutral` (`inv_vol`, `1.4x` gross, monthly): `rocp($SYM,42) * linearreg_r2($SYM,42) / natr($SYM,20)` | `$90,263.70` | `-9.74%` | `-1.28%` | `-0.438` | `13.50%` | `748` | No | `0.7654` |
| `cta_vol_parity_tsmom.json` | `macro_cta` | `cta_macro_real.jsonl` | `CapitalSplit` 7-asset L/S `EMA(15/80)` (`SPY/EFA/IEF/TLT/GLD/DBA/FXY`), 0.5% hyst, weekly | `$170,208.00` | `+70.21%` | `+6.92%` | `1.119` | `8.87%` | `1,749` | No | **`0.0066` (PASS, N=150)** |
| `tradfi_cross_asset_tsmom.json` | `macro_cta` | `tradfi_etfs_real.jsonl` | `CapitalSplit` 5-asset L/S `EMA(15/80)` (`SPY/QQQ/EFA/TLT/GLD`), 0.5% hyst, weekly | `$211,522.21` | `+111.52%` | `+9.86%` | `1.178` | `9.51%` | `1,434` | No | **`0.0199` (PASS, N=150)** |
| `cta_multi_horizon_trend.json` | `macro_cta` | `cta_macro_real.jsonl` | `ZScoreNeutral` (`inv_vol`, `1.6x` gross, monthly): `(rocp21+rocp63+rocp126)/(3*natr20)` | `$126,834.49` | `+26.83%` | `+3.03%` | `0.350` | `24.69%` | `965` | No | `0.3333` |
| `tradfi_hrp_htf_optimizer.json` | `macro_cta` | `tradfi_etfs_real.jsonl` | `IfElse(htf("1w", SPY > sma(SPY,20)))` → `Group { Hrp }` (6 ETFs) vs `Group { MinVariance }` (`TLT`/`GLD`/`SHY`) | `$113,619.15` | `+13.62%` | `+1.61%` | `1.123` | `3.93%` | `34` | No | `0.5185` |
| `crypto_majors_donchian_ls.json` | `crypto` | `crypto_spot_real.jsonl` | `CapitalSplit` L/S `DonchianPos(40) > 0.5` (`BTC/ETH/SOL`), 8% hyst, daily | `$521,483.96` | `+421.48%` | `+31.79%` | `1.036` | `41.47%` | `3,085` | No | **`0.0066` (PASS, N=150)** |
| `crypto_binary_trend_rotation.json` | `crypto` | `crypto_spot_real.jsonl` | `BTC-USD > SMA(100)` gate (2% hysteresis) → Top-3 inverse-vol momentum, weekly rebalance | `$379,155.70` | `+279.16%` | `+24.98%` | `0.711` | `49.78%` | `547` | No | **`0.0123` (PASS)** |
| `crypto_market_neutral_ls.json` | `crypto` | `crypto_spot_real.jsonl` | `FilterRank { LongShort }`, top-3 long / bottom-3 short, `1.4x` gross, perp margin/liq guards | `$206,160.00` | `+106.16%` | `+12.87%` | `0.553` | `54.42%` | `1,567` | No | `0.0864` |
| `crypto_naive_rsi_fail.json` | `fail` | `crypto_spot_real.jsonl` | Unfiltered `RSI(14) < 35` dip buyer (intentional failure baseline) | `$175,533.98` | `+75.53%` | `+9.87%` | `0.508` | `37.32%` | `2,361` | No | `0.2840` |

*All numbers measured directly via `./dist/vagus run <preset> --data <dataset> --permutations 0` and `./dist/vagus bench <preset> --data <dataset> --permutations 80 --runs 1 --workers 4` at `initial_equity=$100,000` (with realistic ETF short-borrow APR `0.4–0.5%`, `1.5 bps` slippage, and Reg-T `15%` maintenance margin on short-enabled ETF pods). Only `crypto_binary_trend_rotation` passes strict `α = 0.05` IS-MCPT (`p = 0.0123`); `eqmn_residual_momentum` (`p = 0.0617`) and `crypto_market_neutral_ls` (`p = 0.0864`) are borderline. Additional legacy/experimental presets remain on disk outside `manifest.json`.*

## Quick Usage

```sh
./dist/vagus run examples/presets/eqmn_residual_momentum.json \
  --data examples/data/equities_sectors_real.jsonl --permutations 200 --workers 4
./dist/vagus bench examples/presets/cta_multi_horizon_trend.json \
  --data examples/data/cta_macro_real.jsonl --permutations 80 --workers 4
./dist/vagus verify examples/presets/fi_rates_curve_credit_rv.json \
  --data examples/data/rates_credit_real.jsonl --permutations 50
```
