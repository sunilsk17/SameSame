/**
 * Downloads: an Excel workbook (a summary tab plus one tab per result bucket) and a single CSV.
 * Both are built from the result as the user left it: review decisions, rows they unmatched
 * and links they made by hand are applied (see ../review.ts).
 */
import Papa from "papaparse";
import writeExcelFile from "write-excel-file/universal";
import { cellToString, PRESETS, type Bucket, type Cell, type MatchConfig, type MatchResult, type MatchRow, type Table } from "../engine";

export interface ExportInput {
  a: Table;
  b: Table;
  labelA: string;
  labelB: string;
  config: MatchConfig;
  result: MatchResult;
  /** The rows to write: the engine's result with the user's changes applied. */
  rows: readonly MatchRow[];
  fingerprint?: string;
  /** Number of manual changes, for the summary. */
  changes?: number;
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

const BUCKET_ORDER: Bucket[] = ["matched", "matched_diff", "grouped", "review", "only_a", "only_b"];

function sheetName(s: string): string {
  return s.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);
}

function toSheetCell(v: Cell): SheetCell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : { value: v, format: "yyyy-mm-dd" };
  return v;
}

export function buildSheets(input: ExportInput) {
  const { a, b, labelA, labelB, config, result, rows } = input;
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

  const order = BUCKET_ORDER;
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
    [
      "Settings",
      JSON.stringify({ groups: config.groups, rules: config.rules, consolidate: config.consolidate ?? null, match: config.matchThreshold, review: config.reviewThreshold }),
    ],
    ...(input.changes ? [["Changes made in review", input.changes] as SheetCell[]] : []),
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

/**
 * A cell that a spreadsheet would run as a formula (=, +, @, or - not followed by a number) gets
 * a leading apostrophe, so opening the CSV cannot execute anything. Numbers keep their sign.
 */
export function csvSafe(v: string): string {
  if (/^[=+@\t\r]/.test(v) || (/^-/.test(v) && !/^-[\d.,]+$/.test(v))) return "'" + v;
  return v;
}

/** One CSV for the whole result: one line per row, with its result group, reason and differences. */
export function buildCsv(input: ExportInput): string {
  const { a, b, labelA, labelB, rows } = input;
  const header = ["Result", "Group", "Confidence", "Why", "Differences", ...a.columns.map((c) => `${labelA}: ${c}`), ...b.columns.map((c) => `${labelB}: ${c}`)];
  const lines: string[][] = [header];
  for (const bucket of BUCKET_ORDER) {
    let group = 0;
    for (const r of rows) {
      if (r.bucket !== bucket) continue;
      group++;
      const n = Math.max(r.aRows.length, r.bRows.length, 1);
      const diffs = r.diffs.map((d) => `${d.column}: ${cellToString(d.a)} → ${cellToString(d.b)}`).join("; ");
      for (let i = 0; i < n; i++) {
        const ra = r.aRows[i], rb = r.bRows[i];
        lines.push([
          bucketTitle(bucket, labelA, labelB),
          String(group),
          bucket === "only_a" || bucket === "only_b" ? "" : String(Math.round(r.confidence * 100) / 100),
          i === 0 ? r.reason : "",
          i === 0 ? diffs : "",
          ...a.columns.map((_, c) => (ra === undefined ? "" : cellToString(a.rows[ra][c] ?? null))),
          ...b.columns.map((_, c) => (rb === undefined ? "" : cellToString(b.rows[rb][c] ?? null))),
        ].map(csvSafe));
      }
    }
  }
  // A byte-order mark so Excel opens UTF-8 (names with accents, ₹) correctly.
  return "\uFEFF" + Papa.unparse(lines, { newline: "\r\n" });
}
