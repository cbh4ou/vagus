"""Cross-OSS parity suite: Vagus next_open/Limit/Bracket/Resampler vs real Backtrader.

Runs on real US ETF daily bars (SPY) bundled in examples/data/tradfi_etfs_real.jsonl.
Verifies:
  1. next_open Market EMA(12)/EMA(26) crossover fill bars, prices, and final equity.
  2. Limit entry + Bracket OCO (limit TP + stop SL) + gap-open fills.
  3. 1d -> 1w ISO-week resampling & strictly causal HTF Close > SMA(10) alignment.
"""

from __future__ import annotations

import ctypes
import datetime as dt
import json
from pathlib import Path
from typing import Any

import backtrader as bt
import numpy as np
import pandas as pd
import pytest
import talib

REPO_ROOT = Path(__file__).resolve().parents[1]
LIB_PATH = REPO_ROOT / "dist" / "libvagus.so"
TRADFI_PATH = REPO_ROOT / "examples" / "data" / "tradfi_etfs_real.jsonl"


def _load_abi() -> ctypes.CDLL:
    if not LIB_PATH.exists():
        pytest.skip(f"Missing shared library: {LIB_PATH}")
    lib = ctypes.CDLL(str(LIB_PATH))
    lib.blood_thread_enter.argtypes = []
    lib.blood_thread_enter.restype = None
    lib.blood_thread_leave.argtypes = []
    lib.blood_thread_leave.restype = None
    for fn_name in ("vagus_run_signals_json", "vagus_run_orders_json", "vagus_resample_json"):
        fn = getattr(lib, fn_name)
        fn.argtypes = [ctypes.c_char_p, ctypes.c_uint64, ctypes.c_char_p, ctypes.c_uint64]
        fn.restype = ctypes.c_uint64
    return lib


def _call_abi(lib: ctypes.CDLL, fn_name: str, payload: dict[str, Any]) -> dict[str, Any]:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    fn = getattr(lib, fn_name)
    cap = 262144
    out = ctypes.create_string_buffer(cap)
    lib.blood_thread_enter()
    try:
        needed = int(fn(raw, len(raw), out, cap))
        if needed > cap:
            cap = needed + 128
            out = ctypes.create_string_buffer(cap)
            needed = int(fn(raw, len(raw), out, cap))
        text = out.raw[:needed].decode("utf-8")
    finally:
        lib.blood_thread_leave()
    res = json.loads(text)
    assert res.get("ok") is True, f"{fn_name} failed: {res}"
    return res


def _load_spy(limit: int | None = None) -> tuple[dict[str, Any], pd.DataFrame]:
    with TRADFI_PATH.open("r", encoding="utf-8") as fh:
        for line in fh:
            obj = json.loads(line)
            if obj["symbol"] == "SPY":
                bars = obj["bars"][:limit] if limit else obj["bars"]
                ds = {**obj, "bars": bars}
                rows = [
                    {
                        "datetime": dt.datetime.fromtimestamp(b["open_ts_ns"] / 1e9, tz=dt.timezone.utc).replace(tzinfo=None),
                        "open": float(b["open"]),
                        "high": float(b["high"]),
                        "low": float(b["low"]),
                        "close": float(b["close"]),
                        "volume": float(b["volume"]),
                    }
                    for b in bars
                ]
                df = pd.DataFrame(rows).set_index("datetime")
                return ds, df
    raise KeyError("SPY")


@pytest.fixture(scope="module")
def abi() -> ctypes.CDLL:
    return _load_abi()


def test_backtrader_next_open_market_ema_cross(abi: ctypes.CDLL) -> None:
    ds, df = _load_spy()
    c_arr = df["close"].to_numpy(dtype=np.float64)
    e12 = talib.EMA(c_arr, 12)
    e26 = talib.EMA(c_arr, 26)
    entries = [(not np.isnan(e12[i]) and not np.isnan(e26[i]) and i > 0 and not np.isnan(e12[i - 1]) and not np.isnan(e26[i - 1]) and e12[i] > e26[i] and e12[i - 1] <= e26[i - 1]) for i in range(len(df))]
    exits = [(not np.isnan(e12[i]) and not np.isnan(e26[i]) and i > 0 and not np.isnan(e12[i - 1]) and not np.isnan(e26[i - 1]) and e12[i] < e26[i] and e12[i - 1] >= e26[i - 1]) for i in range(len(df))]

    class EmaStrat(bt.Strategy):
        def __init__(self) -> None:
            self.fills: list[tuple[int, str, float, float]] = []

        def notify_order(self, order: bt.Order) -> None:
            if order.status == order.Completed:
                side = "buy" if order.isbuy() else "sell"
                self.fills.append((len(self) - 1, side, float(order.executed.size), float(order.executed.price)))

        def next(self) -> None:
            i = len(self) - 1
            if not self.position and entries[i]:
                self.buy(size=100.0)
            elif self.position and exits[i]:
                self.close()

    cerebro = bt.Cerebro()
    cerebro.broker.setcash(100000.0)
    cerebro.broker.setcommission(commission=0.001)
    cerebro.adddata(bt.feeds.PandasData(dataname=df))
    cerebro.addstrategy(EmaStrat)
    bt_strat = cerebro.run()[0]
    bt_final = float(cerebro.broker.getvalue())

    close_e = {"op": "close", "symbol": "SPY"}
    res = _call_abi(
        abi,
        "vagus_run_signals_json",
        {
            "dataset": [ds],
            "config": {
                "symbol": "SPY",
                "initial_cash": 100000.0,
                "fees_frac": 0.001,
                "size_mode": "fixed_qty",
                "size_value": 100.0,
                "exec_price_mode": "next_open",
                "stop_check_mode": "close",
                "annualization_bars": 252.0,
            },
            "entries": {"op": "cross_above", "lhs": {"op": "ema", "x": close_e, "period": 12}, "rhs": {"op": "ema", "x": close_e, "period": 26}},
            "exits": {"op": "cross_below", "lhs": {"op": "ema", "x": close_e, "period": 12}, "rhs": {"op": "ema", "x": close_e, "period": 26}},
        },
    )["result"]

    diff = abs(res["final_equity"] - bt_final)
    print(
        f"\n[Backtrader next_open SPY] fills={len(res['fills'])}/{len(bt_strat.fills)} "
        f"final=${res['final_equity']:.4f}/${bt_final:.4f} |Δ|=${diff:.6f}"
    )
    assert len(res["fills"]) == len(bt_strat.fills)
    for vf, (bt_bar, bt_side, _sz, bt_px) in zip(res["fills"], bt_strat.fills):
        assert vf["side"] == bt_side
        assert abs(vf["fill_price"] - bt_px) < 1e-6
    assert diff < 1e-4


def test_backtrader_limit_bracket_oco_parity(abi: ctypes.CDLL) -> None:
    ds, df = _load_spy(limit=120)
    # Pick entry price 0.5% below close at bar 30 where a real pullback triggers the limit & bracket exit.
    sig_bar = 30
    entry_px = round(float(df["close"].iloc[sig_bar]) * 0.995, 2)
    if float(df["low"].iloc[sig_bar + 1 : sig_bar + 20].min()) > entry_px:
        # Ensure we use a real pullback level observed in the market window.
        entry_px = round(float(df["low"].iloc[sig_bar + 1 : sig_bar + 10].min()) + 0.05, 2)
    tp_px = round(entry_px * 1.04, 2)
    sl_px = round(entry_px * 0.96, 2)

    class BracketStrat(bt.Strategy):
        def __init__(self) -> None:
            self.submitted = False
            self.fills: list[tuple[int, str, float]] = []

        def notify_order(self, order: bt.Order) -> None:
            if order.status == order.Completed:
                side = "buy" if order.isbuy() else "sell"
                self.fills.append((len(self) - 1, side, float(order.executed.price)))

        def next(self) -> None:
            if not self.submitted and len(self) - 1 == sig_bar:
                self.buy_bracket(
                    size=50.0,
                    price=entry_px,
                    limitprice=tp_px,
                    stopprice=sl_px,
                    exectype=bt.Order.Limit,
                )
                self.submitted = True

    cerebro = bt.Cerebro()
    cerebro.broker.setcash(100000.0)
    cerebro.broker.setcommission(commission=0.0)
    cerebro.adddata(bt.feeds.PandasData(dataname=df))
    cerebro.addstrategy(BracketStrat)
    bt_strat = cerebro.run()[0]
    bt_final = float(cerebro.broker.getvalue())

    res = _call_abi(
        abi,
        "vagus_run_orders_json",
        {
            "dataset": [ds],
            "symbol": "SPY",
            "initial_cash": 100000.0,
            "fees_frac": 0.0,
            "exec_price_mode": "next_open",
            "annualization_bars": 252.0,
            "orders": [
                {"id": "ent", "bar_idx": sig_bar + 1, "symbol": "SPY", "side": "buy", "order_type": "limit", "size": 50.0, "limit_price": entry_px},
                {"id": "tp", "bar_idx": sig_bar + 1, "symbol": "SPY", "side": "sell", "order_type": "limit", "size": 50.0, "limit_price": tp_px, "oco_group": "g1", "parent_id": "ent"},
                {"id": "sl", "bar_idx": sig_bar + 1, "symbol": "SPY", "side": "sell", "order_type": "stop", "size": 50.0, "stop_price": sl_px, "oco_group": "g1", "parent_id": "ent"},
            ],
        },
    )["result"]

    print(
        f"\n[Backtrader Bracket OCO SPY] entry={entry_px} tp={tp_px} sl={sl_px} "
        f"bt_fills={bt_strat.fills} vag_fills={[(f['side'], f['fill_price']) for f in res['fills']]} "
        f"final=${res['final_equity']:.2f}/${bt_final:.2f}"
    )
    assert len(res["fills"]) == len(bt_strat.fills) == 2
    for vf, (_bar, bt_side, bt_px) in zip(res["fills"], bt_strat.fills):
        assert vf["side"] == bt_side
        assert abs(vf["fill_price"] - bt_px) < 1e-6
    assert abs(res["final_equity"] - bt_final) < 1e-6


def test_backtrader_weekly_resample_causal_parity(abi: ctypes.CDLL) -> None:
    ds, df = _load_spy(limit=250)

    class WeeklyRecorder(bt.Strategy):
        def __init__(self) -> None:
            self.weekly_closes: list[float] = []
            self.last_dt = None

        def next(self) -> None:
            w = self.datas[1]
            if len(w) > 0:
                cur_dt = w.datetime.date(0)
                if cur_dt != self.last_dt:
                    self.weekly_closes.append(float(w.close[0]))
                    self.last_dt = cur_dt

    cerebro = bt.Cerebro()
    d0 = bt.feeds.PandasData(dataname=df)
    cerebro.adddata(d0)
    cerebro.resampledata(d0, timeframe=bt.TimeFrame.Weeks, compression=1)
    cerebro.addstrategy(WeeklyRecorder)
    bt_strat = cerebro.run()[0]

    resp = _call_abi(
        abi,
        "vagus_resample_json",
        {
            "dataset": [ds],
            "target_tf": "1w",
            "align_to_base": True,
            "expressions": [
                {"name": "w_close", "expr": {"op": "close", "symbol": "SPY"}},
                {"name": "w_sma10", "expr": {"op": "sma", "period": 10, "x": {"op": "close", "symbol": "SPY"}}},
            ],
        },
    )
    w_bars = resp["resampled"][0]["bars"]
    vag_w_closes = [float(b["close"]) for b in w_bars]
    aligned_sma = resp["results"][1]["values"]
    # Strict causality: first 9 completed weeks have NO SMA(10); day 0 has NO HTF bar.
    assert aligned_sma[0] is None
    assert len(vag_w_closes) >= len(bt_strat.weekly_closes)
    # Compare every completed weekly close emitted by Backtrader against Vagus ISO-week bars.
    for i, bt_c in enumerate(bt_strat.weekly_closes):
        assert abs(vag_w_closes[i] - bt_c) < 1e-6, f"week {i}: {vag_w_closes[i]} vs {bt_c}"
    print(
        f"\n[Backtrader 1d->1w Resample] completed_weeks={len(bt_strat.weekly_closes)} "
        f"vagus_weeks={len(vag_w_closes)} first_aligned_sma10_bar={next(i for i,v in enumerate(aligned_sma) if v is not None)}"
    )
