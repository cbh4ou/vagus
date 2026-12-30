/**
 * Research Lab (@vagus/ui Web Component orchestration) for Vagus Studio.
 */

import { toBigIntNs } from "./vagus-ui/tokens.js";

function getLabEl(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

export function setLabStatus(msg) {
  const s = getLabEl("lab-status");
  if (s) s.textContent = msg;
}

function buildSymbolBenchmarkCurve(state, sym, timestamps, initialEq) {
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

function buildBlendedBenchmarkCurve(state, symWeights, timestamps, initialEq) {
  const curves = symWeights
    .map(([sym, w]) => ({ w, c: buildSymbolBenchmarkCurve(state, sym, timestamps, 1.0) }))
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

export function renderLabPickers(state, datasetKeyForPreset) {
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
      refreshLabCompareChart(state);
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
      refreshLabCompareChart(state);
    });
  });
}

export async function refreshLabCompareChart(state) {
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
  const ewCurve = state.engineRun.backtest.benchmark_ew_curve;
  for (const bid of state.labSelectedBench) {
    if (bid === "ew" && Array.isArray(ewCurve) && ewCurve.length) {
      benchmarks.push({ id: "ew", name: "EW Basket", curve: ewCurve.map((v) => Number(v)), dashed: true });
    } else if (bid === "6040") {
      const syms = (state.dataset?.series || []).map((s) => s.symbol);
      if (syms.length >= 2) {
        const c = buildBlendedBenchmarkCurve(state, [[syms[0], 0.6], [syms[syms.length - 1], 0.4]], timestamps, initEq);
        if (c) benchmarks.push({ id: "6040", name: `60/40 ${syms[0]}/${syms[syms.length - 1]}`, curve: c, dashed: true });
      }
    } else if (bid.startsWith("sym:")) {
      const sym = bid.slice(4);
      const c = buildSymbolBenchmarkCurve(state, sym, timestamps, initEq);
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

export async function refreshLabAnalytics(state) {
  const hm = getLabEl("lab-monthly-heatmap");
  const bt = state.engineRun?.backtest;
  if (!hm || !bt?.equity_curve?.length || state.client.mode === "inspector") return;
  const timestamps = bt.equity_curve.map((p) => p.ts_ns);
  const returns = bt.equity_curve.map((p) => Number(p.bar_return_frac || 0));
  const ewCurve = Array.isArray(bt.benchmark_ew_curve) ? bt.benchmark_ew_curve : [];
  const benchmark = [];
  for (let i = 0; i < ewCurve.length; i += 1) {
    if (i === 0) benchmark.push(0);
    else {
      const prev = Number(ewCurve[i - 1] || 1);
      const cur = Number(ewCurve[i] || prev);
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

export async function refreshResearchLab(state, datasetKeyForPreset) {
  const splitEl = getLabEl("lab-split-explorer");
  if (splitEl && state.totalBars > 0) {
    splitEl.totalBars = state.totalBars;
  }
  renderLabPickers(state, datasetKeyForPreset);
  await Promise.all([refreshLabCompareChart(state), refreshLabAnalytics(state)]);
}

async function runLabMcptFan(state) {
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
    await refreshLabCompareChart(state);
  } else {
    setLabStatus(res.data?.error || res.error || "MCPT fan failed");
  }
}

async function runLabSampleLob(state) {
  if (state.client.mode === "inspector") {
    setLabStatus("Engine disconnected");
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

export function wireResearchLab(state) {
  const btnFan = getLabEl("btn-lab-mcpt-fan");
  if (btnFan) btnFan.addEventListener("click", () => runLabMcptFan(state));
  const btnLob = getLabEl("btn-lab-lob");
  if (btnLob) btnLob.addEventListener("click", () => runLabSampleLob(state));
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
}
