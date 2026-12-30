#!/usr/bin/env python3
"""Tier 1 extension example: custom Formula DSL factors & HTF evaluation.

Demonstrates zero-recompile extensibility using `dist/libvagus.so`:
  1. Evaluates HTF (`htf("1w", ...)`), regression (`linearreg_r2`), and
     correlation (`correl`) formulas via `VagusClient.eval_expr`.
  2. Runs a custom cross-sectional `FilterRank.rank_expr` + `filter_expr`
     backtest on real bundled Coinbase daily data.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "examples" / "python"))

from vagus import VagusClient  # noqa: E402


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def main() -> int:
    bars = load_jsonl(ROOT / "examples" / "data" / "crypto_spot_real.jsonl")
    base_spec = json.loads(
        (ROOT / "examples" / "presets" / "crypto_binary_trend_rotation.json").read_text("utf-8")
    )

    formulas = [
        ("btc_weekly_sma12", 'htf("1w", sma(close("BTC-USD"), 12))'),
        ("btc_linreg_r2_30", 'linearreg_r2(close("BTC-USD"), 30)'),
        ("eth_btc_correl_60", 'correl(close("ETH-USD"), close("BTC-USD"), 60)'),
    ]

    with VagusClient() as vagus:
        print("=== Tier 1a: Formula DSL evaluation (`eval_expr`) ===")
        for name, formula in formulas:
            resp = vagus.eval_expr(bars, [{"name": name, "expr": formula}])
            series = resp.get("results", [{}])[0]
            vals = [v for v in series.get("values", []) if isinstance(v, (int, float))]
            last = vals[-1] if vals else float("nan")
            print(f"  {name:20s} last={last:.4f} (n={len(vals)}) formula={formula}")

        print("\n=== Tier 1b: Custom FilterRank.rank_expr backtest ===")
        custom_spec = dict(base_spec)
        custom_spec["id"] = "custom_trend_quality_factor"
        custom_spec["name"] = "Custom Trend-Quality Factor (DSL)"
        custom_spec["root"] = {
            "FilterRank": {
                "id": "tq_rank",
                "symbols": [s["symbol"] for s in bars],
                "mode": "Top",
                "top_k": 3,
                "bottom_k": 0,
                "lookback": 21,
                "rank_buffer_mult": 1.5,
                "gross_exposure": 1.0,
                "net_bias_frac": 0.0,
                "max_asset_weight": 0.5,
                "weight_inertia": 0.15,
                "inverse_vol": True,
                "filter_min": 0.5,
                "rank_expr": 'roc(close("$SYM"), 21) * linearreg_r2(close("$SYM"), 30)',
                "filter_expr": 'close("$SYM") > sma(close("$SYM"), 50)',
            }
        }
        res = vagus.run_backtest(custom_spec, bars)
        bt = res["backtest"]
        m = bt["metrics"]
        print(
            f"  final_equity=${bt['final_equity']:,.2f} "
            f"return={m['total_return_frac']*100:.2f}% "
            f"sharpe={m['sharpe']:.3f} "
            f"mdd={m['max_drawdown_frac']*100:.2f}% "
            f"trades={m['trade_count']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
