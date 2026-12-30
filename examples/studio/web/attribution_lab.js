/**
 * Attribution, Exposure, Correlation & Round-Trip Trade Anatomy (Tab 3).
 * Powered live by vagus_eval_weights_json, BacktestResult.attribution,
 * BacktestResult.round_trip_trades, and dataset returns in Wasm32.
 */

import { escapeHtml, fmtNum, fmtPct, fmtSignedPct, fmtUsd, nsToIsoDate } from "./vagus-ui/tokens.js";

const PALETTE = [
  "#f0be4a", "#2ec4b6", "#5b9bd5", "#a78bfa", "#f0a943",
  "#e85d5d", "#38bdf8", "#84cc16", "#f472b6", "#94a3b8",
];

function $(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

function downsample(arr, maxN = 240) {
  if (arr.length <= maxN) return arr.map((v, i) => [i, v]);
  const out = [];
  for (let i = 0; i < maxN; i += 1) {
    const idx = Math.round((i * (arr.length - 1)) / (maxN - 1));
    out.push([idx, arr[idx]]);
  }
  return out;
}

function buildWeightStackSvg(ewData, bt) {
  const syms = ewData?.symbols || [];
  const weights = ewData?.weights || [];
  const ts = ewData?.timestamps || [];
  if (!syms.length || !weights.length) return `<div class="muted" style="padding:14px">No weight series returned.</div>`;

  const sampled = downsample(weights, 220);
  const nCols = sampled.length;
  const W = 900, H = 270, pl = 52, pr = 16, pt = 14, pb = 22, gap = 22;
  const topH = 148, botTop = pt + topH + gap, botH = H - pt - pb - gap - topH, pw = W - pl - pr;
  const cw = pw / nCols;

  let maxPos = 0.2;
  let maxNeg = -0.05;
  for (const [, row] of sampled) {
    let p = 0;
    let ng = 0;
    for (let s = 0; s < syms.length; s += 1) {
      const w = Number(row[s] || 0);
      if (w >= 0) p += w; else ng += w;
    }
    if (p > maxPos) maxPos = p;
    if (ng < maxNeg) maxNeg = ng;
  }
  maxPos *= 1.08;
  maxNeg = maxNeg < -0.06 ? maxNeg * 1.08 : 0;
  const yAt = (v) => pt + ((maxPos - v) / Math.max(1e-9, maxPos - maxNeg)) * topH;
  const y0 = yAt(0);

  let bars = "";
  for (let ci = 0; ci < nCols; ci += 1) {
    const row = sampled[ci][1];
    const x = pl + ci * cw;
    let posAcc = 0;
    let negAcc = 0;
    for (let s = 0; s < syms.length; s += 1) {
      const w = Number(row[s] || 0);
      if (Math.abs(w) < 0.005) continue;
      const col = PALETTE[s % PALETTE.length];
      if (w > 0) {
        const yTop = yAt(posAcc + w);
        const h = yAt(posAcc) - yTop;
        if (h > 0.4) bars += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${(cw + 0.4).toFixed(1)}" height="${h.toFixed(1)}" fill="${col}" fill-opacity="0.86"/>`;
        posAcc += w;
      } else {
        const yTop = yAt(negAcc);
        const h = yAt(negAcc + w) - yTop;
        if (h > 0.4) bars += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${(cw + 0.4).toFixed(1)}" height="${h.toFixed(1)}" fill="${col}" fill-opacity="0.82"/>`;
        negAcc += w;
      }
    }
  }

  // Gross & Net leverage ribbon from backtest.equity_curve
  const eqc = bt?.equity_curve || [];
  const eqS = downsample(eqc, 220);
  let levMax = 1.0;
  let levMin = 0.0;
  for (const [, p] of eqS) {
    levMax = Math.max(levMax, Number(p.gross_leverage || 0));
    levMin = Math.min(levMin, Number(p.net_leverage || 0));
  }
  levMax *= 1.1;
  levMin = levMin < -0.05 ? levMin * 1.1 : 0;
  const xL = (ci) => pl + (ci / Math.max(1, eqS.length - 1)) * pw;
  const yL = (v) => botTop + ((levMax - v) / Math.max(1e-9, levMax - levMin)) * botH;
  const grossD = eqS.map(([, p], ci) => `${ci === 0 ? "M" : "L"}${xL(ci).toFixed(1)},${yL(Number(p.gross_leverage || 0)).toFixed(1)}`).join("");
  const netD = eqS.map(([, p], ci) => `${ci === 0 ? "M" : "L"}${xL(ci).toFixed(1)},${yL(Number(p.net_leverage || 0)).toFixed(1)}`).join("");

  const legend = syms.slice(0, 10).map((s, i) => `<span class="att-leg"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${escapeHtml(s)}</span>`).join("");
  const d0 = ts.length ? nsToIsoDate(ts[0]) : "";
  const d1 = ts.length ? nsToIsoDate(ts[ts.length - 1]) : "";
  return `<div class="att-legend mono">${legend}</div>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
      <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
      ${bars}
      <line x1="${pl}" y1="${y0.toFixed(1)}" x2="${W - pr}" y2="${y0.toFixed(1)}" stroke="#e6eef2" stroke-opacity="0.45" stroke-width="1"/>
      <text x="${pl - 6}" y="${pt + 9}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace,monospace">+${(maxPos * 100).toFixed(0)}%</text>
      <text x="${pl - 6}" y="${(y0 + 3).toFixed(1)}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace,monospace">0%</text>
      ${maxNeg < 0 ? `<text x="${pl - 6}" y="${pt + topH}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace,monospace">${(maxNeg * 100).toFixed(0)}%</text>` : ""}
      <text x="${pl}" y="${botTop - 5}" fill="#a7bac5" font-size="8.5" font-family="ui-monospace,monospace">Gross Lev (gold) · Net Exp (teal)</text>
      <rect x="${pl}" y="${botTop}" width="${pw}" height="${botH}" fill="#080e14" stroke="#172530"/>
      ${levMin < 0 ? `<line x1="${pl}" y1="${yL(0).toFixed(1)}" x2="${W - pr}" y2="${yL(0).toFixed(1)}" stroke="#2b4453" stroke-dasharray="3 3"/>` : ""}
      <path d="${grossD}" fill="none" stroke="#f0be4a" stroke-width="1.4"/>
      <path d="${netD}" fill="none" stroke="#2ec4b6" stroke-width="1.3" stroke-dasharray="3 2"/>
      <text x="${pl - 6}" y="${botTop + 9}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${levMax.toFixed(1)}×</text>
      <text x="${pl - 6}" y="${botTop + botH}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${levMin.toFixed(1)}×</text>
      <text x="${pl}" y="${H - 5}" fill="#6f8794" font-size="9" font-family="ui-monospace,monospace">${d0}</text>
      <text x="${W - pr}" y="${H - 5}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace,monospace">${d1}</text>
    </svg>`;
}

function buildAssetAttributionHtml(byAsset) {
  const rows = [...(byAsset || [])].map((a) => ({ ...a, net: Number(a.realized_pnl || 0) + Number(a.unrealized_pnl || 0) }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  if (!rows.length) return `<div class="muted">No asset attribution.</div>`;
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  const bars = rows.slice(0, 10).map((r) => {
    const pct = Math.min(100, (Math.abs(r.net) / maxAbs) * 100);
    const col = r.net >= 0 ? "#2ec4b6" : "#e85d5d";
    return `<div class="att-bar-row"><span class="mono">${escapeHtml(r.symbol)}</span>
      <div class="att-bar-track"><div class="att-bar-fill" style="width:${pct.toFixed(1)}%;background:${col}"></div></div>
      <span class="mono num" style="color:${col}">${fmtUsd(r.net)}</span></div>`;
  }).join("");
  const tbody = rows.map((r) => `<tr><td class="mono">${escapeHtml(r.symbol)}</td><td class="num mono">${fmtUsd(r.realized_pnl)}</td><td class="num mono">${fmtUsd(r.unrealized_pnl)}</td><td class="num mono muted">${fmtUsd(r.fees_paid + r.slippage_cost)}</td><td class="num mono">${r.trade_count}</td></tr>`).join("");
  return `<div class="att-bars">${bars}</div><div class="att-tbl-wrap"><table class="tape-table"><thead><tr><th>Symbol</th><th class="num">Real.</th><th class="num">Unreal.</th><th class="num">Cost</th><th class="num">Fills</th></tr></thead><tbody>${tbody}</tbody></table></div>`;
}

function buildRegimeAttributionHtml(byRegime, totalBars) {
  const rows = [...(byRegime || [])].sort((a, b) => b.bars - a.bars);
  if (!rows.length) return `<div class="muted">No regime attribution.</div>`;
  const denom = Math.max(1, totalBars || rows.reduce((a, r) => a + r.bars, 0));
  const tbody = rows.map((r) => {
    const col = r.pnl >= 0 ? "var(--vagal)" : "var(--coral)";
    return `<tr><td class="mono">${escapeHtml(r.regime || "—")}</td><td class="num mono">${r.bars} <span class="muted">(${((r.bars / denom) * 100).toFixed(0)}%)</span></td><td class="num mono" style="color:${col}">${fmtSignedPct(r.cumulative_return_frac, 1)}</td><td class="num mono" style="color:${col}">${fmtUsd(r.pnl).replace(".00", "")}</td></tr>`;
  }).join("");
  return `<div class="att-tbl-wrap"><table class="tape-table att-compact"><thead><tr><th>Regime</th><th class="num">Bars (%)</th><th class="num">Cum Ret</th><th class="num">PnL</th></tr></thead><tbody>${tbody}</tbody></table></div>`;
}

function buildFrictionSvg(bt) {
  const f = bt?.attribution?.friction || {
    total_fees: bt?.metrics?.total_fees || 0,
    total_funding: bt?.metrics?.total_funding || 0,
    total_slippage: bt?.metrics?.total_slippage || 0,
    total_friction: (bt?.metrics?.total_fees || 0) + (bt?.metrics?.total_funding || 0) + (bt?.metrics?.total_slippage || 0),
    friction_bps_of_initial: 0,
  };
  const trades = bt?.trades || [];
  let cum = 0;
  const pts = [];
  const step = Math.max(1, Math.floor(trades.length / 120));
  for (let i = 0; i < trades.length; i += 1) {
    cum += Number(trades[i].fee || 0) + Number(trades[i].slippage_cost || 0);
    if (i % step === 0 || i === trades.length - 1) pts.push(cum);
  }
  const maxC = Math.max(1, ...pts);
  const W = 380, H = 135, pl = 48, pr = 12, pt = 14, pb = 22, pw = W - pl - pr, ph = H - pt - pb;
  const d = pts.map((v, i) => `${i === 0 ? "M" : "L"}${(pl + (i / Math.max(1, pts.length - 1)) * pw).toFixed(1)},${(pt + ((maxC - v) / maxC) * ph).toFixed(1)}`).join("");
  const tot = Math.max(1e-6, Math.abs(f.total_fees) + Math.abs(f.total_funding) + Math.abs(f.total_slippage));
  const wf = (Math.abs(f.total_fees) / tot) * 100;
  const ws = (Math.abs(f.total_slippage) / tot) * 100;
  const wfn = (Math.abs(f.total_funding) / tot) * 100;
  return `<div class="att-fric-bar"><div style="width:${wf.toFixed(1)}%;background:#5b9bd5" title="Fees"></div><div style="width:${ws.toFixed(1)}%;background:#f0a943" title="Slippage"></div><div style="width:${wfn.toFixed(1)}%;background:#e85d5d" title="Funding"></div></div>
    <div class="att-fric-kpis mono"><span>Fees <b>${fmtUsd(f.total_fees)}</b></span><span>Slip <b>${fmtUsd(f.total_slippage)}</b></span><span>Fund <b>${fmtUsd(f.total_funding)}</b></span><span>Drag <b>${(f.friction_bps_of_initial || 0).toFixed(0)}bp</b></span></div>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
      <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
      ${pts.length > 1 ? `<path d="${d}" fill="none" stroke="#f0a943" stroke-width="1.6"/>` : ""}
      <text x="${pl - 5}" y="${pt + 8}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${fmtUsd(maxC)}</text>
      <text x="${pl - 5}" y="${pt + ph}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">$0</text>
      <text x="${pl + 5}" y="${pt + 10}" fill="#a7bac5" font-size="8.5" font-family="ui-monospace,monospace">Cumulative Fees + Slippage</text>
    </svg>`;
}

function buildCorrelationHtml(seriesList) {
  const syms = (seriesList || []).filter((s) => s.bars?.length > 10).slice(0, 12);
  if (syms.length < 2) return `<div class="muted">Need ≥ 2 symbols.</div>`;
  const retMaps = syms.map((s) => {
    const map = new Map();
    for (let i = 1; i < s.bars.length; i += 1) {
      const p0 = Number(s.bars[i - 1].close || 0);
      const p1 = Number(s.bars[i].close || 0);
      if (p0 > 0) map.set(String(s.bars[i].close_ts_ns), (p1 - p0) / p0);
    }
    return map;
  });
  const corrColor = (r) => {
    if (r >= 0) return `rgba(46,196,182,${(0.10 + r * 0.65).toFixed(2)})`;
    return `rgba(232,93,93,${(0.10 + Math.abs(r) * 0.65).toFixed(2)})`;
  };
  const pearson = (ma, mb) => {
    const xa = [];
    const xb = [];
    for (const [k, va] of ma.entries()) {
      const vb = mb.get(k);
      if (vb !== undefined) { xa.push(va); xb.push(vb); }
    }
    if (xa.length < 10) return 0;
    const meanA = xa.reduce((a, b) => a + b, 0) / xa.length;
    const meanB = xb.reduce((a, b) => a + b, 0) / xb.length;
    let cov = 0, va = 0, vb = 0;
    for (let i = 0; i < xa.length; i += 1) {
      const da = xa[i] - meanA;
      const db = xb[i] - meanB;
      cov += da * db; va += da * da; vb += db * db;
    }
    return va > 1e-18 && vb > 1e-18 ? cov / Math.sqrt(va * vb) : 0;
  };
  const head = `<tr><th></th>${syms.map((s) => `<th class="mono">${escapeHtml(s.symbol.replace("-USD", ""))}</th>`).join("")}</tr>`;
  const rows = syms.map((s, i) => {
    const cells = syms.map((_, j) => {
      const r = i === j ? 1 : pearson(retMaps[i], retMaps[j]);
      return `<td class="mono" style="background:${corrColor(r)};text-align:center">${r.toFixed(2)}</td>`;
    }).join("");
    return `<tr><td class="yr mono">${escapeHtml(s.symbol.replace("-USD", ""))}</td>${cells}</tr>`;
  }).join("");
  return `<table class="ts-hm corr-hm"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

export function buildMaeMfeSvg(roundTrips) {
  const rts = (roundTrips || []).filter((t) => Number.isFinite(t.mae_frac) && Number.isFinite(t.mfe_frac));
  if (!rts.length) return `<div class="muted" style="padding:18px">No closed round-trip trades.</div>`;
  const sample = rts.length > 400 ? rts.slice(rts.length - 400) : rts;
  const maxX = Math.max(0.05, ...sample.map((t) => Math.abs(Number(t.mae_frac))));
  const maxY = Math.max(0.05, ...sample.map((t) => Math.max(0, Number(t.mfe_frac))));
  const lim = Math.min(1.5, Math.max(maxX, maxY) * 1.05);
  const W = 420, H = 225, pl = 44, pr = 14, pt = 18, pb = 26, pw = W - pl - pr, ph = H - pt - pb;
  const xAt = (v) => pl + (Math.min(lim, Math.max(0, v)) / lim) * pw;
  const yAt = (v) => pt + ((lim - Math.min(lim, Math.max(0, v))) / lim) * ph;
  const dots = sample.map((t) => {
    const cx = xAt(Math.abs(Number(t.mae_frac)));
    const cy = yAt(Math.max(0, Number(t.mfe_frac)));
    const fill = t.net_pnl >= 0 ? "rgba(46,196,182,0.72)" : "rgba(232,93,93,0.68)";
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.9" fill="${fill}"/>`;
  }).join("");
  const meanMae = rts.reduce((a, t) => a + Math.abs(Number(t.mae_frac)), 0) / rts.length;
  const meanMfe = rts.reduce((a, t) => a + Math.max(0, Number(t.mfe_frac)), 0) / rts.length;
  const edge = meanMae > 1e-9 ? meanMfe / meanMae : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
    <line x1="${pl}" y1="${pt + ph}" x2="${W - pr}" y2="${pt}" stroke="#2b4453" stroke-dasharray="4 3"/>
    ${dots}
    <line x1="${pl}" y1="${pt + ph}" x2="${W - pr}" y2="${pt + ph}" stroke="#2b4453"/>
    <line x1="${pl}" y1="${pt}" x2="${pl}" y2="${pt + ph}" stroke="#2b4453"/>
    <text x="${pl + 6}" y="12" fill="#f0be4a" font-size="9" font-family="ui-monospace,monospace">Edge Ratio (MFE/|MAE|): ${edge.toFixed(2)}× · n=${rts.length}</text>
    <text x="${pl + pw / 2}" y="${H - 6}" text-anchor="middle" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">|MAE| (%)</text>
    <text x="${pl - 5}" y="${pt + 7}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${(lim * 100).toFixed(0)}%</text>
    <text x="${W - pr}" y="${H - 6}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${(lim * 100).toFixed(0)}%</text>
  </svg>`;
}

function buildTradeHistAndStats(roundTrips) {
  const rts = (roundTrips || []).filter((t) => Number.isFinite(t.return_frac));
  if (!rts.length) return `<div class="muted" style="padding:18px">No round-trip trades.</div>`;
  const rets = rts.map((t) => Number(t.return_frac));
  const wins = rets.filter((r) => r > 0);
  const losses = rets.filter((r) => r <= 0);
  const holds = rts.map((t) => Number(t.hold_bars || 0)).sort((a, b) => a - b);
  const medHold = holds[Math.floor(holds.length / 2)] ?? 0;
  const avgWin = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0;
  const avgLoss = losses.length ? Math.abs(losses.reduce((a, b) => a + b, 0) / losses.length) : 0;
  const payoff = avgLoss > 1e-9 ? avgWin / avgLoss : 0;

  const lo = Math.max(-0.6, Math.min(-0.05, ...rets));
  const hi = Math.min(0.8, Math.max(0.05, ...rets));
  const bins = 20;
  const counts = new Array(bins).fill(0);
  for (const r of rets) {
    const idx = Math.max(0, Math.min(bins - 1, Math.floor(((r - lo) / (hi - lo)) * bins)));
    counts[idx] += 1;
  }
  const maxC = Math.max(1, ...counts);
  const W = 420, H = 155, pl = 34, pr = 12, pt = 14, pb = 24, pw = W - pl - pr, ph = H - pt - pb;
  const bw = pw / bins;
  const rects = counts.map((c, i) => {
    const h = (c / maxC) * ph;
    const mid = lo + ((i + 0.5) / bins) * (hi - lo);
    return `<rect x="${(pl + i * bw + 1).toFixed(1)}" y="${(pt + ph - h).toFixed(1)}" width="${Math.max(2, bw - 2).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" fill="${mid >= 0 ? "rgba(46,196,182,0.72)" : "rgba(232,93,93,0.72)"}" rx="1"/>`;
  }).join("");
  const kpis = `
    <div class="att-rt-kpis">
      <div class="kpi-mini"><div class="k-label">Closed</div><div class="k-val mono">${rts.length}</div></div>
      <div class="kpi-mini"><div class="k-label">Win Rate</div><div class="k-val mono">${fmtPct(wins.length / rts.length, 1)}</div></div>
      <div class="kpi-mini"><div class="k-label">Payoff</div><div class="k-val mono">${payoff.toFixed(2)}×</div></div>
      <div class="kpi-mini"><div class="k-label">Med Hold</div><div class="k-val mono">${medHold}b</div></div>
      <div class="kpi-mini"><div class="k-label">Avg Win</div><div class="k-val mono" style="color:var(--vagal)">${fmtSignedPct(avgWin, 1)}</div></div>
      <div class="kpi-mini"><div class="k-label">Avg Loss</div><div class="k-val mono" style="color:var(--coral)">-${(avgLoss * 100).toFixed(1)}%</div></div>
    </div>`;
  return `${kpis}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
    ${rects}
    <line x1="${pl}" y1="${pt + ph}" x2="${W - pr}" y2="${pt + ph}" stroke="#2b4453"/>
    <text x="${pl}" y="${H - 6}" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${(lo * 100).toFixed(0)}%</text>
    <text x="${W - pr}" y="${H - 6}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">${(hi * 100).toFixed(0)}%</text>
  </svg>`;
}

function exitBadgeClass(reason) {
  if (reason === "sl_stop" || reason === "stop_loss") return "exit-badge exit-sl";
  if (reason === "tp_stop" || reason === "take_profit") return "exit-badge exit-tp";
  if (reason === "trailing_stop") return "exit-badge exit-trail";
  if (reason === "time_stop") return "exit-badge exit-time";
  return "exit-badge";
}

function buildTopTradesTable(roundTrips) {
  const rts = [...(roundTrips || [])].sort((a, b) => Number(b.net_pnl) - Number(a.net_pnl));
  if (!rts.length) return `<div class="muted">No closed trades.</div>`;
  const picked = rts.length > 12 ? [...rts.slice(0, 6), ...rts.slice(-6)] : rts;
  const rows = picked.map((t) => {
    const col = t.net_pnl >= 0 ? "var(--vagal)" : "var(--coral)";
    const d0 = nsToIsoDate(t.entry_ts_ns).slice(2, 7);
    const d1 = nsToIsoDate(t.exit_ts_ns).slice(2, 7);
    const exit = String(t.exit_reason || "").trim() || "—";
    return `<tr><td class="mono">${escapeHtml(t.symbol.replace("-USD", ""))}</td><td class="mono">${escapeHtml(t.side[0].toUpperCase())}</td><td class="mono muted">${d0}→${d1}</td><td class="num mono">${t.hold_bars}b</td><td class="num mono" style="color:${col}">${fmtSignedPct(t.return_frac, 0)}</td><td class="num mono muted">${fmtPct(t.mae_frac, 0)}</td><td class="num mono muted">${fmtPct(t.mfe_frac, 0)}</td><td class="num mono" style="color:${col}">${fmtUsd(t.net_pnl).replace(".00", "")}</td><td><span class="${exitBadgeClass(exit)} mono">${escapeHtml(exit)}</span></td></tr>`;
  }).join("");
  return `<table class="tape-table att-compact"><thead><tr><th>Sym</th><th>S</th><th>Window</th><th class="num">Hold</th><th class="num">Ret</th><th class="num">MAE</th><th class="num">MFE</th><th class="num">Net</th><th>Exit</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export async function renderAttributionLab(state) {
  const bt = state.engineRun?.backtest;
  const wtBox = $("att-weights-box");
  if (!bt || !wtBox) return;
  const cacheKey = `${state.strategy?.id}::${state.customDatasetLabel || state.dataset?.name}::${bt.bars_evaluated}`;
  let ewData = state.attWeightsCacheKey === cacheKey ? state.attWeightsData : null;
  if (!ewData && state.client.mode !== "inspector") {
    const tb = $("att-weights-badge");
    if (tb) tb.textContent = "Computing weights…";
    const t0 = performance.now();
    const res = await state.client.evalWeights({ strategy: state.strategy, dataset: state.dataset.series });
    const ms = Math.round(performance.now() - t0);
    if (res.data?.ok) {
      ewData = res.data;
      state.attWeightsData = ewData;
      state.attWeightsCacheKey = cacheKey;
      if (tb) tb.textContent = `${ms} ms · ${ewData.symbols?.length || 0} syms`;
    } else if (tb) {
      tb.textContent = res.data?.error || res.error || "Error";
    }
  }
  wtBox.innerHTML = buildWeightStackSvg(ewData, bt);
  const aBox = $("att-asset-box");
  if (aBox) aBox.innerHTML = buildAssetAttributionHtml(bt.attribution?.by_asset);
  const rBox = $("att-regime-box");
  if (rBox) rBox.innerHTML = buildRegimeAttributionHtml(bt.attribution?.by_regime, bt.bars_evaluated);
  const fBox = $("att-friction-box");
  if (fBox) fBox.innerHTML = buildFrictionSvg(bt);
  const cBox = $("att-corr-box");
  if (cBox) cBox.innerHTML = buildCorrelationHtml(state.dataset?.series || []);
  const mBox = $("att-maemfe-box");
  if (mBox) mBox.innerHTML = buildMaeMfeSvg(bt.round_trip_trades);
  const hBox = $("att-trhist-box");
  if (hBox) hBox.innerHTML = buildTradeHistAndStats(bt.round_trip_trades);
  const tBox = $("att-trades-box");
  if (tBox) tBox.innerHTML = buildTopTradesTable(bt.round_trip_trades);
}
