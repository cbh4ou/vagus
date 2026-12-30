#!/usr/bin/env python3
"""Tier 2 extension example: external signals, timing audit & custom stats.

Demonstrates how to keep ML/macro/on-chain feature engineering in Python while
running execution, permutation testing, and risk accounting inside Blood:
  1. Computes a strictly causal realized-vol regime `ExternalSeries` from BTC.
  2. Runs `vagus.audit` with `ext_perm_mode="circular_shift"` to test whether
     the external regime carries timing edge beyond random phase alignment.
  3. Computes custom post-backtest metrics directly on `BacktestResult`.
"""

from __future__ import annotations

import json
import math
import statistics
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "examples" / "python"))

from vagus import VagusClient  # noqa: E402


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def build_causal_vol_regime(btc_series: dict[str, Any], window: int = 30) -> dict[str, Any]:
    """Emit 1.0 when trailing realized vol <= 75% ann, else 0.0 (strict RFC 8259 JSON)."""
    bars = btc_series["bars"]
    ts_list: list[int] = []
    vals: list[float] = []
    rets: list[float] = []
    for i, b in enumerate(bars):
        if i == 0:
            continue
        prev = float(bars[i - 1]["close"])
        cur = float(b["close"])
        rets.append(math.log(cur / prev) if prev > 0.0 and cur > 0.0 else 0.0)
        if len(rets) < window:
            continue
        win = rets[-window:]
        ann_vol = statistics.pstdev(win) * math.sqrt(365.0)
        ts_list.append(int(b["close_ts_ns"]))
        vals.append(1.0 if ann_vol <= 0.75 else 0.0)
    return {"name": "btc_calm_regime", "timestamps": ts_list, "values": vals}


def custom_post_stats(bt: dict[str, Any]) -> dict[str, float]:
    """Compute custom metrics directly from BacktestResult.equity_curve."""
    rets = [float(p["bar_return_frac"]) for p in bt.get("equity_curve", [])]
    n = len(rets)
    if n < 5:
        return {"worst_5d_cluster_pct": 0.0, "return_skew": 0.0, "calmar": 0.0}
    worst_5d = 0.0
    for i in range(4, n):
        prod = 1.0
        for r in rets[i - 4 : i + 1]:
            prod *= 1.0 + r
        worst_5d = min(worst_5d, prod - 1.0)
    mu = sum(rets) / n
    var = sum((r - mu) ** 2 for r in rets) / n
    sd = math.sqrt(var) if var > 0.0 else 0.0
    skew = (sum(((r - mu) / sd) ** 3 for r in rets) / n) if sd > 0.0 else 0.0
    m = bt["metrics"]
    return {
        "worst_5d_cluster_pct": worst_5d * 100.0,
        "return_skew": skew,
        "calmar": float(m.get("calmar", 0.0)),
    }


def main() -> int:
    bars = load_jsonl(ROOT / "examples" / "data" / "crypto_spot_real.jsonl")
    spec = json.loads(
        (ROOT / "examples" / "presets" / "crypto_binary_trend_rotation.json").read_text("utf-8")
    )
    ext = build_causal_vol_regime(bars[0], window=30)

    checks = [
        {"kind": "min_trades", "label": "Sample size >= 30", "min_value": 30.0},
        {
            "kind": "permutation",
            "label": "Circular-shift timing test (BTC calm regime)",
            "method": "bar_perm",
            "ext_perm_mode": "circular_shift",
            "permutations": 40,
            "seed": 20260601,
            "metric": "sharpe",
            "max_value": 0.10,
        },
    ]

    with VagusClient() as vagus:
        run_res = vagus.run_backtest(spec, bars, external_series=[ext])
        audit_res = vagus.audit(
            spec,
            bars,
            checks,
            external_series=[ext],
            ext_perm_mode="circular_shift",
        )

    bt = run_res["backtest"]
    extra = custom_post_stats(bt)
    print(f"Backtest equity=${bt['final_equity']:,.2f} sharpe={bt['metrics']['sharpe']:.3f}")
    print(
        f"Custom stats: worst_5d_cluster={extra['worst_5d_cluster_pct']:.2f}% "
        f"skew={extra['return_skew']:.3f} calmar={extra['calmar']:.3f}"
    )
    report = audit_res.get("report", audit_res)
    for row in report.get("results", []):
        status = "PASS" if row["passed"] else "FAIL"
        print(f"  [{status}] {row['label']}: obs={row['observed']:.4f} ({row['detail']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
