/**
 * @vagus/ui — Zero-dependency Web Components for Vagus quantitative analytics.
 * Safe to import in Node.js (registration only runs when customElements exists).
 */

import { VagusCompareChart } from "./vagus-compare-chart.js";
import { VagusSplitExplorer } from "./vagus-split-explorer.js";
import { VagusMonthlyHeatmap } from "./vagus-monthly-heatmap.js";
import { VagusLobLadder } from "./vagus-lob-ladder.js";

export * from "./tokens.js";
export { VagusCompareChart, VagusSplitExplorer, VagusMonthlyHeatmap, VagusLobLadder };

export function registerVagusUI() {
  if (typeof customElements === "undefined") return false;
  const defs = [
    ["vagus-compare-chart", VagusCompareChart],
    ["vagus-split-explorer", VagusSplitExplorer],
    ["vagus-monthly-heatmap", VagusMonthlyHeatmap],
    ["vagus-lob-ladder", VagusLobLadder],
  ];
  for (const [tag, ctor] of defs) {
    if (!customElements.get(tag)) customElements.define(tag, ctor);
  }
  return true;
}

registerVagusUI();
