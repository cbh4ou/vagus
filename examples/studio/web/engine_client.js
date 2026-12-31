/**
 * Vagus Studio Engine Adapter (vanilla ES module, zero dependencies).
 *
 * Supports three transparent operating modes:
 *   1. "http_ws"   — Connected to `vagus serve` HTTP/WS API:
 *                      GET  /api/presets
 *                      POST /api/run
 *                      POST /api/plan
 *                      GET  /api/dashboard.svg
 *                      WS   ws://127.0.0.1:8787/ws (or current host)
 *   2. "wasm"      — Direct freestanding `vagus.wasm` module (`./vagus.wasm`)
 *   3. "inspector" — Disconnected static inspection of real `examples/data/`
 *                    and `examples/presets/`. Never fabricates Blood backtest
 *                    or MCPT output.
 *
 * Note on i64 timestamps:
 *   2026 UTC epoch nanosecond timestamps (~1.79e18) exceed JS
 *   Number.MAX_SAFE_INTEGER. Use `parseJsonLossless` / `nsToIsoDate` helpers
 *   so dates stay exact via BigInt.
 */

import { nsToIsoDate, toBigIntNs } from "./vagus-ui/tokens.js";

export { nsToIsoDate };

export const DEFAULT_API_BASE = resolveDefaultApiBase();
export const DEFAULT_WS_URL = resolveDefaultWsUrl(DEFAULT_API_BASE);

function resolveDefaultApiBase() {
  if (typeof window === "undefined") return "http://127.0.0.1:8787";
  const qs = new URLSearchParams(window.location.search).get("api");
  if (qs) return qs.replace(/\/+$/, "");
  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    return window.location.origin;
  }
  return "http://127.0.0.1:8787";
}

function resolveDefaultWsUrl(apiBase) {
  if (typeof window !== "undefined") {
    const qs = new URLSearchParams(window.location.search).get("ws");
    if (qs) return qs;
  }
  if (apiBase.startsWith("https://")) {
    return `wss://${apiBase.slice("https://".length)}/ws`;
  }
  if (apiBase.startsWith("http://")) {
    return `ws://${apiBase.slice("http://".length)}/ws`;
  }
  return "ws://127.0.0.1:8787/ws";
}

/**
 * Safely quote 18-19 digit integer timestamp fields before JSON.parse so
 * JS does not silently round UTC epoch nanoseconds.
 */
export function parseJsonLossless(text) {
  const safe = text.replace(
    /"(ts_ns|open_ts_ns|close_ts_ns|as_of_ts_ns|start_ts_ns|end_ts_ns)"\s*:\s*(-?\d{16,})/g,
    '"$1":"$2"'
  );
  return JSON.parse(safe);
}

/**
 * Serialize JSON while converting BigInt values and quoted 16–19 digit integer
 * timestamp fields (`*_ts_ns`) back into unquoted JSON `i64` integers so Blood
 * decoders parse timestamps losslessly.
 */
export function stringifyBigIntFields(obj) {
  const raw = JSON.stringify(obj, (_key, value) => {
    if (typeof value === "bigint") return value.toString();
    return value;
  });
  return raw
    .replace(
      /"(ts_ns|open_ts_ns|close_ts_ns|as_of_ts_ns|start_ts_ns|end_ts_ns)"\s*:\s*"(-?\d+)"/g,
      '"$1":$2'
    )
    .replace(
      /"timestamps"\s*:\s*\[([^\]]*)\]/g,
      (_m, inner) => `"timestamps":[${inner.replace(/"(-?\d{10,})"/g, "$1")}]`
    );
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export const VGBN_VERSION = 1;
export const VGBN_HEADER_BYTES = 28;

/**
 * Encode `BarSeries[]` (+ optional `ExternalSeries[]`) into an exact little-endian,
 * 8-byte-aligned `VGBN v1` binary columnar container matching `docs/binary_abi.md`.
 * Handles staggered listing starts cleanly (0.0 pre-listing, causal forward-fill
 * on missing intermediate close bars, NaN on missing external feature values).
 */
export function encodeMarketVgbn(seriesList, extList = []) {
  const validSeries = (seriesList || []).filter((s) => s && Array.isArray(s.bars) && s.bars.length > 0);
  if (!validSeries.length) {
    throw new Error("encodeMarketVgbn: need at least one non-empty BarSeries");
  }
  const encoder = new TextEncoder();

  // Build strictly ascending unified close_ts_ns timeline (BigInt)
  const tsSet = new Set();
  for (const s of validSeries) {
    for (const b of s.bars) {
      tsSet.add(toBigIntNs(b.close_ts_ns).toString());
    }
  }
  const tsList = Array.from(tsSet, (x) => BigInt(x)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const nSyms = validSeries.length;
  const nBars = tsList.length;
  const nExt = Array.isArray(extList) ? extList.length : 0;

  const symBytes = validSeries.map((s) => encoder.encode(String(s.symbol)));
  const extBytes = (extList || []).map((e) => encoder.encode(String(e.name)));

  let metaLen = VGBN_HEADER_BYTES;
  for (const b of symBytes) metaLen += 2 + b.length;
  for (const b of extBytes) metaLen += 2 + b.length;
  const pad = (8 - (metaLen % 8)) % 8;
  const dataOffset = metaLen + pad;

  const nCells = nSyms * nBars;
  const totalBytes = dataOffset + 8 * nBars + 6 * 8 * nCells + 8 * nExt * nBars;
  const buf = new ArrayBuffer(totalBytes);
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);

  // Header (28B LE)
  bytes[0] = 0x56; // 'V'
  bytes[1] = 0x47; // 'G'
  bytes[2] = 0x42; // 'B'
  bytes[3] = 0x4e; // 'N'
  dv.setUint32(4, VGBN_VERSION, true);
  dv.setUint32(8, 0, true); // flags
  dv.setUint32(12, nSyms, true);
  dv.setUint32(16, nBars, true);
  dv.setUint32(20, nExt, true);
  dv.setUint32(24, 0, true); // reserved

  let off = VGBN_HEADER_BYTES;
  for (const b of symBytes) {
    dv.setUint16(off, b.length, true);
    off += 2;
    bytes.set(b, off);
    off += b.length;
  }
  for (const b of extBytes) {
    dv.setUint16(off, b.length, true);
    off += 2;
    bytes.set(b, off);
    off += b.length;
  }
  // Explicit zero padding to 8-byte boundary (ArrayBuffer starts zeroed)
  off = dataOffset;

  // Aligned typed views
  const tsArr = new BigInt64Array(buf, off, nBars);
  for (let i = 0; i < nBars; i += 1) tsArr[i] = tsList[i];
  off += 8 * nBars;

  const opens = new Float64Array(buf, off, nCells);
  off += 8 * nCells;
  const highs = new Float64Array(buf, off, nCells);
  off += 8 * nCells;
  const lows = new Float64Array(buf, off, nCells);
  off += 8 * nCells;
  const closes = new Float64Array(buf, off, nCells);
  off += 8 * nCells;
  const volumes = new Float64Array(buf, off, nCells);
  off += 8 * nCells;
  const fundings = new Float64Array(buf, off, nCells);
  off += 8 * nCells;

  for (let sIdx = 0; sIdx < nSyms; sIdx += 1) {
    const bars = validSeries[sIdx].bars;
    const base = sIdx * nBars;
    let bi = 0;
    let lastClose = 0.0;
    let listed = false;
    for (let t = 0; t < nBars; t += 1) {
      const targetTs = tsList[t];
      while (bi < bars.length && toBigIntNs(bars[bi].close_ts_ns) < targetTs) {
        lastClose = Number(bars[bi].close || lastClose);
        listed = lastClose > 0;
        bi += 1;
      }
      if (bi < bars.length && toBigIntNs(bars[bi].close_ts_ns) === targetTs) {
        const b = bars[bi];
        const o = Number(b.open);
        const h = Number(b.high);
        const l = Number(b.low);
        const c = Number(b.close);
        opens[base + t] = o;
        highs[base + t] = h;
        lows[base + t] = l;
        closes[base + t] = c;
        volumes[base + t] = Number(b.volume || 0);
        fundings[base + t] = Number(b.funding_rate_bps || 0);
        lastClose = c;
        listed = c > 0;
        bi += 1;
      } else if (listed) {
        // Causal forward-fill after listing
        opens[base + t] = lastClose;
        highs[base + t] = lastClose;
        lows[base + t] = lastClose;
        closes[base + t] = lastClose;
        volumes[base + t] = 0.0;
        fundings[base + t] = 0.0;
      }
      // Pre-listing stays 0.0
    }
  }

  if (nExt > 0) {
    const extArr = new Float64Array(buf, off, nExt * nBars);
    extArr.fill(Number.NaN);
    for (let k = 0; k < nExt; k += 1) {
      const e = extList[k];
      const eTs = e.timestamps || [];
      const eVal = e.values || [];
      const base = k * nBars;
      let ei = 0;
      let lastVal = Number.NaN;
      for (let t = 0; t < nBars; t += 1) {
        const targetTs = tsList[t];
        while (ei < eTs.length && toBigIntNs(eTs[ei]) <= targetTs) {
          const v = Number(eVal[ei]);
          if (Number.isFinite(v)) lastVal = v;
          ei += 1;
        }
        extArr[base + t] = lastVal;
      }
    }
  }

  return bytes;
}

export function parseJsonlLossless(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => parseJsonLossless(line));
}

function makeRelativeRoots() {
  return [".", "../..", "../../examples"];
}

function shouldSkipHttpProbe() {
  if (typeof window === "undefined") return false;
  const modeOverride = new URLSearchParams(window.location.search).get("mode");
  if (modeOverride === "wasm") return true;
  if (window.location.hostname && window.location.hostname.endsWith("github.io")) return true;
  if (window.location.protocol === "file:") return true;
  return false;
}

async function fetchFirstOk(candidates, timeoutMs = 3000) {
  let lastErr = null;
  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, { cache: "no-store" }, timeoutMs);
      if (res.ok) return { url, text: await res.text() };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Could not fetch any of: ${candidates.join(", ")}`);
}

export class VagusEngineClient {
  constructor(opts = {}) {
    this.apiBase = (opts.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
    this.wsUrl = opts.wsUrl || DEFAULT_WS_URL;
    this.wasmUrl = opts.wasmUrl || "./vagus.wasm";
    this.wasmBytes = opts.wasmBytes || null;
    this.skipHttp = typeof opts.skipHttp === "boolean" ? opts.skipHttp : shouldSkipHttpProbe();
    this.mode = "inspector"; // "http_ws" | "wasm" | "inspector"
    this.modeDetail = "Probing backends…";
    this.ws = null;
    this.wsConnected = false;
    this.wasmInstance = null;
    this.wasmExports = null;
    this.wasmVersion = "";
    this.onEvent = typeof opts.onEvent === "function" ? opts.onEvent : () => {};
    this._decoder = new TextDecoder();
    this._encoder = new TextEncoder();
    this._vgbnCache = new WeakMap();
    this._datasetCache = new Map();
  }

  getOrEncodeVgbn(seriesList) {
    if (!seriesList || !Array.isArray(seriesList)) return null;
    let cached = this._vgbnCache.get(seriesList);
    if (!cached) {
      cached = encodeMarketVgbn(seriesList);
      this._vgbnCache.set(seriesList, cached);
    }
    return cached;
  }

  supportsBinaryRun() {
    return this.mode === "wasm" && typeof this.wasmExports?.vagus_run_bin === "function";
  }

  /**
   * Parse uploaded OHLCV CSV text directly inside pure-Blood `vagus.wasm` (`pkg/csv`).
   */
  parseCsvWasm(csvText) {
    if (this.mode !== "wasm" || typeof this.wasmExports?.vagus_parse_csv_json !== "function") {
      return {
        source: this.mode,
        series: null,
        error: "CSV parsing requires vagus.wasm with `vagus_parse_csv_json` export.",
      };
    }
    const out = this._invokeWasmJson("vagus_parse_csv_json", String(csvText));
    if (out.error) {
      return { source: "wasm", series: null, error: out.error };
    }
    if (out.result && out.result.ok === false) {
      return { source: "wasm", series: null, error: out.result.error || "Invalid CSV" };
    }
    const arr = Array.isArray(out.result) ? out.result : out.result?.series || [];
    if (!arr.length) {
      return { source: "wasm", series: null, error: "CSV contained no valid OHLCV bars." };
    }
    return { source: "wasm", series: arr };
  }

  async connect() {
    // 1. Probe `vagus serve` HTTP API (/api/presets) unless on static host (e.g. github.io)
    if (!this.skipHttp && !this.wasmBytes) {
      try {
        const res = await fetchWithTimeout(`${this.apiBase}/api/presets`, { cache: "no-store" }, 1200);
        if (res.ok) {
          const contentType = res.headers.get("content-type") || "";
          if (contentType.includes("json")) {
            const payload = parseJsonLossless(await res.text());
            this.mode = "http_ws";
            this.modeDetail = `Connected to vagus serve (${this.apiBase})`;
            this._openWebSocket();
            return {
              mode: this.mode,
              detail: this.modeDetail,
              presetsPayload: payload,
            };
          }
        }
      } catch {
        // Fall through to Wasm probe
      }
    }

    // 2. Probe direct freestanding `./vagus.wasm` (or injected wasmBytes for Node/tests)
    try {
      let bytes = this.wasmBytes;
      if (!bytes) {
        const wasmRes = await fetchWithTimeout(this.wasmUrl, { cache: "no-store" }, 5000);
        if (wasmRes.ok) {
          bytes = await wasmRes.arrayBuffer();
        }
      }
      if (bytes) {
        const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const isWasm =
          buf.byteLength >= 4 &&
          buf[0] === 0x00 &&
          buf[1] === 0x61 &&
          buf[2] === 0x73 &&
          buf[3] === 0x6d;
        if (isWasm) {
          const { instance } = await WebAssembly.instantiate(buf, {
            env: {
              // No host I/O caps — pure sandboxed module
            },
          });
          this.wasmInstance = instance;
          this.wasmExports = instance.exports;
          this.mode = "wasm";
          this.wasmVersion = this._readWasmVersion();
          const exportNames = Object.keys(instance.exports).filter((k) => k !== "memory");
          this.modeDetail = `Wasm32 · ${this.wasmVersion || "v0.6.0"} (${exportNames.length} exports)`;
          return {
            mode: this.mode,
            detail: this.modeDetail,
            version: this.wasmVersion,
            wasmExports: exportNames,
          };
        }
      }
    } catch {
      // Fall through to honest disconnected inspector mode
    }

    // 3. Disconnected honest data inspector mode
    this.mode = "inspector";
    this.modeDetail = "No Blood backend connected — inspecting real examples/data/ fixtures";
    return {
      mode: this.mode,
      detail: this.modeDetail,
    };
  }

  _openWebSocket() {
    if (typeof WebSocket === "undefined") return;
    try {
      const ws = new WebSocket(this.wsUrl);
      ws.addEventListener("open", () => {
        this.wsConnected = true;
        this.onEvent({ type: "ws_status", connected: true, url: this.wsUrl });
      });
      ws.addEventListener("message", (evt) => {
        try {
          const msg = parseJsonLossless(String(evt.data));
          this.onEvent({ type: "ws_message", payload: msg });
        } catch {
          this.onEvent({ type: "ws_raw", payload: String(evt.data) });
        }
      });
      ws.addEventListener("close", () => {
        this.wsConnected = false;
        this.onEvent({ type: "ws_status", connected: false, url: this.wsUrl });
      });
      ws.addEventListener("error", () => {
        this.wsConnected = false;
      });
      this.ws = ws;
    } catch {
      this.wsConnected = false;
    }
  }

  sendWsCommand(payload) {
    if (this.ws && this.wsConnected && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(stringifyBigIntFields(payload));
      return true;
    }
    return false;
  }

  /**
   * Load canonical preset JSON specs (from `vagus serve` or local files).
   */
  async loadPresets(cachedPayload = null) {
    if (cachedPayload && Array.isArray(cachedPayload)) {
      return cachedPayload;
    }
    if (cachedPayload && Array.isArray(cachedPayload.presets)) {
      return cachedPayload.presets;
    }
    if (this.mode === "http_ws") {
      try {
        const res = await fetchWithTimeout(`${this.apiBase}/api/presets`, {}, 3000);
        if (res.ok) {
          const data = parseJsonLossless(await res.text());
          return Array.isArray(data) ? data : data.presets || [];
        }
      } catch {
        // Fallback to local static files
      }
    }
    let files = [
      "crypto_binary_trend_rotation.json",
      "crypto_market_neutral_ls.json",
      "crypto_vol_target_trend.json",
      "crypto_risk_scaled_ast.json",
      "crypto_custom_expr_rank_ast.json",
      "tradfi_dual_momentum.json",
      "tradfi_all_weather_risk_parity.json",
      "tradfi_macro_regime_barbell.json",
      "tradfi_hrp_htf_optimizer.json",
      "crypto_unfiltered_chase_fail.json",
      "crypto_naive_rsi_fail.json",
    ];
    let manifestMeta = new Map();
    try {
      const mCandidates = makeRelativeRoots().map((r) => `${r}/presets/manifest.json`);
      const { text: mText } = await fetchFirstOk(mCandidates, 2000);
      const manifest = parseJsonLossless(mText);
      if (Array.isArray(manifest?.presets) && manifest.presets.length) {
        files = manifest.presets.map((item) => item.file).filter(Boolean);
        for (const item of manifest.presets) {
          if (item?.id) manifestMeta.set(item.id, item);
        }
      }
    } catch {
      // Fallback to hardcoded ordered list
    }
    const presets = [];
    for (const file of files) {
      const candidates = makeRelativeRoots().map((r) => `${r}/presets/${file}`);
      const { text } = await fetchFirstOk(candidates);
      const parsed = parseJsonLossless(text);
      const meta = manifestMeta.get(parsed.id);
      if (meta) parsed._meta = meta;
      presets.push(parsed);
    }
    return presets;
  }

  /**
   * Load anonymized sample dataset fixtures from `examples/data/`.
   * Supports any real dataset (`rates_credit_real`, `equities_sectors_real`,
   * `cta_macro_real`, `tradfi_etfs_real`, `crypto_spot_real`, etc.) with
   * per-dataset caching.
   */
  async loadDataset(datasetName) {
    const cleanName = String(datasetName || "crypto_spot_real").replace(/\.jsonl$/i, "");
    if (this._datasetCache.has(cleanName)) {
      return this._datasetCache.get(cleanName);
    }
    const file = `${cleanName}.jsonl`;
    const candidates = makeRelativeRoots().map((r) => `${r}/data/${file}`);
    const { text, url } = await fetchFirstOk(candidates);
    const loaded = { name: cleanName, sourceUrl: url, series: parseJsonlLossless(text) };
    this._datasetCache.set(cleanName, loaded);
    return loaded;
  }

  async loadAccountSnapshot() {
    const candidates = makeRelativeRoots().map((r) => `${r}/data/account_sample.json`);
    const { text, url } = await fetchFirstOk(candidates);
    return { sourceUrl: url, account: parseJsonLossless(text) };
  }

  async loadVenueRules() {
    const candidates = makeRelativeRoots().map((r) => `${r}/data/venue_rules.json`);
    const { text, url } = await fetchFirstOk(candidates);
    return { sourceUrl: url, venues: parseJsonLossless(text) };
  }

  /**
   * Call POST /api/run on `vagus serve` or invoke Wasm export if available.
   * Returns `{ source: "http_ws" | "wasm" | "unavailable", result, error? }`.
   */
  async runStrategy({ strategy, dataset, vgbnBytes, account, mcpt, kill_switch }) {
    const bodyObj = { strategy, dataset, account, mcpt };
    if (typeof kill_switch === "boolean") bodyObj.kill_switch = kill_switch;

    if (this.mode === "http_ws") {
      try {
        const res = await fetchWithTimeout(
          `${this.apiBase}/api/run`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: stringifyBigIntFields(bodyObj),
          },
          30_000
        );
        const text = await res.text();
        if (!res.ok) {
          return { source: "http_ws", fastPath: "http", result: null, error: `HTTP ${res.status}: ${text}` };
        }
        return { source: "http_ws", fastPath: "http", result: parseJsonLossless(text) };
      } catch (err) {
        return { source: "http_ws", fastPath: "http", result: null, error: String(err) };
      }
    }

    if (this.mode === "wasm") {
      if (this.supportsBinaryRun() && (vgbnBytes || Array.isArray(dataset))) {
        const binBuf = vgbnBytes || this.getOrEncodeVgbn(dataset);
        const reqObj = { strategy };
        if (account) reqObj.account = account;
        if (mcpt) reqObj.mcpt = mcpt;
        if (typeof kill_switch === "boolean") reqObj.kill_switch = kill_switch;
        const out = this._invokeWasmBinJson("vagus_run_bin", reqObj, binBuf);
        if (out.result && out.result.ok !== false && !out.result.error) {
          return { source: "wasm", fastPath: "vgbn", result: out.result };
        }
        // If vagus_run_bin returned a structured error, surface it cleanly
        if (out.result?.error) {
          return { source: "wasm", fastPath: "vgbn", result: out.result, error: out.result.error };
        }
        return { source: "wasm", fastPath: "vgbn", result: null, error: out.error };
      }
      const out = this._invokeWasmJson("vagus_run_json", bodyObj);
      return { ...out, fastPath: "json" };
    }

    return {
      source: "unavailable",
      fastPath: "none",
      result: null,
      error: "No Blood engine connected. Start `vagus serve` or place `vagus.wasm` beside index.html.",
    };
  }

  async _callEndpoint(httpPath, wasmFn, payload, timeoutMs = 30_000) {
    if (this.mode === "http_ws") {
      try {
        const res = await fetchWithTimeout(
          `${this.apiBase}${httpPath}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: stringifyBigIntFields(payload),
          },
          timeoutMs
        );
        const text = await res.text();
        if (!res.ok) return { source: "http_ws", data: null, error: `HTTP ${res.status}: ${text}` };
        return { source: "http_ws", data: parseJsonLossless(text) };
      } catch (err) {
        return { source: "http_ws", data: null, error: String(err) };
      }
    }
    if (this.mode === "wasm") {
      const out = this._invokeWasmJson(wasmFn, payload);
      return { source: out.source, data: out.result, error: out.error };
    }
    return { source: "unavailable", data: null, error: "Disconnected from Blood engine." };
  }

  /**
   * Call POST /api/plan on `vagus serve` or invoke `vagus_plan_json` on Wasm.
   */
  async planRebalance({ strategy, account, dataset, prices, target_weights, venues, kill_switch }) {
    const bodyObj = { strategy, account };
    if (dataset) bodyObj.dataset = dataset;
    if (prices) bodyObj.prices = prices;
    if (target_weights) bodyObj.target_weights = target_weights;
    if (venues) bodyObj.venues = venues;
    if (typeof kill_switch === "boolean") bodyObj.kill_switch = kill_switch;
    const out = await this._callEndpoint("/api/plan", "vagus_plan_json", bodyObj, 10_000);
    return { source: out.source, plan: out.data, error: out.error };
  }

  runMcptCurves(payload) {
    return this._callEndpoint("/api/mcpt_curves", "vagus_mcpt_curves_json", payload, 60_000);
  }

  runSplitEval(payload) {
    return this._callEndpoint("/api/split_eval", "vagus_split_eval_json", payload, 30_000);
  }

  runAnalytics(payload) {
    return this._callEndpoint("/api/analytics", "vagus_analytics_json", payload, 15_000);
  }

  runLobReplay(payload) {
    return this._callEndpoint("/api/lob_replay", "vagus_lob_replay_json", payload, 15_000);
  }

  runAudit(payload) {
    return this._callEndpoint("/api/audit", "vagus_audit_json", payload, 60_000);
  }

  runCscvPbo(payload) {
    return this._callEndpoint("/api/cscv_pbo", "vagus_cscv_pbo_json", payload, 30_000);
  }

  runSweep(payload) {
    return this._callEndpoint("/api/sweep", "vagus_sweep_json", payload, 60_000);
  }

  evalExpr(payload) {
    return this._callEndpoint("/api/eval_expr", "vagus_eval_expr_json", payload, 15_000);
  }

  runWfo(payload) {
    return this._callEndpoint("/api/wfo", "vagus_wfo_json", payload, 60_000);
  }

  evalWeights(payload) {
    return this._callEndpoint("/api/eval_weights", "vagus_eval_weights_json", payload, 30_000);
  }

  runSignals(payload) {
    return this._callEndpoint("/api/run_signals", "vagus_run_signals_json", payload, 20_000);
  }

  permuteBars(payload) {
    return this._callEndpoint("/api/permute_bars", "vagus_permute_bars_json", payload, 20_000);
  }

  priceOption(payload) {
    return this._callEndpoint("/api/options", "vagus_options_json", payload, 10_000);
  }

  optimizeWeights(payload) {
    return this._callEndpoint("/api/optimize", "vagus_optimize_weights_json", payload, 15_000);
  }

  runPortfolioSignals(payload) {
    return this._callEndpoint("/api/run_portfolio_signals", "vagus_run_portfolio_signals_json", payload, 30_000);
  }

  /**
   * Fetch structured mathematical scene data (48x32 Black-Scholes mesh,
   * 120x64 MCPT density + paths, or 144x72 L2 depth + volume profile) directly
   * from freestanding `vagus.wasm` via `vagus_scene_data_json`.
   */
  getSceneData(reqObj) {
    if (this.mode !== "wasm" || !this.wasmExports?.vagus_scene_data_json) {
      return null;
    }
    const out = this._invokeWasmJson("vagus_scene_data_json", reqObj);
    return out?.result?.ok ? out.result : null;
  }

  /**
   * Render a quantitative RGBA field directly inside freestanding `vagus.wasm`
   * via `vagus_render_field_rgba(req, rgba_out)`.
   * Reuses a scratch Wasm allocation + JS copy buffer to avoid GC churn at 60 FPS.
   */
  renderFieldRgba(reqObj, width = 320, height = 180) {
    const exp = this.wasmExports;
    if (this.mode !== "wasm" || !exp || typeof exp.vagus_render_field_rgba !== "function") {
      return null;
    }
    const alloc = exp.blood_alloc || exp.malloc;
    const free = exp.blood_free || exp.free;
    const mem = exp.memory;
    if (typeof alloc !== "function" || !mem) return null;

    const w = Math.max(64, Math.min(480, Math.round(Number(width) || 320)));
    const h = Math.max(64, Math.min(280, Math.round(Number(height) || 180)));
    const needed = w * h * 4;
    const isBloodAlloc = typeof exp.blood_alloc === "function";
    const allocBuf = (size) => (isBloodAlloc ? alloc(size, 16) >>> 0 : alloc(size) >>> 0);

    const reqBytes = this._encoder.encode(JSON.stringify({ ...reqObj, width: w, height: h }));
    const reqCap = Math.max(1, reqBytes.length);
    const reqPtr = allocBuf(reqCap);
    if (!reqPtr) return null;

    if (!this._rgbaBufPtr || this._rgbaBufCap < needed) {
      if (this._rgbaBufPtr && typeof free === "function") {
        try { free(this._rgbaBufPtr, this._rgbaBufCap); } catch { /* ignore */ }
      }
      this._rgbaBufPtr = allocBuf(needed);
      this._rgbaBufCap = this._rgbaBufPtr ? needed : 0;
    }
    if (!this._rgbaBufPtr) {
      if (typeof free === "function") {
        try { free(reqPtr, reqCap); } catch { /* ignore */ }
      }
      return null;
    }

    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      new Uint8Array(mem.buffer, reqPtr, reqBytes.length).set(reqBytes);
      const written = Number(exp.vagus_render_field_rgba(reqPtr, reqBytes.length, this._rgbaBufPtr, needed));
      if (written !== needed) return null;
      if (!this._rgbaCopy || this._rgbaCopy.length !== needed) {
        this._rgbaCopy = new Uint8ClampedArray(needed);
      }
      this._rgbaCopy.set(new Uint8Array(mem.buffer, this._rgbaBufPtr, needed));
      const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
      return { pixels: this._rgbaCopy, width: w, height: h, ms: t1 - t0 };
    } catch {
      return null;
    } finally {
      if (typeof free === "function") {
        try { free(reqPtr, reqCap); } catch { /* ignore */ }
      }
    }
  }

  async runTearsheetMd(payload) {
    if (this.mode === "http_ws") {
      try {
        const res = await fetchWithTimeout(
          `${this.apiBase}/api/tearsheet_md`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: stringifyBigIntFields(payload),
          },
          20_000
        );
        const text = await res.text();
        if (!res.ok) return { source: "http_ws", text: null, error: `HTTP ${res.status}: ${text}` };
        return { source: "http_ws", text };
      } catch (err) {
        return { source: "http_ws", text: null, error: String(err) };
      }
    }
    if (this.mode === "wasm") {
      return this._invokeWasmText("vagus_tearsheet_md_json", payload);
    }
    return { source: "unavailable", text: null, error: "Disconnected from Blood engine." };
  }

  _readWasmVersion() {
    const exp = this.wasmExports;
    if (!exp || typeof exp.vagus_version !== "function" || !exp.memory) return "";
    const alloc = exp.blood_alloc || exp.malloc;
    const free = exp.blood_free || exp.free;
    if (typeof alloc !== "function") return "";
    const cap = 64;
    const ptr = (typeof exp.blood_alloc === "function" ? alloc(cap, 16) : alloc(cap)) >>> 0;
    if (!ptr) return "";
    try {
      const n = Number(exp.vagus_version(ptr, cap));
      if (n <= 0 || n > cap) return "";
      return this._decoder.decode(new Uint8Array(exp.memory.buffer, ptr, n));
    } catch {
      return "";
    } finally {
      if (typeof free === "function") {
        try { free(ptr, cap); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Validate a StrategySpec JSON payload directly on Wasm (or locally).
   */
  validateStrategyWasm(strategy) {
    if (this.mode !== "wasm") return null;
    return this._invokeWasmJson("vagus_validate_json", strategy);
  }

  /**
   * Render the 4-panel dark-mode Dashboard SVG directly via `vagus serve`
   * (`/api/dashboard.svg`) or in-browser via `vagus_dashboard_svg_json`.
   */
  async fetchDashboardSvg(presetId, opts = {}) {
    if (this.mode === "http_ws") {
      try {
        const ks = opts.kill_switch ? "&kill_switch=1" : "";
        const qs = encodeURIComponent(presetId || "crypto_binary_trend_rotation");
        const res = await fetchWithTimeout(`${this.apiBase}/api/dashboard.svg?preset=${qs}${ks}`, {}, 10_000);
        if (!res.ok) return null;
        return await res.text();
      } catch {
        return null;
      }
    }
    if (this.mode === "wasm" && opts.strategy && opts.dataset) {
      const payload = {
        strategy: opts.strategy,
        dataset: opts.dataset,
      };
      if (opts.account) payload.account = opts.account;
      if (opts.mcpt) payload.mcpt = opts.mcpt;
      if (typeof opts.kill_switch === "boolean") payload.kill_switch = opts.kill_switch;
      const out = this._invokeWasmText("vagus_dashboard_svg_json", payload);
      return out.text || null;
    }
    return null;
  }

  /**
   * Generic UTF-8 JSON-in / raw-text-out Wasm ABI helper following Blood v0.0.28
   * `--emit cdylib --target wasm32-unknown` caller-owned buffer conventions:
   *   `needed = vagus_*(inPtr, inLen, outPtr, outCap)` (u32 pointers via `>>> 0`,
   *   u64 return values via `BigInt` -> `Number`).
   */
  _invokeWasmText(fnName, payload) {
    const exp = this.wasmExports;
    if (!exp || typeof exp[fnName] !== "function") {
      return {
        source: "wasm",
        text: null,
        error: `vagus.wasm loaded, but export \`${fnName}\` is not present. Available: ${
          exp ? Object.keys(exp).filter((k) => k !== "memory").join(", ") : "none"
        }`,
      };
    }
    const alloc = exp.blood_alloc || exp.vagus_alloc || exp.malloc;
    const free = exp.blood_free || exp.vagus_free || exp.free;
    const mem = exp.memory;
    if (typeof alloc !== "function" || !mem) {
      return {
        source: "wasm",
        text: null,
        error: "vagus.wasm missing memory or blood_alloc export.",
      };
    }
    const isBloodAlloc = typeof exp.blood_alloc === "function";
    const allocBuf = (size) => (isBloodAlloc ? alloc(size, 16) >>> 0 : alloc(size) >>> 0);
    const bodyStr = typeof payload === "string" ? payload : stringifyBigIntFields(payload);
    const encoded = this._encoder.encode(bodyStr);
    const inCap = Math.max(1, encoded.length);
    const inPtr = allocBuf(inCap);
    let outCap = fnName === "vagus_run_json" ? 1_048_576 : 131_072;
    let outPtr = 0;
    try {
      new Uint8Array(mem.buffer, inPtr, encoded.length).set(encoded);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        outPtr = allocBuf(outCap);
        if (!outPtr) {
          return { source: "wasm", text: null, error: "Wasm output allocation failed." };
        }
        const needed = Number(exp[fnName](inPtr, encoded.length, outPtr, outCap));
        if (needed <= outCap) {
          const outBytes = new Uint8Array(mem.buffer, outPtr, needed);
          const outText = this._decoder.decode(outBytes);
          return { source: "wasm", text: outText };
        }
        if (typeof free === "function") free(outPtr, outCap);
        outPtr = 0;
        outCap = needed + 64;
      }
      return { source: "wasm", text: null, error: `${fnName} output exceeded buffer retries.` };
    } catch (err) {
      return { source: "wasm", text: null, error: `Wasm call failed: ${String(err)}` };
    } finally {
      if (typeof free === "function") {
        try {
          if (outPtr) free(outPtr, outCap);
          free(inPtr, inCap);
        } catch {
          // Ignore optional arity mismatch on free
        }
      }
    }
  }

  _invokeWasmBinJson(fnName, reqObj, binBytes) {
    const exp = this.wasmExports;
    if (!exp || typeof exp[fnName] !== "function") {
      return { source: "wasm", result: null, error: `Export \`${fnName}\` not present.` };
    }
    const alloc = exp.blood_alloc || exp.malloc;
    const free = exp.blood_free || exp.free;
    const mem = exp.memory;
    if (typeof alloc !== "function" || !mem) {
      return { source: "wasm", result: null, error: "vagus.wasm missing memory or blood_alloc export." };
    }
    const isBloodAlloc = typeof exp.blood_alloc === "function";
    const allocBuf = (size) => (isBloodAlloc ? alloc(size, 16) >>> 0 : alloc(size) >>> 0);
    const reqBytes = this._encoder.encode(stringifyBigIntFields(reqObj));
    const binView = binBytes instanceof Uint8Array ? binBytes : new Uint8Array(binBytes);
    const reqCap = Math.max(1, reqBytes.length);
    const binCap = Math.max(1, binView.length);
    const reqPtr = allocBuf(reqCap);
    const binPtr = allocBuf(binCap);
    let outCap = 1_048_576;
    let outPtr = 0;
    try {
      new Uint8Array(mem.buffer, reqPtr, reqBytes.length).set(reqBytes);
      new Uint8Array(mem.buffer, binPtr, binView.length).set(binView);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        outPtr = allocBuf(outCap);
        if (!outPtr) {
          return { source: "wasm", result: null, error: "Wasm output allocation failed." };
        }
        const needed = Number(exp[fnName](reqPtr, reqBytes.length, binPtr, binView.length, outPtr, outCap));
        if (needed <= outCap) {
          const outText = this._decoder.decode(new Uint8Array(mem.buffer, outPtr, needed));
          return { source: "wasm", result: parseJsonLossless(outText) };
        }
        if (typeof free === "function") free(outPtr, outCap);
        outPtr = 0;
        outCap = needed + 64;
      }
      return { source: "wasm", result: null, error: `${fnName} output exceeded buffer retries.` };
    } catch (err) {
      return { source: "wasm", result: null, error: `Wasm binary call failed: ${String(err)}` };
    } finally {
      if (typeof free === "function") {
        try {
          if (outPtr) free(outPtr, outCap);
          free(binPtr, binCap);
          free(reqPtr, reqCap);
        } catch {
          // Ignore optional arity mismatch on free
        }
      }
    }
  }

  _invokeWasmJson(fnName, payload) {
    const out = this._invokeWasmText(fnName, payload);
    if (!out.text) {
      return { source: out.source, result: null, error: out.error };
    }
    try {
      return { source: out.source, result: parseJsonLossless(out.text) };
    } catch (err) {
      return { source: out.source, result: null, error: `Invalid JSON from ${fnName}: ${String(err)}` };
    }
  }
}
