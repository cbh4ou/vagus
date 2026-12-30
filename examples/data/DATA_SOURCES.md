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

## `rates_credit_real.jsonl`

- **Source:** Yahoo Finance v8 chart API (`scripts/fetch_desk_data.py`), split- and dividend-adjusted (`Open`/`High`/`Low` scaled by `Adj Close / Close` so total return is preserved while maintaining `0 < low <= open, close <= high`).
- **Window:** `2019-01-02` through `2026-12-29` (common valid trading days across all 8 ETFs with `volume > 0`).
- **Size:** `2,700,905` bytes raw (`~433 KB` gzip-9).
- **Spot assumptions:** `funding_rate_bps: 0`, quote currency `USD`, strictly ascending `close_ts_ns`.

| Symbol | Asset Class | Bars | First Date (UTC) | Last Date (UTC) | Last Adj Close (USD) |
| --- | --- | ---: | --- | --- | ---: |
| `SHY` | 1–3 Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `81.11` |
| `IEI` | 3–7 Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `114.14` |
| `IEF` | 7–10 Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `90.51` |
| `TLT` | 20+ Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `79.45` |
| `TIP` | US TIPS Inflation-Protected Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `104.04` |
| `LQD` | Investment-Grade Corporate Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `102.78` |
| `HYG` | High-Yield Corporate Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `76.28` |
| `EMB` | Emerging Markets USD Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `89.70` |

**Total:** 8 ETFs, `16,072` daily bars.

## `equities_sectors_real.jsonl`

- **Source:** Yahoo Finance v8 chart API (`scripts/fetch_desk_data.py`), split- and dividend-adjusted (`Open`/`High`/`Low` scaled by `Adj Close / Close` so total return is preserved while maintaining `0 < low <= open, close <= high`).
- **Window:** `2019-01-02` through `2026-12-29` (common valid trading days across all 12 ETFs with `volume > 0`).
- **Size:** `4,054,732` bytes raw (`~691 KB` gzip-9).
- **Spot assumptions:** `funding_rate_bps: 0`, quote currency `USD`, strictly ascending `close_ts_ns`.

| Symbol | Asset Class | Bars | First Date (UTC) | Last Date (UTC) | Last Adj Close (USD) |
| --- | --- | ---: | --- | --- | ---: |
| `SPY` | US Large-Cap Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `736.27` |
| `XLK` | US Technology Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `166.30` |
| `XLF` | US Financials Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `55.97` |
| `XLE` | US Energy Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `63.11` |
| `XLV` | US Health Care Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `181.71` |
| `XLI` | US Industrials Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `169.13` |
| `XLP` | US Consumer Staples Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `89.24` |
| `XLY` | US Consumer Discretionary Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `118.42` |
| `XLU` | US Utilities Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `43.59` |
| `XLB` | US Materials Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `49.98` |
| `XLRE` | US Real Estate Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `44.87` |
| `XLC` | US Communication Services Sector ETF | 2,009 | `2019-01-02` | `2026-12-29` | `116.02` |

**Total:** 12 ETFs, `24,108` daily bars.

## `cta_macro_real.jsonl`

- **Source:** Yahoo Finance v8 chart API (`scripts/fetch_desk_data.py`), split- and dividend-adjusted (`Open`/`High`/`Low` scaled by `Adj Close / Close` so total return is preserved while maintaining `0 < low <= open, close <= high`).
- **Window:** `2019-01-02` through `2026-12-29` (common valid trading days across all 11 ETFs with `volume > 0`).
- **Size:** `3,638,426` bytes raw (`~567 KB` gzip-9).
- **Spot assumptions:** `funding_rate_bps: 0`, quote currency `USD`, strictly ascending `close_ts_ns`.

| Symbol | Asset Class | Bars | First Date (UTC) | Last Date (UTC) | Last Adj Close (USD) |
| --- | --- | ---: | --- | --- | ---: |
| `SPY` | US Large-Cap Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `736.27` |
| `EFA` | Developed Intl Equities ETF | 2,009 | `2019-01-02` | `2026-12-29` | `99.90` |
| `IEF` | 7–10 Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `90.51` |
| `TLT` | 20+ Yr US Treasury Bond ETF | 2,009 | `2019-01-02` | `2026-12-29` | `79.45` |
| `GLD` | Physical Gold Trust ETF | 2,009 | `2019-01-02` | `2026-12-29` | `324.24` |
| `SLV` | Physical Silver Trust ETF | 2,009 | `2019-01-02` | `2026-12-29` | `37.08` |
| `USO` | WTI Crude Oil Fund ETF | 2,009 | `2019-01-02` | `2026-12-29` | `133.13` |
| `DBA` | Broad Agriculture Fund ETF | 2,009 | `2019-01-02` | `2026-12-29` | `25.45` |
| `UUP` | US Dollar Index Bullish Fund ETF | 2,009 | `2019-01-02` | `2026-12-29` | `29.92` |
| `FXE` | Euro Currency Trust ETF | 2,009 | `2019-01-02` | `2026-12-29` | `98.10` |
| `FXY` | Japanese Yen Trust ETF | 2,009 | `2019-01-02` | `2026-12-29` | `56.25` |

**Total:** 11 ETFs, `22,099` daily bars.

## Supporting Fixtures

- **`account_sample.json`:** Illustrative `$100,000.00` paper account marked at `2026-12-22` Coinbase closes (`BTC-USD` `$34,998.79`, `ETH-USD` `$19,999.89`, `SOL-USD` `$9,999.70`, cash `$35,001.62`, `kill_switch: false`).
- **`venue_rules.json`:** Public tick size, lot size, minimum notional, maker/taker fee assumptions, and fallback `"*"` rule covering all 39 symbols across the crypto spot and ETF datasets above.
