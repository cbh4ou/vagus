#!/usr/bin/env python3
"""Reference NautilusTrader OrderFactory ExecutionRouter adapter for Vagus.

Maps canonical Vagus TradeIntent dicts into NautilusTrader-compatible
OrderFactory specification dicts (Market / Limit / Stop / TWAP) while keeping
Phase 1 before Phase 3, `client_order_id` idempotency, and halt guards.

Zero hard dependencies: uses a mocked OrderFactory in `--dry-run` mode.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "examples" / "python"))

from router_template import ExecutionRouter, execute_plan, load_jsonl  # noqa: E402
from vagus import VagusClient  # noqa: E402


def _nautilus_order_kind(order_type: str, exec_algo: str) -> str:
    if exec_algo.upper() == "TWAP":
        return "TWAP"
    ot = order_type.lower()
    if ot == "limit":
        return "LIMIT"
    if ot in ("stop", "stop_market"):
        return "STOP_MARKET"
    if ot == "stop_limit":
        return "STOP_LIMIT"
    return "MARKET"


def build_nautilus_order_spec(intent: dict[str, Any], venue: str = "SIM") -> dict[str, Any]:
    """Translate one canonical TradeIntent into a NautilusTrader OrderFactory spec."""
    order_type = str(intent.get("order_type", "market"))
    exec_algo = str(intent.get("exec_algo", "")).upper()
    kind = _nautilus_order_kind(order_type, exec_algo)
    spec: dict[str, Any] = {
        "factory_method": {
            "MARKET": "market",
            "LIMIT": "limit",
            "STOP_MARKET": "stop_market",
            "STOP_LIMIT": "stop_limit",
            "TWAP": "limit" if order_type.lower() == "limit" else "market",
        }[kind],
        "instrument_id": f"{intent['symbol']}.{venue}",
        "order_side": str(intent["side"]).upper(),
        "quantity": float(intent["qty"]),
        "time_in_force": str(intent.get("time_in_force", "GTC")).upper(),
        "reduce_only": bool(intent.get("reduce_only", False)),
        "post_only": bool(intent.get("post_only", False)),
        "client_order_id": str(intent.get("client_order_id", "")),
        "contingency_type": str(intent.get("contingency", "")).upper() or "NO_CONTINGENCY",
        "order_list_id": str(intent.get("contingency_group", "")) or None,
        "exec_algorithm_id": exec_algo if exec_algo else None,
        "tags": [str(intent.get("reason", "vagus_rebalance"))],
    }
    if kind in ("LIMIT", "STOP_LIMIT") or (kind == "TWAP" and order_type.lower() == "limit"):
        spec["price"] = float(intent.get("limit_price", 0.0))
    if kind in ("STOP_MARKET", "STOP_LIMIT"):
        spec["trigger_price"] = float(intent.get("stop_price", 0.0))
    if exec_algo == "TWAP":
        spec["exec_algorithm_params"] = {"horizon_secs": 300, "interval_secs": 60}
    return spec


class MockNautilusFactory:
    """Minimal stand-in for a NautilusTrader Strategy/OrderFactory."""

    def __init__(self) -> None:
        self.submitted: list[dict[str, Any]] = []

    def submit(self, order_spec: dict[str, Any]) -> str:
        oid = order_spec["client_order_id"] or f"nt_{len(self.submitted) + 1:04d}"
        self.submitted.append({"order_id": oid, **order_spec})
        return oid

    def wait_terminal(self, order_ids: list[str]) -> None:
        _ = order_ids


class NautilusRouter(ExecutionRouter):
    """Thin ExecutionRouter emitting NautilusTrader OrderFactory specs."""

    def __init__(self, factory: Any, account: dict[str, Any], venue: str = "SIM") -> None:
        self._factory = factory
        self._account = account
        self._venue = venue

    def fetch_account_state(self) -> dict[str, Any]:
        return self._account

    def submit_order(self, intent: dict[str, Any]) -> str:
        spec = build_nautilus_order_spec(intent, venue=self._venue)
        oid = self._factory.submit(spec)
        print(
            f"  [NT P{intent.get('phase', 3)}] {spec['factory_method']:6s} "
            f"{spec['order_side']:4s} {spec['quantity']} {spec['instrument_id']} "
            f"tif={spec['time_in_force']} ro={spec['reduce_only']} "
            f"algo={spec['exec_algorithm_id'] or '-'} "
            f"cont={spec['contingency_type']} cid={spec['client_order_id']}"
        )
        return str(oid)

    def wait_for_fills(self, order_ids: list[str]) -> None:
        self._factory.wait_terminal(order_ids)
        if order_ids:
            print(f"  [NT wait] confirmed {len(order_ids)} order(s) filled")


def main() -> int:
    parser = argparse.ArgumentParser(description="NautilusTrader reference ExecutionRouter (mock dry-run)")
    parser.add_argument("--dry-run", action="store_true", help="Run against mocked OrderFactory (default)")
    parser.add_argument("--kill-switch", action="store_true", help="Force emergency reduce_only flatten")
    args = parser.parse_args()

    spec = json.loads((ROOT / "examples" / "presets" / "crypto_binary_trend_rotation.json").read_text("utf-8"))
    bars = load_jsonl(ROOT / "examples" / "data" / "crypto_spot_real.jsonl")
    account = json.loads((ROOT / "examples" / "data" / "account_sample.json").read_text("utf-8"))
    if args.kill_switch:
        spec.setdefault("risk", {})["kill_switch"] = True

    factory = MockNautilusFactory()
    router = NautilusRouter(factory, account, venue="COINBASE")
    with VagusClient() as vagus:
        plan = vagus.plan_rebalance(spec, bars, router.fetch_account_state())

    print(
        f"Nautilus dry-run: strategy={plan['strategy_id']} halted={plan['halted']} "
        f"kill_switch={plan.get('kill_switch', False)} intents={len(plan['intents'])}"
    )
    res = execute_plan(router, plan)
    print(f"[OK] dispatched phase1={len(res['phase1'])} phase3={len(res['phase3'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
