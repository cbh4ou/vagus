"""Cross-OSS parity suite: Vagus recursive Expr AST vs real C TA-Lib.

Runs on real Coinbase spot daily bars (BTC-USD, ETH-USD) and real US ETF
daily bars (SPY) bundled in examples/data/. Asserts:
  1. Exact warmup / NaN begIdx mask parity with C TA-Lib.
  2. Tight numerical parity (max |diff| < 1e-9 or max rel diff < 1e-9).
  3. Nested composable expression parity (SMA(RSI), EMA(ETH/BTC), z-score, CrossAbove).
  4. Strict causality (corrupting future bars t > 500 never changes outputs for t <= 500).
  5. StrategyNode.IfElse backtest parity between .Expr and legacy .Sma.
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
    for fn_name in ("vagus_eval_expr_json", "vagus_run_json"):
        fn = getattr(lib, fn_name)
        fn.argtypes = [ctypes.c_char_p, ctypes.c_uint64, ctypes.c_char_p, ctypes.c_uint64]
        fn.restype = ctypes.c_uint64
    return lib


def _call_json_abi(lib: ctypes.CDLL, fn_name: str, payload: dict[str, Any]) -> dict[str, Any]:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    fn = getattr(lib, fn_name)
    cap = 65536
    out = ctypes.create_string_buffer(cap)
    lib.blood_thread_enter()
    try:
        needed = int(fn(raw, len(raw), out, cap))
        if needed > cap:
            cap = needed + 64
            out = ctypes.create_string_buffer(cap)
            needed = int(fn(raw, len(raw), out, cap))
        text = out.raw[:needed].decode("utf-8")
    finally:
        lib.blood_thread_leave()
    res = json.loads(text)
    assert res.get("ok", True) is not False, f"{fn_name} error: {res}"
    return res


def _load_jsonl_series(path: Path, symbols: list[str]) -> list[dict[str, Any]]:
    wanted = set(symbols)
    found: dict[str, dict[str, Any]] = {}
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            obj = json.loads(line)
            if obj["symbol"] in wanted:
                found[obj["symbol"]] = obj
    return [found[s] for s in symbols]


def _series_arrays(ser: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    bars = ser["bars"]
    h = np.array([float(b["high"]) for b in bars], dtype=np.float64)
    l = np.array([float(b["low"]) for b in bars], dtype=np.float64)
    c = np.array([float(b["close"]) for b in bars], dtype=np.float64)
    v = np.array([float(b["volume"]) for b in bars], dtype=np.float64)
    return h, l, c, v


def _to_np(vals: list[float | None]) -> np.ndarray:
    return np.array([np.nan if x is None else float(x) for x in vals], dtype=np.float64)


def _compare(name: str, got: np.ndarray, ref: np.ndarray, tol: float = 1e-9) -> tuple[int, float, float]:
    assert got.shape == ref.shape, f"{name}: shape mismatch {got.shape} vs {ref.shape}"
    got_nan = np.isnan(got)
    ref_nan = np.isnan(ref)
    if not np.array_equal(got_nan, ref_nan):
        got_beg = int(np.argmax(~got_nan)) if (~got_nan).any() else -1
        ref_beg = int(np.argmax(~ref_nan)) if (~ref_nan).any() else -1
        diff_idx = np.where(got_nan != ref_nan)[0][:10].tolist()
        pytest.fail(
            f"{name}: NaN mask mismatch (vagus beg={got_beg}, talib beg={ref_beg}, first diffs={diff_idx})"
        )
    valid = ~ref_nan
    assert valid.any(), f"{name}: no valid bars"
    beg = int(np.argmax(valid))
    abs_err = np.abs(got[valid] - ref[valid])
    denom = np.maximum(np.abs(ref[valid]), 1.0)
    rel_err = abs_err / denom
    max_abs = float(np.max(abs_err))
    max_rel = float(np.max(rel_err))
    # Pass if strictly < tol absolute OR strictly < tol relative (for large-magnitude BTC VAR/OBV)
    assert max_abs < tol or max_rel < tol, (
        f"{name}: parity failed (beg={beg}, max_abs={max_abs:.3e}, max_rel={max_rel:.3e}, "
        f"got0={got[beg]:.10f}, ref0={ref[beg]:.10f}, got1={got[beg+1]:.10f}, ref1={ref[beg+1]:.10f})"
    )
    return beg, max_abs, max_rel


def _build_talib_specs(sym: str, h: np.ndarray, l: np.ndarray, c: np.ndarray, v: np.ndarray):
    close_e = {"op": "field", "symbol": sym, "field": "close"}
    macd, macd_sig, macd_hist = talib.MACD(c, fastperiod=12, slowperiod=26, signalperiod=9)
    bb_up, bb_mid, bb_lo = talib.BBANDS(c, timeperiod=20, nbdevup=2.0, nbdevdn=2.0, matype=0)
    st_k, st_d = talib.STOCH(
        h, l, c, fastk_period=5, slowk_period=3, slowk_matype=0, slowd_period=3, slowd_matype=0
    )
    return [
        ("SMA(20)", {"op": "sma", "x": close_e, "period": 20}, talib.SMA(c, 20)),
        ("EMA(20)", {"op": "ema", "x": close_e, "period": 20}, talib.EMA(c, 20)),
        ("WMA(20)", {"op": "wma", "x": close_e, "period": 20}, talib.WMA(c, 20)),
        ("RSI(14)", {"op": "rsi", "x": close_e, "period": 14}, talib.RSI(c, 14)),
        ("TRANGE", {"op": "trange", "symbol": sym}, talib.TRANGE(h, l, c)),
        ("ATR(14)", {"op": "atr", "symbol": sym, "period": 14}, talib.ATR(h, l, c, 14)),
        ("STDDEV(20)", {"op": "stddev", "x": close_e, "period": 20}, talib.STDDEV(c, 20, nbdev=1)),
        ("VAR(20)", {"op": "var", "x": close_e, "period": 20}, talib.VAR(c, 20, nbdev=1)),
        ("ROC(21)", {"op": "roc", "x": close_e, "period": 21}, talib.ROC(c, 21)),
        ("ROCP(21)", {"op": "rocp", "x": close_e, "period": 21}, talib.ROCP(c, 21)),
        ("MIN(20)", {"op": "rolling_min", "x": close_e, "period": 20}, talib.MIN(c, 20)),
        ("MAX(20)", {"op": "rolling_max", "x": close_e, "period": 20}, talib.MAX(c, 20)),
        ("SUM(20)", {"op": "sum", "x": close_e, "period": 20}, talib.SUM(c, 20)),
        (
            "MACD(12,26,9).macd",
            {"op": "macd", "x": close_e, "fast": 12, "slow": 26, "signal": 9, "output": "macd"},
            macd,
        ),
        (
            "MACD(12,26,9).signal",
            {"op": "macd", "x": close_e, "fast": 12, "slow": 26, "signal": 9, "output": "signal"},
            macd_sig,
        ),
        (
            "MACD(12,26,9).hist",
            {"op": "macd", "x": close_e, "fast": 12, "slow": 26, "signal": 9, "output": "hist"},
            macd_hist,
        ),
        (
            "BBANDS(20,2,2).upper",
            {"op": "bbands", "x": close_e, "period": 20, "nbdevup": 2.0, "nbdevdn": 2.0, "output": "upper"},
            bb_up,
        ),
        (
            "BBANDS(20,2,2).mid",
            {"op": "bbands", "x": close_e, "period": 20, "nbdevup": 2.0, "nbdevdn": 2.0, "output": "middle"},
            bb_mid,
        ),
        (
            "BBANDS(20,2,2).lower",
            {"op": "bbands", "x": close_e, "period": 20, "nbdevup": 2.0, "nbdevdn": 2.0, "output": "lower"},
            bb_lo,
        ),
        (
            "STOCH(5,3,3).slowk",
            {"op": "stoch", "symbol": sym, "period": 5, "param2": 3, "param3": 3, "output": "slowk"},
            st_k,
        ),
        (
            "STOCH(5,3,3).slowd",
            {"op": "stoch", "symbol": sym, "period": 5, "param2": 3, "param3": 3, "output": "slowd"},
            st_d,
        ),
        ("ADX(14)", {"op": "adx", "symbol": sym, "period": 14}, talib.ADX(h, l, c, 14)),
        ("PLUS_DI(14)", {"op": "plus_di", "symbol": sym, "period": 14}, talib.PLUS_DI(h, l, c, 14)),
        ("MINUS_DI(14)", {"op": "minus_di", "symbol": sym, "period": 14}, talib.MINUS_DI(h, l, c, 14)),
        ("OBV", {"op": "obv", "symbol": sym}, talib.OBV(c, v)),
    ]


@pytest.fixture(scope="module")
def abi() -> ctypes.CDLL:
    return _load_abi()


@pytest.mark.parametrize(
    ("dataset_path", "symbol"),
    [
        (CRYPTO_PATH, "BTC-USD"),
        (TRADFI_PATH, "SPY"),
    ],
)
def test_talib_full_parity(abi: ctypes.CDLL, dataset_path: Path, symbol: str) -> None:
    ds = _load_jsonl_series(dataset_path, [symbol])
    h, l, c, v = _series_arrays(ds[0])
    specs = _build_talib_specs(symbol, h, l, c, v)
    req = {
        "dataset": ds,
        "expressions": [{"name": name, "expr": expr} for name, expr, _ in specs],
    }
    resp = _call_json_abi(abi, "vagus_eval_expr_json", req)
    assert resp["n_bars"] == len(c)
    by_name = {r["name"]: _to_np(r["values"]) for r in resp["results"]}

    print(f"\n=== TA-Lib Parity Table: {symbol} ({len(c)} bars) ===")
    print(f"{'Indicator':22s} {'begIdx':>6s} {'max_abs':>12s} {'max_rel':>12s}")
    for name, _, ref in specs:
        beg, max_abs, max_rel = _compare(f"{symbol} {name}", by_name[name], ref, tol=1e-9)
        print(f"{name:22s} {beg:6d} {max_abs:12.3e} {max_rel:12.3e}")


def test_nested_composable_expressions_parity(abi: ctypes.CDLL) -> None:
    ds = _load_jsonl_series(CRYPTO_PATH, ["BTC-USD", "ETH-USD"])
    btc_ts = [b["close_ts_ns"] for b in ds[0]["bars"]]
    eth_ts = [b["close_ts_ns"] for b in ds[1]["bars"]]
    assert btc_ts == eth_ts, "expected aligned BTC/ETH daily bars"
    _, _, btc_c, _ = _series_arrays(ds[0])
    _, _, eth_c, _ = _series_arrays(ds[1])

    btc_close = {"op": "close", "symbol": "BTC-USD"}
    eth_close = {"op": "close", "symbol": "ETH-USD"}

    # Reference values built purely from C TA-Lib + NumPy
    ref_sma_rsi = talib.SMA(talib.RSI(btc_c, 14), 10)
    ref_ema_ratio = talib.EMA(eth_c / btc_c, 20)
    ref_z50 = (btc_c - talib.SMA(btc_c, 50)) / talib.STDDEV(btc_c, 50, nbdev=1)
    ema12 = talib.EMA(btc_c, 12)
    ema26 = talib.EMA(btc_c, 26)
    ref_cross = np.full_like(btc_c, np.nan)
    for t in range(1, len(btc_c)):
        if (
            not np.isnan(ema12[t])
            and not np.isnan(ema26[t])
            and not np.isnan(ema12[t - 1])
            and not np.isnan(ema26[t - 1])
        ):
            ref_cross[t] = 1.0 if (ema12[t] > ema26[t] and ema12[t - 1] <= ema26[t - 1]) else 0.0

    exprs = [
        (
            "SMA(RSI(BTC,14),10)",
            {"op": "sma", "period": 10, "x": {"op": "rsi", "period": 14, "x": btc_close}},
            ref_sma_rsi,
        ),
        (
            "EMA(ETH/BTC,20)",
            {"op": "ema", "period": 20, "x": {"op": "div", "lhs": eth_close, "rhs": btc_close}},
            ref_ema_ratio,
        ),
        (
            "ZScore_pop(BTC,50)",
            {
                "op": "div",
                "lhs": {"op": "sub", "lhs": btc_close, "rhs": {"op": "sma", "period": 50, "x": btc_close}},
                "rhs": {"op": "stddev", "period": 50, "x": btc_close, "compat": "talib"},
            },
            ref_z50,
        ),
        (
            "CrossAbove(EMA12,EMA26)",
            {
                "op": "cross_above",
                "lhs": {"op": "ema", "period": 12, "x": btc_close},
                "rhs": {"op": "ema", "period": 26, "x": btc_close},
            },
            ref_cross,
        ),
    ]
    req = {
        "dataset": ds,
        "expressions": [{"name": name, "expr": expr} for name, expr, _ in exprs],
    }
    resp = _call_json_abi(abi, "vagus_eval_expr_json", req)
    by_name = {r["name"]: _to_np(r["values"]) for r in resp["results"]}

    print("\n=== Nested Composable Expr Parity ===")
    for name, _, ref in exprs:
        beg, max_abs, max_rel = _compare(name, by_name[name], ref, tol=1e-9)
        print(f"{name:24s} beg={beg:3d} max_abs={max_abs:.3e} max_rel={max_rel:.3e}")


def test_strict_causality_future_corruption(abi: ctypes.CDLL) -> None:
    ds_orig = _load_jsonl_series(CRYPTO_PATH, ["BTC-USD"])
    ds_mod = _load_jsonl_series(CRYPTO_PATH, ["BTC-USD"])
    cutoff = 500
    for b in ds_mod[0]["bars"][cutoff + 1 :]:
        b["open"] = 999999.0
        b["high"] = 1000500.0
        b["low"] = 999000.0
        b["close"] = 999999.0
        b["volume"] = 123456789.0

    close_e = {"op": "close", "symbol": "BTC-USD"}
    expressions = [
        {"name": "sma_rsi", "expr": {"op": "sma", "period": 10, "x": {"op": "rsi", "period": 14, "x": close_e}}},
        {"name": "macd_hist", "expr": {"op": "macd", "x": close_e, "fast": 12, "slow": 26, "signal": 9, "output": "hist"}},
        {"name": "adx", "expr": {"op": "adx", "symbol": "BTC-USD", "period": 14}},
        {"name": "stoch_d", "expr": {"op": "stoch", "symbol": "BTC-USD", "period": 5, "param2": 3, "param3": 3, "output": "slowd"}},
        {"name": "bb_up", "expr": {"op": "bbands", "x": close_e, "period": 20, "nbdevup": 2.0, "nbdevdn": 2.0, "output": "upper"}},
        {"name": "obv", "expr": {"op": "obv", "symbol": "BTC-USD"}},
        {"name": "supertrend_dir", "expr": {"op": "supertrend", "symbol": "BTC-USD", "period": 10, "mult": 3.0, "output": "dir"}},
        {"name": "cross", "expr": {"op": "cross_above", "lhs": {"op": "ema", "period": 12, "x": close_e}, "rhs": {"op": "ema", "period": 26, "x": close_e}}},
    ]
    r1 = _call_json_abi(abi, "vagus_eval_expr_json", {"dataset": ds_orig, "expressions": expressions})
    r2 = _call_json_abi(abi, "vagus_eval_expr_json", {"dataset": ds_mod, "expressions": expressions})
    m1 = {x["name"]: _to_np(x["values"]) for x in r1["results"]}
    m2 = {x["name"]: _to_np(x["values"]) for x in r2["results"]}
    for item in expressions:
        nm = item["name"]
        a = m1[nm][: cutoff + 1]
        b = m2[nm][: cutoff + 1]
        assert np.array_equal(np.isnan(a), np.isnan(b)), f"{nm}: causality NaN mismatch"
        valid = ~np.isnan(a)
        assert np.array_equal(a[valid], b[valid]), f"{nm}: future bars leaked into t <= {cutoff}"


def test_strategynode_expr_matches_legacy_sma(abi: ctypes.CDLL) -> None:
    ds = _load_jsonl_series(CRYPTO_PATH, ["BTC-USD"])
    base_spec: dict[str, Any] = {
        "schema_version": "1.0",
        "id": "expr_parity",
        "name": "Expr vs Legacy SMA",
        "timeframe": "1d",
        "annualization_bars": 365.0,
        "initial_equity": 100000.0,
        "quote_currency": "USD",
        "rebalance_every_bars": 1,
        "fill_timing": "next_open",
        "slippage_bps": 2.0,
        "sleeves": [
            {
                "id": "btc",
                "name": "BTC",
                "kind": "buy_and_hold",
                "asset_class": "crypto_spot",
                "symbols": ["BTC-USD"],
                "weight_frac": 1.0,
                "enabled": True,
                "params": [],
            }
        ],
        "risk": {
            "max_gross_leverage": 1.0,
            "max_net_leverage": 1.0,
            "max_symbol_weight_frac": 1.0,
            "max_sleeve_weight_frac": 1.0,
            "target_annual_vol_frac": 0.0,
            "vol_lookback_bars": 20,
            "max_drawdown_halt_frac": 0.99,
            "drawdown_throttle_start_frac": 0.95,
            "drawdown_throttle_min_scale": 1.0,
            "max_turnover_frac_per_bar": 1.0,
            "min_trade_notional": 10.0,
        },
        "venues": [],
    }
    legacy_root = {
        "IfElse": {
            "node_id": "trend_gate",
            "lhs": {"Close": {"symbol": "BTC-USD"}},
            "op": "Gt",
            "rhs": {"Sma": {"symbol": "BTC-USD", "period": 200}},
            "hysteresis_pct": 0.0,
            "true_label": "risk_on",
            "false_label": "cash",
            "then_branch": [{"Asset": {"symbol": "BTC-USD", "is_perp": False, "leverage": 1.0, "side_sign": 1.0}}],
            "else_branch": ["Cash"],
        }
    }
    expr_root = {
        "IfElse": {
            "node_id": "trend_gate",
            "lhs": {"Expr": {"expr": {"Field": {"symbol": "BTC-USD", "field": "close"}}}},
            "op": "Gt",
            "rhs": {
                "Expr": {
                    "expr": {
                        "Rolling": {
                            "func": "sma",
                            "x": {"Field": {"symbol": "BTC-USD", "field": "close"}},
                            "period": 200,
                            "compat": "talib",
                        }
                    }
                }
            },
            "hysteresis_pct": 0.0,
            "true_label": "risk_on",
            "false_label": "cash",
            "then_branch": [{"Asset": {"symbol": "BTC-USD", "is_perp": False, "leverage": 1.0, "side_sign": 1.0}}],
            "else_branch": ["Cash"],
        }
    }
    spec_legacy = {**base_spec, "root": legacy_root}
    spec_expr = {**base_spec, "root": expr_root}

    r_leg = _call_json_abi(abi, "vagus_run_json", {"strategy": spec_legacy, "dataset": ds})
    r_exp = _call_json_abi(abi, "vagus_run_json", {"strategy": spec_expr, "dataset": ds})
    eq_leg = np.array([pt["equity"] for pt in r_leg["backtest"]["equity_curve"]], dtype=np.float64)
    eq_exp = np.array([pt["equity"] for pt in r_exp["backtest"]["equity_curve"]], dtype=np.float64)
    assert eq_leg.shape == eq_exp.shape
    max_diff = float(np.max(np.abs(eq_leg - eq_exp)))
    print(f"\nStrategyNode .Expr vs legacy .Sma equity max |Δ| = ${max_diff:.6f} ({len(eq_leg)} bars)")
    assert max_diff < 1e-6
