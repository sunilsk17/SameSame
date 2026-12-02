/**
 * Build the downloadable workbook: a summary tab plus one tab per result bucket.
 */
import writeExcelFile from "write-excel-file/universal";
import { cellToString, PRESETS, type Bucket, type Cell, type MatchConfig, type MatchResult, type MatchRow, type Table } from "../engine";

export type Decision = "accepted" | "rejected";

export interface ExportInput {
  a: Table;
  b: Table;
  labelA: string;
  labelB: string;
  config: MatchConfig;
  result: MatchResult;
  /** Review decisions keyed by the row's index in result.rows. */
  decisions: Map<number, Decision>;
  fingerprint?: string;
}

type SheetCell = string | number | boolean | Date | null | { value: Date; format: string };

const BUCKET_TITLE: Record<Bucket, string> = {
  matched: "Matched",
  matched_diff: "Matched with differences",
  grouped: "Grouped",
  review: "Needs review",
  only_a: "Only in A",
  only_b: "Only in B",
};

export function bucketTitle(bucket: Bucket, labelA: string, labelB: string): string {
  if (bucket === "only_a") return `Only in ${labelA}`;
  if (bucket === "only_b") return `Only in ${labelB}`;
  return BUCKET_TITLE[bucket];
}

/** Apply review decisions: accepted pairs count as matches, rejected ones split apart. */
export function effectiveRows(result: MatchResult, decisions: Map<number, Decision>): MatchRow[] {
  const out: MatchRow[] = [];
  result.rows.forEach((r, i) => {
    const d = decisions.get(i);
    if (r.bucket !== "review" || !d) {
      out.push(r);
    } else if (d === "accepted") {
      out.push({ ...r, bucket: r.diffs.length ? "matched_diff" : "matched", reason: `${r.reason} · accepted in review` });
    } else {
      for (const a of r.aRows) out.push({ bucket: "only_a", aRows: [a], bRows: [], confidence: 1, diffs: [], reason: "Rejected in review" });
      for (const b of r.bRows) out.push({ bucket: "only_b", aRows: [], bRows: [b], confidence: 1, diffs: [], reason: "Rejected in review" });
    }
  });
  return out;
}

function sheetName(s: string): string {
  return s.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);
}

function toSheetCell(v: Cell): SheetCell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : { value: v, format: "yyyy-mm-dd" };
  return v;
}

export function buildSheets(input: ExportInput) {
  const { a, b, labelA, labelB, config, result } = input;
  const rows = effectiveRows(result, input.decisions);
  const header = (s: string) => ({ value: s, fontWeight: "bold" as const });
  const resultHeader = [
    header("Group"),
    header("Confidence"),
    header("Why"),
    header("Differences"),
    ...a.columns.map((c) => header(`${labelA}: ${c}`)),
    ...b.columns.map((c) => header(`${labelB}: ${c}`)),
  ];
  const blankA = a.columns.map(() => null);
  const blankB = b.columns.map(() => null);
  const diffText = (r: MatchRow) => r.diffs.map((d) => `${d.column}: ${cellToString(d.a)} → ${cellToString(d.b)}`).join("; ");

  const order: Bucket[] = ["matched", "matched_diff", "grouped", "review", "only_a", "only_b"];
  const counts = Object.fromEntries(order.map((k) => [k, 0])) as Record<Bucket, number>;
  const bucketSheets = order.map((bucket) => {
    const data: SheetCell[][] = [];
    let group = 0;
    for (const r of rows) {
      if (r.bucket !== bucket) continue;
      counts[bucket]++;
      group++;
      const lines = Math.max(r.aRows.length, r.bRows.length, 1);
      for (let i = 0; i < lines; i++) {
        const ra = r.aRows[i], rb = r.bRows[i];
        data.push([
          group,
          i === 0 ? Math.round(r.confidence * 100) / 100 : null,
          i === 0 ? r.reason : null,
          i === 0 ? diffText(r) || null : null,
          ...(ra === undefined ? blankA : a.rows[ra].map(toSheetCell)),
          ...(rb === undefined ? blankB : b.rows[rb].map(toSheetCell)),
        ]);
      }
    }
    return {
      data: [resultHeader, ...data] as unknown as SheetCell[][],
      sheet: sheetName(bucketTitle(bucket, labelA, labelB)),
      stickyRowsCount: 1,
    };
  });

  const preset = PRESETS[config.preset];
  const summary: SheetCell[][] = [
    ["SameSame reconciliation"],
    [],
    ["Task", preset.title],
    [`${labelA} file`, a.name],
    [`${labelB} file`, b.name],
    [`${labelA} rows`, result.summary.rows_a],
    [`${labelB} rows`, result.summary.rows_b],
    [],
    ...order.map((k) => [bucketTitle(k, labelA, labelB), counts[k]] as SheetCell[]),
    ["Ignored rows", result.summary.ignored_a + result.summary.ignored_b],
    [],
    ["Column pairs", config.pairs.map((p) => `${p.a} ↔ ${p.b} (${p.role})`).join("; ")],
    ["Settings", JSON.stringify({ groups: config.groups, rules: config.rules, match: config.matchThreshold, review: config.reviewThreshold })],
    ...result.notes.map((n) => ["Note", n] as SheetCell[]),
    ...result.warnings.map((w) => ["Warning", w] as SheetCell[]),
    ["Engine version", result.engineVersion],
    ["Input fingerprint (SHA-256)", input.fingerprint ?? ""],
    ["Created", new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC"],
    [],
    ["Reconciled privately in the browser with SameSame."],
  ];
  return [{ data: summary, sheet: "Summary", columns: [{ width: 28 }, { width: 80 }] }, ...bucketSheets];
}

export async function exportWorkbook(input: ExportInput): Promise<Blob> {
  const sheets = buildSheets(input);
  // write-excel-file's multi-sheet signature takes an array of { data, sheet, ... }.
  return (await (writeExcelFile as unknown as (s: unknown) => { toBlob(): Promise<Blob> })(sheets).toBlob()) as Blob;
}
