# Example Market Data & Fixtures

Real, publicly sourced historical OHLCV data and sample account/venue configs used by Vagus presets, demos, CLI commands, and the web studio. See [`DATA_SOURCES.md`](DATA_SOURCES.md) for provenance.

| File | Description |
| --- | --- |
| `crypto_spot_real.jsonl` | 10 Coinbase spot majors (`BTC-USD`, `ETH-USD`, `SOL-USD`, etc.), `2021-01-01` → `2026-12-22`, daily OHLCV (staggered listing starts). |
| `tradfi_etfs_real.jsonl` | 6 US ETFs (`SPY`, `QQQ`, `EFA`, `TLT`, `GLD`, `SHY`), `2019-01-02` → `2026-12-29`, dividend/split-adjusted daily OHLCV. |
| `account_sample.json` | Sample `$100,000` spot account snapshot marked at real closes (used for `vagus plan` demos). |
| `venue_rules.json` | Sample fee, lot size, tick size, and min-notional rules (`coinbase_spot`, `us_etf`, `"*"` fallback). |

## Quick Usage

```sh
./dist/vagus run examples/presets/tradfi_dual_momentum.json --data examples/data/tradfi_etfs_real.jsonl
./dist/vagus plan examples/presets/crypto_binary_trend_rotation.json \
  --data examples/data/crypto_spot_real.jsonl \
  --account examples/data/account_sample.json
```
