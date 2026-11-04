/**
 * File parsing. The format is decided from the file's content, not its name, because
 * exports are often mislabelled (an HTML table saved as .xls, a CSV saved as .xls):
 *
 * - OLE2 compound file → legacy .xls (BIFF8/BIFF5), read by ./xls
 * - zip with the OpenDocument media type → .ods, read by ./ods
 * - any other zip → .xlsx/.xlsm, read by read-excel-file
 * - text: HTML tables or XML Spreadsheet 2003 (./markup), otherwise CSV/TSV via Papa Parse
 *
 * Runs inside the Web Worker (or Node for the CLI); nothing leaves the user's machine.
 */
import Papa from "papaparse";
import readXlsxFile from "read-excel-file/web-worker";
import { addDerivedColumns } from "../engine/derive";
import type { Cell, Table } from "../engine/types";
import { CfbError, isCfb } from "./cfb";
import { readHtmlTables, readSpreadsheetMl, sniffText } from "./markup";
import { isOdsZip, readOds } from "./ods";
import { readXls } from "./xls";

export interface ParsedSheet {
  name: string;
  table: Table;
  headerRow: number;
  /** Hidden in the workbook. Still offered, but never chosen by default. */
  hidden?: boolean;
}

export interface ParsedWorkbook {
  fileName: string;
  /** What the file really was, e.g. "Excel 97–2003 (.xls)" or "HTML table saved as .xls". */
  format: string;
  sheets: ParsedSheet[];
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

/**
 * The sheet to use when the user has not chosen one: the visible sheet with the most rows
 * (a bank's HTML export often has a small title table before the transactions).
 */
export function defaultSheet(book: ParsedWorkbook): number {
  const rank = (i: number) => (book.sheets[i].hidden ? -1 : book.sheets[i].table.rows.length);
  let best = 0;
  book.sheets.forEach((_, i) => {
    if (rank(i) > rank(best)) best = i;
  });
  return best;
}

/** Turn raw sheets into tables, dropping sheets with no columns. */
function toWorkbook(fileName: string, format: string, sheets: { name: string; rows: Cell[][]; hidden?: boolean }[]): ParsedWorkbook {
  const out: ParsedWorkbook = { fileName, format, sheets: [] };
  for (const s of sheets) {
    if (!s.rows.length) continue;
    const { table: raw, headerRow } = rowsToTable(fileName, s.rows);
    if (raw.columns.length === 0) continue;
    const { table } = addDerivedColumns(raw);
    out.sheets.push({ name: s.name, table, headerRow, ...(s.hidden ? { hidden: true } : {}) });
  }
  if (out.sheets.length === 0) throw new UnsupportedFileError(`${fileName} has no data.`);
  return out;
}

export function parseDelimited(name: string, text: string): ParsedWorkbook {
  // Guess the delimiter on non-blank lines, then parse with blank lines kept so the reported
  // header line matches the line number in the file.
  const sample = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 100).join("\n");
  const guess = Papa.parse<string[]>(sample, { delimitersToGuess: [",", "\t", ";", "|"], preview: 100 });
  const result = Papa.parse<string[]>(text.replace(/[\r\n]+$/, ""), { skipEmptyLines: false, delimiter: guess.meta.delimiter || "," });
  if (result.data.length === 0 || (result.data.length === 1 && (result.data[0] as unknown[]).every((c) => !filled(c as Cell)))) {
    throw new UnsupportedFileError(`${name} looks empty.`);
  }
  const format = guess.meta.delimiter === "\t" ? "Tab-separated text" : "CSV";
  return toWorkbook(name, format, [{ name: "Sheet 1", rows: result.data as Cell[][] }]);
}

export async function parseXlsx(name: string, data: ArrayBuffer): Promise<ParsedWorkbook> {
  let sheets: { sheet: string; data: unknown }[];
  try {
    sheets = await readXlsxFile(data);
  } catch {
    throw new UnsupportedFileError(`${name} could not be read as an Excel workbook. If it opens in Excel, save it again as .xlsx or .csv.`);
  }
  return toWorkbook(name, "Excel workbook (.xlsx)", sheets.map((s) => ({ name: s.sheet, rows: (s.data as Cell[][]) ?? [] })));
}

const startsWith = (bytes: Uint8Array, ascii: string) => [...ascii].every((ch, i) => bytes[i] === ch.charCodeAt(0));

/** Binary content that is not a spreadsheet we can read: NUL bytes early on (UTF-16 aside). */
function looksBinary(bytes: Uint8Array): boolean {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return false;
  const n = Math.min(bytes.length, 4096);
  let nul = 0;
  for (let i = 0; i < n; i++) if (bytes[i] === 0) nul++;
  return nul > 0 && nul > n / 100;
}

export async function parseFile(name: string, data: ArrayBuffer): Promise<ParsedWorkbook> {
  const lower = name.toLowerCase();
  const bytes = new Uint8Array(data);
  if (bytes.length === 0) throw new UnsupportedFileError(`${name} is empty.`);
  if (lower.endsWith(".numbers")) {
    throw new UnsupportedFileError("Apple Numbers files need exporting first: in Numbers choose File → Export To → Excel or CSV.");
  }
  if (lower.endsWith(".xlsb")) {
    throw new UnsupportedFileError("Excel binary workbooks (.xlsb) are not supported. Open it in Excel and save as .xlsx or .csv.");
  }
  if (startsWith(bytes, "%PDF")) {
    throw new UnsupportedFileError("This is a PDF. Download the statement or report as Excel or CSV instead; most banks and gateways offer both.");
  }
  // OLE2 signature: a legacy .xls (or a damaged one; a short or broken file must not fall through to CSV).
  if (isCfb(bytes) || (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)) {
    try {
      return toWorkbook(name, "Excel 97–2003 workbook (.xls)", readXls(bytes));
    } catch (e) {
      if (e instanceof UnsupportedFileError) throw e;
      const msg = e instanceof Error && !(e instanceof CfbError) && e.message ? e.message : "The file may be damaged.";
      throw new UnsupportedFileError(`${name} could not be read. ${msg}`);
    }
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (isOdsZip(bytes) || lower.endsWith(".ods")) {
      try {
        return toWorkbook(name, "OpenDocument spreadsheet (.ods)", readOds(bytes));
      } catch (e) {
        if (e instanceof UnsupportedFileError) throw e;
        throw new UnsupportedFileError(`${name} could not be read. ${e instanceof Error ? e.message : ""}`.trim());
      }
    }
    return parseXlsx(name, data);
  }
  if (looksBinary(bytes)) throw new UnsupportedFileError(`${name} does not look like a spreadsheet. Use CSV, TSV, Excel (.xlsx or .xls) or OpenDocument (.ods).`);
  const text = decodeText(bytes);
  const mislabelled = lower.endsWith(".xls") || lower.endsWith(".xlsx") ? " saved as .xls" : "";
  switch (sniffText(text)) {
    case "html": {
      const sheets = readHtmlTables(text);
      if (!sheets.length) throw new UnsupportedFileError(`${name} is a web page without a table of data.`);
      return toWorkbook(name, `HTML table${mislabelled}`, sheets);
    }
    case "spreadsheetml":
      return toWorkbook(name, `XML Spreadsheet 2003${mislabelled}`, readSpreadsheetMl(text));
    default: {
      const book = parseDelimited(name, text);
      if (mislabelled) book.format += mislabelled;
      return book;
    }
  }
}
