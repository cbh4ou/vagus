"""Zero-dependency Python ctypes bridge for Vagus (dist/libvagus.so).

Follows the generated C11 ABI in dist/vagus.h:
  - Registers foreign threads via blood_thread_enter() / blood_thread_leave().
  - Uses caller-owned byte buffers with the two-call sizing protocol.
  - Checks blood_last_trap_code() after every call.
"""

from __future__ import annotations

import ctypes
import json
from pathlib import Path
from typing import Any

_DEFAULT_LIB_CANDIDATES = (
    Path(__file__).resolve().parents[2] / "dist" / "libvagus.so",
    Path(__file__).resolve().parents[2] / "dist" / "libvagus.dylib",
    Path.cwd() / "dist" / "libvagus.so",
)


class VagusAbiError(RuntimeError):
    """Raised when a Vagus C-ABI call traps or returns invalid output."""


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

        for fn_name in (
            "vagus_validate_json",
            "vagus_run_json",
            "vagus_plan_json",
            "vagus_dashboard_svg_json",
            "vagus_tearsheet_md_json",
        ):
            fn = getattr(self._lib, fn_name)
            fn.argtypes = [u8_p, ctypes.c_size_t, u8_p, ctypes.c_size_t]
            fn.restype = ctypes.c_uint64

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
        for _ in range(4):
            out_buf = (ctypes.c_uint8 * cap)()
            out_ptr = ctypes.cast(out_buf, ctypes.POINTER(ctypes.c_uint8))
            needed = int(fn(in_ptr, in_len, out_ptr, cap))
            self._check_trap()
            if needed <= cap:
                return bytes(out_buf[:needed])
            cap = needed + 64
        raise VagusAbiError(f"{fn_name} output exceeded buffer growth retries (needed={needed})")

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
        raw = json.dumps(spec).encode("utf-8")
        return json.loads(self._call_bytes("vagus_validate_json", raw, 4096).decode("utf-8"))

    def run_backtest(
        self,
        spec: dict[str, Any],
        bars: list[dict[str, Any]],
        account: dict[str, Any] | None = None,
        mcpt: dict[str, Any] | None = None,
        kill_switch: bool = False,
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"strategy": spec, "dataset": bars, "kill_switch": kill_switch}
        if account is not None:
            req["account"] = account
        if mcpt is not None:
            req["mcpt"] = mcpt
        raw = json.dumps(req).encode("utf-8")
        return json.loads(self._call_bytes("vagus_run_json", raw, 1_048_576).decode("utf-8"))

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
        raw = json.dumps(req).encode("utf-8")
        return json.loads(self._call_bytes("vagus_plan_json", raw, 131_072).decode("utf-8"))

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


# Module-level convenience functions matching docs/quickstarts.
def run_backtest(
    spec: dict[str, Any],
    bars: list[dict[str, Any]],
    account: dict[str, Any] | None = None,
    mcpt: dict[str, Any] | None = None,
    kill_switch: bool = False,
    lib_path: str | Path | None = None,
) -> dict[str, Any]:
    with VagusClient(lib_path) as client:
        return client.run_backtest(spec, bars, account=account, mcpt=mcpt, kill_switch=kill_switch)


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
