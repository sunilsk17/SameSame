import { cellToString, keyParts } from "./normalize";
import { PRESETS } from "./presets";
import { profileTable, suggestPairs } from "./profile";
import type { ColumnPair, MatchConfig, PresetId, Side, Table, TableProfile } from "./types";

/** A ready-to-run configuration for a preset, using suggested column pairs. */
export function autoConfig(
  a: Table,
  b: Table,
  presetId: PresetId,
  profiles?: { a: TableProfile; b: TableProfile },
): MatchConfig {
  const preset = PRESETS[presetId];
  const pa = profiles?.a ?? profileTable(a);
  const pb = profiles?.b ?? profileTable(b);
  const pairs = suggestPairs(a, pa, b, pb, presetId);
  return {
    preset: presetId,
    pairs,
    groups: preset.groups ? { ...preset.groups } : null,
    rules: [],
    consolidate: suggestConsolidate(a, b, pairs),
    matchThreshold: preset.matchThreshold,
    reviewThreshold: preset.reviewThreshold,
  };
}

/** Share of non-empty keys that occur more than once, and the number of non-empty keys. */
function duplication(t: Table, column: string): { dup: number; filled: number } {
  const idx = t.columns.indexOf(column);
  if (idx < 0) return { dup: 0, filled: 0 };
  const counts = new Map<string, number>();
  let filled = 0;
  for (const row of t.rows) {
    const v = row[idx] ?? null;
    if (cellToString(v) === "") continue;
    const k = keyParts(v).key;
    filled++;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let dup = 0;
  for (const n of counts.values()) if (n > 1) dup += n;
  return { dup: filled ? dup / filled : 0, filled };
}

/**
 * Line-item reports: when one file repeats an ID on many rows (price, commission and fee lines
 * per order) while the other file has it once, suggest summing those rows before matching.
 * Only for an ID compared whole (not one found in free text) and when amounts are paired.
 */
export function suggestConsolidate(a: Table, b: Table, pairs: ColumnPair[]): { side: Side; column: string } | null {
  if (!pairs.some((p) => p.role === "amount")) return null;
  for (const p of pairs) {
    if (p.role !== "key" || p.bonusOnly) continue;
    const da = duplication(a, p.a), db = duplication(b, p.b);
    if (db.filled >= 4 && db.dup >= 0.3 && da.dup <= 0.05) return { side: "b", column: p.b };
    if (da.filled >= 4 && da.dup >= 0.3 && db.dup <= 0.05) return { side: "a", column: p.a };
  }
  return null;
}
