#!/usr/bin/env python3
"""Reproducible benchmark harness for Vagus (CLI, C-ABI JSON/VGBN, Wasm32).

Optionally auto-detects `numba`, `vectorbt`, and `talib` if installed in the
current Python environment (skips cleanly if absent).

Usage:
    python3 benchmarks/run_benchmarks.py --quick
    python3 benchmarks/run_benchmarks.py --permutations 500 --runs 5 --json bench.json
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "examples" / "python"))

from vagus import VagusClient, pack_vgbn  # noqa: E402


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def _median(vals: list[float]) -> float:
    s = sorted(vals)
    n = len(s)
    if n == 0:
        return 0.0
    mid = n // 2
    return s[mid] if n % 2 == 1 else 0.5 * (s[mid - 1] + s[mid])


def bench_cli(
    cli_path: Path,
    preset_path: Path,
    data_path: Path,
    permutations: int,
    runs: int,
    workers: int,
) -> dict[str, Any]:
    cmd = [
        str(cli_path), "bench", str(preset_path),
        "--data", str(data_path),
        "--permutations", str(permutations),
        "--runs", str(runs),
        "--workers", str(workers),
    ]
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, check=True, capture_output=True, text=True)
    wall_ms = (time.perf_counter() - t0) * 1000.0
    data = json.loads(proc.stdout.strip().splitlines()[-1])
    mcpt_ms = float(data.get("mcpt_ms", data.get(f"mcpt_{permutations}_ms", 0.0)))
    return {
        "surface": f"CLI bench ({workers}w)",
        "cold_wall_ms": round(wall_ms, 2),
        "single_ms": round(float(data.get("single_backtest_ms", data.get("full_ms", 0.0))), 3),
        "score_only_ms": round(float(data.get("single_score_only_ms", data.get("score_only_ms", 0.0))), 3),
        "mcpt_ms": round(mcpt_ms, 2),
        "perms_per_s": round(float(data.get("perms_per_sec", data.get("perms_per_s", 0.0))), 1),
        "final_equity": round(float(data.get("final_equity", 0.0)), 2),
        "raw": data,
    }


def bench_python_cabi(
    lib_path: Path,
    spec: dict[str, Any],
    bars: list[dict[str, Any]],
    runs: int,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    vgbn = pack_vgbn(bars)
    with VagusClient(lib_path=lib_path) as client:
        ver = client.version()
        # Warm up both paths.
        r_json = client.run_backtest(spec, bars)
        r_bin = client.run_backtest_bin(spec, vgbn)
        eq_j = float(r_json["backtest"]["final_equity"])
        eq_b = float(r_bin["backtest"]["final_equity"])
        diff = abs(eq_j - eq_b)

        t_json: list[float] = []
        t_bin: list[float] = []
        for _ in range(runs):
            t0 = time.perf_counter()
            client.run_backtest(spec, bars)
            t_json.append((time.perf_counter() - t0) * 1000.0)
        for _ in range(runs):
            t0 = time.perf_counter()
            client.run_backtest_bin(spec, vgbn)
            t_bin.append((time.perf_counter() - t0) * 1000.0)

        rows.append({
            "surface": "Python C-ABI (JSON)",
            "single_ms": round(_median(t_json), 3),
            "final_equity": round(eq_j, 2),
            "version": ver,
        })
        rows.append({
            "surface": "Python C-ABI (VGBN v1)",
            "single_ms": round(_median(t_bin), 3),
            "final_equity": round(eq_b, 2),
            "parity_diff_usd": round(diff, 8),
            "vgbn_bytes": len(vgbn),
            "version": ver,
        })
    return rows


def bench_wasm_node(
    wasm_path: Path,
    spec: dict[str, Any],
    vgbn_bytes: bytes,
    runs: int,
) -> dict[str, Any] | None:
    if shutil.which("node") is None or not wasm_path.exists():
        return None
    with tempfile.TemporaryDirectory() as td:
        req_p = Path(td) / "req.json"
        bin_p = Path(td) / "data.vgbn"
        req_p.write_text(json.dumps({"strategy": spec}), encoding="utf-8")
        bin_p.write_bytes(vgbn_bytes)
        js = f"""
import fs from "node:fs";
const wasmBytes = fs.readFileSync({json.dumps(str(wasm_path))});
const reqBytes = fs.readFileSync({json.dumps(str(req_p))});
const binBytes = fs.readFileSync({json.dumps(str(bin_p))});
const {{ instance }} = await WebAssembly.instantiate(wasmBytes, {{ env: {{}} }});
const e = instance.exports;
function runOnce() {{
  const reqPtr = e.blood_alloc(reqBytes.length, 16) >>> 0;
  const binPtr = e.blood_alloc(binBytes.length, 16) >>> 0;
  let outCap = 524288;
  let outPtr = e.blood_alloc(outCap, 16) >>> 0;
  try {{
    new Uint8Array(e.memory.buffer, reqPtr, reqBytes.length).set(reqBytes);
    new Uint8Array(e.memory.buffer, binPtr, binBytes.length).set(binBytes);
    let need = Number(e.vagus_run_bin(reqPtr, reqBytes.length, binPtr, binBytes.length, outPtr, outCap));
    if (need > outCap) {{
      e.blood_free(outPtr, outCap);
      outCap = need;
      outPtr = e.blood_alloc(outCap, 16) >>> 0;
      need = Number(e.vagus_run_bin(reqPtr, reqBytes.length, binPtr, binBytes.length, outPtr, outCap));
    }}
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, outPtr, need));
  }} finally {{
    e.blood_free(outPtr, outCap);
    e.blood_free(binPtr, binBytes.length);
    e.blood_free(reqPtr, reqBytes.length);
  }}
}}
const warm = JSON.parse(runOnce());
const times = [];
for (let i = 0; i < {runs}; i++) {{
  const t0 = performance.now();
  runOnce();
  times.push(performance.now() - t0);
}}
times.sort((a, b) => a - b);
const mid = times.length >> 1;
const med = times.length % 2 ? times[mid] : 0.5 * (times[mid - 1] + times[mid]);
console.log(JSON.stringify({{
  surface: "Node.js Wasm32 (VGBN v1)",
  single_ms: Number(med.toFixed(3)),
  final_equity: Number(warm.backtest.final_equity.toFixed(2)),
  wasm_bytes: wasmBytes.byteLength,
  abi: e.vagus_abi_version(),
}}));
"""
        proc = subprocess.run(["node", "--input-type=module", "-e", js], check=True, capture_output=True, text=True)
        return json.loads(proc.stdout.strip().splitlines()[-1])


def bench_optional_python_libs(bars: list[dict[str, Any]], runs: int) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if importlib.util.find_spec("numpy") is None:
        return rows
    import numpy as np

    closes = np.array([b["close"] for b in bars[0]["bars"]], dtype=np.float64)
    if importlib.util.find_spec("numba") is not None:
        import numba

        @numba.njit
        def _sma20(arr: Any) -> Any:
            n = arr.shape[0]
            out = np.full(n, np.nan)
            s = 0.0
            for i in range(n):
                s += arr[i]
                if i >= 20:
                    s -= arr[i - 20]
                if i >= 19:
                    out[i] = s / 20.0
            return out

        _sma20(closes)  # compile
        ts = []
        for _ in range(runs):
            t0 = time.perf_counter()
            _sma20(closes)
            ts.append((time.perf_counter() - t0) * 1000.0)
        rows.append({"surface": "numba @njit SMA(20) [1 sym]", "single_ms": round(_median(ts), 4), "note": "optional"})
    if importlib.util.find_spec("talib") is not None:
        import talib

        talib.SMA(closes, timeperiod=20)
        ts = []
        for _ in range(runs):
            t0 = time.perf_counter()
            talib.SMA(closes, timeperiod=20)
            ts.append((time.perf_counter() - t0) * 1000.0)
        rows.append({"surface": "TA-Lib SMA(20) [1 sym]", "single_ms": round(_median(ts), 4), "note": "optional"})
    if importlib.util.find_spec("vectorbt") is not None:
        import vectorbt as vbt

        vbt.MA.run(closes, window=20)
        ts = []
        for _ in range(runs):
            t0 = time.perf_counter()
            vbt.MA.run(closes, window=20)
            ts.append((time.perf_counter() - t0) * 1000.0)
        rows.append({"surface": "vectorbt MA.run(20) [1 sym]", "single_ms": round(_median(ts), 4), "note": "optional"})
    return rows


def format_markdown(results: dict[str, Any]) -> str:
    lines = [
        f"### Vagus Benchmark Summary (`{results['preset']}`, `{results['bars']}×{results['symbols']}`, perms={results['permutations']}, runs={results['runs']})",
        "",
        "| Surface | Single (ms) | Score-only (ms) | MCPT (ms) | Perms/s | Final Equity | Notes |",
        "| --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for r in results["rows"]:
        eq = f"${r['final_equity']:,.2f}" if "final_equity" in r else "—"
        note = r.get("note", "")
        if "parity_diff_usd" in r:
            note = f"Δ=${r['parity_diff_usd']:.6f}"
        elif "wasm_bytes" in r:
            note = f"{r['wasm_bytes']:,} B"
        lines.append(
            f"| {r['surface']} | {r.get('single_ms', '—')} | {r.get('score_only_ms', '—')} | "
            f"{r.get('mcpt_ms', '—')} | {r.get('perms_per_s', '—')} | {eq} | {note} |"
        )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Reproducible Vagus benchmark harness")
    parser.add_argument("--preset", default=str(ROOT / "examples" / "presets" / "crypto_binary_trend_rotation.json"))
    parser.add_argument("--data", default=str(ROOT / "examples" / "data" / "crypto_spot_real.jsonl"))
    parser.add_argument("--permutations", type=int, default=500)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--quick", action="store_true", help="Fast smoke run (50 perms, 2 runs)")
    parser.add_argument("--json", dest="json_out", default="", help="Optional path to write JSON report")
    args = parser.parse_args()

    perms = 50 if args.quick else args.permutations
    runs = 2 if args.quick else args.runs
    preset_path = Path(args.preset)
    data_path = Path(args.data)
    spec = json.loads(preset_path.read_text("utf-8"))
    bars = _load_jsonl(data_path)
    n_bars = max(len(s["bars"]) for s in bars) if bars else 0

    rows: list[dict[str, Any]] = []
    cli_path = ROOT / "dist" / "vagus"
    lib_path = ROOT / "dist" / "libvagus.so"
    wasm_path = ROOT / "dist" / "vagus.wasm"

    if cli_path.exists():
        rows.append(bench_cli(cli_path, preset_path, data_path, perms, runs, workers=1))
        rows.append(bench_cli(cli_path, preset_path, data_path, perms, runs, workers=4))
    else:
        print("skip CLI: dist/vagus not found", file=sys.stderr)

    if lib_path.exists():
        rows.extend(bench_python_cabi(lib_path, spec, bars, runs))
    else:
        print("skip Python C-ABI: dist/libvagus.so not found", file=sys.stderr)

    wasm_row = bench_wasm_node(wasm_path, spec, pack_vgbn(bars), runs)
    if wasm_row is not None:
        rows.append(wasm_row)
    else:
        print("skip Node Wasm32: node or dist/vagus.wasm not found", file=sys.stderr)

    rows.extend(bench_optional_python_libs(bars, runs))

    report = {
        "preset": preset_path.stem,
        "dataset": data_path.name,
        "symbols": len(bars),
        "bars": n_bars,
        "permutations": perms,
        "runs": runs,
        "host": {
            "platform": platform.platform(),
            "machine": platform.machine(),
            "cpus": os.cpu_count(),
            "python": platform.python_version(),
        },
        "rows": rows,
    }
    print(format_markdown(report))
    if args.json_out:
        out_p = Path(args.json_out)
        out_p.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"\nSaved JSON report to {out_p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
