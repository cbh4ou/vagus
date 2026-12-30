/**
 * Vagus Strategy Studio — lean dark-mode web cockpit.
 * Composes @vagus/ui Web Components + studio_builder.js + research_lab.js.
 */

import "./vagus-ui/index.js";
import {
  fmtNum,
  fmtPct,
  fmtSignedPct,
  fmtUsd,
  nsToIsoDate,
  toBigIntNs,
} from "./vagus-ui/tokens.js";
import { VagusEngineClient, parseJsonLossless, parseJsonlLossless } from "./engine_client.js";
import {
  readVisualBuilderIntoStrategy,
  renderVisualBuilder,
  setBuilderTab,
  validateStrategySpec,
} from "./studio_builder.js";
import {
  refreshResearchLab,
  runDefaultSplitEval,
  runLabMcptFan,
  runLabSampleLob,
  wireResearchLab,
} from "./research_lab.js";
import {
  renderDslPresetChips,
  resetQuantCaches,
  runQuantAudit,
  runSignalDsl,
  runSignalStopLab,
  runSweepAndPbo,
  runWfoLab,
  wireQuantLab,
} from "./quant_lab.js";
import { renderTearsheetView, wireTearsheetView } from "./tearsheet_view.js";
import { renderAttributionLab } from "./attribution_lab.js";
import { runPermutePreview } from "./research_lab.js";

const DESK_GROUPS = [
  { id: "equity_pod", label: "Equity Pod" },
  { id: "rates_credit", label: "Rates & Credit" },
  { id: "macro_cta", label: "Macro CTA" },
  { id: "crypto", label: "Crypto" },
  { id: "fail", label: "Fail Cases" },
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
  rates_credit_real: [
    { start: 0, end: 252, name: "2019_easing", color: "rgba(46, 196, 182, 0.06)" },
    { start: 252, end: 505, name: "2020_credit_shock", color: "rgba(240, 169, 67, 0.07)" },
    { start: 505, end: 757, name: "2021_carry", color: "rgba(46, 196, 182, 0.06)" },
    { start: 757, end: 1008, name: "2022_rate_hike", color: "rgba(232, 93, 93, 0.09)" },
    { start: 1008, end: 2009, name: "2023_2026_higher_for_longer", color: "rgba(91, 155, 213, 0.06)" },
  ],
  equities_sectors_real: [
    { start: 0, end: 252, name: "2019_bull", color: "rgba(46, 196, 182, 0.06)" },
    { start: 252, end: 505, name: "2020_dispersion", color: "rgba(240, 169, 67, 0.07)" },
    { start: 505, end: 757, name: "2021_rotation", color: "rgba(46, 196, 182, 0.06)" },
    { start: 757, end: 1008, name: "2022_rate_bear", color: "rgba(232, 93, 93, 0.09)" },
    { start: 1008, end: 2009, name: "2023_2026_cycle", color: "rgba(91, 155, 213, 0.06)" },
  ],
  cta_macro_real: [
    { start: 0, end: 252, name: "2019_goldilocks", color: "rgba(46, 196, 182, 0.06)" },
    { start: 252, end: 505, name: "2020_macro_shock", color: "rgba(240, 169, 67, 0.07)" },
    { start: 505, end: 757, name: "2021_reflation", color: "rgba(46, 196, 182, 0.06)" },
    { start: 757, end: 1008, name: "2022_usd_inflation_trend", color: "rgba(232, 93, 93, 0.09)" },
    { start: 1008, end: 2009, name: "2023_2026_macro", color: "rgba(91, 155, 213, 0.06)" },
  ],
};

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
  mcptPerms: 200,
  lastRunMs: null,
  lastFastPath: null,
  comparePresetId: "",
  compareRun: null,
  vgbnBytes: null,
  customDatasetLabel: null,
  builderTab: "visual",
  labSelectedStrats: new Set(),
  labSelectedBench: new Set(["ew"]),
  labRunCache: new Map(),
  labMcptBands: null,
  labSplitLoaded: false,
  labLobLoaded: false,
  activeTab: "overview",
  auditHash: null,
  auditReport: null,
  auditMs: null,
  sweepHash: null,
  sweepResult: null,
  pboResult: null,
  pboMs: null,
  dslHash: null,
  dslResult: null,
  dslMs: null,
  wfoHash: null,
  wfoResult: null,
  wfoMs: null,
  sigResult: null,
  attWeightsCacheKey: null,
  attWeightsData: null,
  tsAnalyticsKey: null,
  tsAnalyticsReport: null,
  tsLogScale: true,
  tsExportCache: null,
  deskFilter: "all",
};

const el = {};

const ELEMENT_IDS = [
  "preset-select", "version-badge", "btn-upload-data",
  "file-upload-input", "drop-overlay", "btn-tab-visual", "btn-tab-json",
  "visual-builder", "json-builder", "vb-rebal", "vb-slip", "vb-sleeves",
  "vb-msg", "btn-vb-apply", "inst-exp-bm", "inst-vol-bm", "inst-after-tax",
  "inst-tax-paid", "dd-episodes-tbody", "dd-episodes-empty",
  "health-badge", "health-text", "disconnect-banner",
  "btn-retry-connect", "btn-reset", "btn-step-back", "btn-play",
  "btn-step-fwd", "speed-select", "regime-strip", "scrubber", "bar-date",
  "bar-index", "regime-chip", "brake-panel", "mr-floor-slider",
  "mr-floor-val", "hwm-halt-slider", "hwm-halt-val", "kill-row",
  "kill-switch-toggle", "btn-apply-risk", "g-mr-val",
  "g-mr-fill", "g-mr-mark", "g-mr-floor-note", "g-liq-val", "g-liq-fill",
  "g-liq-mark", "g-liq-floor-note", "g-dd-val", "g-dd-fill", "g-dd-mark",
  "g-dd-halt-note", "g-gross-lev", "g-net-exp", "strategy-editor",
  "editor-msg", "btn-validate-json", "btn-apply-json", "hero-chart",
  "kpi-1-label", "kpi-1-val", "kpi-1-sub",
  "kpi-2-label", "kpi-2-val", "kpi-2-sub",
  "kpi-3-label", "kpi-3-val", "kpi-3-sub",
  "kpi-4-label", "kpi-4-val", "kpi-4-sub",
  "kpi-5-label", "kpi-5-val", "kpi-5-sub",
  "kpi-6-val", "kpi-6-sub",
  "alloc-tag", "alloc-bar", "alloc-tbody", "perp-tag",
  "perp-heading", "perp-svg", "mcpt-perms-select",
  "mcpt-svg", "mcpt-empty", "mcpt-pval", "mcpt-obs", "mcpt-dsr",
  "mcpt-verdict", "tape-tbody", "tape-empty", "footer-source",
  "btn-export-svg", "btn-sim-kill", "svg-modal", "svg-modal-body",
  "btn-download-svg", "btn-close-svg",
];

function bindElements() {
  for (const id of ELEMENT_IDS) el[id] = document.getElementById(id);
}

function groupKeyForPreset(preset) {
  if (!preset) return "crypto";
  if (preset._meta?.group) return preset._meta.group;
  const id = String(preset.id || "");
  if (id.includes("fail")) return "fail";
  if (id.startsWith("eqmn_")) return "equity_pod";
  if (id.startsWith("fi_")) return "rates_credit";
  if (id.startsWith("cta_") || id.includes("tradfi") || id.includes("etf")) return "macro_cta";
  return "crypto";
}

function datasetKeyForPreset(presetId) {
  const preset = state.presets.find((p) => p.id === presetId);
  if (preset?._meta?.dataset) return String(preset._meta.dataset).replace(/\.jsonl$/i, "");
  const id = String(presetId || "");
  if (id.startsWith("eqmn_")) return "equities_sectors_real";
  if (id.startsWith("fi_")) return "rates_credit_real";
  if (id.startsWith("cta_")) return "cta_macro_real";
  return id.includes("tradfi") || id.includes("etf") ? "tradfi_etfs_real" : "crypto_spot_real";
}

function activeAccountForPreset() {
  const id = String(state.strategy?.id || "");
  if (
    id.includes("tradfi") ||
    id.includes("etf") ||
    id.startsWith("eqmn_") ||
    id.startsWith("fi_") ||
    id.startsWith("cta_") ||
    id.includes("market_neutral") ||
    id.includes("ls")
  ) {
    return null;
  }
  return state.account;
}

function populatePresetSelect() {
  if (!el["preset-select"]) return;
  const filter = state.deskFilter || "all";
  const visible = state.presets.filter((p) => filter === "all" || groupKeyForPreset(p) === filter);
  const buckets = new Map();
  for (const g of DESK_GROUPS) buckets.set(g.id, []);
  for (const p of visible) {
    const g = groupKeyForPreset(p);
    if (!buckets.has(g)) buckets.set(g, []);
    buckets.get(g).push(p);
  }
  const html = [];
  for (const g of DESK_GROUPS) {
    const arr = buckets.get(g.id) || [];
    if (!arr.length) continue;
    const opts = arr.map((p) => `<option value="${p.id}">${p.name}</option>`).join("");
    html.push(`<optgroup label="${g.label}">${opts}</optgroup>`);
  }
  el["preset-select"].innerHTML = html.join("");
  if (state.activePresetId && visible.some((p) => p.id === state.activePresetId)) {
    el["preset-select"].value = state.activePresetId;
  }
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

function buildEngineRegimeSpans(equityCurve) {
  if (!Array.isArray(equityCurve) || !equityCurve.some((p) => Boolean(p.regime))) return [];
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

export function buildPositionsByBar(backtest, datasetSeries) {
  const curve = backtest?.equity_curve || [];
  const n = curve.length;
  if (!n) return [];
  const trades = [...(backtest?.trades || [])].sort((a, b) => {
    const ta = toBigIntNs(a.ts_ns);
    const tb = toBigIntNs(b.ts_ns);
    return ta < tb ? -1 : ta > tb ? 1 : 0;
  });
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
    for (const sc of symCursors) {
      while (sc.idx < sc.bars.length && toBigIntNs(sc.bars[sc.idx].close_ts_ns) <= barTs) {
        sc.lastClose = Number(sc.bars[sc.idx].close || sc.lastClose);
        sc.idx += 1;
      }
      if (sc.lastClose > 0) lastPriceMap.set(sc.symbol, sc.lastClose);
    }
    while (tIdx < trades.length && toBigIntNs(trades[tIdx].ts_ns) <= barTs) {
      const tr = trades[tIdx];
      const delta = tr.side === "buy" ? Number(tr.qty || 0) : -Number(tr.qty || 0);
      const nextQty = (qtyMap.get(tr.symbol) || 0) + delta;
      if (Math.abs(nextQty) < 1e-10) qtyMap.delete(tr.symbol);
      else qtyMap.set(tr.symbol, nextQty);
      if (Number(tr.fill_price) > 0) lastPriceMap.set(tr.symbol, Number(tr.fill_price));
      tIdx += 1;
    }
    const posList = [];
    for (const [symbol, qty] of qtyMap.entries()) {
      const mark = lastPriceMap.get(symbol) || 0;
      posList.push({ symbol, qty, mark_price: mark, notional: qty * mark });
    }
    posList.sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional));
    out[i] = posList;
  }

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
  for (const r of activeRegimeList()) {
    if (idx >= r.start && idx < r.end) return r.name;
  }
  return "—";
}

function updateModeUI(mode) {
  document.documentElement.dataset.engineMode = mode;
  if (mode === "http_ws" || mode === "wasm") {
    el["disconnect-banner"].hidden = true;
    el["mcpt-empty"].hidden = true;
  } else {
    el["disconnect-banner"].hidden = false;
    el["mcpt-empty"].hidden = false;
  }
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
  const frag = document.createDocumentFragment();
  for (const r of activeRegimeList()) {
    const seg = document.createElement("div");
    const widthPct = ((Math.min(r.end, total) - Math.max(r.start, 0)) / total) * 100;
    seg.style.width = `${Math.max(0, widthPct)}%`;
    seg.style.background = r.color.replace(/0\.\d+\)$/, "0.38)");
    seg.title = `${r.name} (bars ${r.start}–${r.end - 1})`;
    frag.appendChild(seg);
  }
  el["regime-strip"].innerHTML = "";
  el["regime-strip"].appendChild(frag);
}

function normLiqFrac(rawVal, fallback) {
  if (!Number.isFinite(rawVal)) return fallback;
  return Math.max(0, Math.min(1, rawVal > 1.5 ? rawVal / 100 : rawVal));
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

    const mr = Math.max(
      0,
      Math.min(
        1,
        Number.isFinite(pt.margin_ratio)
          ? pt.margin_ratio
          : Number.isFinite(planAtBar?.risk_gauges?.margin_ratio)
            ? planAtBar.risk_gauges.margin_ratio
            : hasPerps
              ? Math.max(0.15, 0.9 - pt.gross_leverage * 0.2)
              : 1.0
      )
    );
    const liq = normLiqFrac(
      Number.isFinite(pt.liq_buffer_pct) ? pt.liq_buffer_pct : planAtBar?.risk_gauges?.liq_buffer_pct,
      hasPerps ? Math.max(0, Math.min(1, mr - 0.1)) : 1.0
    );

    let status = "HEALTHY";
    if (kill) status = "KILL_SWITCH";
    else if (isTerminal && planAtBar?.risk_gauges?.health_status) status = String(planAtBar.risk_gauges.health_status);
    else if (dd >= hwmHalt || pt.regime === "halted") status = "HALTED";
    else if ((hasPerps && (mr < mrFloor || liq < minLiqBuf)) || dd >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5) || pt.gross_leverage > maxGrossLev + 0.005) status = "THROTTLED";

    return {
      source: "engine",
      date: nsToIsoDate(pt.ts_ns),
      regime: pt.regime || activeRegimeAt(i),
      equity: pt.equity,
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

  const primary = state.dataset?.series?.[0];
  const bars = primary?.bars || [];
  const i = Math.max(0, Math.min(idx, Math.max(0, bars.length - 1)));
  const b0 = bars[0]?.close || 1;
  const bi = bars[i]?.close || b0;
  let peakClose = b0;
  for (let k = 0; k <= i; k += 1) if (bars[k].close > peakClose) peakClose = bars[k].close;
  const ddFrac = peakClose > 0 ? Math.max(0, (peakClose - bi) / peakClose) : 0;
  const acct = activeAccountForPreset();
  const positions = acct?.positions || [];
  const hasPerps = positions.some((p) => !isSpotOrEtfSymbol(p.symbol));
  const mrBase = Number.isFinite(acct?.margin_ratio) ? acct.margin_ratio : 1.0;
  const mr = hasPerps ? Math.max(0.1, Math.min(1, mrBase * (1 - ddFrac * 0.9))) : 1.0;
  const liq = hasPerps ? Math.max(0, Math.min(1, (mr - 0.12) * 0.85)) : 1.0;
  const eqBase = Math.max(1, acct?.equity || 100000);
  const netPos = positions.reduce((a, p) => a + (p.notional || 0), 0);
  const grossAll = positions.reduce((a, p) => a + Math.abs(p.notional || 0), 0);
  let status = "HEALTHY";
  if (kill) status = "KILL_SWITCH";
  else if (ddFrac >= hwmHalt) status = "HALTED";
  else if ((hasPerps && (mr < mrFloor || liq < minLiqBuf)) || ddFrac >= (risk.drawdown_throttle_start_frac ?? hwmHalt * 0.5)) status = "THROTTLED";

  return {
    source: "inspector",
    date: bars[i] ? nsToIsoDate(bars[i].close_ts_ns) : "—",
    regime: activeRegimeAt(i),
    primarySymbol: primary?.symbol || "INDEX",
    equity: bi,
    peakEquity: peakClose,
    returnFrac: bi / b0 - 1,
    drawdownFrac: ddFrac,
    sharpe: null,
    grossLev: grossAll / eqBase,
    netExp: netPos / eqBase,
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
  el["g-mr-fill"].style.background = m.marginRatio < m.mrFloor ? "var(--coral)" : m.marginRatio < m.mrFloor + 0.1 ? "var(--amber)" : "var(--vagal)";
  el["g-mr-mark"].style.left = `${Math.max(0, Math.min(100, m.mrFloor * 100))}%`;
  el["g-mr-floor-note"].textContent = `floor ${m.mrFloor.toFixed(2)}`;

  el["g-liq-val"].textContent = fmtPct(m.liqBufferFrac, 1);
  el["g-liq-fill"].style.width = `${Math.max(0, Math.min(100, m.liqBufferFrac * 100))}%`;
  el["g-liq-fill"].style.background = m.liqBufferFrac < m.minLiqBuf ? "var(--coral)" : m.liqBufferFrac < m.minLiqBuf + 0.1 ? "var(--amber)" : "var(--vagal)";
  el["g-liq-mark"].style.left = `${Math.max(0, Math.min(100, m.minLiqBuf * 100))}%`;
  el["g-liq-floor-note"].textContent = `min ${Math.round(m.minLiqBuf * 100)}%`;

  el["g-dd-val"].textContent = fmtPct(m.drawdownFrac, 1);
  el["g-dd-fill"].style.width = `${Math.max(0, Math.min(100, m.drawdownFrac * 100))}%`;
  el["g-dd-fill"].style.background = m.drawdownFrac >= m.hwmHalt ? "var(--coral)" : m.drawdownFrac >= m.hwmHalt * 0.55 ? "var(--amber)" : "var(--vagal)";
  el["g-dd-mark"].style.left = `${Math.max(0, Math.min(100, m.hwmHalt * 100))}%`;
  el["g-dd-halt-note"].textContent = `halt ${Math.round(m.hwmHalt * 100)}%`;
  el["g-gross-lev"].textContent = `${m.grossLev.toFixed(2)}×`;
  el["g-net-exp"].textContent = `${m.netExp >= 0 ? "+" : ""}${m.netExp.toFixed(2)}×`;
}

function renderKpis(m) {
  const isEng = m.source === "engine";
  const bt = state.engineRun?.backtest;
  const bm = bt?.metrics;
  const initEq = Number(bt?.initial_equity || state.strategy?.initial_equity || 100000);

  el["kpi-1-label"].textContent = isEng ? "Final equity" : `${m.primarySymbol} close`;
  el["kpi-1-val"].textContent = isEng || m.equity >= 1000 ? fmtUsd(m.equity) : fmtNum(m.equity, 2);
  el["kpi-1-sub"].textContent = isEng && initEq > 0 ? `${(m.equity / initEq).toFixed(2)}× from ${fmtUsd(initEq)}` : "fixture";

  el["kpi-2-label"].textContent = isEng ? "Total return" : `${m.primarySymbol} return`;
  el["kpi-2-val"].textContent = fmtSignedPct(m.returnFrac, 1);
  el["kpi-2-val"].style.color = m.returnFrac >= 0 ? "var(--vagal)" : "var(--coral)";
  el["kpi-2-sub"].textContent = isEng && bm ? `CAGR ${fmtSignedPct(bm.cagr_frac, 1)}` : "—";

  el["kpi-3-label"].textContent = "Sharpe / Sortino";
  el["kpi-3-val"].textContent = isEng && bm ? `${fmtNum(bm.sharpe, 2)} / ${fmtNum(bm.sortino, 2)}` : "—";
  el["kpi-3-sub"].textContent = isEng && bm ? `Calmar ${fmtNum(bm.calmar, 2)} · Vol ${fmtPct(bm.annual_vol_frac, 1)}` : "—";

  el["kpi-4-label"].textContent = "Max drawdown";
  el["kpi-4-val"].textContent = isEng && bm ? `-${fmtPct(bm.max_drawdown_frac, 1)}` : fmtPct(m.drawdownFrac, 1);
  el["kpi-4-val"].style.color = (isEng && bm ? bm.max_drawdown_frac : m.drawdownFrac) >= m.hwmHalt ? "var(--coral)" : "var(--ink-primary)";
  el["kpi-4-sub"].textContent = isEng && bm ? `${bm.max_drawdown_bars} bars uw` : "—";

  el["kpi-5-label"].textContent = isEng ? "Peak / HWM" : "Asset peak";
  el["kpi-5-val"].textContent = isEng || m.peakEquity >= 1000 ? fmtUsd(m.peakEquity) : fmtNum(m.peakEquity, 2);
  el["kpi-5-sub"].textContent = isEng ? `Cur DD ${fmtPct(m.drawdownFrac, 1)}` : "—";

  el["kpi-6-val"].textContent = isEng && bm ? `${bm.trade_count} / ${fmtNum(bm.profit_factor, 2)}` : "—";
  el["kpi-6-sub"].textContent = isEng && bm ? `Win ${fmtPct(bm.win_rate_frac, 1)} · ${Number(bm.avg_trade_return_bps || 0).toFixed(0)} bps` : "—";
}

function renderHeroChart() {
  const chart = el["hero-chart"];
  if (!chart) return;
  const bt = state.engineRun?.backtest;
  const haltThreshold = Number.isFinite(state.strategy?.risk?.max_drawdown_halt_frac)
    ? state.strategy.risk.max_drawdown_halt_frac
    : 0.25;

  if (bt && Array.isArray(bt.equity_curve) && bt.equity_curve.length > 0) {
    const timestamps = bt.equity_curve.map((p) => p.ts_ns);
    const strategies = [{
      id: state.activePresetId || "strategy",
      name: state.strategy?.name || "Strategy",
      color: "#f0be4a",
      curve: bt.equity_curve.map((p) => Number(p.equity)),
      metrics: bt.metrics,
    }];
    const cmpBt = state.compareRun?.backtest;
    if (cmpBt?.equity_curve?.length === timestamps.length) {
      const cmpPreset = state.presets.find((p) => p.id === state.comparePresetId);
      const cmpLabel = cmpPreset ? `B: ${cmpPreset.name.replace(/^(Classic|Fail Case)\s*·\s*/, "")}` : "Strategy B";
      strategies.push({
        id: state.comparePresetId || "compare_b",
        name: cmpLabel,
        color: "#a78bfa",
        curve: cmpBt.equity_curve.map((p) => Number(p.equity)),
        metrics: cmpBt.metrics,
      });
    }
    const benchmarks = [];
    if (Array.isArray(bt.benchmark_primary_curve) && bt.benchmark_primary_curve.length === timestamps.length) {
      benchmarks.push({
        id: "primary_bm",
        name: bt.benchmark_primary_symbol ? `${bt.benchmark_primary_symbol} B&H` : "Primary B&H",
        color: "#f0a943",
        dashed: true,
        curve: bt.benchmark_primary_curve.map((v) => Number(v)),
      });
    }
    if (Array.isArray(bt.benchmark_ew_curve) && bt.benchmark_ew_curve.length === timestamps.length) {
      benchmarks.push({
        id: "ew_bm",
        name: "EW Universe",
        color: "#6fa8dc",
        dashed: true,
        curve: bt.benchmark_ew_curve.map((v) => Number(v)),
      });
    }
    chart.data = {
      timestamps,
      strategies,
      benchmarks,
      regimes: activeRegimeList(),
      cursorIndex: state.barIndex,
      haltThreshold,
      hideTable: true,
      showDrawdownFill: true,
      holdingsAtBar: (i) => {
        const list = state.positionsByBar[i];
        const eq = Math.max(1, bt.equity_curve[i]?.equity || bt.initial_equity || 100000);
        if (!Array.isArray(list) || !list.length) return "";
        return list.slice(0, 4).map((p) => {
          const w = (p.notional / eq) * 100;
          return `${p.symbol.replace("-PERP", "")} ${w >= 0 ? "+" : ""}${w.toFixed(0)}%`;
        }).join(" · ");
      },
    };
    return;
  }

  const seriesList = state.dataset?.series || [];
  if (!seriesList.length) {
    chart.data = null;
    return;
  }
  const timestamps = seriesList[0].bars.map((b) => b.close_ts_ns);
  const BENCH_BY_DS = {
    rates_credit_real: ["IEF", "TLT", "HYG"],
    equities_sectors_real: ["SPY", "XLK", "XLF"],
    cta_macro_real: ["SPY", "TLT", "GLD", "UUP"],
    tradfi_etfs_real: ["SPY", "GLD", "TLT"],
    crypto_spot_real: ["BTC-USD", "ETH-USD", "SOL-USD"],
  };
  const picks = BENCH_BY_DS[state.dataset?.name] || ["BTC-USD", "ETH-USD", "SOL-USD"];
  const colors = ["#2ec4b6", "#f0a943", "#6fa8dc"];
  const strategies = [];
  const benchmarks = [];
  picks.forEach((sym, idx) => {
    const s = seriesList.find((x) => x.symbol === sym);
    if (!s) return;
    const base = s.bars[0].close || 1;
    const entry = {
      id: sym,
      name: `${sym} (idx 100)`,
      color: colors[idx],
      curve: s.bars.map((b) => (b.close / base) * 100),
    };
    if (idx === 0) strategies.push(entry);
    else benchmarks.push({ ...entry, dashed: true });
  });
  chart.data = {
    timestamps,
    strategies,
    benchmarks,
    regimes: activeRegimeList(),
    cursorIndex: state.barIndex,
    haltThreshold,
    hideTable: true,
    showDrawdownFill: true,
  };
}

function renderCompareStrip() {
  // N-strategy comparison moved to Tab 3 (MCPT & Splits).
}

function renderInstitutionalPanel() {
  const bt = state.engineRun?.backtest;
  if (!bt) {
    el["inst-exp-bm"].textContent = "—";
    el["inst-vol-bm"].textContent = "—";
    el["inst-after-tax"].textContent = "—";
    el["inst-tax-paid"].textContent = "—";
    el["dd-episodes-tbody"].innerHTML = "";
    el["dd-episodes-empty"].hidden = false;
    return;
  }
  el["inst-exp-bm"].textContent = fmtSignedPct(bt.benchmark_exp_matched_return_frac, 1);
  el["inst-vol-bm"].textContent = fmtSignedPct(bt.benchmark_vol_matched_return_frac, 1);
  el["inst-after-tax"].textContent = fmtSignedPct(bt.after_tax_return_frac, 1);
  el["inst-tax-paid"].textContent = fmtUsd(bt.est_short_term_tax_paid);
  const eps = Array.isArray(bt.top_drawdowns) ? bt.top_drawdowns : [];
  if (!eps.length) {
    el["dd-episodes-tbody"].innerHTML = "";
    el["dd-episodes-empty"].hidden = false;
    return;
  }
  el["dd-episodes-empty"].hidden = true;
  el["dd-episodes-tbody"].innerHTML = eps.slice(0, 5).map((ep, idx) => {
    const rec = ep.recovery_ts_ns && String(ep.recovery_ts_ns) !== "0" ? nsToIsoDate(ep.recovery_ts_ns) : "open";
    return `<tr>
      <td class="mono">${idx + 1}</td>
      <td class="mono">${nsToIsoDate(ep.peak_ts_ns)} → ${nsToIsoDate(ep.trough_ts_ns)}</td>
      <td class="mono" style="color:${rec === "open" ? "var(--amber)" : "var(--ink-secondary)"}">${rec}</td>
      <td class="num mono" style="color:var(--coral)">-${fmtPct(ep.depth_frac, 1)}</td>
      <td class="num mono">${ep.duration_bars ?? 0}</td>
    </tr>`;
  }).join("");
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
    if (isSpotOrEtfSymbol(p.symbol)) spotVal += Math.abs(n);
    else {
      if (n >= 0) longPerpVal += n;
      else shortPerpVal += Math.abs(n);
      perps.push({ symbol: p.symbol, notional: n });
    }
  }

  const hasFrac = pt && (pt.spot_frac > 0 || pt.cash_frac > 0 || pt.long_perp_frac > 0 || pt.short_perp_frac > 0);
  let freeCollateral;
  if (hasFrac) {
    spotVal = Math.max(0, Number(pt.spot_frac || 0)) * eq;
    freeCollateral = Math.max(0, Number(pt.cash_frac || 0)) * eq;
    longPerpVal = Math.max(0, Number(pt.long_perp_frac || 0)) * eq;
    shortPerpVal = Math.max(0, Number(pt.short_perp_frac || 0)) * eq;
  } else if (acct && Number.isFinite(acct.free_collateral)) {
    freeCollateral = Math.max(0, acct.free_collateral);
  } else {
    freeCollateral = perps.length > 0 ? Math.max(0, eq - spotVal - (longPerpVal + shortPerpVal) * 0.25) : Math.max(0, eq - spotVal);
  }

  const showPerps = perps.length > 0 || longPerpVal > 1 || shortPerpVal > 1;
  const buckets = [
    { label: showPerps ? "Spot" : "Spot / ETF", val: spotVal, cls: "spot", color: "var(--spot)" },
    { label: showPerps ? "Free USDC" : "Cash", val: freeCollateral, cls: "collateral", color: "var(--collateral)" },
    ...(showPerps ? [
      { label: "Long Perps", val: longPerpVal, cls: "long-perp", color: "var(--vagal)" },
      { label: "Short Perps", val: shortPerpVal, cls: "short-perp", color: "var(--coral)" },
    ] : []),
  ];
  const denom = Math.max(1, buckets.reduce((a, b) => a + b.val, 0));
  el["alloc-bar"].innerHTML = buckets.map((b) => {
    const pct = (b.val / denom) * 100;
    return `<div class="alloc-seg ${b.cls}" style="width:${pct.toFixed(2)}%" title="${b.label}: ${fmtUsd(b.val)}">${pct >= 11 ? `${pct.toFixed(0)}%` : ""}</div>`;
  }).join("");
  el["alloc-tbody"].innerHTML = buckets.map((b) => `<tr><td><span class="dot-inline" style="background:${b.color}"></span>${b.label}</td><td class="mono">${fmtUsd(b.val)}</td><td class="mono">${((b.val / eq) * 100).toFixed(1)}%</td></tr>`).join("");

  const svg = el["perp-svg"];
  if (perps.length > 0) {
    el["perp-heading"].textContent = "Perp sleeve long / short";
    const sorted = perps.sort((a, b) => b.notional - a.notional);
    const maxAbs = Math.max(1000, ...sorted.map((p) => Math.abs(p.notional)));
    const centerX = 244;
    const halfBarW = 122;
    const rowH = Math.min(26, 168 / sorted.length);
    let out = `<line x1="${centerX}" y1="12" x2="${centerX}" y2="${20 + sorted.length * rowH + 6}" stroke="#2b4453" stroke-width="1" />`;
    out += `<text x="${centerX - 8}" y="11" fill="#f5a3a3" font-size="9.5" text-anchor="end">SHORT</text><text x="${centerX + 8}" y="11" fill="#7be3d9" font-size="9.5" text-anchor="start">LONG</text>`;
    sorted.forEach((p, idx) => {
      const y = 20 + idx * rowH + 3;
      const barH = Math.max(9, rowH - 7);
      const w = (Math.abs(p.notional) / maxAbs) * halfBarW;
      const isLong = p.notional >= 0;
      const x = isLong ? centerX : centerX - w;
      out += `<text x="72" y="${y + barH / 2 + 3}" fill="#cfe0ea" font-size="10" font-family="ui-monospace, monospace" text-anchor="end">${p.symbol.replace("-PERP", "")}</text>`;
      out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${isLong ? "#2ec4b6" : "#e85d5d"}" opacity="0.92" />`;
      out += `<text x="${(isLong ? centerX + w + 5 : centerX - w - 5).toFixed(1)}" y="${y + barH / 2 + 3}" fill="${isLong ? "#7be3d9" : "#f5a3a3"}" font-size="9.5" font-family="ui-monospace, monospace" text-anchor="${isLong ? "start" : "end"}">${fmtUsd(p.notional)}</text>`;
    });
    svg.innerHTML = out;
    return;
  }

  el["perp-heading"].textContent = "Active spot positions";
  const spotList = positions.filter((p) => Math.abs(Number(p.notional || 0)) > 1).sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional)).slice(0, 7);
  if (!spotList.length) {
    svg.innerHTML = `<text x="210" y="98" fill="#6f8794" font-size="12" text-anchor="middle">100% Cash at bar ${state.barIndex + 1}</text>`;
    return;
  }
  const maxVal = Math.max(1000, ...spotList.map((p) => Math.abs(p.notional)));
  const rowH = Math.min(26, 168 / spotList.length);
  let out = `<text x="88" y="11" fill="#7b94a2" font-size="9.5" text-anchor="start">POSITION NOTIONAL &amp; WEIGHT</text>`;
  spotList.forEach((p, idx) => {
    const y = 18 + idx * rowH + 3;
    const barH = Math.max(10, rowH - 7);
    const w = (Math.abs(p.notional) / maxVal) * 212;
    out += `<text x="78" y="${y + barH / 2 + 3}" fill="#cfe0ea" font-size="10.5" font-family="ui-monospace, monospace" text-anchor="end">${p.symbol.replace("-USD", "")}</text>`;
    out += `<rect x="88" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="#5b9bd5" opacity="0.9" />`;
    out += `<text x="${(88 + w + 6).toFixed(1)}" y="${y + barH / 2 + 3}" fill="#bfe0fb" font-size="9.5" font-family="ui-monospace, monospace" text-anchor="start">${fmtUsd(p.notional)} (${((p.notional / eq) * 100).toFixed(1)}%)</text>`;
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
    counts = new Array(20).fill(0);
    const denom = Math.max(1e-9, maxV - minV);
    for (const s of scores) counts[Math.min(19, Math.max(0, Math.floor(((s - minV) / denom) * 20)))] += 1;
  }
  if (!Number.isFinite(minV)) minV = 0;
  if (!Number.isFinite(maxV) || maxV <= minV) maxV = minV + 1;
  const maxC = Math.max(1, ...counts);
  const W = 420, H = 185, padL = 34, padR = 26, padT = 22, padB = 26;
  const plotW = W - padL - padR, plotH = H - padT - padB, bw = plotW / counts.length;
  let out = counts.map((c, i) => {
    const h = (c / maxC) * plotH;
    return `<rect x="${(padL + i * bw + 1).toFixed(1)}" y="${(padT + plotH - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#2d4c5c" />`;
  }).join("");
  const obsFrac = Math.max(0, Math.min(1, (obs - minV) / (maxV - minV)));
  const obsX = padL + obsFrac * plotW;
  const obsAnchor = obsFrac > 0.72 ? "end" : "start";
  out += `<line x1="${obsX.toFixed(1)}" y1="${padT}" x2="${obsX.toFixed(1)}" y2="${padT + plotH}" stroke="#2ec4b6" stroke-width="2" />`;
  out += `<text x="${(obsAnchor === "end" ? obsX - 5 : obsX + 5).toFixed(1)}" y="${padT - 6}" fill="#2ec4b6" font-size="10" font-family="ui-monospace, monospace" text-anchor="${obsAnchor}">obs ${obs.toFixed(2)}</text>`;
  out += `<text x="${padL}" y="${H - 8}" fill="#6f8794" font-size="9.5" font-family="ui-monospace, monospace">${minV.toFixed(2)}</text>`;
  out += `<text x="${W - padR}" y="${H - 8}" fill="#6f8794" font-size="9.5" font-family="ui-monospace, monospace" text-anchor="end">${maxV.toFixed(2)}</text>`;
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
  el["tape-tbody"].innerHTML = sorted.map((it) => {
    const isP1 = Boolean(it.reduce_only);
    return `<tr>
      <td><span class="phase-pill ${isP1 ? "p1" : "p3"}">${isP1 ? "P1 reduce" : "P3 open"}</span></td>
      <td class="mono">${it.symbol}</td>
      <td class="${it.side === "buy" ? "side-buy" : "side-sell"}">${it.side}</td>
      <td class="num mono">${Number(it.qty).toFixed(4).replace(/\.?0+$/, "")}</td>
      <td class="num mono">${fmtUsd(it.estimated_notional)}</td>
      <td class="mono" style="color:var(--ink-secondary)">${it.reason || "rebalance"}</td>
    </tr>`;
  }).join("");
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
  renderHeroChart();
  renderCompareStrip();
  renderInstitutionalPanel();
  renderAllocationAndPerps(m);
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
  const stepMs = 1000 / (14 * state.speed);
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
  if (state.barIndex >= state.totalBars - 1) state.barIndex = 0;
  state.playing = true;
  state.lastTickMs = 0;
  el["btn-play"].textContent = "Pause";
  state.rafId = requestAnimationFrame(tickPlayback);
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
    el["editor-msg"].className = "editor-msg ok";
    el["editor-msg"].textContent = "";
    el["vb-msg"].className = "editor-msg ok";
    el["vb-msg"].textContent = "";
  } else {
    state.engineRun = null;
    state.engineRegimes = [];
    state.positionsByBar = [];
    state.lastRunMs = null;
    state.lastFastPath = null;
    el["editor-msg"].className = "editor-msg err";
    el["editor-msg"].textContent = res.result?.error || res.error || "Engine run failed";
    el["vb-msg"].className = "editor-msg err";
    el["vb-msg"].textContent = res.result?.error || res.error || "Run failed";
  }
  resetQuantCaches(state);
  state.labSplitLoaded = false;
  state.labMcptBands = null;
  renderRegimeStrip();
  renderFrame();
  refreshResearchLab(state, datasetKeyForPreset).catch(() => {});
  runActiveTabData(state.activeTab).catch(() => {});
}

async function runActiveTabData(tab) {
  if (state.client?.mode === "inspector") return;
  if (tab === "tearsheet") {
    await renderTearsheetView(state, selectPreset);
  } else if (tab === "attribution") {
    await renderAttributionLab(state);
  } else if (tab === "audit") {
    await runQuantAudit(state, false);
    await runSweepAndPbo(state, false);
    if (!state.wfoResult) await runWfoLab(state, false);
  } else if (tab === "mcpt") {
    await Promise.all([runLabMcptFan(state, false), runDefaultSplitEval(state, false), runPermutePreview(state)]);
    const lc = document.getElementById("lab-compare-chart");
    if (lc && typeof lc.refresh === "function") lc.refresh();
  } else if (tab === "dsl") {
    await runSignalDsl(state, false);
    if (!state.sigResult) await runSignalStopLab(state);
  } else if (tab === "risk") {
    if (!state.labLobLoaded) await runLabSampleLob(state);
  } else if (tab === "overview") {
    if (el["hero-chart"] && typeof el["hero-chart"].refresh === "function") el["hero-chart"].refresh();
  }
}

function activateTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".wb-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.querySelectorAll(".tab-pane").forEach((pane) => {
    pane.hidden = pane.dataset.pane !== tab;
  });
  runActiveTabData(tab).catch(() => {});
}

async function handleDataFile(file) {
  if (!file) return;
  const text = await file.text();
  const lower = file.name.toLowerCase();
  let series = null;
  if (lower.endsWith(".csv")) {
    const parsed = state.client.parseCsvWasm(text);
    if (parsed.error || !parsed.series) {
      el["vb-msg"].className = "editor-msg err";
      el["vb-msg"].textContent = parsed.error || "CSV parse error";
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
  if (!series?.length || !series[0].bars?.length) {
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
  const res = await state.client.planRebalance({
    strategy: state.strategy,
    account: state.engineRun?.backtest?.final_account || activeAccountForPreset() || undefined,
    dataset: state.dataset.series,
    kill_switch: Boolean(state.strategy.risk?.kill_switch),
  });
  if (res.plan && !res.plan.error && state.engineRun) state.engineRun.plan = res.plan;
  renderFrame();
}

let lastDashboardSvg = null;

async function openDashboardSvgModal() {
  if (!state.strategy || !state.dataset) return;
  el["svg-modal-body"].textContent = "Rendering Dashboard SVG via Blood…";
  if (typeof el["svg-modal"].showModal === "function") el["svg-modal"].showModal();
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
    el["svg-modal-body"].textContent = "Dashboard SVG requires Blood Wasm (`./vagus.wasm`) or `vagus serve`.";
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
  state.customDatasetLabel = null;
  state.vgbnBytes = state.client.getOrEncodeVgbn(ds.series);
  state.totalBars = ds.series?.[0]?.bars?.length || 0;
  state.barIndex = Math.max(0, state.totalBars - 1);
  state.engineRun = null;
  state.compareRun = null;
  state.labRunCache.clear();
  state.labMcptBands = null;
  state.labSplitLoaded = false;
  state.labSelectedStrats = new Set([preset.id]);
  state.positionsByBar = [];
  state.engineRegimes = [];
  resetQuantCaches(state);
  const dslEd = document.getElementById("dsl-expr-editor");
  if (dslEd) delete dslEd.dataset.userEdited;
  renderDslPresetChips(state);

  syncControlsFromStrategy();
  renderVisualBuilder(state, el);
  renderRegimeStrip();
  el["footer-source"].textContent = `${preset.id} · ${ds.sourceUrl}`;
  await runActiveStrategy();
}

function attachEvents() {
  document.querySelectorAll(".wb-tab").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });
  el["preset-select"].addEventListener("change", (e) => selectPreset(e.target.value));
  document.querySelectorAll("[data-studio-desk]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.deskFilter = btn.dataset.studioDesk || "all";
      document.querySelectorAll("[data-studio-desk]").forEach((b) => b.classList.toggle("active", b === btn));
      populatePresetSelect();
      const first = el["preset-select"].querySelector("option");
      if (first && first.value !== state.activePresetId) {
        await selectPreset(first.value);
      }
    });
  });
  if (el["btn-sim-kill"]) {
    el["btn-sim-kill"].addEventListener("click", () => {
      const next = !el["kill-switch-toggle"].checked;
      el["kill-switch-toggle"].checked = next;
      el["kill-switch-toggle"].dispatchEvent(new Event("change"));
      el["btn-sim-kill"].textContent = next ? "Disarm kill switch" : "Simulate kill switch";
    });
  }
  el["btn-upload-data"].addEventListener("click", () => el["file-upload-input"].click());
  el["file-upload-input"].addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (file) await handleDataFile(file);
    e.target.value = "";
  });
  el["btn-tab-visual"].addEventListener("click", () => setBuilderTab(state, el, "visual"));
  el["btn-tab-json"].addEventListener("click", () => setBuilderTab(state, el, "json"));
  el["btn-vb-apply"].addEventListener("click", () => {
    readVisualBuilderIntoStrategy(state, el);
    runActiveStrategy();
  });

  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    el["drop-overlay"].hidden = false;
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el["drop-overlay"].hidden = true;
  });
  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    dragDepth = 0;
    el["drop-overlay"].hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleDataFile(file);
  });

  el["mcpt-perms-select"].addEventListener("change", (e) => {
    state.mcptPerms = Number(e.target.value) || 200;
    runActiveStrategy();
  });
  el["btn-retry-connect"].addEventListener("click", async () => {
    const conn = await state.client.connect();
    updateModeUI(conn.mode, conn.detail);
    await runActiveStrategy();
  });
  el["btn-play"].addEventListener("click", togglePlayback);
  el["btn-reset"].addEventListener("click", () => { stopPlayback(); state.barIndex = 0; renderFrame(); });
  el["btn-step-back"].addEventListener("click", () => { stopPlayback(); state.barIndex = Math.max(0, state.barIndex - 1); renderFrame(); });
  el["btn-step-fwd"].addEventListener("click", () => { stopPlayback(); state.barIndex = Math.min(Math.max(0, state.totalBars - 1), state.barIndex + 1); renderFrame(); });
  el["speed-select"].addEventListener("change", (e) => { state.speed = Number(e.target.value) || 1; });
  el["scrubber"].addEventListener("input", (e) => { stopPlayback(); state.barIndex = Number(e.target.value) || 0; renderFrame(); });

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
  el["btn-close-svg"].addEventListener("click", () => { if (typeof el["svg-modal"].close === "function") el["svg-modal"].close(); });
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
        el["editor-msg"].className = wres?.result?.ok ? "editor-msg ok" : "editor-msg err";
        el["editor-msg"].textContent = wres?.result?.ok ? "Valid via Blood Wasm" : (wres?.result?.error || wres?.error || "Validation failed");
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
      renderVisualBuilder(state, el);
      el["editor-msg"].className = "editor-msg ok";
      el["editor-msg"].textContent = "Applied JSON";
      runActiveStrategy();
    } catch (err) {
      el["editor-msg"].className = "editor-msg err";
      el["editor-msg"].textContent = `JSON error: ${err.message}`;
    }
  });

  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlayback();
    } else if (e.key === "1") activateTab("overview");
    else if (e.key === "2") activateTab("tearsheet");
    else if (e.key === "3") activateTab("attribution");
    else if (e.key === "4") activateTab("audit");
    else if (e.key === "5") activateTab("mcpt");
    else if (e.key === "6") activateTab("dsl");
    else if (e.key === "7") activateTab("risk");
  });
}

async function init() {
  if (typeof document === "undefined") return;
  bindElements();
  attachEvents();
  wireResearchLab(state);
  wireQuantLab(state);
  wireTearsheetView(state);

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

  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const reqPreset = params?.get("preset") || "";
  const reqTab = params?.get("tab") || "";
  const validTabs = new Set(["overview", "tearsheet", "attribution", "audit", "mcpt", "dsl", "risk"]);

  const conn = await state.client.connect();
  if (conn.version && el["version-badge"]) el["version-badge"].textContent = `v${conn.version.split(" ")[0]}`;
  updateModeUI(conn.mode, conn.detail);
  try {
    state.presets = await state.client.loadPresets(conn.presetsPayload || null);
    populatePresetSelect();
    const [acctRes, venueRes] = await Promise.all([
      state.client.loadAccountSnapshot(),
      state.client.loadVenueRules(),
    ]);
    state.account = acctRes.account;
    state.venues = venueRes.venues;
    if (state.presets.length > 0) {
      const initialPreset = state.presets.find((p) => p.id === reqPreset)?.id || state.presets[0].id;
      await selectPreset(initialPreset);
      if (reqTab && validTabs.has(reqTab)) activateTab(reqTab);
    }
  } catch (err) {
    el["footer-source"].textContent = `Load error: ${String(err)}`;
  }
}

init();
