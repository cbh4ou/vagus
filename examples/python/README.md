# Python C-ABI Bridge & Router Examples (`0.3.0`)

Zero-dependency Python 3 bindings (`VagusClient`, `ctypes`) wrapping all **24 C-ABI exports** in `dist/libvagus.so` (`vagus.h`, ABI v2), plus the `VGBN v1` packer and an `ExecutionRouter` template.

| File | Purpose |
| --- | --- |
| `vagus.py` | Full 24-export `VagusClient` (incl. `eval_expr`, `run_signals`, `run_orders`, `resample`, `analytics`, `eval_weights`, `lob_replay`, `mcpt_curves`, `wfo`, `split_eval`, `audit`, `cscv_pbo`, `permute_bars`, `external_series` support) + `pack_vgbn()`. |
| `demo_executor.py` | JSON vs `VGBN v1` parity check, normal + `--kill-switch` `ExecutionPlan`, and SVG smoke test. |
| `router_template.py` | Vendor-neutral `ExecutionRouter` ABC + `execute_plan()` sequencer + `DryRunRouter` demo. |
| `pyproject.toml` | Zero-dep package metadata (`pip install ./examples/python`, optional `[numpy]`). |

## Run

```sh
python3 examples/python/demo_executor.py --permutations 10
python3 examples/python/router_template.py
```

Build `dist/libvagus.so` first if missing ([`README.md`](../../README.md#common-workflows)). See [`docs/routers.md`](../../docs/routers.md) for the `TradeIntent` contract.
