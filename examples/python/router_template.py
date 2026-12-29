#!/usr/bin/env python3
"""Vendor-neutral ExecutionRouter reference template for Vagus.

Demonstrates how a thin user-owned router consumes a canonical ExecutionPlan
from `libvagus.so` while preserving Vagus's three mandatory invariants:
  1. Execute Phase 1 (`reduce_only`) intents strictly before Phase 3 opens.
  2. Deduplicate submissions by `client_order_id`.
  3. Block non-`reduce_only` intents when `halted` or `kill_switch` is true.
"""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from vagus import VagusClient

ROOT = Path(__file__).resolve().parents[2]


class ExecutionRouter(ABC):
    """Implement these three methods to connect Vagus to any venue or OMS."""

    @abstractmethod
    def fetch_account_state(self) -> dict[str, Any]:
        """Return a canonical AccountState dict matching docs/schemas.md."""

    @abstractmethod
    def submit_order(self, intent: dict[str, Any]) -> str:
        """Translate a canonical TradeIntent into a venue order; return order id."""

    @abstractmethod
    def wait_for_fills(self, order_ids: list[str]) -> None:
        """Block until the given batch reaches terminal state (or handle partials)."""


def execute_plan(
    router: ExecutionRouter,
    plan: dict[str, Any],
    seen_client_order_ids: set[str] | None = None,
) -> dict[str, list[str]]:
    """Sequentially dispatch an ExecutionPlan through an ExecutionRouter."""
    seen = seen_client_order_ids if seen_client_order_ids is not None else set()
    halted = bool(plan.get("halted") or plan.get("kill_switch"))
    intents = plan.get("intents", [])

    phase1: list[dict[str, Any]] = []
    phase3: list[dict[str, Any]] = []
    for it in intents:
        if halted and not it.get("reduce_only", False):
            raise RuntimeError(f"Refusing non-reduce_only intent while halted: {it}")
        phase = int(it.get("phase", 3))
        if phase == 1:
            phase1.append(it)
        else:
            phase3.append(it)

    dispatched: dict[str, list[str]] = {"phase1": [], "phase3": [], "skipped_dup": []}

    for label, batch in (("phase1", phase1), ("phase3", phase3)):
        order_ids: list[str] = []
        for it in batch:
            cid = str(it.get("client_order_id", ""))
            if cid and cid in seen:
                dispatched["skipped_dup"].append(cid)
                continue
            oid = router.submit_order(it)
            if cid:
                seen.add(cid)
            order_ids.append(oid)
            dispatched[label].append(oid)
        if order_ids:
            router.wait_for_fills(order_ids)

    return dispatched


class DryRunRouter(ExecutionRouter):
    """In-memory logging router for local testing and integration dry runs."""

    def __init__(self, account: dict[str, Any]) -> None:
        self._account = account
        self.orders: list[dict[str, Any]] = []

    def fetch_account_state(self) -> dict[str, Any]:
        return self._account

    def submit_order(self, intent: dict[str, Any]) -> str:
        oid = f"dry_{len(self.orders) + 1:04d}"
        self.orders.append({"order_id": oid, **intent})
        print(
            f"  [P{intent.get('phase', 3)}] {oid} {intent['side'].upper():4s} "
            f"{intent['symbol']:10s} qty={intent['qty']:10.4f} "
            f"type={intent.get('order_type', 'market'):6s} "
            f"tif={intent.get('time_in_force', 'GTC'):3s} "
            f"post_only={str(intent.get('post_only', False)):5s} "
            f"reduce_only={str(intent.get('reduce_only', False)):5s} "
            f"slip_bps={intent.get('max_slippage_bps', 0.0):.1f} "
            f"algo={intent.get('exec_algo') or '-':4s} "
            f"cid={intent.get('client_order_id', '')}"
        )
        return oid

    def wait_for_fills(self, order_ids: list[str]) -> None:
        if order_ids:
            print(f"  [wait] confirmed terminal state for {len(order_ids)} order(s)")


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def main() -> int:
    preset_path = ROOT / "examples" / "presets" / "tradfi_dual_momentum.json"
    data_path = ROOT / "examples" / "data" / "tradfi_etfs_real.jsonl"
    venues_path = ROOT / "examples" / "data" / "venue_rules.json"

    spec = json.loads(preset_path.read_text("utf-8"))
    bars = load_jsonl(data_path)
    venues = json.loads(venues_path.read_text("utf-8"))

    # Add optional venue defaults to demonstrate canonical FIX/OMS passthrough.
    for v in venues:
        if v.get("symbol") == "*":
            v["default_order_type"] = "limit"
            v["default_time_in_force"] = "DAY"
            v["default_post_only"] = False
            v["default_max_slippage_bps"] = 10.0
            v["default_exec_algo"] = "TWAP"

    account = {
        "as_of_ts_ns": 0,
        "cash": 100000.0,
        "equity": 100000.0,
        "peak_equity": 100000.0,
        "drawdown_frac": 0.0,
        "realized_pnl": 0.0,
        "unrealized_pnl": 0.0,
        "fees_paid": 0.0,
        "funding_paid": 0.0,
        "halted": False,
        "positions": [],
    }

    router = DryRunRouter(account)
    with VagusClient() as client:
        plan = client.plan_rebalance(spec, bars, router.fetch_account_state(), venues=venues)

    print(f"Plan: strategy={plan['strategy_id']} halted={plan['halted']} intents={len(plan['intents'])}")
    seen: set[str] = set()
    first = execute_plan(router, plan, seen)
    second = execute_plan(router, plan, seen)
    assert len(second["phase1"]) == 0 and len(second["phase3"]) == 0
    assert len(second["skipped_dup"]) == len(first["phase1"]) + len(first["phase3"])
    print(
        f"[OK] phase1={len(first['phase1'])} phase3={len(first['phase3'])} "
        f"replayed_skipped_dup={len(second['skipped_dup'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
