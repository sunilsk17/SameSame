/**
 * The user's changes to a result: review decisions, pairs they split apart and links they
 * made by hand. Kept separate from the engine's result so they can be undone, counted and
 * exported, and so the result itself stays exactly what the engine produced.
 *
 * Pure: no DOM, no React. Every change returns a new Edits value (cheap undo history).
 */
import type { Bucket, CellDiff, MatchResult, MatchRow } from "./engine/types";

export type Decision = "accepted" | "rejected";

export interface ManualLink {
  aRows: number[];
  bRows: number[];
  reason: string;
  diffs: CellDiff[];
  confidence: number;
}

export interface Edits {
  /** Review decisions, by index in result.rows. */
  decisions: ReadonlyMap<number, Decision>;
  /** Linked result rows (matched, with differences, grouped) the user split apart, by index in result.rows. */
  unmatched: ReadonlySet<number>;
  /** Links the user made between leftover rows. */
  manual: readonly ManualLink[];
}

export const NO_EDITS: Edits = { decisions: new Map(), unmatched: new Set(), manual: [] };

export function hasEdits(e: Edits): boolean {
  return e.decisions.size > 0 || e.unmatched.size > 0 || e.manual.length > 0;
}

/** Where an effective row came from, so the UI can act on it. */
export type RowRef =
  | { kind: "result"; index: number }
  | { kind: "manual"; index: number }
  | { kind: "split"; index: number; side: "a" | "b"; row: number };

export interface EffectiveRow extends MatchRow {
  ref: RowRef;
}

const LINKED: Bucket[] = ["matched", "matched_diff", "grouped"];

/** The result as the user now sees it: decisions applied, splits made, manual links added. */
export function effectiveRows(result: MatchResult, edits: Edits): EffectiveRow[] {
  const out: EffectiveRow[] = [];
  const taken = new Set<string>();
  for (const m of edits.manual) {
    for (const a of m.aRows) taken.add("a" + a);
    for (const b of m.bRows) taken.add("b" + b);
  }
  const split = (r: MatchRow, index: number, reason: string) => {
    for (const a of r.aRows) {
      if (!taken.has("a" + a)) out.push({ bucket: "only_a", aRows: [a], bRows: [], confidence: 1, diffs: [], reason, ref: { kind: "split", index, side: "a", row: a } });
    }
    for (const b of r.bRows) {
      if (!taken.has("b" + b)) out.push({ bucket: "only_b", aRows: [], bRows: [b], confidence: 1, diffs: [], reason, ref: { kind: "split", index, side: "b", row: b } });
    }
  };
  result.rows.forEach((r, index) => {
    const ref: RowRef = { kind: "result", index };
    if (r.bucket === "review") {
      const d = edits.decisions.get(index);
      if (d === "accepted") out.push({ ...r, bucket: r.diffs.length ? "matched_diff" : "matched", reason: `${r.reason} · accepted in review`, ref });
      else if (d === "rejected") split(r, index, "Rejected in review");
      else out.push({ ...r, ref });
      return;
    }
    if (LINKED.includes(r.bucket) && edits.unmatched.has(index)) {
      split(r, index, "Unmatched by you");
      return;
    }
    if (r.bucket === "only_a" && taken.has("a" + r.aRows[0])) return;
    if (r.bucket === "only_b" && taken.has("b" + r.bRows[0])) return;
    out.push({ ...r, ref });
  });
  edits.manual.forEach((m, index) => {
    const one = m.aRows.length === 1 && m.bRows.length === 1;
    out.push({
      bucket: one ? (m.diffs.length ? "matched_diff" : "matched") : "grouped",
      aRows: m.aRows.slice(),
      bRows: m.bRows.slice(),
      confidence: m.confidence,
      diffs: m.diffs,
      reason: m.reason,
      ref: { kind: "manual", index },
    });
  });
  const rank: Record<Bucket, number> = { matched: 0, matched_diff: 1, grouped: 2, review: 3, only_a: 4, only_b: 5 };
  return out.sort(
    (x, y) =>
      rank[x.bucket] - rank[y.bucket] ||
      (x.aRows[0] ?? Infinity) - (y.aRows[0] ?? Infinity) ||
      (x.bRows[0] ?? Infinity) - (y.bRows[0] ?? Infinity),
  );
}

export function countBuckets(rows: readonly MatchRow[]): Record<Bucket, number> {
  const c: Record<Bucket, number> = { matched: 0, matched_diff: 0, grouped: 0, review: 0, only_a: 0, only_b: 0 };
  for (const r of rows) c[r.bucket]++;
  return c;
}

// ------------------------------------------------------------------ changes

export function decide(e: Edits, index: number, d: Decision | null): Edits {
  const decisions = new Map(e.decisions);
  if (d) decisions.set(index, d);
  else decisions.delete(index);
  return { ...e, decisions };
}

/** Accept every undecided review pair at or above `minConfidence`; optionally reject the rest. */
export function decideAll(e: Edits, result: MatchResult, minConfidence: number, rejectRest: boolean): Edits {
  const decisions = new Map(e.decisions);
  result.rows.forEach((r, i) => {
    if (r.bucket !== "review" || decisions.has(i)) return;
    if (r.confidence >= minConfidence) decisions.set(i, "accepted");
    else if (rejectRest) decisions.set(i, "rejected");
  });
  return { ...e, decisions };
}

/** Split a linked row apart: an engine result goes back to the leftovers, a manual link is removed. */
export function unmatch(e: Edits, ref: RowRef): Edits {
  if (ref.kind === "manual") return { ...e, manual: e.manual.filter((_, i) => i !== ref.index) };
  if (ref.kind === "result") {
    if (e.decisions.get(ref.index) === "accepted") return decide(e, ref.index, null);
    const unmatched = new Set(e.unmatched);
    unmatched.add(ref.index);
    return { ...e, unmatched };
  }
  return e;
}

/** Link leftover rows by hand. The rows must currently be unmatched (only in A / only in B). */
export function link(e: Edits, l: ManualLink): Edits {
  if (!l.aRows.length || !l.bRows.length) return e;
  return { ...e, manual: [...e.manual, { ...l, aRows: l.aRows.slice().sort((x, y) => x - y), bRows: l.bRows.slice().sort((x, y) => x - y) }] };
}

/** A short history of edits, newest last, for Undo. */
export interface History {
  past: Edits[];
  present: Edits;
}

export const LIMIT = 200;

export function push(h: History, next: Edits): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-LIMIT), present: next };
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1] };
}
