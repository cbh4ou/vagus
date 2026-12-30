# Execution Routers

Vagus separates **decision & safety planning** (`caps: []`) from **live order submission**:

```text
Brain (StrategySpec / signals / expressions)
  -> Vagal Brake (vagus_risk.plan_rebalance, caps: []) -> ExecutionPlan JSON
  -> Execution Router (your adapter, 50-150 LOC) -> Target Venue / OMS / Broker / DEX
```

You own custody, API keys, and venue connectivity inside a thin **Execution Router**. For every `TradeIntent` field, type, and default, see [`docs/schemas.md`](schemas.md#6-executionplan--tradeintent).

## Three Mandatory Router Invariants

1. **Execute Phase 1 strictly before Phase 3.** Submit all `phase == 1` (`reduce_only`) intents first and await terminal fill/cancel status before submitting any `phase == 3` intent. When `plan.halted` or `plan.kill_switch` is `true`, reject any non-`reduce_only` intent.
2. **Enforce idempotency via `client_order_id`.** Persist or forward `client_order_id` (`vg_<hex16>`) so retries after timeouts never double-fill.
3. **Honor risk & slippage guards.** Enforce `max_slippage_bps`, `post_only`, `time_in_force`, and `reduce_only`. Never silently drop safety flags; reject explicitly if a venue lacks support (e.g., `exec_algo`).

When `kill_switch`, `max_drawdown_halt_frac`, or `daily_loss_limit_frac` triggers, Vagus overrides Phase 1 flattens to `order_type: "market"`, `time_in_force: "IOC"`, `post_only: false`, `exec_algo: ""`, `reduce_only: true`.

## Mapping `TradeIntent` by Venue Type

| Target Type | Translation Notes |
| --- | --- |
| **Event-driven OMS / EMS** | Map `symbol`, `side`, `qty`, `order_type`, `time_in_force`, `limit_price`, `stop_price`, `post_only`, `reduce_only`, `client_order_id` into your OMS order factory; feed bars/book events into `libvagus.so` via C11 FFI. |
| **CEX REST / WebSocket API** | Forward `side`, `order_type`, `qty`, `limit_price`, `time_in_force`, `post_only`, `reduce_only`, `position_side`, and `client_order_id`; keep signing keys and rate limits inside the router. |
| **Equity / ETF Broker** | Treat `reduce_only` as sell-to-close / buy-to-cover, map `time_in_force` (`DAY`/`GTC`/`IOC`), and ignore perp margin flags with `risk_preset_spot_long_only()`. |
| **DEX Aggregator / Swap** | Treat a swap as a 1-pair rebalance (`0 -> 1` or `1 -> 0`); map `max_slippage_bps` to quote slippage tolerance and `qty` to token base units; keep wallet signing, gas, and MEV guards inside the router. |

## Reference Template

See [`examples/python/router_template.py`](../examples/python/router_template.py) for a zero-dependency Python 3 `ExecutionRouter` ABC, `execute_plan()` sequencer, and `DryRunRouter` dry run against `dist/libvagus.so`.
