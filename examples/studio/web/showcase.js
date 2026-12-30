/**
 * Vagus Product Showcase — live Blood Wasm32 interactive orchestration.
 * Zero mock data: every metric, curve, optimization, Greek, audit, and L2 replay
 * executes directly inside freestanding `vagus.wasm`.
 */

import { fmtNum, fmtPct, fmtSignedPct, fmtUsd } from "./vagus-ui/tokens.js";
import { VagusEngineClient, encodeMarketVgbn } from "./engine_client.js";
import { BloodFieldCanvas } from "./blood_canvas.js";

const SURFACE_SNIPPETS = {
  dsl: `# Native higher-timeframe macro gate + rolling pairwise factor
htf("1w", close("SPY") > sma(close("SPY"), 20))

# Cross-sectional factor with $SYM placeholder inside FilterRank
zscore(roc(close("$SYM"), 21), 60) / natr("$SYM", 20)

# Pairwise rolling correlation (52 built-in TA-Lib kernels)
correl(close("BTC-USD"), close("ETH-USD"), 30)`,

  python: `from vagus import VagusClient

v = VagusClient("dist/libvagus.so")  # 28 C-ABI symbols (caps: [])
weights = v.optimize_weights(dataset, method="hrp", max_weight=0.55)
bt = v.run_backtest(strategy, dataset)  # zero-copy VGBN v1
greeks = v.price_option(
    "call", spot=100, strike=100, t_years=0.5, rate=0.0425, vol=0.22
)
aud = v.audit(strategy, dataset, checks=[{"kind": "psr", "min_value": 0.90}])`,

  mcp: `# Attach Vagus to any MCP-compatible agent
claude mcp add vagus -- ./dist/vagus mcp

# 15 sandboxed stdio JSON-RPC 2.0 tools:
#   run_backtest        optimize_weights     price_option
#   run_audit           compute_cscv_pbo     eval_expr
#   run_wfo             run_split_eval       run_lob_replay
#   plan_rebalance      run_portfolio_signals`,

  cli: `# 4-worker parallel MCPT on real daily bars (4,554 perms/s)
./dist/vagus bench examples/presets/tradfi_hrp_htf_optimizer.json \\
  --data examples/data/tradfi_etfs_real.jsonl --permutations 500 --workers 4

# Ledoit-Wolf HRP portfolio optimization
./dist/vagus optimize examples/data/tradfi_etfs_real.jsonl --method hrp --lookback 60

# Caller-defined audit policy (zero hardcoded thresholds)
./dist/vagus audit examples/presets/tradfi_dual_momentum.json \\
  --data examples/data/tradfi_etfs_real.jsonl --checks examples/audit/sample_checks.json`,

  wasm: `import { VagusEngineClient, encodeMarketVgbn } from "./engine_client.js";

const client = new VagusEngineClient();
await client.connect();  // freestanding vagus.wasm (1.8 MB, caps: [])
const vgbn = encodeMarketVgbn(dataset.series);
const run = await client.runStrategy({ strategy, dataset: dataset.series, vgbnBytes: vgbn });
const frame = client.renderFieldRgba({ mode: "vol_surface", metric: "gamma" }, 320, 180);`,
};

const ARCH_DETAILS = {
  data: 'Columnar little-endian <code class="mono">VGBN v1</code> packs staggered listings and causal <code class="mono">ExternalSeries</code> into an 8-byte-aligned buffer for zero-copy C-ABI and Wasm32 reads.',
  core: 'Every core package declares <code class="mono">caps: []</code> in <code class="mono">package.blood</code>. The Blood compiler rejects network, filesystem, and system-clock calls inside strategy, risk, audit, or LOB code.',
  intent: 'Vagus emits ordered <code class="mono">TradeIntent[]</code>: Phase 1 <code class="mono">reduce_only</code> de-risks and flattens before Phase 2 resizes and Phase 3 opens new exposure.',
  router: 'Execution lives strictly outside Vagus. Wire <code class="mono">TradeIntent[]</code> to CCXT, NautilusTrader, Interactive Brokers, or your own venue API adapter — see <code class="mono">examples/routers/</code>.',
};

const state = {
  client: null,
  presets: [],
  manifestMeta: new Map(),
  tradfiDs: null,
  cryptoDs: null,
  tradfiVgbn: null,
  cryptoVgbn: null,
  account: null,
  venues: [],
  activeDesk: "fixed_income",
  deskLoaded: new Set(),
  optMethod: "hrp",
  killSwitch: false,
  lobQueueModel: "RiskAdverse",
  presetFilter: "all",
  heroCanvas: null,
  fiSurfaceCanvas: null,
  miHeatCanvas: null,
  eqStrategy: null,
  eqRun: null,
  eqSplit: null,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderEquitySvg(svgEl, curve, stroke = "#2ec4b6") {
  if (!svgEl || !Array.isArray(curve) || curve.length < 2) return;
  const W = 560;
  const H = 190;
  const pl = 52;
  const pr = 14;
  const pt = 14;
  const pb = 22;
  const pw = W - pl - pr;
  const ph = H - pt - pb;

  const vals = curve.map((p) => Number(typeof p === "number" ? p : p.equity));
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(1e-6, hi - lo);
  const padLo = lo - span * 0.08;
  const padHi = hi + span * 0.08;
  const padSpan = Math.max(1e-6, padHi - padLo);

  const xAt = (i) => pl + (i / (vals.length - 1)) * pw;
  const yAt = (v) => pt + (1 - (v - padLo) / padSpan) * ph;

  const pts = [];
  const step = Math.max(1, Math.floor(vals.length / 240));
  for (let i = 0; i < vals.length; i += step) {
    pts.push(`${xAt(i).toFixed(1)},${yAt(vals[i]).toFixed(1)}`);
  }
  if ((vals.length - 1) % step !== 0) {
    pts.push(`${xAt(vals.length - 1).toFixed(1)},${yAt(vals[vals.length - 1]).toFixed(1)}`);
  }

  const lineD = `M${pts.join(" L")}`;
  const areaD = `${lineD} L${xAt(vals.length - 1).toFixed(1)},${(pt + ph).toFixed(1)} L${pl},${(pt + ph).toFixed(1)} Z`;

  const gridLines = [0, 0.5, 1]
    .map((f) => {
      const y = pt + f * ph;
      const v = padHi - f * padSpan;
      return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="#16212c" stroke-width="1"/>
        <text x="${pl - 6}" y="${(y + 3.5).toFixed(1)}" fill="#6c7f92" font-size="10" text-anchor="end" font-family="ui-monospace,monospace">${escapeHtml(
          v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${Math.round(v)}`
        )}</text>`;
    })
    .join("");

  svgEl.innerHTML = `
    <defs>
      <linearGradient id="eqg-${svgEl.id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${stroke}" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0"/>
      </linearGradient>
    </defs>
    ${gridLines}
    <path d="${areaD}" fill="url(#eqg-${svgEl.id})"/>
    <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  `;
}

function renderCvBarsSvg(svgEl, folds) {
  if (!svgEl || !Array.isArray(folds) || !folds.length) return;
  const W = 560;
  const H = 190;
  const pl = 42;
  const pr = 16;
  const pt = 20;
  const pb = 28;
  const pw = W - pl - pr;
  const ph = H - pt - pb;

  const vals = folds.map((f) => Number(f.test_sharpe ?? f.oos_sharpe ?? 0));
  const lo = Math.min(-0.5, ...vals) * 1.15;
  const hi = Math.max(1.0, ...vals) * 1.18;
  const span = Math.max(0.1, hi - lo);
  const y0 = pt + (1 - (0 - lo) / span) * ph;
  const slot = pw / folds.length;
  const bw = Math.max(18, Math.min(54, slot * 0.58));

  const bars = folds
    .map((f, i) => {
      const v = Number(f.test_sharpe ?? f.oos_sharpe ?? 0);
      const y = pt + (1 - (v - lo) / span) * ph;
      const top = Math.min(y, y0);
      const bh = Math.max(2, Math.abs(y - y0));
      const x = pl + i * slot + (slot - bw) / 2;
      const col = v >= 0 ? "#2ec4b6" : "#e85d5d";
      const lblY = v >= 0 ? top - 5 : top + bh + 12;
      return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${col}" fill-opacity="0.86"/>
        <text x="${(x + bw / 2).toFixed(1)}" y="${lblY.toFixed(1)}" fill="${col}" font-size="10.5" text-anchor="middle" font-family="ui-monospace,monospace">${fmtNum(v, 2)}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" fill="#788b9e" font-size="10.5" text-anchor="middle" font-family="ui-monospace,monospace">F${f.fold_index ?? i}</text>`;
    })
    .join("");

  svgEl.innerHTML = `
    <line x1="${pl}" y1="${y0.toFixed(1)}" x2="${W - pr}" y2="${y0.toFixed(1)}" stroke="#2d4054" stroke-dasharray="4 3"/>
    <text x="${pl - 6}" y="${(y0 + 3.5).toFixed(1)}" fill="#6c7f92" font-size="10" text-anchor="end" font-family="ui-monospace,monospace">0.0</text>
    ${bars}
  `;
}

async function ensureDataset(kind) {
  if (kind === "tradfi") {
    if (!state.tradfiDs) {
      state.tradfiDs = await state.client.loadDataset("tradfi_etfs_real");
      state.tradfiVgbn = encodeMarketVgbn(state.tradfiDs.series);
    }
    return { ds: state.tradfiDs, vgbn: state.tradfiVgbn };
  }
  if (!state.cryptoDs) {
    state.cryptoDs = await state.client.loadDataset("crypto_spot_real");
    state.cryptoVgbn = encodeMarketVgbn(state.cryptoDs.series);
  }
  return { ds: state.cryptoDs, vgbn: state.cryptoVgbn };
}

function getPreset(id) {
  return state.presets.find((p) => p.id === id) || null;
}

// ── Hero Blood Wasm32 Canvas ─────────────────────────────────────────────
function setupHeroCanvas() {
  const canvas = $("hero-blood-canvas");
  if (!canvas) return;
  const tele = $("hero-telemetry");
  const hint = $("hero-canvas-hint");
  const slider = $("hero-param-slider");
  const label = $("hero-param-label");
  const valEl = $("hero-param-val");
  const metricSel = $("hero-vol-metric");

  state.heroCanvas = new BloodFieldCanvas(canvas, {
    getClient: () => state.client,
    simWidth: 320,
    simHeight: 180,
    initialParams: { mode: "mcpt_density", sharpe: 1.65, vol: 0.22, n_paths: 96, seed: 20260606 },
    onStats: ({ ms, backend, w, h }) => {
      if (tele) tele.textContent = `${backend} · ${ms.toFixed(1)} ms · ${w}×${h}`;
    },
    onParamsChange: (p) => {
      if (p.mode === "mcpt_density") {
        slider.value = String(p.sharpe.toFixed(2));
        valEl.textContent = p.sharpe.toFixed(2);
      } else if (p.mode === "lob_heat") {
        slider.value = String(Math.round(p.lat_us));
        valEl.textContent = `${Math.round(p.lat_us)} µs`;
      }
    },
  });

  function applyHeroMode(mode) {
    document.querySelectorAll("[data-hero-mode]").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.heroMode === mode));
    });
    if (mode === "vol_surface") {
      label.textContent = "Skew";
      slider.min = "-0.45";
      slider.max = "0.25";
      slider.step = "0.02";
      slider.value = String(state.heroCanvas.params.skew.toFixed(2));
      valEl.textContent = state.heroCanvas.params.skew.toFixed(2);
      metricSel.hidden = false;
      hint.textContent = "Drag to orbit 3D Black-Scholes surface";
    } else if (mode === "lob_heat") {
      label.textContent = "Latency";
      slider.min = "0";
      slider.max = "2000";
      slider.step = "50";
      slider.value = String(Math.round(state.heroCanvas.params.lat_us));
      valEl.textContent = `${Math.round(state.heroCanvas.params.lat_us)} µs`;
      metricSel.hidden = true;
      hint.textContent = "Drag to shift latency & queue priority";
    } else {
      label.textContent = "Target Sharpe";
      slider.min = "0";
      slider.max = "3";
      slider.step = "0.05";
      slider.value = String(state.heroCanvas.params.sharpe.toFixed(2));
      valEl.textContent = state.heroCanvas.params.sharpe.toFixed(2);
      metricSel.hidden = true;
      hint.textContent = "Drag to scrub phase & Sharpe";
    }
    state.heroCanvas.setParams({ mode });
  }

  document.querySelectorAll("[data-hero-mode]").forEach((btn) => {
    btn.addEventListener("click", () => applyHeroMode(btn.dataset.heroMode));
  });

  slider.addEventListener("input", () => {
    const v = Number(slider.value);
    const mode = state.heroCanvas.params.mode;
    if (mode === "vol_surface") {
      valEl.textContent = v.toFixed(2);
      state.heroCanvas.setParams({ skew: v });
    } else if (mode === "lob_heat") {
      valEl.textContent = `${Math.round(v)} µs`;
      state.heroCanvas.setParams({ lat_us: v });
    } else {
      valEl.textContent = v.toFixed(2);
      state.heroCanvas.setParams({ sharpe: v });
    }
  });

  metricSel.addEventListener("change", () => {
    state.heroCanvas.setParams({ metric: metricSel.value });
  });

  $("hero-reseed-btn").addEventListener("click", () => {
    const nextSeed = (state.heroCanvas.params.seed + 7919) % 99999991;
    state.heroCanvas.setParams({ seed: nextSeed });
  });
}

// ── Desk A: Fixed Income & Macro ─────────────────────────────────────────
async function runFiOptimizer() {
  const { ds } = await ensureDataset("tradfi");
  const res = await state.client.optimizeWeights({
    method: state.optMethod,
    max_weight: 0.55,
    lookback: 60,
    dataset: ds.series,
  });
  const box = $("fi-weights");
  if (!box) return;
  if (!res.data?.ok) {
    box.innerHTML = `<div class="mono" style="color:var(--coral)">${escapeHtml(res.error || res.data?.error || "Optimizer error")}</div>`;
    return;
  }
  const syms = res.data.symbols || [];
  const ws = res.data.weights || [];
  const rows = syms.map((sym, i) => ({ sym, w: Number(ws[i] || 0) })).sort((a, b) => b.w - a.w);
  const colors = { TLT: "gold", SHY: "spot", GLD: "gold" };
  box.innerHTML = rows
    .map(
      (r) => `<div class="sc-bar-row mono">
        <span>${escapeHtml(r.sym)}</span>
        <div class="sc-bar-track"><div class="sc-bar-fill ${colors[r.sym] || ""}" style="transform:scaleX(${Math.max(0.01, Math.min(1, r.w)).toFixed(4)})"></div></div>
        <span style="text-align:right">${fmtPct(r.w, 1)}</span>
      </div>`
    )
    .join("");
}

async function runFiOptionPricer() {
  const spot = Number($("fi-spot").value);
  const vol = Number($("fi-vol").value);
  const rate = Number($("fi-rate").value);
  const tenor = Number($("fi-tenor").value);
  $("fi-spot-val").textContent = spot.toFixed(1);
  $("fi-vol-val").textContent = `${Math.round(vol * 100)}%`;
  $("fi-rate-val").textContent = `${(rate * 100).toFixed(2)}%`;
  $("fi-tenor-val").textContent = tenor.toFixed(2);

  const t0 = performance.now();
  const res = await state.client.priceOption({
    kind: "call",
    spot,
    strike: 100,
    t_years: tenor,
    rate,
    vol,
  });
  const ms = performance.now() - t0;
  $("fi-opt-ms").textContent = `${ms.toFixed(1)} ms`;
  if (res.data?.ok) {
    const g = res.data;
    $("fi-greeks").innerHTML = `
      <div class="sc-kpi"><div class="sc-kpi-k">Call Price</div><div class="sc-kpi-v mono gold">${fmtNum(g.price, 2)}</div></div>
      <div class="sc-kpi"><div class="sc-kpi-k">Delta</div><div class="sc-kpi-v mono">${fmtNum(g.delta, 3)}</div></div>
      <div class="sc-kpi"><div class="sc-kpi-k">Gamma</div><div class="sc-kpi-v mono">${fmtNum(g.gamma, 4)}</div></div>
      <div class="sc-kpi"><div class="sc-kpi-k">Vega</div><div class="sc-kpi-v mono">${fmtNum(g.vega, 2)}</div></div>
      <div class="sc-kpi"><div class="sc-kpi-k">Theta</div><div class="sc-kpi-v mono">${fmtNum(g.theta, 2)}</div></div>
      <div class="sc-kpi"><div class="sc-kpi-k">Rho</div><div class="sc-kpi-v mono">${fmtNum(g.rho, 2)}</div></div>
    `;
  }
  if (state.fiSurfaceCanvas) {
    state.fiSurfaceCanvas.setParams({
      mode: "vol_surface",
      spot,
      base_vol: vol,
      rate,
      metric: "gamma",
    });
  }
}

async function loadFixedIncomeDesk() {
  const { ds, vgbn } = await ensureDataset("tradfi");
  const preset = getPreset("tradfi_hrp_htf_optimizer");
  if (preset) {
    const t0 = performance.now();
    const run = await state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn });
    const ms = Math.round(performance.now() - t0);
    const bt = run.result?.backtest;
    $("fi-run-ms").textContent = `Wasm32 · ${ms} ms`;
    if (bt?.metrics) {
      $("fi-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
      $("fi-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
      $("fi-mdd").textContent = fmtSignedPct(-Math.abs(bt.metrics.max_drawdown_frac), 1);
      renderEquitySvg($("fi-equity-svg"), bt.equity_curve, "#2ec4b6");
    }
  }
  await runFiOptimizer();
  if (!state.fiSurfaceCanvas) {
    state.fiSurfaceCanvas = new BloodFieldCanvas($("fi-surface-canvas"), {
      getClient: () => state.client,
      simWidth: 256,
      simHeight: 144,
      initialParams: { mode: "vol_surface", yaw: 0.68, pitch: 0.54, metric: "gamma", base_vol: 0.22 },
    });
  }
  await runFiOptionPricer();
}

// ── Desk B: Crypto Perps & Systematic ────────────────────────────────────
async function runCryptoDsl() {
  const { ds } = await ensureDataset("crypto");
  const expr = $("cr-dsl-select").value;
  const t0 = performance.now();
  const res = await state.client.evalExpr({
    dataset: ds.series,
    expressions: [{ name: "factor", expr }],
  });
  const ms = Math.round(performance.now() - t0);
  const out = $("cr-dsl-out");
  if (!res.data?.ok || !res.data.results?.length) {
    out.textContent = res.error || res.data?.error || "DSL evaluation failed";
    return;
  }
  const vals = (res.data.results[0].values || []).filter((v) => typeof v === "number" && Number.isFinite(v));
  const tail = vals.slice(-6).map((v) => v.toFixed(4));
  const last = vals[vals.length - 1];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  out.textContent = `expr: ${expr}
eval: ${ms} ms · ${vals.length} valid bars
range: [${min.toFixed(4)}, ${max.toFixed(4)}] · latest: ${last.toFixed(4)}
tail(6): [ ${tail.join(", ")} ]`;
}

async function runCryptoPlan() {
  const { ds } = await ensureDataset("crypto");
  const preset = getPreset("crypto_market_neutral_ls");
  if (!preset) return;
  const strat = JSON.parse(JSON.stringify(preset));
  strat.risk.kill_switch = state.killSwitch;
  const res = await state.client.planRebalance({
    strategy: strat,
    account: state.account,
    dataset: ds.series,
    venues: state.venues,
    kill_switch: state.killSwitch,
  });
  const pill = $("cr-health-pill");
  const box = $("cr-kill-box");
  const btn = $("cr-kill-btn");
  box.classList.toggle("armed", state.killSwitch);
  pill.classList.toggle("halted", state.killSwitch);
  pill.textContent = state.killSwitch ? "HALTED · REDUCE-ONLY" : "HEALTHY";
  btn.setAttribute("aria-pressed", String(state.killSwitch));
  btn.textContent = state.killSwitch ? "Disarm Kill Switch" : "Arm Kill Switch";

  const p = res.plan?.plan || res.plan;
  const preview = {
    status: p?.health || p?.status || (state.killSwitch ? "HALTED" : "HEALTHY"),
    kill_switch: state.killSwitch,
    reasons: (p?.reasons || []).slice(0, 3),
    intent_count: Array.isArray(p?.intents) ? p.intents.length : 0,
    intents_sample: (p?.intents || []).slice(0, 4).map((it) => ({
      symbol: it.symbol,
      side: it.side,
      order_type: it.order_type,
      tif: it.time_in_force,
      phase: it.phase,
      reduce_only: it.reduce_only,
      estimated_notional: Number(it.estimated_notional ?? 0).toFixed(2),
    })),
  };
  $("cr-plan-json").textContent = JSON.stringify(preview, null, 2);
}

async function loadCryptoDesk() {
  const { ds, vgbn } = await ensureDataset("crypto");
  const preset = getPreset("crypto_market_neutral_ls");
  if (preset) {
    const t0 = performance.now();
    const run = await state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn });
    const ms = Math.round(performance.now() - t0);
    const bt = run.result?.backtest;
    $("cr-run-ms").textContent = `Wasm32 · ${ms} ms`;
    if (bt?.metrics) {
      $("cr-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
      $("cr-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
      $("cr-mdd").textContent = fmtSignedPct(-Math.abs(bt.metrics.max_drawdown_frac), 1);
      $("cr-final").textContent = fmtUsd(bt.final_equity ?? bt.equity_curve?.at(-1)?.equity, 0);
      renderEquitySvg($("cr-equity-svg"), bt.equity_curve, "#f0be4a");
    }
  }
  await Promise.all([runCryptoDsl(), runCryptoPlan()]);
}

// ── Desk C: Equities & Multi-Factor ──────────────────────────────────────
async function runEquitiesAudit() {
  const { ds } = await ensureDataset("tradfi");
  if (!state.eqStrategy) return;
  const minPsr = Number($("eq-min-psr").value);
  $("eq-min-psr-val").textContent = minPsr.toFixed(2);
  const checks = [
    { kind: "prefix_invariance", label: "Prefix invariance", tol: 1e-6, cuts: [0.25, 0.5, 0.75] },
    { kind: "min_trades", label: "Min trades", min_value: 20 },
    { kind: "psr", label: "PSR vs SR=0", sr_benchmark_annual: 0.0, min_value: minPsr },
    { kind: "dsr", label: "DSR (N=12)", n_trials: 12, trial_sr_var: 0.0, min_value: 0.50 },
    { kind: "friction_stress", label: "Friction 2×", fee_mult: 2.0, slip_mult: 2.0, min_value: 0.30 },
  ];
  const res = await state.client.runAudit({
    strategy: state.eqStrategy,
    dataset: ds.series,
    checks,
  });
  const tbody = $("eq-audit-tbody");
  const rows = res.data?.report?.results || [];
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--ink-muted)">No audit rows returned.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.label || r.kind)}</td>
        <td class="${r.passed ? "sc-pass" : "sc-fail"} mono">${r.passed ? "PASS" : "FAIL"}</td>
        <td class="mono">${fmtNum(r.observed, 3)}</td>
        <td class="mono" style="color:var(--ink-muted)">${fmtNum(r.threshold, 3)}</td>
      </tr>`
    )
    .join("");
}

async function loadEquitiesDesk() {
  const { ds, vgbn } = await ensureDataset("tradfi");
  const preset = getPreset("tradfi_dual_momentum");
  if (!preset) return;
  state.eqStrategy = preset;
  const t0 = performance.now();
  const [run, split] = await Promise.all([
    state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn }),
    state.client.runSplitEval({
      strategy: preset,
      dataset: ds.series,
      splitter: "purged_embargo",
      folds: 6,
      purge_bars: 15,
      embargo_bars: 15,
      param1: 6,
      param2: 15,
      param3: 15,
    }),
  ]);
  const ms = Math.round(performance.now() - t0);
  $("eq-split-ms").textContent = `Wasm32 · ${ms} ms`;
  const bt = run.result?.backtest;
  if (bt?.metrics) {
    $("eq-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
    $("eq-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
  }
  const folds = split.data?.result?.folds || [];
  if (folds.length) {
    const avg = folds.reduce((a, f) => a + Number(f.test_sharpe ?? f.oos_sharpe ?? 0), 0) / folds.length;
    $("eq-oos").textContent = fmtNum(avg, 2);
    $("eq-folds-n").textContent = String(folds.length);
    renderCvBarsSvg($("eq-cv-svg"), folds);
  }
  await runEquitiesAudit();
}

// ── Desk D: Microstructure & Execution ───────────────────────────────────
async function runMicroLob() {
  const latUs = Number($("mi-lat").value);
  const makerBps = Number($("mi-fee").value);
  $("mi-lat-val").textContent = `${latUs} µs`;
  $("mi-fee-val").textContent = `${makerBps.toFixed(1)} bps`;
  const latNs = Math.round(latUs * 1000);
  const queueModel = state.lobQueueModel.startsWith("PowerProb:")
    ? { PowerProb: { power: Number(state.lobQueueModel.split(":")[1] || 2) } }
    : "RiskAdverse";
  const qpNum = state.lobQueueModel.startsWith("PowerProb:") ? Number(state.lobQueueModel.split(":")[1] || 2) : 0;

  const t0 = performance.now();
  const res = await state.client.runLobReplay({
    config: {
      symbol: "BTC-USD",
      tick_size: 0.5,
      lot_size: 0.01,
      maker_fee_bps: makerBps,
      taker_fee_bps: 4.5,
      initial_cash: 100000.0,
      queue_model: queueModel,
      latency: { entry_ns: latNs, response_ns: latNs },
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
  });
  const ms = (performance.now() - t0).toFixed(1);
  $("mi-run-ms").textContent = `Wasm32 · ${ms} ms`;

  const r = res.data?.result;
  if (r?.final_snapshot) {
    const s = r.final_snapshot;
    $("mi-micro").textContent = fmtNum(s.microprice, 2);
    $("mi-fills").textContent = `${s.maker_fills} / ${s.taker_fills}`;
    $("mi-pos").textContent = fmtNum(s.position, 2);
    $("mi-rpnl").textContent = fmtUsd(s.realized_pnl, 2);

    const asks = [...(r.top_asks || [])].reverse();
    const bids = r.top_bids || [];
    const maxQ = Math.max(0.1, ...[...asks, ...bids].map((l) => Number(l.qty || 0)));
    const row = (side, lv) => `<div class="sc-lob-row ${side}">
      <div class="sc-lob-fill" style="transform:scaleX(${Math.min(1, Number(lv.qty) / maxQ).toFixed(3)})"></div>
      <span class="sc-lob-px">${fmtNum(lv.price, 2)}</span>
      <span style="color:var(--ink-muted)">${side === "ask" ? "ASK" : "BID"}</span>
      <span>${fmtNum(lv.qty, 3)}</span>
    </div>`;
    $("mi-ladder").innerHTML =
      asks.map((lv) => row("ask", lv)).join("") +
      `<div style="text-align:center;color:var(--ink-muted);padding:4px 0;border-top:1px dashed var(--border-strong);border-bottom:1px dashed var(--border-strong)">Mid ${fmtNum(s.mid_price, 2)} · Spread ${s.spread_ticks}t</div>` +
      bids.map((lv) => row("bid", lv)).join("");
  }

  if (!state.miHeatCanvas) {
    state.miHeatCanvas = new BloodFieldCanvas($("mi-heat-canvas"), {
      getClient: () => state.client,
      simWidth: 256,
      simHeight: 144,
      initialParams: { mode: "lob_heat", lat_us: latUs, queue_power: qpNum },
    });
  }
  state.miHeatCanvas.setParams({ mode: "lob_heat", lat_us: latUs, queue_power: qpNum });
}

// ── Desk Tab Switching ───────────────────────────────────────────────────
async function activateDesk(desk) {
  state.activeDesk = desk;
  document.querySelectorAll("[data-desk]").forEach((btn) => {
    const active = btn.dataset.desk === desk;
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".sc-desk-panel").forEach((panel) => {
    const show = panel.id === `panel-${desk}`;
    if (show) {
      panel.hidden = false;
      panel.classList.add("entering");
      requestAnimationFrame(() => panel.classList.remove("entering"));
    } else {
      panel.hidden = true;
    }
  });

  if (state.client?.mode === "wasm" && !state.deskLoaded.has(desk)) {
    state.deskLoaded.add(desk);
    if (desk === "fixed_income") await loadFixedIncomeDesk();
    else if (desk === "crypto") await loadCryptoDesk();
    else if (desk === "equities") await loadEquitiesDesk();
    else if (desk === "micro") await runMicroLob();
  }
}

// ── Preset Library ───────────────────────────────────────────────────────
function renderPresets() {
  const grid = $("preset-grid");
  if (!grid) return;
  const items = state.presets.filter((p) => {
    const meta = state.manifestMeta.get(p.id) || p._meta || {};
    const grp = meta.group || (p.id.includes("fail") ? "fail" : p.id.includes("tradfi") ? "tradfi" : "crypto");
    return state.presetFilter === "all" || grp === state.presetFilter;
  });
  grid.innerHTML = items
    .map((p) => {
      const meta = state.manifestMeta.get(p.id) || p._meta || {};
      const grp = meta.group || (p.id.includes("fail") ? "fail" : p.id.includes("tradfi") ? "tradfi" : "crypto");
      const badge = meta.archetype || grp;
      return `<article class="sc-preset-card">
        <div>
          <div class="sc-preset-head">
            <h3 class="sc-preset-name">${escapeHtml(p.name)}</h3>
            <span class="sc-tag ${escapeHtml(grp)} mono">${escapeHtml(badge)}</span>
          </div>
          <p class="sc-preset-desc">${escapeHtml(p.description || "")}</p>
        </div>
        <div class="sc-preset-links">
          <a class="sc-btn sc-btn-teal sc-btn-sm" href="./studio.html?preset=${encodeURIComponent(p.id)}&tab=tearsheet">Tearsheet</a>
          <a class="sc-btn sc-btn-sm" href="./studio.html?preset=${encodeURIComponent(p.id)}&tab=audit">Audit</a>
        </div>
      </article>`;
    })
    .join("");
}

function wireStaticControls() {
  // Desk tabs + ArrowLeft/ArrowRight keyboard support
  const deskBtns = Array.from(document.querySelectorAll("[data-desk]"));
  deskBtns.forEach((btn, idx) => {
    btn.addEventListener("click", () => activateDesk(btn.dataset.desk));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next = deskBtns[(idx + (e.key === "ArrowRight" ? 1 : deskBtns.length - 1)) % deskBtns.length];
        next.focus();
        activateDesk(next.dataset.desk);
      }
    });
  });

  // Optimizer buttons
  document.querySelectorAll("[data-opt-method]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-opt-method]").forEach((b) => b.classList.toggle("active", b === btn));
      state.optMethod = btn.dataset.optMethod;
      if (state.client?.mode === "wasm") runFiOptimizer();
    });
  });

  // Option pricer sliders
  ["fi-spot", "fi-vol", "fi-rate", "fi-tenor"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
      if (state.client?.mode === "wasm") runFiOptionPricer();
    });
  });

  // Crypto DSL & Kill Switch
  $("cr-dsl-select")?.addEventListener("change", () => {
    if (state.client?.mode === "wasm") runCryptoDsl();
  });
  $("cr-kill-btn")?.addEventListener("click", () => {
    state.killSwitch = !state.killSwitch;
    if (state.client?.mode === "wasm") runCryptoPlan();
  });

  // Equities audit threshold
  $("eq-min-psr")?.addEventListener("input", () => {
    if (state.client?.mode === "wasm") runEquitiesAudit();
  });

  // Microstructure controls
  document.querySelectorAll("[data-lob-qm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-lob-qm]").forEach((b) => b.classList.toggle("active", b === btn));
      state.lobQueueModel = btn.dataset.lobQm;
      if (state.client?.mode === "wasm") runMicroLob();
    });
  });
  ["mi-lat", "mi-fee"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
      if (state.client?.mode === "wasm") runMicroLob();
    });
  });

  // Surface code switcher
  const codeEl = $("surface-code");
  codeEl.textContent = SURFACE_SNIPPETS.dsl;
  document.querySelectorAll("[data-surface]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-surface]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      codeEl.textContent = SURFACE_SNIPPETS[btn.dataset.surface] || "";
    });
  });
  $("surface-copy-btn")?.addEventListener("click", async () => {
    const btn = $("surface-copy-btn");
    try {
      await navigator.clipboard.writeText(codeEl.textContent || "");
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = "Copy"; }, 1200);
    } catch {
      btn.textContent = "Unavailable";
      setTimeout(() => { btn.textContent = "Copy"; }, 1200);
    }
  });

  // Capability architecture nodes
  document.querySelectorAll("[data-arch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-arch]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      $("arch-detail").innerHTML = ARCH_DETAILS[btn.dataset.arch] || "";
    });
  });

  // Preset filter
  document.querySelectorAll("[data-preset-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-preset-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      state.presetFilter = btn.dataset.presetFilter;
      renderPresets();
    });
  });
}

async function init() {
  wireStaticControls();
  setupHeroCanvas();

  state.client = new VagusEngineClient({ skipHttp: true });
  const conn = await state.client.connect();

  const pill = $("runtime-pill");
  const text = $("runtime-text");
  if (conn.version && $("nav-ver")) $("nav-ver").textContent = `v${conn.version.split(" ")[0]}`;
  if (conn.mode === "wasm") {
    pill.dataset.ready = "true";
    text.textContent = "Wasm32 ready · 1.8 MB · caps: []";
    state.heroCanvas?.start();
  } else {
    pill.dataset.ready = "false";
    text.textContent = conn.mode === "http_ws" ? "HTTP engine connected" : "Wasm32 unavailable";
  }

  try {
    state.presets = await state.client.loadPresets(conn.presetsPayload || null);
    for (const p of state.presets) {
      if (p._meta) state.manifestMeta.set(p.id, p._meta);
    }
    const [acctRes, venueRes] = await Promise.all([
      state.client.loadAccountSnapshot(),
      state.client.loadVenueRules(),
    ]);
    state.account = acctRes.account;
    state.venues = venueRes.venues;
    renderPresets();
  } catch (err) {
    $("preset-grid").innerHTML = `<div class="mono" style="color:var(--coral)">Failed to load presets: ${escapeHtml(err.message)}</div>`;
  }

  if (conn.mode === "wasm") {
    await activateDesk("fixed_income");
  }
}

init();
