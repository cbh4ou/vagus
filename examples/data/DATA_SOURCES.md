# Real Public Market Data Sources

All datasets in this directory contain **real historical public daily OHLCV market data** formatted as Vagus canonical `BarSeries` JSONL (`docs/schemas.md`). Zero synthetic series, private credentials, or personal account balances are included.

## `crypto_spot_real.jsonl`

- **Source:** Coinbase Exchange public daily spot candles (`1d`, UTC midnight open → next UTC midnight close).
- **Window:** `2021-01-01` through `2026-12-22` (each asset begins on the later of `2021-01-01` or its Coinbase listing/relisting date).
- **Size:** `3,289,427` bytes raw (`~559 KB` gzip-9).
- **Spot assumptions:** `funding_rate_bps: 0`, quote currency `USD`, strictly ascending `close_ts_ns`, validated `0 < low <= open, close <= high`.

| Symbol | Bars | First Date (UTC) | Last Date (UTC) | Last Close (USD) |
| --- | ---: | --- | --- | ---: |
| `BTC-USD` | 2,182 | `2021-01-01` | `2026-12-22` | `47976.41` |
| `ETH-USD` | 2,182 | `2021-01-01` | `2026-12-22` | `1544.87` |
| `SOL-USD` | 2,015 | `2021-06-17` | `2026-12-22` | `60.33` |
| `LINK-USD` | 2,182 | `2021-01-01` | `2026-12-22` | `7.871` |
| `AAVE-USD` | 2,182 | `2021-01-01` | `2026-12-22` | `92.63` |
| `ADA-USD` | 2,106 | `2021-03-18` | `2026-12-22` | `0.13025` |
| `DOGE-USD` | 2,029 | `2021-06-03` | `2026-12-22` | `0.05119` |
| `XRP-USD` | 1,259 | `2023-07-13` | `2026-12-22` | `0.7787` |
| `LTC-USD` | 2,182 | `2021-01-01` | `2026-12-22` | `42.489` |
| `AVAX-USD` | 1,910 | `2021-09-30` | `2026-12-22` | `5.814` |

**Total:** 10 spot pairs, `20,229` daily bars.

## `tradfi_etfs_real.jsonl`

- **Source:** Yahoo Finance (`yfinance`) public daily US ETF candles, split- and dividend-adjusted (`Open`/`High`/`Low` scaled by `Adj Close / Close` so total return is preserved while maintaining `low <= open, close <= high`).
- **Window:** `2019-01-02` through `2026-12-29` (common trading days across all 6 ETFs with `volume > 0`).
- **Size:** `1,988,896` bytes raw (`~324 KB` gzip-9).
- **Spot assumptions:** `funding_rate_bps: 0`, quote currency `USD`, strictly ascending `close_ts_ns`.

| Symbol | Asset Class | Bars | First Date (UTC) | Last Date (UTC) | Last Adj Close (USD) |
| --- | --- | ---: | --- | --- | ---: |
| `SPY` | US Large-Cap Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `735.55` |
| `QQQ` | US Nasdaq-100 Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `674.42` |
| `EFA` | Developed Intl Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `99.8897` |
| `TLT` | 20+ Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `79.40` |
| `GLD` | Physical Gold Trust ETF | 2,009 | `2019-01-02` | `2026-12-29` | `324.52` |
| `SHY` | 1–3 Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `81.1344` |

**Total:** 6 ETFs, `12,054` daily bars.

## Supporting Fixtures

- **`account_sample.json`:** Illustrative `$100,000.00` paper account marked at `2026-12-22` Coinbase closes (`BTC-USD` `$34,998.79`, `ETH-USD` `$19,999.89`, `SOL-USD` `$9,999.70`, cash `$35,001.62`, `kill_switch: false`).
- **`venue_rules.json`:** Public tick size, lot size, minimum notional, maker/taker fee assumptions, and fallback `"*"` rule covering all 16 symbols above.
