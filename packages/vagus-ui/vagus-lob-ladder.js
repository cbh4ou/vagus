/**
 * <vagus-lob-ladder> — Zero-dependency Web Component.
 * Displays an L2 order-book depth ladder, microprice/imbalance stats,
 * and maker/taker fill tape from `vagus_lob_replay_json`.
 */

import { BASE_CSS, BaseElement, escapeHtml, fmtNum, fmtRelativeNs, fmtUsd } from "./tokens.js";

export class VagusLobLadder extends BaseElement {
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

  set data(res) {
    this._data = res || null;
    this._render();
  }

  _render() {
    if (!this.shadowRoot) return;
    const style = `
      <style>
        ${BASE_CSS}
        .lob-grid { display: grid; grid-template-columns: 1fr 1.15fr; gap: 10px; margin-top: 10px; }
        .ladder {
          background: var(--vagus-sunken); border: 1px solid var(--vagus-border);
          border-radius: 6px; padding: 8px;
        }
        .level {
          position: relative; display: grid; grid-template-columns: 1fr 1fr;
          padding: 3px 6px; font-size: 11px; margin: 1px 0; border-radius: 3px;
          overflow: hidden;
        }
        .depth-bar { position: absolute; top: 0; bottom: 0; right: 0; opacity: 0.2; pointer-events: none; }
        .ask .depth-bar { background: var(--vagus-neg); }
        .bid .depth-bar { background: var(--vagus-pos); }
        .level span { position: relative; z-index: 1; }
        .level .qty { text-align: right; color: var(--vagus-secondary); }
        .spread-row {
          text-align: center; padding: 4px 0; margin: 4px 0;
          border-top: 1px dashed var(--vagus-border-strong);
          border-bottom: 1px dashed var(--vagus-border-strong);
          font-size: 10.5px; color: var(--vagus-muted);
        }
        .fills-wrap { border: 1px solid var(--vagus-border); border-radius: 6px; max-height: 240px; overflow: auto; }
        .tag { font-size: 10px; padding: 1px 5px; border-radius: 4px; border: 1px solid var(--vagus-border-strong); }
        .tag.maker { color: var(--vagus-pos); border-color: rgba(46,196,182,0.45); }
        .tag.taker { color: var(--vagus-warn); border-color: rgba(240,169,67,0.45); }
        @media (max-width: 820px) { .lob-grid { grid-template-columns: 1fr; } }
      </style>
    `;
    const r = this._data;
    if (!r || !r.final_snapshot) {
      this.shadowRoot.innerHTML = `${style}<div class="empty">Click <strong>Run Sample L2 Replay</strong> to simulate queue priority, latency races, and maker/taker fills in pure Blood Wasm.</div>`;
      return;
    }

    const s = r.final_snapshot;
    const spreadPx = s.best_ask_tick > s.best_bid_tick && s.mid_price > 0
      ? ((s.best_ask_tick - s.best_bid_tick) * (s.mid_price / ((s.best_ask_tick + s.best_bid_tick) / 2)))
      : 0;
    const spreadBps = s.mid_price > 0 ? (spreadPx / s.mid_price) * 10000 : 0;

    const asks = [...(r.top_asks || [])].reverse();
    const bids = r.top_bids || [];
    let maxQty = 1e-9;
    for (const lv of [...asks, ...bids]) maxQty = Math.max(maxQty, Number(lv.qty || 0));

    const askRows = asks
      .map((lv) => {
        const pct = Math.min(100, (Number(lv.qty) / maxQty) * 100);
        return `<div class="level ask mono">
          <div class="depth-bar" style="width:${pct.toFixed(1)}%"></div>
          <span class="neg">${fmtNum(lv.price, 2)}</span>
          <span class="qty">${fmtNum(lv.qty, 3)}</span>
        </div>`;
      })
      .join("");
    const bidRows = bids
      .map((lv) => {
        const pct = Math.min(100, (Number(lv.qty) / maxQty) * 100);
        return `<div class="level bid mono">
          <div class="depth-bar" style="width:${pct.toFixed(1)}%"></div>
          <span class="pos">${fmtNum(lv.price, 2)}</span>
          <span class="qty">${fmtNum(lv.qty, 3)}</span>
        </div>`;
      })
      .join("");

    const fillsArr = r.fills || [];
    const baseTs = fillsArr.length ? fillsArr[0].ts_ns : 0;
    const fillsHtml = fillsArr
      .map((f) => {
        const sideCls = f.side === "Buy" ? "pos" : "neg";
        const role = f.is_maker ? "maker" : "taker";
        const relTime = fmtRelativeNs(f.ts_ns, baseTs);
        return `<tr>
          <td class="mono muted" title="${escapeHtml(f.ts_ns)} ns">${relTime}</td>
          <td class="mono ${sideCls}">${escapeHtml(f.side)}</td>
          <td class="num mono">${fmtNum(f.price, 2)}</td>
          <td class="num mono">${fmtNum(f.qty, 3)}</td>
          <td><span class="tag ${role}">${role}</span></td>
          <td class="num mono">${fmtUsd(f.fee, 4)}</td>
          <td class="num mono">${fmtUsd(f.realized_pnl, 2)}</td>
        </tr>`;
      })
      .join("");

    this.shadowRoot.innerHTML = `
      ${style}
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Symbol</div><div class="kpi-val mono">${escapeHtml(r.symbol)}</div></div>
        <div class="kpi"><div class="kpi-label">Mid / Spread</div><div class="kpi-val mono">${fmtNum(s.mid_price, 2)} <span class="muted" style="font-size:10px">(${s.spread_ticks}t / ${fmtNum(spreadBps, 1)}bp)</span></div></div>
        <div class="kpi"><div class="kpi-label">Microprice</div><div class="kpi-val mono">${fmtNum(s.microprice, 3)}</div></div>
        <div class="kpi"><div class="kpi-label">Imbalance (L1)</div><div class="kpi-val mono">${fmtNum(s.imbalance_top1, 2)}</div></div>
        <div class="kpi"><div class="kpi-label">Position</div><div class="kpi-val mono">${fmtNum(s.position, 3)}</div></div>
        <div class="kpi"><div class="kpi-label">Equity / RPnL</div><div class="kpi-val mono">${fmtUsd(s.equity, 2)} <span class="muted" style="font-size:10px">(${fmtUsd(s.realized_pnl, 2)})</span></div></div>
        <div class="kpi"><div class="kpi-label">Maker / Taker</div><div class="kpi-val mono">${s.maker_fills} / ${s.taker_fills}</div></div>
      </div>
      <div class="lob-grid">
        <div class="ladder">
          ${askRows || `<div class="muted" style="text-align:center;padding:6px">No asks</div>`}
          <div class="spread-row mono">Mid ${fmtNum(s.mid_price, 2)} · Spread ${s.spread_ticks} ticks</div>
          ${bidRows || `<div class="muted" style="text-align:center;padding:6px">No bids</div>`}
        </div>
        <div class="fills-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Time (Δt)</th>
                <th>Side</th>
                <th class="num">Price</th>
                <th class="num">Qty</th>
                <th>Role</th>
                <th class="num">Fee</th>
                <th class="num">RPnL</th>
              </tr>
            </thead>
            <tbody>${fillsHtml || `<tr><td colspan="7" class="muted" style="text-align:center">No fills</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    `;
  }
}
