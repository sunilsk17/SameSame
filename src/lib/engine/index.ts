export * from "./types";
export { runMatch, explainLink, ENGINE_VERSION, DEFAULT_MATCH_THRESHOLD, DEFAULT_REVIEW_THRESHOLD, type LinkExplanation } from "./match";
export { profileTable, suggestPairs, normalizeHeader } from "./profile";
export { PRESETS, PRESET_ORDER, type PresetDef } from "./presets";
export { autoConfig } from "./config";
export { addDerivedColumns, findSplitAmounts, derivedName } from "./derive";
export {
  parseAmount,
  parseDate,
  normalizeKey,
  normalizeText,
  cellToString,
  formatAmount,
  toCents,
  dayToIso,
} from "./normalize";
export { textSimilarity, levenshtein, ratio } from "./similarity";

import { cellToString } from "./normalize";
import type { MatchConfig, Table } from "./types";

/**
 * SHA-256 over both tables and the configuration, computed locally. Two runs with the
 * same fingerprint saw exactly the same input, which makes exported results auditable.
 */
export async function fingerprint(a: Table, b: Table, config: MatchConfig): Promise<string> {
  const parts: string[] = [JSON.stringify(config)];
  for (const t of [a, b]) {
    parts.push(t.columns.join("\u001f"));
    for (const row of t.rows) parts.push(row.map(cellToString).join("\u001f"));
  }
  const data = new TextEncoder().encode(parts.join("\u001e"));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
