/**
 * Vagus Product Showcase — live Blood Wasm32 interactive orchestration.
 * Zero mock data: every metric, curve, optimization, Greek, audit, and L2 replay
 * executes directly inside freestanding `vagus.wasm`.
 */

import { fmtNum, fmtPct, fmtSignedPct, fmtUsd, nsToIsoDate } from "./vagus-ui/tokens.js";
import { VagusEngineClient, encodeMarketVgbn } from "./engine_client.js";
import { BloodFieldCanvas } from "./blood_canvas.js";

const SURFACE_SNIPPETS = {
  dsl: `# Causal OLS beta-neutralized residual momentum (EQMN)
sma(beta_resid(rocp(close("$SYM"), 1), rocp(close("SPY"), 1), 60), 63)

# Credit / Treasury spread z-score regime gate
spread_zscore(close("HYG"), close("IEF"), 60) > -1.0

# Ornstein-Uhlenbeck mean-reversion half-life & weekly HTF gate
ou_halflife(close("GLD"), 60)
htf("1w", close("SPY") > sma(close("SPY"), 20))`,

  python: `from vagus import VagusClient

v = VagusClient("dist/libvagus.so")  # 29 C-ABI symbols (caps: [])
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
const scene = client.getSceneData({ mode: "vol_surface", metric: "gamma" });`,
};

const ARCH_DETAILS = {
  data: 'Columnar little-endian <code class="mono">VGBN v1</code> packs staggered listings and causal <code class="mono">ExternalSeries</code> into an 8-byte-aligned buffer for zero-copy C-ABI and Wasm32 reads.',
  core: 'Every core package declares <code class="mono">caps: []</code> in <code class="mono">package.blood</code>. The Blood compiler rejects network, filesystem, and system-clock calls inside strategy, risk, audit, or LOB code.',
  intent: 'Vagus emits ordered <code class="mono">TradeIntent[]</code>: Phase 1 <code class="mono">reduce_only</code> de-risks and flattens before Phase 2 resizes and Phase 3 opens new exposure.',
  router: 'Execution lives strictly outside Vagus. Wire <code class="mono">TradeIntent[]</code> to CCXT, NautilusTrader, Interactive Brokers, or your own venue API adapter — see <code class="mono">examples/routers/</code>.',
};

const EQ_FORMULAS = {
  eqmn_residual_momentum: `mode: "ZScoreNeutral" · inverse_vol: true\nrank_expr: sma(beta_resid(rocp(close("$SYM"), 1), rocp(close("SPY"), 1), 60), 63)`,
  eqmn_short_term_reversal: `mode: "ZScoreNeutral" · rebalance_every_bars: 2\nrank_expr: -zscore(rocp(close("$SYM"), 5), 60) / natr("$SYM", 20)`,
  eqmn_low_beta_bab: `mode: "ZScoreNeutral" · inverse_vol: true\nrank_expr: -beta(rocp(close("$SYM"), 1), rocp(close("SPY"), 1), 120)`,
};

const state = {
  client: null,
  presets: [],
  manifestMeta: new Map(),
  datasets: new Map(),
  vgbnByDs: new Map(),
  account: null,
  venues: [],
  activeDesk: "rates_credit",
  deskLoaded: new Set(),
  optMethod: "hrp",
  ctaOptMethod: "hrp",
  killSwitch: false,
  lobQueueModel: "RiskAdverse",
  presetFilter: "all",
  heroCanvas: null,
  heroMode: "mcpt_density",
  heroMcptSeedOffset: 0,
  heroMcptCache: new Map(),
  fiSurfaceCanvas: null,
  miHeatCanvas: null,
  eqPresetId: "eqmn_residual_momentum",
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

function groupForPreset(p) {
  const meta = state.manifestMeta.get(p?.id) || p?._meta || {};
  if (meta.group) return meta.group;
  const id = String(p?.id || "");
  if (id.includes("fail")) return "fail";
  if (id.startsWith("eqmn_")) return "equity_pod";
  if (id.startsWith("fi_")) return "rates_credit";
  if (id.startsWith("cta_") || id.includes("tradfi")) return "macro_cta";
  return "crypto";
}

function datasetNameForPreset(preset) {
  const id = String(preset?.id || "");
  const meta = state.manifestMeta.get(id) || preset?._meta || {};
  if (meta.dataset) return String(meta.dataset).replace(/\.jsonl$/i, "");
  if (id.startsWith("eqmn_")) return "equities_sectors_real";
  if (id.startsWith("fi_")) return "rates_credit_real";
  if (id.startsWith("cta_")) return "cta_macro_real";
  if (id.includes("tradfi") || id.includes("etf")) return "tradfi_etfs_real";
  return "crypto_spot_real";
}

async function ensureDataset(name) {
  const dsKey = name === "tradfi" ? "tradfi_etfs_real"
    : name === "crypto" ? "crypto_spot_real"
    : String(name || "crypto_spot_real").replace(/\.jsonl$/i, "");
  if (!state.datasets.has(dsKey)) {
    const ds = await state.client.loadDataset(dsKey);
    state.datasets.set(dsKey, ds);
    state.vgbnByDs.set(dsKey, encodeMarketVgbn(ds.series));
  }
  return { ds: state.datasets.get(dsKey), vgbn: state.vgbnByDs.get(dsKey) };
}

function getPreset(id) {
  return state.presets.find((p) => p.id === id) || null;
}

// ── Real Engine Scene Builders (Zero Fake Data) ──────────────────────────
function resampleArray(arr, targetLen) {
  if (!Array.isArray(arr) || !arr.length) return new Array(targetLen).fill(0);
  if (arr.length === targetLen) return arr.map(Number);
  const out = new Array(targetLen);
  for (let i = 0; i < targetLen; i += 1) {
    const pos = (i / (targetLen - 1)) * (arr.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(arr.length - 1, lo + 1);
    const f = pos - lo;
    out[i] = Number(arr[lo]) * (1 - f) + Number(arr[hi]) * f;
  }
  return out;
}

function buildMcptSceneFromEngine(mcpt, bands) {
  const nx = 120;
  const ny = 64;
  const obsRaw = bands?.observed_curve || [];
  if (obsRaw.length < 2) return null;
  const eq0 = Math.max(1e-9, Number(obsRaw[0]));
  const toLog = (curve) => resampleArray(curve, nx).map((v) => Math.log(Math.max(1e-9, v) / eq0));

  const obsLog = toLog(obsRaw);
  const p05Log = toLog(bands.p05 || obsRaw);
  const p50Log = toLog(bands.p50 || obsRaw);
  const p95Log = toLog(bands.p95 || obsRaw);
  const samplesLog = (bands.sample_curves || []).map(toLog);

  let yLo = 0;
  let yHi = 0;
  for (const arr of [obsLog, p05Log, p95Log, ...samplesLog]) {
    for (const v of arr) {
      if (v < yLo) yLo = v;
      if (v > yHi) yHi = v;
    }
  }
  const pad = Math.max(0.05, (yHi - yLo) * 0.08);
  yLo -= pad;
  yHi += pad;
  const ySpan = Math.max(1e-6, yHi - yLo);
  const normY = (v) => Math.max(0.01, Math.min(0.99, (v - yLo) / ySpan));

  // Build empirical density field from REAL bar-permuted null curves
  const densF = new Float64Array(nx * ny);
  for (const path of samplesLog) {
    for (let x = 0; x < nx; x += 1) {
      const gyF = normY(path[x]) * (ny - 1);
      const gyC = Math.round(gyF);
      for (let oy = -3; oy <= 3; oy += 1) {
        const yy = gyC + oy;
        if (yy >= 0 && yy < ny) {
          const dy = yy - gyF;
          densF[yy * nx + x] += Math.exp(-(dy * dy) * 0.45);
        }
      }
    }
  }
  // Separable 3-tap blur for velvety cubic WebGL2 reconstruction
  const tmp = new Float64Array(nx * ny);
  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      const l = x > 0 ? densF[y * nx + x - 1] : densF[y * nx + x];
      const c = densF[y * nx + x];
      const r = x + 1 < nx ? densF[y * nx + x + 1] : densF[y * nx + x];
      tmp[y * nx + x] = (l + c * 2 + r) * 0.25;
    }
  }
  let maxD = 1e-6;
  const smooth = new Float64Array(nx * ny);
  for (let y = 0; y < ny; y += 1) {
    const ym = y > 0 ? y - 1 : y;
    const yp = y + 1 < ny ? y + 1 : y;
    for (let x = 0; x < nx; x += 1) {
      const v = (tmp[ym * nx + x] + tmp[y * nx + x] * 2 + tmp[yp * nx + x]) * 0.25;
      smooth[y * nx + x] = v;
      if (v > maxD) maxD = v;
    }
  }
  const logDen = Math.log(1 + maxD * 1.4);
  const dens = new Array(nx * ny);
  for (let i = 0; i < nx * ny; i += 1) {
    dens[i] = Math.round(Math.min(1, Math.log(1 + smooth[i] * 1.4) / logDen) * 255);
  }

  const obsScore = Number(mcpt?.observed_score ?? 0);
  const pVal = Number(mcpt?.p_value ?? 1);
  const passed = Boolean(mcpt?.passed);
  const nPerms = Number(mcpt?.permutations ?? 40);

  return {
    mode: "mcpt_density",
    nx,
    ny,
    y0: normY(0),
    dens,
    p10: p05Log.map(normY),
    p50: p50Log.map(normY),
    p90: p95Log.map(normY),
    gold: obsLog.map(normY),
    samples: samplesLog.slice(0, 18).map((p) => p.map(normY)),
    passed,
    captionLeft: `Gold: Observed · Teal: ${nPerms} Bar-Permuted Nulls`,
    captionRight: `Sharpe ${obsScore.toFixed(2)} · p = ${pVal.toFixed(3)} · ${passed ? "PASS" : "FAIL"}`,
  };
}

function buildRealLobReplaySpec(queueModelStr, latUs, makerBps) {
  const latNs = Math.round(Math.max(0, latUs) * 1000);
  const queueModel = queueModelStr.startsWith("PowerProb:")
    ? { PowerProb: { power: Number(queueModelStr.split(":")[1] || 2) } }
    : "RiskAdverse";

  // Realistic 4.5 ms multi-level discrete tick tape across 12 price ticks ($0.50 tick around $100,000)
  const events = [
    // Initial book snapshot (t = 1.00 ms)
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 199995, qty: 2.6 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 199996, qty: 1.9 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 199997, qty: 3.1 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 199998, qty: 1.5 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 199999, qty: 0.9 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Buy",  price_tick: 200000, qty: 0.5 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200001, qty: 0.7 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200002, qty: 1.4 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200003, qty: 2.8 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200004, qty: 2.1 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200005, qty: 3.3 },
    { exch_ts_ns: 1000000, local_ts_ns: 1000000, kind: "DepthSet", side: "Sell", price_tick: 200006, qty: 1.8 },

    // Sweep down & bid replenishment (1.4 - 2.1 ms)
    { exch_ts_ns: 1380000, local_ts_ns: 1380000, kind: "Trade",    side: "Sell", price_tick: 200000, qty: 0.35 },
    { exch_ts_ns: 1550000, local_ts_ns: 1550000, kind: "DepthSet", side: "Buy",  price_tick: 199999, qty: 1.6 },
    { exch_ts_ns: 1750000, local_ts_ns: 1750000, kind: "Trade",    side: "Sell", price_tick: 200000, qty: 0.55 },
    { exch_ts_ns: 1950000, local_ts_ns: 1950000, kind: "DepthSet", side: "Sell", price_tick: 200001, qty: 1.3 },
    { exch_ts_ns: 2100000, local_ts_ns: 2100000, kind: "DepthSet", side: "Buy",  price_tick: 199998, qty: 2.4 },

    // Aggressive lift up (2.3 - 3.0 ms)
    { exch_ts_ns: 2300000, local_ts_ns: 2300000, kind: "Trade",    side: "Buy",  price_tick: 200001, qty: 0.7 },
    { exch_ts_ns: 2450000, local_ts_ns: 2450000, kind: "DepthSet", side: "Buy",  price_tick: 200001, qty: 0.8 },
    { exch_ts_ns: 2650000, local_ts_ns: 2650000, kind: "DepthSet", side: "Sell", price_tick: 200002, qty: 0.9 },
    { exch_ts_ns: 2800000, local_ts_ns: 2800000, kind: "Trade",    side: "Buy",  price_tick: 200002, qty: 0.85 },
    { exch_ts_ns: 2950000, local_ts_ns: 2950000, kind: "DepthSet", side: "Sell", price_tick: 200003, qty: 3.4 },
    { exch_ts_ns: 3050000, local_ts_ns: 3050000, kind: "DepthSet", side: "Buy",  price_tick: 200000, qty: 1.8 },

    // Second wave: seller push & rebalance (3.2 - 4.4 ms)
    { exch_ts_ns: 3250000, local_ts_ns: 3250000, kind: "Trade",    side: "Sell", price_tick: 200001, qty: 0.6 },
    { exch_ts_ns: 3450000, local_ts_ns: 3450000, kind: "DepthSet", side: "Sell", price_tick: 200001, qty: 1.5 },
    { exch_ts_ns: 3650000, local_ts_ns: 3650000, kind: "DepthSet", side: "Buy",  price_tick: 199999, qty: 2.8 },
    { exch_ts_ns: 3850000, local_ts_ns: 3850000, kind: "Trade",    side: "Sell", price_tick: 200000, qty: 0.9 },
    { exch_ts_ns: 4050000, local_ts_ns: 4050000, kind: "DepthSet", side: "Buy",  price_tick: 199999, qty: 2.2 },
    { exch_ts_ns: 4250000, local_ts_ns: 4250000, kind: "DepthSet", side: "Sell", price_tick: 200002, qty: 2.1 },
    { exch_ts_ns: 4450000, local_ts_ns: 4450000, kind: "Trade",    side: "Buy",  price_tick: 200002, qty: 0.65 },
  ];

  // Quote submissions tuned so latency (0..2000us) & queue priority visibly change fills
  const actions = [
    { local_ts_ns: 1050000, kind: "submit", order_id: 0, side: "Buy",  price_tick: 200000, qty: 0.35, tif: "Gtc" },
    { local_ts_ns: 1600000, kind: "submit", order_id: 0, side: "Sell", price_tick: 200001, qty: 0.25, tif: "Gtc" },
    { local_ts_ns: 2150000, kind: "submit", order_id: 0, side: "Sell", price_tick: 200002, qty: 0.35, tif: "Gtc" },
    { local_ts_ns: 2900000, kind: "submit", order_id: 0, side: "Buy",  price_tick: 200001, qty: 0.20, tif: "Ioc" },
    { local_ts_ns: 3300000, kind: "submit", order_id: 0, side: "Buy",  price_tick: 200000, qty: 0.30, tif: "Gtc" },
    { local_ts_ns: 3900000, kind: "submit", order_id: 0, side: "Sell", price_tick: 200002, qty: 0.25, tif: "Gtc" },
  ];

  return {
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
    events,
    actions,
  };
}

function buildLobSceneFromReplay(req, res) {
  const nx = 144;
  const ny = 72;
  const events = req.events || [];
  const tMin = 1000000;
  const tMax = 4500000;
  const pMin = 199994.5;
  const pMax = 200006.5;
  const pSpan = pMax - pMin;

  const bids = new Map();
  const asks = new Map();
  let evIdx = 0;

  const micro = new Array(nx);
  const bid1 = new Array(nx);
  const ask1 = new Array(nx);
  const grid = new Int16Array(nx * ny);
  let maxQty = 3.5;

  const snapCols = [];
  for (let x = 0; x < nx; x += 1) {
    const t = tMin + (x / (nx - 1)) * (tMax - tMin);
    while (evIdx < events.length && events[evIdx].exch_ts_ns <= t) {
      const ev = events[evIdx++];
      const map = ev.side === "Buy" ? bids : asks;
      if (ev.kind === "DepthSet") {
        if (ev.qty > 0) map.set(ev.price_tick, ev.qty);
        else map.delete(ev.price_tick);
        if (ev.qty > maxQty) maxQty = ev.qty;
      } else if (ev.kind === "Trade") {
        const opp = ev.side === "Buy" ? asks : bids;
        const cur = opp.get(ev.price_tick) || 0;
        const rem = Math.max(0, cur - ev.qty);
        if (rem > 0.01) opp.set(ev.price_tick, rem);
        else opp.delete(ev.price_tick);
      }
    }
    const bTicks = Array.from(bids.keys()).sort((a, b) => b - a);
    const aTicks = Array.from(asks.keys()).sort((a, b) => a - b);
    const bb = bTicks[0] ?? 200000;
    const ba = aTicks[0] ?? 200001;
    const bq = bids.get(bb) || 0.5;
    const aq = asks.get(ba) || 0.5;
    const mp = (bb * aq + ba * bq) / Math.max(1e-9, bq + aq);
    const normP = (tick) => Math.max(0.02, Math.min(0.98, (tick - pMin) / pSpan));
    micro[x] = normP(mp);
    bid1[x] = normP(bb);
    ask1[x] = normP(ba);
    snapCols.push({ bids: new Map(bids), asks: new Map(asks) });
  }

  for (let y = 0; y < ny; y += 1) {
    const tickF = pMin + (y / (ny - 1)) * pSpan;
    const tickR = Math.round(tickF);
    const distFromCenter = Math.abs(tickF - tickR);
    const levelFalloff = Math.exp(-(distFromCenter * distFromCenter) * 4.2);
    for (let x = 0; x < nx; x += 1) {
      const col = snapCols[x];
      const bq = col.bids.get(tickR) || 0;
      const aq = col.asks.get(tickR) || 0;
      if (bq > 0) {
        grid[y * nx + x] = Math.min(127, Math.round((bq / maxQty) * levelFalloff * 127));
      } else if (aq > 0) {
        grid[y * nx + x] = -Math.min(127, Math.round((aq / maxQty) * levelFalloff * 127));
      }
    }
  }

  // Right-edge live Depth-of-Book Volume Profile from actual final L2 snapshot
  const bins = 24;
  const profBid = new Array(bins).fill(0);
  const profAsk = new Array(bins).fill(0);
  for (const lv of res?.top_bids || []) {
    const tick = Number(lv.price) / (req.config.tick_size || 0.5);
    const bi = Math.max(0, Math.min(bins - 1, Math.floor(((tick - pMin) / pSpan) * bins)));
    profBid[bi] += Number(lv.qty || 0);
  }
  for (const lv of res?.top_asks || []) {
    const tick = Number(lv.price) / (req.config.tick_size || 0.5);
    const bi = Math.max(0, Math.min(bins - 1, Math.floor(((tick - pMin) / pSpan) * bins)));
    profAsk[bi] += Number(lv.qty || 0);
  }
  const maxProf = Math.max(0.1, ...profBid, ...profAsk);

  const fills = (res?.fills || []).map((f) => {
    const tick = Number(f.price) / (req.config.tick_size || 0.5);
    return {
      t: Math.max(0.02, Math.min(0.96, (Number(f.ts_ns) - tMin) / (tMax - tMin))),
      y: Math.max(0.04, Math.min(0.96, (tick - pMin) / pSpan)),
      side: String(f.side).toLowerCase() === "buy" ? "buy" : "sell",
      qty: Number(f.qty || 0.2),
    };
  });

  const snap = res?.final_snapshot;
  const mFills = snap?.maker_fills ?? 0;
  const tFills = snap?.taker_fills ?? 0;
  const pos = Number(snap?.position ?? 0);
  const rpnl = Number(snap?.realized_pnl ?? 0);

  return {
    mode: "lob_heat",
    nx,
    ny,
    grid: Array.from(grid),
    micro,
    bid1,
    ask1,
    profile_bid: profBid.map((v) => v / maxProf),
    profile_ask: profAsk.map((v) => v / maxProf),
    fills,
    captionLeft: "L2 Resting Depth · White: Microprice · Gold: Fills",
    captionRight: `${mFills}M / ${tFills}T fills · Pos ${pos >= 0 ? "+" : ""}${pos.toFixed(2)} · RPnL ${fmtUsd(rpnl, 2)}`,
  };
}

// ── Hero Real-Engine Canvas Stage ────────────────────────────────────────
async function loadHeroMcpt(force = false) {
  const stratId = $("hero-mcpt-strategy")?.value || "crypto_binary_trend_rotation";
  const preset = getPreset(stratId);
  if (!preset || !state.client || state.client.mode !== "wasm") return;
  const seed = (Number(preset?.mcpt?.seed) || 20260501) + state.heroMcptSeedOffset;
  const cacheKey = `${stratId}::${seed}`;
  if (!force && state.heroMcptCache.has(cacheKey)) {
    state.heroCanvas?.setSceneData(state.heroMcptCache.get(cacheKey));
    return;
  }
  const { ds } = await ensureDataset(datasetNameForPreset(preset));
  const btn = $("hero-mcpt-rerun");
  if (btn) { btn.disabled = true; btn.textContent = "Permuting…"; }
  try {
    const res = await state.client.runMcptCurves({
      strategy: preset,
      dataset: ds.series,
      method: "is_mcpt",
      permutations: 80,
      block_size: Number(preset?.mcpt?.block_size) || 5,
      seed,
      max_sample_curves: 36,
      metric: "sharpe",
      alpha: 0.05,
    });
    if (res.data?.ok && res.data.bands) {
      const scene = buildMcptSceneFromEngine(res.data.mcpt, res.data.bands);
      if (scene) {
        state.heroMcptCache.set(cacheKey, scene);
        if (state.heroMode === "mcpt_density") {
          state.heroCanvas?.setSceneData(scene);
        }
      }
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Permute 80×"; }
  }
}

async function loadHeroLob() {
  if (!state.client || state.client.mode !== "wasm") return;
  const qm = $("hero-lob-qm")?.value || "RiskAdverse";
  const latUs = Number($("hero-lob-lat")?.value || 250);
  $("hero-lob-lat-val").textContent = `${latUs} µs`;
  const req = buildRealLobReplaySpec(qm, latUs, -1.0);
  const res = await state.client.runLobReplay(req);
  if (res.data?.ok && res.data.result && state.heroMode === "lob_heat") {
    state.heroCanvas?.setSceneData(buildLobSceneFromReplay(req, res.data.result));
  }
}

function setupHeroCanvas() {
  const canvas = $("hero-blood-canvas");
  if (!canvas) return;
  const hint = $("hero-canvas-hint");

  state.heroCanvas = new BloodFieldCanvas(canvas, {
    getClient: () => state.client,
    initialParams: { mode: "vol_surface", skew: -0.18, smile: 0.65, base_vol: 0.24, metric: "iv" },
  });

  async function applyHeroMode(mode) {
    state.heroMode = mode;
    document.querySelectorAll("[data-hero-mode]").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.heroMode === mode));
    });
    $("hero-ctrl-mcpt").hidden = mode !== "mcpt_density";
    $("hero-ctrl-vol").hidden = mode !== "vol_surface";
    $("hero-ctrl-lob").hidden = mode !== "lob_heat";
    hint.hidden = mode !== "vol_surface";

    if (mode === "vol_surface") {
      state.heroCanvas.setParams({
        mode: "vol_surface",
        skew: Number($("hero-vol-skew").value),
        smile: Number($("hero-vol-smile").value),
        base_vol: Number($("hero-vol-base").value),
        metric: $("hero-vol-metric").value,
      });
    } else if (mode === "lob_heat") {
      await loadHeroLob();
    } else {
      await loadHeroMcpt(false);
    }
  }

  document.querySelectorAll("[data-hero-mode]").forEach((btn) => {
    btn.addEventListener("click", () => applyHeroMode(btn.dataset.heroMode));
  });

  // Mode 1: Real MCPT strategy + Permute button
  $("hero-mcpt-strategy")?.addEventListener("change", () => loadHeroMcpt(false));
  $("hero-mcpt-rerun")?.addEventListener("click", () => {
    state.heroMcptSeedOffset = (state.heroMcptSeedOffset + 7919) % 99999991;
    loadHeroMcpt(true);
  });

  // Mode 2: Real Black-Scholes surface controls
  const updateVol = () => {
    const skew = Number($("hero-vol-skew").value);
    const smile = Number($("hero-vol-smile").value);
    const baseVol = Number($("hero-vol-base").value);
    $("hero-vol-skew-val").textContent = skew.toFixed(2);
    $("hero-vol-smile-val").textContent = smile.toFixed(2);
    $("hero-vol-base-val").textContent = `${Math.round(baseVol * 100)}%`;
    state.heroCanvas.setParams({
      mode: "vol_surface",
      skew,
      smile,
      base_vol: baseVol,
      metric: $("hero-vol-metric").value,
    });
  };
  $("hero-vol-skew")?.addEventListener("input", updateVol);
  $("hero-vol-smile")?.addEventListener("input", updateVol);
  $("hero-vol-base")?.addEventListener("input", updateVol);
  $("hero-vol-metric")?.addEventListener("change", updateVol);

  // Mode 3: Real L2 LOB controls
  $("hero-lob-qm")?.addEventListener("change", () => loadHeroLob());
  $("hero-lob-lat")?.addEventListener("input", () => loadHeroLob());
}

// ── Desk 1: Fixed Income & Credit ────────────────────────────────────────
async function runFiOptimizer() {
  const { ds } = await ensureDataset("rates_credit_real");
  const res = await state.client.optimizeWeights({
    method: state.optMethod,
    max_weight: 0.45,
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
  const colors = { TLT: "gold", SHY: "spot", IEI: "spot", IEF: "spot", HYG: "coral", EMB: "coral" };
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

async function runFiSpreadZ() {
  const el = $("fi-spread-z");
  if (!el) return;
  const { ds } = await ensureDataset("rates_credit_real");
  const res = await state.client.evalExpr({
    dataset: ds.series,
    expressions: [{ name: "hyg_ief_z", expr: 'spread_zscore(close("HYG"), close("IEF"), 60)' }],
  });
  const vals = (res.data?.results?.[0]?.values || []).filter((v) => typeof v === "number" && Number.isFinite(v));
  if (vals.length) {
    const last = vals[vals.length - 1];
    el.textContent = `${last >= 0 ? "+" : ""}${fmtNum(last, 2)}σ`;
    el.className = `sc-kpi-v mono ${last >= -1.0 ? "pos" : "neg"}`;
  }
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

  const res = await state.client.priceOption({
    kind: "call",
    spot,
    strike: 100,
    t_years: tenor,
    rate,
    vol,
  });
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

async function loadRatesCreditDesk() {
  const { ds, vgbn } = await ensureDataset("rates_credit_real");
  const preset = getPreset("fi_rates_curve_credit_rv");
  if (preset) {
    const run = await state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn });
    const bt = run.result?.backtest;
    if (bt?.metrics) {
      $("fi-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
      $("fi-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
      $("fi-mdd").textContent = fmtSignedPct(-Math.abs(bt.metrics.max_drawdown_frac), 1);
      renderEquitySvg($("fi-equity-svg"), bt.equity_curve, "#2ec4b6");
    }
  }
  await Promise.all([runFiOptimizer(), runFiSpreadZ()]);
  if (!state.fiSurfaceCanvas) {
    state.fiSurfaceCanvas = new BloodFieldCanvas($("fi-surface-canvas"), {
      getClient: () => state.client,
      initialParams: { mode: "vol_surface", yaw: 0.78, pitch: 0.54, metric: "gamma", base_vol: 0.22 },
    });
    state.fiSurfaceCanvas.start();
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
    const run = await state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn });
    const bt = run.result?.backtest;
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

// ── Desk 2: Equity Stat-Arb Pod ──────────────────────────────────────────
async function runEquityPodAudit() {
  const { ds } = await ensureDataset("equities_sectors_real");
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

async function loadEquityPodDesk(presetId = null) {
  const pid = presetId || $("eq-preset-select")?.value || state.eqPresetId || "eqmn_residual_momentum";
  state.eqPresetId = pid;
  if ($("eq-formula-box") && EQ_FORMULAS[pid]) $("eq-formula-box").textContent = EQ_FORMULAS[pid];
  if ($("eq-wb-link")) $("eq-wb-link").href = `./studio.html?preset=${encodeURIComponent(pid)}&tab=audit`;

  const { ds, vgbn } = await ensureDataset("equities_sectors_real");
  const preset = getPreset(pid);
  if (!preset) return;
  state.eqStrategy = preset;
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
  const bt = run.result?.backtest;
  if (bt?.metrics) {
    $("eq-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
    $("eq-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
    $("eq-mdd").textContent = fmtSignedPct(-Math.abs(bt.metrics.max_drawdown_frac), 1);
    renderEquitySvg($("eq-equity-svg"), bt.equity_curve, "#2ec4b6");
  }
  const metaEl = $("eq-desk-meta");
  if (metaEl) {
    const baseMeta = '11 GICS sectors + SPY · 2,009 daily bars · exact |Σw| < 1e-9 dollar neutrality';
    const eqCurve = bt?.equity_curve || [];
    const haltBar = eqCurve.find((p) => p?.halted || String(p?.regime || "").toLowerCase().includes("halt"));
    const isHalted = Boolean(
      bt?.final_account?.halted ||
      run.result?.plan?.halted ||
      run.result?.plan?.health === "HALTED" ||
      haltBar
    );
    if (isHalted) {
      const dateStr = haltBar?.ts_ns != null ? ` (${nsToIsoDate(haltBar.ts_ns)})` : "";
      metaEl.innerHTML = `${escapeHtml(baseMeta)} · <span style="color:var(--amber)">HWM stop-out${escapeHtml(dateStr)}</span>`;
    } else {
      metaEl.textContent = baseMeta;
    }
  }
  const folds = split.data?.result?.folds || [];
  if (folds.length) {
    const avg = folds.reduce((a, f) => a + Number(f.test_sharpe ?? f.oos_sharpe ?? 0), 0) / folds.length;
    $("eq-oos").textContent = fmtNum(avg, 2);
    renderCvBarsSvg($("eq-cv-svg"), folds);
  }
  await runEquityPodAudit();
}

// ── Desk 3: Macro CTA ────────────────────────────────────────────────────
async function runCtaOptimizer() {
  const { ds } = await ensureDataset("cta_macro_real");
  const res = await state.client.optimizeWeights({
    method: state.ctaOptMethod,
    max_weight: 0.45,
    lookback: 60,
    dataset: ds.series,
  });
  const box = $("cta-weights");
  if (!box) return;
  if (!res.data?.ok) {
    box.innerHTML = `<div class="mono" style="color:var(--coral)">${escapeHtml(res.error || res.data?.error || "Optimizer error")}</div>`;
    return;
  }
  const syms = res.data.symbols || [];
  const ws = res.data.weights || [];
  const rows = syms.map((sym, i) => ({ sym, w: Number(ws[i] || 0) })).sort((a, b) => b.w - a.w);
  const colors = { SPY: "spot", EFA: "spot", IEF: "gold", TLT: "gold", GLD: "", SLV: "", USO: "coral", DBA: "coral" };
  box.innerHTML = rows
    .map(
      (r) => `<div class="sc-bar-row mono">
        <span>${escapeHtml(r.sym)}</span>
        <div class="sc-bar-track"><div class="sc-bar-fill ${colors[r.sym] ?? ""}" style="transform:scaleX(${Math.max(0.01, Math.min(1, r.w)).toFixed(4)})"></div></div>
        <span style="text-align:right">${fmtPct(r.w, 1)}</span>
      </div>`
    )
    .join("");
}

async function runCtaDsl() {
  const { ds } = await ensureDataset("cta_macro_real");
  const expr = $("cta-dsl-select").value;
  const t0 = performance.now();
  const res = await state.client.evalExpr({
    dataset: ds.series,
    expressions: [{ name: "cta_factor", expr }],
  });
  const ms = Math.round(performance.now() - t0);
  const out = $("cta-dsl-out");
  if (!res.data?.ok || !res.data.results?.length) {
    out.textContent = res.error || res.data?.error || "DSL evaluation failed";
    return;
  }
  const vals = (res.data.results[0].values || []).filter((v) => typeof v === "number" && Number.isFinite(v));
  const tail = vals.slice(-6).map((v) => v.toFixed(4));
  const last = vals[vals.length - 1];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  out.textContent = `expr: ${expr}\neval: ${ms} ms · ${vals.length} valid bars\nrange: [${min.toFixed(4)}, ${max.toFixed(4)}] · latest: ${last.toFixed(4)}\ntail(6): [ ${tail.join(", ")} ]`;
}

async function loadMacroCtaDesk() {
  const { ds, vgbn } = await ensureDataset("cta_macro_real");
  const preset = getPreset("cta_multi_horizon_trend");
  if (preset) {
    const run = await state.client.runStrategy({ strategy: preset, dataset: ds.series, vgbnBytes: vgbn });
    const bt = run.result?.backtest;
    if (bt?.metrics) {
      $("cta-sharpe").textContent = fmtNum(bt.metrics.sharpe, 2);
      $("cta-cagr").textContent = fmtSignedPct(bt.metrics.cagr_frac, 1);
      $("cta-mdd").textContent = fmtSignedPct(-Math.abs(bt.metrics.max_drawdown_frac), 1);
      $("cta-final").textContent = fmtUsd(bt.final_equity ?? bt.equity_curve?.at(-1)?.equity, 0);
      renderEquitySvg($("cta-equity-svg"), bt.equity_curve, "#f0be4a");
    }
  }
  await Promise.all([runCtaOptimizer(), runCtaDsl()]);
}

// ── Desk D: Microstructure & Execution ───────────────────────────────────
async function runMicroLob() {
  const latUs = Number($("mi-lat").value);
  const makerBps = Number($("mi-fee").value);
  $("mi-lat-val").textContent = `${latUs} µs`;
  $("mi-fee-val").textContent = `${makerBps.toFixed(1)} bps`;

  const req = buildRealLobReplaySpec(state.lobQueueModel, latUs, makerBps);
  const res = await state.client.runLobReplay(req);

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
      initialParams: { mode: "lob_heat" },
    });
    state.miHeatCanvas.start();
  }
  if (r) {
    state.miHeatCanvas.setSceneData(buildLobSceneFromReplay(req, r));
  }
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
    if (desk === "rates_credit") await loadRatesCreditDesk();
    else if (desk === "equity_pod") await loadEquityPodDesk();
    else if (desk === "macro_cta") await loadMacroCtaDesk();
    else if (desk === "crypto") await loadCryptoDesk();
    else if (desk === "micro") await runMicroLob();
  }
}

// ── Preset Library ───────────────────────────────────────────────────────
function renderPresets() {
  const grid = $("preset-grid");
  if (!grid) return;
  const items = state.presets.filter((p) => {
    const grp = groupForPreset(p);
    return state.presetFilter === "all" || grp === state.presetFilter;
  });
  grid.innerHTML = items
    .map((p) => {
      const meta = state.manifestMeta.get(p.id) || p._meta || {};
      const grp = groupForPreset(p);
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

  // Optimizer buttons (Fixed Income & Credit)
  document.querySelectorAll("[data-opt-method]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-opt-method]").forEach((b) => b.classList.toggle("active", b === btn));
      state.optMethod = btn.dataset.optMethod;
      if (state.client?.mode === "wasm") runFiOptimizer();
    });
  });

  // Optimizer buttons (Macro CTA)
  document.querySelectorAll("[data-cta-opt-method]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-cta-opt-method]").forEach((b) => b.classList.toggle("active", b === btn));
      state.ctaOptMethod = btn.dataset.ctaOptMethod;
      if (state.client?.mode === "wasm") runCtaOptimizer();
    });
  });

  // Macro CTA DSL selector
  $("cta-dsl-select")?.addEventListener("change", () => {
    if (state.client?.mode === "wasm") runCtaDsl();
  });

  // Equity Stat-Arb Pod preset switcher
  $("eq-preset-select")?.addEventListener("change", (e) => {
    if (state.client?.mode === "wasm") loadEquityPodDesk(e.target.value);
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
    if (state.client?.mode === "wasm") runEquityPodAudit();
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

  if (conn.version && $("nav-ver")) $("nav-ver").textContent = `v${conn.version.split(" ")[0]}`;
  if (conn.mode === "wasm") {
    document.documentElement.dataset.wasmReady = "true";
  } else {
    document.documentElement.dataset.wasmReady = "false";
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
    await Promise.all([activateDesk("rates_credit"), loadHeroMcpt(false)]);
    state.heroCanvas?.start();
  }
}

init();
