import type { ColumnProfile, MatchConfig, MatchResult, PresetId, Side, Table } from "../engine/types";

export interface LoadedFile {
  side: Side;
  fileName: string;
  /** What the file really was, e.g. "HTML table saved as .xls". */
  format: string;
  sheets: string[];
  hiddenSheets: string[];
  sheet: string;
  headerRow: number;
  table: Table;
  profile: ColumnProfile[];
}

export type Request =
  | { id: number; type: "load"; side: Side; name: string; data: ArrayBuffer; sheet?: string }
  | { id: number; type: "sheet"; side: Side; sheet: string }
  | { id: number; type: "clear"; side: Side }
  | { id: number; type: "suggest"; preset: PresetId }
  | { id: number; type: "run"; config: MatchConfig }
  | { id: number; type: "fingerprint"; config: MatchConfig };

export type Response =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; progress: number; stage: string };

export type { MatchConfig, MatchResult };
