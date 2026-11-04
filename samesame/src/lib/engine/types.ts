/**
 * Shared contracts for the SameSame matching engine.
 *
 * The engine is pure TypeScript with no DOM access, so it runs identically in a
 * browser Web Worker, in Node (tests, benchmarks) and in any future CLI.
 */

/** A single cell as it comes out of a CSV or XLSX parser. */
export type Cell = string | number | boolean | Date | null;

/** A loaded sheet: header names plus data rows (header row excluded). */
export interface Table {
  name: string;
  columns: string[];
  rows: Cell[][];
  /** Columns computed by SameSame (e.g. a net amount from Debit/Credit), not present in the file. */
  derived?: string[];
}

export type Side = "a" | "b";

/**
 * How a pair of columns is used:
 * - key:     identifiers (invoice no., order id, email). Equal keys are strong evidence.
 * - amount:  money or quantities, compared within an absolute and/or percentage tolerance.
 * - date:    compared within a window of days.
 * - text:    names and descriptions, compared with fuzzy similarity.
 * - compare: not used for matching; only reported when the matched rows differ.
 */
export type ColumnRole = "key" | "amount" | "date" | "text" | "compare";

export type DateOrder = "auto" | "dmy" | "mdy" | "ymd";

export interface Tolerance {
  /** Absolute amount difference allowed, in the file's currency units (e.g. 1 = one rupee/dollar). */
  abs?: number;
  /** Percentage difference allowed, e.g. 3 = 3%. */
  pct?: number;
  /** Days apart allowed for date pairs. */
  days?: number;
  /** Minimum text similarity (0..1) for text pairs. */
  similarity?: number;
}

export interface ColumnPair {
  a: string;
  b: string;
  role: ColumnRole;
  tolerance?: Tolerance;
  /** Relative importance in the combined score. Defaults depend on role. */
  weight?: number;
  /** If true, a pair of rows that disagrees on this column can never match. */
  required?: boolean;
  /**
   * If true, equal values are evidence for a match but different values are ignored.
   * Useful for free-text reference columns that only sometimes contain the invoice number.
   */
  bonusOnly?: boolean;
  /** How to read ambiguous dates like 03/04/2026. "auto" infers it from the data. */
  dateOrder?: DateOrder;
  /**
   * Amount pairs: money in must pair with money in. The engine learns whether the two files
   * record a direction with the same sign or opposite signs (books "Debit" = bank "Credit")
   * from confident matches, then rules out pairs whose directions disagree.
   */
  matchSign?: boolean;
}

export type PresetId =
  | "missing-rows"
  | "bank-reconciliation"
  | "payments-invoices"
  | "payouts-orders"
  | "names"
  | "versions";

export type Rule =
  /** Remove a fixed prefix (e.g. "INV-") before comparing a column. */
  | { kind: "stripPrefix"; side: Side; column: string; prefix: string }
  /** Leave out rows whose column contains the given text (case-insensitive). */
  | { kind: "ignoreIfContains"; side: Side; column: string; value: string }
  /** Leave out rows where the column is empty (e.g. withdrawals in a "Deposit" column). */
  | { kind: "ignoreIfEmpty"; side: Side; column: string };

export interface GroupOptions {
  /**
   * Which side's rows may be combined so that their sum equals one row on the other side.
   * "a": several A rows add up to one B row (one payment covering several invoices).
   * "b": several B rows add up to one A row (an invoice paid in instalments).
   */
  side: Side | "both";
  /** Largest number of rows in a group (2..8). */
  maxSize: number;
  /**
   * Rows of one group may belong to different parties (a bank's batch deposit of several
   * customers' cheques). Off by default: otherwise a group's rows must share the target's name.
   */
  anyParty?: boolean;
}

export interface MatchConfig {
  preset: PresetId;
  pairs: ColumnPair[];
  groups: GroupOptions | null;
  rules: Rule[];
  /**
   * Sum rows that share an ID on one side before matching, for line-item reports (an Amazon
   * settlement has a price, commission and fee line per order-id). Amount columns are added up;
   * other columns take the first row's value. Results list every original row.
   */
  consolidate?: { side: Side; column: string } | null;
  /** Pairs scoring at or above this are matches. Default 0.82. */
  matchThreshold?: number;
  /** Pairs scoring at or above this (but below matchThreshold) need review. Default 0.6. */
  reviewThreshold?: number;
}

export type Bucket = "matched" | "matched_diff" | "grouped" | "review" | "only_a" | "only_b";

export const BUCKETS: Bucket[] = ["matched", "matched_diff", "grouped", "review", "only_a", "only_b"];

export interface CellDiff {
  /** "A column ↔ B column" label. */
  column: string;
  a: Cell;
  b: Cell;
}

export interface MatchRow {
  bucket: Bucket;
  /** Row indexes into table A's rows (0-based, header excluded). */
  aRows: number[];
  /** Row indexes into table B's rows. */
  bRows: number[];
  /** 0..1, how sure the engine is. 1 for unmatched rows (we are sure they have no partner). */
  confidence: number;
  diffs: CellDiff[];
  /** Plain-English explanation, e.g. "invoice no. equal · amount within 2% · date +3 days". */
  reason: string;
}

export interface MatchSummary {
  matched: number;
  matched_diff: number;
  grouped: number;
  review: number;
  only_a: number;
  only_b: number;
  ignored_a: number;
  ignored_b: number;
  rows_a: number;
  rows_b: number;
}

export interface MatchResult {
  rows: MatchRow[];
  summary: MatchSummary;
  engineVersion: string;
  durationMs: number;
  /** Problems with the setup, e.g. columns that could not be found. */
  warnings: string[];
  /** Things the engine learned or adjusted, e.g. a fee pattern between amounts. */
  notes: string[];
}

export type ColumnKind = "key" | "amount" | "date" | "text" | "empty";

export interface ColumnProfile {
  name: string;
  index: number;
  kind: ColumnKind;
  /** Share of non-empty values. */
  filled: number;
  /** Distinct non-empty values / non-empty values (in the sample). */
  distinct: number;
  /** Number of distinct non-empty values (in the sample). */
  distinctCount: number;
  /** For date columns: inferred order. */
  dateOrder?: Exclude<DateOrder, "auto">;
  samples: string[];
}

export interface TableProfile {
  name: string;
  rowCount: number;
  columns: ColumnProfile[];
}

export type ProgressFn = (fraction: number, stage: string) => void;
