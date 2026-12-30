/**
 * Quant Workbench tabs for Vagus Studio:
 *   - Audit & PBO   (vagus_audit_json, vagus_sweep_json, vagus_cscv_pbo_json)
 *   - Signal DSL    (vagus_eval_expr_json)
 *   - API / CLI     (copy-paste CLI, MCP, Python C-ABI snippets)
 */

import { escapeHtml, fmtNum, fmtPct, fmtSignedPct, fmtUsd, nsToIsoDate } from "./vagus-ui/tokens.js";
import { buildMaeMfeSvg } from "./attribution_lab.js";

function $(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

function buildDefaultChecks(strategy) {
  const ann = Number(strategy?.annualization_bars || 252);
  const isCrypto = ann >= 300;
  const rebal = Math.max(1, Number(strategy?.rebalance_every_bars || 5));
  const drop5d = isCrypto ? 0.004 : 0.005;
  return [
    { kind: "prefix_invariance", label: "Prefix invariance", tol: 1e-6, cuts: [0.25, 0.5, 0.75] },
    { kind: "min_trades", label: "Min trades", min_value: 20 },
    { kind: "psr", label: "PSR vs SR=0", sr_benchmark_annual: 0.0, min_value: 0.95 },
    { kind: "min_trl", label: "MinTRL @95%", sr_benchmark_annual: 0.0, confidence: 0.95 },
    { kind: "dsr", label: "DSR (N=20)", n_trials: 20, trial_sr_var: 0.0, min_value: 0.90 },
    { kind: "dsr", label: "DSR (N=50)", n_trials: 50, trial_sr_var: 0.0, min_value: 0.90 },
    { kind: "permutation", label: "Stat. bootstrap (L=10d)", method: "stationary_bootstrap", permutations: 30, mean_block_len: 10.0, seed: 20260101, metric: "sharpe", ext_perm_mode: $("audit-ext-perm")?.value || "lockstep", max_value: 0.05 },
    { kind: "split_eval", label: "Purged 6-fold CV", splitter: "purged_embargo", param1: 6, param2: 15, param3: 15, min_value: 0.50, min_pos_fold_frac: 0.50 },
    { kind: "friction_stress", label: "Friction 2×", fee_mult: 2.0, slip_mult: 2.0, min_value: 0.50 },
    { kind: "friction_stress", label: "Friction 3×", fee_mult: 3.0, slip_mult: 3.0, min_value: 0.30 },
    { kind: "tail_concentration", label: "Drop top ~5d", drop_top_frac: drop5d, min_value: 0.30 },
    { kind: "param_sensitivity", label: "Rebal plateau ±40%", param_key: "rebalance_every_bars", base_value: rebal, delta_frac: 0.40, metric: "sharpe", min_value: 0.70 },
  ];
}

function defaultSweepSpec(strategy) {
  const param = $("sweep-param")?.value || "rebalance_every_bars";
  const cur = Number(strategy?.[param]);
  if (param === "rebalance_every_bars") return { param, values: [1, 3, 5, 7, 10, 14, 21] };
  if (param === "slippage_bps") return { param, values: [0, 2, 4, 8, 12, 20, 30] };
  if (param === "fast_len") return { param, values: [5, 8, 10, 14, 20, 28] };
  if (param === "slow_len") return { param, values: [21, 35, 50, 75, 100, 140] };
  if (param === "lookback_bars") return { param, values: [10, 14, 21, 30, 45, 60, 90] };
  return { param, values: Number.isFinite(cur) && cur > 0 ? [cur * 0.5, cur * 0.75, cur, cur * 1.25, cur * 1.5, cur * 2] : [5, 10, 20, 30, 45, 60] };
}

function applyParamToSpec(spec, paramKey, val) {
  const clone = structuredClone(spec);
  if (paramKey === "rebalance_every_bars") {
    clone.rebalance_every_bars = Math.max(1, Math.round(val));
  } else if (paramKey === "slippage_bps") {
    clone.slippage_bps = Math.max(0, Number(val));
  } else {
    for (const sl of clone.sleeves || []) {
      const hit = (sl.params || []).find((kv) => kv.key === paramKey);
      if (hit) hit.value = Number(val);
    }
  }
  return clone;
}

export function resetQuantCaches(state) {
  state.auditHash = null;
  state.auditReport = null;
  state.sweepHash = null;
  state.sweepResult = null;
  state.pboResult = null;
  state.dslHash = null;
  state.dslResult = null;
  state.wfoHash = null;
  state.wfoResult = null;
  state.sigResult = null;
  state.attWeightsCacheKey = null;
  state.attWeightsData = null;
  state.tsAnalyticsKey = null;
  state.tsAnalyticsReport = null;
}

export function currentSpecHash(state) {
  if (!state.strategy || !state.dataset) return "";
  return JSON.stringify({
    id: state.strategy.id,
    ds: state.customDatasetLabel || state.dataset.name,
    n: state.dataset.series?.[0]?.bars?.length || 0,
    rebal: state.strategy.rebalance_every_bars,
    slip: state.strategy.slippage_bps,
    sl: state.strategy.sleeves,
    rk: state.strategy.risk,
  });
}

function formatAuditValue(kind, val) {
  if (!Number.isFinite(val)) return "—";
  if (kind === "prefix_invariance") return val.toExponential(2);
  if (kind === "min_trades" || kind === "min_trl") return val.toFixed(0);
  if (kind === "permutation") return val.toFixed(4);
  return val.toFixed(3);
}

function formatAuditThreshold(kind, thr) {
  if (!Number.isFinite(thr)) return "—";
  if (kind === "prefix_invariance") return `≤ ${thr.toExponential(0)}`;
  if (kind === "min_trl") return `≤ ${thr.toFixed(0)}d`;
  if (kind === "permutation") return `≤ ${thr.toFixed(2)}`;
  if (kind === "min_trades") return `≥ ${thr.toFixed(0)}`;
  return `≥ ${thr.toFixed(2)}`;
}

function compactDetail(detail) {
  return String(detail || "").replace(/-?\d+\.\d{5,}/g, (m) => Number(m).toFixed(3));
}

function renderAuditReport(rep, elapsedMs) {
  const badge = $("audit-summary-badge");
  const tbody = $("audit-tbody");
  const timeEl = $("audit-time-badge");
  if (timeEl) timeEl.textContent = elapsedMs != null ? `${elapsedMs} ms` : "";
  if (!tbody) return;
  if (!rep?.results?.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">No audit results.</td></tr>`;
    if (badge) { badge.textContent = "—"; badge.dataset.status = ""; }
    return;
  }
  if (badge) {
    badge.textContent = `${rep.passed_count}/${rep.checks_run} passed`;
    badge.dataset.status = rep.all_passed ? "pass" : (rep.passed_count >= rep.checks_run - 2 ? "warn" : "fail");
  }
  tbody.innerHTML = rep.results.map((r) => {
    const cls = r.passed ? "pill-pass" : "pill-fail";
    const status = r.passed ? "PASS" : "FAIL";
    return `<tr>
      <td>${escapeHtml(r.label || r.kind)}</td>
      <td><span class="${cls} mono">${status}</span></td>
      <td class="num mono">${formatAuditValue(r.kind, r.observed)}</td>
      <td class="num mono muted">${formatAuditThreshold(r.kind, r.threshold)}</td>
      <td class="mono muted detail-cell">${escapeHtml(compactDetail(r.detail))}</td>
    </tr>`;
  }).join("");
}

export async function runQuantAudit(state, force = false) {
  if (!state.strategy || !state.dataset || state.client.mode === "inspector") return;
  const hash = currentSpecHash(state);
  if (!force && state.auditHash === hash && state.auditReport) {
    renderAuditReport(state.auditReport, state.auditMs);
    return;
  }
  const editor = $("audit-checks-editor");
  let checks = null;
  if (force && editor && editor.value.trim()) {
    try {
      checks = JSON.parse(editor.value);
    } catch (err) {
      const b = $("audit-summary-badge");
      if (b) { b.textContent = `JSON error`; b.dataset.status = "fail"; }
      return;
    }
  } else {
    checks = buildDefaultChecks(state.strategy);
    if (editor) editor.value = JSON.stringify(checks, null, 2);
  }
  const badge = $("audit-summary-badge");
  if (badge) { badge.textContent = "Running…"; badge.dataset.status = ""; }
  const t0 = performance.now();
  const res = await state.client.runAudit({
    strategy: state.strategy,
    dataset: state.dataset.series,
    checks,
  });
  const ms = Math.round(performance.now() - t0);
  if (res.data?.ok && res.data.report) {
    state.auditHash = hash;
    state.auditReport = res.data.report;
    state.auditMs = ms;
    renderAuditReport(res.data.report, ms);
  } else {
    if (badge) { badge.textContent = "Error"; badge.dataset.status = "fail"; }
    const tb = $("audit-tbody");
    if (tb) tb.innerHTML = `<tr><td colspan="5" style="color:var(--coral)">${escapeHtml(res.data?.error || res.error || "Audit failed")}</td></tr>`;
  }
}

function renderSweepSvg(sweep) {
  const svg = $("sweep-svg");
  if (!svg) return;
  const rows = sweep?.rows || [];
  if (!rows.length) {
    svg.innerHTML = "";
    return;
  }
  const W = 460;
  const H = 190;
  const pl = 42, pr = 14, pt = 18, pb = 28;
  const pw = W - pl - pr;
  const ph = H - pt - pb;
  const vals = rows.map((r) => Number(r.score || 0));
  const yMin = Math.min(0, ...vals) - 0.1;
  const yMax = Math.max(0.1, ...vals) * 1.15;
  const yAt = (v) => pt + ((yMax - v) / Math.max(1e-9, yMax - yMin)) * ph;
  const y0 = yAt(0);
  const bw = pw / rows.length;
  const bestVal = Number(sweep.best_value);

  const bars = rows.map((r, i) => {
    const v = Number(r.score || 0);
    const x = pl + i * bw + bw * 0.16;
    const w = Math.max(6, bw * 0.68);
    const yt = Math.min(yAt(v), y0);
    const h = Math.max(2, Math.abs(yAt(v) - y0));
    const rv = r.overrides?.[0]?.value ?? r.value ?? 0;
    const isBest = Math.abs(Number(rv) - bestVal) < 1e-9;
    const fill = isBest ? "#f0be4a" : (v >= 0 ? "rgba(46, 196, 182, 0.72)" : "rgba(232, 93, 93, 0.72)");
    const lbl = Number.isInteger(Number(rv)) ? String(Number(rv)) : Number(rv).toFixed(1);
    return `<rect x="${x.toFixed(1)}" y="${yt.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}" />
      <text x="${(x + w / 2).toFixed(1)}" y="${(v >= 0 ? yt - 4 : yt + h + 10).toFixed(1)}" text-anchor="middle" fill="${isBest ? "#f0be4a" : "#9db1bd"}" font-size="9" font-family="ui-monospace, monospace">${v.toFixed(2)}</text>
      <text x="${(x + w / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#6f8794" font-size="9" font-family="ui-monospace, monospace">${lbl}</text>`;
  }).join("");

  svg.innerHTML = `
    <line x1="${pl}" y1="${y0.toFixed(1)}" x2="${W - pr}" y2="${y0.toFixed(1)}" stroke="#2b4453" stroke-width="1" />
    <text x="${pl - 5}" y="${pt + 4}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace, monospace">${yMax.toFixed(1)}</text>
    <text x="${pl - 5}" y="${y0.toFixed(1)}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace, monospace">0.0</text>
    ${bars}
  `;
}

function renderPboPanel(pbo, elapsedMs) {
  const set = (id, txt, col) => {
    const node = $(id);
    if (!node) return;
    node.textContent = txt;
    node.style.color = col || "";
  };
  if ($("pbo-time-badge")) $("pbo-time-badge").textContent = elapsedMs != null ? `${elapsedMs} ms` : "";
  if (!pbo) {
    set("pbo-val", "—"); set("pbo-loss", "—"); set("pbo-is-sr", "—");
    set("pbo-oos-sr", "—"); set("pbo-logit", "—"); set("pbo-splits", "—");
    if ($("pbo-svg")) $("pbo-svg").innerHTML = "";
    return;
  }
  const pboCol = pbo.pbo < 0.25 ? "var(--vagal)" : (pbo.pbo < 0.5 ? "var(--amber)" : "var(--coral)");
  set("pbo-val", pbo.pbo.toFixed(3), pboCol);
  set("pbo-loss", fmtPct(pbo.prob_oos_loss, 1), pbo.prob_oos_loss < 0.1 ? "var(--vagal)" : "var(--coral)");
  set("pbo-is-sr", fmtNum(pbo.mean_is_sharpe, 2));
  set("pbo-oos-sr", fmtNum(pbo.mean_oos_sharpe, 2), pbo.mean_oos_sharpe > 0 ? "var(--vagal)" : "var(--coral)");
  set("pbo-logit", `${pbo.median_logit >= 0 ? "+" : ""}${pbo.median_logit.toFixed(2)}`, pbo.median_logit > 0 ? "var(--gold)" : "var(--coral)");
  set("pbo-splits", `${pbo.combinations} (${pbo.n_trials}v · S=${pbo.n_blocks})`);

  const svg = $("pbo-svg");
  const logits = Array.isArray(pbo.logits) ? pbo.logits : [];
  if (!svg || !logits.length) return;
  const W = 460, H = 160, pl = 34, pr = 14, pt = 14, pb = 26;
  const pw = W - pl - pr, ph = H - pt - pb;
  const lo = Math.min(-1, ...logits) - 0.2;
  const hi = Math.max(1, ...logits) + 0.2;
  const bins = 14;
  const counts = new Array(bins).fill(0);
  for (const x of logits) {
    let idx = Math.floor(((x - lo) / (hi - lo)) * bins);
    idx = Math.max(0, Math.min(bins - 1, idx));
    counts[idx] += 1;
  }
  const maxC = Math.max(1, ...counts);
  const bw = pw / bins;
  const xAt = (v) => pl + ((v - lo) / (hi - lo)) * pw;
  const rects = counts.map((c, i) => {
    const h = (c / maxC) * ph;
    const mid = lo + ((i + 0.5) / bins) * (hi - lo);
    const fill = mid > 0 ? "rgba(46, 196, 182, 0.7)" : "rgba(232, 93, 93, 0.65)";
    return `<rect x="${(pl + i * bw + 1).toFixed(1)}" y="${(pt + ph - h).toFixed(1)}" width="${Math.max(2, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" rx="1.5" />`;
  }).join("");
  const x0 = xAt(0);
  const xm = xAt(pbo.median_logit);
  const medAnchor = (pbo.median_logit < 0 || xm > W - pr - 68) ? "end" : "start";
  const medDx = medAnchor === "end" ? -5 : 5;
  svg.innerHTML = `
    <line x1="${pl}" y1="${pt + ph}" x2="${W - pr}" y2="${pt + ph}" stroke="#2b4453" stroke-width="1" />
    ${rects}
    <line x1="${x0.toFixed(1)}" y1="${pt}" x2="${x0.toFixed(1)}" y2="${pt + ph}" stroke="#e85d5d" stroke-width="1.4" stroke-dasharray="4 3" />
    <line x1="${xm.toFixed(1)}" y1="${pt}" x2="${xm.toFixed(1)}" y2="${pt + ph}" stroke="#f0be4a" stroke-width="2" />
    <text x="${x0.toFixed(1)}" y="${pt - 2}" text-anchor="middle" fill="#e85d5d" font-size="9" font-family="ui-monospace, monospace">0</text>
    <text x="${xm.toFixed(1)}" y="${pt + 11}" text-anchor="${medAnchor}" dx="${medDx}" fill="#f0be4a" font-size="9" font-family="ui-monospace, monospace">med ${pbo.median_logit >= 0 ? "+" : ""}${pbo.median_logit.toFixed(2)}</text>
    <text x="${pl}" y="${H - 8}" fill="#6f8794" font-size="9" font-family="ui-monospace, monospace">${lo.toFixed(1)}</text>
    <text x="${W - pr}" y="${H - 8}" text-anchor="end" fill="#6f8794" font-size="9" font-family="ui-monospace, monospace">${hi.toFixed(1)}</text>
  `;
}

export async function runSweepAndPbo(state, force = false) {
  if (!state.strategy || !state.dataset || state.client.mode === "inspector") return;
  const spec = defaultSweepSpec(state.strategy);
  const hash = `${currentSpecHash(state)}::${spec.param}`;
  if (!force && state.sweepHash === hash && state.sweepResult) {
    renderSweepSvg(state.sweepResult);
    renderPboPanel(state.pboResult, state.pboMs);
    return;
  }
  const tb = $("pbo-time-badge");
  if (tb) tb.textContent = "Running sweep + CSCV…";
  const t0 = performance.now();
  const swRes = await state.client.runSweep({
    strategy: state.strategy,
    dataset: state.dataset.series,
    param_key: spec.param,
    values: spec.values,
    metric: "sharpe",
  });
  if (swRes.data?.rows?.length) {
    state.sweepResult = swRes.data;
    renderSweepSvg(swRes.data);
  }
  // Collect return vectors across the swept variants for exact CSCV-PBO
  const trialReturns = [];
  for (const val of spec.values.slice(0, 8)) {
    const vSpec = applyParamToSpec(state.strategy, spec.param, val);
    const out = await state.client.runStrategy({
      strategy: vSpec,
      dataset: state.dataset.series,
      vgbnBytes: state.vgbnBytes,
      kill_switch: false,
    });
    const eqc = out.result?.backtest?.equity_curve;
    if (eqc?.length) trialReturns.push(eqc.map((pt) => Number(pt.bar_return_frac || 0)));
  }
  if (trialReturns.length >= 2) {
    const pboRes = await state.client.runCscvPbo({
      trial_returns: trialReturns,
      n_blocks: 8,
      annualization_bars: Number(state.strategy.annualization_bars || 252),
    });
    const ms = Math.round(performance.now() - t0);
    if (pboRes.data?.ok && pboRes.data.result) {
      state.sweepHash = hash;
      state.pboResult = pboRes.data.result;
      state.pboMs = ms;
      renderPboPanel(pboRes.data.result, ms);
      return;
    }
  }
  renderPboPanel(null, Math.round(performance.now() - t0));
}

function buildDslPresets(dataset) {
  const syms = (dataset?.series || []).map((s) => s.symbol);
  const s1 = syms[0] || "BTC-USD";
  const s2 = syms[1] || s1;
  const has = (sym) => syms.includes(sym);
  const pairY = has("HYG") ? "HYG" : has("XLK") ? "XLK" : has("ETH-USD") ? "ETH-USD" : s2;
  const pairX = has("IEF") ? "IEF" : has("SPY") ? "SPY" : has("BTC-USD") ? "BTC-USD" : s1;
  const residY = has("XLK") ? "XLK" : has("EFA") ? "EFA" : s2;
  const residX = has("SPY") ? "SPY" : s1;
  return [
    {
      label: `beta_resid(${residY}, ${residX}, 60)`,
      name: `beta_resid_${residY}_${residX}`,
      formula: `beta_resid(rocp(close("${residY}"), 1), rocp(close("${residX}"), 1), 60)`,
      expr: { op: "beta_resid", period: 60, lhs: { op: "rocp", period: 1, x: { op: "close", symbol: residY } }, rhs: { op: "rocp", period: 1, x: { op: "close", symbol: residX } } },
    },
    {
      label: `spread_zscore(${pairY}, ${pairX}, 60)`,
      name: `spread_z_${pairY}_${pairX}`,
      formula: `spread_zscore(close("${pairY}"), close("${pairX}"), 60)`,
      expr: { op: "spread_zscore", period: 60, lhs: { op: "close", symbol: pairY }, rhs: { op: "close", symbol: pairX } },
    },
    {
      label: `ou_halflife(${s1}, 60)`,
      name: `ou_hl_${s1}`,
      formula: `ou_halflife(close("${s1}"), 60)`,
      expr: { op: "ou_halflife", period: 60, x: { op: "close", symbol: s1 } },
    },
    {
      label: `htf("1w", SMA12(${s1}))`,
      name: `htf_1w_sma12_${s1}`,
      formula: `htf("1w", sma(close("${s1}"), 12))`,
      expr: { op: "htf", timeframe: "1w", x: { op: "sma", period: 12, x: { op: "close", symbol: s1 } } },
    },
    {
      label: `ZScore(ROC(20), 60)`,
      name: `z_roc20_${s1}`,
      formula: `zscore(roc(close("${s1}"), 20), 60)`,
      expr: { op: "zscore", period: 60, x: { op: "roc", period: 20, x: { op: "close", symbol: s1 } } },
    },
    {
      label: `linearreg_r2(${s1}, 30)`,
      name: `linreg_r2_30_${s1}`,
      formula: `linearreg_r2(close("${s1}"), 30)`,
      expr: { op: "linearreg_r2", period: 30, x: { op: "close", symbol: s1 } },
    },
    {
      label: `correl(${pairY}, ${pairX}, 60)`,
      name: `correl_60`,
      formula: `correl(close("${pairY}"), close("${pairX}"), 60)`,
      expr: { op: "correl", period: 60, lhs: { op: "close", symbol: pairY }, rhs: { op: "close", symbol: pairX } },
    },
  ];
}

function getDslMode(state) {
  return state.dslMode === "json" ? "json" : "formula";
}

function setDslMode(state, mode, autoEval = false) {
  const next = mode === "json" ? "json" : "formula";
  const prev = getDslMode(state);
  const editor = $("dsl-expr-editor");
  const btnF = $("btn-dsl-formula");
  const btnJ = $("btn-dsl-json");
  if (editor && prev !== next) {
    if (prev === "formula") state.dslFormulaDraft = editor.value;
    else state.dslJsonDraft = editor.value;
  }
  state.dslMode = next;
  if (btnF) btnF.classList.toggle("active", next === "formula");
  if (btnJ) btnJ.classList.toggle("active", next === "json");
  if (editor) {
    editor.classList.toggle("dsl-formula", next === "formula");
    editor.style.minHeight = next === "formula" ? "82px" : "110px";
    const presets = buildDslPresets(state.dataset);
    if (next === "formula") {
      editor.value = state.dslFormulaDraft ?? presets[0].formula;
    } else {
      editor.value = state.dslJsonDraft ?? JSON.stringify({ name: presets[0].name, expr: presets[0].expr }, null, 2);
    }
  }
  renderDslPresetChips(state);
  if (autoEval) runSignalDsl(state, true);
}

export function renderDslPresetChips(state) {
  const box = $("dsl-preset-chips");
  const editor = $("dsl-expr-editor");
  if (!box) return;
  const mode = getDslMode(state);
  const presets = buildDslPresets(state.dataset);
  const dsKey = state.customDatasetLabel || state.dataset?.name || "";
  if (editor && (!editor.dataset.userEdited || (state.dslLastDatasetKey && state.dslLastDatasetKey !== dsKey && !editor.dataset.userEdited))) {
    editor.value = mode === "formula"
      ? presets[0].formula
      : JSON.stringify({ name: presets[0].name, expr: presets[0].expr }, null, 2);
    state.dslFormulaDraft = presets[0].formula;
    state.dslFormulaName = presets[0].name;
    state.dslJsonDraft = JSON.stringify({ name: presets[0].name, expr: presets[0].expr }, null, 2);
  }
  state.dslLastDatasetKey = dsKey;
  box.innerHTML = presets.map((p, i) => {
    const text = mode === "formula" ? p.formula : p.label;
    return `<button class="chip-btn mono" type="button" data-dsl-idx="${i}">${escapeHtml(text)}</button>`;
  }).join("");
  box.querySelectorAll("[data-dsl-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = presets[Number(btn.dataset.dslIdx)];
      state.dslFormulaDraft = p.formula;
      state.dslFormulaName = p.name;
      state.dslJsonDraft = JSON.stringify({ name: p.name, expr: p.expr }, null, 2);
      if (editor) {
        editor.value = getDslMode(state) === "formula" ? p.formula : state.dslJsonDraft;
        editor.dataset.userEdited = "1";
      }
      runSignalDsl(state, true);
    });
  });
}

function drawDslCanvas(state, result) {
  const canvas = $("dsl-canvas");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(300, Math.round(rect.width || 900));
  const H = 310;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#05090d";
  ctx.fillRect(0, 0, W, H);

  const series0 = state.dataset?.series?.[0];
  const resItem = result?.results?.[0];
  if (!series0?.bars?.length || !resItem?.values?.length) return;
  const closes = series0.bars.map((b) => Number(b.close));
  const vals = resItem.values;
  const ts = result.timestamps || series0.bars.map((b) => b.close_ts_ns);
  const n = Math.min(closes.length, vals.length);

  const pl = 62, pr = 20, pt = 20, pb = 22, gap = 22;
  const topH = Math.round((H - pt - pb - gap) * 0.52);
  const botTop = pt + topH + gap;
  const botH = H - pt - pb - gap - topH;
  const pw = W - pl - pr;
  const xAt = (i) => pl + (n <= 1 ? 0 : (i / (n - 1)) * pw);

  const cMin = Math.min(...closes.slice(0, n));
  const cMax = Math.max(...closes.slice(0, n));
  const yC = (v) => pt + ((cMax - v) / Math.max(1e-9, cMax - cMin)) * topH;

  const finiteVals = vals.slice(0, n).filter((v) => v !== null && Number.isFinite(Number(v))).map(Number);
  const vMin = finiteVals.length ? Math.min(...finiteVals) : 0;
  const vMax = finiteVals.length ? Math.max(...finiteVals) : 1;
  const vPad = Math.max(1e-6, (vMax - vMin) * 0.08);
  const yLo = vMin - vPad, yHi = vMax + vPad;
  const yV = (v) => botTop + ((yHi - v) / Math.max(1e-9, yHi - yLo)) * botH;

  // Grid & axes
  ctx.strokeStyle = "#172530";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pl, pt + topH); ctx.lineTo(W - pr, pt + topH);
  ctx.moveTo(pl, botTop); ctx.lineTo(W - pr, botTop);
  ctx.moveTo(pl, botTop + botH); ctx.lineTo(W - pr, botTop + botH);
  ctx.stroke();

  ctx.font = "10px ui-monospace, monospace";
  ctx.fillStyle = "#6f8794";
  ctx.textAlign = "right";
  ctx.fillText(cMax.toFixed(cMax > 100 ? 0 : 2), pl - 6, pt + 9);
  ctx.fillText(cMin.toFixed(cMin > 100 ? 0 : 2), pl - 6, pt + topH - 2);
  ctx.fillText(yHi.toFixed(Math.abs(yHi) > 10 ? 1 : 3), pl - 6, botTop + 9);
  ctx.fillText(yLo.toFixed(Math.abs(yLo) > 10 ? 1 : 3), pl - 6, botTop + botH - 2);

  ctx.textAlign = "left";
  ctx.fillStyle = "#9db1bd";
  ctx.fillText(series0.symbol, pl + 6, pt + 11);
  ctx.fillStyle = "#f0be4a";
  ctx.fillText(resItem.name || "signal", pl + 6, botTop + 11);

  // Close curve
  ctx.strokeStyle = "#529ef0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = xAt(i), y = yC(closes[i]);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Zero reference line on signal pane if inside range
  if (yLo < 0 && yHi > 0) {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "#2b4453";
    ctx.beginPath(); ctx.moveTo(pl, yV(0)); ctx.lineTo(W - pr, yV(0)); ctx.stroke();
    ctx.restore();
  }

  // Signal line
  ctx.strokeStyle = "#f0be4a";
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < n; i += 1) {
    const raw = vals[i];
    if (raw === null || !Number.isFinite(Number(raw))) { started = false; continue; }
    const x = xAt(i), y = yV(Number(raw));
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Date ticks
  ctx.fillStyle = "#6f8794";
  const tickPts = [
    [0, "left"],
    [Math.floor((n - 1) / 2), "center"],
    [n - 1, "right"],
  ];
  for (const [idx, align] of tickPts) {
    if (ts[idx] != null) {
      ctx.textAlign = align;
      ctx.fillText(nsToIsoDate(ts[idx]), xAt(idx), H - 6);
    }
  }
}

function renderDslStats(res, elapsedMs) {
  const box = $("dsl-stats");
  const tb = $("dsl-time-badge");
  if (tb) tb.textContent = elapsedMs != null ? `${elapsedMs} ms` : "";
  if (!box) return;
  const vals = (res?.results?.[0]?.values || []).filter((v) => v !== null && Number.isFinite(Number(v))).map(Number);
  const nTotal = res?.n_bars || 0;
  if (!vals.length) {
    box.innerHTML = `<div class="kpi-mini"><div class="k-label">valid</div><div class="k-val mono">0 / ${nTotal}</div></div>`;
    return;
  }
  const sorted = [...vals].sort((a, b) => a - b);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1));
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  const f = (x) => (Math.abs(x) >= 100 ? x.toFixed(1) : x.toFixed(3));
  const items = [
    ["valid", `${vals.length}/${nTotal}`],
    ["last", f(vals[vals.length - 1])],
    ["min", f(sorted[0])],
    ["p05", f(q(0.05))],
    ["mean", f(mean)],
    ["p95", f(q(0.95))],
    ["max", f(sorted[sorted.length - 1])],
    ["std", f(std)],
  ];
  box.innerHTML = items.map(([k, v]) => `<div class="kpi-mini"><div class="k-label">${k}</div><div class="k-val mono">${v}</div></div>`).join("");
}

export async function runSignalDsl(state, force = false) {
  if (!state.dataset || state.client.mode === "inspector") return;
  renderDslPresetChips(state);
  const editor = $("dsl-expr-editor");
  const errEl = $("dsl-msg");
  if (!editor) return;
  const mode = getDslMode(state);
  const raw = editor.value.trim();
  const hash = `${state.customDatasetLabel || state.dataset.name}::${mode}::${raw}`;
  if (!force && state.dslHash === hash && state.dslResult) {
    drawDslCanvas(state, state.dslResult);
    renderDslStats(state.dslResult, state.dslMs);
    return;
  }
  let expressions;
  if (mode === "formula") {
    if (!raw) {
      if (errEl) { errEl.className = "editor-msg err"; errEl.textContent = "Formula is empty"; }
      return;
    }
    const name = state.dslFormulaName || "signal";
    expressions = [{ name, expr: raw }];
  } else {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      if (errEl) { errEl.className = "editor-msg err"; errEl.textContent = err.message; }
      return;
    }
    expressions = Array.isArray(parsed.expressions) ? parsed.expressions : [{ name: parsed.name || "signal", expr: parsed.expr || parsed }];
  }
  const t0 = performance.now();
  const res = await state.client.evalExpr({ dataset: state.dataset.series, expressions });
  const ms = Math.round(performance.now() - t0);
  if (res.data?.ok) {
    state.dslHash = hash;
    state.dslResult = res.data;
    state.dslMs = ms;
    if (errEl) { errEl.className = "editor-msg ok"; errEl.textContent = ""; }
    drawDslCanvas(state, res.data);
    renderDslStats(res.data, ms);
  } else {
    if (errEl) { errEl.className = "editor-msg err"; errEl.textContent = res.data?.error || res.error || "Eval error"; }
  }
}

export function openApiSnippetsModal(state) {
  const modal = $("api-modal");
  const body = $("api-modal-body");
  if (!modal || !body) return;
  const pid = state.activePresetId || "crypto_binary_trend_rotation";
  const activePreset = (state.presets || []).find((p) => p.id === pid);
  const metaDs = activePreset?._meta?.dataset || state.dataset?.name;
  const ds = metaDs ? `${String(metaDs).replace(/\.jsonl$/i, "")}.jsonl`
    : (pid.includes("tradfi") || pid.includes("etf")) ? "tradfi_etfs_real.jsonl" : "crypto_spot_real.jsonl";
  const cli = `./dist/vagus run examples/presets/${pid}.json --data examples/data/${ds} --permutations 500
./dist/vagus audit examples/presets/${pid}.json --data examples/data/${ds} --checks examples/audit/sample_checks.json
./dist/vagus bench examples/presets/${pid}.json --data examples/data/${ds} --permutations 500 --workers 4`;
  const mcp = `claude mcp add vagus -- ./dist/vagus mcp
# tools/call: run_backtest { strategy_path, data_path, compact: true, envelope: "v2" }
# tools/call: run_audit    { strategy_path, data_path, checks_path }
# tools/call: compute_cscv_pbo { trial_returns, n_blocks: 8 }`;
  const py = `from vagus import VagusClient
v = VagusClient("dist/libvagus.so")
bt = v.run_backtest(strategy, dataset)
aud = v.audit(strategy, dataset, checks)
pbo = v.cscv_pbo(trial_returns, n_blocks=8)`;
  body.innerHTML = `
    <div class="snip-block"><div class="snip-head"><span>CLI</span><button class="btn btn-sm" data-copy="cli">Copy</button></div><pre id="snip-cli" class="mono">${escapeHtml(cli)}</pre></div>
    <div class="snip-block"><div class="snip-head"><span>MCP (stdio JSON-RPC 2.0)</span><button class="btn btn-sm" data-copy="mcp">Copy</button></div><pre id="snip-mcp" class="mono">${escapeHtml(mcp)}</pre></div>
    <div class="snip-block"><div class="snip-head"><span>Python C-ABI (29 exports)</span><button class="btn btn-sm" data-copy="py">Copy</button></div><pre id="snip-py" class="mono">${escapeHtml(py)}</pre></div>
  `;
  body.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const src = $(`snip-${btn.dataset.copy}`)?.textContent || "";
      try {
        await navigator.clipboard.writeText(src);
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = "Copy"; }, 1200);
      } catch { /* ignore */ }
    });
  });
  if (typeof modal.showModal === "function") modal.showModal();
}

function renderWfoPanel(res, elapsedMs) {
  const tb = $("wfo-time-badge");
  if (tb) tb.textContent = elapsedMs != null ? `${elapsedMs} ms` : "";
  const kBox = $("wfo-kpis");
  const svg = $("wfo-svg");
  const tbody = $("wfo-tbody");
  if (!res || !Array.isArray(res.folds)) {
    if (kBox) kBox.innerHTML = "";
    if (svg) svg.innerHTML = "";
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="muted">Click Run WFO to evaluate rolling in-sample / out-of-sample walk-forward folds.</td></tr>`;
    return;
  }
  if (kBox) {
    const items = [
      ["Folds", String(res.fold_count)],
      ["OOS Ret", fmtSignedPct(res.stitched_oos_return_frac, 1)],
      ["OOS Sharpe", fmtNum(res.stitched_oos_sharpe, 2)],
      ["OOS MaxDD", fmtPct(-Math.abs(res.stitched_oos_max_dd_frac || 0), 1)],
      ["Pos Folds", fmtPct(res.positive_fold_frac, 0)],
      ["Mean OOS SR", fmtNum(res.mean_oos_score, 2)],
    ];
    kBox.innerHTML = items.map(([k, v]) => `<div class="kpi-mini"><div class="k-label">${k}</div><div class="k-val mono">${v}</div></div>`).join("");
  }
  const eq = Array.isArray(res.stitched_oos_equity) ? res.stitched_oos_equity.map(Number) : [];
  if (svg && eq.length > 1) {
    const W = 520, H = 170, pl = 52, pr = 14, pt = 14, pb = 22, pw = W - pl - pr, ph = H - pt - pb;
    const lo = Math.min(...eq) * 0.96;
    const hi = Math.max(...eq) * 1.04;
    const xAt = (i) => pl + (i / Math.max(1, eq.length - 1)) * pw;
    const yAt = (v) => pt + ((hi - v) / Math.max(1e-9, hi - lo)) * ph;
    const step = Math.max(1, Math.floor(eq.length / 260));
    const pts = [];
    for (let i = 0; i < eq.length; i += step) pts.push(`${pts.length === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(eq[i]).toFixed(1)}`);
    pts.push(`L${xAt(eq.length - 1).toFixed(1)},${yAt(eq[eq.length - 1]).toFixed(1)}`);
    svg.innerHTML = `
      <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
      <line x1="${pl}" y1="${yAt(eq[0]).toFixed(1)}" x2="${W - pr}" y2="${yAt(eq[0]).toFixed(1)}" stroke="#2b4453" stroke-dasharray="4 3"/>
      <path d="${pts.join("")}" fill="none" stroke="#f0be4a" stroke-width="1.8"/>
      <text x="${pl - 5}" y="${pt + 8}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">$${(hi / 1000).toFixed(0)}k</text>
      <text x="${pl - 5}" y="${pt + ph}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">$${(lo / 1000).toFixed(0)}k</text>
      <text x="${pl + 5}" y="${pt + 10}" fill="#a7bac5" font-size="8.5" font-family="ui-monospace,monospace">Stitched OOS Equity (${eq.length} bars)</text>`;
  }
  if (tbody) {
    tbody.innerHTML = res.folds.map((f) => {
      const col = f.oos_score >= 0 ? "var(--vagal)" : "var(--coral)";
      return `<tr><td class="mono">F${f.fold_index}</td><td class="mono muted">${f.train_start}–${f.train_end}</td><td class="mono muted">${f.test_start}–${f.test_end}</td><td class="num mono">${Number(f.chosen_param).toFixed(Number.isInteger(Number(f.chosen_param)) ? 0 : 1)}</td><td class="num mono">${fmtNum(f.train_score, 2)}</td><td class="num mono" style="color:${col}">${fmtNum(f.oos_score, 2)}</td></tr>`;
    }).join("");
  }
}

export async function runWfoLab(state, force = false) {
  if (!state.strategy || !state.dataset || state.client.mode === "inspector") return;
  const paramKey = $("wfo-param")?.value || "rebalance_every_bars";
  const tr = Math.max(100, Number($("wfo-train")?.value || 500));
  const te = Math.max(60, Number($("wfo-test")?.value || 180));
  const st = Math.max(60, Number($("wfo-step")?.value || 180));
  const hash = `${currentSpecHash(state)}::${paramKey}::${tr}::${te}::${st}`;
  if (!force && state.wfoHash === hash && state.wfoResult) {
    renderWfoPanel(state.wfoResult, state.wfoMs);
    return;
  }
  const vals = paramKey === "rebalance_every_bars" ? [3, 5, 7, 14]
    : paramKey === "lookback_bars" ? [14, 21, 30, 60]
    : paramKey === "fast_len" ? [8, 12, 20]
    : [40, 60, 100];
  const tb = $("wfo-time-badge");
  if (tb) tb.textContent = "Running WFO…";
  const t0 = performance.now();
  const res = await state.client.runWfo({
    strategy: state.strategy,
    dataset: state.dataset.series,
    param_key: paramKey,
    values: vals,
    train_bars: tr,
    test_bars: te,
    step_bars: st,
    metric: "sharpe",
  });
  const ms = Math.round(performance.now() - t0);
  if (res.data?.ok && res.data.result) {
    state.wfoHash = hash;
    state.wfoResult = res.data.result;
    state.wfoMs = ms;
    renderWfoPanel(res.data.result, ms);
  } else {
    if (tb) tb.textContent = res.data?.error || res.error || "WFO failed";
  }
}

function buildSignalTemplate(sym, tpl) {
  if (tpl === "rsi_mr") {
    return {
      entries: { op: "lt", lhs: { op: "rsi", period: 14, x: { op: "close", symbol: sym } }, rhs: { op: "const", value: 30 } },
      exits: { op: "gt", lhs: { op: "rsi", period: 14, x: { op: "close", symbol: sym } }, rhs: { op: "const", value: 65 } },
    };
  }
  if (tpl === "donchian") {
    return {
      entries: { op: "gt", lhs: { op: "donchian_pos", period: 20, symbol: sym }, rhs: { op: "const", value: 0.90 } },
      exits: { op: "lt", lhs: { op: "donchian_pos", period: 10, symbol: sym }, rhs: { op: "const", value: 0.15 } },
    };
  }
  return {
    entries: { op: "cross_above", lhs: { op: "ema", period: 12, x: { op: "close", symbol: sym } }, rhs: { op: "ema", period: 48, x: { op: "close", symbol: sym } } },
    exits: { op: "cross_below", lhs: { op: "ema", period: 12, x: { op: "close", symbol: sym } }, rhs: { op: "ema", period: 48, x: { op: "close", symbol: sym } } },
  };
}

export function populateSignalSymbols(state) {
  const sel = $("sig-symbol");
  if (!sel || !state.dataset?.series?.length) return;
  const cur = sel.value;
  sel.innerHTML = state.dataset.series.map((s) => `<option value="${escapeHtml(s.symbol)}">${escapeHtml(s.symbol)}</option>`).join("");
  if (cur && state.dataset.series.some((s) => s.symbol === cur)) sel.value = cur;
}

export async function runSignalStopLab(state) {
  if (!state.dataset?.series?.length || state.client.mode === "inspector") return;
  populateSignalSymbols(state);
  const sym = $("sig-symbol")?.value || state.dataset.series[0].symbol;
  const tpl = $("sig-template")?.value || "ema_cross";
  const slPct = Math.max(0, Number($("sig-sl-pct")?.value || 0)) / 100;
  const tpPct = Math.max(0, Number($("sig-tp-pct")?.value || 0)) / 100;
  const trail = Boolean($("sig-sl-trail")?.checked);
  const timeStop = Math.max(0, Math.round(Number($("sig-time-stop")?.value || 0)));
  const feeBps = Math.max(0, Number($("sig-fee-bps")?.value || 5));
  const { entries, exits } = buildSignalTemplate(sym, tpl);
  const tb = $("sig-time-badge");
  if (tb) tb.textContent = "Running…";
  const t0 = performance.now();
  const res = await state.client.runSignals({
    dataset: state.dataset.series,
    config: {
      symbol: sym,
      initial_cash: 100000.0,
      fees_frac: feeBps / 10000,
      slippage_frac: 0.0004,
      size_mode: "all_cash",
      size_value: 1.0,
      sl_stop: slPct,
      tp_stop: tpPct,
      sl_trail: trail,
      time_stop_bars: timeStop,
      exec_price_mode: "next_open",
      stop_check_mode: "ohlc",
      conservative_stop_first: true,
      annualization_bars: Number(state.strategy?.annualization_bars || 365),
    },
    entries,
    exits,
  });
  const ms = Math.round(performance.now() - t0);
  if (tb) tb.textContent = `${ms} ms`;
  if (!res.data?.ok || !res.data.result) {
    const k = $("sig-kpis");
    if (k) k.innerHTML = `<span style="color:var(--coral)">${escapeHtml(res.data?.error || res.error || "Signal run failed")}</span>`;
    return;
  }
  const r = res.data.result;
  state.sigResult = r;
  const m = r.metrics;
  const trades = r.trades || [];
  const kBox = $("sig-kpis");
  if (kBox) {
    const items = [
      ["Return", fmtSignedPct(m.total_return_frac, 1)],
      ["Sharpe", fmtNum(m.sharpe, 2)],
      ["MaxDD", fmtPct(-Math.abs(m.max_drawdown_frac), 1)],
      ["Trades", String(trades.length)],
      ["Win Rate", fmtPct(m.win_rate_frac, 1)],
      ["PF", fmtNum(m.profit_factor, 2)],
      ["Fees", fmtUsd(m.total_fees)],
    ];
    kBox.innerHTML = items.map(([k, v]) => `<div class="kpi-mini"><div class="k-label">${k}</div><div class="k-val mono">${v}</div></div>`).join("");
  }
  // Dual-pane SVG: Price with entry/exit markers + Equity curve
  const pBox = $("sig-chart-box");
  const ser = state.dataset.series.find((s) => s.symbol === sym);
  if (pBox && ser?.bars?.length && r.equity_curve?.length) {
    const n = Math.min(ser.bars.length, r.equity_curve.length);
    const closes = ser.bars.slice(0, n).map((b) => Number(b.close));
    const eq = r.equity_curve.slice(0, n).map(Number);
    const W = 560, H = 225, pl = 52, pr = 12, pt = 14, pb = 20, gap = 14, topH = 112, botTop = pt + topH + gap, botH = H - pt - pb - gap - topH, pw = W - pl - pr;
    const xAt = (i) => pl + (i / Math.max(1, n - 1)) * pw;
    const cLo = Math.min(...closes), cHi = Math.max(...closes);
    const eLo = Math.min(...eq) * 0.96, eHi = Math.max(...eq) * 1.04;
    const yC = (v) => pt + ((cHi - v) / Math.max(1e-9, cHi - cLo)) * topH;
    const yE = (v) => botTop + ((eHi - v) / Math.max(1e-9, eHi - eLo)) * botH;
    const step = Math.max(1, Math.floor(n / 260));
    let pc = "", pe = "";
    for (let i = 0; i < n; i += step) {
      pc += `${pc ? "L" : "M"}${xAt(i).toFixed(1)},${yC(closes[i]).toFixed(1)}`;
      pe += `${pe ? "L" : "M"}${xAt(i).toFixed(1)},${yE(eq[i]).toFixed(1)}`;
    }
    const marks = trades.slice(-60).map((t) => {
      const ex = xAt(Math.min(n - 1, t.entry_bar));
      const ey = yC(closes[Math.min(n - 1, t.entry_bar)]);
      const xx = xAt(Math.min(n - 1, t.exit_bar));
      const xy = yC(closes[Math.min(n - 1, t.exit_bar)]);
      const xCol = t.exit_reason === "sl_stop" ? "#e85d5d" : t.exit_reason === "tp_stop" ? "#2ec4b6" : "#f0a943";
      return `<polygon points="${ex.toFixed(1)},${(ey - 4).toFixed(1)} ${(ex - 3).toFixed(1)},${(ey + 2).toFixed(1)} ${(ex + 3).toFixed(1)},${(ey + 2).toFixed(1)}" fill="#2ec4b6"/>
        <circle cx="${xx.toFixed(1)}" cy="${xy.toFixed(1)}" r="2.4" fill="${xCol}"/>`;
    }).join("");
    pBox.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">
      <rect width="${W}" height="${H}" fill="#05090d" rx="6"/>
      <path d="${pc}" fill="none" stroke="#5b9bd5" stroke-width="1.3"/>
      ${marks}
      <line x1="${pl}" y1="${botTop}" x2="${W - pr}" y2="${botTop}" stroke="#1b2b36"/>
      <path d="${pe}" fill="none" stroke="#f0be4a" stroke-width="1.5"/>
      <text x="${pl + 5}" y="${pt + 10}" fill="#a7bac5" font-size="8.5" font-family="ui-monospace,monospace">${escapeHtml(sym)} (▲ entry · ● exit)</text>
      <text x="${pl + 5}" y="${botTop + 10}" fill="#f0be4a" font-size="8.5" font-family="ui-monospace,monospace">Signal Equity</text>
      <text x="${pl - 5}" y="${botTop + 8}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">$${(eHi / 1000).toFixed(0)}k</text>
      <text x="${pl - 5}" y="${botTop + botH}" text-anchor="end" fill="#6f8794" font-size="8.5" font-family="ui-monospace,monospace">$${(eLo / 1000).toFixed(0)}k</text>
    </svg>`;
  }
  const mmBox = $("sig-maemfe-box");
  if (mmBox) mmBox.innerHTML = buildMaeMfeSvg(trades);
  const tbEl = $("sig-trades-tbody");
  if (tbEl) {
    tbEl.innerHTML = trades.slice(-15).reverse().map((t) => {
      const col = t.net_pnl >= 0 ? "var(--vagal)" : "var(--coral)";
      return `<tr><td class="mono muted">${nsToIsoDate(t.entry_ts_ns)} → ${nsToIsoDate(t.exit_ts_ns)}</td><td class="mono">${escapeHtml(t.exit_reason)}</td><td class="num mono">${t.hold_bars}b</td><td class="num mono" style="color:${col}">${fmtSignedPct(t.return_frac, 1)}</td><td class="num mono muted">${fmtPct(t.mae_frac, 1)}</td><td class="num mono muted">${fmtPct(t.mfe_frac, 1)}</td><td class="num mono" style="color:${col}">${fmtUsd(t.net_pnl)}</td></tr>`;
    }).join("") || `<tr><td colspan="7" class="muted">No trades fired.</td></tr>`;
  }
}

export function wireQuantLab(state) {
  const btnAudit = $("btn-run-audit");
  if (btnAudit) btnAudit.addEventListener("click", () => runQuantAudit(state, true));
  const selExtPerm = $("audit-ext-perm");
  if (selExtPerm) selExtPerm.addEventListener("change", () => {
    const mode = selExtPerm.value || "lockstep";
    const editor = $("audit-checks-editor");
    if (editor && editor.value.trim()) {
      try {
        const checks = JSON.parse(editor.value);
        if (Array.isArray(checks)) {
          for (const c of checks) {
            if (c && c.kind === "permutation") c.ext_perm_mode = mode;
          }
          editor.value = JSON.stringify(checks, null, 2);
        }
      } catch { /* ignore invalid user JSON */ }
    }
    if (state.auditReport) runQuantAudit(state, true);
  });
  const btnSweep = $("btn-run-sweep");
  if (btnSweep) btnSweep.addEventListener("click", () => runSweepAndPbo(state, true));
  const selSweep = $("sweep-param");
  if (selSweep) selSweep.addEventListener("change", () => runSweepAndPbo(state, true));
  const btnWfo = $("btn-run-wfo");
  if (btnWfo) btnWfo.addEventListener("click", () => runWfoLab(state, true));
  const btnDsl = $("btn-run-dsl");
  if (btnDsl) btnDsl.addEventListener("click", () => runSignalDsl(state, true));
  const btnDslFormula = $("btn-dsl-formula");
  if (btnDslFormula) btnDslFormula.addEventListener("click", () => setDslMode(state, "formula", false));
  const btnDslJson = $("btn-dsl-json");
  if (btnDslJson) btnDslJson.addEventListener("click", () => setDslMode(state, "json", false));
  const btnSig = $("btn-run-signals");
  if (btnSig) btnSig.addEventListener("click", () => runSignalStopLab(state));
  const dslEd = $("dsl-expr-editor");
  if (dslEd) dslEd.addEventListener("input", () => {
    dslEd.dataset.userEdited = "1";
    if (getDslMode(state) === "formula") {
      state.dslFormulaDraft = dslEd.value;
      state.dslFormulaName = "signal";
    } else {
      state.dslJsonDraft = dslEd.value;
    }
  });
  const btnApi = $("btn-open-api");
  if (btnApi) btnApi.addEventListener("click", () => openApiSnippetsModal(state));
  const btnCloseApi = $("btn-close-api");
  if (btnCloseApi) btnCloseApi.addEventListener("click", () => { if (typeof $("api-modal")?.close === "function") $("api-modal").close(); });
}
