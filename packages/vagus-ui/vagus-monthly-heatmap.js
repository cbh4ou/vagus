/**
 * <vagus-monthly-heatmap> — Zero-dependency Web Component.
 * Displays AnalyticsReport KPIs and Year × Month calendar returns heatmap.
 */

import { BASE_CSS, BaseElement, fmtNum, fmtPct } from "./tokens.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function cellColor(frac) {
  if (!Number.isFinite(frac) || Math.abs(frac) < 1e-6) return "rgba(127, 151, 166, 0.08)";
  const mag = Math.min(1, Math.abs(frac) / 0.16);
  const alpha = 0.14 + mag * 0.56;
  return frac > 0 ? `rgba(46, 196, 182, ${alpha.toFixed(2)})` : `rgba(232, 93, 93, ${alpha.toFixed(2)})`;
}

export class VagusMonthlyHeatmap extends BaseElement {
  constructor() {
    super();
    this._data = null;
    if (typeof this.attachShadow === "function") {
      this.attachShadow({ mode: "open" });
      this._render();
    }
  }

  get data() {
    return this._data;
  }

  set data(report) {
    this._data = report || null;
    this._render();
  }

  _render() {
    if (!this.shadowRoot) return;
    const r = this._data;
    const baseStyle = `
      <style>
        ${BASE_CSS}
        .hm-wrap { margin-top: 10px; overflow-x: auto; border: 1px solid var(--vagus-border); border-radius: 6px; }
        table.hm { width: 100%; border-collapse: collapse; font-size: 11px; }
        table.hm th, table.hm td {
          padding: 5px 6px; text-align: right;
          border: 1px solid rgba(30, 48, 59, 0.55); white-space: nowrap;
        }
        table.hm th { background: var(--vagus-panel); color: var(--vagus-muted); font-weight: 500; text-align: center; }
        table.hm td.yr { text-align: left; font-weight: 600; background: var(--vagus-panel); color: var(--vagus-secondary); }
        table.hm td.eoy { font-weight: 650; }
      </style>
    `;
    if (!r) {
      this.shadowRoot.innerHTML = `${baseStyle}<div class="empty">Run a strategy to compute institutional return analytics and monthly heatmap.</div>`;
      return;
    }

    const kpis = [
      ["Sharpe", fmtNum(r.sharpe, 2)],
      ["Sortino", fmtNum(r.sortino, 2)],
      ["Omega", fmtNum(r.omega, 2)],
      ["Ulcer Idx", fmtPct(r.ulcer_index, 2)],
      ["UPI", fmtNum(r.ulcer_performance_index, 2)],
      ["Tail Ratio", fmtNum(r.tail_ratio, 2)],
      ["Kelly", fmtPct(r.kelly_criterion, 1)],
      ["VaR 95%", fmtPct(r.var_95, 2)],
      ["CVaR 95%", fmtPct(r.cvar_95, 2)],
      ["Recovery", fmtNum(r.recovery_factor, 2)],
    ];
    if (r.has_benchmark) {
      kpis.push(["Alpha", fmtPct(r.alpha, 2, true)]);
      kpis.push(["Beta", fmtNum(r.beta, 2)]);
    }

    const kpiHtml = kpis
      .map(
        ([label, val]) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-val mono">${val}</div></div>`
      )
      .join("");

    const rows = (r.monthly_returns || [])
      .map((row) => {
        const cells = [];
        for (let m = 0; m < 12; m += 1) {
          if (row.has_month?.[m]) {
            const v = Number(row.months[m]);
            cells.push(`<td class="mono" style="background:${cellColor(v)}">${fmtPct(v, 1, true)}</td>`);
          } else {
            cells.push(`<td class="muted" style="text-align:center">—</td>`);
          }
        }
        const eoy = Number(row.eoy || 0);
        return `<tr>
          <td class="yr mono">${row.year}</td>
          ${cells.join("")}
          <td class="eoy mono" style="background:${cellColor(eoy)}">${fmtPct(eoy, 1, true)}</td>
        </tr>`;
      })
      .join("");

    this.shadowRoot.innerHTML = `
      ${baseStyle}
      <div class="kpi-grid">${kpiHtml}</div>
      <div class="hm-wrap">
        <table class="hm">
          <thead>
            <tr><th>Year</th>${MONTHS.map((m) => `<th>${m}</th>`).join("")}<th>EOY</th></tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="14" class="muted" style="text-align:center">No monthly rows</td></tr>`}</tbody>
        </table>
      </div>
    `;
  }
}
