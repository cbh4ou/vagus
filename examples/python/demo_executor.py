#!/usr/bin/env python3
"""Zero-dependency Vagus v0.2.0 Python C-ABI demo executor.

Benchmarks BOTH `vagus_run_json` and zero-parse binary columnar `vagus_run_bin`
(VGBN v1), asserts exact equity parity (`|eq_bin - eq_json| < 1e-6`), verifies
Phase 1 reduce_only ordering (normal & --kill-switch), and renders SVG XML.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from vagus import VagusClient, pack_vgbn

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
    parser = argparse.ArgumentParser(description="Vagus v0.2.0 Python C-ABI demo executor")
    parser.add_argument("--preset", default="", help="Preset JSON filename or id under examples/presets/")
    parser.add_argument("--kill-switch", action="store_true", help="Only run kill-switch flatten plan")
    parser.add_argument("--permutations", type=int, default=20, help="IS-MCPT permutations")
    args = parser.parse_args()

    presets_dir = ROOT / "examples" / "presets"
    if args.preset:
        p = Path(args.preset)
        preset_path = p if p.exists() else presets_dir / (p.name if p.name.endswith(".json") else f"{p.name}.json")
    else:
        cand = presets_dir / "crypto_binary_trend_rotation.json"
        preset_path = cand if cand.exists() else presets_dir / "tradfi_dual_momentum.json"

    spec = json.loads(preset_path.read_text("utf-8"))
    is_etf = "tradfi" in spec["id"] or "etf" in spec["id"]
    data_file = "tradfi_etfs_real.jsonl" if is_etf else "crypto_spot_real.jsonl"
    bars = load_jsonl(ROOT / "examples" / "data" / data_file)
    venues = json.loads((ROOT / "examples" / "data" / "venue_rules.json").read_text("utf-8"))
    account = (
        {"as_of_ts_ns": 0, "cash": 100000.0, "equity": 100000.0, "peak_equity": 100000.0, "drawdown_frac": 0.0, "realized_pnl": 0.0, "unrealized_pnl": 0.0, "fees_paid": 0.0, "funding_paid": 0.0, "halted": False, "positions": []}
        if is_etf
        else json.loads((ROOT / "examples" / "data" / "account_sample.json").read_text("utf-8"))
    )

    vgbn = pack_vgbn(bars)

    with VagusClient() as client:
        print(f"Loaded {client.lib_path} (ABI v{client.abi_version()}, version {client.version()})")
        print(f"Preset: {preset_path.name}  |  Dataset: {data_file}  |  VGBN: {len(vgbn):,} B")
        val = client.validate_strategy(spec)
        assert val.get("ok") is True, f"Strategy validation failed: {val}"

        mcpt_cfg = dict(spec.get("mcpt", {}))
        mcpt_cfg["permutations"] = args.permutations

        t0 = time.perf_counter()
        res_json = client.run_backtest(spec, bars, account=account, mcpt=mcpt_cfg, kill_switch=False)
        json_ms = (time.perf_counter() - t0) * 1000.0

        t1 = time.perf_counter()
        res_bin = client.run_backtest_bin(spec, vgbn, account=account, mcpt=mcpt_cfg, kill_switch=False)
        bin_ms = (time.perf_counter() - t1) * 1000.0

        eq_json = res_json["backtest"]["final_equity"]
        eq_bin = res_bin["backtest"]["final_equity"]
        assert abs(eq_bin - eq_json) < 1e-6, f"VGBN vs JSON mismatch: {eq_bin} vs {eq_json}"

        bt = res_bin["backtest"]
        m = bt["metrics"]
        mc = res_bin.get("mcpt") or {}
        speedup = json_ms / bin_ms if bin_ms > 0 else 0.0
        print(
            f"\n=== JSON vs VGBN Parity & Latency ({bt['strategy_id']}, {bt['bars_evaluated']} bars) ===\n"
            f"  vagus_run_json : {json_ms:7.2f} ms  (equity=${eq_json:,.2f})\n"
            f"  vagus_run_bin  : {bin_ms:7.2f} ms  (equity=${eq_bin:,.2f}, |diff|=${abs(eq_bin - eq_json):.6f}, {speedup:.2f}x faster)\n"
            f"  Return / EW    : {m['total_return_frac'] * 100:+.2f}% / {bt.get('benchmark_return_frac', 0) * 100:+.2f}%\n"
            f"  Exp/Vol Bench  : {bt.get('benchmark_exp_matched_return_frac', 0) * 100:+.2f}% / {bt.get('benchmark_vol_matched_return_frac', 0) * 100:+.2f}%\n"
            f"  After-Tax (30%): {bt.get('after_tax_return_frac', 0) * 100:+.2f}% (est. tax ${bt.get('est_short_term_tax_paid', 0):,.2f})\n"
            f"  Sharpe / MDD   : {m['sharpe']:.3f} / {m['max_drawdown_frac'] * 100:.2f}%  (top_drawdowns={len(bt.get('top_drawdowns', []))})\n"
            f"  MCPT           : p={mc.get('p_value', 0):.4f}  DSR={mc.get('deflated_sharpe', 0):.4f}  "
            f"N={mc.get('permutations', 0)}  passed={mc.get('passed')}"
        )

        plan_acct = bt["final_account"] if is_etf else account
        if not args.kill_switch:
            normal_plan = client.plan_rebalance(spec, bars, plan_acct, venues=venues, kill_switch=False)
            print_plan(f"Normal Rebalance Plan ({spec['id']})", normal_plan, kill_switch=False)

        ks_plan = client.plan_rebalance(spec, bars, plan_acct, venues=venues, kill_switch=True)
        print_plan("Kill-Switch Emergency Flatten Plan", ks_plan, kill_switch=True)

        svg = client.render_dashboard_svg(spec, bars, account=plan_acct, mcpt=mcpt_cfg, kill_switch=args.kill_switch)
        assert svg.startswith("<svg") and "</svg>" in svg, "Invalid SVG returned"
        print(f"\n[OK] Rendered dashboard SVG ({len(svg):,} bytes, well-formed XML root).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
