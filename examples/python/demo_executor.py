#!/usr/bin/env python3
"""Zero-dependency Vagus C-ABI demo executor.

Loads h5_spot_perp_ls.json + crypto_tradfi_multi.jsonl + account_h5.json,
runs backtest + MCPT through dist/libvagus.so, prints sequenced ExecutionPlan
intents (both normal and --kill-switch modes), and verifies Phase 1 reduce_only
ordering.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from vagus import VagusClient

ROOT = Path(__file__).resolve().parents[2]


def load_jsonl(path: Path) -> list[dict]:
    items = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                items.append(json.loads(line))
    return items


def assert_phase_ordering(intents: list[dict], kill_switch: bool) -> None:
    seen_non_reduce = False
    for it in intents:
        if kill_switch:
            assert it.get("reduce_only") is True, f"kill_switch emitted non-reduce intent: {it}"
            assert int(it.get("phase", 0)) == 1, f"kill_switch emitted non-phase-1 intent: {it}"
        if it.get("reduce_only"):
            assert not seen_non_reduce, f"reduce_only intent appeared after opening intent: {it}"
        else:
            seen_non_reduce = True


def print_plan(title: str, plan: dict, kill_switch: bool) -> None:
    intents = plan.get("intents", [])
    assert_phase_ordering(intents, kill_switch=kill_switch)
    gauges = plan.get("risk_gauges") or {}
    print(f"\n=== {title} ===")
    print(
        f"  health={gauges.get('health_status', 'N/A')} "
        f"halted={plan.get('halted')} kill_switch={plan.get('kill_switch')} "
        f"scale={plan.get('scale_applied', 0):.3f} "
        f"mr={gauges.get('margin_ratio', 0):.3f} "
        f"liq_buf={gauges.get('liq_buffer_pct', 0):.3f} "
        f"intents={len(intents)}"
    )
    for it in intents:
        print(
            f"  [P{it.get('phase', 3)}] {it['side'].upper():4s} {it['symbol']:12s} "
            f"qty={it['qty']:12.4f} notional=${it['estimated_notional']:10.2f} "
            f"reduce_only={str(it['reduce_only']):5s} reason={it['reason']}"
        )
    if kill_switch:
        print("  [OK] Verified: every kill-switch intent is Phase 1 reduce_only.")
    else:
        print("  [OK] Verified: all Phase 1 reduce_only intents precede Phase 3 opens.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Vagus Python C-ABI demo executor")
    parser.add_argument("--kill-switch", action="store_true", help="Only run kill-switch flatten plan")
    parser.add_argument("--permutations", type=int, default=40, help="IS-MCPT permutations")
    args = parser.parse_args()

    spec = json.loads((ROOT / "examples" / "presets" / "h5_spot_perp_ls.json").read_text("utf-8"))
    bars = load_jsonl(ROOT / "examples" / "data" / "crypto_tradfi_multi.jsonl")
    account = json.loads((ROOT / "examples" / "data" / "account_h5.json").read_text("utf-8"))
    venues = json.loads((ROOT / "examples" / "data" / "venue_rules.json").read_text("utf-8"))

    with VagusClient() as client:
        print(f"Loaded {client.lib_path} (ABI v{client.abi_version()}, version {client.version()})")
        val = client.validate_strategy(spec)
        assert val.get("ok") is True, f"Strategy validation failed: {val}"

        mcpt_cfg = dict(spec.get("mcpt", {}))
        mcpt_cfg["permutations"] = args.permutations
        res = client.run_backtest(spec, bars, account=account, mcpt=mcpt_cfg, kill_switch=False)
        bt = res["backtest"]
        m = bt["metrics"]
        mc = res.get("mcpt") or {}
        print(
            f"\n=== Backtest & MCPT ({bt['strategy_id']}, {bt['bars_evaluated']} bars) ===\n"
            f"  Final Equity : ${bt['final_equity']:,.2f} (from ${bt['initial_equity']:,.2f})\n"
            f"  Total Return : {m['total_return_frac'] * 100:+.2f}%  "
            f"(Bench: {bt.get('benchmark_return_frac', 0) * 100:+.2f}%)\n"
            f"  Sharpe       : {m['sharpe']:.3f}  Sortino: {m['sortino']:.3f}  MDD: {m['max_drawdown_frac'] * 100:.2f}%\n"
            f"  Trades       : {m['trade_count']}  Fees: ${m['total_fees']:,.2f}  "
            f"Funding: ${m['total_funding']:,.2f}  Slippage: ${m['total_slippage']:,.2f}\n"
            f"  MCPT         : p={mc.get('p_value', 0):.4f}  DSR={mc.get('deflated_sharpe', 0):.4f}  "
            f"N={mc.get('permutations', 0)}  passed={mc.get('passed')}"
        )

        if not args.kill_switch:
            normal_plan = client.plan_rebalance(spec, bars, account, venues=venues, kill_switch=False)
            print_plan("Normal Rebalance Plan (h5_spot_perp_ls)", normal_plan, kill_switch=False)

        ks_plan = client.plan_rebalance(spec, bars, account, venues=venues, kill_switch=True)
        print_plan("Kill-Switch Emergency Flatten Plan", ks_plan, kill_switch=True)

        svg = client.render_dashboard_svg(spec, bars, account=account, mcpt=mcpt_cfg, kill_switch=args.kill_switch)
        assert svg.startswith("<svg") and "</svg>" in svg, "Invalid SVG returned"
        print(f"\n[OK] Rendered dashboard SVG ({len(svg):,} bytes, well-formed XML root).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
