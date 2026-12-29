"""Cross-OSS parity suite: Vagus SignalRule & OrderTape vs real VectorBT.

Runs on real Coinbase spot daily bars (BTC-USD) and real US ETF daily bars (SPY).
Verifies exact trade counts, entry/exit bar indices, and equity curves against
vectorbt.Portfolio.from_signals and vectorbt.Portfolio.from_orders.
"""

from __future__ import annotations

import ctypes
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pytest
import talib
import vectorbt as vbt

REPO_ROOT = Path(__file__).resolve().parents[1]
LIB_PATH = REPO_ROOT / "dist" / "libvagus.so"
CRYPTO_PATH = REPO_ROOT / "examples" / "data" / "crypto_spot_real.jsonl"
TRADFI_PATH = REPO_ROOT / "examples" / "data" / "tradfi_etfs_real.jsonl"


def _load_abi() -> ctypes.CDLL:
    if not LIB_PATH.exists():
        pytest.skip(f"Missing shared library: {LIB_PATH}")
    lib = ctypes.CDLL(str(LIB_PATH))
    lib.blood_thread_enter.argtypes = []
    lib.blood_thread_enter.restype = None
    lib.blood_thread_leave.argtypes = []
    lib.blood_thread_leave.restype = None
    for fn_name in ("vagus_run_signals_json", "vagus_run_orders_json"):
        fn = getattr(lib, fn_name)
        fn.argtypes = [ctypes.c_char_p, ctypes.c_uint64, ctypes.c_char_p, ctypes.c_uint64]
        fn.restype = ctypes.c_uint64
    return lib


def _call_abi(lib: ctypes.CDLL, fn_name: str, payload: dict[str, Any]) -> dict[str, Any]:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    fn = getattr(lib, fn_name)
    cap = 131072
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
    return res["result"]


def _load_sym(path: Path, symbol: str) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            obj = json.loads(line)
            if obj["symbol"] == symbol:
                return obj
    raise KeyError(symbol)


def _ema_cross_exprs(sym: str) -> tuple[dict[str, Any], dict[str, Any]]:
    close_e = {"op": "close", "symbol": sym}
    e12 = {"op": "ema", "x": close_e, "period": 12}
    e26 = {"op": "ema", "x": close_e, "period": 26}
    return (
        {"op": "cross_above", "lhs": e12, "rhs": e26},
        {"op": "cross_below", "lhs": e12, "rhs": e26},
    )


def _ema_cross_pd(c: pd.Series) -> tuple[pd.Series, pd.Series]:
    e12 = pd.Series(talib.EMA(c.values, 12), index=c.index)
    e26 = pd.Series(talib.EMA(c.values, 26), index=c.index)
    entries = (e12 > e26) & (e12.shift(1) <= e26.shift(1))
    exits = (e12 < e26) & (e12.shift(1) >= e26.shift(1))
    return entries.fillna(False), exits.fillna(False)


@pytest.fixture(scope="module")
def abi() -> ctypes.CDLL:
    return _load_abi()


@pytest.mark.parametrize(
    ("dataset_path", "symbol", "freq"),
    [
        (CRYPTO_PATH, "BTC-USD", "1D"),
        (TRADFI_PATH, "SPY", "1D"),
    ],
)
def test_vbt_from_signals_ema_cross_exact(
    abi: ctypes.CDLL, dataset_path: Path, symbol: str, freq: str
) -> None:
    ds = _load_sym(dataset_path, symbol)
    c = pd.Series([float(b["close"]) for b in ds["bars"]])
    entries_pd, exits_pd = _ema_cross_pd(c)
    entries_e, exits_e = _ema_cross_exprs(symbol)

    pf = vbt.Portfolio.from_signals(
        c, entries_pd, exits_pd, init_cash=100000.0, fees=0.001, freq=freq
    )
    res = _call_abi(
        abi,
        "vagus_run_signals_json",
        {
            "dataset": [ds],
            "config": {
                "symbol": symbol,
                "initial_cash": 100000.0,
                "fees_frac": 0.001,
                "exec_price_mode": "close",
                "stop_check_mode": "close",
                "annualization_bars": 365.0 if symbol == "BTC-USD" else 252.0,
            },
            "entries": entries_e,
            "exits": exits_e,
        },
    )

    vbt_eq = pf.value().to_numpy(dtype=np.float64)
    vag_eq = np.array(res["equity_curve"], dtype=np.float64)
    max_diff = float(np.max(np.abs(vag_eq - vbt_eq)))
    vbt_tr = pf.trades.records_readable
    print(
        f"\n[VBT from_signals {symbol}] trades={len(res['trades'])}/{len(vbt_tr)} "
        f"final=${res['final_equity']:.2f}/${float(pf.final_value()):.2f} max|Δ|=${max_diff:.6f}"
    )
    assert len(res["trades"]) == len(vbt_tr)
    for vt, (_, vr) in zip(res["trades"], vbt_tr.iterrows()):
        assert vt["entry_bar"] == int(vr["Entry Timestamp"])
        assert vt["exit_bar"] == int(vr["Exit Timestamp"])
    assert max_diff < 1e-6


@pytest.mark.parametrize(
    ("stop_mode", "pass_ohlc"),
    [
        ("close", False),
        ("ohlc", True),
    ],
)
def test_vbt_from_signals_sl_tp_parity(
    abi: ctypes.CDLL, stop_mode: str, pass_ohlc: bool
) -> None:
    ds = _load_sym(TRADFI_PATH, "SPY")
    bars = ds["bars"]
    o = pd.Series([float(b["open"]) for b in bars])
    h = pd.Series([float(b["high"]) for b in bars])
    l = pd.Series([float(b["low"]) for b in bars])
    c = pd.Series([float(b["close"]) for b in bars])
    entries_pd, exits_pd = _ema_cross_pd(c)
    entries_e, exits_e = _ema_cross_exprs("SPY")

    kwargs: dict[str, Any] = dict(
        init_cash=100000.0, fees=0.001, sl_stop=0.05, tp_stop=0.10, freq="1D"
    )
    if pass_ohlc:
        kwargs.update(open=o, high=h, low=l)
    pf = vbt.Portfolio.from_signals(c, entries_pd, exits_pd, **kwargs)
    res = _call_abi(
        abi,
        "vagus_run_signals_json",
        {
            "dataset": [ds],
            "config": {
                "symbol": "SPY",
                "initial_cash": 100000.0,
                "fees_frac": 0.001,
                "sl_stop": 0.05,
                "tp_stop": 0.10,
                "exec_price_mode": "close",
                "stop_check_mode": stop_mode,
                "annualization_bars": 252.0,
            },
            "entries": entries_e,
            "exits": exits_e,
        },
    )

    vbt_eq = pf.value().to_numpy(dtype=np.float64)
    vag_eq = np.array(res["equity_curve"], dtype=np.float64)
    max_diff = float(np.max(np.abs(vag_eq - vbt_eq)))
    vbt_tr = pf.trades.records_readable
    print(
        f"\n[VBT SL/TP mode={stop_mode}] trades={len(res['trades'])}/{len(vbt_tr)} "
        f"final=${res['final_equity']:.2f}/${float(pf.final_value()):.2f} max|Δ|=${max_diff:.6f}"
    )
    assert len(res["trades"]) == len(vbt_tr)
    for vt, (_, vr) in zip(res["trades"], vbt_tr.iterrows()):
        assert vt["entry_bar"] == int(vr["Entry Timestamp"])
        assert vt["exit_bar"] == int(vr["Exit Timestamp"])
    assert max_diff < 1e-4


def test_vbt_from_signals_reverse_long_short(abi: ctypes.CDLL) -> None:
    ds = _load_sym(TRADFI_PATH, "SPY")
    c = pd.Series([float(b["close"]) for b in ds["bars"]])
    entries_pd, exits_pd = _ema_cross_pd(c)
    entries_e, exits_e = _ema_cross_exprs("SPY")

    pf = vbt.Portfolio.from_signals(
        c,
        entries=entries_pd,
        exits=False,
        short_entries=exits_pd,
        short_exits=False,
        init_cash=100000.0,
        fees=0.001,
        upon_opposite_entry="reversereduce",
        freq="1D",
    )
    res = _call_abi(
        abi,
        "vagus_run_signals_json",
        {
            "dataset": [ds],
            "config": {
                "symbol": "SPY",
                "initial_cash": 100000.0,
                "fees_frac": 0.001,
                "upon_opposite": "reverse",
                "exec_price_mode": "close",
                "stop_check_mode": "close",
                "annualization_bars": 252.0,
            },
            "entries": entries_e,
            "exits": {"op": "const", "value": 0.0},
            "short_entries": exits_e,
            "short_exits": {"op": "const", "value": 0.0},
        },
    )
    vbt_eq = pf.value().to_numpy(dtype=np.float64)
    vag_eq = np.array(res["equity_curve"], dtype=np.float64)
    max_diff = float(np.max(np.abs(vag_eq - vbt_eq)))
    print(
        f"\n[VBT L/S reverse] trades={len(res['trades'])}/{len(pf.trades.records_readable)} "
        f"final=${res['final_equity']:.2f}/${float(pf.final_value()):.2f} max|Δ|=${max_diff:.6f}"
    )
    assert len(res["trades"]) == len(pf.trades.records_readable)
    assert max_diff < 1e-4


def test_vbt_from_orders_explicit_tape_exact(abi: ctypes.CDLL) -> None:
    ds = _load_sym(CRYPTO_PATH, "BTC-USD")
    bars = ds["bars"][:120]
    ds_sub = {**ds, "bars": bars}
    c = pd.Series([float(b["close"]) for b in bars])
    sizes = np.zeros(len(bars), dtype=np.float64)
    sizes[5] = 1.0
    sizes[25] = 0.5
    sizes[50] = -0.75
    sizes[90] = -0.75

    pf = vbt.Portfolio.from_orders(
        c, size=pd.Series(sizes), size_type="amount", init_cash=100000.0, fees=0.001, freq="1D"
    )
    orders = [
        {
            "id": f"o{idx}",
            "bar_idx": int(idx),
            "symbol": "BTC-USD",
            "side": "buy" if sz > 0 else "sell",
            "order_type": "market",
            "size": abs(float(sz)),
            "size_type": "amount",
        }
        for idx, sz in enumerate(sizes)
        if sz != 0.0
    ]
    res = _call_abi(
        abi,
        "vagus_run_orders_json",
        {
            "dataset": [ds_sub],
            "symbol": "BTC-USD",
            "initial_cash": 100000.0,
            "fees_frac": 0.001,
            "exec_price_mode": "close",
            "annualization_bars": 365.0,
            "orders": orders,
        },
    )
    vbt_eq = pf.value().to_numpy(dtype=np.float64)
    vag_eq = np.array(res["equity_curve"], dtype=np.float64)
    max_diff = float(np.max(np.abs(vag_eq - vbt_eq)))
    print(f"\n[VBT from_orders BTC-USD] final=${res['final_equity']:.2f} max|Δ|=${max_diff:.8f}")
    assert max_diff < 1e-6


def test_vbt_from_signals_trailing_stop_parity(abi: ctypes.CDLL) -> None:
    ds = _load_sym(TRADFI_PATH, "SPY")
    bars = ds["bars"]
    o = pd.Series([float(b["open"]) for b in bars])
    h = pd.Series([float(b["high"]) for b in bars])
    l = pd.Series([float(b["low"]) for b in bars])
    c = pd.Series([float(b["close"]) for b in bars])
    entries_pd, exits_pd = _ema_cross_pd(c)
    entries_e, exits_e = _ema_cross_exprs("SPY")

    pf = vbt.Portfolio.from_signals(
        c,
        entries_pd,
        exits_pd,
        open=o,
        high=h,
        low=l,
        init_cash=100000.0,
        fees=0.001,
        sl_stop=0.05,
        sl_trail=True,
        freq="1D",
    )
    res = _call_abi(
        abi,
        "vagus_run_signals_json",
        {
            "dataset": [ds],
            "config": {
                "symbol": "SPY",
                "initial_cash": 100000.0,
                "fees_frac": 0.001,
                "sl_stop": 0.05,
                "sl_trail": True,
                "exec_price_mode": "close",
                "stop_check_mode": "ohlc",
                "annualization_bars": 252.0,
            },
            "entries": entries_e,
            "exits": exits_e,
        },
    )
    vbt_eq = pf.value().to_numpy(dtype=np.float64)
    vag_eq = np.array(res["equity_curve"], dtype=np.float64)
    max_diff = float(np.max(np.abs(vag_eq - vbt_eq)))
    vbt_tr = pf.trades.records_readable
    print(
        f"\n[VBT Trailing Stop SPY] trades={len(res['trades'])}/{len(vbt_tr)} "
        f"final=${res['final_equity']:.2f}/${float(pf.final_value()):.2f} max|Δ|=${max_diff:.6f}"
    )
    assert len(res["trades"]) == len(vbt_tr)
    for vt, (_, vr) in zip(res["trades"], vbt_tr.iterrows()):
        assert vt["entry_bar"] == int(vr["Entry Timestamp"])
        assert vt["exit_bar"] == int(vr["Exit Timestamp"])
    assert max_diff < 1e-4
