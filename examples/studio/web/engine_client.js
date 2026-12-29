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

export const DEFAULT_API_BASE = resolveDefaultApiBase();
export const DEFAULT_WS_URL = resolveDefaultWsUrl(DEFAULT_API_BASE);

const NS_PER_MS = 1_000_000n;
const TS_FIELDS = new Set([
  "ts_ns",
  "open_ts_ns",
  "close_ts_ns",
  "as_of_ts_ns",
  "start_ts_ns",
  "end_ts_ns",
]);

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
 * Convert a nanosecond timestamp (string | BigInt | number) to "YYYY-MM-DD".
 */
export function nsToIsoDate(ts) {
  if (ts === null || ts === undefined || ts === "") return "—";
  try {
    const ns = typeof ts === "bigint" ? ts : BigInt(String(ts));
    const ms = Number(ns / NS_PER_MS);
    if (!Number.isFinite(ms)) return "—";
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return "—";
  }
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
  return raw.replace(
    /"(ts_ns|open_ts_ns|close_ts_ns|as_of_ts_ns|start_ts_ns|end_ts_ns)"\s*:\s*"(-?\d+)"/g,
    '"$1":$2'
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

function parseJsonlLossless(text) {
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
    this.onEvent = typeof opts.onEvent === "function" ? opts.onEvent : () => {};
    this._decoder = new TextDecoder();
    this._encoder = new TextEncoder();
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
          const exportNames = Object.keys(instance.exports).filter((k) => k !== "memory");
          this.modeDetail = `Blood Wasm · client-side (${exportNames.length} exports)`;
          return {
            mode: this.mode,
            detail: this.modeDetail,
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
   * Load the three canonical preset JSON specs (from `vagus serve` or local files).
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
    const files = [
      "crypto_binary_trend_rotation.json",
      "tradfi_dual_momentum.json",
      "crypto_unfiltered_chase_fail.json",
      "crypto_naive_rsi_fail.json",
    ];
    const presets = [];
    for (const file of files) {
      const candidates = makeRelativeRoots().map((r) => `${r}/presets/${file}`);
      const { text } = await fetchFirstOk(candidates);
      presets.push(parseJsonLossless(text));
    }
    return presets;
  }

  /**
   * Load anonymized sample dataset fixtures from `examples/data/`.
   */
  async loadDataset(datasetName) {
    const file = datasetName === "tradfi_etfs_real" ? "tradfi_etfs_real.jsonl" : "crypto_spot_real.jsonl";
    const candidates = makeRelativeRoots().map((r) => `${r}/data/${file}`);
    const { text, url } = await fetchFirstOk(candidates);
    return { name: datasetName, sourceUrl: url, series: parseJsonlLossless(text) };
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
  async runStrategy({ strategy, dataset, account, mcpt, kill_switch }) {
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
          return { source: "http_ws", result: null, error: `HTTP ${res.status}: ${text}` };
        }
        return { source: "http_ws", result: parseJsonLossless(text) };
      } catch (err) {
        return { source: "http_ws", result: null, error: String(err) };
      }
    }

    if (this.mode === "wasm") {
      return this._invokeWasmJson("vagus_run_json", bodyObj);
    }

    return {
      source: "unavailable",
      result: null,
      error: "No Blood engine connected. Start `vagus serve` or place `vagus.wasm` beside index.html.",
    };
  }

  /**
   * Call POST /api/plan on `vagus serve` or invoke Wasm export if available.
   */
  async planRebalance({ strategy, account, dataset, prices, target_weights, venues, kill_switch }) {
    const bodyObj = { strategy, account };
    if (dataset) bodyObj.dataset = dataset;
    if (prices) bodyObj.prices = prices;
    if (target_weights) bodyObj.target_weights = target_weights;
    if (venues) bodyObj.venues = venues;
    if (typeof kill_switch === "boolean") bodyObj.kill_switch = kill_switch;

    if (this.mode === "http_ws") {
      try {
        const res = await fetchWithTimeout(
          `${this.apiBase}/api/plan`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: stringifyBigIntFields(bodyObj),
          },
          10_000
        );
        const text = await res.text();
        if (!res.ok) {
          return { source: "http_ws", plan: null, error: `HTTP ${res.status}: ${text}` };
        }
        return { source: "http_ws", plan: parseJsonLossless(text) };
      } catch (err) {
        return { source: "http_ws", plan: null, error: String(err) };
      }
    }

    if (this.mode === "wasm") {
      const out = this._invokeWasmJson("vagus_plan_json", bodyObj);
      return { source: out.source, plan: out.result, error: out.error };
    }

    return {
      source: "unavailable",
      plan: null,
      error: "Disconnected from Blood engine.",
    };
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
   * Generic UTF-8 JSON-in / raw-text-out Wasm ABI helper following Blood v0.0.26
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

function readCStringLen(memory, ptr) {
  const view = new Uint8Array(memory.buffer, ptr);
  let i = 0;
  while (i < view.length && view[i] !== 0) i += 1;
  return i;
}
