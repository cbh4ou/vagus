/**
 * @vagus/ui shared design tokens and pure formatting helpers.
 * Zero dependencies; safe to import in both browsers and Node.js.
 */

export const SERIES_PALETTE = [
  "#2ec4b6", // teal
  "#5b9bd5", // steel blue
  "#f0a943", // amber
  "#e85d5d", // coral
  "#a78bfa", // violet
  "#4ade80", // emerald
  "#f472b6", // rose
  "#38bdf8", // sky
  "#fb923c", // orange
  "#94a3b8", // slate
];

export const BASE_CSS = `
  :host {
    --vagus-bg: #070c10;
    --vagus-panel: #0d151b;
    --vagus-sunken: #091015;
    --vagus-border: #1e303b;
    --vagus-border-strong: #2b4453;
    --vagus-text: #e6f0f5;
    --vagus-secondary: #b4c8d4;
    --vagus-muted: #7f97a6;
    --vagus-accent: #2ec4b6;
    --vagus-accent-soft: rgba(46, 196, 182, 0.14);
    --vagus-pos: #2ec4b6;
    --vagus-neg: #e85d5d;
    --vagus-warn: #f0a943;
    --vagus-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --vagus-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: block;
    color: var(--vagus-text);
    font-family: var(--vagus-sans);
    font-size: 12px;
    box-sizing: border-box;
  }
  *, *::before, *::after { box-sizing: border-box; }
  .mono { font-family: var(--vagus-mono); font-variant-numeric: tabular-nums; }
  .pos { color: var(--vagus-pos); }
  .neg { color: var(--vagus-neg); }
  .muted { color: var(--vagus-muted); }
  .seg-group {
    display: inline-flex;
    background: var(--vagus-sunken);
    border: 1px solid var(--vagus-border-strong);
    border-radius: 6px;
    padding: 2px;
    gap: 2px;
  }
  .seg-btn {
    background: transparent;
    border: none;
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 11px;
    font-weight: 500;
    color: var(--vagus-muted);
    cursor: pointer;
  }
  .seg-btn:hover { color: var(--vagus-text); }
  .seg-btn.active { background: var(--vagus-accent-soft); color: var(--vagus-accent); }
  .btn {
    background: var(--vagus-panel);
    color: var(--vagus-text);
    border: 1px solid var(--vagus-border-strong);
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
  }
  .btn:hover { border-color: var(--vagus-accent); color: var(--vagus-accent); }
  .btn-primary {
    background: var(--vagus-accent-soft);
    border-color: rgba(46, 196, 182, 0.55);
    color: var(--vagus-accent);
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
    gap: 8px;
  }
  .kpi {
    background: var(--vagus-sunken);
    border: 1px solid var(--vagus-border);
    border-radius: 6px;
    padding: 6px 9px;
  }
  .kpi-label { font-size: 10.5px; color: var(--vagus-muted); }
  .kpi-val { font-size: 13.5px; font-weight: 600; margin-top: 1px; }
  table.data-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }
  table.data-table th, table.data-table td {
    padding: 5px 7px;
    border-bottom: 1px solid rgba(30, 48, 59, 0.72);
    text-align: left;
    white-space: nowrap;
  }
  table.data-table th {
    font-size: 10.5px;
    font-weight: 500;
    color: var(--vagus-muted);
    background: var(--vagus-panel);
  }
  table.data-table th.num, table.data-table td.num { text-align: right; }
  .empty {
    padding: 18px;
    text-align: center;
    color: var(--vagus-muted);
    font-size: 11.5px;
    background: var(--vagus-sunken);
    border: 1px dashed var(--vagus-border-strong);
    border-radius: 6px;
  }
`;

export const BaseElement = typeof HTMLElement !== "undefined" ? HTMLElement : class {};

export function fmtNum(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

export function fmtPct(frac, digits = 2, signed = false) {
  const n = Number(frac);
  if (!Number.isFinite(n)) return "—";
  const p = n * 100;
  const sign = signed && p > 0 ? "+" : "";
  return `${sign}${p.toFixed(digits)}%`;
}

export function fmtSignedPct(frac, digits = 1) {
  return fmtPct(frac, digits, true);
}

export function toBigIntNs(ts) {
  if (ts === null || ts === undefined || ts === "") return 0n;
  try {
    return typeof ts === "bigint" ? ts : BigInt(String(ts));
  } catch {
    return 0n;
  }
}

export function fmtRelativeNs(tsNs, baseNs = 0n) {
  try {
    const delta = Number(toBigIntNs(tsNs) - toBigIntNs(baseNs));
    if (!Number.isFinite(delta)) return "—";
    const abs = Math.abs(delta);
    const sign = delta < 0 ? "-" : "";
    if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}s`;
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}ms`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}µs`;
    return `${sign}${Math.round(abs)}ns`;
  } catch {
    return "—";
  }
}

export function fmtUsd(v, digits = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (digits === 0 && abs >= 1000) {
    return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
  }
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function nsToIsoDate(ts) {
  if (ts === null || ts === undefined || ts === "") return "—";
  try {
    const ns = typeof ts === "bigint" ? ts : BigInt(String(ts));
    const ms = Number(ns / 1_000_000n);
    if (!Number.isFinite(ms)) return "—";
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return "—";
  }
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function computeDrawdown(curve) {
  const out = new Array(curve.length);
  let peak = 0;
  for (let i = 0; i < curve.length; i += 1) {
    const v = Number(curve[i] ?? 0);
    if (v > peak) peak = v;
    out[i] = peak > 0 ? (v - peak) / peak : 0; // <= 0
  }
  return out;
}
