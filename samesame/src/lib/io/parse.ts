/**
 * File parsing: CSV/TSV/TXT via Papa Parse, XLSX via read-excel-file.
 * Runs inside the Web Worker; nothing leaves the user's machine.
 */
import Papa from "papaparse";
import readXlsxFile from "read-excel-file/web-worker";
import type { Cell, Table } from "../engine/types";

export interface ParsedWorkbook {
  fileName: string;
  sheets: { name: string; table: Table; headerRow: number }[];
}

export class UnsupportedFileError extends Error {}

const MAX_HEADER_SCAN = 25;

/** Decode bytes as UTF-8 (strict), UTF-16 (by BOM) or Windows-1252 as a fallback. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function isNumericLike(v: Cell): boolean {
  if (typeof v === "number" || v instanceof Date) return true;
  if (typeof v !== "string") return false;
  return /^[\s₹$€£(+-]*[\d.,]+[\s)%-]*$/.test(v) || /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(v.trim());
}

const filled = (v: Cell) => v !== null && v !== undefined && String(v).trim() !== "";

/**
 * Find the header row. Bank and marketplace exports often start with a few lines of
 * account details, so the header is the first row that is about as wide as the data
 * and made mostly of text labels.
 */
export function detectHeaderRow(rows: Cell[][]): number {
  const scan = rows.slice(0, MAX_HEADER_SCAN);
  if (scan.length === 0) return 0;
  const widths = rows.slice(0, 200).map((r) => r.filter(filled).length);
  const typical = Math.max(...widths);
  for (let i = 0; i < scan.length; i++) {
    const cells = scan[i].filter(filled);
    if (cells.length < Math.max(2, Math.ceil(typical * 0.6))) continue;
    const labels = cells.filter((c) => typeof c === "string" && !isNumericLike(c)).length;
    if (labels / cells.length >= 0.7 && new Set(cells.map((c) => String(c).trim().toLowerCase())).size === cells.length) return i;
  }
  return 0;
}

/** Build a table from raw rows: pick the header, name blank/duplicate headers, trim empties. */
export function rowsToTable(name: string, raw: Cell[][]): { table: Table; headerRow: number } {
  const rows = raw.map((r) => r.map((c) => (typeof c === "string" ? c.trim() : c ?? null)));
  while (rows.length && rows[rows.length - 1].every((c) => !filled(c))) rows.pop();
  const headerRow = detectHeaderRow(rows);
  const header = rows[headerRow] ?? [];
  const data = rows.slice(headerRow + 1);
  let width = header.length;
  for (const r of data) width = Math.max(width, r.length);
  // drop fully empty trailing columns
  while (width > 0 && !filled(header[width - 1] ?? null) && data.every((r) => !filled(r[width - 1] ?? null))) width--;
  const seen = new Map<string, number>();
  const columns: string[] = [];
  for (let i = 0; i < width; i++) {
    let label = filled(header[i] ?? null) ? String(header[i]).replace(/\s+/g, " ").trim() : `Column ${i + 1}`;
    const count = seen.get(label.toLowerCase()) ?? 0;
    seen.set(label.toLowerCase(), count + 1);
    if (count > 0) label = `${label} (${count + 1})`;
    columns.push(label);
  }
  const body: Cell[][] = [];
  for (const r of data) {
    if (r.every((c) => !filled(c))) continue;
    const row: Cell[] = new Array(width);
    for (let i = 0; i < width; i++) {
      const v = r[i];
      row[i] = v === undefined || v === "" ? null : (v as Cell);
    }
    body.push(row);
  }
  return { table: { name, columns, rows: body }, headerRow };
}

export function parseDelimited(name: string, text: string): ParsedWorkbook {
  // Guess the delimiter on non-blank lines, then parse with blank lines kept so the reported
  // header line matches the line number in the file.
  const sample = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 100).join("\n");
  const guess = Papa.parse<string[]>(sample, { delimitersToGuess: [",", "\t", ";", "|"], preview: 100 });
  const result = Papa.parse<string[]>(text.replace(/[\r\n]+$/, ""), { skipEmptyLines: false, delimiter: guess.meta.delimiter || "," });
  if (result.data.length === 0) throw new UnsupportedFileError(`${name} looks empty.`);
  const { table, headerRow } = rowsToTable(name, result.data as Cell[][]);
  return { fileName: name, sheets: [{ name: "Sheet 1", table, headerRow }] };
}

export async function parseXlsx(name: string, data: ArrayBuffer): Promise<ParsedWorkbook> {
  const sheets = await readXlsxFile(data);
  const out: ParsedWorkbook = { fileName: name, sheets: [] };
  for (const s of sheets) {
    const raw = (s.data as unknown as Cell[][]) ?? [];
    if (!raw.length) continue;
    const { table, headerRow } = rowsToTable(name, raw);
    if (table.columns.length === 0) continue;
    out.sheets.push({ name: s.sheet, table, headerRow });
  }
  if (out.sheets.length === 0) throw new UnsupportedFileError(`${name} has no data.`);
  return out;
}

export async function parseFile(name: string, data: ArrayBuffer): Promise<ParsedWorkbook> {
  const lower = name.toLowerCase();
  const bytes = new Uint8Array(data);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm") || (isZip && !lower.endsWith(".csv"))) return parseXlsx(name, data);
  if (lower.endsWith(".xls") || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
    throw new UnsupportedFileError("Old .xls files are not supported yet. Open it in Excel and save as .xlsx or .csv.");
  }
  if (lower.endsWith(".numbers") || lower.endsWith(".ods")) {
    throw new UnsupportedFileError("Please export this file as .xlsx or .csv first.");
  }
  return parseDelimited(name, decodeText(bytes));
}
