#!/usr/bin/env python3
"""Fetch real public daily ETF bars from Yahoo Finance v8 chart API.

Outputs Vagus canonical BarSeries JSONL files (stdlib Python only):
  - examples/data/rates_credit_real.jsonl
  - examples/data/equities_sectors_real.jsonl
  - examples/data/cta_macro_real.jsonl

Open/High/Low are scaled by AdjClose/Close so total return (splits + dividends)
is preserved while guaranteeing 0 < low <= open, close <= high. Only common valid
trading days (volume > 0, finite positive prices, no nulls) are kept per dataset.
"""

from __future__ import annotations

import datetime as dt
import gzip
import json
import math
import pathlib
import sys
import time
import urllib.error
import urllib.request

PERIOD1 = 1546300800  # 2019-01-01T00:00:00Z
PERIOD2 = 1798675200  # 2026-12-31T00:00:00Z
NS_PER_SEC = 1_000_000_000
SEC_PER_DAY = 86_400

API_URL = (
    "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
    f"?period1={PERIOD1}&period2={PERIOD2}&interval=1d"
)

USER_AGENT = "Mozilla/5.0"

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "examples" / "data"

DATASETS: dict[str, list[str]] = {
    "rates_credit_real.jsonl": [
        "SHY",
        "IEI",
        "IEF",
        "TLT",
        "TIP",
        "LQD",
        "HYG",
        "EMB",
    ],
    "equities_sectors_real.jsonl": [
        "SPY",
        "XLK",
        "XLF",
        "XLE",
        "XLV",
        "XLI",
        "XLP",
        "XLY",
        "XLU",
        "XLB",
        "XLRE",
        "XLC",
    ],
    "cta_macro_real.jsonl": [
        "SPY",
        "EFA",
        "IEF",
        "TLT",
        "GLD",
        "SLV",
        "USO",
        "DBA",
        "UUP",
        "FXE",
        "FXY",
    ],
}


def _is_pos_finite(val: object) -> bool:
    return (
        isinstance(val, (int, float))
        and not isinstance(val, bool)
        and math.isfinite(val)
        and val > 0.0
    )


def fetch_symbol(symbol: str, retries: int = 3) -> dict[dt.date, dict]:
    """Fetch and parse split/dividend-adjusted daily bars keyed by UTC date."""
    url = API_URL.format(symbol=symbol)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    last_err: Exception | None = None
    payload: dict | None = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            break
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as err:
            last_err = err
            if attempt < retries:
                time.sleep(1.5 * attempt)
    if payload is None:
        raise RuntimeError(f"Failed to fetch {symbol}: {last_err}")

    chart = payload.get("chart", {})
    if chart.get("error"):
        raise RuntimeError(f"Yahoo API error for {symbol}: {chart['error']}")
    results = chart.get("result") or []
    if not results:
        raise RuntimeError(f"Empty chart result for {symbol}")

    res = results[0]
    timestamps = res.get("timestamp") or []
    indicators = res.get("indicators") or {}
    quotes = indicators.get("quote") or []
    adjcloses = indicators.get("adjclose") or []
    if not quotes or not adjcloses:
        raise RuntimeError(f"Missing quote/adjclose indicators for {symbol}")

    q = quotes[0]
    opens = q.get("open") or []
    highs = q.get("high") or []
    lows = q.get("low") or []
    closes = q.get("close") or []
    volumes = q.get("volume") or []
    adjs = adjcloses[0].get("adjclose") or []

    n = min(
        len(timestamps),
        len(opens),
        len(highs),
        len(lows),
        len(closes),
        len(volumes),
        len(adjs),
    )

    bars_by_date: dict[dt.date, dict] = {}
    for i in range(n):
        ts = timestamps[i]
        o_raw = opens[i]
        h_raw = highs[i]
        l_raw = lows[i]
        c_raw = closes[i]
        v_raw = volumes[i]
        adj_raw = adjs[i]

        if ts is None or not (
            _is_pos_finite(o_raw)
            and _is_pos_finite(h_raw)
            and _is_pos_finite(l_raw)
            and _is_pos_finite(c_raw)
            and _is_pos_finite(adj_raw)
            and _is_pos_finite(v_raw)
        ):
            continue

        vol = int(round(float(v_raw)))
        if vol <= 0:
            continue

        factor = float(adj_raw) / float(c_raw)
        o = round(float(o_raw) * factor, 4)
        h = round(float(h_raw) * factor, 4)
        lo = round(float(l_raw) * factor, 4)
        c = round(float(adj_raw), 4)

        # Preserve strict OHLC invariants after rounding.
        lo = min(lo, o, c)
        h = max(h, o, c)
        if not (0.0 < lo <= o <= h and 0.0 < lo <= c <= h):
            continue

        trade_date = dt.datetime.fromtimestamp(int(ts), tz=dt.timezone.utc).date()
        open_ts_sec = int(
            dt.datetime(
                trade_date.year,
                trade_date.month,
                trade_date.day,
                tzinfo=dt.timezone.utc,
            ).timestamp()
        )
        open_ts_ns = open_ts_sec * NS_PER_SEC
        close_ts_ns = (open_ts_sec + SEC_PER_DAY) * NS_PER_SEC

        bars_by_date[trade_date] = {
            "open_ts_ns": open_ts_ns,
            "close_ts_ns": close_ts_ns,
            "open": o,
            "high": h,
            "low": lo,
            "close": c,
            "volume": vol,
            "funding_rate_bps": 0,
        }

    if not bars_by_date:
        raise RuntimeError(f"Zero valid bars parsed for {symbol}")
    return bars_by_date


def write_dataset(
    filename: str,
    symbols: list[str],
    cache: dict[str, dict[dt.date, dict]],
) -> None:
    common_dates: set[dt.date] | None = None
    for sym in symbols:
        dates = set(cache[sym].keys())
        common_dates = dates if common_dates is None else (common_dates & dates)

    if not common_dates:
        raise RuntimeError(f"No common trading dates for {filename}")

    ordered_dates = sorted(common_dates)
    out_path = DATA_DIR / filename
    lines: list[str] = []
    for sym in symbols:
        bars = [cache[sym][d] for d in ordered_dates]
        # Verify strictly ascending close_ts_ns.
        for i in range(1, len(bars)):
            if bars[i]["close_ts_ns"] <= bars[i - 1]["close_ts_ns"]:
                raise RuntimeError(f"Non-ascending close_ts_ns in {filename}/{sym}")
        series = {
            "symbol": sym,
            "asset_class": "etf",
            "timeframe": "1d",
            "bars": bars,
        }
        lines.append(json.dumps(series, separators=(",", ":")))

    raw = ("\n".join(lines) + "\n").encode("utf-8")
    out_path.write_bytes(raw)
    gz_size = len(gzip.compress(raw, compresslevel=9))

    print(
        f"=== {filename} === "
        f"symbols={len(symbols)} bars_per_symbol={len(ordered_dates)} "
        f"total_bars={len(symbols) * len(ordered_dates)} "
        f"window={ordered_dates[0].isoformat()}..{ordered_dates[-1].isoformat()} "
        f"raw_bytes={len(raw)} gz9_bytes={gz_size}"
    )
    for sym in symbols:
        last_close = cache[sym][ordered_dates[-1]]["close"]
        print(f"  {sym:5s} bars={len(ordered_dates)} last_close={last_close}")


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    unique_symbols: list[str] = []
    for syms in DATASETS.values():
        for sym in syms:
            if sym not in unique_symbols:
                unique_symbols.append(sym)

    cache: dict[str, dict[dt.date, dict]] = {}
    for idx, sym in enumerate(unique_symbols):
        if idx > 0:
            time.sleep(0.25)
        bars = fetch_symbol(sym)
        dates = sorted(bars.keys())
        print(
            f"fetched {sym:5s}: {len(bars):4d} valid bars "
            f"({dates[0].isoformat()}..{dates[-1].isoformat()})",
            file=sys.stderr,
        )
        cache[sym] = bars

    for filename, symbols in DATASETS.items():
        write_dataset(filename, symbols, cache)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
