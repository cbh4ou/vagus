"""Zero-dependency Python ctypes bridge for Vagus v0.6.0 (dist/libvagus.so).

Follows the generated C11 ABI in dist/vagus.h and docs/binary_abi.md (VGBN v1):
  - Registers foreign threads via blood_thread_enter() / blood_thread_leave().
  - Uses caller-owned byte buffers with the two-call sizing protocol.
  - Exposes all 27 C-ABI exports (JSON + VGBN binary columnar) plus CSV parsing.
"""

from __future__ import annotations

import ctypes
import json
import math
import struct
from pathlib import Path
from typing import Any

VGBN_MAGIC = b"VGBN"
VGBN_VERSION = 1

_DEFAULT_LIB_CANDIDATES = (
    Path(__file__).resolve().parents[2] / "dist" / "libvagus.so",
    Path(__file__).resolve().parents[2] / "dist" / "libvagus.dylib",
    Path.cwd() / "dist" / "libvagus.so",
)

# All 24 `(in_ptr, in_len, out_ptr, out_len) -> u64` exports.
_BYTE_EXPORTS = (
    "vagus_validate_json",
    "vagus_run_json",
    "vagus_plan_json",
    "vagus_dashboard_svg_json",
    "vagus_tearsheet_md_json",
    "vagus_parse_csv_json",
    "vagus_csv_to_bin",
    "vagus_sweep_json",
    "vagus_eval_expr_json",
    "vagus_run_signals_json",
    "vagus_run_orders_json",
    "vagus_resample_json",
    "vagus_analytics_json",
    "vagus_eval_weights_json",
    "vagus_lob_replay_json",
    "vagus_mcpt_curves_json",
    "vagus_wfo_json",
    "vagus_split_eval_json",
    "vagus_permute_bars_json",
    "vagus_cscv_pbo_json",
    "vagus_audit_json",
    "vagus_options_json",
    "vagus_optimize_weights_json",
    "vagus_run_portfolio_signals_json",
)


class VagusAbiError(RuntimeError):
    """Raised when a Vagus C-ABI call traps or returns invalid output."""


def pack_vgbn(
    series_list: list[dict[str, Any]],
    ext_series: list[dict[str, Any]] | None = None,
) -> bytes:
    """Pack BarSeries[] (+ optional ExternalSeries[]) into exact VGBN v1 bytes.

    Matches docs/binary_abi.md byte-for-byte with an 8-byte aligned numeric
    data section so C/Wasm/NumPy can read arrays without reparsing JSON.
    """
    ext_list = ext_series or []
    ts_set: set[int] = set()
    for s in series_list:
        for b in s.get("bars", []):
            ts_set.add(int(b["close_ts_ns"]))
    timestamps = sorted(ts_set)
    ts_index = {ts: i for i, ts in enumerate(timestamps)}

    n_syms = len(series_list)
    n_bars = len(timestamps)
    n_ext = len(ext_list)

    meta = bytearray()
    for s in series_list:
        sb = s["symbol"].encode("utf-8")
        meta += struct.pack("<H", len(sb)) + sb
    for ex in ext_list:
        eb = ex["name"].encode("utf-8")
        meta += struct.pack("<H", len(eb)) + eb

    header_len = 28
    pad_len = (8 - ((header_len + len(meta)) % 8)) % 8
    header = struct.pack("<4sIIIIII", VGBN_MAGIC, VGBN_VERSION, 0, n_syms, n_bars, n_ext, 0)

    total_cells = n_syms * n_bars
    opens = [0.0] * total_cells
    highs = [0.0] * total_cells
    lows = [0.0] * total_cells
    closes = [0.0] * total_cells
    volumes = [0.0] * total_cells
    fundings = [0.0] * total_cells

    for s_idx, s in enumerate(series_list):
        base = s_idx * n_bars
        bars = sorted(s.get("bars", []), key=lambda b: int(b["close_ts_ns"]))
        first_active = -1
        for b in bars:
            t_idx = ts_index[int(b["close_ts_ns"])]
            opens[base + t_idx] = float(b["open"])
            highs[base + t_idx] = float(b["high"])
            lows[base + t_idx] = float(b["low"])
            closes[base + t_idx] = float(b["close"])
            volumes[base + t_idx] = float(b.get("volume", 0.0))
            fundings[base + t_idx] = float(b.get("funding_rate_bps", 0.0))
            if first_active < 0:
                first_active = t_idx
        # Forward-fill interior gaps strictly after first listed bar (leading stays 0.0).
        if first_active >= 0:
            for t in range(first_active + 1, n_bars):
                if closes[base + t] <= 0.0:
                    prev_c = closes[base + t - 1]
                    opens[base + t] = prev_c
                    highs[base + t] = prev_c
                    lows[base + t] = prev_c
                    closes[base + t] = prev_c
                    volumes[base + t] = 0.0
                    fundings[base + t] = 0.0

    ext_vals: list[float] = [math.nan] * (n_ext * n_bars)
    for e_idx, ex in enumerate(ext_list):
        ebase = e_idx * n_bars
        ets = ex.get("timestamps", [])
        evals = ex.get("values", [])
        for k in range(min(len(ets), len(evals))):
            idx = ts_index.get(int(ets[k]))
            if idx is not None:
                ext_vals[ebase + idx] = float(evals[k])

    out = bytearray()
    out += header
    out += meta
    out += b"\x00" * pad_len
    if n_bars:
        out += struct.pack(f"<{n_bars}q", *timestamps)
    if total_cells:
        fmt = f"<{total_cells}d"
        out += struct.pack(fmt, *opens)
        out += struct.pack(fmt, *highs)
        out += struct.pack(fmt, *lows)
        out += struct.pack(fmt, *closes)
        out += struct.pack(fmt, *volumes)
        out += struct.pack(fmt, *fundings)
    if ext_vals:
        out += struct.pack(f"<{len(ext_vals)}d", *ext_vals)
    return bytes(out)


class VagusClient:
    """Thin zero-dependency wrapper over dist/libvagus.so."""

    def __init__(self, lib_path: str | Path | None = None) -> None:
        if lib_path is None:
            for cand in _DEFAULT_LIB_CANDIDATES:
                if cand.exists():
                    lib_path = cand
                    break
        if lib_path is None or not Path(lib_path).exists():
            raise FileNotFoundError(
                "Could not locate libvagus.so; run `blood build vagus_abi "
                "--emit cdylib --emit-header dist/vagus.h -o dist/libvagus.so`."
            )
        self.lib_path = Path(lib_path)
        self._lib = ctypes.CDLL(str(self.lib_path))
        self._configure_signatures()
        self._lib.blood_thread_enter()
        self._entered = True

    def _configure_signatures(self) -> None:
        u8_p = ctypes.POINTER(ctypes.c_uint8)
        self._lib.vagus_abi_version.argtypes = []
        self._lib.vagus_abi_version.restype = ctypes.c_uint32

        self._lib.vagus_version.argtypes = [u8_p, ctypes.c_size_t]
        self._lib.vagus_version.restype = ctypes.c_uint64

        for fn_name in _BYTE_EXPORTS:
            if hasattr(self._lib, fn_name):
                fn = getattr(self._lib, fn_name)
                fn.argtypes = [u8_p, ctypes.c_size_t, u8_p, ctypes.c_size_t]
                fn.restype = ctypes.c_uint64

        if hasattr(self._lib, "vagus_run_bin"):
            self._lib.vagus_run_bin.argtypes = [
                u8_p,
                ctypes.c_size_t,
                u8_p,
                ctypes.c_size_t,
                u8_p,
                ctypes.c_size_t,
            ]
            self._lib.vagus_run_bin.restype = ctypes.c_uint64

        self._lib.blood_thread_enter.argtypes = []
        self._lib.blood_thread_enter.restype = ctypes.c_int32
        self._lib.blood_thread_leave.argtypes = []
        self._lib.blood_thread_leave.restype = None
        self._lib.blood_last_trap_code.argtypes = []
        self._lib.blood_last_trap_code.restype = ctypes.c_int32
        self._lib.blood_last_trap_msg.argtypes = []
        self._lib.blood_last_trap_msg.restype = ctypes.c_char_p

    def close(self) -> None:
        if getattr(self, "_entered", False):
            self._lib.blood_thread_leave()
            self._entered = False

    def __enter__(self) -> "VagusClient":
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def _check_trap(self) -> None:
        code = int(self._lib.blood_last_trap_code())
        if code != 0:
            raw_msg = self._lib.blood_last_trap_msg()
            msg = raw_msg.decode("utf-8", errors="replace") if raw_msg else "unknown trap"
            raise VagusAbiError(f"Vagus C-ABI trap code={code}: {msg}")

    def _call_bytes(self, fn_name: str, payload: bytes, initial_cap: int = 262_144) -> bytes:
        fn = getattr(self._lib, fn_name)
        in_len = len(payload)
        in_buf = (ctypes.c_uint8 * max(1, in_len))()
        if in_len:
            ctypes.memmove(in_buf, payload, in_len)
        in_ptr = ctypes.cast(in_buf, ctypes.POINTER(ctypes.c_uint8))

        cap = max(1024, initial_cap)
        needed = 0
        for _ in range(4):
            out_buf = (ctypes.c_uint8 * cap)()
            out_ptr = ctypes.cast(out_buf, ctypes.POINTER(ctypes.c_uint8))
            needed = int(fn(in_ptr, in_len, out_ptr, cap))
            self._check_trap()
            if needed <= cap:
                return bytes(out_buf[:needed])
            cap = needed + 64
        raise VagusAbiError(f"{fn_name} output exceeded buffer growth retries (needed={needed})")

    def _json_call(self, fn_name: str, payload: Any, initial_cap: int = 262_144) -> Any:
        raw = json.dumps(payload).encode("utf-8")
        return json.loads(self._call_bytes(fn_name, raw, initial_cap).decode("utf-8"))

    def _call_bin(self, req_payload: bytes, bin_payload: bytes, initial_cap: int = 1_048_576) -> bytes:
        req_len = len(req_payload)
        req_buf = (ctypes.c_uint8 * max(1, req_len))()
        if req_len:
            ctypes.memmove(req_buf, req_payload, req_len)
        req_ptr = ctypes.cast(req_buf, ctypes.POINTER(ctypes.c_uint8))

        bin_len = len(bin_payload)
        bin_buf = (ctypes.c_uint8 * max(1, bin_len))()
        if bin_len:
            ctypes.memmove(bin_buf, bin_payload, bin_len)
        bin_ptr = ctypes.cast(bin_buf, ctypes.POINTER(ctypes.c_uint8))

        cap = max(1024, initial_cap)
        needed = 0
        for _ in range(4):
            out_buf = (ctypes.c_uint8 * cap)()
            out_ptr = ctypes.cast(out_buf, ctypes.POINTER(ctypes.c_uint8))
            needed = int(self._lib.vagus_run_bin(req_ptr, req_len, bin_ptr, bin_len, out_ptr, cap))
            self._check_trap()
            if needed <= cap:
                return bytes(out_buf[:needed])
            cap = needed + 64
        raise VagusAbiError(f"vagus_run_bin output exceeded buffer growth retries (needed={needed})")

    def abi_version(self) -> int:
        v = int(self._lib.vagus_abi_version())
        self._check_trap()
        return v

    def version(self) -> str:
        out_buf = (ctypes.c_uint8 * 128)()
        n = int(self._lib.vagus_version(ctypes.cast(out_buf, ctypes.POINTER(ctypes.c_uint8)), 128))
        self._check_trap()
        return bytes(out_buf[: min(n, 128)]).decode("utf-8")

    def validate_strategy(self, spec: dict[str, Any]) -> dict[str, Any]:
        return self._json_call("vagus_validate_json", spec, 4096)

    def parse_csv(self, csv_text: str) -> list[dict[str, Any]]:
        return json.loads(self._call_bytes("vagus_parse_csv_json", csv_text.encode("utf-8"), 1_048_576).decode("utf-8"))

    def csv_to_bin(self, csv_text: str) -> bytes:
        return self._call_bytes("vagus_csv_to_bin", csv_text.encode("utf-8"), 1_048_576)

    def run_backtest(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        account: dict[str, Any] | None = None,
        mcpt: dict[str, Any] | None = None,
        kill_switch: bool = False,
        external_series: list[dict[str, Any]] | None = None,
        ext_perm_mode: str | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"strategy": spec, "dataset": bars, "kill_switch": kill_switch}
        if account is not None:
            req["account"] = account
        if mcpt is not None:
            req["mcpt"] = mcpt
        if external_series is not None:
            req["external_series"] = external_series
        if ext_perm_mode is not None:
            req["ext_perm_mode"] = ext_perm_mode
        return self._json_call("vagus_run_json", req, 2_097_152)

    def run_backtest_bin(
        self,
        spec: dict[str, Any],
        vgbn_bytes: bytes,
        account: dict[str, Any] | None = None,
        mcpt: dict[str, Any] | None = None,
        kill_switch: bool = False,
        external_series: list[dict[str, Any]] | None = None,
        ext_perm_mode: str | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"strategy": spec, "kill_switch": kill_switch}
        if account is not None:
            req["account"] = account
        if mcpt is not None:
            req["mcpt"] = mcpt
        if external_series is not None:
            req["external_series"] = external_series
        if ext_perm_mode is not None:
            req["ext_perm_mode"] = ext_perm_mode
        raw = json.dumps(req).encode("utf-8")
        return json.loads(self._call_bin(raw, vgbn_bytes, 2_097_152).decode("utf-8"))

    def sweep(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        param_key: str,
        values: list[float],
        metric: str = "sharpe",
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "strategy": spec,
            "dataset": bars,
            "param_key": param_key,
            "values": values,
            "metric": metric,
        }
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_sweep_json", req, 131_072)

    def eval_expr(
        self,
        dataset: list[dict[str, Any]],
        expressions: list[dict[str, Any]],
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"dataset": dataset, "expressions": expressions}
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_eval_expr_json", req, 1_048_576)

    def run_signals(
        self,
        dataset: list[dict[str, Any]],
        config: dict[str, Any],
        entries: dict[str, Any] | None = None,
        exits: dict[str, Any] | None = None,
        short_entries: dict[str, Any] | None = None,
        short_exits: dict[str, Any] | None = None,
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"dataset": dataset, "config": config}
        if entries is not None:
            req["entries"] = entries
        if exits is not None:
            req["exits"] = exits
        if short_entries is not None:
            req["short_entries"] = short_entries
        if short_exits is not None:
            req["short_exits"] = short_exits
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_run_signals_json", req, 1_048_576)

    def run_orders(
        self,
        dataset: list[dict[str, Any]],
        orders: list[dict[str, Any]],
        symbol: str | None = None,
        initial_cash: float = 100_000.0,
        fees_frac: float = 0.0,
        slippage_frac: float = 0.0,
        exec_price_mode: str = "close",
        annualization_bars: float = 365.0,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "dataset": dataset,
            "orders": orders,
            "initial_cash": initial_cash,
            "fees_frac": fees_frac,
            "slippage_frac": slippage_frac,
            "exec_price_mode": exec_price_mode,
            "annualization_bars": annualization_bars,
        }
        if symbol is not None:
            req["symbol"] = symbol
        return self._json_call("vagus_run_orders_json", req, 1_048_576)

    def resample(
        self,
        dataset: list[dict[str, Any]],
        target_tf: str = "1w",
        align_to_base: bool = False,
        expressions: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "dataset": dataset,
            "target_tf": target_tf,
            "align_to_base": align_to_base,
        }
        if expressions is not None:
            req["expressions"] = expressions
        return self._json_call("vagus_resample_json", req, 1_048_576)

    def analytics(
        self,
        returns: list[float],
        timestamps: list[int] | None = None,
        benchmark: list[float] | None = None,
        annualization_bars: float = 252.0,
        rolling_window: int = 126,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "returns": returns,
            "annualization_bars": annualization_bars,
            "rolling_window": rolling_window,
        }
        if timestamps is not None:
            req["timestamps"] = timestamps
        if benchmark is not None:
            req["benchmark"] = benchmark
        return self._json_call("vagus_analytics_json", req, 262_144)

    def eval_weights(
        self,
        dataset: list[dict[str, Any]],
        spec: dict[str, Any] | None = None,
        root: dict[str, Any] | None = None,
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"dataset": dataset}
        if spec is not None:
            req["strategy"] = spec
        if root is not None:
            req["root"] = root
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_eval_weights_json", req, 1_048_576)

    def lob_replay(
        self,
        config: dict[str, Any],
        events: list[dict[str, Any]],
        actions: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"config": config, "events": events, "actions": actions or []}
        return self._json_call("vagus_lob_replay_json", req, 1_048_576)

    def mcpt_curves(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        method: str = "is_mcpt",
        permutations: int = 100,
        seed: int = 20260101,
        block_size: int = 5,
        metric: str = "sharpe",
        alpha: float = 0.05,
        max_sample_curves: int = 50,
        train_bars: int = 500,
        test_bars: int = 180,
        step_bars: int = 180,
        external_series: list[dict[str, Any]] | None = None,
        ext_perm_mode: str = "lockstep",
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "strategy": spec,
            "dataset": bars,
            "method": method,
            "permutations": permutations,
            "seed": seed,
            "block_size": block_size,
            "metric": metric,
            "alpha": alpha,
            "max_sample_curves": max_sample_curves,
            "train_bars": train_bars,
            "test_bars": test_bars,
            "step_bars": step_bars,
            "ext_perm_mode": ext_perm_mode,
        }
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_mcpt_curves_json", req, 2_097_152)

    def wfo(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        param_key: str,
        values: list[float],
        train_bars: int = 500,
        test_bars: int = 180,
        step_bars: int = 180,
        metric: str = "sharpe",
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "strategy": spec,
            "dataset": bars,
            "param_key": param_key,
            "values": values,
            "train_bars": train_bars,
            "test_bars": test_bars,
            "step_bars": step_bars,
            "metric": metric,
        }
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_wfo_json", req, 1_048_576)

    def split_eval(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        splitter: str = "is_oos",
        train_bars: int | None = None,
        test_bars: int | None = None,
        step_bars: int | None = None,
        min_train_bars: int | None = None,
        folds: int | None = None,
        purge_bars: int | None = None,
        embargo_bars: int | None = None,
        param1: int = 0,
        param2: int = 0,
        param3: int = 0,
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "strategy": spec,
            "dataset": bars,
            "splitter": splitter,
            "param1": param1,
            "param2": param2,
            "param3": param3,
        }
        for key, val in (
            ("train_bars", train_bars),
            ("test_bars", test_bars),
            ("step_bars", step_bars),
            ("min_train_bars", min_train_bars),
            ("folds", folds),
            ("purge_bars", purge_bars),
            ("embargo_bars", embargo_bars),
        ):
            if val is not None:
                req[key] = val
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_split_eval_json", req, 1_048_576)

    def permute_bars(
        self,
        dataset: list[dict[str, Any]],
        method: str = "bar_perm",
        seed: int = 20260101,
        block_size: int = 5,
        mean_block_len: float = 10.0,
    ) -> dict[str, Any]:
        return self._json_call(
            "vagus_permute_bars_json",
            {
                "dataset": dataset,
                "method": method,
                "seed": seed,
                "block_size": block_size,
                "mean_block_len": mean_block_len,
            },
            2_097_152,
        )

    def cscv_pbo(
        self,
        trial_returns: list[list[float]],
        n_blocks: int = 8,
        annualization_bars: float = 252.0,
    ) -> dict[str, Any]:
        return self._json_call(
            "vagus_cscv_pbo_json",
            {
                "trial_returns": trial_returns,
                "n_blocks": n_blocks,
                "annualization_bars": annualization_bars,
            },
            262_144,
        )

    def audit(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        checks: list[dict[str, Any]],
        external_series: list[dict[str, Any]] | None = None,
        ext_perm_mode: str | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"strategy": spec, "dataset": bars, "checks": checks}
        if external_series is not None:
            req["external_series"] = external_series
        if ext_perm_mode is not None:
            req["ext_perm_mode"] = ext_perm_mode
        return self._json_call("vagus_audit_json", req, 262_144)

    def options(
        self,
        spot: float,
        strike: float,
        t_years: float,
        rate: float = 0.0,
        kind: str = "call",
        vol: float | None = None,
        market_price: float | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "kind": kind,
            "spot": spot,
            "strike": strike,
            "t_years": t_years,
            "rate": rate,
        }
        if vol is not None:
            req["vol"] = vol
        if market_price is not None:
            req["market_price"] = market_price
        return self._json_call("vagus_options_json", req, 4096)

    def optimize_weights(
        self,
        method: str = "hrp",
        returns_matrix: list[list[float]] | None = None,
        symbols: list[str] | None = None,
        dataset: list[dict[str, Any]] | None = None,
        lookback: int = 60,
        max_weight: float = 1.0,
        risk_aversion: float = 2.0,
        mu: list[float] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "method": method,
            "lookback": lookback,
            "max_weight": max_weight,
            "risk_aversion": risk_aversion,
        }
        if returns_matrix is not None:
            req["returns_matrix"] = returns_matrix
        if symbols is not None:
            req["symbols"] = symbols
        if dataset is not None:
            req["dataset"] = dataset
        if mu is not None:
            req["mu"] = mu
        return self._json_call("vagus_optimize_weights_json", req, 65_536)

    def run_portfolio_signals(
        self,
        dataset: list[dict[str, Any]],
        config: dict[str, Any] | None = None,
        entries: Any = None,
        exits: Any = None,
        short_entries: Any = None,
        short_exits: Any = None,
        external_series: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"dataset": dataset}
        if config is not None:
            req["config"] = config
        if entries is not None:
            req["entries"] = entries
        if exits is not None:
            req["exits"] = exits
        if short_entries is not None:
            req["short_entries"] = short_entries
        if short_exits is not None:
            req["short_exits"] = short_exits
        if external_series is not None:
            req["external_series"] = external_series
        return self._json_call("vagus_run_portfolio_signals_json", req, 2_097_152)

    def plan_rebalance(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]] | None,
        account: dict[str, Any],
        venues: list[dict[str, Any]] | None = None,
        prices: dict[str, float] | None = None,
        target_weights: dict[str, float] | None = None,
        kill_switch: bool = False,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {
            "strategy": spec,
            "account": account,
            "kill_switch": kill_switch,
        }
        if bars is not None:
            req["dataset"] = bars
        if venues is not None:
            req["venues"] = venues
        if prices is not None:
            req["prices"] = prices
        if target_weights is not None:
            req["target_weights"] = target_weights
        return self._json_call("vagus_plan_json", req, 131_072)

    def render_dashboard_svg(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        account: dict[str, Any] | None = None,
        mcpt: dict[str, Any] | None = None,
        kill_switch: bool = False,
    ) -> str:
        req: dict[str, Any] = {"strategy": spec, "dataset": bars, "kill_switch": kill_switch}
        if account is not None:
            req["account"] = account
        if mcpt is not None:
            req["mcpt"] = mcpt
        raw = json.dumps(req).encode("utf-8")
        return self._call_bytes("vagus_dashboard_svg_json", raw, 131_072).decode("utf-8")

    def render_tearsheet_md(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        mcpt: dict[str, Any] | None = None,
        kill_switch: bool = False,
    ) -> str:
        req: dict[str, Any] = {"strategy": spec, "dataset": bars, "kill_switch": kill_switch}
        if mcpt is not None:
            req["mcpt"] = mcpt
        raw = json.dumps(req).encode("utf-8")
        return self._call_bytes("vagus_tearsheet_md_json", raw, 65_536).decode("utf-8")


# Module-level convenience functions.
def run_backtest(
    spec: dict[str, Any],
    bars: list[dict[str, Any]],
    account: dict[str, Any] | None = None,
    mcpt: dict[str, Any] | None = None,
    kill_switch: bool = False,
    external_series: list[dict[str, Any]] | None = None,
    lib_path: str | Path | None = None,
) -> dict[str, Any]:
    with VagusClient(lib_path) as client:
        return client.run_backtest(
            spec,
            bars,
            account=account,
            mcpt=mcpt,
            kill_switch=kill_switch,
            external_series=external_series,
        )


def run_backtest_bin(
    spec: dict[str, Any],
    vgbn_bytes: bytes,
    account: dict[str, Any] | None = None,
    mcpt: dict[str, Any] | None = None,
    kill_switch: bool = False,
    external_series: list[dict[str, Any]] | None = None,
    lib_path: str | Path | None = None,
) -> dict[str, Any]:
    with VagusClient(lib_path) as client:
        return client.run_backtest_bin(
            spec,
            vgbn_bytes,
            account=account,
            mcpt=mcpt,
            kill_switch=kill_switch,
            external_series=external_series,
        )


def parse_csv(csv_text: str, lib_path: str | Path | None = None) -> list[dict[str, Any]]:
    with VagusClient(lib_path) as client:
        return client.parse_csv(csv_text)


def plan_rebalance(
    spec: dict[str, Any],
    bars: list[dict[str, Any]] | None,
    account: dict[str, Any],
    venues: list[dict[str, Any]] | None = None,
    kill_switch: bool = False,
    lib_path: str | Path | None = None,
) -> dict[str, Any]:
    with VagusClient(lib_path) as client:
        return client.plan_rebalance(spec, bars, account, venues=venues, kill_switch=kill_switch)


def render_dashboard_svg(
    spec: dict[str, Any],
    bars: list[dict[str, Any]],
    account: dict[str, Any] | None = None,
    mcpt: dict[str, Any] | None = None,
    kill_switch: bool = False,
    lib_path: str | Path | None = None,
) -> str:
    with VagusClient(lib_path) as client:
        return client.render_dashboard_svg(spec, bars, account=account, mcpt=mcpt, kill_switch=kill_switch)
