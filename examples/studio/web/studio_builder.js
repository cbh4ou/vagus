/**
 * Visual Strategy Tree Builder & StrategySpec v1.0 validator for Vagus Studio.
 */

const REQUIRED_STRATEGY_KEYS = [
  "schema_version",
  "id",
  "name",
  "timeframe",
  "annualization_bars",
  "initial_equity",
  "quote_currency",
  "rebalance_every_bars",
  "fill_timing",
  "slippage_bps",
  "sleeves",
  "risk",
  "venues",
];

const REQUIRED_RISK_KEYS = [
  "max_gross_leverage",
  "max_net_leverage",
  "max_symbol_weight_frac",
  "max_sleeve_weight_frac",
  "target_annual_vol_frac",
  "vol_lookback_bars",
  "max_drawdown_halt_frac",
  "drawdown_throttle_start_frac",
  "drawdown_throttle_min_scale",
  "max_turnover_frac_per_bar",
  "min_trade_notional",
];

const VB_EDITABLE_KEYS = [
  "gate_sma_len",
  "macro_ma_len",
  "lookback_bars",
  "entry_len",
  "top_k",
  "rank_buffer_mult",
  "hysteresis_frac",
  "rsi_len",
  "oversold",
  "fast_len",
  "slow_len",
];

const SLEEVE_KINDS = [
  "breakout_donchian",
  "trend_ema",
  "mean_rev_rsi",
  "vol_carry",
  "buy_and_hold",
];

export function validateStrategySpec(obj) {
  const errors = [];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return ["Root must be a JSON object."];
  }
  for (const k of REQUIRED_STRATEGY_KEYS) {
    if (!(k in obj)) errors.push(`Missing required field: ${k}`);
  }
  if (obj.schema_version !== "1.0") {
    errors.push(`schema_version must be "1.0" (got ${JSON.stringify(obj.schema_version)})`);
  }
  if (!Array.isArray(obj.sleeves) || obj.sleeves.length === 0) {
    errors.push("sleeves must be a non-empty array.");
  }
  if (!obj.risk || typeof obj.risk !== "object") {
    errors.push("risk must be an object.");
  } else {
    for (const k of REQUIRED_RISK_KEYS) {
      if (typeof obj.risk[k] !== "number" || !Number.isFinite(obj.risk[k])) {
        errors.push(`risk.${k} must be a finite number.`);
      }
    }
  }
  if (!Array.isArray(obj.venues)) {
    errors.push("venues must be an array.");
  }
  return errors;
}

export function renderVisualBuilder(state, el) {
  const s = state.strategy;
  if (!s || !el["vb-sleeves"]) return;
  el["vb-rebal"].value = String(s.rebalance_every_bars ?? 1);
  el["vb-slip"].value = String(s.slippage_bps ?? 0);

  const frag = document.createDocumentFragment();
  if (s.root && s.root !== "null" && (typeof s.root === "object" || String(s.root).trim().length > 2)) {
    const notice = document.createElement("div");
    notice.className = "vb-ast-banner mono";
    notice.textContent = "AST root override active — edit in JSON tab";
    frag.appendChild(notice);
  }
  (s.sleeves || []).forEach((sl, idx) => {
    const card = document.createElement("div");
    card.className = `vb-sleeve${sl.enabled === false ? " disabled" : ""}`;
    const symsStr = (sl.symbols || []).join(", ");
    const shownParams = (Array.isArray(sl.params) ? sl.params : []).filter((p) =>
      VB_EDITABLE_KEYS.includes(p.key)
    );
    const paramsHtml = shownParams
      .map(
        (p, pi) => `<label class="vb-field">
          <span>${p.key}</span>
          <input type="number" step="any" class="mono" data-sidx="${idx}" data-pkey="${p.key}" data-pidx="${pi}" value="${p.value}" />
        </label>`
      )
      .join("");
    card.innerHTML = `
      <div class="vb-sleeve-top">
        <label><input type="checkbox" data-vb-enable="${idx}" ${sl.enabled === false ? "" : "checked"} /><span>${sl.name || sl.id}</span></label>
        <select data-vb-kind="${idx}" style="font-size:10.5px;padding:2px 5px">
          ${SLEEVE_KINDS.map((k) => `<option value="${k}" ${sl.kind === k ? "selected" : ""}>${k}</option>`).join("")}
        </select>
      </div>
      <div class="vb-params">
        <label class="vb-field">
          <span>weight_frac</span>
          <input type="number" min="0" max="2" step="0.05" class="mono" data-vb-weight="${idx}" value="${sl.weight_frac ?? 1}" />
        </label>
        <label class="vb-field">
          <span>symbols</span>
          <input type="text" class="mono" data-vb-syms="${idx}" value="${symsStr}" />
        </label>
        ${paramsHtml}
      </div>
    `;
    frag.appendChild(card);
  });
  el["vb-sleeves"].innerHTML = "";
  el["vb-sleeves"].appendChild(frag);
}

export function readVisualBuilderIntoStrategy(state, el) {
  const s = state.strategy;
  if (!s) return;
  s.rebalance_every_bars = Math.max(1, Math.round(Number(el["vb-rebal"].value) || 1));
  s.slippage_bps = Math.max(0, Number(el["vb-slip"].value) || 0);

  el["vb-sleeves"].querySelectorAll("[data-vb-enable]").forEach((inp) => {
    const i = Number(inp.dataset.vbEnable);
    if (s.sleeves[i]) s.sleeves[i].enabled = Boolean(inp.checked);
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-kind]").forEach((sel) => {
    const i = Number(sel.dataset.vbKind);
    if (s.sleeves[i]) s.sleeves[i].kind = sel.value;
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-weight]").forEach((inp) => {
    const i = Number(inp.dataset.vbWeight);
    if (s.sleeves[i]) s.sleeves[i].weight_frac = Math.max(0, Number(inp.value) || 0);
  });
  el["vb-sleeves"].querySelectorAll("[data-vb-syms]").forEach((inp) => {
    const i = Number(inp.dataset.vbSyms);
    if (s.sleeves[i]) {
      const syms = inp.value
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (syms.length) s.sleeves[i].symbols = syms;
    }
  });
  el["vb-sleeves"].querySelectorAll("[data-pkey]").forEach((inp) => {
    const i = Number(inp.dataset.sidx);
    const key = inp.dataset.pkey;
    const val = Number(inp.value);
    if (!Number.isFinite(val) || !s.sleeves[i]) return;
    const kv = (s.sleeves[i].params || []).find((p) => p.key === key);
    if (kv) kv.value = val;
  });
  el["strategy-editor"].value = JSON.stringify(s, null, 2);
}

export function setBuilderTab(state, el, tab) {
  state.builderTab = tab === "json" ? "json" : "visual";
  const isVis = state.builderTab === "visual";
  el["btn-tab-visual"].classList.toggle("active", isVis);
  el["btn-tab-json"].classList.toggle("active", !isVis);
  el["visual-builder"].hidden = !isVis;
  el["json-builder"].hidden = isVis;
  if (isVis) renderVisualBuilder(state, el);
}
