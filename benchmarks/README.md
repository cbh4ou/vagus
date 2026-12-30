# Vagus Benchmark Harness

Reproducible benchmark suite comparing Vagus across all execution surfaces on real public historical data (`crypto_spot_real.jsonl`, `2,182 × 10` daily Coinbase bars):

- **Native CLI (`dist/vagus bench`):** `1` worker vs `4` workers (`std.tasks.PoolTasks`).
- **Python C-ABI (`dist/libvagus.so`):** `vagus_run_json` vs zero-copy `vagus_run_bin` (`VGBN v1`).
- **Freestanding Wasm32 (`dist/vagus.wasm`):** Node.js V8 `vagus_run_bin` (`VGBN v1`).
- **Optional external baselines:** Automatically detects and runs minimal `numba`, `vectorbt`, and `talib` comparisons if installed in the active Python environment (gracefully skipped otherwise).

## Run

Build the artifacts first (`blood build vagus_cli.main -o dist/vagus`, `libvagus.so`, `vagus.wasm`), then:

```sh
python3 benchmarks/run_benchmarks.py --quick          # fast smoke run (50 perms, 2 runs)
python3 benchmarks/run_benchmarks.py                  # full run (500 perms, 5 runs)
python3 benchmarks/run_benchmarks.py --json out.json  # save machine-readable results
```

Prints both a formatted Markdown summary table and optional JSON output containing host metadata, per-surface latencies, throughput (`perms/s`), and parity checks.
