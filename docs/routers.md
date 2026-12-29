# Execution Routers

Vagus separates **decision & safety planning** from **live order submission**:

```text
  Brain (StrategySpec / signals / expressions)
        │
        ▼
  Vagal Brake (vagus_risk.plan_rebalance, caps: [])
        │   emits canonical ExecutionPlan JSON
        ▼
  Execution Router (your thin adapter, 50–150 LOC)
        │   maps TradeIntent -> venue / OMS / broker / DEX payload
        ▼
  Target Venue (event-driven OMS, CEX REST/WS, equity broker, DEX router)
```

Because Vagus's core packages compile with `caps: []`, Vagus never holds API keys, opens sockets, signs transactions, or submits live orders. You own custody and venue connectivity inside a small **Execution Router** tailored to your API shape.

## Canonical `TradeIntent` Fields

Every item in `ExecutionPlan.intents` is venue-neutral and maps cleanly onto FIX/OMS order models:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `symbol` | `str` | — | Instrument identifier (e.g. `BTC-USD`, `SPY`). |
| `venue` | `str` | — | Target venue tag from `VenueRules`. |
| `side` | `str` | — | `"buy"` or `"sell"`. |
| `phase` | `u64` | `3` | Execution stage: `1` (`reduce_only` closes/trims/spot sells) strictly precedes `3` (opens/resizes). |
| `order_type` | `str` | `"market"` | `"market"`, `"limit"`, `"stop"`, etc. (`kill_switch` / halt overrides to `"market"`). |
| `qty` | `f64` | — | Base-unit quantity floored to venue `lot_step` / `lot_size`. |
| `limit_price` | `f64` | `0.0` | Limit price (tick-rounded when `order_type == "limit"`; `0.0` for market). |
| `stop_price` | `f64` | `0.0` | Trigger price for stop / stop-limit intents (`0.0` if unused). |
| `time_in_force` | `str` | `"GTC"` | `"GTC"`, `"IOC"`, `"FOK"`, `"DAY"`, `"GTD"`, etc. (forced to `"IOC"` on emergency halts). |
| `post_only` | `bool` | `false` | Maker-only flag (forced to `false` on emergency halts). |
| `reduce_only` | `bool` | `false` | Must only reduce existing exposure; `true` for all Phase 1 and halt/kill-switch intents. |
| `contingency` | `str` | `""` | Optional order relation (`"OCO"`, `"OTO"`, or `""`). |
| `contingency_group` | `str` | `""` | Optional link ID pairing contingent legs. |
| `max_slippage_bps` | `f64` | `0.0` | Slippage guard in basis points (`0.0` = router default / unset). Useful for market orders and on-chain swaps. |
| `exec_algo` | `str` | `""` | Optional slicing hint (`"TWAP"`, `"VWAP"`, `"ICEBERG"`, or `""`). Cleared on emergency halts. |
| `position_side` | `str` | `"BOTH"` | `"BOTH"` (one-way netting), `"LONG"`, or `"SHORT"` (hedge mode). |
| `client_order_id` | `str` | `""` | Deterministic idempotency key (`vg_<hex16>`). |
| `estimated_notional` | `f64` | — | Approximate notional in quote currency at reference price. |
| `target_weight_frac` | `f64` | — | Post-intent target weight fraction of equity. |
| `current_weight_frac` | `f64` | — | Pre-intent weight fraction of equity. |
| `reason` | `str` | — | Human/audit tag (e.g. `kill_switch_flatten`, `daily_loss_limit_halt`, `phase1_close_reduce_only`, `phase3_open`). |

Venue defaults (`default_order_type`, `default_time_in_force`, `default_post_only`, `default_max_slippage_bps`, `default_exec_algo`) live on `VenueRules` and flow automatically into normal rebalance intents. When `kill_switch`, `max_drawdown_halt_frac`, or `daily_loss_limit_frac` triggers, Vagus overrides Phase 1 flattens to urgent `order_type: "market"`, `time_in_force: "IOC"`, `post_only: false`, `exec_algo: ""`, `reduce_only: true`.

## Three Mandatory Router Invariants

1. **Execute Phase 1 strictly before Phase 3.** Submit all `phase == 1` intents first and wait for terminal fill/cancel status (so collateral is actually freed and risk is reduced) before submitting any `phase == 3` intent. If `plan.halted` or `plan.kill_switch` is `true`, reject any unexpected non-`reduce_only` intent.
2. **Enforce idempotency using `client_order_id`.** Persist or pass `client_order_id` straight to the venue/OMS so retries after timeouts never double-fill.
3. **Respect risk & slippage guards.** Honor `max_slippage_bps` (for example as a marketable limit band or DEX `slippageBps`), `post_only`, `time_in_force`, and `reduce_only`. If your venue does not support a hint such as `exec_algo`, either implement it locally or reject explicitly rather than silently dropping safety flags (`reduce_only`, `max_slippage_bps`).

## Mapping `TradeIntent` to Different Venue Shapes

| Target Type | How the Router Translates `TradeIntent` |
| --- | --- |
| **Event-driven OMS / EMS** | Map `symbol`, `side`, `qty`, `order_type`, `time_in_force`, `limit_price`, `stop_price`, `post_only`, `reduce_only`, `client_order_id` into the OMS order factory. Feed bars/book events into `libvagus.so` via C11 FFI (zero rewrite between research and live). |
| **CEX REST / WebSocket API** | Convert `side`, `order_type`, `qty`, `limit_price`, `time_in_force`, `post_only`, `reduce_only`, `position_side`, and `client_order_id` into the exchange's order endpoint payload; keep signing keys and rate limiting inside the router. |
| **Traditional Equity / ETF Broker** | Enforce `reduce_only` as sell-to-close / buy-to-cover checks, translate `time_in_force` (`DAY`/`GTC`/`IOC`), and ignore perp-specific margin flags when using `risk_preset_spot_long_only()`. |
| **On-Chain Swap / DEX Aggregator** | Treat a single swap as a 1-pair rebalance (`0 -> 1` or `1 -> 0`) or discrete signal intent. Map `max_slippage_bps` to quote slippage tolerance, `qty` to token base units, and handle wallet signing, gas, and MEV protection inside the router. |

## Reference Template

See [`examples/python/router_template.py`](../examples/python/router_template.py) for a zero-dependency Python 3 `ExecutionRouter` abstract base class, `execute_plan()` sequencer, and `DryRunRouter` smoke test against `dist/libvagus.so`.
