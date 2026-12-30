# Reference Execution Routers

Zero-hard-dependency reference adapters implementing [`ExecutionRouter`](../python/router_template.py) to translate Vagus's canonical `ExecutionPlan` / `TradeIntent` JSON ([`docs/routers.md`](../../docs/routers.md)) into venue-specific order payloads outside the pure `caps: []` core.

| Adapter | Target Venue Shape | Key Mappings |
| --- | --- | --- |
| [`ccxt_router.py`](ccxt_router.py) | CCXT REST/WS (`exchange.create_order`) | `symbol`, `type`, `side`, `amount`, `price`, `params.{reduceOnly,postOnly,timeInForce,clientOrderId}` |
| [`nautilus_router.py`](nautilus_router.py) | NautilusTrader `OrderFactory` | `Market`/`Limit`/`Stop`/`TWAP` specs, `reduce_only`, `exec_algorithm_id`, `contingency_type`, `client_order_id` |
| [`ibkr_router.py`](ibkr_router.py) | IBKR TWS / `ib_insync` | `Contract` (`Stock`/`ETF`) + `Order` (`action`, `totalQuantity`, `orderType`, `tif`, `orderRef`, `outsideRth`, `transmit`) |

## Dry-Run Locally

Requires `dist/libvagus.so` (`blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so`). No API keys, exchange SDKs, or network calls are required.

```sh
python3 examples/routers/ccxt_router.py --dry-run
python3 examples/routers/nautilus_router.py --dry-run
python3 examples/routers/ibkr_router.py --dry-run
```

Pass `--kill-switch` to verify Phase 1 `reduce_only` market `IOC` emergency flatten payloads across each adapter.
