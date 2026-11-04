/**
 * Reader for OpenDocument spreadsheets (.ods, LibreOffice / OpenOffice / Google Sheets export).
 * Values only: text, numbers, booleans, dates and the cached results of formulas.
 */
import { strFromU8, unzipSync } from "fflate";
import { Parser } from "saxen";
import type { Cell } from "../engine/types";

export class OdsError extends Error {}

export interface OdsSheet {
  name: string;
  rows: Cell[][];
}

/** Repeated rows/cells beyond this are formatting filler, not data. */
const MAX_REPEAT = 10_000;

/** True when a zip's first entry declares the OpenDocument spreadsheet media type. */
export function isOdsZip(bytes: Uint8Array): boolean {
  // The spec requires an uncompressed "mimetype" entry first: name at offset 30, content after it.
  if (bytes.length < 100 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  const head = new TextDecoder("latin1").decode(bytes.subarray(30, 100));
  return head.startsWith("mimetypeapplication/vnd.oasis.opendocument.spreadsheet");
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

export function parseIsoDateTime(s: string): Date | null {
  const m = s.match(/^(-?\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?/);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return Number.isNaN(t) ? null : new Date(t);
}

export function readOds(bytes: Uint8Array): OdsSheet[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "content.xml" });
  } catch {
    throw new OdsError("This .ods file could not be opened. It may be damaged.");
  }
  const content = files["content.xml"];
  if (!content) throw new OdsError("This .ods file has no spreadsheet content.");
  const xml = strFromU8(content);

  const sheets: OdsSheet[] = [];
  let sheet: OdsSheet | null = null;
  let row: Cell[] | null = null;
  let rowRepeat = 1;
  let pendingRows = 0;
  let pendingCells = 0;
  let cell: { type: string; value: string | null; repeat: number; text: string[] } | null = null;
  let inP = 0;
  let skipDepth = 0; // inside <office:annotation>: comments are not cell text

  const parser = new Parser();
  parser.on("openTag", (name, attrs, decode, selfClosing) => {
    const tag = local(name);
    if (skipDepth) {
      if (!selfClosing) skipDepth++;
      return;
    }
    switch (tag) {
      case "table": {
        sheet = { name: decode(attrs()["table:name"] ?? `Sheet ${sheets.length + 1}`), rows: [] };
        sheets.push(sheet);
        pendingRows = 0;
        break;
      }
      case "table-row": {
        row = [];
        pendingCells = 0;
        rowRepeat = Math.min(MAX_REPEAT, Math.max(1, Number(attrs()["table:number-rows-repeated"] ?? 1) || 1));
        if (selfClosing) closeRow();
        break;
      }
      case "table-cell":
      case "covered-table-cell": {
        const a = attrs();
        const type = a["office:value-type"] ?? "";
        let value: string | null = null;
        if (type === "float" || type === "percentage" || type === "currency") value = a["office:value"] ?? null;
        else if (type === "date") value = a["office:date-value"] ?? null;
        else if (type === "boolean") value = a["office:boolean-value"] ?? null;
        cell = { type, value, repeat: Math.min(MAX_REPEAT, Math.max(1, Number(a["table:number-columns-repeated"] ?? 1) || 1)), text: [] };
        if (selfClosing) closeCell();
        break;
      }
      case "annotation":
        if (!selfClosing) skipDepth = 1;
        break;
      case "p":
        if (cell) {
          if (cell.text.length) cell.text.push("\n");
          if (!selfClosing) inP++;
        }
        break;
      case "s":
        if (cell && inP) cell.text.push(" ".repeat(Math.min(1000, Number(attrs()["text:c"] ?? 1) || 1)));
        break;
      case "tab":
        if (cell && inP) cell.text.push("\t");
        break;
      case "line-break":
        if (cell && inP) cell.text.push("\n");
        break;
    }
  });
  parser.on("closeTag", (name, _decode, selfClosing) => {
    if (selfClosing) return;
    if (skipDepth) {
      skipDepth--;
      return;
    }
    const tag = local(name);
    if (tag === "p" && inP) inP--;
    else if (tag === "table-cell" || tag === "covered-table-cell") closeCell();
    else if (tag === "table-row") closeRow();
    else if (tag === "table") sheet = null;
  });
  parser.on("text", (value, decode) => {
    if (cell && inP && !skipDepth) cell.text.push(decode(value));
  });
  parser.on("error", (err) => {
    throw new OdsError(`This .ods file could not be read: ${err.message}`);
  });

  function closeCell() {
    if (!cell || !row) {
      cell = null;
      return;
    }
    const c = cell;
    cell = null;
    let v: Cell = null;
    const text = c.text.join("");
    if (c.type === "float" || c.type === "percentage" || c.type === "currency") {
      const n = c.value === null ? NaN : Number(c.value);
      v = Number.isFinite(n) ? n : text || null;
    } else if (c.type === "date") {
      v = (c.value && parseIsoDateTime(c.value)) || text || null;
    } else if (c.type === "boolean") {
      v = c.value === "true" ? true : c.value === "false" ? false : text || null;
    } else {
      v = text === "" ? null : text;
    }
    if (v === null) {
      pendingCells += c.repeat;
      return;
    }
    for (let k = 0; k < pendingCells; k++) row.push(null);
    pendingCells = 0;
    for (let k = 0; k < c.repeat; k++) row.push(v);
  }

  function closeRow() {
    if (!row || !sheet) {
      row = null;
      return;
    }
    const r = row;
    row = null;
    if (r.length === 0) {
      pendingRows += rowRepeat;
      return;
    }
    for (let k = 0; k < pendingRows; k++) sheet.rows.push([]);
    pendingRows = 0;
    for (let k = 0; k < rowRepeat; k++) sheet.rows.push(k === 0 ? r : r.slice());
  }

  parser.parse(xml);
  return sheets;
}
