/**
 * <vagus-compare-chart> — Zero-dependency Web Component.
 * Dual-pane Canvas 2D chart comparing N strategies + N custom benchmarks
 * with optional MCPT percentile fan bands (p05/p25/p50/p75/p95) and
 * translucent spaghetti simulation paths.
 */

import {
  BASE_CSS,
  BaseElement,
  SERIES_PALETTE,
  computeDrawdown,
  escapeHtml,
  fmtNum,
  fmtPct,
  fmtUsd,
  nsToIsoDate,
} from "./tokens.js";

const PAD = { l: 68, r: 22, t: 16, b: 22, gap: 18 };

export class VagusCompareChart extends BaseElement {
  constructor() {
    super();
    this._data = null;
    this._scale = "linear"; // "linear" | "log"
    this._unit = "usd"; // "usd" | "pct"
    this._showFan = true;
    this._showSpaghetti = true;
    this._hidden = new Set();
    this._hoverIdx = null;
    this._resizeObs = null;

    if (typeof this.attachShadow === "function") {
      this.attachShadow({ mode: "open" });
      this._renderShell();
    }
  }

  connectedCallback() {
    if (typeof ResizeObserver !== "undefined" && !this._resizeObs) {
      this._resizeObs = new ResizeObserver(() => this._draw());
      this._resizeObs.observe(this);
    }
    this._draw();
  }

  disconnectedCallback() {
    if (this._resizeObs) {
      this._resizeObs.disconnect();
      this._resizeObs = null;
    }
  }

  get data() {
    return this._data;
  }

  set data(val) {
    this._data = val || null;
    if (val?.scale) this._scale = val.scale;
    if (val?.unit) this._unit = val.unit;
    if (typeof val?.showMcptFan === "boolean") this._showFan = val.showMcptFan;
    if (typeof val?.showMcptSpaghetti === "boolean") this._showSpaghetti = val.showMcptSpaghetti;
    this._syncToolbar();
    this._renderLegendAndTable();
    this._draw();
  }

  _renderShell() {
    this.shadowRoot.innerHTML = `
      <style>
        ${BASE_CSS}
        .toolbar {
          display: flex; align-items: center; justify-content: space-between;
          flex-wrap: wrap; gap: 8px; margin-bottom: 8px;
        }
        .toolbar-right { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .canvas-wrap {
          position: relative; width: 100%; height: 340px;
          background: var(--vagus-sunken); border: 1px solid var(--vagus-border);
          border-radius: 6px; overflow: hidden;
        }
        canvas { display: block; width: 100%; height: 100%; cursor: crosshair; }
        .tooltip {
          position: absolute; top: 10px; left: 10px; pointer-events: none;
          min-width: 190px; max-width: 280px; padding: 7px 9px;
          background: rgba(9, 15, 20, 0.94); border: 1px solid var(--vagus-border-strong);
          border-radius: 6px; font-size: 10.5px; line-height: 1.45;
          box-shadow: 0 10px 24px rgba(0, 0, 0, 0.42);
        }
        .tooltip[hidden] { display: none; }
        .tt-row { display: flex; justify-content: space-between; gap: 10px; }
        .legend { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .chip {
          display: inline-flex; align-items: center; gap: 6px;
          background: var(--vagus-sunken); border: 1px solid var(--vagus-border);
          border-radius: 999px; padding: 3px 9px; font-size: 11px;
          color: var(--vagus-secondary); cursor: pointer;
        }
        .chip:hover { border-color: var(--vagus-border-strong); color: var(--vagus-text); }
        .chip.off { opacity: 0.4; text-decoration: line-through; }
        .swatch { width: 10px; height: 3px; border-radius: 2px; display: inline-block; }
        .swatch.dashed { background: repeating-linear-gradient(90deg, currentColor 0 4px, transparent 4px 6px); height: 2px; }
        .table-wrap { margin-top: 10px; overflow-x: auto; border: 1px solid var(--vagus-border); border-radius: 6px; }
      </style>
      <div class="toolbar">
        <div class="seg-group">
          <button type="button" class="seg-btn active" data-scale="linear">Linear</button>
          <button type="button" class="seg-btn" data-scale="log">Log</button>
        </div>
        <div class="toolbar-right">
          <div class="seg-group">
            <button type="button" class="seg-btn active" data-unit="usd">$</button>
            <button type="button" class="seg-btn" data-unit="pct">% Return</button>
          </div>
          <button type="button" class="btn" id="btn-fan" hidden>Fan p05–p95</button>
          <button type="button" class="btn" id="btn-spaghetti" hidden>Sim Paths</button>
        </div>
      </div>
      <div class="canvas-wrap">
        <canvas id="cv"></canvas>
        <div class="tooltip mono" id="tt" hidden></div>
      </div>
      <div class="legend" id="legend"></div>
      <div class="table-wrap" id="metrics-wrap" hidden>
        <table class="data-table">
          <thead>
            <tr>
              <th>Series</th>
              <th>Type</th>
              <th class="num">Return</th>
              <th class="num">Sharpe</th>
              <th class="num">Max DD</th>
              <th class="num">Final Equity</th>
            </tr>
          </thead>
          <tbody id="metrics-body"></tbody>
        </table>
      </div>
    `;

    const sr = this.shadowRoot;
    sr.querySelectorAll("[data-scale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._scale = btn.dataset.scale;
        this._syncToolbar();
        this._draw();
      });
    });
    sr.querySelectorAll("[data-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._unit = btn.dataset.unit;
        this._syncToolbar();
        this._draw();
      });
    });
    sr.getElementById("btn-fan").addEventListener("click", () => {
      this._showFan = !this._showFan;
      this._syncToolbar();
      this._draw();
    });
    sr.getElementById("btn-spaghetti").addEventListener("click", () => {
      this._showSpaghetti = !this._showSpaghetti;
      this._syncToolbar();
      this._draw();
    });

    const cv = sr.getElementById("cv");
    cv.addEventListener("mousemove", (e) => {
      const n = this._seriesLength();
      if (n < 2) return;
      const rect = cv.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = Math.max(1, rect.width - PAD.l - PAD.r);
      const frac = Math.max(0, Math.min(1, (x - PAD.l) / plotW));
      this._hoverIdx = Math.round(frac * (n - 1));
      this._draw();
    });
    cv.addEventListener("mouseleave", () => {
      this._hoverIdx = null;
      sr.getElementById("tt").hidden = true;
      this._draw();
    });
  }

  _allSeries() {
    const d = this._data;
    if (!d) return [];
    const out = [];
    let ci = 0;
    for (const s of d.strategies || []) {
      if (!Array.isArray(s.curve) || !s.curve.length) continue;
      out.push({
        id: `s:${s.id}`,
        name: s.name || s.id,
        kind: "Strategy",
        color: s.color || SERIES_PALETTE[ci % SERIES_PALETTE.length],
        dashed: false,
        curve: s.curve,
        metrics: s.metrics || null,
      });
      ci += 1;
    }
    for (const b of d.benchmarks || []) {
      if (!Array.isArray(b.curve) || !b.curve.length) continue;
      out.push({
        id: `b:${b.id}`,
        name: b.name || b.id,
        kind: "Benchmark",
        color: b.color || SERIES_PALETTE[(ci + 3) % SERIES_PALETTE.length],
        dashed: b.dashed !== false,
        curve: b.curve,
        metrics: b.metrics || null,
      });
      ci += 1;
    }
    return out;
  }

  _seriesLength() {
    const all = this._allSeries();
    let maxLen = this._data?.timestamps?.length || 0;
    for (const s of all) maxLen = Math.max(maxLen, s.curve.length);
    if (this._data?.mcptBands?.p50?.length) {
      maxLen = Math.max(maxLen, this._data.mcptBands.p50.length);
    }
    return maxLen;
  }

  _syncToolbar() {
    if (!this.shadowRoot) return;
    const sr = this.shadowRoot;
    sr.querySelectorAll("[data-scale]").forEach((b) => b.classList.toggle("active", b.dataset.scale === this._scale));
    sr.querySelectorAll("[data-unit]").forEach((b) => b.classList.toggle("active", b.dataset.unit === this._unit));
    const hasBands = Boolean(this._data?.mcptBands?.p50?.length);
    const fanBtn = sr.getElementById("btn-fan");
    const spagBtn = sr.getElementById("btn-spaghetti");
    fanBtn.hidden = !hasBands;
    spagBtn.hidden = !hasBands || !(this._data?.mcptBands?.sample_curves?.length);
    fanBtn.classList.toggle("btn-primary", this._showFan);
    spagBtn.classList.toggle("btn-primary", this._showSpaghetti);
  }

  _renderLegendAndTable() {
    if (!this.shadowRoot) return;
    const sr = this.shadowRoot;
    const all = this._allSeries();
    const leg = sr.getElementById("legend");
    const chips = all.map((s) => {
      const off = this._hidden.has(s.id) ? "off" : "";
      const dash = s.dashed ? "dashed" : "";
      const swStyle = s.dashed ? `color:${s.color}` : `background:${s.color}`;
      return `<button type="button" class="chip ${off}" data-sid="${escapeHtml(s.id)}">
        <span class="swatch ${dash}" style="${swStyle}"></span>${escapeHtml(s.name)}
      </button>`;
    });
    if (this._data?.mcptBands?.p50?.length) {
      const nPaths = this._data.mcptBands.sample_curves?.length || 0;
      chips.push(
        `<span class="chip" style="cursor:default"><span class="swatch" style="background:rgba(148,163,184,0.5)"></span>MCPT Fan (p05–p95${nPaths ? `, ${nPaths} paths` : ""})</span>`
      );
    }
    leg.innerHTML = chips.join("");
    leg.querySelectorAll("[data-sid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.sid;
        if (this._hidden.has(id)) this._hidden.delete(id);
        else this._hidden.add(id);
        this._renderLegendAndTable();
        this._draw();
      });
    });

    const wrap = sr.getElementById("metrics-wrap");
    const body = sr.getElementById("metrics-body");
    if (!all.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    body.innerHTML = all
      .map((s) => {
        const start = Number(s.curve[0] || 1);
        const end = Number(s.curve[s.curve.length - 1] || start);
        const ret = s.metrics?.total_return_frac ?? (start > 0 ? end / start - 1 : 0);
        const ddArr = computeDrawdown(s.curve);
        let minDd = 0;
        for (const d of ddArr) if (d < minDd) minDd = d;
        const mdd = s.metrics?.max_drawdown_frac ?? Math.abs(minDd);
        const srVal = s.metrics?.sharpe;
        const cls = ret >= 0 ? "pos" : "neg";
        return `<tr>
          <td><span class="swatch" style="background:${s.color};margin-right:6px;vertical-align:middle"></span>${escapeHtml(s.name)}</td>
          <td class="muted">${s.kind}</td>
          <td class="num mono ${cls}">${fmtPct(ret, 2, true)}</td>
          <td class="num mono">${srVal !== undefined && srVal !== null ? fmtNum(srVal, 2) : "—"}</td>
          <td class="num mono neg">-${fmtPct(Math.abs(mdd), 2)}</td>
          <td class="num mono">${fmtUsd(end, 0)}</td>
        </tr>`;
      })
      .join("");
  }

  _valTransform(v, base) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    if (this._unit === "pct") {
      return base > 0 ? (n / base - 1) * 100 : 0;
    }
    return n;
  }

  _yProject(v, yMin, yMax, top, h) {
    if (this._scale === "log" && this._unit === "usd") {
      const lv = Math.log(Math.max(1e-6, v));
      const lMin = Math.log(Math.max(1e-6, yMin));
      const lMax = Math.log(Math.max(1e-6, yMax));
      const span = Math.max(1e-9, lMax - lMin);
      return top + h - ((lv - lMin) / span) * h;
    }
    const span = Math.max(1e-9, yMax - yMin);
    return top + h - ((v - yMin) / span) * h;
  }

  _draw() {
    if (!this.shadowRoot) return;
    const cv = this.shadowRoot.getElementById("cv");
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr;
      cv.height = h * dpr;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const visible = this._allSeries().filter((s) => !this._hidden.has(s.id));
    const bands = this._data?.mcptBands?.p50?.length ? this._data.mcptBands : null;
    const n = this._seriesLength();

    if (n < 2 || (!visible.length && !bands)) {
      ctx.fillStyle = "#7f97a6";
      ctx.font = "12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Select strategies or benchmarks to compare.", w / 2, h / 2);
      return;
    }

    const plotW = Math.max(10, w - PAD.l - PAD.r);
    const availH = Math.max(40, h - PAD.t - PAD.b - PAD.gap);
    const eqH = Math.floor(availH * 0.72);
    const ddTop = PAD.t + eqH + PAD.gap;
    const ddH = availH - eqH;

    const xAt = (i) => PAD.l + (i / Math.max(1, n - 1)) * plotW;

    let yMin = Infinity;
    let yMax = -Infinity;
    const pushRange = (arr) => {
      const base = Number(arr[0] || 1);
      for (let i = 0; i < arr.length; i += 1) {
        const yv = this._valTransform(arr[i], base);
        if (yv < yMin) yMin = yv;
        if (yv > yMax) yMax = yv;
      }
    };
    for (const s of visible) pushRange(s.curve);
    if (bands && this._showFan) {
      pushRange(bands.p05);
      pushRange(bands.p95);
    }
    if (bands && this._showSpaghetti && Array.isArray(bands.sample_curves)) {
      for (const sc of bands.sample_curves) pushRange(sc);
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      yMin = 0;
      yMax = 100;
    }
    if (yMax - yMin < 1e-6) {
      yMin -= 1;
      yMax += 1;
    } else if (this._scale !== "log" || this._unit === "pct") {
      const padY = (yMax - yMin) * 0.06;
      yMin -= padY;
      yMax += padY;
    }

    let ddMin = -0.05;
    const ddSeries = visible.map((s) => {
      const dd = computeDrawdown(s.curve);
      for (const v of dd) if (v < ddMin) ddMin = v;
      return { s, dd };
    });
    ddMin = Math.max(-1.0, ddMin * 1.12);

    // Gridlines
    ctx.strokeStyle = "rgba(30, 48, 59, 0.7)";
    ctx.lineWidth = 1;
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillStyle = "#7f97a6";
    ctx.textAlign = "right";
    for (let g = 0; g <= 4; g += 1) {
      const frac = g / 4;
      const val =
        this._scale === "log" && this._unit === "usd"
          ? Math.exp(Math.log(Math.max(1e-6, yMin)) + frac * (Math.log(Math.max(1e-6, yMax)) - Math.log(Math.max(1e-6, yMin))))
          : yMin + frac * (yMax - yMin);
      const y = this._yProject(val, yMin, yMax, PAD.t, eqH);
      ctx.beginPath();
      ctx.moveTo(PAD.l, y);
      ctx.lineTo(PAD.l + plotW, y);
      ctx.stroke();
      ctx.fillText(this._unit === "pct" ? `${val.toFixed(0)}%` : fmtUsd(val, 0), PAD.l - 6, y + 3);
    }

    // MCPT fan ribbons & spaghetti paths
    if (bands) {
      const base = Number(bands.observed_curve?.[0] || bands.p50[0] || 1);
      if (this._showFan) {
        const fillBand = (loArr, hiArr, color) => {
          ctx.beginPath();
          for (let i = 0; i < loArr.length; i += 1) {
            const x = xAt(i);
            const y = this._yProject(this._valTransform(hiArr[i], base), yMin, yMax, PAD.t, eqH);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          for (let i = loArr.length - 1; i >= 0; i -= 1) {
            const x = xAt(i);
            const y = this._yProject(this._valTransform(loArr[i], base), yMin, yMax, PAD.t, eqH);
            ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        };
        fillBand(bands.p05, bands.p95, "rgba(148, 163, 184, 0.11)");
        fillBand(bands.p25, bands.p75, "rgba(148, 163, 184, 0.18)");
      }
      if (this._showSpaghetti && Array.isArray(bands.sample_curves)) {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 0.8;
        for (const sc of bands.sample_curves) {
          ctx.beginPath();
          for (let i = 0; i < sc.length; i += 1) {
            const x = xAt(i);
            const y = this._yProject(this._valTransform(sc[i], base), yMin, yMax, PAD.t, eqH);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      if (this._showFan) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = "rgba(203, 213, 225, 0.72)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let i = 0; i < bands.p50.length; i += 1) {
          const x = xAt(i);
          const y = this._yProject(this._valTransform(bands.p50[i], base), yMin, yMax, PAD.t, eqH);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Strategy & Benchmark lines
    for (const s of visible) {
      const base = Number(s.curve[0] || 1);
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.kind === "Strategy" ? 1.9 : 1.3;
      if (s.dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < s.curve.length; i += 1) {
        const x = xAt(i);
        const y = this._yProject(this._valTransform(s.curve[i], base), yMin, yMax, PAD.t, eqH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Drawdown pane
    ctx.strokeStyle = "rgba(30, 48, 59, 0.75)";
    ctx.beginPath();
    ctx.moveTo(PAD.l, ddTop);
    ctx.lineTo(PAD.l + plotW, ddTop);
    ctx.moveTo(PAD.l, ddTop + ddH);
    ctx.lineTo(PAD.l + plotW, ddTop + ddH);
    ctx.stroke();
    ctx.fillStyle = "#7f97a6";
    ctx.textAlign = "right";
    ctx.fillText("0%", PAD.l - 6, ddTop + 4);
    ctx.fillText(`${(ddMin * 100).toFixed(0)}%`, PAD.l - 6, ddTop + ddH + 2);

    for (const { s, dd } of ddSeries) {
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = s.kind === "Strategy" ? 0.9 : 0.55;
      ctx.lineWidth = s.kind === "Strategy" ? 1.25 : 1.0;
      if (s.dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i < dd.length; i += 1) {
        const x = xAt(i);
        const y = ddTop + (dd[i] / ddMin) * ddH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Date axis labels
    const tsList = this._data?.timestamps || bands?.timestamps || [];
    ctx.textAlign = "left";
    ctx.fillStyle = "#7f97a6";
    ctx.fillText(nsToIsoDate(tsList[0]), PAD.l, h - 6);
    ctx.textAlign = "center";
    ctx.fillText(nsToIsoDate(tsList[Math.floor((n - 1) / 2)]), PAD.l + plotW / 2, h - 6);
    ctx.textAlign = "right";
    ctx.fillText(nsToIsoDate(tsList[n - 1]), PAD.l + plotW, h - 6);

    // Hover crosshair & tooltip
    const tt = this.shadowRoot.getElementById("tt");
    if (this._hoverIdx !== null && this._hoverIdx >= 0 && this._hoverIdx < n) {
      const hx = xAt(this._hoverIdx);
      ctx.save();
      ctx.strokeStyle = "rgba(230, 240, 245, 0.35)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, PAD.t);
      ctx.lineTo(hx, ddTop + ddH);
      ctx.stroke();
      ctx.restore();

      const rows = [`<div style="font-weight:600;margin-bottom:4px;border-bottom:1px solid #1e303b;padding-bottom:3px">${nsToIsoDate(tsList[this._hoverIdx])}</div>`];
      for (const s of visible) {
        const idx = Math.min(this._hoverIdx, s.curve.length - 1);
        const base = Number(s.curve[0] || 1);
        const v = Number(s.curve[idx]);
        const valStr = this._unit === "pct" ? `${this._valTransform(v, base).toFixed(1)}%` : fmtUsd(v, 0);
        rows.push(`<div class="tt-row"><span style="color:${s.color}">${escapeHtml(s.name)}</span><span>${valStr}</span></div>`);
      }
      if (bands && this._hoverIdx < bands.p50.length) {
        const base = Number(bands.observed_curve?.[0] || bands.p50[0] || 1);
        const p50 = bands.p50[this._hoverIdx];
        const p50Str = this._unit === "pct" ? `${this._valTransform(p50, base).toFixed(1)}%` : fmtUsd(p50, 0);
        rows.push(`<div class="tt-row muted"><span>MCPT p50</span><span>${p50Str}</span></div>`);
      }
      tt.innerHTML = rows.join("");
      tt.hidden = false;
      const rightSide = hx < w * 0.55;
      tt.style.left = rightSide ? `${Math.min(w - 220, hx + 14)}px` : `${Math.max(8, hx - 216)}px`;
    } else {
      tt.hidden = true;
    }
  }
}
