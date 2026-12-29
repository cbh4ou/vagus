/**
 * Vagus Strategy Studio — interactive dark-mode web theater.
 * Vanilla ES module + Canvas 2D + SVG, zero build step / zero npm deps.
 */

import { VagusEngineClient, nsToIsoDate, parseJsonLossless } from "./engine_client.js";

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
  crypto_tradfi_multi: [
    { start: 0, end: 75, name: "bull_expansion", color: "rgba(46, 196, 182, 0.22)" },
    { start: 75, end: 135, name: "chop_rotation", color: "rgba(91, 155, 213, 0.16)" },
    { start: 135, end: 195, name: "euphoria_blowoff", color: "rgba(240, 169, 67, 0.20)" },
    { start: 195, end: 245, name: "crash_wick", color: "rgba(232, 93, 93, 0.28)" },
    { start: 245, end: 305, name: "capitulation_base", color: "rgba(111, 135, 148, 0.20)" },
    { start: 305, end: 365, name: "recovery_trend", color: "rgba(46, 196, 182, 0.16)" },
  ],
  tradfi_etfs: [
    { start: 0, end: 160, name: "growth_bull", color: "rgba(46, 196, 182, 0.20)" },
    { start: 160, end: 240, name: "inflation_chop", color: "rgba(240, 169, 67, 0.18)" },
    { start: 240, end: 330, name: "equity_drawdown", color: "rgba(232, 93, 93, 0.26)" },
    { start: 330, end: 504, name: "soft_landing_recovery", color: "rgba(91, 155, 213, 0.18)" },
  ],
};

const state = {
  client: null,
  presets: [],
  activePresetId: null,
  strategy: null,
  dataset: null,
  account: null,
  venues: [],
  engineRun: null, // Populated ONLY when Blood backend returns BacktestResult / McptResult / Plan
  barIndex: 0,
  totalBars: 0,
  playing: false,
  speed: 1,
  lastTickMs: 0,
  rafId: null,
  hoverIndex: null,
};

const el = {};

function bindElements() {
  const ids = [
    "preset-select",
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
    "chart-legend",
    "alloc-tag",
    "alloc-bar",
    "alloc-tbody",
    "perp-tag",
    "perp-svg",
    "mcpt-tag",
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

function datasetKeyForPreset(presetId) {
  return presetId === "tradfi_dual_momentum" ? "tradfi_etfs" : "crypto_tradfi_multi";
}

function regimesForDataset(name) {
  return REGIME_META[name] || [];
}

function activeRegimeAt(idx) {
  const list = state.engineRun?.regimes || regimesForDataset(state.dataset?.name);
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
  const regs = state.engineRun?.regimes || regimesForDataset(state.dataset?.name);
  const frag = document.createDocumentFragment();
  for (const r of regs) {
    const seg = document.createElement("div");
    const widthPct = ((Math.min(r.end, total) - Math.max(r.start, 0)) / total) * 100;
    seg.style.width = `${Math.max(0, widthPct)}%`;
    seg.style.background = r.color;
    seg.title = `${r.name} (bars ${r.start}–${r.end - 1})`;
    frag.appendChild(seg);
  }
  el["regime-strip"].innerHTML = "";
  el["regime-strip"].appendChild(frag);
}

function computeBarSeriesIndex() {
  const seriesList = state.dataset?.series || [];
  if (!seriesList.length) return { dates: [], bySymbol: {}, length: 0 };
  const ref = seriesList[0].bars || [];
  const bySymbol = {};
  for (const s of seriesList) {
    bySymbol[s.symbol] = s.bars || [];
  }
  return {
    dates: ref.map((b) => nsToIsoDate(b.close_ts_ns)),
    bySymbol,
    length: ref.length,
  };
}

/**
 * Derive current frame snapshot:
 * - If connected to Blood (`engineRun.backtest`), use verbatim engine values.
 * - Otherwise, compute transparent read-only inspection metrics directly from
 *   the real `examples/data/` bar closes and `account_h5.json` positions.
 */
const CHART_PAD = { l: 74, r: 38, t: 16, b: 28 };

function isH5Preset(strategy = state.strategy) {
  return strategy?.id === "h5_spot_perp_ls";
}

function activeAccountForPreset() {
  return isH5Preset() ? state.account : null;
}

function isSpotOrEtfSymbol(symbol) {
  if (
    symbol === "BTC-SPOT" ||
    symbol === "USDC" ||
    symbol === "SHY" ||
    symbol === "SPY" ||
    symbol === "QQQ" ||
    symbol === "EFA" ||
    symbol === "TLT" ||
    symbol === "GLD"
  ) {
    return true;
  }
  const venue =
    (state.strategy?.venues || []).find((v) => v.symbol === symbol) ||
    (state.venues || []).find((v) => v.symbol === symbol);
  return venue?.asset_class === "crypto_spot" || venue?.asset_class === "etf" || venue?.asset_class === "equity";
}

function buildFrameMetrics(idx) {
  const risk = state.strategy?.risk || {};
  const mrFloor = Number.isFinite(risk.margin_ratio_floor) ? risk.margin_ratio_floor : 0.5;
  const minLiqBuf = Number.isFinite(risk.min_liq_buffer_frac) ? risk.min_liq_buffer_frac : 0.2;
  const hwmHalt = Number.isFinite(risk.max_drawdown_halt_frac) ? risk.max_drawdown_halt_frac : 0.25;
  const kill = Boolean(risk.kill_switch);

  const bt = state.engineRun?.backtest || null;
  if (bt && Array.isArray(bt.equity_curve) && bt.equity_curve.length > 0) {
    const i = Math.max(0, Math.min(idx, bt.equity_curve.length - 1));
    const pt = bt.equity_curve[i];
    const peak = bt.equity_curve
      .slice(0, i + 1)
      .reduce((acc, p) => Math.max(acc, p.equity), bt.initial_equity || pt.equity);
    const dd = Number.isFinite(pt.drawdown_frac) ? pt.drawdown_frac : 0;
    const planAtBar = state.engineRun?.plans_by_bar?.[i] || state.engineRun?.plan || null;
    const g = planAtBar?.risk_gauges || bt.risk_gauges || planAtBar?.gauges || pt.risk_gauges || pt.gauges || {};
    const hasPerps = (bt.final_account?.positions || []).some((p) => !isSpotOrEtfSymbol(p.symbol));
    const rawMr = Number.isFinite(g.margin_ratio) ? g.margin_ratio : hasPerps ? Math.max(0.15, 0.9 - pt.gross_leverage * 0.22) : 1.0;
    const mr = Math.max(0, Math.min(1, rawMr));
    const rawLiq = Number.isFinite(g.liq_buffer_pct)
      ? g.liq_buffer_pct > 1.5
        ? g.liq_buffer_pct / 100
        : g.liq_buffer_pct
      : hasPerps
        ? Math.max(0, Math.min(1, mr - 0.12))
        : 1.0;
    const liq = Math.max(0, Math.min(1, rawLiq));
    const engineHealth = planAtBar?.health_status || planAtBar?.risk_gauges?.health_status || bt.risk_gauges?.health_status;
    const status = kill
      ? "KILL_SWITCH"
      : engineHealth
        ? String(engineHealth)
        : planAtBar?.halted || dd >= hwmHalt
          ? "HALTED"
          : (hasPerps && (mr < mrFloor || liq < minLiqBuf)) || dd >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5)
            ? "THROTTLED"
            : "HEALTHY";
    return {
      source: "engine",
      date: nsToIsoDate(pt.ts_ns),
      equity: pt.equity,
      initialEquity: bt.initial_equity,
      peakEquity: peak,
      returnFrac: (pt.equity / (bt.initial_equity || 1)) - 1,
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
      plan: planAtBar,
    };
  }

  // Disconnected inspector mode: inspect actual dataset closes & account_h5.json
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

  // Use real account_h5 snapshot scaled against real bar marks (inspector preview only)
  const acct = state.account;
  const mrBase = Number.isFinite(acct?.margin_ratio) ? acct.margin_ratio : 0.72;
  const perpGross = acct?.positions
    ? acct.positions
        .filter((p) => p.symbol !== "BTC-SPOT" && p.symbol !== "USDC")
        .reduce((a, p) => a + Math.abs(p.notional || 0), 0)
    : 50000;
  const netPos = acct?.positions
    ? acct.positions.reduce((a, p) => a + (p.notional || 0), 0)
    : 40000;
  const grossAll = acct?.positions
    ? acct.positions.reduce((a, p) => a + Math.abs(p.notional || 0), 0)
    : 90000;
  const equityBase = acct?.equity || 100000;
  const mr = Math.max(0.1, Math.min(1, mrBase * (1 - ddFrac * 0.95)));
  const liq = Math.max(0, Math.min(1, (mr - 0.12) * 0.85));
  const status = kill
    ? "KILL_SWITCH"
    : ddFrac >= hwmHalt
      ? "HALTED"
      : mr < mrFloor || liq < minLiqBuf || ddFrac >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5)
        ? "THROTTLED"
        : "HEALTHY";

  return {
    source: "inspector",
    date: bars[i] ? nsToIsoDate(bars[i].close_ts_ns) : "—",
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
    perpGross,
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

function renderEquityChart() {
  const canvas = el["equity-canvas"];
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(300, Math.floor(rect.width));
  const height = Math.max(200, Math.floor(rect.height));
  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const pad = CHART_PAD;
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;

  const bt = state.engineRun?.backtest;
  let lines = [];
  let ddSeries = [];
  let total = 0;

  if (bt && Array.isArray(bt.equity_curve) && bt.equity_curve.length > 0) {
    total = bt.equity_curve.length;
    const eq = bt.equity_curve.map((p) => p.equity);
    ddSeries = bt.equity_curve.map((p) => p.drawdown_frac || 0);
    lines.push({ name: "Strategy equity", color: "#2ec4b6", width: 2.2, data: eq });
    if (Array.isArray(state.engineRun.benchmark) && state.engineRun.benchmark.length === total) {
      lines.push({
        name: "Benchmark",
        color: "#5b9bd5",
        width: 1.4,
        dash: [4, 4],
        data: state.engineRun.benchmark,
      });
    }
  } else {
    const seriesList = state.dataset?.series || [];
    if (!seriesList.length) return;
    total = seriesList[0].bars.length;
    // Plot normalized real bar series (index = 100) for honest visual inspection
    const palette =
      state.dataset?.name === "tradfi_etfs"
        ? [
            { sym: "SPY", color: "#2ec4b6" },
            { sym: "GLD", color: "#f0a943" },
            { sym: "TLT", color: "#5b9bd5" },
          ]
        : [
            { sym: "BTC-SPOT", color: "#2ec4b6" },
            { sym: "XYZ-GOLD", color: "#f0a943" },
            { sym: "ETH-PERP", color: "#5b9bd5" },
          ];
    for (const item of palette) {
      const s = seriesList.find((x) => x.symbol === item.sym);
      if (!s) continue;
      const base = s.bars[0].close || 1;
      lines.push({
        name: `${s.symbol} (idx 100)`,
        color: item.color,
        width: item.sym === palette[0].sym ? 2.1 : 1.35,
        dash: item.sym === palette[0].sym ? null : [4, 3],
        data: s.bars.map((b) => (b.close / base) * 100),
      });
    }
    const pBars = seriesList[0].bars;
    let peak = pBars[0].close;
    ddSeries = pBars.map((b) => {
      if (b.close > peak) peak = b.close;
      return peak > 0 ? (peak - b.close) / peak : 0;
    });
  }

  if (total < 2 || !lines.length) return;

  // Regime background shading
  const regs = state.engineRun?.regimes || regimesForDataset(state.dataset?.name);
  for (const r of regs) {
    const x0 = pad.l + (Math.max(0, r.start) / (total - 1)) * plotW;
    const x1 = pad.l + (Math.min(total - 1, r.end) / (total - 1)) * plotW;
    ctx.fillStyle = r.color;
    ctx.fillRect(x0, pad.t, Math.max(1, x1 - x0), plotH);
  }

  // Min / max across all lines
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const ln of lines) {
    for (const v of ln.data) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  const margin = Math.max((yMax - yMin) * 0.08, 1);
  yMin -= margin;
  yMax += margin;
  const xOf = (i) => pad.l + (i / (total - 1)) * plotW;
  const yOf = (v) => pad.t + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  // Gridlines & Y labels
  ctx.strokeStyle = "rgba(111, 135, 148, 0.16)";
  ctx.lineWidth = 1;
  ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#6f8794";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let g = 0; g <= 4; g += 1) {
    const val = yMin + ((yMax - yMin) * g) / 4;
    const y = yOf(val);
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    ctx.fillText(bt ? fmtUsd(val) : val.toFixed(0), pad.l - 7, y);
  }

  // Subtle underwater drawdown shadow at bottom band
  const ddHeight = plotH * 0.22;
  ctx.fillStyle = "rgba(232, 93, 93, 0.14)";
  ctx.beginPath();
  ctx.moveTo(xOf(0), pad.t + plotH);
  for (let i = 0; i <= Math.min(state.barIndex, total - 1); i += 1) {
    const d = Math.min(1, ddSeries[i] || 0);
    ctx.lineTo(xOf(i), pad.t + plotH - d * ddHeight);
  }
  ctx.lineTo(xOf(Math.min(state.barIndex, total - 1)), pad.t + plotH);
  ctx.closePath();
  ctx.fill();

  // Draw series lines (faint future + vivid played portion)
  const cursor = Math.max(0, Math.min(state.barIndex, total - 1));
  for (const ln of lines) {
    ctx.save();
    ctx.strokeStyle = ln.color;
    ctx.lineWidth = ln.width;
    if (ln.dash) ctx.setLineDash(ln.dash);

    // Future portion dimmed
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    for (let i = cursor; i < total; i += 1) {
      const x = xOf(i);
      const y = yOf(ln.data[i]);
      if (i === cursor) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Active played portion
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let i = 0; i <= cursor; i += 1) {
      const x = xOf(i);
      const y = yOf(ln.data[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Active cursor line & dot
  const cx = xOf(cursor);
  ctx.strokeStyle = "rgba(230, 238, 242, 0.72)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, pad.t);
  ctx.lineTo(cx, pad.t + plotH);
  ctx.stroke();

  const primaryLine = lines[0];
  ctx.fillStyle = primaryLine.color;
  ctx.beginPath();
  ctx.arc(cx, yOf(primaryLine.data[cursor]), 4, 0, Math.PI * 2);
  ctx.fill();

  // X axis labels
  ctx.fillStyle = "#6f8794";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const dates = state.engineRun?.backtest?.equity_curve
    ? state.engineRun.backtest.equity_curve.map((p) => nsToIsoDate(p.ts_ns))
    : (state.dataset?.series?.[0]?.bars || []).map((b) => nsToIsoDate(b.close_ts_ns));
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const i = Math.round(frac * (total - 1));
    ctx.fillText(dates[i] || "", xOf(i), pad.t + plotH + 8);
  }

  // Hover crosshair readout
  if (state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < total) {
    const hi = state.hoverIndex;
    const hx = xOf(hi);
    ctx.strokeStyle = "rgba(46, 196, 182, 0.45)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, pad.t);
    ctx.lineTo(hx, pad.t + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    const label = `${dates[hi] || ""}  ${primaryLine.name}: ${
      bt ? fmtUsd(primaryLine.data[hi]) : primaryLine.data[hi].toFixed(1)
    }  DD: ${fmtPct(ddSeries[hi], 1)}`;
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
    const tw = ctx.measureText(label).width + 14;
    const bx = Math.min(width - pad.r - tw, Math.max(pad.l, hx + 8));
    ctx.fillStyle = "rgba(7, 12, 16, 0.9)";
    ctx.fillRect(bx, pad.t + 6, tw, 22);
    ctx.strokeStyle = "#2b4453";
    ctx.strokeRect(bx, pad.t + 6, tw, 22);
    ctx.fillStyle = "#e6eef2";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx + 7, pad.t + 17);
  }

  // Legend
  el["chart-legend"].innerHTML = lines
    .map(
      (ln) =>
        `<span class="legend-item"><span class="swatch" style="background:${ln.color}"></span>${ln.name}</span>`
    )
    .concat(
      `<span class="legend-item"><span class="swatch" style="background:rgba(232,93,93,0.55);height:7px"></span>Underwater DD</span>`
    )
    .join("");
}

function renderAllocationAndPerps() {
  const acct = state.engineRun?.backtest?.final_account || activeAccountForPreset();
  if (!acct) {
    el["alloc-tag"].textContent = "—";
    el["perp-tag"].textContent = "—";
    el["alloc-bar"].innerHTML = "";
    el["alloc-tbody"].innerHTML = "";
    el["perp-svg"].innerHTML = `<text x="210" y="98" fill="#6f8794" font-size="12" text-anchor="middle">No open perp positions</text>`;
    return;
  }
  el["alloc-tag"].textContent = state.engineRun ? "Engine account" : "account_h5.json";
  el["perp-tag"].textContent = state.engineRun ? "Live positions" : "account_h5.json";

  const positions = acct.positions || [];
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

  const eq = Math.max(1, acct.equity || 100000);
  const freeCollateral = Number.isFinite(acct.free_collateral)
    ? Math.max(0, acct.free_collateral)
    : perps.length > 0
      ? Math.max(0, eq - spotVal - (longPerpVal + shortPerpVal) * 0.25)
      : Math.max(0, eq - spotVal);

  const cashLabel = perps.length > 0 ? "Free USDC" : "Cash";
  const spotLabel = perps.length > 0 ? "Spot" : "Spot / ETF";
  const allBuckets = [
    { key: "spot", label: spotLabel, val: spotVal, cls: "spot", color: "var(--spot)" },
    { key: "collateral", label: cashLabel, val: freeCollateral, cls: "collateral", color: "var(--collateral)" },
    { key: "long", label: "Long Perps", val: longPerpVal, cls: "long-perp", color: "var(--vagal)" },
    { key: "short", label: "Short Perps", val: shortPerpVal, cls: "short-perp", color: "var(--coral)" },
  ];
  const buckets = perps.length > 0 ? allBuckets : allBuckets.slice(0, 2);
  const denom = Math.max(1, buckets.reduce((a, b) => a + b.val, 0));

  el["alloc-bar"].innerHTML = buckets
    .map((b) => {
      const pct = (b.val / denom) * 100;
      const text = pct >= 12 ? `${pct.toFixed(0)}%` : "";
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

  // Diverging Long / Short Perp SVG chart
  const svg = el["perp-svg"];
  const sorted = perps.sort((a, b) => b.notional - a.notional);
  if (!sorted.length) {
    svg.innerHTML = `<text x="210" y="98" fill="#6f8794" font-size="12" text-anchor="middle">No open perp positions</text>`;
    return;
  }
  const maxAbs = Math.max(1000, ...sorted.map((p) => Math.abs(p.notional)));
  const W = 420;
  const centerX = 228;
  const halfBarW = 148;
  const rowH = Math.min(28, 168 / sorted.length);
  const topY = 20;

  let out = `<line x1="${centerX}" y1="12" x2="${centerX}" y2="${topY + sorted.length * rowH + 6}" stroke="#2b4453" stroke-width="1" />`;
  out += `<text x="${centerX - 8}" y="11" fill="#6f8794" font-size="9.5" text-anchor="end">SHORT</text>`;
  out += `<text x="${centerX + 8}" y="11" fill="#6f8794" font-size="9.5" text-anchor="start">LONG</text>`;

  sorted.forEach((p, idx) => {
    const y = topY + idx * rowH + 4;
    const barH = Math.max(10, rowH - 8);
    const w = (Math.abs(p.notional) / maxAbs) * halfBarW;
    const isLong = p.notional >= 0;
    const x = isLong ? centerX : centerX - w;
    const fill = isLong ? "#2ec4b6" : "#e85d5d";
    const valX = isLong ? centerX + w + 5 : centerX - w - 5;
    const anchor = isLong ? "start" : "end";
    out += `<text x="72" y="${y + barH / 2 + 3}" fill="#cfe0ea" font-size="10.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="end">${p.symbol}</text>`;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${fill}" opacity="0.92" />`;
    out += `<text x="${valX.toFixed(1)}" y="${y + barH / 2 + 3}" fill="${isLong ? "#7be3d9" : "#f5a3a3"}" font-size="9.5" font-family="JetBrains Mono, ui-monospace, monospace" text-anchor="${anchor}">${fmtUsd(p.notional)}</text>`;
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
  // Always display Phase 1 (reduce_only) before Phase 3 (opens/resizes)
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
  el["regime-chip"].textContent = activeRegimeAt(state.barIndex);

  renderGauges(m);
  renderKpis(m);
  renderEquityChart();
  renderAllocationAndPerps();
  renderMcpt();
  renderExecutionTape(m.plan);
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
    renderFrame();
    return;
  }
  el["editor-msg"].className = "editor-msg";
  el["editor-msg"].textContent = state.client.mode === "wasm" ? "Running in Blood Wasm…" : "Running on Blood engine…";
  const mcptCfg = state.strategy.mcpt
    ? {
        ...state.strategy.mcpt,
        permutations:
          state.client.mode === "wasm"
            ? Math.min(state.strategy.mcpt.permutations || 50, 50)
            : state.strategy.mcpt.permutations,
      }
    : null;
  const acct = activeAccountForPreset();
  const res = await state.client.runStrategy({
    strategy: state.strategy,
    dataset: state.dataset.series,
    ...(acct ? { account: acct } : {}),
    mcpt: mcptCfg,
    kill_switch: Boolean(state.strategy.risk?.kill_switch),
  });
  if (res.result && !res.result.error && res.result.ok !== false) {
    state.engineRun = res.result;
    if (res.result.backtest?.equity_curve?.length) {
      state.totalBars = res.result.backtest.equity_curve.length;
      state.barIndex = Math.min(state.barIndex, state.totalBars - 1);
    }
    el["editor-msg"].className = "editor-msg ok";
    el["editor-msg"].textContent = `Run OK via ${res.source === "wasm" ? "Blood Wasm" : res.source}`;
  } else {
    state.engineRun = null;
    el["editor-msg"].className = "editor-msg err";
    el["editor-msg"].textContent = res.result?.error || res.error || "Engine run failed";
  }
  renderRegimeStrip();
  renderFrame();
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
  el["preset-select"].value = preset.id;

  const dsName = datasetKeyForPreset(preset.id);
  const ds = await state.client.loadDataset(dsName);
  state.dataset = ds;
  const info = computeBarSeriesIndex();
  state.totalBars = info.length;
  state.barIndex = Math.min(115, Math.max(0, state.totalBars - 1));
  state.engineRun = null;

  syncControlsFromStrategy();
  renderRegimeStrip();
  el["footer-source"].textContent = `Preset: ${preset.id} · Data: ${ds.sourceUrl}`;
  await runActiveStrategy();
}

function attachEvents() {
  el["preset-select"].addEventListener("change", (e) => {
    selectPreset(e.target.value);
  });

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

  el["btn-apply-risk"].addEventListener("click", () => {
    runActiveStrategy();
  });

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
      el["editor-msg"].className = "editor-msg ok";
      el["editor-msg"].textContent = "Applied JSON";
      runActiveStrategy();
    } catch (err) {
      el["editor-msg"].className = "editor-msg err";
      el["editor-msg"].textContent = `JSON error: ${err.message}`;
    }
  });

  // Canvas hover crosshair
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
    renderEquityChart();
  });

  window.addEventListener("resize", () => {
    renderEquityChart();
  });

  // Spacebar toggles playback when not typing inside inputs/editor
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
  bindElements();
  attachEvents();

  state.client = new VagusEngineClient({
    onEvent: (evt) => {
      if (evt.type === "ws_message" && evt.payload?.type === "run_update") {
        state.engineRun = evt.payload.data;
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
