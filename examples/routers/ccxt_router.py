#!/usr/bin/env python3
"""Reference CCXT ExecutionRouter adapter for Vagus.

Maps canonical Vagus TradeIntent dicts into `exchange.create_order(symbol, type,
side, amount, price, params)` payloads while preserving Phase 1 before Phase 3,
`clientOrderId` idempotency, and halt/kill-switch guards.

Zero hard dependencies: uses a mocked client in `--dry-run` mode and never
stores API keys or makes live network calls.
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


def ccxt_symbol(symbol: str) -> str:
    """Convert Coinbase-style 'BTC-USD' to CCXT unified 'BTC/USD'."""
    return symbol.replace("-", "/") if "-" in symbol else symbol


def build_ccxt_order_payload(intent: dict[str, Any]) -> dict[str, Any]:
    """Translate one canonical TradeIntent into a CCXT create_order payload."""
    order_type = str(intent.get("order_type", "market")).lower()
    price = float(intent.get("limit_price", 0.0)) if order_type == "limit" else None
    params: dict[str, Any] = {
        "reduceOnly": bool(intent.get("reduce_only", False)),
        "postOnly": bool(intent.get("post_only", False)),
        "timeInForce": str(intent.get("time_in_force", "GTC")).upper(),
        "clientOrderId": str(intent.get("client_order_id", "")),
    }
    stop_px = float(intent.get("stop_price", 0.0))
    if stop_px > 0.0:
        params["stopPrice"] = stop_px
    max_slip = float(intent.get("max_slippage_bps", 0.0))
    if max_slip > 0.0:
        params["slippageBps"] = max_slip
    return {
        "symbol": ccxt_symbol(str(intent["symbol"])),
        "type": order_type,
        "side": str(intent["side"]).lower(),
        "amount": float(intent["qty"]),
        "price": price,
        "params": params,
    }


class MockCcxtClient:
    """Minimal stand-in for a ccxt.Exchange instance."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def create_order(
        self,
        symbol: str,
        order_type: str,
        side: str,
        amount: float,
        price: float | None = None,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        oid = f"ccxt_{len(self.calls) + 1:04d}"
        rec = {
            "id": oid,
            "symbol": symbol,
            "type": order_type,
            "side": side,
            "amount": amount,
            "price": price,
            "params": dict(params or {}),
            "status": "closed",
        }
        self.calls.append(rec)
        return rec

    def fetch_order(self, order_id: str) -> dict[str, Any]:
        return {"id": order_id, "status": "closed"}


class CcxtRouter(ExecutionRouter):
    """Thin ExecutionRouter wrapping any CCXT-compatible exchange client."""

    def __init__(self, exchange: Any, account: dict[str, Any]) -> None:
        self._exchange = exchange
        self._account = account

    def fetch_account_state(self) -> dict[str, Any]:
        return self._account

    def submit_order(self, intent: dict[str, Any]) -> str:
        payload = build_ccxt_order_payload(intent)
        order = self._exchange.create_order(
            payload["symbol"],
            payload["type"],
            payload["side"],
            payload["amount"],
            payload["price"],
            payload["params"],
        )
        print(
            f"  [CCXT P{intent.get('phase', 3)}] {order['id']} "
            f"{payload['side'].upper()} {payload['amount']} {payload['symbol']} "
            f"type={payload['type']} price={payload['price']} "
            f"params={json.dumps(payload['params'], sort_keys=True)}"
        )
        return str(order["id"])

    def wait_for_fills(self, order_ids: list[str]) -> None:
        for oid in order_ids:
            self._exchange.fetch_order(oid)
        if order_ids:
            print(f"  [CCXT wait] confirmed {len(order_ids)} order(s) closed")


def main() -> int:
    parser = argparse.ArgumentParser(description="CCXT reference ExecutionRouter (mock dry-run)")
    parser.add_argument("--dry-run", action="store_true", help="Run against mocked CCXT client (default)")
    parser.add_argument("--kill-switch", action="store_true", help="Force emergency reduce_only flatten")
    args = parser.parse_args()

    spec = json.loads((ROOT / "examples" / "presets" / "crypto_binary_trend_rotation.json").read_text("utf-8"))
    bars = load_jsonl(ROOT / "examples" / "data" / "crypto_spot_real.jsonl")
    account = json.loads((ROOT / "examples" / "data" / "account_sample.json").read_text("utf-8"))
    if args.kill_switch:
        spec.setdefault("risk", {})["kill_switch"] = True

    client = MockCcxtClient()
    router = CcxtRouter(client, account)
    with VagusClient() as vagus:
        plan = vagus.plan_rebalance(spec, bars, router.fetch_account_state())

    print(
        f"CCXT dry-run: strategy={plan['strategy_id']} halted={plan['halted']} "
        f"kill_switch={plan.get('kill_switch', False)} intents={len(plan['intents'])}"
    )
    res = execute_plan(router, plan)
    print(f"[OK] dispatched phase1={len(res['phase1'])} phase3={len(res['phase3'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
