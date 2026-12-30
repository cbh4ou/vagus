#!/usr/bin/env python3
"""Reference IBKR TWS / `ib_insync` ExecutionRouter adapter for Vagus.

Maps canonical Vagus TradeIntent dicts into IBKR `Contract` + `Order` spec
dicts (`action`, `totalQuantity`, `orderType`, `tif`, `orderRef`, `outsideRth`,
`transmit`) while preserving Phase 1 before Phase 3 and halt safety checks.

Zero hard dependencies: uses a mocked IB client in `--dry-run` mode and never
connects to TWS/Gateway.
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

_IBKR_ORDER_TYPE = {
    "market": "MKT",
    "limit": "LMT",
    "stop": "STP",
    "stop_limit": "STP LMT",
}

_IBKR_TIF = {
    "GTC": "GTC",
    "IOC": "IOC",
    "FOK": "FOK",
    "DAY": "DAY",
    "GTD": "GTD",
}


def build_ibkr_contract_and_order(
    intent: dict[str, Any],
    currency: str = "USD",
    exchange: str = "SMART",
    outside_rth: bool = False,
    transmit: bool = True,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Translate one canonical TradeIntent into IBKR (Contract, Order) specs."""
    order_type = str(intent.get("order_type", "market")).lower()
    ib_type = _IBKR_ORDER_TYPE.get(order_type, "MKT")
    tif = _IBKR_TIF.get(str(intent.get("time_in_force", "DAY")).upper(), "DAY")
    contract = {
        "secType": "STK",
        "symbol": str(intent["symbol"]),
        "exchange": exchange,
        "currency": currency,
    }
    order: dict[str, Any] = {
        "action": "BUY" if str(intent["side"]).lower() == "buy" else "SELL",
        "totalQuantity": float(intent["qty"]),
        "orderType": ib_type,
        "tif": tif,
        "orderRef": str(intent.get("client_order_id", "")),
        "outsideRth": bool(outside_rth),
        "transmit": bool(transmit),
    }
    if ib_type in ("LMT", "STP LMT"):
        order["lmtPrice"] = float(intent.get("limit_price", 0.0))
    if ib_type in ("STP", "STP LMT"):
        order["auxPrice"] = float(intent.get("stop_price", 0.0))
    if str(intent.get("exec_algo", "")).upper() == "TWAP":
        order["algoStrategy"] = "Twap"
    return contract, order


class MockIbClient:
    """Minimal stand-in for an `ib_insync.IB` connection."""

    def __init__(self) -> None:
        self.trades: list[dict[str, Any]] = []

    def placeOrder(self, contract: dict[str, Any], order: dict[str, Any]) -> dict[str, Any]:
        oid = f"ib_{len(self.trades) + 1:04d}"
        rec = {"orderId": oid, "contract": contract, "order": order, "status": "Filled"}
        self.trades.append(rec)
        return rec

    def sleep(self, secs: float) -> None:
        _ = secs


class IbkrRouter(ExecutionRouter):
    """Thin ExecutionRouter wrapping any IBKR / `ib_insync`-like client."""

    def __init__(self, ib: Any, account: dict[str, Any], outside_rth: bool = False) -> None:
        self._ib = ib
        self._account = account
        self._outside_rth = outside_rth

    def fetch_account_state(self) -> dict[str, Any]:
        return self._account

    def submit_order(self, intent: dict[str, Any]) -> str:
        contract, order = build_ibkr_contract_and_order(intent, outside_rth=self._outside_rth)
        trade = self._ib.placeOrder(contract, order)
        print(
            f"  [IBKR P{intent.get('phase', 3)}] {trade['orderId']} "
            f"{order['action']:4s} {order['totalQuantity']} {contract['symbol']} "
            f"type={order['orderType']} tif={order['tif']} "
            f"outsideRth={order['outsideRth']} transmit={order['transmit']} "
            f"orderRef={order['orderRef']}"
        )
        return str(trade["orderId"])

    def wait_for_fills(self, order_ids: list[str]) -> None:
        if order_ids:
            self._ib.sleep(0.0)
            print(f"  [IBKR wait] confirmed {len(order_ids)} order(s) filled")


def main() -> int:
    parser = argparse.ArgumentParser(description="IBKR reference ExecutionRouter (mock dry-run)")
    parser.add_argument("--dry-run", action="store_true", help="Run against mocked IB client (default)")
    parser.add_argument("--kill-switch", action="store_true", help="Force emergency reduce_only flatten")
    args = parser.parse_args()

    spec = json.loads((ROOT / "examples" / "presets" / "tradfi_dual_momentum.json").read_text("utf-8"))
    bars = load_jsonl(ROOT / "examples" / "data" / "tradfi_etfs_real.jsonl")
    if args.kill_switch:
        spec.setdefault("risk", {})["kill_switch"] = True
        account = {
            "as_of_ts_ns": 0,
            "cash": 25000.0,
            "equity": 100000.0,
            "peak_equity": 100000.0,
            "drawdown_frac": 0.0,
            "realized_pnl": 0.0,
            "unrealized_pnl": 0.0,
            "fees_paid": 0.0,
            "funding_paid": 0.0,
            "halted": False,
            "positions": [
                {
                    "symbol": "SPY",
                    "sleeve_id": "risk_on",
                    "qty": 50.0,
                    "avg_entry_price": 700.0,
                    "mark_price": 735.55,
                    "notional": 36777.5,
                    "unrealized_pnl": 1777.5,
                },
                {
                    "symbol": "GLD",
                    "sleeve_id": "defensive",
                    "qty": 115.0,
                    "avg_entry_price": 310.0,
                    "mark_price": 324.52,
                    "notional": 37319.8,
                    "unrealized_pnl": 1669.8,
                },
            ],
        }
    else:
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

    ib = MockIbClient()
    router = IbkrRouter(ib, account)
    with VagusClient() as vagus:
        plan = vagus.plan_rebalance(spec, bars, router.fetch_account_state())

    print(
        f"IBKR dry-run: strategy={plan['strategy_id']} halted={plan['halted']} "
        f"kill_switch={plan.get('kill_switch', False)} intents={len(plan['intents'])}"
    )
    res = execute_plan(router, plan)
    print(f"[OK] dispatched phase1={len(res['phase1'])} phase3={len(res['phase3'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
