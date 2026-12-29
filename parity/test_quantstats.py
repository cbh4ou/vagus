"""Cross-OSS parity suite: Vagus QuantStats module vs real Python quantstats 0.0.86.

Runs on real Coinbase spot daily bars (BTC-USD), real US ETF daily bars (SPY),
and real Vagus preset backtest return streams. Asserts < 1e-6 numerical parity
on every headline ratio, tail-risk metric, benchmark alpha/beta, rolling Sharpe,
and every (year, month) cell + EOY total of the monthly returns matrix.
"""

from __future__ import annotations

import ctypes
import datetime as dt
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pytest
import quantstats as qs

REPO_ROOT = Path(__file__).resolve().parents[1]
LIB_PATH = REPO_ROOT / "dist" / "libvagus.so"
CRYPTO_PATH = REPO_ROOT / "examples" / "data" / "crypto_spot_real.jsonl"
TRADFI_PATH = REPO_ROOT / "examples" / "data" / "tradfi_etfs_real.jsonl"
PRESETS_DIR = REPO_ROOT / "examples" / "presets"


def _load_abi() -> ctypes.CDLL:
    if not LIB_PATH.exists():
        pytest.skip(f"Missing shared library: {LIB_PATH}")
    lib = ctypes.CDLL(str(LIB_PATH))
    lib.blood_thread_enter.argtypes = []
    lib.blood_thread_enter.restype = None
    lib.blood_thread_leave.argtypes = []
    lib.blood_thread_leave.restype = None
    for fn_name in ("vagus_quantstats_json", "vagus_run_json"):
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
    assert res.get("ok", True) is not False, f"{fn_name} failed: {res}"
    return res


def _load_all_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as fh:
        return [json.loads(l) for l in fh if l.strip()]


def _asset_returns(ser: dict[str, Any]) -> tuple[list[int], np.ndarray]:
    bars = ser["bars"]
    closes = np.array([float(b["close"]) for b in bars], dtype=np.float64)
    ts = [int(b["close_ts_ns"]) for b in bars[1:]]
    rets = (closes[1:] - closes[:-1]) / closes[:-1]
    return ts, rets


def _check_report(
    label: str,
    lib: ctypes.CDLL,
    ts_ns: list[int],
    rets: np.ndarray,
    bench: np.ndarray | None,
    periods: float,
    roll_win: int = 63,
) -> None:
    idx = pd.DatetimeIndex(
        [dt.datetime.fromtimestamp(t / 1e9, tz=dt.timezone.utc).replace(tzinfo=None) for t in ts_ns]
    )
    sr_r = pd.Series(rets, index=idx)
    payload: dict[str, Any] = {
        "timestamps": ts_ns,
        "returns": rets.tolist(),
        "annualization_bars": periods,
        "rolling_window": roll_win,
    }
    if bench is not None:
        payload["benchmark"] = bench.tolist()
    rep = _call_abi(lib, "vagus_quantstats_json", payload)["report"]

    pairs = [
        ("total_return", rep["total_return"], float(qs.stats.comp(sr_r))),
        ("sharpe", rep["sharpe"], float(qs.stats.sharpe(sr_r, periods=periods))),
        ("sortino", rep["sortino"], float(qs.stats.sortino(sr_r, periods=periods))),
        ("max_drawdown", rep["max_drawdown"], float(qs.stats.max_drawdown(sr_r))),
        ("omega", rep["omega"], float(qs.stats.omega(sr_r, periods=periods))),
        ("ulcer_index", rep["ulcer_index"], float(qs.stats.ulcer_index(sr_r))),
        ("upi", rep["ulcer_performance_index"], float(qs.stats.ulcer_performance_index(sr_r))),
        ("tail_ratio", rep["tail_ratio"], float(qs.stats.tail_ratio(sr_r))),
        ("kelly", rep["kelly_criterion"], float(qs.stats.kelly_criterion(sr_r))),
        ("var_95", rep["var_95"], float(qs.stats.value_at_risk(sr_r))),
        ("cvar_95", rep["cvar_95"], float(qs.stats.conditional_value_at_risk(sr_r))),
        ("recovery_factor", rep["recovery_factor"], float(qs.stats.recovery_factor(sr_r))),
    ]
    if bench is not None:
        sr_b = pd.Series(bench, index=idx)
        gr = qs.stats.greeks(sr_r, sr_b, periods=periods)
        pairs.append(("alpha", rep["alpha"], float(gr["alpha"])))
        pairs.append(("beta", rep["beta"], float(gr["beta"])))

    print(f"\n=== QuantStats Parity: {label} (n={len(rets)}, p={periods}) ===")
    print(f"{'Metric':18s} {'Vagus':>14s} {'QuantStats':>14s} {'|Δ|':>12s}")
    for name, got, ref in pairs:
        diff = abs(got - ref)
        print(f"{name:18s} {got:14.8f} {ref:14.8f} {diff:12.3e}")
        assert diff < 1e-6, f"{label} {name}: {got} vs {ref} (diff={diff})"

    # Rolling Sharpe parity: check vs exact two-pass NumPy on ALL windows (catches pandas
    # rolling-std cancellation on ~1e-8 dust windows) AND vs quantstats where std > 1e-6.
    qs_roll = qs.stats.rolling_sharpe(sr_r, rolling_period=roll_win, periods_per_year=periods).to_numpy()
    vag_roll = np.array(rep["rolling_sharpe"], dtype=np.float64)
    vag_ok = np.array(rep["rolling_sharpe_valid"], dtype=bool)
    qs_ok = ~np.isnan(qs_roll)
    assert np.array_equal(vag_ok, qs_ok), f"{label} rolling_sharpe valid mask mismatch"

    exact_roll = np.full_like(vag_roll, np.nan)
    non_dust = np.zeros_like(vag_ok)
    sqp = np.sqrt(periods)
    for t in range(roll_win - 1, len(rets)):
        w = rets[t - roll_win + 1 : t + 1]
        sd = float(np.std(w, ddof=1))
        if sd > 1e-15:
            exact_roll[t] = (float(np.mean(w)) / sd) * sqp
        if sd > 1e-6:
            non_dust[t] = True
    max_exact_diff = float(np.max(np.abs(vag_roll[vag_ok] - exact_roll[vag_ok])))
    max_qs_diff = float(np.max(np.abs(vag_roll[non_dust] - qs_roll[non_dust]))) if non_dust.any() else 0.0
    print(f"rolling_sharpe({roll_win}) max|Δ vs exact_np|={max_exact_diff:.3e}  max|Δ vs qs(std>1e-6)|={max_qs_diff:.3e}")
    assert max_exact_diff < 1e-12
    assert max_qs_diff < 1e-6

    # Monthly returns matrix parity (every cell + EOY)
    qs_m = qs.stats.monthly_returns(sr_r)
    month_cols = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
    vag_by_yr = {int(row["year"]): row for row in rep["monthly_returns"]}
    assert set(vag_by_yr.keys()) == set(int(y) for y in qs_m.index)
    max_m_diff = 0.0
    for yr in qs_m.index:
        vrow = vag_by_yr[int(yr)]
        for mi, col in enumerate(month_cols):
            qv = float(qs_m.loc[yr, col])
            vv = float(vrow["months"][mi])
            d = abs(vv - qv)
            if d > max_m_diff:
                max_m_diff = d
            assert d < 1e-6, f"{label} {yr}-{col}: {vv} vs {qv}"
        eoy_diff = abs(float(vrow["eoy"]) - float(qs_m.loc[yr, "EOY"]))
        if eoy_diff > max_m_diff:
            max_m_diff = eoy_diff
        assert eoy_diff < 1e-6, f"{label} {yr}-EOY: {vrow['eoy']} vs {qs_m.loc[yr, 'EOY']}"
    print(f"monthly_returns ({len(qs_m)} yrs x 13 cols) max|Δ| = {max_m_diff:.3e}")


@pytest.fixture(scope="module")
def abi() -> ctypes.CDLL:
    return _load_abi()


def test_quantstats_spy_and_btc_buy_hold(abi: ctypes.CDLL) -> None:
    crypto = _load_all_jsonl(CRYPTO_PATH)
    tradfi = _load_all_jsonl(TRADFI_PATH)
    btc = next(s for s in crypto if s["symbol"] == "BTC-USD")
    eth = next(s for s in crypto if s["symbol"] == "ETH-USD")
    spy = next(s for s in tradfi if s["symbol"] == "SPY")
    qqq = next(s for s in tradfi if s["symbol"] == "QQQ")

    ts_b, r_btc = _asset_returns(btc)
    _, r_eth = _asset_returns(eth)
    _check_report("ETH-USD vs BTC-USD", abi, ts_b, r_eth, r_btc, 365.0)

    ts_s, r_spy = _asset_returns(spy)
    _, r_qqq = _asset_returns(qqq)
    _check_report("QQQ vs SPY", abi, ts_s, r_qqq, r_spy, 252.0)


@pytest.mark.parametrize(
    ("preset_file", "data_path", "bench_sym", "periods"),
    [
        ("crypto_binary_trend_rotation.json", CRYPTO_PATH, "BTC-USD", 365.0),
        ("tradfi_dual_momentum.json", TRADFI_PATH, "SPY", 252.0),
        ("crypto_naive_rsi_fail.json", CRYPTO_PATH, "BTC-USD", 365.0),
    ],
)
def test_quantstats_real_preset_backtests(
    abi: ctypes.CDLL, preset_file: str, data_path: Path, bench_sym: str, periods: float
) -> None:
    spec = json.loads((PRESETS_DIR / preset_file).read_text(encoding="utf-8"))
    ds = _load_all_jsonl(data_path)
    resp = _call_abi(abi, "vagus_run_json", {"strategy": spec, "dataset": ds})
    eq_pts = resp["backtest"]["equity_curve"]
    ts_ns = [int(p["ts_ns"]) for p in eq_pts[1:]]
    rets = np.array([float(p["bar_return_frac"]) for p in eq_pts[1:]], dtype=np.float64)

    bm_ser = next(s for s in ds if s["symbol"] == bench_sym)
    bm_map = {int(b["close_ts_ns"]): float(b["close"]) for b in bm_ser["bars"]}
    bm_closes = np.array([bm_map[int(p["ts_ns"])] for p in eq_pts], dtype=np.float64)
    bm_rets = (bm_closes[1:] - bm_closes[:-1]) / bm_closes[:-1]

    _check_report(preset_file, abi, ts_ns, rets, bm_rets, periods)
