import type { MatchResult } from "../engine/types";
import type { TruthLink } from "./generate";

export interface Accuracy {
  /** One-to-one links (matched + matched_diff). */
  pairPrecision: number;
  pairRecall: number;
  /** Grouped links (several rows on one side). */
  groupPrecision: number;
  groupRecall: number;
  /** Correct links found anywhere, including review. */
  overallRecall: number;
  counts: { predictedPairs: number; truePairs: number; predictedGroups: number; trueGroups: number };
}

const keyOf = (a: number[], b: number[]) => `${[...a].sort((x, y) => x - y).join(",")}|${[...b].sort((x, y) => x - y).join(",")}`;

export function evaluate(result: MatchResult, truth: TruthLink[]): Accuracy {
  const truthKeys = new Set(truth.map((t) => keyOf(t.aRows, t.bRows)));
  const truePairs = truth.filter((t) => t.aRows.length === 1 && t.bRows.length === 1);
  const trueGroups = truth.filter((t) => t.aRows.length > 1 || t.bRows.length > 1);

  const predPairs = result.rows.filter((r) => r.bucket === "matched" || r.bucket === "matched_diff");
  const predGroups = result.rows.filter((r) => r.bucket === "grouped");
  const review = result.rows.filter((r) => r.bucket === "review");

  const correct = (rows: typeof predPairs) => rows.filter((r) => truthKeys.has(keyOf(r.aRows, r.bRows))).length;
  const cPairs = correct(predPairs);
  const cGroups = correct(predGroups);
  const cReview = correct(review);
  const safe = (x: number, y: number) => (y === 0 ? 1 : x / y);
  return {
    pairPrecision: safe(cPairs, predPairs.length),
    pairRecall: safe(cPairs, truePairs.length),
    groupPrecision: safe(cGroups, predGroups.length),
    groupRecall: safe(cGroups, trueGroups.length),
    overallRecall: safe(cPairs + cGroups + cReview, truth.length),
    counts: { predictedPairs: predPairs.length, truePairs: truePairs.length, predictedGroups: predGroups.length, trueGroups: trueGroups.length },
  };
}
