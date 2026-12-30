/**
 * <vagus-split-explorer> — Zero-dependency Web Component.
 * Interactive IS/OOS, Rolling, Expanding, and Purged+Embargo CV explorer.
 * Emits `vagus-split-run` with `{ splitter, param1, param2, param3 }`.
 */

import { BASE_CSS, BaseElement, escapeHtml, fmtNum, fmtPct } from "./tokens.js";

const SPLITTER_META = {
  is_oos: [
    { key: "p1", label: "Train bars", def: (n) => Math.max(20, Math.round(n * 0.7)) },
  ],
  rolling: [
    { key: "p1", label: "Train bars", def: (n) => Math.max(20, Math.round(n * 0.3)) },
    { key: "p2", label: "Test bars", def: (n) => Math.max(10, Math.round(n * 0.12)) },
    { key: "p3", label: "Step bars", def: (n) => Math.max(10, Math.round(n * 0.12)) },
  ],
  expanding: [
    { key: "p1", label: "Min train", def: (n) => Math.max(20, Math.round(n * 0.25)) },
    { key: "p2", label: "Test bars", def: (n) => Math.max(10, Math.round(n * 0.12)) },
    { key: "p3", label: "Step bars", def: (n) => Math.max(10, Math.round(n * 0.12)) },
  ],
  purged_embargo: [
    { key: "p1", label: "Folds (K)", def: () => 5 },
    { key: "p2", label: "Purge bars", def: () => 10 },
    { key: "p3", label: "Embargo bars", def: () => 10 },
  ],
};

export class VagusSplitExplorer extends BaseElement {
  constructor() {
    super();
    this._totalBars = 1000;
    this._data = null;
    this._splitter = "rolling";
    this._params = { p1: 300, p2: 120, p3: 120 };
    if (typeof this.attachShadow === "function") {
      this.attachShadow({ mode: "open" });
      this._renderShell();
    }
  }

  get totalBars() {
    return this._totalBars;
  }

  set totalBars(n) {
    const num = Math.max(20, Number(n) || 1000);
    this._totalBars = num;
    this._applyDefaults();
    this._renderParamInputs();
  }

  get data() {
    return this._data;
  }

  set data(res) {
    this._data = res || null;
    if (res?.splitter && SPLITTER_META[res.splitter] && this._splitter !== res.splitter) {
      this._splitter = res.splitter;
      const sel = this.shadowRoot?.getElementById("sp-type");
      if (sel) sel.value = res.splitter;
      this._applyDefaults();
      this._renderParamInputs();
    }
    this._renderResult();
  }

  _applyDefaults() {
    const meta = SPLITTER_META[this._splitter] || SPLITTER_META.rolling;
    this._params = { p1: 0, p2: 0, p3: 0 };
    for (const m of meta) {
      this._params[m.key] = m.def(this._totalBars);
    }
  }

  _renderShell() {
    this.shadowRoot.innerHTML = `
      <style>
        ${BASE_CSS}
        .controls {
          display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px;
          margin-bottom: 10px;
        }
        .field { display: flex; flex-direction: column; gap: 3px; }
        .field label { font-size: 10.5px; color: var(--vagus-muted); }
        select, input[type="number"] {
          background: var(--vagus-sunken); color: var(--vagus-text);
          border: 1px solid var(--vagus-border-strong); border-radius: 5px;
          padding: 4px 7px; font-size: 11.5px; font-family: var(--vagus-mono);
        }
        input[type="number"] { width: 88px; }
        .param-row { display: flex; flex-wrap: wrap; gap: 8px; }
        .viz-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px; margin-top: 10px; }
        .svg-box {
          background: var(--vagus-sunken); border: 1px solid var(--vagus-border);
          border-radius: 6px; padding: 8px;
        }
        .svg-title { font-size: 10.5px; color: var(--vagus-muted); margin-bottom: 5px; }
        svg { width: 100%; height: auto; display: block; }
        .table-wrap { margin-top: 10px; max-height: 220px; overflow: auto; border: 1px solid var(--vagus-border); border-radius: 6px; }
        @media (max-width: 820px) { .viz-grid { grid-template-columns: 1fr; } }
      </style>
      <div class="controls">
        <div class="field">
          <label for="sp-type">CV Splitter</label>
          <select id="sp-type">
            <option value="is_oos">IS / OOS Split</option>
            <option value="rolling" selected>Rolling Walk-Forward</option>
            <option value="expanding">Expanding Window</option>
            <option value="purged_embargo">Purged + Embargo K-Fold</option>
          </select>
        </div>
        <div class="param-row" id="param-row"></div>
        <button type="button" class="btn btn-primary" id="btn-run">Run Split Eval</button>
      </div>
      <div id="result-area"><div class="empty">Configure a split scheme and click <strong>Run Split Eval</strong> to inspect train vs. out-of-sample folds.</div></div>
    `;

    const sel = this.shadowRoot.getElementById("sp-type");
    sel.addEventListener("change", () => {
      this._splitter = sel.value;
      this._applyDefaults();
      this._renderParamInputs();
    });
    this.shadowRoot.getElementById("btn-run").addEventListener("click", () => {
      const p1 = Number(this._params.p1 || 0);
      const p2 = Number(this._params.p2 || 0);
      const p3 = Number(this._params.p3 || 0);
      const named =
        this._splitter === "is_oos"
          ? { train_bars: p1 }
          : this._splitter === "rolling"
            ? { train_bars: p1, test_bars: p2, step_bars: p3 }
            : this._splitter === "expanding"
              ? { min_train_bars: p1, test_bars: p2, step_bars: p3 }
              : { folds: p1, purge_bars: p2, embargo_bars: p3 };
      this.dispatchEvent(
        new CustomEvent("vagus-split-run", {
          detail: {
            splitter: this._splitter,
            ...named,
            // Legacy positional aliases retained for backward compatibility.
            param1: p1,
            param2: p2,
            param3: p3,
          },
          bubbles: true,
          composed: true,
        })
      );
    });
    this._renderParamInputs();
  }

  _renderParamInputs() {
    if (!this.shadowRoot) return;
    const row = this.shadowRoot.getElementById("param-row");
    const meta = SPLITTER_META[this._splitter] || SPLITTER_META.rolling;
    row.innerHTML = meta
      .map(
        (m) => `<div class="field">
          <label>${escapeHtml(m.label)}</label>
          <input type="number" min="0" step="1" data-pkey="${m.key}" value="${this._params[m.key] ?? 0}" />
        </div>`
      )
      .join("");
    row.querySelectorAll("[data-pkey]").forEach((inp) => {
      inp.addEventListener("input", () => {
        this._params[inp.dataset.pkey] = Math.max(0, Math.floor(Number(inp.value) || 0));
      });
    });
  }

  _renderTimelineSvg(folds) {
    if (!folds.length) return "";
    let maxBar = 1;
    for (const f of folds) {
      maxBar = Math.max(maxBar, Number(f.test_end || 0));
      for (const sp of f.train_spans || []) maxBar = Math.max(maxBar, Number(sp.end || 0));
    }
    const rowH = 16;
    const gap = 5;
    const w = 420;
    const padL = 34;
    const plotW = w - padL - 10;
    const h = Math.max(40, folds.length * (rowH + gap) + 14);
    const bars = folds
      .map((f, idx) => {
        const y = 6 + idx * (rowH + gap);
        const trRects = (f.train_spans || [])
          .map((sp) => {
            const x = padL + (sp.start / maxBar) * plotW;
            const rw = Math.max(2, ((sp.end - sp.start) / maxBar) * plotW);
            return `<rect x="${x.toFixed(1)}" y="${y}" width="${rw.toFixed(1)}" height="${rowH - 2}" rx="2" fill="rgba(91,155,213,0.65)" />`;
          })
          .join("");
        const tx = padL + (f.test_start / maxBar) * plotW;
        const tw = Math.max(2, ((f.test_end - f.test_start) / maxBar) * plotW);
        const teRect = `<rect x="${tx.toFixed(1)}" y="${y}" width="${tw.toFixed(1)}" height="${rowH - 2}" rx="2" fill="rgba(46,196,182,0.88)" />`;
        return `<text x="2" y="${y + 11}" fill="#7f97a6" font-size="9" font-family="ui-monospace,monospace">F${f.fold_index}</text>${trRects}${teRect}`;
      })
      .join("");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Cross-validation fold timeline">${bars}</svg>`;
  }

  _renderOosCurveSvg(eq) {
    if (!Array.isArray(eq) || eq.length < 2) return `<div class="muted" style="padding:18px;text-align:center">No OOS bars</div>`;
    const w = 360;
    const h = 110;
    const pad = 8;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of eq) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(1e-6, hi - lo);
    const pts = eq
      .map((v, i) => {
        const x = pad + (i / (eq.length - 1)) * (w - pad * 2);
        const y = h - pad - ((v - lo) / span) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
    const stroke = eq[eq.length - 1] >= eq[0] ? "#2ec4b6" : "#e85d5d";
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Stitched out-of-sample equity curve">
      <polyline fill="none" stroke="${stroke}" stroke-width="1.8" points="${pts}" />
    </svg>`;
  }

  _renderResult() {
    if (!this.shadowRoot) return;
    const area = this.shadowRoot.getElementById("result-area");
    const r = this._data;
    if (!r || !Array.isArray(r.folds)) {
      area.innerHTML = `<div class="empty">No split evaluation data.</div>`;
      return;
    }
    const retCls = (r.stitched_oos_return_frac || 0) >= 0 ? "pos" : "neg";
    const rows = r.folds
      .map((f) => {
        const trLabel = (f.train_spans || []).map((s) => `${s.start}–${s.end}`).join(", ");
        const cls = (f.test_return_frac || 0) >= 0 ? "pos" : "neg";
        return `<tr>
          <td class="mono">#${f.fold_index}</td>
          <td class="mono muted">${escapeHtml(trLabel)}</td>
          <td class="mono">${f.test_start}–${f.test_end}</td>
          <td class="num mono">${fmtNum(f.train_sharpe, 2)}</td>
          <td class="num mono">${fmtNum(f.test_sharpe, 2)}</td>
          <td class="num mono ${cls}">${fmtPct(f.test_return_frac, 2, true)}</td>
          <td class="num mono neg">-${fmtPct(Math.abs(f.test_max_dd_frac || 0), 2)}</td>
        </tr>`;
      })
      .join("");

    area.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Mean Train SR</div><div class="kpi-val mono">${fmtNum(r.mean_train_sharpe, 2)}</div></div>
        <div class="kpi"><div class="kpi-label">Mean OOS SR</div><div class="kpi-val mono">${fmtNum(r.mean_test_sharpe, 2)}</div></div>
        <div class="kpi"><div class="kpi-label">Stitched OOS SR</div><div class="kpi-val mono">${fmtNum(r.stitched_oos_sharpe, 2)}</div></div>
        <div class="kpi"><div class="kpi-label">Positive Folds</div><div class="kpi-val mono">${fmtPct(r.positive_test_fold_frac, 1)}</div></div>
        <div class="kpi"><div class="kpi-label">Stitched OOS Ret</div><div class="kpi-val mono ${retCls}">${fmtPct(r.stitched_oos_return_frac, 2, true)}</div></div>
        <div class="kpi"><div class="kpi-label">Stitched Max DD</div><div class="kpi-val mono neg">-${fmtPct(Math.abs(r.stitched_oos_max_dd_frac || 0), 2)}</div></div>
      </div>
      <div class="viz-grid">
        <div class="svg-box">
          <div class="svg-title">Fold Timeline (blue = Train, teal = Out-of-Sample, gap = Purge/Embargo)</div>
          ${this._renderTimelineSvg(r.folds)}
        </div>
        <div class="svg-box">
          <div class="svg-title">Stitched Out-of-Sample Equity (${(r.stitched_oos_equity || []).length} bars)</div>
          ${this._renderOosCurveSvg(r.stitched_oos_equity || [])}
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Fold</th>
              <th>Train Spans</th>
              <th>OOS Span</th>
              <th class="num">Train SR</th>
              <th class="num">OOS SR</th>
              <th class="num">OOS Ret</th>
              <th class="num">OOS MaxDD</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }
}
