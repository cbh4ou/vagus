/**
 * Institutional Quant Tearsheet View (Tab 2) — zero dependencies, live Wasm32.
 * Layout inspired by QuantStats / PyFolio / institutional CTA desk tearsheets.
 * Exports self-contained dark-mode HTML, live Blood Markdown, SVG, and Print/PDF.
 */

import { escapeHtml, fmtNum, fmtPct, fmtSignedPct, fmtUsd, nsToIsoDate } from "./vagus-ui/tokens.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLORS = {
  bg: "#05090d",
  panel: "#0d141a",
  grid: "#172530",
  axis: "#2b4453",
  ink: "#e6eef2",
  muted: "#6f8794",
  sec: "#a7bac5",
  gold: "#f0be4a",
  teal: "#2ec4b6",
  blue: "#5b9bd5",
  amber: "#f0a943",
  coral: "#e85d5d",
};

function $(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

function meanOf(xs) {
  if (!xs.length) return 0;
  let s = 0;
  for (let i = 0; i < xs.length; i += 1) s += xs[i];
  return s / xs.length;
}

function stdOf(xs) {
  if (xs.length < 2) return 0;
  const m = meanOf(xs);
  let s = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const d = xs[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / (xs.length - 1));
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = Math.max(0, Math.min(1, q)) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

function curveToReturns(curve) {
  const rets = new Array(curve.length).fill(0);
  for (let i = 1; i < curve.length; i += 1) {
    const p0 = Number(curve[i - 1] || 0);
    const p1 = Number(curve[i] || p0);
    rets[i] = p0 > 0 ? (p1 - p0) / p0 : 0;
  }
  return rets;
}

function compoundBlockReturns(rets, blockSize) {
  const out = [];
  for (let i = 0; i < rets.length; i += blockSize) {
    let eq = 1;
    const end = Math.min(rets.length, i + blockSize);
    for (let j = i; j < end; j += 1) eq *= 1 + rets[j];
    out.push(eq - 1);
  }
  return out;
}

function computeBenchmarkStats(rets, ann) {
  const n = rets.length;
  if (n < 2) {
    return {
      total_return: 0, cagr: 0, annual_vol: 0, sharpe: 0, sortino: 0, calmar: 0,
      max_drawdown: 0, max_dd_bars: 0, omega: 0, ulcer_index: 0, upi: 0,
      recovery_factor: 0, tail_ratio: 0, kelly: 0, var_95: 0, cvar_95: 0,
      skew: 0, kurt: 0, gain_pain: 0, best_day: 0, worst_day: 0,
    };
  }
  let eq = 1;
  let peak = 1;
  let mdd = 0;
  let uw = 0;
  let maxUw = 0;
  let ddSqSum = 0;
  let sumNeg = 0;
  let sumPos = 0;
  let downSq = 0;
  let wins = 0;
  let winSum = 0;
  let losses = 0;
  let lossSum = 0;
  let best = -Infinity;
  let worst = Infinity;
  for (let i = 0; i < n; i += 1) {
    const r = Number.isFinite(rets[i]) ? rets[i] : 0;
    eq *= 1 + r;
    if (eq >= peak) { peak = eq; uw = 0; } else { uw += 1; if (uw > maxUw) maxUw = uw; }
    const dd = peak > 0 ? eq / peak - 1 : 0;
    if (dd < mdd) mdd = dd;
    ddSqSum += dd * dd;
    if (r > 0) { sumPos += r; wins += 1; winSum += r; }
    else if (r < 0) { sumNeg += Math.abs(r); downSq += r * r; losses += 1; lossSum += Math.abs(r); }
    if (r > best) best = r;
    if (r < worst) worst = r;
  }
  const mu = meanOf(rets);
  const sd = stdOf(rets);
  const downSd = Math.sqrt(downSq / Math.max(1, n - 1));
  const totalRet = eq - 1;
  const years = n / ann;
  const cagr = years > 0 && eq > 0 ? Math.pow(eq, 1 / years) - 1 : 0;
  const annVol = sd * Math.sqrt(ann);
  const sharpe = sd > 1e-12 ? (mu / sd) * Math.sqrt(ann) : 0;
  const sortino = downSd > 1e-12 ? (mu / downSd) * Math.sqrt(ann) : 0;
  const calmar = Math.abs(mdd) > 1e-9 ? cagr / Math.abs(mdd) : 0;
  const omega = sumNeg > 1e-12 ? sumPos / sumNeg : 0;
  const ui = Math.sqrt(ddSqSum / Math.max(1, n - 1));
  const upi = ui > 1e-12 ? totalRet / ui : 0;
  const recovery = Math.abs(mdd) > 1e-9 ? Math.abs(totalRet) / Math.abs(mdd) : 0;
  const sorted = [...rets].sort((a, b) => a - b);
  const p05 = quantile(sorted, 0.05);
  const p95 = quantile(sorted, 0.95);
  const tailRatio = Math.abs(p05) > 1e-12 ? Math.abs(p95 / p05) : 0;
  const var95 = mu + sd * -1.6448536;
  const cvar95 = mu - sd * 0.1031356 / 0.05;
  let m3 = 0;
  let m4 = 0;
  if (sd > 1e-12) {
    for (let i = 0; i < n; i += 1) {
      const z = (rets[i] - mu) / sd;
      m3 += z * z * z;
      m4 += z * z * z * z;
    }
  }
  const skew = sd > 1e-12 ? m3 / n : 0;
  const kurt = sd > 1e-12 ? m4 / n - 3 : 0;
  const gp = sumNeg > 1e-12 ? rets.reduce((a, b) => a + b, 0) / sumNeg : 0;
  let kelly = 0;
  if (wins > 0 && losses > 0) {
    const payoff = (winSum / wins) / (lossSum / losses);
    const pw = wins / (wins + losses);
    if (payoff > 1e-12) kelly = (payoff * pw - (1 - pw)) / payoff;
  }
  return {
    total_return: totalRet, cagr, annual_vol: annVol, sharpe, sortino, calmar,
    max_drawdown: mdd, max_dd_bars: maxUw, omega, ulcer_index: ui, upi,
    recovery_factor: recovery, tail_ratio: tailRatio, kelly, var_95: var95,
    cvar_95: cvar95, skew, kurt, gain_pain: gp,
    best_day: Number.isFinite(best) ? best : 0,
    worst_day: Number.isFinite(worst) ? worst : 0,
  };
}

function computeRelativeStats(sRets, bRets, ann) {
  const n = Math.min(sRets.length, bRets.length);
  if (n < 5) {
    return { corr: 0, r2: 0, te: 0, ir: 0, upCap: 0, downCap: 0 };
  }
  const ms = meanOf(sRets.slice(0, n));
  const mb = meanOf(bRets.slice(0, n));
  let cov = 0;
  let vs = 0;
  let vb = 0;
  let upS = 0;
  let upB = 0;
  let dnS = 0;
  let dnB = 0;
  const diff = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const ds = sRets[i] - ms;
    const db = bRets[i] - mb;
    cov += ds * db;
    vs += ds * ds;
    vb += db * db;
    diff[i] = sRets[i] - bRets[i];
    if (bRets[i] > 0) { upS += sRets[i]; upB += bRets[i]; }
    else if (bRets[i] < 0) { dnS += sRets[i]; dnB += bRets[i]; }
  }
  const corr = vs > 1e-18 && vb > 1e-18 ? cov / Math.sqrt(vs * vb) : 0;
  const te = stdOf(diff) * Math.sqrt(ann);
  const ir = te > 1e-12 ? (meanOf(diff) * ann) / te : 0;
  const upCap = upB > 1e-12 ? upS / upB : 0;
  const downCap = Math.abs(dnB) > 1e-12 ? dnS / dnB : 0;
  return { corr, r2: corr * corr, te, ir, upCap, downCap };
}

function computeRollingSeries(sRets, bRets, ann, wSharpe, wVol, wBeta) {
  const n = sRets.length;
  const rSr = new Array(n).fill(null);
  const rVolS = new Array(n).fill(null);
  const rVolB = new Array(n).fill(null);
  const rBeta = new Array(n).fill(null);
  const sqAnn = Math.sqrt(ann);
  for (let i = wSharpe - 1; i < n; i += 1) {
    const sl = sRets.slice(i - wSharpe + 1, i + 1);
    const sd = stdOf(sl);
    if (sd > 1e-12) rSr[i] = (meanOf(sl) / sd) * sqAnn;
  }
  for (let i = wVol - 1; i < n; i += 1) {
    rVolS[i] = stdOf(sRets.slice(i - wVol + 1, i + 1)) * sqAnn;
    if (bRets.length >= n) rVolB[i] = stdOf(bRets.slice(i - wVol + 1, i + 1)) * sqAnn;
  }
  if (bRets.length >= n) {
    for (let i = wBeta - 1; i < n; i += 1) {
      const a = sRets.slice(i - wBeta + 1, i + 1);
      const b = bRets.slice(i - wBeta + 1, i + 1);
      const ma = meanOf(a);
      const mb = meanOf(b);
      let cov = 0;
      let vb = 0;
      for (let j = 0; j < a.length; j += 1) {
        const db = b[j] - mb;
        cov += (a[j] - ma) * db;
        vb += db * db;
      }
      if (vb > 1e-15) rBeta[i] = cov / vb;
    }
  }
  return { rSr, rVolS, rVolB, rBeta };
}

function buildYearReturns(timestamps, rets) {
  const map = new Map();
  for (let i = 0; i < Math.min(timestamps.length, rets.length); i += 1) {
    const yr = nsToIsoDate(timestamps[i]).slice(0, 4);
    map.set(yr, (map.get(yr) ?? 1) * (1 + rets[i]));
  }
  const out = new Map();
  for (const [yr, eq] of map.entries()) out.set(yr, eq - 1);
  return out;
}

function svgPolyline(pts, stroke, width = 1.6, dash = "") {
  if (pts.length < 2) return "";
  const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""} stroke-linejoin="round" />`;
}

function downsampleIndices(n, maxPts = 420) {
  if (n <= maxPts) return Array.from({ length: n }, (_, i) => i);
  const idx = [];
  for (let i = 0; i < maxPts; i += 1) idx.push(Math.round((i * (n - 1)) / (maxPts - 1)));
  return idx;
}

function buildEquityDrawdownSvg(bt, logScale) {
  const eqc = bt?.equity_curve || [];
  if (eqc.length < 2) return `<svg viewBox="0 0 820 300"></svg>`;
  const n = eqc.length;
  const ts = eqc.map((p) => p.ts_ns);
  const strat = eqc.map((p) => Math.max(1e-6, Number(p.equity || 1)));
  const dd = eqc.map((p) => -Math.max(0, Number(p.drawdown_frac || 0)));
  const prim = Array.isArray(bt.benchmark_primary_curve) && bt.benchmark_primary_curve.length === n ? bt.benchmark_primary_curve.map((v) => Math.max(1e-6, Number(v))) : null;
  const ew = Array.isArray(bt.benchmark_ew_curve) && bt.benchmark_ew_curve.length === n ? bt.benchmark_ew_curve.map((v) => Math.max(1e-6, Number(v))) : null;
  const primSym = bt.benchmark_primary_symbol || "Primary";

  const W = 860, H = 315, pl = 66, pr = 18, pt = 22, pb = 22, gap = 16;
  const topH = 188, botTop = pt + topH + gap, botH = H - pt - pb - gap - topH, pw = W - pl - pr;
  const xAt = (i) => pl + (i / Math.max(1, n - 1)) * pw;

  const idxs = downsampleIndices(n, 450);
  const tVal = (v) => (logScale ? Math.log10(Math.max(1, v)) : v);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const i of idxs) {
    const cands = [strat[i]];
    if (prim) cands.push(prim[i]);
    if (ew) cands.push(ew[i]);
    for (const v of cands) {
      const tv = tVal(v);
      if (tv < yMin) yMin = tv;
      if (tv > yMax) yMax = tv;
    }
  }
  const pad = Math.max(1e-6, (yMax - yMin) * 0.08);
  yMin = logScale ? yMin - pad : Math.max(0, yMin - pad);
  yMax += pad;
  const yAt = (v) => pt + ((yMax - tVal(v)) / Math.max(1e-9, yMax - yMin)) * topH;

  const ddMin = Math.min(-0.02, ...dd) * 1.12;
  const yDd = (v) => botTop + ((0 - v) / Math.max(1e-9, 0 - ddMin)) * botH;

  // Shade top-5 drawdown episodes
  const tsMs = ts.map((x) => nsToIsoDate(x));
  const ddBands = (bt.top_drawdowns || []).slice(0, 5).map((ep, k) => {
    const pD = nsToIsoDate(ep.peak_ts_ns);
    const rD = ep.recovery_ts_ns > 0 ? nsToIsoDate(ep.recovery_ts_ns) : tsMs[n - 1];
    let i0 = tsMs.findIndex((d) => d >= pD);
    let i1 = tsMs.findIndex((d) => d >= rD);
    if (i0 < 0) i0 = 0;
    if (i1 < 0) i1 = n - 1;
    const x0 = xAt(i0), w = Math.max(2, xAt(i1) - x0);
    return `<rect x="${x0.toFixed(1)}" y="${pt}" width="${w.toFixed(1)}" height="${topH}" fill="rgba(232,93,93,0.08)" />
      <rect x="${x0.toFixed(1)}" y="${botTop}" width="${w.toFixed(1)}" height="${botH}" fill="rgba(232,93,93,0.10)" />
      ${w > 20 ? `<text x="${(x0 + w / 2).toFixed(1)}" y="${pt + 11}" text-anchor="middle" fill="#e88a8a" font-size="8.5" font-family="ui-monospace,monospace">DD${k + 1}</text>` : ""}`;
  }).join("");

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const tv = yMin + f * (yMax - yMin);
    const raw = logScale ? Math.pow(10, tv) : tv;
    const y = pt + (1 - f) * topH;
    const lbl = raw >= 1e6 ? `$${(raw / 1e6).toFixed(2)}M` : `$${(raw / 1e3).toFixed(0)}k`;
    return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" stroke-width="1" />
      <text x="${pl - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="9.5" font-family="ui-monospace,monospace">${lbl}</text>`;
  }).join("");

  const stratPts = idxs.map((i) => [xAt(i), yAt(strat[i])]);
  const primPts = prim ? idxs.map((i) => [xAt(i), yAt(prim[i])]) : [];
  const ewPts = ew ? idxs.map((i) => [xAt(i), yAt(ew[i])]) : [];
  const ddPts = idxs.map((i) => [xAt(i), yDd(dd[i])]);
  const ddArea = `M${xAt(idxs[0]).toFixed(1)},${botTop} ` + ddPts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(" ") + ` L${xAt(idxs[idxs.length - 1]).toFixed(1)},${botTop} Z`;

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
    const i = Math.round(f * (n - 1));
    const al = idx === 0 ? "start" : idx === 4 ? "end" : "middle";
    return `<text x="${xAt(i).toFixed(1)}" y="${H - 5}" text-anchor="${al}" fill="${COLORS.muted}" font-size="9.5" font-family="ui-monospace,monospace">${tsMs[i]}</text>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="${COLORS.bg}" rx="6"/>
    ${ddBands}
    ${yTicks}
    <line x1="${pl}" y1="${botTop}" x2="${W - pr}" y2="${botTop}" stroke="${COLORS.axis}" stroke-width="1"/>
    <text x="${pl - 6}" y="${botTop + 8}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">0%</text>
    <text x="${pl - 6}" y="${botTop + botH}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${(ddMin * 100).toFixed(0)}%</text>
    <path d="${ddArea}" fill="rgba(232,93,93,0.28)" />
    ${svgPolyline(ddPts, COLORS.coral, 1.2)}
    ${prim ? svgPolyline(primPts, COLORS.blue, 1.25, "4 3") : ""}
    ${ew ? svgPolyline(ewPts, COLORS.teal, 1.15, "2 2") : ""}
    ${svgPolyline(stratPts, COLORS.gold, 2.0)}
    <g font-size="9.5" font-family="ui-monospace,monospace">
      <line x1="${pl + 4}" y1="11" x2="${pl + 20}" y2="11" stroke="${COLORS.gold}" stroke-width="2"/><text x="${pl + 25}" y="14" fill="${COLORS.ink}">Strategy (${logScale ? "log" : "linear"})</text>
      ${prim ? `<line x1="${pl + 175}" y1="11" x2="${pl + 191}" y2="11" stroke="${COLORS.blue}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${pl + 196}" y="14" fill="${COLORS.sec}">${escapeHtml(primSym)} B&amp;H</text>` : ""}
      ${ew ? `<line x1="${pl + 305}" y1="11" x2="${pl + 321}" y2="11" stroke="${COLORS.teal}" stroke-width="1.5" stroke-dasharray="2 2"/><text x="${pl + 326}" y="14" fill="${COLORS.sec}">EW Basket</text>` : ""}
      <text x="${pl + 4}" y="${botTop + botH - 5}" text-anchor="start" fill="${COLORS.coral}" fill-opacity="0.85" font-size="8.5">Underwater drawdown</text>
    </g>
    ${xTicks}
  </svg>`;
}

function buildEoySvg(timestamps, sRets, bRets, bLabel) {
  const sy = buildYearReturns(timestamps, sRets);
  const by = buildYearReturns(timestamps, bRets);
  const years = [...new Set([...sy.keys(), ...by.keys()])].sort();
  if (!years.length) return `<svg viewBox="0 0 860 170"></svg>`;
  const W = 860, H = 175, pl = 52, pr = 16, pt = 22, pb = 26, pw = W - pl - pr, ph = H - pt - pb;
  const all = [];
  for (const y of years) { all.push(sy.get(y) ?? 0, by.get(y) ?? 0); }
  const yMin = Math.min(-0.05, ...all) * 1.18;
  const yMax = Math.max(0.05, ...all) * 1.18;
  const yAt = (v) => pt + ((yMax - v) / Math.max(1e-9, yMax - yMin)) * ph;
  const y0 = yAt(0);
  const grp = pw / years.length;
  const bw = Math.max(6, Math.min(28, grp * 0.34));
  const bars = years.map((yr, i) => {
    const sv = sy.get(yr) ?? 0;
    const bv = by.get(yr) ?? 0;
    const cx = pl + i * grp + grp / 2;
    const sx = cx - bw - 2;
    const bx = cx + 2;
    const sTop = Math.min(yAt(sv), y0), sH = Math.max(1.5, Math.abs(yAt(sv) - y0));
    const bTop = Math.min(yAt(bv), y0), bH = Math.max(1.5, Math.abs(yAt(bv) - y0));
    return `<rect x="${sx.toFixed(1)}" y="${sTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${sH.toFixed(1)}" rx="2" fill="${sv >= 0 ? COLORS.gold : COLORS.coral}" />
      <rect x="${bx.toFixed(1)}" y="${bTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${bH.toFixed(1)}" rx="2" fill="rgba(91,155,213,0.62)" />
      <text x="${(sx + bw / 2).toFixed(1)}" y="${(sv >= 0 ? sTop - 3 : sTop + sH + 9).toFixed(1)}" text-anchor="middle" fill="${COLORS.ink}" font-size="8.2" font-family="ui-monospace,monospace">${(sv * 100).toFixed(0)}%</text>
      <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="${COLORS.muted}" font-size="9.5" font-family="ui-monospace,monospace">${yr}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="${COLORS.bg}" rx="6"/>
    <line x1="${pl}" y1="${y0.toFixed(1)}" x2="${W - pr}" y2="${y0.toFixed(1)}" stroke="${COLORS.axis}" stroke-width="1"/>
    <text x="${pl - 6}" y="${pt + 4}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${(yMax * 100).toFixed(0)}%</text>
    <text x="${pl - 6}" y="${y0.toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">0%</text>
    <text x="${pl - 6}" y="${H - pb}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${(yMin * 100).toFixed(0)}%</text>
    <g font-size="9" font-family="ui-monospace,monospace">
      <rect x="${pl}" y="7" width="10" height="7" rx="1" fill="${COLORS.gold}"/><text x="${pl + 14}" y="14" fill="${COLORS.sec}">Strategy</text>
      <rect x="${pl + 78}" y="7" width="10" height="7" rx="1" fill="rgba(91,155,213,0.7)"/><text x="${pl + 92}" y="14" fill="${COLORS.sec}">${escapeHtml(bLabel)}</text>
    </g>
    ${bars}
  </svg>`;
}

function buildRolling3PaneSvg(timestamps, rolling, bLabel) {
  const n = timestamps.length;
  if (n < 10) return `<svg viewBox="0 0 860 280"></svg>`;
  const W = 860, H = 318, pl = 56, pr = 16, pt = 18, pb = 22, gap = 22;
  const paneH = Math.floor((H - pt - pb - gap * 2) / 3);
  const pw = W - pl - pr;
  const xAt = (i) => pl + (i / Math.max(1, n - 1)) * pw;
  const idxs = downsampleIndices(n, 380);

  function pane(row, title, seriesList, zeroLine = false, pctAxis = false) {
    const y0 = pt + row * (paneH + gap);
    const vals = [];
    for (const s of seriesList) {
      for (const i of idxs) {
        const v = s.arr[i];
        if (v !== null && Number.isFinite(v)) vals.push(v);
      }
    }
    let lo = vals.length ? Math.min(...vals) : -1;
    let hi = vals.length ? Math.max(...vals) : 1;
    if (zeroLine) { lo = Math.min(lo, -0.1); hi = Math.max(hi, 0.1); }
    const pad = Math.max(1e-4, (hi - lo) * 0.12);
    lo -= pad; hi += pad;
    const yAt = (v) => y0 + ((hi - v) / Math.max(1e-9, hi - lo)) * paneH;
    const fmt = (v) => (pctAxis ? `${(v * 100).toFixed(0)}%` : v.toFixed(1));
    let paths = "";
    for (const s of seriesList) {
      let cur = [];
      for (const i of idxs) {
        const v = s.arr[i];
        if (v !== null && Number.isFinite(v)) cur.push([xAt(i), yAt(v)]);
        else if (cur.length) { paths += svgPolyline(cur, s.color, s.w || 1.4, s.dash || ""); cur = []; }
      }
      if (cur.length) paths += svgPolyline(cur, s.color, s.w || 1.4, s.dash || "");
    }
    const zLine = zeroLine && lo < 0 && hi > 0
      ? `<line x1="${pl}" y1="${yAt(0).toFixed(1)}" x2="${W - pr}" y2="${yAt(0).toFixed(1)}" stroke="${COLORS.axis}" stroke-width="1" stroke-dasharray="4 3"/>`
      : "";
    return `<text x="${pl}" y="${y0 - 5}" fill="${COLORS.sec}" font-size="9" font-family="ui-monospace,monospace">${escapeHtml(title)}</text>
      <rect x="${pl}" y="${y0}" width="${pw}" height="${paneH}" fill="#080e14" stroke="${COLORS.grid}" />
      ${zLine}${paths}
      <text x="${pl - 6}" y="${y0 + 9}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${fmt(hi)}</text>
      <text x="${pl - 6}" y="${y0 + paneH - 2}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${fmt(lo)}</text>`;
  }

  const d0 = nsToIsoDate(timestamps[0]);
  const dm = nsToIsoDate(timestamps[Math.floor((n - 1) / 2)]);
  const d1 = nsToIsoDate(timestamps[n - 1]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="${COLORS.bg}" rx="6"/>
    ${pane(0, "Rolling 126d Sharpe", [{ arr: rolling.rSr, color: COLORS.gold, w: 1.5 }], true, false)}
    ${pane(1, `Rolling 63d Ann. Vol (Gold: Strat · Blue: ${bLabel})`, [{ arr: rolling.rVolS, color: COLORS.gold, w: 1.4 }, { arr: rolling.rVolB, color: COLORS.blue, w: 1.2, dash: "3 3" }], false, true)}
    ${pane(2, `Rolling 126d Beta vs ${bLabel}`, [{ arr: rolling.rBeta, color: COLORS.teal, w: 1.4 }], true, false)}
    <text x="${pl}" y="${H - 5}" text-anchor="start" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${d0}</text>
    <text x="${pl + pw / 2}" y="${H - 5}" text-anchor="middle" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${dm}</text>
    <text x="${W - pr}" y="${H - 5}" text-anchor="end" fill="${COLORS.muted}" font-size="9" font-family="ui-monospace,monospace">${d1}</text>
  </svg>`;
}

function buildDistHistogramSvg(rets, var95, cvar95, skew, kurt) {
  const clean = rets.filter((r) => Number.isFinite(r) && Math.abs(r) > 0);
  if (clean.length < 10) return `<svg viewBox="0 0 420 190"></svg>`;
  const sorted = [...clean].sort((a, b) => a - b);
  const lo = Math.min(quantile(sorted, 0.005), cvar95 * 1.15);
  const hi = Math.max(quantile(sorted, 0.995), -lo * 0.5);
  const bins = 28;
  const bwVal = (hi - lo) / bins;
  const counts = new Array(bins).fill(0);
  for (const r of clean) {
    const idx = Math.max(0, Math.min(bins - 1, Math.floor((r - lo) / bwVal)));
    counts[idx] += 1;
  }
  const mu = meanOf(clean);
  const sd = Math.max(1e-6, stdOf(clean));
  const pdfPts = [];
  let maxDensity = Math.max(...counts) / (clean.length * bwVal);
  for (let i = 0; i <= 60; i += 1) {
    const x = lo + (i / 60) * (hi - lo);
    const d = Math.exp(-0.5 * ((x - mu) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI));
    if (d > maxDensity) maxDensity = d;
    pdfPts.push([x, d]);
  }
  const W = 420, H = 195, pl = 38, pr = 12, pt = 22, pb = 26, pw = W - pl - pr, ph = H - pt - pb;
  const xAt = (v) => pl + ((v - lo) / Math.max(1e-9, hi - lo)) * pw;
  const yAt = (d) => pt + ((maxDensity * 1.08 - d) / Math.max(1e-9, maxDensity * 1.08)) * ph;
  const rects = counts.map((c, i) => {
    const d = c / (clean.length * bwVal);
    const x = xAt(lo + i * bwVal);
    const w = Math.max(2, pw / bins - 1.2);
    const y = yAt(d);
    const mid = lo + (i + 0.5) * bwVal;
    const fill = mid < var95 ? "rgba(232,93,93,0.72)" : mid >= 0 ? "rgba(46,196,182,0.62)" : "rgba(111,135,148,0.48)";
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, pt + ph - y).toFixed(1)}" fill="${fill}" rx="1"/>`;
  }).join("");
  const gauss = svgPolyline(pdfPts.map(([x, d]) => [xAt(x), yAt(d)]), COLORS.gold, 1.35, "3 2");
  const xVar = xAt(Math.max(lo, Math.min(hi, var95)));
  const xCvar = xAt(Math.max(lo, Math.min(hi, cvar95)));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="${COLORS.bg}" rx="6"/>
    ${rects}${gauss}
    <line x1="${pl}" y1="${pt + ph}" x2="${W - pr}" y2="${pt + ph}" stroke="${COLORS.axis}" />
    <line x1="${xVar.toFixed(1)}" y1="${pt}" x2="${xVar.toFixed(1)}" y2="${pt + ph}" stroke="${COLORS.amber}" stroke-width="1.3" stroke-dasharray="3 2"/>
    <line x1="${xCvar.toFixed(1)}" y1="${pt}" x2="${xCvar.toFixed(1)}" y2="${pt + ph}" stroke="${COLORS.coral}" stroke-width="1.3" stroke-dasharray="2 2"/>
    <text x="${pl}" y="13" fill="${COLORS.sec}" font-size="9" font-family="ui-monospace,monospace">Skew ${skew.toFixed(2)} · Kurt ${kurt.toFixed(2)} · Gaussian overlay</text>
    <text x="${W - pr}" y="13" text-anchor="end" fill="${COLORS.coral}" font-size="8.5" font-family="ui-monospace,monospace">VaR ${(var95 * 100).toFixed(2)}% / CVaR ${(cvar95 * 100).toFixed(2)}%</text>
    <text x="${pl}" y="${H - 7}" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${(lo * 100).toFixed(1)}%</text>
    <text x="${xAt(0).toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">0%</text>
    <text x="${W - pr}" y="${H - 7}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${(hi * 100).toFixed(1)}%</text>
  </svg>`;
}

function buildQuantilesSvg(rets) {
  const wk = compoundBlockReturns(rets, 5);
  const mo = compoundBlockReturns(rets, 21);
  const groups = [
    ["Daily", [...rets].sort((a, b) => a - b), COLORS.blue],
    ["Weekly", [...wk].sort((a, b) => a - b), COLORS.teal],
    ["Monthly", [...mo].sort((a, b) => a - b), COLORS.gold],
  ];
  const all = [];
  for (const [, s] of groups) { if (s.length) all.push(quantile(s, 0.05), quantile(s, 0.95)); }
  const lo = Math.min(-0.02, ...all) * 1.15;
  const hi = Math.max(0.02, ...all) * 1.15;
  const W = 420, H = 195, pl = 44, pr = 14, pt = 22, pb = 26, pw = W - pl - pr, ph = H - pt - pb;
  const yAt = (v) => pt + ((hi - v) / Math.max(1e-9, hi - lo)) * ph;
  const y0 = yAt(0);
  const colW = pw / 3;
  const boxes = groups.map(([lbl, s, col], i) => {
    if (!s.length) return "";
    const p05 = quantile(s, 0.05), p25 = quantile(s, 0.25), p50 = quantile(s, 0.5), p75 = quantile(s, 0.75), p95 = quantile(s, 0.95);
    const cx = pl + i * colW + colW / 2;
    const bw = 44;
    return `<line x1="${cx.toFixed(1)}" y1="${yAt(p95).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yAt(p05).toFixed(1)}" stroke="${COLORS.sec}" stroke-width="1.2"/>
      <line x1="${(cx - 12).toFixed(1)}" y1="${yAt(p95).toFixed(1)}" x2="${(cx + 12).toFixed(1)}" y2="${yAt(p95).toFixed(1)}" stroke="${COLORS.sec}" stroke-width="1.2"/>
      <line x1="${(cx - 12).toFixed(1)}" y1="${yAt(p05).toFixed(1)}" x2="${(cx + 12).toFixed(1)}" y2="${yAt(p05).toFixed(1)}" stroke="${COLORS.sec}" stroke-width="1.2"/>
      <rect x="${(cx - bw / 2).toFixed(1)}" y="${yAt(p75).toFixed(1)}" width="${bw}" height="${Math.max(2, yAt(p25) - yAt(p75)).toFixed(1)}" fill="${col}" fill-opacity="0.32" stroke="${col}" stroke-width="1.4" rx="2"/>
      <line x1="${(cx - bw / 2).toFixed(1)}" y1="${yAt(p50).toFixed(1)}" x2="${(cx + bw / 2).toFixed(1)}" y2="${yAt(p50).toFixed(1)}" stroke="${COLORS.ink}" stroke-width="2"/>
      <text x="${(cx + bw / 2 + 5).toFixed(1)}" y="${(yAt(p95) + 3).toFixed(1)}" fill="${COLORS.muted}" font-size="8" font-family="ui-monospace,monospace">${(p95 * 100).toFixed(1)}%</text>
      <text x="${(cx + bw / 2 + 5).toFixed(1)}" y="${(yAt(p05) + 3).toFixed(1)}" fill="${COLORS.muted}" font-size="8" font-family="ui-monospace,monospace">${(p05 * 100).toFixed(1)}%</text>
      <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="${COLORS.sec}" font-size="9.5" font-family="ui-monospace,monospace">${lbl}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
    <rect width="${W}" height="${H}" fill="${COLORS.bg}" rx="6"/>
    <line x1="${pl}" y1="${y0.toFixed(1)}" x2="${W - pr}" y2="${y0.toFixed(1)}" stroke="${COLORS.axis}" stroke-dasharray="4 3"/>
    <text x="${pl - 6}" y="${pt + 5}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${(hi * 100).toFixed(0)}%</text>
    <text x="${pl - 6}" y="${y0.toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">0%</text>
    <text x="${pl - 6}" y="${pt + ph}" text-anchor="end" fill="${COLORS.muted}" font-size="8.5" font-family="ui-monospace,monospace">${(lo * 100).toFixed(0)}%</text>
    <text x="${pl}" y="13" fill="${COLORS.sec}" font-size="9" font-family="ui-monospace,monospace">Return Quantiles (p05 / p25 / med / p75 / p95)</text>
    ${boxes}
  </svg>`;
}

function buildMonthlyMatrixHtml(monthlyRows) {
  const cellBg = (f) => {
    if (!Number.isFinite(f) || Math.abs(f) < 1e-6) return "rgba(127,151,166,0.06)";
    const a = 0.14 + Math.min(1, Math.abs(f) / 0.16) * 0.56;
    return f > 0 ? `rgba(46,196,182,${a.toFixed(2)})` : `rgba(232,93,93,${a.toFixed(2)})`;
  };
  const body = (monthlyRows || []).map((row) => {
    const tds = [];
    for (let m = 0; m < 12; m += 1) {
      if (row.has_month?.[m]) {
        const v = Number(row.months[m]);
        tds.push(`<td class="mono" style="background:${cellBg(v)}">${fmtPct(v, 1, true)}</td>`);
      } else tds.push(`<td class="muted" style="text-align:center">—</td>`);
    }
    const eoy = Number(row.eoy || 0);
    return `<tr><td class="yr mono">${row.year}</td>${tds.join("")}<td class="eoy mono" style="background:${cellBg(eoy)}">${fmtPct(eoy, 1, true)}</td></tr>`;
  }).join("");
  return `<table class="ts-hm"><thead><tr><th>Year</th>${MONTHS.map((m) => `<th>${m}</th>`).join("")}<th>EOY</th></tr></thead><tbody>${body || `<tr><td colspan="14" class="muted">No monthly rows</td></tr>`}</tbody></table>`;
}

export function renderPresetStrip(state, onSelectPreset) {
  const box = $("ts-preset-strip");
  if (!box || !state.presets?.length) return;
  const groups = {
    equity_pod: [],
    rates_credit: [],
    macro_cta: [],
    crypto: [],
    fail: [],
  };
  for (const p of state.presets) {
    const g = p._meta?.group || (p.id.includes("fail") ? "fail" : p.id.startsWith("eqmn_") ? "equity_pod" : p.id.startsWith("fi_") ? "rates_credit" : (p.id.startsWith("cta_") || p.id.includes("tradfi")) ? "macro_cta" : "crypto");
    (groups[g] || groups.crypto).push(p);
  }
  const renderGrp = (label, arr) => {
    if (!arr.length) return "";
    const pills = arr.map((p) => {
      const lbl = p._meta?.short_label || p.name;
      const active = p.id === state.activePresetId ? " active" : "";
      const failCls = p.id.includes("fail") ? " fail-pill" : "";
      return `<button class="chip-btn ts-pill${active}${failCls} mono" type="button" data-ts-preset="${escapeHtml(p.id)}">${escapeHtml(lbl)}</button>`;
    }).join("");
    return `<div class="ts-group"><span class="ts-grp-lbl">${label}</span>${pills}</div>`;
  };
  box.innerHTML =
    renderGrp("Equity Pod", groups.equity_pod) +
    renderGrp("Rates & Credit", groups.rates_credit) +
    renderGrp("Macro CTA", groups.macro_cta) +
    renderGrp("Crypto", groups.crypto) +
    renderGrp("Fail Cases", groups.fail);
  box.querySelectorAll("[data-ts-preset]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectPreset(btn.dataset.tsPreset));
  });
}

function buildMetricsRows(bt, rep, bmStats, relStats) {
  const m = bt.metrics;
  const monthlyVals = [];
  for (const row of rep?.monthly_returns || []) {
    for (let i = 0; i < 12; i += 1) if (row.has_month?.[i]) monthlyVals.push(Number(row.months[i]));
  }
  const winMonths = monthlyVals.length ? monthlyVals.filter((v) => v > 0).length / monthlyVals.length : 0;
  const bestMonth = monthlyVals.length ? Math.max(...monthlyVals) : 0;
  const worstMonth = monthlyVals.length ? Math.min(...monthlyVals) : 0;
  const sRets = (bt.equity_curve || []).map((p) => Number(p.bar_return_frac || 0));
  const bestDay = sRets.length ? Math.max(...sRets) : 0;
  const worstDay = sRets.length ? Math.min(...sRets) : 0;
  const sumPos = sRets.reduce((a, r) => a + (r > 0 ? r : 0), 0);
  const sumNeg = sRets.reduce((a, r) => a + (r < 0 ? Math.abs(r) : 0), 0);
  const gainPain = sumNeg > 1e-12 ? (sumPos - sumNeg) / sumNeg : 0;
  const fric = bt.attribution?.friction;
  const fricTot = fric ? fric.total_friction : (m.total_fees + m.total_funding + m.total_slippage);
  const fricBps = fric ? fric.friction_bps_of_initial : ((fricTot / Math.max(1, bt.initial_equity)) * 10000);
  const rtN = Array.isArray(bt.round_trip_trades) ? bt.round_trip_trades.length : 0;

  return [
    { sec: "Returns" },
    ["Total Return", fmtSignedPct(m.total_return_frac, 1), fmtSignedPct(bmStats.total_return, 1)],
    ["CAGR", fmtSignedPct(m.cagr_frac, 1), fmtSignedPct(bmStats.cagr, 1)],
    ["Best / Worst Day", `${fmtSignedPct(bestDay, 1)} / ${fmtSignedPct(worstDay, 1)}`, `${fmtSignedPct(bmStats.best_day, 1)} / ${fmtSignedPct(bmStats.worst_day, 1)}`],
    ["Best / Worst Mo.", `${fmtSignedPct(bestMonth, 1)} / ${fmtSignedPct(worstMonth, 1)}`, "—"],
    ["Win Months", fmtPct(winMonths, 1), "—"],
    ["After-Tax (30% ST)", fmtSignedPct(bt.after_tax_return_frac, 1), "—"],
    { sec: "Risk Ratios" },
    ["Ann. Volatility", fmtPct(m.annual_vol_frac, 1), fmtPct(bmStats.annual_vol, 1)],
    ["Sharpe", fmtNum(m.sharpe, 2), fmtNum(bmStats.sharpe, 2)],
    ["Sortino", fmtNum(m.sortino, 2), fmtNum(bmStats.sortino, 2)],
    ["Calmar", fmtNum(m.calmar, 2), fmtNum(bmStats.calmar, 2)],
    ["Omega (0%)", fmtNum(rep?.omega ?? 0, 2), fmtNum(bmStats.omega, 2)],
    ["Ulcer Index", fmtPct(rep?.ulcer_index ?? 0, 2), fmtPct(bmStats.ulcer_index, 2)],
    ["UPI", fmtNum(rep?.ulcer_performance_index ?? 0, 2), fmtNum(bmStats.upi, 2)],
    ["Recovery Factor", fmtNum(rep?.recovery_factor ?? 0, 2), fmtNum(bmStats.recovery_factor, 2)],
    ["Gain / Pain", fmtNum(gainPain, 2), fmtNum(bmStats.gain_pain, 2)],
    { sec: "Tail & Distribution" },
    ["Max Drawdown", fmtPct(-Math.abs(m.max_drawdown_frac), 1), fmtPct(bmStats.max_drawdown, 1)],
    ["Longest DD (bars)", String(m.max_drawdown_bars), String(bmStats.max_dd_bars)],
    ["Skewness", fmtNum(rep?.skew ?? 0, 2), fmtNum(bmStats.skew, 2)],
    ["Excess Kurtosis", fmtNum(rep?.kurtosis ?? 0, 2), fmtNum(bmStats.kurt, 2)],
    ["Tail Ratio (95/5)", fmtNum(rep?.tail_ratio ?? 0, 2), fmtNum(bmStats.tail_ratio, 2)],
    ["Daily VaR 95%", fmtPct(rep?.var_95 ?? 0, 2), fmtPct(bmStats.var_95, 2)],
    ["Daily CVaR 95%", fmtPct(rep?.cvar_95 ?? 0, 2), fmtPct(bmStats.cvar_95, 2)],
    ["Kelly Criterion", fmtPct(rep?.kelly_criterion ?? 0, 1), fmtPct(bmStats.kelly, 1)],
    { sec: "Relative vs BM" },
    ["Alpha (ann.)", fmtSignedPct(rep?.alpha ?? 0, 2), "—"],
    ["Beta", fmtNum(rep?.beta ?? 0, 2), "1.00"],
    ["Corr / R²", `${fmtNum(relStats.corr, 2)} / ${fmtNum(relStats.r2, 2)}`, "1.00 / 1.00"],
    ["Track Err / IR", `${fmtPct(relStats.te, 1)} / ${fmtNum(relStats.ir, 2)}`, "—"],
    ["Up / Down Capture", `${fmtPct(relStats.upCap, 0)} / ${fmtPct(relStats.downCap, 0)}`, "100% / 100%"],
    ["Exp-Matched BM", fmtSignedPct(bt.benchmark_exp_matched_return_frac, 1), "—"],
    ["Vol-Matched BM", fmtSignedPct(bt.benchmark_vol_matched_return_frac, 1), "—"],
    { sec: "Execution & Cost" },
    ["Round-Trips / Fills", `${rtN} / ${m.trade_count}`, "—"],
    ["Win Rate", fmtPct(m.win_rate_frac, 1), "—"],
    ["Profit Factor", fmtNum(m.profit_factor, 2), "—"],
    ["Avg Trade (bps)", fmtNum(m.avg_trade_return_bps, 1), "—"],
    ["Turnover", `${fmtNum(m.total_turnover_frac, 2)}×`, "—"],
    ["Total Friction", `${fmtUsd(fricTot)} (${fricBps.toFixed(0)}bp)`, "—"],
  ];
}

export async function renderTearsheetView(state, onSelectPreset) {
  const root = $("tearsheet-content");
  if (!root) return;
  renderPresetStrip(state, onSelectPreset);
  const bt = state.engineRun?.backtest;
  if (!bt?.equity_curve?.length) {
    root.innerHTML = `<div class="muted" style="padding:20px">Run a strategy to generate tearsheet.</div>`;
    return;
  }
  const logScale = Boolean(state.tsLogScale);
  const ann = Number(state.strategy?.annualization_bars || 252);
  const timestamps = bt.equity_curve.map((p) => p.ts_ns);
  const sRets = bt.equity_curve.map((p) => Number(p.bar_return_frac || 0));
  const primCurve = Array.isArray(bt.benchmark_primary_curve) && bt.benchmark_primary_curve.length === sRets.length
    ? bt.benchmark_primary_curve.map(Number)
    : (Array.isArray(bt.benchmark_ew_curve) && bt.benchmark_ew_curve.length === sRets.length ? bt.benchmark_ew_curve.map(Number) : []);
  const bLabel = bt.benchmark_primary_symbol ? `${bt.benchmark_primary_symbol} B&H` : "EW Basket";
  const bRets = primCurve.length === sRets.length ? curveToReturns(primCurve) : [];

  let rep = state.tsAnalyticsReport;
  const cacheKey = `${state.strategy?.id}::${bt.bars_evaluated}::${bt.final_equity.toFixed(2)}`;
  if (state.tsAnalyticsKey !== cacheKey && state.client.mode !== "inspector") {
    const res = await state.client.runAnalytics({
      timestamps,
      returns: sRets,
      benchmark: bRets,
      annualization_bars: ann,
      rolling_window: Math.min(126, Math.max(20, Math.floor(sRets.length / 4))),
    });
    if (res.data?.ok && res.data.report) {
      rep = res.data.report;
      state.tsAnalyticsReport = rep;
      state.tsAnalyticsKey = cacheKey;
    }
  }

  const bmStats = computeBenchmarkStats(bRets, ann);
  const relStats = computeRelativeStats(sRets, bRets, ann);
  const rolling = computeRollingSeries(sRets, bRets, ann, Math.min(126, Math.max(20, Math.floor(sRets.length / 4))), Math.min(63, Math.max(15, Math.floor(sRets.length / 6))), Math.min(126, Math.max(20, Math.floor(sRets.length / 4))));

  const eqSvg = buildEquityDrawdownSvg(bt, logScale);
  const eoySvg = buildEoySvg(timestamps, sRets, bRets, bLabel);
  const rollSvg = buildRolling3PaneSvg(timestamps, rolling, bLabel);
  const histSvg = buildDistHistogramSvg(sRets, rep?.var_95 ?? -0.02, rep?.cvar_95 ?? -0.03, rep?.skew ?? 0, rep?.kurtosis ?? 0);
  const quantSvg = buildQuantilesSvg(sRets);
  const hmHtml = buildMonthlyMatrixHtml(rep?.monthly_returns || []);
  const rows = buildMetricsRows(bt, rep, bmStats, relStats);

  const metricsHtml = rows.map((r) => {
    if (r.sec) return `<tr class="ts-sec-row"><th colspan="3">${escapeHtml(r.sec)}</th></tr>`;
    return `<tr><td>${escapeHtml(r[0])}</td><td class="num mono">${escapeHtml(r[1])}</td><td class="num mono muted">${escapeHtml(r[2])}</td></tr>`;
  }).join("");

  const titleMeta = `${state.strategy?.name || state.activePresetId} · ${nsToIsoDate(bt.start_ts_ns)} → ${nsToIsoDate(bt.end_ts_ns)} (${bt.bars_evaluated} bars) · BM: ${bLabel}`;

  state.tsExportCache = { titleMeta, eqSvg, eoySvg, rollSvg, histSvg, quantSvg, hmHtml, metricsHtml, stratId: state.strategy?.id || "vagus" };

  root.innerHTML = `
    <div class="ts-meta-line mono">${escapeHtml(titleMeta)}</div>
    <div class="ts-grid">
      <div class="ts-main">
        <div class="ts-block"><div class="ts-block-head"><span>Cumulative Equity &amp; Top-5 Drawdown Episodes</span><button id="btn-ts-log" class="btn btn-sm" type="button">${logScale ? "Linear" : "Log"} scale</button></div>${eqSvg}</div>
        <div class="ts-block"><div class="ts-block-head"><span>Annual (EOY) Returns vs ${escapeHtml(bLabel)}</span></div>${eoySvg}</div>
        <div class="ts-block"><div class="ts-block-head"><span>Rolling Diagnostics (Sharpe / Ann. Vol / Beta)</span></div>${rollSvg}</div>
        <div class="ts-2up">
          <div class="ts-block"><div class="ts-block-head"><span>Daily Return Distribution</span></div>${histSvg}</div>
          <div class="ts-block"><div class="ts-block-head"><span>Horizon Return Quantiles</span></div>${quantSvg}</div>
        </div>
        <div class="ts-block"><div class="ts-block-head"><span>Monthly Returns Matrix</span></div><div class="ts-hm-wrap">${hmHtml}</div></div>
      </div>
      <aside class="ts-side">
        <table class="ts-metrics">
          <thead><tr><th>Metric</th><th class="num">Strategy</th><th class="num">BM</th></tr></thead>
          <tbody>${metricsHtml}</tbody>
        </table>
      </aside>
    </div>
  `;
  const btnLog = $("btn-ts-log");
  if (btnLog) {
    btnLog.addEventListener("click", () => {
      state.tsLogScale = !state.tsLogScale;
      renderTearsheetView(state, onSelectPreset);
    });
  }
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildStandaloneTearsheetHtml(cache) {
  if (!cache) return "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>Vagus Tearsheet — ${escapeHtml(cache.stratId)}</title>
<style>
body{margin:0;padding:24px;background:#070b0f;color:#e6eef2;font:12.5px/1.4 Inter,system-ui,sans-serif}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
h1{margin:0 0 4px;font-size:18px}.meta{color:#6f8794;font-size:11px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:14px}
.blk{background:#0d141a;border:1px solid #1b2b36;border-radius:8px;padding:10px;margin-bottom:12px}
.blk h2{margin:0 0 8px;font-size:11.5px;color:#a7bac5;font-weight:600}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
table{width:100%;border-collapse:collapse;font-size:11px}
th,td{padding:4px 6px;border-bottom:1px solid #172530;text-align:left}
.num{text-align:right}.muted{color:#6f8794}
.ts-sec-row th{background:#131e27;color:#f0be4a;font-size:10px;letter-spacing:.04em;padding-top:7px}
.ts-hm td,.ts-hm th{text-align:right;border:1px solid #1b2b36;padding:4px 5px}
.ts-hm .yr{text-align:left;background:#131e27;font-weight:600}
@media(max-width:960px){.grid,.two{grid-template-columns:1fr}}
</style></head><body>
<h1>Vagus Quantitative Tearsheet</h1>
<div class="meta mono">${escapeHtml(cache.titleMeta)}</div>
<div class="grid"><div>
<div class="blk"><h2>Cumulative Equity &amp; Top-5 Drawdowns</h2>${cache.eqSvg}</div>
<div class="blk"><h2>Annual (EOY) Returns</h2>${cache.eoySvg}</div>
<div class="blk"><h2>Rolling Diagnostics</h2>${cache.rollSvg}</div>
<div class="two"><div class="blk"><h2>Daily Return Distribution</h2>${cache.histSvg}</div><div class="blk"><h2>Horizon Quantiles</h2>${cache.quantSvg}</div></div>
<div class="blk"><h2>Monthly Returns Matrix</h2>${cache.hmHtml}</div>
</div><div><div class="blk"><table><thead><tr><th>Metric</th><th class="num">Strategy</th><th class="num">BM</th></tr></thead><tbody>${cache.metricsHtml}</tbody></table></div></div></div>
</body></html>`;
}

export function wireTearsheetView(state) {
  const btnHtml = $("btn-ts-export-html");
  if (btnHtml) {
    btnHtml.addEventListener("click", () => {
      const html = buildStandaloneTearsheetHtml(state.tsExportCache);
      if (html) downloadBlob(html, `vagus_tearsheet_${state.activePresetId || "strategy"}.html`, "text/html;charset=utf-8");
    });
  }
  const btnMd = $("btn-ts-export-md");
  if (btnMd) {
    btnMd.addEventListener("click", async () => {
      if (!state.strategy || !state.dataset || state.client.mode === "inspector") return;
      btnMd.textContent = "Generating…";
      const out = await state.client.runTearsheetMd({
        strategy: state.strategy,
        dataset: state.dataset.series,
        mcpt: state.strategy.mcpt ? { ...state.strategy.mcpt, permutations: Math.min(20, state.strategy.mcpt.permutations || 20) } : undefined,
      });
      btnMd.textContent = "Export MD";
      if (out.text && out.text.trim()) {
        downloadBlob(out.text, `vagus_tearsheet_${state.activePresetId || "strategy"}.md`, "text/markdown;charset=utf-8");
      }
    });
  }
  const btnPrint = $("btn-ts-print");
  if (btnPrint) btnPrint.addEventListener("click", () => window.print());
}
