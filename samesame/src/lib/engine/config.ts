import { PRESETS } from "./presets";
import { profileTable, suggestPairs } from "./profile";
import type { MatchConfig, PresetId, Table, TableProfile } from "./types";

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
  return {
    preset: presetId,
    pairs: suggestPairs(a, pa, b, pb, presetId),
    groups: preset.groups ? { ...preset.groups } : null,
    rules: [],
    matchThreshold: preset.matchThreshold,
    reviewThreshold: preset.reviewThreshold,
  };
}
