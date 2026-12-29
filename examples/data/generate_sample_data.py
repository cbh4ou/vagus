#!/usr/bin/env python3
"""Deterministic, zero-dependency sample dataset generator for Vagus examples.

Generates reproducible synthetic market fixtures that strictly satisfy
docs/schemas.md v1.0 invariants:
  - crypto_tradfi_multi.jsonl  (10 symbols x 365 daily bars across 6 regimes)
  - tradfi_etfs.jsonl          (6 ETFs x 504 daily bars across 4 regimes)
  - account_h5.json            (anonymized $100,000 H5 sample account snapshot)
  - venue_rules.json           (complete venue execution & margin rules)

Usage:
  python3 examples/data/generate_sample_data.py
"""

from __future__ import annotations

import json
import math
import random
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Tuple

OUT_DIR = Path(__file__).resolve().parent
DAY_NS = 86_400 * 1_000_000_000


def epoch_ns(year: int, month: int, day: int) -> int:
    dt = datetime(year, month, day, 0, 0, 0, tzinfo=timezone.utc)
    return int(dt.timestamp()) * 1_000_000_000


def clamp_round(val: float, decimals: int) -> float:
    return round(val, decimals)


def make_bar(
    open_ts_ns: int,
    open_px: float,
    close_px: float,
    vol_pct: float,
    wick_mult: float,
    base_volume: float,
    funding_bps: float,
    rng: random.Random,
    px_dec: int,
) -> Dict[str, object]:
    hi_ref = max(open_px, close_px)
    lo_ref = min(open_px, close_px)
    up_wick = abs(rng.gauss(0.0, vol_pct * 0.55)) * wick_mult
    dn_wick = abs(rng.gauss(0.0, vol_pct * 0.55)) * wick_mult
    high_px = hi_ref * (1.0 + up_wick)
    low_px = max(lo_ref * (1.0 - dn_wick), 10 ** (-px_dec))
    # Quantize consistently while preserving OHLC invariants
    o = clamp_round(open_px, px_dec)
    c = clamp_round(close_px, px_dec)
    h = max(clamp_round(high_px, px_dec), o, c)
    l = min(clamp_round(low_px, px_dec), o, c)
    if l <= 0.0:
        l = min(o, c)
    vol_scale = max(0.35, 1.0 + abs(close_px / open_px - 1.0) * 14.0 + rng.uniform(-0.25, 0.35))
    volume = round(max(1.0, base_volume * vol_scale * (wick_mult ** 0.5)), 2)
    return {
        "open_ts_ns": open_ts_ns,
        "close_ts_ns": open_ts_ns + DAY_NS,
        "open": o,
        "high": h,
        "low": l,
        "close": c,
        "volume": volume,
        "funding_rate_bps": round(funding_bps, 3),
    }


def generate_crypto_tradfi_multi(seed: int = 42026) -> List[Dict[str, object]]:
    """365 daily bars across 6 named regimes, including a bear crash + perp wick."""
    rng = random.Random(seed)
    start_ns = epoch_ns(2025, 1, 1)
    n_bars = 365

    # (start_inclusive, end_exclusive, name, btc_drift, btc_vol, wick_mult, funding_base_bps)
    regimes: List[Tuple[int, int, str, float, float, float, float]] = [
        (0, 75, "bull_expansion", 0.0038, 0.022, 1.0, 2.0),
        (75, 135, "chop_rotation", 0.0005, 0.019, 1.15, 0.8),
        (135, 195, "euphoria_blowoff", 0.0052, 0.030, 1.35, 5.2),
        (195, 245, "crash_wick", -0.0098, 0.044, 2.40, -3.8),
        (245, 305, "capitulation_base", 0.0012, 0.024, 1.25, -0.4),
        (305, 365, "recovery_trend", 0.0042, 0.020, 1.0, 1.4),
    ]

    # (symbol, asset_class, init_px, beta_to_btc, idio_vol, alpha_by_regime, px_dec, base_vol, is_perp)
    specs = [
        ("BTC-SPOT", "crypto_spot", 68500.0, 1.00, 0.004, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 1, 18500.0, False),
        ("BTC-PERP", "crypto_perp", 68540.0, 1.00, 0.005, [0.0, 0.0, 0.0003, -0.0004, 0.0, 0.0], 1, 41000.0, True),
        ("ETH-PERP", "crypto_perp", 2850.0, 1.12, 0.013, [0.0006, 0.0002, 0.0010, -0.0016, 0.0003, 0.0008], 1, 165000.0, True),
        ("SOL-PERP", "crypto_perp", 148.0, 1.28, 0.018, [0.0014, 0.0004, 0.0018, -0.0024, 0.0007, 0.0014], 2, 1250000.0, True),
        ("PUMP-PERP", "crypto_perp", 0.0042, 1.15, 0.026, [0.0024, 0.0030, 0.0022, -0.0032, 0.0009, 0.0018], 5, 95000000.0, True),
        ("VVV-PERP", "crypto_perp", 6.80, 1.10, 0.022, [0.0018, 0.0024, 0.0016, -0.0028, 0.0008, 0.0014], 3, 2100000.0, True),
        ("XRP-PERP", "crypto_perp", 1.85, 0.90, 0.016, [-0.0008, -0.0026, -0.0004, -0.0012, -0.0002, -0.0004], 4, 82000000.0, True),
        ("SUI-PERP", "crypto_perp", 2.40, 1.18, 0.019, [-0.0008, -0.0024, 0.0002, -0.0026, -0.0003, 0.0002], 4, 34000000.0, True),
        ("XYZ-GOLD", "commodity", 2680.0, -0.08, 0.007, [0.0004, 0.0005, 0.0003, 0.0020, 0.0004, 0.0003], 1, 14500.0, True),
        ("XYZ-SILVER", "commodity", 31.20, 0.04, 0.011, [0.0005, 0.0004, 0.0007, 0.0014, 0.0005, 0.0005], 2, 420000.0, True),
    ]

    # Generate shared latent market factor so cross-asset correlations stay realistic
    btc_shocks: List[float] = []
    regime_idx_by_bar: List[int] = []
    for i in range(n_bars):
        r_idx = 0
        for idx, (s, e, *_rest) in enumerate(regimes):
            if s <= i < e:
                r_idx = idx
                break
        regime_idx_by_bar.append(r_idx)
        _, _, _, drift, vol, wick_mult, _ = regimes[r_idx]
        shock = rng.gauss(drift, vol)
        # Inject two sharp perp crash wick days inside crash_wick regime
        if i in (212, 229):
            shock = -0.088 if i == 212 else -0.072
        elif i == 230:
            shock = 0.041
        btc_shocks.append(shock)

    series_list: List[Dict[str, object]] = []
    for sym, aclass, init_px, beta, idio_vol, alphas, px_dec, base_vol, is_perp in specs:
        bars: List[Dict[str, object]] = []
        price = init_px
        for i in range(n_bars):
            r_idx = regime_idx_by_bar[i]
            _, _, _rname, _drift, _vol, wick_mult, fund_base = regimes[r_idx]
            if sym == "BTC-SPOT":
                ret = btc_shocks[i]
            elif sym == "BTC-PERP":
                ret = btc_shocks[i] + rng.gauss(0.0, 0.0008)
            else:
                # Metals spike gently on crash wick days as hedge
                idio_bump = 0.012 if (sym in ("XYZ-GOLD", "XYZ-SILVER") and i in (212, 229)) else 0.0
                ret = beta * btc_shocks[i] + alphas[r_idx] + idio_bump + rng.gauss(0.0, idio_vol)
            ret = max(-0.26, min(0.28, ret))
            open_px = price
            close_px = max(open_px * (1.0 + ret), 10 ** (-px_dec))
            # Amplify wick on explicit crash-wick dates for perps
            day_wick = wick_mult * (1.85 if (is_perp and i in (212, 229)) else 1.0)
            if is_perp:
                if aclass == "commodity":
                    fund = 0.4 + rng.gauss(0.0, 0.35)
                else:
                    fund = fund_base * (1.0 + 0.35 * beta) + rng.gauss(0.0, 0.85)
            else:
                fund = 0.0
            bar_vol_pct = max(0.006, abs(beta) * 0.015 + idio_vol)
            bar = make_bar(
                open_ts_ns=start_ns + i * DAY_NS,
                open_px=open_px,
                close_px=close_px,
                vol_pct=bar_vol_pct,
                wick_mult=day_wick,
                base_volume=base_vol,
                funding_bps=fund,
                rng=rng,
                px_dec=px_dec,
            )
            bars.append(bar)
            price = float(bar["close"])
        series_list.append({
            "symbol": sym,
            "asset_class": aclass,
            "timeframe": "1d",
            "bars": bars,
        })
    return series_list


def generate_tradfi_etfs(seed: int = 72031) -> List[Dict[str, object]]:
    """504 trading-day bars (~2y) with growth bull, inflation chop, equity drawdown, and flight-to-safety."""
    rng = random.Random(seed)
    start_ns = epoch_ns(2024, 1, 2)
    n_bars = 504

    regimes = [
        (0, 160, "growth_bull", 0.0011, 0.008),
        (160, 240, "inflation_chop", 0.0002, 0.009),
        (240, 330, "equity_drawdown", -0.0024, 0.014),
        (330, 504, "soft_landing_recovery", 0.0014, 0.008),
    ]

    specs = [
        ("SPY", "etf", 472.0, 1.00, 0.002, [0.0002, 0.0, -0.0002, 0.0003], 2, 58_000_000.0),
        ("QQQ", "etf", 408.0, 1.22, 0.004, [0.0004, -0.0001, -0.0008, 0.0005], 2, 39_000_000.0),
        ("EFA", "etf", 74.5, 0.85, 0.004, [0.0000, 0.0001, -0.0003, 0.0002], 2, 16_000_000.0),
        ("TLT", "etf", 96.5, -0.28, 0.006, [-0.0001, -0.0002, 0.0020, 0.0003], 2, 27_000_000.0),
        ("GLD", "etf", 191.0, -0.15, 0.005, [0.0004, 0.0005, 0.0018, 0.0004], 2, 8_500_000.0),
        ("SHY", "etf", 81.8, 0.00, 0.0006, [0.00016, 0.00016, 0.00018, 0.00015], 2, 4_200_000.0),
    ]

    mkt_shocks: List[float] = []
    r_idxs: List[int] = []
    for i in range(n_bars):
        r_idx = 0
        for idx, (s, e, *_rest) in enumerate(regimes):
            if s <= i < e:
                r_idx = idx
                break
        r_idxs.append(r_idx)
        _, _, _, drift, vol = regimes[r_idx]
        mkt_shocks.append(rng.gauss(drift, vol))

    series_list: List[Dict[str, object]] = []
    for sym, aclass, init_px, beta, idio_vol, alphas, px_dec, base_vol in specs:
        bars: List[Dict[str, object]] = []
        price = init_px
        for i in range(n_bars):
            r_idx = r_idxs[i]
            ret = beta * mkt_shocks[i] + alphas[r_idx] + rng.gauss(0.0, idio_vol)
            ret = max(-0.08, min(0.08, ret))
            open_px = price
            close_px = max(open_px * (1.0 + ret), 1.0)
            bar = make_bar(
                open_ts_ns=start_ns + i * DAY_NS,
                open_px=open_px,
                close_px=close_px,
                vol_pct=max(0.001, abs(beta) * 0.008 + idio_vol),
                wick_mult=1.0,
                base_volume=base_vol,
                funding_bps=0.0,
                rng=rng,
                px_dec=px_dec,
            )
            bars.append(bar)
            price = float(bar["close"])
        series_list.append({
            "symbol": sym,
            "asset_class": aclass,
            "timeframe": "1d",
            "bars": bars,
        })
    return series_list


def generate_account_h5(crypto_series: List[Dict[str, object]]) -> Dict[str, object]:
    """Clean anonymized $100,000 H5 account snapshot consistent with final sample marks."""
    by_sym = {str(s["symbol"]): s for s in crypto_series}
    ref_idx = 115  # Inside chop_rotation where L/S dispersion is active
    as_of_ts = int(by_sym["BTC-SPOT"]["bars"][ref_idx]["close_ts_ns"])

    def mark(sym: str) -> float:
        return float(by_sym[sym]["bars"][ref_idx]["close"])

    # Build positions with clean round notionals at mark
    pos_specs = [
        ("BTC-SPOT", "spot_btc_core", 45000.0, 0.96, 4),
        ("PUMP-PERP", "perp_crypto_ls", 14500.0, 0.91, 0),
        ("VVV-PERP", "perp_crypto_ls", 13000.0, 0.93, 1),
        ("XYZ-GOLD", "perp_tradfi_metals", 11000.0, 0.97, 2),
        ("XYZ-SILVER", "perp_tradfi_metals", 7500.0, 0.95, 1),
        ("XRP-PERP", "perp_crypto_ls", -12000.0, 1.06, 0),
        ("SUI-PERP", "perp_crypto_ls", -10500.0, 1.08, 0),
    ]

    positions: List[Dict[str, object]] = []
    total_upnl = 0.0
    spot_notional = 0.0
    perp_gross = 0.0
    for sym, sleeve_id, target_notional, entry_mult, qty_dec in pos_specs:
        m = mark(sym)
        raw_qty = target_notional / m
        qty = round(raw_qty, qty_dec)
        if qty == 0.0:
            qty = math.copysign(10 ** (-qty_dec), target_notional)
        avg_entry = round(m * entry_mult, 5 if m < 1.0 else (3 if m < 10.0 else 2))
        notional = round(qty * m, 2)
        upnl = round((m - avg_entry) * qty, 2)
        total_upnl += upnl
        if sym == "BTC-SPOT":
            spot_notional += abs(notional)
        else:
            perp_gross += abs(notional)
        positions.append({
            "symbol": sym,
            "sleeve_id": sleeve_id,
            "qty": qty,
            "avg_entry_price": avg_entry,
            "mark_price": m,
            "notional": notional,
            "unrealized_pnl": upnl,
        })

    equity = 100000.0
    peak_equity = 103450.0
    drawdown_frac = round((peak_equity - equity) / peak_equity, 6)
    unrealized_pnl = round(total_upnl, 2)
    cash = round(equity - unrealized_pnl, 2)
    free_usdc = round(equity - spot_notional - (perp_gross * 0.25), 2)
    maintenance_margin = round(perp_gross * 0.072, 2)
    margin_ratio = round(max(0.50, 1.0 - (maintenance_margin / max(free_usdc, 1.0))), 4)

    return {
        "as_of_ts_ns": as_of_ts,
        "cash": cash,
        "equity": equity,
        "peak_equity": peak_equity,
        "drawdown_frac": drawdown_frac,
        "realized_pnl": 4820.50,
        "unrealized_pnl": unrealized_pnl,
        "fees_paid": 612.40,
        "funding_paid": 384.15,
        "halted": False,
        "positions": positions,
        "free_collateral": free_usdc,
        "maintenance_margin": maintenance_margin,
        "margin_ratio": margin_ratio,
        "kill_switch": False,
    }


def generate_venue_rules() -> List[Dict[str, object]]:
    """Complete VenueRules array covering all example symbols plus '*' fallback."""
    return [
        {"symbol": "BTC-SPOT", "venue": "spot_sim", "asset_class": "crypto_spot", "allow_short": False, "tick_size": 0.1, "lot_size": 0.0001, "min_qty": 0.0001, "min_notional": 10.0, "maker_fee_bps": 1.5, "taker_fee_bps": 4.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "USDC", "venue": "spot_sim", "asset_class": "crypto_spot", "allow_short": False, "tick_size": 0.0001, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 1.0, "maker_fee_bps": 0.0, "taker_fee_bps": 0.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "BTC-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.1, "lot_size": 0.001, "min_qty": 0.001, "min_notional": 10.0, "maker_fee_bps": 1.5, "taker_fee_bps": 4.5, "max_leverage": 10.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.05},
        {"symbol": "ETH-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.1, "lot_size": 0.001, "min_qty": 0.001, "min_notional": 10.0, "maker_fee_bps": 1.5, "taker_fee_bps": 4.5, "max_leverage": 10.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.05},
        {"symbol": "SOL-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.01, "lot_size": 0.01, "min_qty": 0.01, "min_notional": 10.0, "maker_fee_bps": 1.5, "taker_fee_bps": 4.5, "max_leverage": 10.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.05},
        {"symbol": "PUMP-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.00001, "lot_size": 100.0, "min_qty": 100.0, "min_notional": 10.0, "maker_fee_bps": 2.0, "taker_fee_bps": 5.0, "max_leverage": 5.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.10},
        {"symbol": "VVV-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.001, "lot_size": 0.1, "min_qty": 0.1, "min_notional": 10.0, "maker_fee_bps": 2.0, "taker_fee_bps": 5.0, "max_leverage": 5.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.10},
        {"symbol": "XRP-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.0001, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 10.0, "maker_fee_bps": 2.0, "taker_fee_bps": 5.0, "max_leverage": 8.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.0625},
        {"symbol": "SUI-PERP", "venue": "perp_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.0001, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 10.0, "maker_fee_bps": 2.0, "taker_fee_bps": 5.0, "max_leverage": 6.0, "funding_interval_hours": 1, "maintenance_margin_rate": 0.0833},
        {"symbol": "XYZ-GOLD", "venue": "perp_sim", "asset_class": "commodity", "allow_short": True, "tick_size": 0.1, "lot_size": 0.01, "min_qty": 0.01, "min_notional": 25.0, "maker_fee_bps": 1.0, "taker_fee_bps": 3.5, "max_leverage": 10.0, "funding_interval_hours": 8, "maintenance_margin_rate": 0.04},
        {"symbol": "XYZ-SILVER", "venue": "perp_sim", "asset_class": "commodity", "allow_short": True, "tick_size": 0.01, "lot_size": 0.1, "min_qty": 0.1, "min_notional": 25.0, "maker_fee_bps": 1.0, "taker_fee_bps": 3.5, "max_leverage": 8.0, "funding_interval_hours": 8, "maintenance_margin_rate": 0.05},
        {"symbol": "SPY", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.5, "taker_fee_bps": 1.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "QQQ", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.5, "taker_fee_bps": 1.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "EFA", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.5, "taker_fee_bps": 1.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "TLT", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.5, "taker_fee_bps": 1.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "GLD", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.5, "taker_fee_bps": 1.0, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "SHY", "venue": "equity_sim", "asset_class": "etf", "allow_short": False, "tick_size": 0.01, "lot_size": 1.0, "min_qty": 1.0, "min_notional": 100.0, "maker_fee_bps": 0.25, "taker_fee_bps": 0.5, "max_leverage": 1.0, "funding_interval_hours": 0, "maintenance_margin_rate": 0.0},
        {"symbol": "*", "venue": "generic_sim", "asset_class": "crypto_perp", "allow_short": True, "tick_size": 0.01, "lot_size": 0.01, "min_qty": 0.01, "min_notional": 10.0, "maker_fee_bps": 2.0, "taker_fee_bps": 5.0, "max_leverage": 3.0, "funding_interval_hours": 8, "maintenance_margin_rate": 0.10},
    ]


def write_jsonl(path: Path, rows: List[Dict[str, object]]) -> None:
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, separators=(",", ":")) + "\n")


def write_json(path: Path, obj: object) -> None:
    with path.open("w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2)
        f.write("\n")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    crypto_series = generate_crypto_tradfi_multi()
    tradfi_series = generate_tradfi_etfs()
    account_h5 = generate_account_h5(crypto_series)
    venue_rules = generate_venue_rules()

    write_jsonl(OUT_DIR / "crypto_tradfi_multi.jsonl", crypto_series)
    write_jsonl(OUT_DIR / "tradfi_etfs.jsonl", tradfi_series)
    write_json(OUT_DIR / "account_h5.json", account_h5)
    write_json(OUT_DIR / "venue_rules.json", venue_rules)

    print(f"crypto_tradfi_multi.jsonl: {len(crypto_series)} symbols x {len(crypto_series[0]['bars'])} bars")
    print(f"tradfi_etfs.jsonl:         {len(tradfi_series)} symbols x {len(tradfi_series[0]['bars'])} bars")
    print(f"account_h5.json:           equity=${account_h5['equity']:,.2f}, positions={len(account_h5['positions'])}, mr={account_h5['margin_ratio']:.4f}")
    print(f"venue_rules.json:          {len(venue_rules)} rules")


if __name__ == "__main__":
    main()
