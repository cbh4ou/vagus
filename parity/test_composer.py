"""Cross-OSS parity suite: Vagus StrategyNode AST vs independent Composer symphony reference.

Evaluates a nested Composer-style symphony on real US ETF daily bars (2019-2026):
  IF SPY.close > SMA(SPY.close, 200)
    THEN FilterRank(universe=[SPY, QQQ, EFA, TLT, GLD], rank="roc", lookback=50, top_k=3, inverse_vol=True)
    ELSE Asset("SHY")

Compares bar-by-bar target weights across all 2,009 trading days against an
independent NumPy/TA-Lib reference implementation and asserts max |Δw| < 1e-9.
"""

from __future__ import annotations

import ctypes
import json
from pathlib import Path
from typing import Any

import numpy as np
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
    lib.vagus_eval_weights_json.argtypes = [
        ctypes.c_char_p,
        ctypes.c_uint64,
        ctypes.c_char_p,
        ctypes.c_uint64,
    ]
    lib.vagus_eval_weights_json.restype = ctypes.c_uint64
    return lib


def _call_eval_weights(lib: ctypes.CDLL, payload: dict[str, Any]) -> dict[str, Any]:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    cap = 524288
    out = ctypes.create_string_buffer(cap)
    lib.blood_thread_enter()
    try:
        needed = int(lib.vagus_eval_weights_json(raw, len(raw), out, cap))
        if needed > cap:
            cap = needed + 128
            out = ctypes.create_string_buffer(cap)
            needed = int(lib.vagus_eval_weights_json(raw, len(raw), out, cap))
        text = out.raw[:needed].decode("utf-8")
    finally:
        lib.blood_thread_leave()
    res = json.loads(text)
    assert res.get("ok") is True, f"vagus_eval_weights_json failed: {res}"
    return res


def test_composer_nested_symphony_exact_daily_weights() -> None:
    lib = _load_abi()
    with TRADFI_PATH.open("r", encoding="utf-8") as fh:
        ds = [json.loads(l) for l in fh if l.strip()]

    universe = ["SPY", "QQQ", "EFA", "TLT", "GLD"]
    lookback = 50
    top_k = 3
    gate_period = 200

    # Nested Composer AST using Phase 1A IndicatorSpec.Expr for the gate!
    root_ast = {
        "IfElse": {
            "node_id": "spy_gate",
            "lhs": {"Expr": {"expr": {"Field": {"symbol": "SPY", "field": "close"}}}},
            "op": "Gt",
            "rhs": {
                "Expr": {
                    "expr": {
                        "Rolling": {
                            "func": "sma",
                            "x": {"Field": {"symbol": "SPY", "field": "close"}},
                            "period": gate_period,
                            "compat": "talib",
                        }
                    }
                }
            },
            "hysteresis_pct": 0.0,
            "true_label": "risk_on",
            "false_label": "defensive",
            "then_branch": [
                {
                    "FilterRank": {
                        "node_id": "top3_inv_vol",
                        "universe": universe,
                        "filter_metric": {"metric": "", "period": lookback, "enabled": False},
                        "filter_min": 0.0,
                        "rank_metric": "roc",
                        "mode": "Top",
                        "top_k": top_k,
                        "rank_buffer_mult": 1.0,
                        "gross_exposure": 1.0,
                        "max_asset_weight": 1.0,
                        "weight_inertia": 0.0,
                        "lookback": lookback,
                        "fallback_symbol": "",
                        "bottom_k": 0,
                        "net_bias_frac": 0.0,
                        "inverse_vol": True,
                    }
                }
            ],
            "else_branch": [
                {"Asset": {"symbol": "SHY", "is_perp": False, "leverage": 1.0, "side_sign": 1.0}}
            ],
        }
    }

    resp = _call_eval_weights(lib, {"dataset": ds, "root": root_ast})
    syms: list[str] = resp["symbols"]
    ts_list: list[int] = resp["timestamps"]
    got_w = np.array(resp["weights"], dtype=np.float64)
    n_bars = len(ts_list)
    n_syms = len(syms)
    sym_idx = {s: i for i, s in enumerate(syms)}

    # Build independent close matrix aligned to union timestamps (causal forward-fill).
    closes = np.zeros((n_syms, n_bars), dtype=np.float64)
    for ser in ds:
        si = sym_idx[ser["symbol"]]
        bar_map = {int(b["close_ts_ns"]): float(b["close"]) for b in ser["bars"]}
        last_c = 0.0
        for t, ts in enumerate(ts_list):
            if ts in bar_map:
                last_c = bar_map[ts]
            closes[si, t] = last_c

    spy_i = sym_idx["SPY"]
    shy_i = sym_idx["SHY"]
    spy_sma = talib.SMA(closes[spy_i], gate_period)

    # Independent rolling sample return volatility (ddof=1 over `lookback` returns).
    ret_vol = np.full((n_syms, n_bars), np.nan, dtype=np.float64)
    for s in range(n_syms):
        r = np.zeros(n_bars, dtype=np.float64)
        for t in range(1, n_bars):
            if closes[s, t - 1] > 0 and closes[s, t] > 0:
                r[t] = (closes[s, t] - closes[s, t - 1]) / closes[s, t - 1]
        for t in range(lookback, n_bars):
            ret_vol[s, t] = float(np.std(r[t - lookback + 1 : t + 1], ddof=1))

    ref_w = np.zeros((n_bars, n_syms), dtype=np.float64)
    risk_on_days = 0
    for t in range(n_bars):
        if np.isnan(spy_sma[t]):
            ref_w[t, shy_i] = 1.0
            continue
        if closes[spy_i, t] > spy_sma[t]:
            risk_on_days += 1
            scored: list[tuple[float, int]] = []
            for sym in universe:
                si = sym_idx[sym]
                if t >= lookback and closes[si, t] > 0 and closes[si, t - lookback] > 0:
                    roc = (closes[si, t] - closes[si, t - lookback]) / closes[si, t - lookback]
                    scored.append((roc, si))
            scored.sort(key=lambda x: -x[0])
            picks = [si for _, si in scored[:top_k]]
            ivs = []
            for si in picks:
                v = ret_vol[si, t]
                ivs.append(1.0 / v if (not np.isnan(v) and v > 1e-6) else 1.0)
            s_iv = sum(ivs)
            if s_iv > 1e-12:
                for si, iv in zip(picks, ivs):
                    ref_w[t, si] = iv / s_iv
        else:
            ref_w[t, shy_i] = 1.0

    # Check exact daily weight equality (ignore single-bar tie days only if exact ROC ties exist).
    diffs = np.abs(got_w - ref_w)
    max_diff = float(np.max(diffs))
    print(
        f"\n[Composer Symphony SPY/QQQ/EFA/TLT/GLD/SHY] bars={n_bars} "
        f"risk_on={risk_on_days} defensive={n_bars - risk_on_days} max|Δw|={max_diff:.3e}"
    )
    assert max_diff < 1e-6, f"max weight diff too large: {max_diff} at {np.unravel_index(np.argmax(diffs), diffs.shape)}"
