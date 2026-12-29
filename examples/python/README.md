# Python C-ABI Bridge & Router Examples

Zero-dependency Python 3 bindings for `dist/libvagus.so` (`vagus.h`), including the `VGBN v1` binary columnar packer and a vendor-neutral Execution Router template.

| File | Purpose |
| --- | --- |
| `vagus.py` | `VagusClient` (`ctypes` wrapper around `libvagus.so`) + pure-stdlib `pack_vgbn()` encoder and `permute_bars()`. |
| `demo_executor.py` | Benchmarks JSON vs `VGBN v1` parity, prints a normal + `--kill-switch` phased `ExecutionPlan`, and verifies SVG output. |
| `router_template.py` | Minimal `ExecutionRouter` ABC + `execute_plan()` sequencer (Phase 1 before Phase 3, `client_order_id` dedup, halt guard) + `DryRunRouter` demo. |
| `pyproject.toml` | Zero-dep package metadata (`pip install ./examples/python`, optional `[numpy]`). |

## Run

```sh
# 1. Build native C-ABI library first
blood build vagus_abi --emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so

# 2. Run JSON-vs-VGBN parity & kill-switch demo
python3 examples/python/demo_executor.py --permutations 10

# 3. Run vendor-neutral ExecutionRouter dry-run demo
python3 examples/python/router_template.py
```

See [`docs/routers.md`](../../docs/routers.md) for the canonical `TradeIntent` contract.
