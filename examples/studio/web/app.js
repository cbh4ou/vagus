/**
 * Vagus Strategy Studio — interactive dark-mode web theater.
 * Vanilla ES module + Canvas 2D + SVG, zero build step / zero npm deps.
 */

import { VagusEngineClient, nsToIsoDate, parseJsonLossless, parseJsonlLossless } from "./engine_client.js";

// Load zero-dependency @vagus/ui Web Components across _site/, vagus serve, or repo static server.
async function loadVagusUI() {
  if (typeof window === "undefined") return;
  try {
    await import("./vagus-ui/index.js");
  } catch {
    await import("../../../packages/vagus-ui/index.js");
  }
}

const REQUIRED_STRATEGY_KEYS = [
  "schema_version",
  "id",
  "name",
  "timeframe",
  "annualization_bars",
  "initial_equity",
  "quote_currency",
  "rebalance_every_bars",
  "fill_timing",
  "slippage_bps",
  "sleeves",
  "risk",
  "venues",
];

const REQUIRED_RISK_KEYS = [
  "max_gross_leverage",
  "max_net_leverage",
  "max_symbol_weight_frac",
  "max_sleeve_weight_frac",
  "target_annual_vol_frac",
  "vol_lookback_bars",
  "max_drawdown_halt_frac",
  "drawdown_throttle_start_frac",
  "drawdown_throttle_min_scale",
  "max_turnover_frac_per_bar",
  "min_trade_notional",
];

const REGIME_META = {
  crypto_spot_real: [
    { start: 0, end: 365, name: "2021_bull", color: "rgba(46, 196, 182, 0.06)" },
    { start: 365, end: 730, name: "2022_bear", color: "rgba(232, 93, 93, 0.08)" },
    { start: 730, end: 1095, name: "2023_recovery", color: "rgba(91, 155, 213, 0.06)" },
    { start: 1095, end: 1461, name: "2024_expansion", color: "rgba(46, 196, 182, 0.07)" },
    { start: 1461, end: 2182, name: "2025_2026_cycle", color: "rgba(240, 169, 67, 0.06)" },
  ],
  tradfi_etfs_real: [
    { start: 0, end: 252, name: "2019_bull", color: "rgba(46, 196, 182, 0.06)" },
    { start: 252, end: 505, name: "2020_shock_rebound", color: "rgba(240, 169, 67, 0.07)" },
    { start: 505, end: 757, name: "2021_expansion", color: "rgba(46, 196, 182, 0.06)" },
    { start: 757, end: 1008, name: "2022_rate_bear", color: "rgba(232, 93, 93, 0.09)" },
    { start: 1008, end: 2009, name: "2023_2026_cycle", color: "rgba(91, 155, 213, 0.06)" },
  ],
};

// Refined low-alpha oceanic palette for engine-emitted regimes (never muddy).
const ENGINE_REGIME_COLORS = {
  init: "rgba(111, 135, 148, 0.04)",
  asset: "rgba(46, 196, 182, 0.05)",
  risk_on: "rgba(46, 196, 182, 0.08)",
  bull: "rgba(46, 196, 182, 0.08)",
  accumulation: "rgba(91, 155, 213, 0.08)",
  defensive: "rgba(240, 169, 67, 0.09)",
  cash_shield: "rgba(232, 93, 93, 0.10)",
  halted: "rgba(255, 59, 92, 0.13)",
};

const CHART_PAD = { l: 78, r: 34, t: 22, b: 26, gap: 22 };

const state = {
  client: null,
  presets: [],
  activePresetId: null,
  strategy: null,
  dataset: null,
  account: null,
  venues: [],
  engineRun: null,
  positionsByBar: [],
  engineRegimes: [],
  barIndex: 0,
  totalBars: 0,
  playing: false,
  speed: 1,
  lastTickMs: 0,
  rafId: null,
  hoverIndex: null,
  chartScale: "linear", // "linear" | "log"
  chartUnit: "usd", // "usd" | "pct"
  hiddenSeries: new Set(),
  mcptPerms: 200,
  lastRunMs: null,
  lastFastPath: null,
  comparePresetId: "",
  compareRun: null,
  vgbnBytes: null,
  customDatasetLabel: null,
  builderTab: "visual", // "visual" | "json"
  labSelectedStrats: new Set(),
  labSelectedBench: new Set(["ew"]),
  labRunCache: new Map(),
  labMcptBands: null,
};

const el = {};

function bindElements() {
  const ids = [
    "preset-select",
    "compare-select",
    "compare-strip",
    "btn-upload-data",
    "file-upload-input",
    "drop-overlay",
    "btn-tab-visual",
    "btn-tab-json",
    "visual-builder",
    "json-builder",
    "vb-rebal",
    "vb-slip",
    "vb-sleeves",
    "vb-msg",
    "btn-vb-apply",
    "inst-exp-bm",
    "inst-vol-bm",
    "inst-after-tax",
    "inst-tax-paid",
    "dd-episodes-tbody",
    "dd-episodes-empty",
    "mode-pill",
    "mode-text",
    "health-badge",
    "health-text",
    "disconnect-banner",
    "btn-retry-connect",
    "btn-reset",
    "btn-step-back",
    "btn-play",
    "btn-step-fwd",
    "speed-select",
    "regime-strip",
    "scrubber",
    "bar-date",
    "bar-index",
    "regime-chip",
    "brake-panel",
    "brake-tag",
    "mr-floor-slider",
    "mr-floor-val",
    "hwm-halt-slider",
    "hwm-halt-val",
    "kill-row",
    "kill-switch-toggle",
    "btn-apply-risk",
    "gauges-tag",
    "g-mr-val",
    "g-mr-fill",
    "g-mr-mark",
    "g-mr-floor-note",
    "g-liq-val",
    "g-liq-fill",
    "g-liq-mark",
    "g-liq-floor-note",
    "g-dd-val",
    "g-dd-fill",
    "g-dd-mark",
    "g-dd-halt-note",
    "g-gross-lev",
    "g-net-exp",
    "strategy-editor",
    "editor-msg",
    "btn-validate-json",
    "btn-apply-json",
    "hero-tag",
    "btn-scale-linear",
    "btn-scale-log",
    "btn-unit-usd",
    "btn-unit-pct",
    "kpi-1-label",
    "kpi-1-val",
    "kpi-2-label",
    "kpi-2-val",
    "kpi-3-label",
    "kpi-3-val",
    "kpi-4-label",
    "kpi-4-val",
    "kpi-5-label",
    "kpi-5-val",
    "equity-canvas",
    "chart-tooltip",
    "chart-legend",
    "alloc-tag",
    "alloc-bar",
    "alloc-tbody",
    "perp-tag",
    "perp-heading",
    "perp-svg",
    "mcpt-time-badge",
    "mcpt-perms-select",
    "mcpt-svg",
    "mcpt-empty",
    "mcpt-pval",
    "mcpt-obs",
    "mcpt-dsr",
    "mcpt-verdict",
    "tape-tag",
    "tape-tbody",
    "tape-empty",
    "footer-source",
    "btn-export-svg",
    "svg-modal",
    "svg-modal-body",
    "btn-download-svg",
    "btn-close-svg",
  ];
  for (const id of ids) {
    el[id] = document.getElementById(id);
  }
}

function fmtUsd(v) {
  if (!Number.isFinite(v)) return "—";
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function fmtPct(frac, digits = 1) {
  if (!Number.isFinite(frac)) return "—";
  return `${(frac * 100).toFixed(digits)}%`;
}

function fmtSignedPct(frac, digits = 1) {
  if (!Number.isFinite(frac)) return "—";
  const sign = frac >= 0 ? "+" : "";
  return `${sign}${(frac * 100).toFixed(digits)}%`;
}

function fmtNum(v, digits = 2) {
  if (!Number.isFinite(v)) return "—";
  return v.toFixed(digits);
}

function toBigIntNs(ts) {
  if (ts === null || ts === undefined || ts === "") return 0n;
  try {
    return typeof ts === "bigint" ? ts : BigInt(String(ts));
  } catch {
    return 0n;
  }
}

function datasetKeyForPreset(presetId) {
  return presetId === "tradfi_dual_momentum" ? "tradfi_etfs_real" : "crypto_spot_real";
}

function isCryptoPreset(strategy = state.strategy) {
  return strategy?.id !== "tradfi_dual_momentum";
}

function activeAccountForPreset() {
  return isCryptoPreset() ? state.account : null;
}

function isSpotOrEtfSymbol(symbol) {
  if (!symbol) return true;
  if (symbol.endsWith("-USD") || ["BTC-SPOT", "USDC", "SHY", "SPY", "QQQ", "EFA", "TLT", "GLD"].includes(symbol)) {
    return true;
  }
  const venue =
    (state.strategy?.venues || []).find((v) => v.symbol === symbol) ||
    (state.venues || []).find((v) => v.symbol === symbol);
  return venue?.asset_class === "crypto_spot" || venue?.asset_class === "etf" || venue?.asset_class === "equity";
}

function regimeColorFor(name) {
  const key = String(name || "").toLowerCase();
  if (ENGINE_REGIME_COLORS[key]) return ENGINE_REGIME_COLORS[key];
  if (key.includes("halt") || key.includes("kill")) return "rgba(255, 59, 92, 0.13)";
  if (key.includes("crash") || key.includes("shield") || key.includes("drawdown")) return "rgba(232, 93, 93, 0.10)";
  if (key.includes("defens") || key.includes("euphoria") || key.includes("chop")) return "rgba(240, 169, 67, 0.08)";
  if (key.includes("accum")) return "rgba(91, 155, 213, 0.08)";
  if (key.includes("risk_on") || key.includes("bull") || key.includes("recovery")) return "rgba(46, 196, 182, 0.07)";
  return "rgba(111, 135, 148, 0.05)";
}

/**
 * Group consecutive equal `EquityPoint.regime` values into clean spans.
 */
function buildEngineRegimeSpans(equityCurve) {
  if (!Array.isArray(equityCurve) || equityCurve.length === 0) return [];
  const hasRegime = equityCurve.some((p) => Boolean(p.regime));
  if (!hasRegime) return [];
  const spans = [];
  let start = 0;
  let cur = equityCurve[0].regime || "init";
  for (let i = 1; i < equityCurve.length; i += 1) {
    const r = equityCurve[i].regime || cur;
    if (r !== cur) {
      spans.push({ start, end: i, name: cur, color: regimeColorFor(cur) });
      start = i;
      cur = r;
    }
  }
  spans.push({ start, end: equityCurve.length, name: cur, color: regimeColorFor(cur) });
  return spans;
}

/**
 * Reconstruct exact per-bar positions by replaying `backtest.trades` against
 * `dataset.series` closes, reconciling terminal bar `N-1` verbatim to
 * `backtest.final_account.positions`.
 */
export function buildPositionsByBar(backtest, datasetSeries) {
  const curve = backtest?.equity_curve || [];
  const n = curve.length;
  if (n === 0) return [];

  const trades = [...(backtest?.trades || [])].sort((a, b) => {
    const ta = toBigIntNs(a.ts_ns);
    const tb = toBigIntNs(b.ts_ns);
    return ta < tb ? -1 : ta > tb ? 1 : 0;
  });

  // Prepare per-symbol bar close lookup cursors
  const symCursors = (datasetSeries || []).map((s) => ({
    symbol: s.symbol,
    bars: s.bars || [],
    idx: 0,
    lastClose: s.bars?.[0]?.close || 0,
  }));

  const qtyMap = new Map();
  const lastPriceMap = new Map();
  let tIdx = 0;
  const out = new Array(n);

  for (let i = 0; i < n; i += 1) {
    const barTs = toBigIntNs(curve[i].ts_ns);

    // Advance close price for each symbol up to bar close ts
    for (const sc of symCursors) {
      while (sc.idx < sc.bars.length && toBigIntNs(sc.bars[sc.idx].close_ts_ns) <= barTs) {
        sc.lastClose = Number(sc.bars[sc.idx].close || sc.lastClose);
        sc.idx += 1;
      }
      if (sc.lastClose > 0) {
        lastPriceMap.set(sc.symbol, sc.lastClose);
      }
    }

    // Apply all trades executed on or before this bar close
    while (tIdx < trades.length && toBigIntNs(trades[tIdx].ts_ns) <= barTs) {
      const tr = trades[tIdx];
      const delta = tr.side === "buy" ? Number(tr.qty || 0) : -Number(tr.qty || 0);
      const nextQty = (qtyMap.get(tr.symbol) || 0) + delta;
      if (Math.abs(nextQty) < 1e-10) qtyMap.delete(tr.symbol);
      else qtyMap.set(tr.symbol, nextQty);
      if (Number(tr.fill_price) > 0) {
        lastPriceMap.set(tr.symbol, Number(tr.fill_price));
      }
      tIdx += 1;
    }

    const posList = [];
    for (const [symbol, qty] of qtyMap.entries()) {
      const mark = lastPriceMap.get(symbol) || 0;
      posList.push({
        symbol,
        qty,
        mark_price: mark,
        notional: qty * mark,
      });
    }
    posList.sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional));
    out[i] = posList;
  }

  // Reconcile terminal bar exactly to Blood final_account.positions
  if (Array.isArray(backtest?.final_account?.positions)) {
    out[n - 1] = backtest.final_account.positions
      .map((p) => ({
        symbol: p.symbol,
        qty: Number(p.qty || 0),
        mark_price: Number(p.mark_price || 0),
        notional: Number(p.notional || 0),
      }))
      .filter((p) => Math.abs(p.qty) > 1e-10)
      .sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional));
  }

  return out;
}

function activeRegimeList() {
  if (state.engineRun?.regimes?.length) return state.engineRun.regimes;
  if (state.engineRegimes.length) return state.engineRegimes;
  return REGIME_META[state.dataset?.name] || [];
}

function activeRegimeAt(idx) {
  const pt = state.engineRun?.backtest?.equity_curve?.[idx];
  if (pt?.regime) return pt.regime;
  const list = activeRegimeList();
  for (const r of list) {
    if (idx >= r.start && idx < r.end) return r.name;
  }
  return "—";
}

function validateStrategySpec(obj) {
  const errors = [];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return ["Root must be a JSON object."];
  }
  for (const k of REQUIRED_STRATEGY_KEYS) {
    if (!(k in obj)) errors.push(`Missing required field: ${k}`);
  }
  if (obj.schema_version !== "1.0") {
    errors.push(`schema_version must be "1.0" (got ${JSON.stringify(obj.schema_version)})`);
  }
  if (!Array.isArray(obj.sleeves) || obj.sleeves.length === 0) {
    errors.push("sleeves must be a non-empty array.");
  }
  if (!obj.risk || typeof obj.risk !== "object") {
    errors.push("risk must be an object.");
  } else {
    for (const k of REQUIRED_RISK_KEYS) {
      if (typeof obj.risk[k] !== "number" || !Number.isFinite(obj.risk[k])) {
        errors.push(`risk.${k} must be a finite number.`);
      }
    }
  }
  if (!Array.isArray(obj.venues)) {
    errors.push("venues must be an array.");
  }
  return errors;
}

function updateModeUI(mode, detail) {
  el["mode-pill"].dataset.mode = mode;
  if (mode === "http_ws") {
    el["mode-text"].textContent = "Blood HTTP/WS";
    el["disconnect-banner"].hidden = true;
    el["gauges-tag"].textContent = "Live engine";
    el["gauges-tag"].className = "panel-tag live";
    el["hero-tag"].textContent = "Blood BacktestResult";
    el["hero-tag"].className = "panel-tag live";
  } else if (mode === "wasm") {
    el["mode-text"].textContent = "Blood Wasm · client-side";
    el["disconnect-banner"].hidden = true;
    el["gauges-tag"].textContent = "Live Wasm";
    el["gauges-tag"].className = "panel-tag live";
    el["hero-tag"].textContent = "Blood Wasm output";
    el["hero-tag"].className = "panel-tag live";
  } else {
    el["mode-text"].textContent = "Data Inspector (no engine)";
    el["disconnect-banner"].hidden = false;
    el["gauges-tag"].textContent = "Inspector preview";
    el["gauges-tag"].className = "panel-tag preview";
    el["hero-tag"].textContent = "Real bars only — no backtest";
    el["hero-tag"].className = "panel-tag preview";
  }
  el["mode-pill"].title = detail || "";
}

function syncControlsFromStrategy() {
  const risk = state.strategy?.risk || {};
  const mrFloor = Number.isFinite(risk.margin_ratio_floor) ? risk.margin_ratio_floor : 0.5;
  const hwmHalt = Number.isFinite(risk.max_drawdown_halt_frac) ? risk.max_drawdown_halt_frac : 0.25;
  const kill = Boolean(risk.kill_switch);

  el["mr-floor-slider"].value = String(mrFloor);
  el["mr-floor-val"].textContent = mrFloor.toFixed(2);
  el["hwm-halt-slider"].value = String(hwmHalt);
  el["hwm-halt-val"].textContent = `${Math.round(hwmHalt * 100)}%`;
  el["kill-switch-toggle"].checked = kill;
  el["kill-row"].classList.toggle("active", kill);
  el["brake-panel"].classList.toggle("kill-armed", kill);

  el["strategy-editor"].value = JSON.stringify(state.strategy, null, 2);
}

function renderRegimeStrip() {
  const total = Math.max(1, state.totalBars);
  const regs = activeRegimeList();
  const frag = document.createDocumentFragment();
  for (const r of regs) {
    const seg = document.createElement("div");
    const widthPct = ((Math.min(r.end, total) - Math.max(r.start, 0)) / total) * 100;
    seg.style.width = `${Math.max(0, widthPct)}%`;
    // Slightly stronger tint on the compact 12px scrubber strip for readability
    seg.style.background = r.color.replace(/0\.\d+\)$/, "0.38)");
    seg.title = `${r.name} (bars ${r.start}–${r.end - 1})`;
    frag.appendChild(seg);
  }
  el["regime-strip"].innerHTML = "";
  el["regime-strip"].appendChild(frag);
}

function computeBarSeriesIndex() {
  const seriesList = state.dataset?.series || [];
  if (!seriesList.length) return { length: 0 };
  return { length: (seriesList[0].bars || []).length };
}

function normLiqFrac(rawVal, fallback) {
  if (!Number.isFinite(rawVal)) return fallback;
  const f = rawVal > 1.5 ? rawVal / 100 : rawVal;
  return Math.max(0, Math.min(1, f));
}

function buildFrameMetrics(idx) {
  const risk = state.strategy?.risk || {};
  const mrFloor = Number.isFinite(risk.margin_ratio_floor) ? risk.margin_ratio_floor : 0.5;
  const minLiqBuf = Number.isFinite(risk.min_liq_buffer_frac) ? risk.min_liq_buffer_frac : 0.2;
  const hwmHalt = Number.isFinite(risk.max_drawdown_halt_frac) ? risk.max_drawdown_halt_frac : 0.25;
  const kill = Boolean(risk.kill_switch);
  const maxGrossLev = Number.isFinite(risk.max_gross_leverage) ? risk.max_gross_leverage : 1.0;

  const bt = state.engineRun?.backtest || null;
  if (bt && Array.isArray(bt.equity_curve) && bt.equity_curve.length > 0) {
    const i = Math.max(0, Math.min(idx, bt.equity_curve.length - 1));
    const pt = bt.equity_curve[i];
    let peak = bt.initial_equity || pt.equity;
    for (let k = 0; k <= i; k += 1) {
      if (bt.equity_curve[k].equity > peak) peak = bt.equity_curve[k].equity;
    }
    const dd = Number.isFinite(pt.drawdown_frac) ? pt.drawdown_frac : 0;
    const isTerminal = i === bt.equity_curve.length - 1;
    const planAtBar = state.engineRun?.plans_by_bar?.[i] || (isTerminal ? state.engineRun?.plan : null) || state.engineRun?.plan || null;
    const positions = state.positionsByBar[i] || [];
    const hasPerps =
      (Number.isFinite(pt.long_perp_frac) && pt.long_perp_frac > 1e-6) ||
      (Number.isFinite(pt.short_perp_frac) && pt.short_perp_frac > 1e-6) ||
      positions.some((p) => !isSpotOrEtfSymbol(p.symbol));

    // Prefer per-bar EquityPoint telemetry emitted by Blood engine!
    const rawMr = Number.isFinite(pt.margin_ratio)
      ? pt.margin_ratio
      : Number.isFinite(planAtBar?.risk_gauges?.margin_ratio)
        ? planAtBar.risk_gauges.margin_ratio
        : hasPerps
          ? Math.max(0.15, 0.9 - pt.gross_leverage * 0.2)
          : 1.0;
    const mr = Math.max(0, Math.min(1, rawMr));
    const liq = normLiqFrac(
      Number.isFinite(pt.liq_buffer_pct) ? pt.liq_buffer_pct : planAtBar?.risk_gauges?.liq_buffer_pct,
      hasPerps ? Math.max(0, Math.min(1, mr - 0.1)) : 1.0
    );

    let status;
    if (kill) {
      status = "KILL_SWITCH";
    } else if (isTerminal && planAtBar?.risk_gauges?.health_status) {
      status = String(planAtBar.risk_gauges.health_status);
    } else if (dd >= hwmHalt || pt.regime === "halted") {
      status = "HALTED";
    } else if (
      (hasPerps && (mr < mrFloor || liq < minLiqBuf)) ||
      dd >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5) ||
      pt.gross_leverage > maxGrossLev + 0.005
    ) {
      status = "THROTTLED";
    } else {
      status = "HEALTHY";
    }

    return {
      source: "engine",
      date: nsToIsoDate(pt.ts_ns),
      regime: pt.regime || activeRegimeAt(i),
      equity: pt.equity,
      initialEquity: bt.initial_equity,
      peakEquity: peak,
      returnFrac: pt.equity / (bt.initial_equity || 1) - 1,
      drawdownFrac: dd,
      sharpe: bt.metrics?.sharpe ?? null,
      grossLev: pt.gross_leverage ?? 0,
      netExp: pt.net_leverage ?? 0,
      marginRatio: mr,
      liqBufferFrac: liq,
      status,
      mrFloor,
      minLiqBuf,
      hwmHalt,
      kill,
      pt,
      positions,
      plan: planAtBar,
    };
  }

  // Disconnected inspector mode: real dataset closes & account_sample.json
  const seriesList = state.dataset?.series || [];
  const primary = seriesList[0];
  const bars = primary?.bars || [];
  const i = Math.max(0, Math.min(idx, Math.max(0, bars.length - 1)));
  const b0 = bars[0]?.close || 1;
  const bi = bars[i]?.close || b0;
  let peakClose = b0;
  for (let k = 0; k <= i; k += 1) {
    if (bars[k].close > peakClose) peakClose = bars[k].close;
  }
  const ddFrac = peakClose > 0 ? Math.max(0, (peakClose - bi) / peakClose) : 0;
  const acct = activeAccountForPreset();
  const positions = acct?.positions || [];
  const mrBase = Number.isFinite(acct?.margin_ratio) ? acct.margin_ratio : 1.0;
  const netPos = positions.reduce((a, p) => a + (p.notional || 0), 0);
  const grossAll = positions.reduce((a, p) => a + Math.abs(p.notional || 0), 0);
  const equityBase = acct?.equity || 100000;
  const hasPerps = positions.some((p) => !isSpotOrEtfSymbol(p.symbol));
  const mr = hasPerps ? Math.max(0.1, Math.min(1, mrBase * (1 - ddFrac * 0.9))) : 1.0;
  const liq = hasPerps ? Math.max(0, Math.min(1, (mr - 0.12) * 0.85)) : 1.0;
  const status = kill
    ? "KILL_SWITCH"
    : ddFrac >= hwmHalt
      ? "HALTED"
      : (hasPerps && (mr < mrFloor || liq < minLiqBuf)) || ddFrac >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5)
        ? "THROTTLED"
        : "HEALTHY";

  return {
    source: "inspector",
    date: bars[i] ? nsToIsoDate(bars[i].close_ts_ns) : "—",
    regime: activeRegimeAt(i),
    primarySymbol: primary?.symbol || "INDEX",
    equity: bi,
    initialEquity: b0,
    peakEquity: peakClose,
    returnFrac: bi / b0 - 1,
    drawdownFrac: ddFrac,
    sharpe: null,
    grossLev: grossAll / Math.max(equityBase, 1),
    netExp: netPos / Math.max(equityBase, 1),
    marginRatio: mr,
    liqBufferFrac: liq,
    status,
    mrFloor,
    minLiqBuf,
    hwmHalt,
    kill,
    pt: null,
    positions,
    plan: null,
  };
}

function renderGauges(m) {
  el["health-badge"].dataset.status = m.status;
  el["health-text"].textContent = m.status;

  el["g-mr-val"].textContent = m.marginRatio.toFixed(2);
  el["g-mr-fill"].style.width = `${Math.max(0, Math.min(100, m.marginRatio * 100))}%`;
  el["g-mr-fill"].style.background =
    m.marginRatio < m.mrFloor ? "var(--coral)" : m.marginRatio < m.mrFloor + 0.1 ? "var(--amber)" : "var(--vagal)";
  el["g-mr-mark"].style.left = `${Math.max(0, Math.min(100, m.mrFloor * 100))}%`;
  el["g-mr-floor-note"].textContent = `floor ${m.mrFloor.toFixed(2)}`;

  el["g-liq-val"].textContent = fmtPct(m.liqBufferFrac, 1);
  el["g-liq-fill"].style.width = `${Math.max(0, Math.min(100, m.liqBufferFrac * 100))}%`;
  el["g-liq-fill"].style.background =
    m.liqBufferFrac < m.minLiqBuf ? "var(--coral)" : m.liqBufferFrac < m.minLiqBuf + 0.1 ? "var(--amber)" : "var(--vagal)";
  el["g-liq-mark"].style.left = `${Math.max(0, Math.min(100, m.minLiqBuf * 100))}%`;
  el["g-liq-floor-note"].textContent = `min ${Math.round(m.minLiqBuf * 100)}%`;

  el["g-dd-val"].textContent = fmtPct(m.drawdownFrac, 1);
  const ddScalePct = Math.max(0, Math.min(100, (m.drawdownFrac / 0.5) * 100));
  el["g-dd-fill"].style.width = `${ddScalePct}%`;
  el["g-dd-fill"].style.background =
    m.drawdownFrac >= m.hwmHalt
      ? "var(--coral)"
      : m.drawdownFrac >= m.hwmHalt * 0.55
        ? "var(--amber)"
        : "var(--vagal)";
  el["g-dd-mark"].style.left = `${Math.max(0, Math.min(100, (m.hwmHalt / 0.5) * 100))}%`;
  el["g-dd-halt-note"].textContent = `halt ${Math.round(m.hwmHalt * 100)}%`;

  el["g-gross-lev"].textContent = `${m.grossLev.toFixed(2)}×`;
  el["g-net-exp"].textContent = `${m.netExp >= 0 ? "+" : ""}${m.netExp.toFixed(2)}×`;
}

function renderKpis(m) {
  if (m.source === "engine") {
    el["kpi-1-label"].textContent = "Equity";
    el["kpi-1-val"].textContent = fmtUsd(m.equity);
    el["kpi-2-label"].textContent = "Total return";
    el["kpi-2-val"].textContent = fmtSignedPct(m.returnFrac, 1);
    el["kpi-2-val"].style.color = m.returnFrac >= 0 ? "var(--vagal)" : "var(--coral)";
    el["kpi-3-label"].textContent = "Drawdown";
    el["kpi-3-val"].textContent = fmtPct(m.drawdownFrac, 1);
    el["kpi-3-val"].style.color = m.drawdownFrac >= m.hwmHalt ? "var(--coral)" : "var(--ink-primary)";
    el["kpi-4-label"].textContent = "Sharpe (Blood)";
    el["kpi-4-val"].textContent = m.sharpe === null ? "—" : fmtNum(m.sharpe, 2);
    el["kpi-5-label"].textContent = "HWM";
    el["kpi-5-val"].textContent = fmtUsd(m.peakEquity);
  } else {
    el["kpi-1-label"].textContent = `${m.primarySymbol} close`;
    el["kpi-1-val"].textContent = m.equity >= 1000 ? fmtUsd(m.equity) : fmtNum(m.equity, 2);
    el["kpi-2-label"].textContent = `${m.primarySymbol} return`;
    el["kpi-2-val"].textContent = fmtSignedPct(m.returnFrac, 1);
    el["kpi-2-val"].style.color = m.returnFrac >= 0 ? "var(--vagal)" : "var(--coral)";
    el["kpi-3-label"].textContent = "Asset drawdown";
    el["kpi-3-val"].textContent = fmtPct(m.drawdownFrac, 1);
    el["kpi-3-val"].style.color = m.drawdownFrac >= m.hwmHalt ? "var(--coral)" : "var(--ink-primary)";
    el["kpi-4-label"].textContent = "Sharpe (engine)";
    el["kpi-4-val"].textContent = "—";
    el["kpi-5-label"].textContent = "Asset peak";
    el["kpi-5-val"].textContent = m.peakEquity >= 1000 ? fmtUsd(m.peakEquity) : fmtNum(m.peakEquity, 2);
  }
}

function getChartSeriesList() {
  const bt = state.engineRun?.backtest;
  const lines = [];
  let ddSeries = [];
  let dates = [];
  let total = 0;
  let initialEq = 100000;

  if (bt && Array.isArray(bt.equity_curve) && bt.equity_curve.length > 0) {
    total = bt.equity_curve.length;
    initialEq = bt.initial_equity || bt.equity_curve[0].equity || 100000;
    dates = bt.equity_curve.map((p) => nsToIsoDate(p.ts_ns));
    ddSeries = bt.equity_curve.map((p) => Number(p.drawdown_frac || 0));

    lines.push({
      id: "strategy",
      name: "Strategy Equity",
      color: "#2ec4b6",
      width: 2.25,
      style: "solid",
      fillArea: true,
      raw: bt.equity_curve.map((p) => Number(p.equity)),
    });

    const primCurve = bt.benchmark_primary_curve;
    if (Array.isArray(primCurve) && primCurve.length === total) {
      const primLabel = bt.benchmark_primary_symbol ? `${bt.benchmark_primary_symbol} B&H` : "Primary B&H";
      lines.push({
        id: "primary_bm",
        name: primLabel,
        color: "#f0a943",
        width: 1.5,
        style: "dashed",
        dash: [5, 4],
        raw: primCurve.map((v) => Number(v)),
      });
    }

    const ewCurve = bt.benchmark_ew_curve;
    if (Array.isArray(ewCurve) && ewCurve.length === total) {
      lines.push({
        id: "ew_bm",
        name: "EW Universe",
        color: "#6fa8dc",
        width: 1.4,
        style: "dotted",
        dash: [2, 3],
        raw: ewCurve.map((v) => Number(v)),
      });
    }

    const cmpBt = state.compareRun?.backtest;
    if (cmpBt && Array.isArray(cmpBt.equity_curve) && cmpBt.equity_curve.length === total) {
      const cmpPreset = state.presets.find((p) => p.id === state.comparePresetId);
      const cmpLabel = cmpPreset ? `B: ${cmpPreset.name.replace(/^(Classic|Fail Case)\s*·\s*/, "")}` : "Strategy B";
      lines.push({
        id: "compare_b",
        name: cmpLabel,
        color: "#a78bfa",
        width: 1.9,
        style: "solid",
        raw: cmpBt.equity_curve.map((p) => Number(p.equity)),
        ddRaw: cmpBt.equity_curve.map((p) => Number(p.drawdown_frac || 0)),
      });
    }
  } else {
    const seriesList = state.dataset?.series || [];
    if (!seriesList.length) return { lines: [], ddSeries: [], dates: [], total: 0, initialEq: 100, isEngine: false };
    total = seriesList[0].bars.length;
    initialEq = 100;
    dates = seriesList[0].bars.map((b) => nsToIsoDate(b.close_ts_ns));
    const palette =
      state.dataset?.name === "tradfi_etfs_real"
        ? [
            { id: "p0", sym: "SPY", color: "#2ec4b6", style: "solid", dash: null, fillArea: true },
            { id: "p1", sym: "GLD", color: "#f0a943", style: "dashed", dash: [5, 4] },
            { id: "p2", sym: "TLT", color: "#6fa8dc", style: "dotted", dash: [2, 3] },
          ]
        : [
            { id: "p0", sym: "BTC-USD", color: "#2ec4b6", style: "solid", dash: null, fillArea: true },
            { id: "p1", sym: "ETH-USD", color: "#f0a943", style: "dashed", dash: [5, 4] },
            { id: "p2", sym: "SOL-USD", color: "#6fa8dc", style: "dotted", dash: [2, 3] },
          ];
    for (const item of palette) {
      const s = seriesList.find((x) => x.symbol === item.sym);
      if (!s) continue;
      const base = s.bars[0].close || 1;
      lines.push({
        id: item.id,
        name: `${s.symbol} (idx 100)`,
        color: item.color,
        width: item.fillArea ? 2.1 : 1.4,
        style: item.style,
        dash: item.dash,
        fillArea: Boolean(item.fillArea),
        raw: s.bars.map((b) => (b.close / base) * 100),
      });
    }
    const pBars = seriesList[0].bars;
    let peak = pBars[0].close;
    ddSeries = pBars.map((b) => {
      if (b.close > peak) peak = b.close;
      return peak > 0 ? (peak - b.close) / peak : 0;
    });
  }

  return { lines, ddSeries, dates, total, initialEq, isEngine: Boolean(bt) };
}

function renderLegendChips(lines) {
  const frag = document.createDocumentFragment();
  for (const ln of lines) {
    const btn = document.createElement("button");
    btn.type = "button";
    const off = state.hiddenSeries.has(ln.id);
    btn.className = `legend-chip legend-item${off ? " off" : ""}`;
    btn.dataset.seriesId = ln.id;
    const swCls = ln.style === "dashed" ? "swatch dashed" : ln.style === "dotted" ? "swatch dotted" : "swatch";
    btn.innerHTML = `<span class="${swCls}" style="color:${ln.color};${ln.style === "solid" ? `background:${ln.color}` : ""}"></span>${ln.name}`;
    btn.addEventListener("click", () => {
      if (state.hiddenSeries.has(ln.id)) state.hiddenSeries.delete(ln.id);
      else state.hiddenSeries.add(ln.id);
      renderEquityChart();
    });
    frag.appendChild(btn);
  }
  const ddChip = document.createElement("span");
  ddChip.className = "legend-item";
  ddChip.style.marginLeft = "6px";
  ddChip.style.fontSize = "11px";
  ddChip.style.color = "var(--ink-muted)";
  ddChip.innerHTML = `<span class="swatch" style="background:rgba(232,93,93,0.65);height:6px"></span>Underwater Drawdown`;
  frag.appendChild(ddChip);

  el["chart-legend"].innerHTML = "";
  el["chart-legend"].appendChild(frag);
}

function hideTooltip() {
  if (el["chart-tooltip"]) el["chart-tooltip"].hidden = true;
}

function updateTooltip(hi, xPx, width, data) {
  const tt = el["chart-tooltip"];
  if (!tt || hi === null || hi < 0 || hi >= data.total) {
    hideTooltip();
    return;
  }

  const bt = state.engineRun?.backtest;
  const pt = bt?.equity_curve?.[hi] || null;
  const dateStr = data.dates[hi] || "—";
  const regStr = pt?.regime || activeRegimeAt(hi);
  const stratLine = data.lines[0];
  const eqVal = stratLine ? stratLine.raw[hi] : 0;
  const retFrac = data.initialEq > 0 ? eqVal / data.initialEq - 1 : 0;
  const ddFrac = data.ddSeries[hi] || 0;

  let alphaHtml = "";
  const primLine = data.lines.find((l) => l.id === "primary_bm");
  if (primLine) {
    const bmRet = data.initialEq > 0 ? primLine.raw[hi] / data.initialEq - 1 : 0;
    const alpha = retFrac - bmRet;
    const aColor = alpha >= 0 ? "var(--vagal)" : "var(--coral)";
    alphaHtml = `<div class="tt-row"><span class="tt-label">Alpha vs ${primLine.name.replace(" B&H", "")}</span><span style="color:${aColor}">${fmtSignedPct(alpha, 1)}</span></div>`;
  }
  const cmpLine = data.lines.find((l) => l.id === "compare_b");
  if (cmpLine && !state.hiddenSeries.has("compare_b")) {
    const bVal = cmpLine.raw[hi];
    const bRet = data.initialEq > 0 ? bVal / data.initialEq - 1 : 0;
    alphaHtml += `<div class="tt-row"><span class="tt-label" style="color:#c4b5fd">${cmpLine.name}</span><span style="color:#c4b5fd">${fmtUsd(bVal)} (${fmtSignedPct(bRet, 1)})</span></div>`;
  }

  let extraRows = "";
  if (pt) {
    const mr = Number.isFinite(pt.margin_ratio) ? pt.margin_ratio.toFixed(2) : "—";
    const gl = Number.isFinite(pt.gross_leverage) ? `${pt.gross_leverage.toFixed(2)}×` : "—";
    extraRows += `<div class="tt-row"><span class="tt-label">Margin ratio / Gross</span><span>${mr} · ${gl}</span></div>`;
  }

  let holdingsHtml = "";
  const posList = state.positionsByBar[hi];
  if (data.isEngine && Array.isArray(posList) && posList.length > 0) {
    const eqDenom = Math.max(1, pt?.equity || data.initialEq);
    const topStr = posList
      .slice(0, 4)
      .map((p) => {
        const w = (p.notional / eqDenom) * 100;
        const sign = w >= 0 ? "+" : "";
        return `${p.symbol.replace("-PERP", "")} ${sign}${w.toFixed(0)}%`;
      })
      .join(" · ");
    holdingsHtml = `<div class="tt-holdings">${topStr}</div>`;
  }

  tt.innerHTML = `
    <div class="tt-head">
      <span class="tt-date">${dateStr}</span>
      <span class="tt-regime">${regStr}</span>
    </div>
    <div class="tt-row"><span class="tt-label">${data.isEngine ? "Equity" : "Index"}</span><span>${data.isEngine ? fmtUsd(eqVal) : eqVal.toFixed(1)} (${fmtSignedPct(retFrac, 1)})</span></div>
    ${alphaHtml}
    <div class="tt-row"><span class="tt-label">Drawdown</span><span style="color:${ddFrac > 0.005 ? "var(--coral)" : "var(--ink-secondary)"}">${ddFrac > 0 ? "-" : ""}${fmtPct(ddFrac, 2)}</span></div>
    ${extraRows}
    ${holdingsHtml}
  `;
  tt.hidden = false;
  const ttW = tt.offsetWidth || 240;
  const flipLeft = xPx + 18 + ttW > width - 14;
  const left = flipLeft ? Math.max(10, xPx - ttW - 14) : Math.min(width - ttW - 10, xPx + 16);
  tt.style.left = `${left.toFixed(0)}px`;
  tt.style.top = "14px";
}

function renderEquityChart() {
  const canvas = el["equity-canvas"];
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(360, Math.floor(rect.width));
  const height = Math.max(300, Math.floor(rect.height));
  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const data = getChartSeriesList();
  renderLegendChips(data.lines);
  if (data.total < 2 || !data.lines.length) {
    hideTooltip();
    return;
  }

  const pad = CHART_PAD;
  const plotW = width - pad.l - pad.r;
  const usableH = height - pad.t - pad.b - pad.gap;
  const topH = Math.round(usableH * 0.72);
  const botTop = pad.t + topH + pad.gap;
  const botH = usableH - topH;

  const isLog = state.chartScale === "log";
  const isPct = state.chartUnit === "pct";
  const visibleLines = data.lines.filter((ln) => !state.hiddenSeries.has(ln.id));

  const transformVal = (v) => {
    const safe = Math.max(1e-6, v);
    if (isLog) return Math.log10(safe / data.initialEq);
    if (isPct) return safe / data.initialEq - 1;
    return v;
  };
  const formatAxisVal = (tv) => {
    if (isLog) {
      const mult = Math.pow(10, tv);
      if (isPct) return fmtSignedPct(mult - 1, 0);
      return data.isEngine ? fmtUsd(mult * data.initialEq) : (mult * 100).toFixed(0);
    }
    if (isPct) return fmtSignedPct(tv, 0);
    return data.isEngine ? fmtUsd(tv) : tv.toFixed(0);
  };

  // X mapping
  const xOf = (i) => pad.l + (i / (data.total - 1)) * plotW;

  // ── Regime bands across top pane (plus ultra-soft tint on bottom pane) ──
  const regs = activeRegimeList();
  for (const r of regs) {
    const x0 = xOf(Math.max(0, r.start));
    const x1 = xOf(Math.min(data.total - 1, Math.max(r.start + 1, r.end - 1)));
    const rw = Math.max(1, x1 - x0);
    ctx.fillStyle = r.color;
    ctx.fillRect(x0, pad.t, rw, topH);
    ctx.fillStyle = r.color.replace(/0\.\d+\)$/, "0.04)");
    ctx.fillRect(x0, botTop, rw, botH);
    if (rw >= 62) {
      ctx.font = '10px "Inter", system-ui, sans-serif';
      ctx.fillStyle = "rgba(180, 204, 218, 0.56)";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(r.name.replace(/_/g, " "), x0 + rw / 2, pad.t - 5);
    }
  }

  // ── Top Pane Y scale ──
  let yMin = Infinity;
  let yMax = -Infinity;
  const activeForScale = visibleLines.length ? visibleLines : [data.lines[0]];
  for (const ln of activeForScale) {
    for (const rv of ln.raw) {
      const tv = transformVal(rv);
      if (tv < yMin) yMin = tv;
      if (tv > yMax) yMax = tv;
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
    yMin = 0;
    yMax = 1;
  }
  const yPad = (yMax - yMin) * 0.08;
  yMin -= yPad;
  yMax += yPad;
  const yOfTop = (tv) => pad.t + topH - ((tv - yMin) / (yMax - yMin)) * topH;

  // Top pane gridlines & labels
  ctx.strokeStyle = "rgba(111, 135, 148, 0.13)";
  ctx.lineWidth = 1;
  ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#7b94a2";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let g = 0; g <= 4; g += 1) {
    const tv = yMin + ((yMax - yMin) * g) / 4;
    const y = yOfTop(tv);
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    ctx.fillText(formatAxisVal(tv), pad.l - 8, y);
  }

  // Subtle pane border lines
  ctx.strokeStyle = "rgba(43, 68, 83, 0.55)";
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t + topH);
  ctx.lineTo(width - pad.r, pad.t + topH);
  ctx.moveTo(pad.l, botTop);
  ctx.lineTo(width - pad.r, botTop);
  ctx.stroke();

  // Baseline (initial equity / 0% return)
  const baseTv = transformVal(data.initialEq);
  if (baseTv > yMin && baseTv < yMax) {
    const by = yOfTop(baseTv);
    ctx.save();
    ctx.strokeStyle = "rgba(167, 186, 197, 0.24)";
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, by);
    ctx.lineTo(width - pad.r, by);
    ctx.stroke();
    ctx.restore();
  }

  // Draw curves (active played bright, future slightly dimmed)
  const cursor = Math.max(0, Math.min(state.barIndex, data.total - 1));
  for (const ln of visibleLines) {
    // Gradient area fill under Strategy Equity up to cursor
    if (ln.fillArea && cursor > 0) {
      const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + topH);
      grad.addColorStop(0, "rgba(46, 196, 182, 0.19)");
      grad.addColorStop(1, "rgba(46, 196, 182, 0.01)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xOf(0), pad.t + topH);
      for (let i = 0; i <= cursor; i += 1) {
        ctx.lineTo(xOf(i), yOfTop(transformVal(ln.raw[i])));
      }
      ctx.lineTo(xOf(cursor), pad.t + topH);
      ctx.closePath();
      ctx.fill();
    }

    ctx.save();
    ctx.strokeStyle = ln.color;
    ctx.lineWidth = ln.width;
    if (ln.dash) ctx.setLineDash(ln.dash);

    // Future segment (muted)
    if (cursor < data.total - 1) {
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      for (let i = cursor; i < data.total; i += 1) {
        const x = xOf(i);
        const y = yOfTop(transformVal(ln.raw[i]));
        if (i === cursor) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Active played segment
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let i = 0; i <= cursor; i += 1) {
      const x = xOf(i);
      const y = yOfTop(transformVal(ln.raw[i]));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ── Bottom Pane: Dedicated Underwater Drawdown (%) ──
  const cmpLineForDd = data.lines.find((l) => l.id === "compare_b" && !state.hiddenSeries.has("compare_b"));
  const haltFrac = Number.isFinite(state.strategy?.risk?.max_drawdown_halt_frac)
    ? state.strategy.risk.max_drawdown_halt_frac
    : 0.25;
  const maxDd = Math.max(0.05, ...data.ddSeries, ...(cmpLineForDd?.ddRaw || []));
  const ddCeil = Math.min(1.0, Math.max(maxDd * 1.15, haltFrac * 1.16));
  const yOfBot = (dd) => botTop + (Math.min(ddCeil, Math.max(0, dd)) / ddCeil) * botH;

  // Section label between panes
  ctx.font = '10px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7b94a2";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText("Underwater drawdown (%)", pad.l + 4, botTop - 4);

  // DD gridlines & labels
  ctx.font = '10.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const frac of [0, 0.5, 1]) {
    const ddVal = ddCeil * frac;
    const y = yOfBot(ddVal);
    ctx.strokeStyle = "rgba(111, 135, 148, 0.12)";
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    ctx.fillStyle = "#7b94a2";
    ctx.fillText(ddVal < 0.001 ? "0%" : `-${(ddVal * 100).toFixed(0)}%`, pad.l - 8, y);
  }

  // DD gradient fill & line
  const ddGrad = ctx.createLinearGradient(0, botTop, 0, botTop + botH);
  ddGrad.addColorStop(0, "rgba(232, 93, 93, 0.06)");
  ddGrad.addColorStop(1, "rgba(232, 93, 93, 0.36)");

  // Future muted DD
  if (cursor < data.total - 1) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.strokeStyle = "#e85d5d";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = cursor; i < data.total; i += 1) {
      const x = xOf(i);
      const y = yOfBot(data.ddSeries[i]);
      if (i === cursor) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Played DD fill + crisp stroke
  ctx.fillStyle = ddGrad;
  ctx.beginPath();
  ctx.moveTo(xOf(0), botTop);
  for (let i = 0; i <= cursor; i += 1) {
    ctx.lineTo(xOf(i), yOfBot(data.ddSeries[i]));
  }
  ctx.lineTo(xOf(cursor), botTop);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "#e85d5d";
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  for (let i = 0; i <= cursor; i += 1) {
    const x = xOf(i);
    const y = yOfBot(data.ddSeries[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Optional Strategy B Underwater Drawdown overlay (#a78bfa)
  if (cmpLineForDd && Array.isArray(cmpLineForDd.ddRaw)) {
    ctx.save();
    ctx.strokeStyle = "#a78bfa";
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    for (let i = 0; i <= cursor; i += 1) {
      const x = xOf(i);
      const y = yOfBot(cmpLineForDd.ddRaw[i] || 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Dashed HWM Halt threshold line
  if (haltFrac <= ddCeil) {
    const hy = yOfBot(haltFrac);
    ctx.save();
    ctx.strokeStyle = "rgba(255, 107, 129, 0.78)";
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, hy);
    ctx.lineTo(width - pad.r, hy);
    ctx.stroke();
    ctx.restore();
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#ff8fa3";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`halt -${Math.round(haltFrac * 100)}%`, width - pad.r - 4, hy - 3);
  }

  // Synchronized playback cursor line spanning BOTH panes
  const cx = xOf(cursor);
  ctx.strokeStyle = "rgba(230, 238, 242, 0.65)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, pad.t);
  ctx.lineTo(cx, pad.t + topH);
  ctx.moveTo(cx, botTop);
  ctx.lineTo(cx, botTop + botH);
  ctx.stroke();

  if (visibleLines.length > 0 && visibleLines[0].id === data.lines[0].id) {
    ctx.fillStyle = visibleLines[0].color;
    ctx.beginPath();
    ctx.arc(cx, yOfTop(transformVal(visibleLines[0].raw[cursor])), 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#e85d5d";
  ctx.beginPath();
  ctx.arc(cx, yOfBot(data.ddSeries[cursor]), 2.8, 0, Math.PI * 2);
  ctx.fill();

  // X-axis dates under bottom pane (unclipped!)
  ctx.fillStyle = "#7b94a2";
  ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
  ctx.textBaseline = "top";
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const i = Math.round(frac * (data.total - 1));
    ctx.textAlign = frac === 0 ? "left" : frac === 1 ? "right" : "center";
    ctx.fillText(data.dates[i] || "", xOf(i), botTop + botH + 8);
  }

  // Synchronized hover crosshair + rich floating HTML tooltip
  if (state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < data.total) {
    const hi = state.hoverIndex;
    const hx = xOf(hi);
    ctx.save();
    ctx.strokeStyle = "rgba(46, 196, 182, 0.5)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, pad.t);
    ctx.lineTo(hx, pad.t + topH);
    ctx.moveTo(hx, botTop);
    ctx.lineTo(hx, botTop + botH);
    ctx.stroke();
    ctx.restore();
    updateTooltip(hi, hx, width, data);
  } else {
    hideTooltip();
  }
}

function renderAllocationAndPerps(frame) {
  const bt = state.engineRun?.backtest;
  const acct = bt ? null : activeAccountForPreset();
  const pt = frame.pt;
  const positions = frame.positions || [];

  if (!bt && !acct) {
    el["alloc-tag"].textContent = "—";
    el["perp-tag"].textContent = "—";
    el["alloc-bar"].innerHTML = "";
    el["alloc-tbody"].innerHTML = "";
    el["perp-svg"].innerHTML = `<text x="210" y="98" fill="#6f8794" font-size="12" text-anchor="middle">No open perp positions</text>`;
    return;
  }

  el["alloc-tag"].textContent = bt ? `Bar ${state.barIndex + 1} · live` : "account_sample.json";
  el["perp-tag"].textContent = bt ? `Bar ${state.barIndex + 1} · live` : "account_sample.json";

  const eq = Math.max(1, bt ? pt?.equity || bt.final_equity || 100000 : acct.equity || 100000);
  let spotVal = 0;
  let longPerpVal = 0;
  let shortPerpVal = 0;
  const perps = [];

  for (const p of positions) {
    const n = Number(p.notional || 0);
    if (isSpotOrEtfSymbol(p.symbol)) {
      spotVal += Math.abs(n);
    } else {
      if (n >= 0) longPerpVal += n;
      else shortPerpVal += Math.abs(n);
      perps.push({ symbol: p.symbol, notional: n });
    }
  }

  // Prefer exact Blood EquityPoint fractions when populated
  const hasFracTelemetry =
    pt &&
    (pt.spot_frac > 0 || pt.cash_frac > 0 || pt.long_perp_frac > 0 || pt.short_perp_frac > 0);
  let freeCollateral;
  if (hasFracTelemetry) {
    spotVal = Math.max(0, Number(pt.spot_frac || 0)) * eq;
    freeCollateral = Math.max(0, Number(pt.cash_frac || 0)) * eq;
    longPerpVal = Math.max(0, Number(pt.long_perp_frac || 0)) * eq;
    shortPerpVal = Math.max(0, Number(pt.short_perp_frac || 0)) * eq;
  } else if (acct && Number.isFinite(acct.free_collateral)) {
    freeCollateral = Math.max(0, acct.free_collateral);
  } else {
    freeCollateral = perps.length > 0 ? Math.max(0, eq - spotVal - (longPerpVal + shortPerpVal) * 0.25) : Math.max(0, eq - spotVal);
  }

  const showPerpBuckets = perps.length > 0 || longPerpVal > 1 || shortPerpVal > 1;
  const cashLabel = showPerpBuckets ? "Free USDC" : "Cash";
  const spotLabel = showPerpBuckets ? "Spot" : "Spot / ETF";
  const allBuckets = [
    { key: "spot", label: spotLabel, val: spotVal, cls: "spot", color: "var(--spot)" },
    { key: "collateral", label: cashLabel, val: freeCollateral, cls: "collateral", color: "var(--collateral)" },
    { key: "long", label: "Long Perps", val: longPerpVal, cls: "long-perp", color: "var(--vagal)" },
    { key: "short", label: "Short Perps", val: shortPerpVal, cls: "short-perp", color: "var(--coral)" },
  ];
  const buckets = showPerpBuckets ? allBuckets : allBuckets.slice(0, 2);
  const denom = Math.max(1, buckets.reduce((a, b) => a + b.val, 0));

  el["alloc-bar"].innerHTML = buckets
    .map((b) => {
      const pct = (b.val / denom) * 100;
      const text = pct >= 11 ? `${pct.toFixed(0)}%` : "";
      return `<div class="alloc-seg ${b.cls}" style="width:${pct.toFixed(2)}%" title="${b.label}: ${fmtUsd(b.val)}">${text}</div>`;
    })
    .join("");

  el["alloc-tbody"].innerHTML = buckets
    .map(
      (b) => `<tr>
        <td><span class="dot-inline" style="background:${b.color}"></span>${b.label}</td>
        <td class="mono">${fmtUsd(b.val)}</td>
        <td class="mono">${((b.val / eq) * 100).toFixed(1)}%</td>
      </tr>`
    )
    .join("");

  // Diverging Long/Short Perp bars when perps exist; otherwise clean Spot Holdings bars!
  const svg = el["perp-svg"];
  if (perps.length > 0) {
    if (el["perp-heading"]) el["perp-heading"].textContent = "Perp sleeve long / short";
    const sorted = perps.sort((a, b) => b.notional - a.notional);
    const maxAbs = Math.max(1000, ...sorted.map((p) => Math.abs(p.notional)));
    const centerX = 244;
    const halfBarW = 122;
    const rowH = Math.min(26, 168 / sorted.length);
    const topY = 20;

    let out = `<line x1="${centerX}" y1="12" x2="${centerX}" y2="${topY + sorted.length * rowH + 6}" stroke="#2b4453" stroke-width="1" />`;
    out += `<text x="${centerX - 8}" y="11" fill="#f5a3a3" font-size="9.5" text-anchor="end">SHORT</text>`;
    out += `<text x="${centerX + 8}" y="11" fill="#7be3d9" font-size="9.5" text-anchor="start">LONG</text>`;

    sorted.forEach((p, idx) => {
      const y = topY + idx * rowH + 3;
      const barH = Math.max(9, rowH - 7);
      const w = (Math.abs(p.notional) / maxAbs) * halfBarW;
      const isLong = p.notional >= 0;
      const x = isLong ? centerX : centerX - w;
      const fill = isLong ? "#2ec4b6" : "#e85d5d";
      const valX = isLong ? centerX + w + 5 : centerX - w - 5;
      const anchor = isLong ? "start" : "end";
      out += `<text x="72" y="${y + barH / 2 + 3}" fill="#cfe0ea" font-size="10" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="end">${p.symbol.replace("-PERP", "")}</text>`;
      out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${fill}" opacity="0.92" />`;
      out += `<text x="${valX.toFixed(1)}" y="${y + barH / 2 + 3}" fill="${isLong ? "#7be3d9" : "#f5a3a3"}" font-size="9.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="${anchor}">${fmtUsd(p.notional)}</text>`;
    });
    svg.innerHTML = out;
    return;
  }

  if (el["perp-heading"]) el["perp-heading"].textContent = "Active spot positions";
  const spotList = positions
    .filter((p) => Math.abs(Number(p.notional || 0)) > 1)
    .sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional))
    .slice(0, 7);
  if (!spotList.length) {
    svg.innerHTML = `<text x="210" y="98" fill="#6f8794" font-size="12" text-anchor="middle">100% Cash at bar ${state.barIndex + 1}</text>`;
    return;
  }
  const maxVal = Math.max(1000, ...spotList.map((p) => Math.abs(p.notional)));
  const startX = 88;
  const maxBarW = 212;
  const rowH = Math.min(26, 168 / spotList.length);
  const topY = 18;
  let out = `<text x="${startX}" y="11" fill="#7b94a2" font-size="9.5" text-anchor="start">POSITION NOTIONAL &amp; WEIGHT</text>`;
  spotList.forEach((p, idx) => {
    const y = topY + idx * rowH + 3;
    const barH = Math.max(10, rowH - 7);
    const w = (Math.abs(p.notional) / maxVal) * maxBarW;
    const wt = ((p.notional / eq) * 100).toFixed(1);
    const label = p.symbol.replace("-USD", "");
    out += `<text x="78" y="${y + barH / 2 + 3}" fill="#cfe0ea" font-size="10.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="end">${label}</text>`;
    out += `<rect x="${startX}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="#5b9bd5" opacity="0.90" />`;
    out += `<text x="${(startX + w + 6).toFixed(1)}" y="${y + barH / 2 + 3}" fill="#bfe0fb" font-size="9.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="start">${fmtUsd(p.notional)} (${wt}%)</text>`;
  });
  svg.innerHTML = out;
}

function renderMcpt() {
  const mcpt = state.engineRun?.mcpt || null;
  const hasBins = Array.isArray(mcpt?.histogram) && mcpt.histogram.length > 0;
  const hasSamples = Array.isArray(mcpt?.null_scores_sample) && mcpt.null_scores_sample.length > 0;
  if (!mcpt || (!hasSamples && !hasBins)) {
    el["mcpt-empty"].hidden = false;
    el["mcpt-svg"].innerHTML = "";
    el["mcpt-pval"].textContent = "—";
    el["mcpt-obs"].textContent = "—";
    el["mcpt-dsr"].textContent = "—";
    el["mcpt-verdict"].textContent = "—";
    el["mcpt-verdict"].style.color = "var(--ink-primary)";
    return;
  }

  el["mcpt-empty"].hidden = true;
  el["mcpt-pval"].textContent = fmtNum(mcpt.p_value, 4);
  el["mcpt-obs"].textContent = fmtNum(mcpt.observed_score, 2);
  el["mcpt-dsr"].textContent = fmtPct(mcpt.deflated_sharpe, 1);
  el["mcpt-verdict"].textContent = mcpt.passed ? "PASS" : "REJECT";
  el["mcpt-verdict"].style.color = mcpt.passed ? "var(--vagal)" : "var(--coral)";

  const obs = mcpt.observed_score;
  let minV;
  let maxV;
  let counts;
  if (hasBins) {
    minV = Math.min(...mcpt.histogram.map((b) => b.lo ?? b.bin_low ?? 0), obs);
    maxV = Math.max(...mcpt.histogram.map((b) => b.hi ?? b.bin_high ?? 0), obs);
    counts = mcpt.histogram.map((b) => b.count);
  } else {
    const scores = mcpt.null_scores_sample;
    minV = Math.min(...scores, obs);
    maxV = Math.max(...scores, obs);
    const bins = 20;
    counts = new Array(bins).fill(0);
    const denom = Math.max(1e-9, maxV - minV);
    for (const s of scores) {
      const b = Math.min(bins - 1, Math.max(0, Math.floor(((s - minV) / denom) * bins)));
      counts[b] += 1;
    }
  }
  if (!Number.isFinite(minV)) minV = 0;
  if (!Number.isFinite(maxV) || maxV <= minV) maxV = minV + 1;
  const maxC = Math.max(1, ...counts);
  const W = 420;
  const H = 185;
  const padL = 34;
  const padR = 26;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const bw = plotW / counts.length;

  let out = "";
  for (let i = 0; i < counts.length; i += 1) {
    const h = (counts[i] / maxC) * plotH;
    const x = padL + i * bw + 1;
    const y = padT + plotH - h;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#2d4c5c" />`;
  }
  const obsFrac = Math.max(0, Math.min(1, (obs - minV) / (maxV - minV)));
  const obsX = padL + obsFrac * plotW;
  const obsAnchor = obsFrac > 0.72 ? "end" : "start";
  const obsLabelX = obsAnchor === "end" ? obsX - 5 : obsX + 5;
  out += `<line x1="${obsX.toFixed(1)}" y1="${padT}" x2="${obsX.toFixed(1)}" y2="${padT + plotH}" stroke="#2ec4b6" stroke-width="2" />`;
  out += `<text x="${obsLabelX.toFixed(1)}" y="${padT - 6}" fill="#2ec4b6" font-size="10" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="${obsAnchor}">obs ${obs.toFixed(2)}</text>`;
  out += `<text x="${padL}" y="${H - 8}" fill="#6f8794" font-size="9.5" font-family="JetBrains Mono, ui-monospace, monospace">${minV.toFixed(2)}</text>`;
  out += `<text x="${W - padR}" y="${H - 8}" fill="#6f8794" font-size="9.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="end">${maxV.toFixed(2)}</text>`;
  el["mcpt-svg"].innerHTML = out;
}

function renderExecutionTape(plan) {
  const intents = plan?.intents || [];
  if (!intents.length) {
    el["tape-tbody"].innerHTML = "";
    el["tape-empty"].hidden = false;
    el["tape-empty"].textContent = state.engineRun
      ? "ExecutionPlan has 0 intents at this bar (within drift deadband / min notional)."
      : "No ExecutionPlan emitted yet. Connect a Blood backend to inspect live Phase 1 reduce-only closes and Phase 3 opens.";
    return;
  }
  el["tape-empty"].hidden = true;
  const sorted = [...intents].sort((a, b) => Number(Boolean(b.reduce_only)) - Number(Boolean(a.reduce_only)));
  el["tape-tbody"].innerHTML = sorted
    .map((it) => {
      const isP1 = Boolean(it.reduce_only);
      const sideCls = it.side === "buy" ? "side-buy" : "side-sell";
      return `<tr>
        <td><span class="phase-pill ${isP1 ? "p1" : "p3"}">${isP1 ? "P1 reduce" : "P3 open"}</span></td>
        <td class="mono">${it.symbol}</td>
        <td class="${sideCls}">${it.side}</td>
        <td class="num mono">${Number(it.qty).toFixed(4).replace(/\.?0+$/, "")}</td>
        <td class="num mono">${fmtUsd(it.estimated_notional)}</td>
        <td class="mono" style="color:var(--ink-secondary)">${it.reason || "rebalance"}</td>
      </tr>`;
    })
    .join("");
}

function renderFrame() {
  const m = buildFrameMetrics(state.barIndex);
  el["scrubber"].max = String(Math.max(0, state.totalBars - 1));
  el["scrubber"].value = String(state.barIndex);
  el["bar-date"].textContent = m.date;
  el["bar-index"].textContent = `${state.barIndex + 1} / ${state.totalBars}`;
  el["regime-chip"].textContent = m.regime;

  renderGauges(m);
  renderKpis(m);
  renderEquityChart();
  renderCompareStrip();
  renderInstitutionalPanel();
  renderAllocationAndPerps(m);
  renderMcpt();
  renderExecutionTape(m.plan);
}

function renderCompareStrip() {
  const strip = el["compare-strip"];
  if (!strip) return;
  const aBt = state.engineRun?.backtest;
  const bBt = state.compareRun?.backtest;
  if (!aBt || !bBt || !state.comparePresetId) {
    strip.hidden = true;
    strip.innerHTML = "";
    return;
  }
  const aRet = aBt.metrics?.total_return_frac ?? 0;
  const bRet = bBt.metrics?.total_return_frac ?? 0;
  const aSr = aBt.metrics?.sharpe ?? 0;
  const bSr = bBt.metrics?.sharpe ?? 0;
  const aDd = aBt.metrics?.max_drawdown_frac ?? 0;
  const bDd = bBt.metrics?.max_drawdown_frac ?? 0;
  const aP = state.engineRun?.mcpt?.p_value;
  const bP = state.compareRun?.mcpt?.p_value;
  const pTxt = (v) => (Number.isFinite(v) ? v.toFixed(4) : "—");
  strip.innerHTML = `
    <span><strong>A vs B:</strong></span>
    <span>ΔReturn <strong style="color:${aRet - bRet >= 0 ? "var(--vagal)" : "var(--coral)"}">${fmtSignedPct(aRet - bRet, 1)}</strong></span>
    <span>ΔSharpe <strong style="color:${aSr - bSr >= 0 ? "var(--vagal)" : "var(--coral)"}">${aSr - bSr >= 0 ? "+" : ""}${(aSr - bSr).toFixed(2)}</strong></span>
    <span>ΔMDD <strong style="color:${aDd - bDd <= 0 ? "var(--vagal)" : "var(--coral)"}">${fmtSignedPct(aDd - bDd, 1)}</strong></span>
    <span>p-val: <strong>${pTxt(aP)}</strong> vs <strong>${pTxt(bP)}</strong></span>
  `;
  strip.hidden = false;
}

function renderInstitutionalPanel() {
  const bt = state.engineRun?.backtest;
  if (!bt) {
    if (el["inst-exp-bm"]) el["inst-exp-bm"].textContent = "—";
    if (el["inst-vol-bm"]) el["inst-vol-bm"].textContent = "—";
    if (el["inst-after-tax"]) el["inst-after-tax"].textContent = "—";
    if (el["inst-tax-paid"]) el["inst-tax-paid"].textContent = "—";
    if (el["dd-episodes-tbody"]) el["dd-episodes-tbody"].innerHTML = "";
    if (el["dd-episodes-empty"]) el["dd-episodes-empty"].hidden = false;
    return;
  }
  el["inst-exp-bm"].textContent = Number.isFinite(bt.benchmark_exp_matched_return_frac)
    ? fmtSignedPct(bt.benchmark_exp_matched_return_frac, 1)
    : "—";
  el["inst-vol-bm"].textContent = Number.isFinite(bt.benchmark_vol_matched_return_frac)
    ? fmtSignedPct(bt.benchmark_vol_matched_return_frac, 1)
    : "—";
  el["inst-after-tax"].textContent = Number.isFinite(bt.after_tax_return_frac)
    ? fmtSignedPct(bt.after_tax_return_frac, 1)
    : "—";
  el["inst-tax-paid"].textContent = Number.isFinite(bt.est_short_term_tax_paid)
    ? fmtUsd(bt.est_short_term_tax_paid)
    : "—";

  const eps = Array.isArray(bt.top_drawdowns) ? bt.top_drawdowns : [];
  if (!eps.length) {
    el["dd-episodes-tbody"].innerHTML = "";
    el["dd-episodes-empty"].hidden = false;
    return;
  }
  el["dd-episodes-empty"].hidden = true;
  el["dd-episodes-tbody"].innerHTML = eps
    .slice(0, 5)
    .map((ep, idx) => {
      const rec = ep.recovery_ts_ns && String(ep.recovery_ts_ns) !== "0" ? nsToIsoDate(ep.recovery_ts_ns) : "open";
      return `<tr>
        <td class="mono">${idx + 1}</td>
        <td class="mono">${nsToIsoDate(ep.peak_ts_ns)} → ${nsToIsoDate(ep.trough_ts_ns)}</td>
        <td class="mono" style="color:${rec === "open" ? "var(--amber)" : "var(--ink-secondary)"}">${rec}</td>
        <td class="num mono" style="color:var(--coral)">-${fmtPct(ep.depth_frac, 1)}</td>
        <td class="num mono">${ep.duration_bars ?? 0}</td>
      </tr>`;
    })
    .join("");
}

const VB_EDITABLE_KEYS = [
  "gate_sma_len",
  "macro_ma_len",
  "lookback_bars",
  "entry_len",
  "top_k",
  "rank_buffer_mult",
  "hysteresis_frac",
  "rsi_len",
  "oversold",
  "fast_len",
  "slow_len",
];

function renderVisualBuilder() {
  const s = state.strategy;
  if (!s || !el["vb-sleeves"]) return;
  el["vb-rebal"].value = String(s.rebalance_every_bars ?? 1);
  el["vb-slip"].value = String(s.slippage_bps ?? 0);

  const frag = document.createDocumentFragment();
  (s.sleeves || []).forEach((sl, idx) => {
    const card = document.createElement("div");
    card.className = `vb-sleeve${sl.enabled === false ? " disabled" : ""}`;
    const symsStr = (sl.symbols || []).join(", ");
    const params = Array.isArray(sl.params) ? sl.params : [];
    const shownParams = params.filter((p) => VB_EDITABLE_KEYS.includes(p.key));
    const paramsHtml = shownParams
      .map(
        (p, pi) => `<label class="vb-field">
          <span>${p.key}</span>
          <input type="number" step="any" class="mono" data-sidx="${idx}" data-pkey="${p.key}" data-pidx="${pi}" value="${p.value}" />
        </label>`
      )
      .join("");
    card.innerHTML = `
      <div class="vb-sleeve-top">
        <label><input type="checkbox" data-vb-enable="${idx}" ${sl.enabled === false ? "" : "checked"} /><span>${sl.name || sl.id}</span></label>
        <select data-vb-kind="${idx}" style="font-size:10.5px;padding:2px 5px">
          ${["breakout_donchian", "trend_ema", "mean_rev_rsi", "vol_carry", "buy_and_hold"]
            .map((k) => `<option value="${k}" ${sl.kind === k ? "selected" : ""}>${k}</option>`)
            .join("")}
        </select>
      </div>
      <div class="vb-params">
        <label class="vb-field">
          <span>weight_frac</span>
          <input type="number" min="0" max="2" step="0.05" class="mono" data-vb-weight="${idx}" value="${sl.weight_frac ?? 1}" />
        </label>
        <label class="vb-field">
          <span>symbols</span>
          <input type="text" class="mono" data-vb-syms="${idx}" value="${symsStr}" />
        </label>
        ${paramsHtml}
      </div>
    `;
    frag.appendChild(card);
  });
  el["vb-sleeves"].innerHTML = "";
  el["vb-sleeves"].appendChild(frag);
}

function readVisualBuilderIntoStrategy() {
  const s = state.strategy;
  if (!s) return;
  const reb = Math.max(1, Math.round(Number(el["vb-rebal"].value) || 1));
  const slip = Math.max(0, Number(el["vb-slip"].value) || 0);
  s.rebalance_every_bars = reb;
  s.slippage_bps = slip;

  el["vb-sleeves"].querySelectorAll("[data-vb-enable]").forEach((inp) => {
    const i = Number(inp.dataset.vbEnable);
    if (s.sleeves[i]) s.sleeves[i].enabled = Boolean(inp.checked);
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-kind]").forEach((sel) => {
    const i = Number(sel.dataset.vbKind);
    if (s.sleeves[i]) s.sleeves[i].kind = sel.value;
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-weight]").forEach((inp) => {
    const i = Number(inp.dataset.vbWeight);
    if (s.sleeves[i]) s.sleeves[i].weight_frac = Math.max(0, Number(inp.value) || 0);
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-syms]").forEach((inp) => {
    const i = Number(inp.dataset.vbSyms);
    if (s.sleeves[i]) {
      const syms = inp.value
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (syms.length) s.sleeves[i].symbols = syms;
    }
  });
  el["vb-sleeves"].querySelectorAll("[data-pkey]").forEach((inp) => {
    const i = Number(inp.dataset.sidx);
    const key = inp.dataset.pkey;
    const val = Number(inp.value);
    if (!Number.isFinite(val) || !s.sleeves[i]) return;
    const kv = (s.sleeves[i].params || []).find((p) => p.key === key);
    if (kv) kv.value = val;
  });
  el["strategy-editor"].value = JSON.stringify(s, null, 2);
}

function setBuilderTab(tab) {
  state.builderTab = tab === "json" ? "json" : "visual";
  const isVis = state.builderTab === "visual";
  el["btn-tab-visual"].classList.toggle("active", isVis);
  el["btn-tab-json"].classList.toggle("active", !isVis);
  el["visual-builder"].hidden = !isVis;
  el["json-builder"].hidden = isVis;
  if (isVis) renderVisualBuilder();
}

function stopPlayback() {
  state.playing = false;
  el["btn-play"].textContent = "Play";
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

function tickPlayback(ts) {
  if (!state.playing) return;
  if (!state.lastTickMs) state.lastTickMs = ts;
  const elapsed = ts - state.lastTickMs;
  const barsPerSec = 14 * state.speed;
  const stepMs = 1000 / barsPerSec;
  if (elapsed >= stepMs) {
    const adv = Math.max(1, Math.floor(elapsed / stepMs));
    state.lastTickMs = ts;
    if (state.barIndex + adv >= state.totalBars - 1) {
      state.barIndex = Math.max(0, state.totalBars - 1);
      renderFrame();
      stopPlayback();
      return;
    }
    state.barIndex += adv;
    renderFrame();
  }
  state.rafId = requestAnimationFrame(tickPlayback);
}

function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    return;
  }
  if (state.barIndex >= state.totalBars - 1) {
    state.barIndex = 0;
  }
  state.playing = true;
  state.lastTickMs = 0;
  el["btn-play"].textContent = "Pause";
  state.rafId = requestAnimationFrame(tickPlayback);
}

async function runActiveStrategy() {
  if (!state.strategy || !state.dataset) return;
  if (state.client.mode === "inspector") {
    state.engineRun = null;
    state.positionsByBar = [];
    state.engineRegimes = [];
    renderRegimeStrip();
    renderFrame();
    return;
  }
  el["editor-msg"].className = "editor-msg";
  el["editor-msg"].textContent = state.client.mode === "wasm" ? "Running in Blood Wasm…" : "Running on Blood engine…";
  const perms = state.mcptPerms || 200;
  const mcptCfg = state.strategy.mcpt
    ? { ...state.strategy.mcpt, permutations: perms }
    : { method: "bar_return_perm", metric: "sharpe", seed: 20260501, permutations: perms, block_size: 5, alpha: 0.05 };
  const acct = activeAccountForPreset();
  const t0 = performance.now();
  const res = await state.client.runStrategy({
    strategy: state.strategy,
    dataset: state.dataset.series,
    vgbnBytes: state.vgbnBytes,
    ...(acct ? { account: acct } : {}),
    mcpt: mcptCfg,
    kill_switch: Boolean(state.strategy.risk?.kill_switch),
  });
  const elapsedMs = Math.round(performance.now() - t0);
  if (res.result && !res.result.error && res.result.ok !== false) {
    state.engineRun = res.result;
    state.lastRunMs = elapsedMs;
    state.lastFastPath = res.fastPath || null;
    const bt = res.result.backtest;
    if (bt?.equity_curve?.length) {
      state.totalBars = bt.equity_curve.length;
      state.barIndex = Math.min(state.barIndex, state.totalBars - 1);
      state.engineRegimes = buildEngineRegimeSpans(bt.equity_curve);
      state.positionsByBar = buildPositionsByBar(bt, state.dataset.series);
    } else {
      state.engineRegimes = [];
      state.positionsByBar = [];
    }
    const modeLabel =
      res.source === "wasm"
        ? res.fastPath === "vgbn"
          ? "Blood Wasm · VGBN"
          : "Blood Wasm"
        : res.source;
    el["editor-msg"].className = "editor-msg ok";
    el["editor-msg"].textContent = `${modeLabel} · ${perms} perms in ${elapsedMs} ms`;
    if (el["vb-msg"]) {
      el["vb-msg"].className = "editor-msg ok";
      el["vb-msg"].textContent = `${modeLabel} · ${elapsedMs} ms`;
    }
    if (el["mcpt-time-badge"]) {
      el["mcpt-time-badge"].textContent = `${modeLabel} · ${perms} perms in ${elapsedMs} ms`;
    }
  } else {
    state.engineRun = null;
    state.engineRegimes = [];
    state.positionsByBar = [];
    state.lastRunMs = null;
    state.lastFastPath = null;
    el["editor-msg"].className = "editor-msg err";
    el["editor-msg"].textContent = res.result?.error || res.error || "Engine run failed";
    if (el["vb-msg"]) {
      el["vb-msg"].className = "editor-msg err";
      el["vb-msg"].textContent = res.result?.error || res.error || "Run failed";
    }
    if (el["mcpt-time-badge"]) el["mcpt-time-badge"].textContent = "";
  }
  await runCompareStrategy();
  renderRegimeStrip();
  renderFrame();
  refreshResearchLab().catch(() => {});
}

// ── Research Lab (@vagus/ui) integration ──
function getLabEl(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

function setLabStatus(msg) {
  const s = getLabEl("lab-status");
  if (s) s.textContent = msg;
}

function buildSymbolBenchmarkCurve(sym, timestamps, initialEq) {
  const series = (state.dataset?.series || []).find((s) => s.symbol === sym);
  if (!series?.bars?.length) return null;
  let bi = 0;
  let px = Number(series.bars[0].close || 1);
  const startPx = px;
  const curve = new Array(timestamps.length);
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = toBigIntNs(timestamps[i]);
    while (bi < series.bars.length && toBigIntNs(series.bars[bi].close_ts_ns) <= ts) {
      const c = Number(series.bars[bi].close || px);
      if (c > 0) px = c;
      bi += 1;
    }
    curve[i] = startPx > 0 ? initialEq * (px / startPx) : initialEq;
  }
  return curve;
}

function buildBlendedBenchmarkCurve(symWeights, timestamps, initialEq) {
  const curves = symWeights
    .map(([sym, w]) => ({ w, c: buildSymbolBenchmarkCurve(sym, timestamps, 1.0) }))
    .filter((x) => x.c);
  if (!curves.length) return null;
  const totW = curves.reduce((a, x) => a + x.w, 0) || 1;
  const out = new Array(timestamps.length);
  for (let i = 0; i < timestamps.length; i += 1) {
    let val = 0;
    for (const x of curves) val += (x.w / totW) * x.c[i];
    out[i] = initialEq * val;
  }
  return out;
}

function renderLabPickers() {
  const sBox = getLabEl("lab-strat-checks");
  const bBox = getLabEl("lab-bench-checks");
  if (!sBox || !bBox || !state.dataset) return;
  const dsKey = state.customDatasetLabel ? null : datasetKeyForPreset(state.activePresetId);
  const compatible = state.presets.filter((p) => !dsKey || datasetKeyForPreset(p.id) === dsKey);
  if (!state.labSelectedStrats.size && state.activePresetId) {
    state.labSelectedStrats.add(state.activePresetId);
  }
  sBox.innerHTML = compatible
    .map((p) => {
      const chk = state.labSelectedStrats.has(p.id) ? "checked" : "";
      return `<label class="lab-check"><input type="checkbox" data-lab-strat="${p.id}" ${chk} />${p.name}</label>`;
    })
    .join("");
  sBox.querySelectorAll("[data-lab-strat]").forEach((inp) => {
    inp.addEventListener("change", () => {
      if (inp.checked) state.labSelectedStrats.add(inp.dataset.labStrat);
      else state.labSelectedStrats.delete(inp.dataset.labStrat);
      refreshLabCompareChart();
    });
  });

  const syms = (state.dataset.series || []).map((s) => s.symbol).slice(0, 6);
  const benchOpts = [{ id: "ew", label: "Equal-Weight Basket" }];
  if (syms.length >= 2) benchOpts.push({ id: "6040", label: `60/40 (${syms[0]}/${syms[syms.length - 1]})` });
  for (const sym of syms) benchOpts.push({ id: `sym:${sym}`, label: sym });

  bBox.innerHTML = benchOpts
    .map((b) => {
      const chk = state.labSelectedBench.has(b.id) ? "checked" : "";
      return `<label class="lab-check"><input type="checkbox" data-lab-bench="${b.id}" ${chk} />${b.label}</label>`;
    })
    .join("");
  bBox.querySelectorAll("[data-lab-bench]").forEach((inp) => {
    inp.addEventListener("change", () => {
      if (inp.checked) state.labSelectedBench.add(inp.dataset.labBench);
      else state.labSelectedBench.delete(inp.dataset.labBench);
      refreshLabCompareChart();
    });
  });
}

async function refreshLabCompareChart() {
  const chart = getLabEl("lab-compare-chart");
  if (!chart || !state.engineRun?.backtest?.equity_curve?.length) return;
  const activeCurve = state.engineRun.backtest.equity_curve;
  const timestamps = activeCurve.map((p) => p.ts_ns);
  const initEq = Number(state.strategy?.initial_equity || activeCurve[0].equity || 100000);

  const strategies = [];
  for (const pid of state.labSelectedStrats) {
    if (pid === state.activePresetId && state.engineRun?.backtest) {
      strategies.push({
        id: pid,
        name: state.strategy?.name || pid,
        curve: activeCurve.map((p) => p.equity),
        metrics: state.engineRun.backtest.metrics,
      });
      continue;
    }
    let cached = state.labRunCache.get(pid);
    if (!cached && state.client.mode !== "inspector") {
      const preset = state.presets.find((p) => p.id === pid);
      if (preset) {
        const res = await state.client.runStrategy({
          strategy: preset,
          dataset: state.dataset.series,
          vgbnBytes: state.vgbnBytes,
        });
        if (res.result?.backtest?.equity_curve?.length) {
          cached = res.result.backtest;
          state.labRunCache.set(pid, cached);
        }
      }
    }
    if (cached?.equity_curve?.length) {
      strategies.push({
        id: pid,
        name: state.presets.find((p) => p.id === pid)?.name || pid,
        curve: cached.equity_curve.map((p) => p.equity),
        metrics: cached.metrics,
      });
    }
  }

  const benchmarks = [];
  for (const bid of state.labSelectedBench) {
    if (bid === "ew") {
      const ewPts = state.engineRun.backtest.benchmark_curve || [];
      if (ewPts.length) {
        benchmarks.push({ id: "ew", name: "EW Basket", curve: ewPts.map((p) => p.equity), dashed: true });
      }
    } else if (bid === "6040") {
      const syms = (state.dataset?.series || []).map((s) => s.symbol);
      if (syms.length >= 2) {
        const c = buildBlendedBenchmarkCurve([[syms[0], 0.6], [syms[syms.length - 1], 0.4]], timestamps, initEq);
        if (c) benchmarks.push({ id: "6040", name: `60/40 ${syms[0]}/${syms[syms.length - 1]}`, curve: c, dashed: true });
      }
    } else if (bid.startsWith("sym:")) {
      const sym = bid.slice(4);
      const c = buildSymbolBenchmarkCurve(sym, timestamps, initEq);
      if (c) benchmarks.push({ id: bid, name: sym, curve: c, dashed: true });
    }
  }

  chart.data = {
    timestamps,
    strategies,
    benchmarks,
    mcptBands: state.labMcptBands,
  };
}

async function refreshLabAnalytics() {
  const hm = getLabEl("lab-monthly-heatmap");
  const bt = state.engineRun?.backtest;
  if (!hm || !bt?.equity_curve?.length || state.client.mode === "inspector") return;
  const timestamps = bt.equity_curve.map((p) => p.ts_ns);
  const returns = bt.equity_curve.map((p) => Number(p.bar_return_frac || 0));
  const bmCurve = bt.benchmark_curve || [];
  const benchmark = [];
  for (let i = 0; i < bmCurve.length; i += 1) {
    if (i === 0) benchmark.push(0);
    else {
      const prev = Number(bmCurve[i - 1].equity || 1);
      const cur = Number(bmCurve[i].equity || prev);
      benchmark.push(prev > 0 ? cur / prev - 1 : 0);
    }
  }
  const res = await state.client.runAnalytics({
    timestamps,
    returns,
    benchmark: benchmark.length === returns.length ? benchmark : [],
    annualization_bars: Number(state.strategy?.annualization_bars || 252),
    rolling_window: Math.min(126, Math.max(20, Math.floor(returns.length / 4))),
  });
  if (res.data?.ok && res.data.report) {
    hm.data = res.data.report;
  }
}

async function refreshResearchLab() {
  const splitEl = getLabEl("lab-split-explorer");
  if (splitEl && state.totalBars > 0) {
    splitEl.totalBars = state.totalBars;
  }
  renderLabPickers();
  await Promise.all([refreshLabCompareChart(), refreshLabAnalytics()]);
}

async function runLabMcptFan() {
  if (!state.strategy || !state.dataset || state.client.mode === "inspector") {
    setLabStatus("Engine disconnected");
    return;
  }
  const perms = Math.max(10, Math.min(500, Number(getLabEl("lab-mcpt-perms")?.value || 40)));
  const maxCurves = Math.max(5, Math.min(100, Number(getLabEl("lab-mcpt-paths")?.value || 25)));
  setLabStatus(`Running ${perms} MCPT sims…`);
  const t0 = performance.now();
  const res = await state.client.runMcptCurves({
    strategy: state.strategy,
    dataset: state.dataset.series,
    method: "is_mcpt",
    permutations: perms,
    seed: Number(state.strategy.mcpt?.seed || 20260101),
    block_size: Number(state.strategy.mcpt?.block_size || 5),
    metric: state.strategy.mcpt?.metric || "sharpe",
    alpha: Number(state.strategy.mcpt?.alpha || 0.05),
    max_sample_curves: maxCurves,
  });
  const ms = Math.round(performance.now() - t0);
  if (res.data?.ok && res.data.bands) {
    state.labMcptBands = res.data.bands;
    setLabStatus(`MCPT fan: ${perms} sims (${res.data.mcpt?.p_value?.toFixed(3) ?? "—"}) in ${ms} ms`);
    await refreshLabCompareChart();
  } else {
    setLabStatus(res.data?.error || res.error || "MCPT fan failed");
  }
}

async function runLabSampleLob() {
  if (state.client.mode !== "wasm") {
    setLabStatus("L2 replay requires Blood Wasm mode");
    return;
  }
  setLabStatus("Replaying L2 book…");
  const sampleReq = {
    config: {
      symbol: "BTC-USD",
      tick_size: 0.5,
      lot_size: 0.01,
      maker_fee_bps: -1.0,
      taker_fee_bps: 4.5,
      initial_cash: 100000.0,
      queue_model: "RiskAdverse",
      latency: { entry_ns: 250000, response_ns: 250000 },
    },
    events: [
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy", price_tick: 199998, qty: 1.8 },
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy", price_tick: 199999, qty: 0.9 },
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy", price_tick: 200000, qty: 0.5 },
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200002, qty: 0.6 },
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200003, qty: 1.4 },
      { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200004, qty: 2.2 },
      { exch_ts_ns: 1600000, local_ts_ns: 1600000, kind: "Trade", side: "Sell", price_tick: 200000, qty: 0.8 },
      { exch_ts_ns: 2100000, local_ts_ns: 2100000, kind: "Trade", side: "Buy", price_tick: 200002, qty: 0.5 },
      { exch_ts_ns: 2600000, local_ts_ns: 2600000, kind: "DepthSet", side: "Buy", price_tick: 200001, qty: 0.7 },
      { exch_ts_ns: 2600000, local_ts_ns: 2600000, kind: "DepthSet", side: "Sell", price_tick: 200002, qty: 1.1 },
    ],
    actions: [
      { local_ts_ns: 1100000, kind: "submit", order_id: 0, side: "Buy", price_tick: 200000, qty: 0.4, tif: "Gtc" },
      { local_ts_ns: 1800000, kind: "submit", order_id: 0, side: "Sell", price_tick: 200002, qty: 0.3, tif: "Gtc" },
      { local_ts_ns: 2200000, kind: "submit", order_id: 0, side: "Sell", price_tick: 200001, qty: 0.1, tif: "Ioc" },
    ],
  };
  const res = await state.client.runLobReplay(sampleReq);
  if (res.data?.ok && res.data.result) {
    const lad = getLabEl("lab-lob-ladder");
    if (lad) lad.data = res.data.result;
    setLabStatus(`L2 replay OK (${res.data.result.fills.length} fills)`);
  } else {
    setLabStatus(res.data?.error || res.error || "L2 replay failed");
  }
}

async function runCompareStrategy() {
  if (!state.comparePresetId || !state.dataset || state.client.mode === "inspector") {
    state.compareRun = null;
    return;
  }
  const cmpPreset = state.presets.find((p) => p.id === state.comparePresetId);
  if (!cmpPreset) {
    state.compareRun = null;
    return;
  }
  const perms = Math.min(state.mcptPerms || 200, 200);
  const mcptCfg = cmpPreset.mcpt
    ? { ...cmpPreset.mcpt, permutations: perms }
    : { method: "bar_return_perm", metric: "sharpe", seed: 20260509, permutations: perms, block_size: 5, alpha: 0.05 };
  const res = await state.client.runStrategy({
    strategy: cmpPreset,
    dataset: state.dataset.series,
    vgbnBytes: state.vgbnBytes,
    mcpt: mcptCfg,
  });
  state.compareRun = res.result && !res.result.error && res.result.ok !== false ? res.result : null;
}

async function handleDataFile(file) {
  if (!file) return;
  const text = await file.text();
  const lower = file.name.toLowerCase();
  let series = null;
  if (lower.endsWith(".csv")) {
    const parsed = state.client.parseCsvWasm(text);
    if (parsed.error || !parsed.series) {
      if (el["vb-msg"]) {
        el["vb-msg"].className = "editor-msg err";
        el["vb-msg"].textContent = parsed.error || "CSV parse error";
      }
      el["footer-source"].textContent = `CSV error: ${parsed.error || "invalid file"}`;
      return;
    }
    series = parsed.series;
  } else {
    try {
      series = lower.endsWith(".jsonl") ? parseJsonlLossless(text) : [parseJsonLossless(text)].flat();
    } catch (err) {
      el["footer-source"].textContent = `Upload JSON error: ${err.message}`;
      return;
    }
  }
  if (!series || !series.length || !series[0].bars?.length) {
    el["footer-source"].textContent = `Upload error: no valid bars in ${file.name}`;
    return;
  }
  state.dataset = { name: file.name, sourceUrl: file.name, series };
  state.customDatasetLabel = `${lower.endsWith(".csv") ? "Custom CSV" : "Custom JSONL"} · ${series[0].bars.length} bars × ${series.length} syms`;
  state.vgbnBytes = state.client.getOrEncodeVgbn(series);
  state.totalBars = series[0].bars.length;
  state.barIndex = Math.max(0, state.totalBars - 1);
  el["footer-source"].textContent = state.customDatasetLabel;
  await runActiveStrategy();
}

async function refreshPlanOnly() {
  if (!state.strategy || !state.dataset || state.client.mode === "inspector") {
    renderFrame();
    return;
  }
  const planAcct = state.engineRun?.backtest?.final_account || activeAccountForPreset() || undefined;
  const res = await state.client.planRebalance({
    strategy: state.strategy,
    account: planAcct,
    dataset: state.dataset.series,
    kill_switch: Boolean(state.strategy.risk?.kill_switch),
  });
  if (res.plan && !res.plan.error && state.engineRun) {
    state.engineRun.plan = res.plan;
  }
  renderFrame();
}

let lastDashboardSvg = null;

async function openDashboardSvgModal() {
  if (!state.strategy || !state.dataset) return;
  el["svg-modal-body"].textContent = "Rendering Dashboard SVG via Blood…";
  if (typeof el["svg-modal"].showModal === "function") {
    el["svg-modal"].showModal();
  }
  const mcptCfg = state.strategy.mcpt
    ? { ...state.strategy.mcpt, permutations: Math.min(state.strategy.mcpt.permutations || 20, 20) }
    : null;
  const svg = await state.client.fetchDashboardSvg(state.activePresetId, {
    strategy: state.strategy,
    dataset: state.dataset.series,
    account: activeAccountForPreset() || undefined,
    mcpt: mcptCfg,
    kill_switch: Boolean(state.strategy.risk?.kill_switch),
  });
  if (svg && svg.trim().startsWith("<svg")) {
    lastDashboardSvg = svg;
    el["svg-modal-body"].innerHTML = svg;
  } else {
    lastDashboardSvg = null;
    el["svg-modal-body"].textContent =
      "Dashboard SVG requires Blood Wasm (`./vagus.wasm`) or `vagus serve`.";
  }
}

function downloadLastSvg() {
  if (!lastDashboardSvg) return;
  const blob = new Blob([lastDashboardSvg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.activePresetId || "vagus"}-dashboard.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function selectPreset(presetId) {
  stopPlayback();
  const preset = state.presets.find((p) => p.id === presetId) || state.presets[0];
  if (!preset) return;
  state.activePresetId = preset.id;
  state.strategy = structuredClone(preset);
  state.hiddenSeries.clear();
  el["preset-select"].value = preset.id;

  const dsName = datasetKeyForPreset(preset.id);
  const ds = await state.client.loadDataset(dsName);
  state.dataset = ds;
  state.customDatasetLabel = null;
  state.vgbnBytes = state.client.getOrEncodeVgbn(ds.series);
  const info = computeBarSeriesIndex();
  state.totalBars = info.length;
  state.barIndex = Math.max(0, state.totalBars - 1);
  state.engineRun = null;
  state.compareRun = null;
  state.labRunCache.clear();
  state.labMcptBands = null;
  state.labSelectedStrats = new Set([preset.id]);
  state.positionsByBar = [];
  state.engineRegimes = [];

  // Populate Compare options compatible with same dataset (or allow any)
  if (el["compare-select"]) {
    const opts = [`<option value="">None</option>`].concat(
      state.presets
        .filter((p) => p.id !== preset.id && datasetKeyForPreset(p.id) === dsName)
        .map((p) => `<option value="${p.id}" ${p.id === state.comparePresetId ? "selected" : ""}>${p.name}</option>`)
    );
    if (!state.presets.some((p) => p.id === state.comparePresetId && p.id !== preset.id && datasetKeyForPreset(p.id) === dsName)) {
      state.comparePresetId = "";
    }
    el["compare-select"].innerHTML = opts.join("");
  }

  syncControlsFromStrategy();
  renderVisualBuilder();
  renderRegimeStrip();
  el["footer-source"].textContent = `Preset: ${preset.id} · Data: ${ds.sourceUrl}`;
  await runActiveStrategy();
}

function setScaleMode(mode) {
  state.chartScale = mode === "log" ? "log" : "linear";
  el["btn-scale-linear"].classList.toggle("active", state.chartScale === "linear");
  el["btn-scale-log"].classList.toggle("active", state.chartScale === "log");
  renderEquityChart();
}

function setUnitMode(unit) {
  state.chartUnit = unit === "pct" ? "pct" : "usd";
  el["btn-unit-usd"].classList.toggle("active", state.chartUnit === "usd");
  el["btn-unit-pct"].classList.toggle("active", state.chartUnit === "pct");
  renderEquityChart();
}

function attachEvents() {
  el["preset-select"].addEventListener("change", (e) => selectPreset(e.target.value));
  el["compare-select"].addEventListener("change", async (e) => {
    state.comparePresetId = e.target.value || "";
    await runCompareStrategy();
    renderFrame();
  });
  el["btn-upload-data"].addEventListener("click", () => el["file-upload-input"].click());
  el["file-upload-input"].addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (file) await handleDataFile(file);
    e.target.value = "";
  });
  el["btn-tab-visual"].addEventListener("click", () => setBuilderTab("visual"));
  el["btn-tab-json"].addEventListener("click", () => setBuilderTab("json"));
  el["btn-vb-apply"].addEventListener("click", () => {
    readVisualBuilderIntoStrategy();
    runActiveStrategy();
  });

  // Global drag-and-drop CSV/JSONL upload
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    if (el["drop-overlay"]) el["drop-overlay"].hidden = false;
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && el["drop-overlay"]) el["drop-overlay"].hidden = true;
  });
  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    dragDepth = 0;
    if (el["drop-overlay"]) el["drop-overlay"].hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleDataFile(file);
  });

  el["mcpt-perms-select"].addEventListener("change", (e) => {
    state.mcptPerms = Number(e.target.value) || 200;
    runActiveStrategy();
  });
  el["btn-scale-linear"].addEventListener("click", () => setScaleMode("linear"));
  el["btn-scale-log"].addEventListener("click", () => setScaleMode("log"));
  el["btn-unit-usd"].addEventListener("click", () => setUnitMode("usd"));
  el["btn-unit-pct"].addEventListener("click", () => setUnitMode("pct"));

  el["btn-retry-connect"].addEventListener("click", async () => {
    const conn = await state.client.connect();
    updateModeUI(conn.mode, conn.detail);
    await runActiveStrategy();
  });

  el["btn-play"].addEventListener("click", togglePlayback);
  el["btn-reset"].addEventListener("click", () => {
    stopPlayback();
    state.barIndex = 0;
    renderFrame();
  });
  el["btn-step-back"].addEventListener("click", () => {
    stopPlayback();
    state.barIndex = Math.max(0, state.barIndex - 1);
    renderFrame();
  });
  el["btn-step-fwd"].addEventListener("click", () => {
    stopPlayback();
    state.barIndex = Math.min(Math.max(0, state.totalBars - 1), state.barIndex + 1);
    renderFrame();
  });
  el["speed-select"].addEventListener("change", (e) => {
    state.speed = Number(e.target.value) || 1;
  });
  el["scrubber"].addEventListener("input", (e) => {
    stopPlayback();
    state.barIndex = Number(e.target.value) || 0;
    renderFrame();
  });

  el["mr-floor-slider"].addEventListener("input", (e) => {
    const val = Number(e.target.value);
    el["mr-floor-val"].textContent = val.toFixed(2);
    if (state.strategy?.risk) {
      state.strategy.risk.margin_ratio_floor = val;
      el["strategy-editor"].value = JSON.stringify(state.strategy, null, 2);
    }
    renderFrame();
  });

  el["hwm-halt-slider"].addEventListener("input", (e) => {
    const val = Number(e.target.value);
    el["hwm-halt-val"].textContent = `${Math.round(val * 100)}%`;
    if (state.strategy?.risk) {
      state.strategy.risk.max_drawdown_halt_frac = val;
      el["strategy-editor"].value = JSON.stringify(state.strategy, null, 2);
    }
    renderFrame();
  });

  el["kill-switch-toggle"].addEventListener("change", (e) => {
    const armed = Boolean(e.target.checked);
    el["kill-row"].classList.toggle("active", armed);
    el["brake-panel"].classList.toggle("kill-armed", armed);
    if (state.strategy?.risk) {
      state.strategy.risk.kill_switch = armed;
      el["strategy-editor"].value = JSON.stringify(state.strategy, null, 2);
    }
    state.client.sendWsCommand({ type: "set_kill_switch", kill_switch: armed });
    refreshPlanOnly();
  });

  el["btn-export-svg"].addEventListener("click", openDashboardSvgModal);
  el["btn-download-svg"].addEventListener("click", downloadLastSvg);
  el["btn-close-svg"].addEventListener("click", () => {
    if (typeof el["svg-modal"].close === "function") el["svg-modal"].close();
  });

  el["btn-apply-risk"].addEventListener("click", () => runActiveStrategy());

  el["btn-validate-json"].addEventListener("click", () => {
    try {
      const parsed = parseJsonLossless(el["strategy-editor"].value);
      const errs = validateStrategySpec(parsed);
      if (errs.length) {
        el["editor-msg"].className = "editor-msg err";
        el["editor-msg"].textContent = errs[0];
      } else if (state.client.mode === "wasm") {
        const wres = state.client.validateStrategyWasm(parsed);
        if (wres?.result?.ok) {
          el["editor-msg"].className = "editor-msg ok";
          el["editor-msg"].textContent = "Valid via Blood Wasm";
        } else {
          el["editor-msg"].className = "editor-msg err";
          el["editor-msg"].textContent = wres?.result?.error || wres?.error || "Validation failed";
        }
      } else {
        el["editor-msg"].className = "editor-msg ok";
        el["editor-msg"].textContent = "Valid StrategySpec v1.0";
      }
    } catch (err) {
      el["editor-msg"].className = "editor-msg err";
      el["editor-msg"].textContent = `JSON error: ${err.message}`;
    }
  });

  el["btn-apply-json"].addEventListener("click", () => {
    try {
      const parsed = parseJsonLossless(el["strategy-editor"].value);
      const errs = validateStrategySpec(parsed);
      if (errs.length) {
        el["editor-msg"].className = "editor-msg err";
        el["editor-msg"].textContent = errs[0];
        return;
      }
      state.strategy = parsed;
      syncControlsFromStrategy();
      renderVisualBuilder();
      el["editor-msg"].className = "editor-msg ok";
      el["editor-msg"].textContent = "Applied JSON";
      runActiveStrategy();
    } catch (err) {
      el["editor-msg"].className = "editor-msg err";
      el["editor-msg"].textContent = `JSON error: ${err.message}`;
    }
  });

  const canvas = el["equity-canvas"];
  canvas.addEventListener("mousemove", (e) => {
    if (state.totalBars < 2) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = Math.max(1, rect.width - CHART_PAD.l - CHART_PAD.r);
    const frac = Math.max(0, Math.min(1, (x - CHART_PAD.l) / plotW));
    state.hoverIndex = Math.round(frac * (state.totalBars - 1));
    renderEquityChart();
  });
  canvas.addEventListener("mouseleave", () => {
    state.hoverIndex = null;
    hideTooltip();
    renderEquityChart();
  });

  window.addEventListener("resize", () => renderEquityChart());

  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlayback();
    }
  });
}

async function init() {
  if (typeof document === "undefined") return;
  await loadVagusUI();
  bindElements();
  attachEvents();

  const btnFan = getLabEl("btn-lab-mcpt-fan");
  if (btnFan) btnFan.addEventListener("click", runLabMcptFan);
  const btnLob = getLabEl("btn-lab-lob");
  if (btnLob) btnLob.addEventListener("click", runLabSampleLob);
  const splitEl = getLabEl("lab-split-explorer");
  if (splitEl) {
    splitEl.addEventListener("vagus-split-run", async (e) => {
      if (!state.strategy || !state.dataset || state.client.mode === "inspector") {
        setLabStatus("Engine disconnected");
        return;
      }
      setLabStatus(`Running ${e.detail.splitter}…`);
      const res = await state.client.runSplitEval({
        strategy: state.strategy,
        dataset: state.dataset.series,
        splitter: e.detail.splitter,
        param1: e.detail.param1,
        param2: e.detail.param2,
        param3: e.detail.param3,
      });
      if (res.data?.ok && res.data.result) {
        splitEl.data = res.data.result;
        setLabStatus(`Split eval OK (${res.data.result.fold_count} folds)`);
      } else {
        setLabStatus(res.data?.error || res.error || "Split eval failed");
      }
    });
  }

  state.client = new VagusEngineClient({
    onEvent: (evt) => {
      if (evt.type === "ws_message" && evt.payload?.type === "run_update") {
        state.engineRun = evt.payload.data;
        const bt = state.engineRun?.backtest;
        if (bt?.equity_curve?.length) {
          state.engineRegimes = buildEngineRegimeSpans(bt.equity_curve);
          state.positionsByBar = buildPositionsByBar(bt, state.dataset?.series || []);
        }
        renderRegimeStrip();
        renderFrame();
      }
    },
  });

  const conn = await state.client.connect();
  updateModeUI(conn.mode, conn.detail);

  try {
    state.presets = await state.client.loadPresets(conn.presetsPayload || null);
    el["preset-select"].innerHTML = state.presets
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join("");

    const [acctRes, venueRes] = await Promise.all([
      state.client.loadAccountSnapshot(),
      state.client.loadVenueRules(),
    ]);
    state.account = acctRes.account;
    state.venues = venueRes.venues;

    if (state.presets.length > 0) {
      await selectPreset(state.presets[0].id);
    }
  } catch (err) {
    el["footer-source"].textContent = `Load error: ${String(err)}`;
  }
}

init();
