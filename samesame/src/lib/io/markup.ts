/**
 * Readers for spreadsheets that are really text: HTML tables and Excel's XML Spreadsheet 2003
 * format. Many web applications and banks save one of these with an .xls name; Excel opens
 * them with a "format and extension don't match" warning, and strict .xls readers fail.
 */
import { Parser } from "saxen";
import type { Cell } from "../engine/types";
import { parseIsoDateTime } from "./ods";

export interface MarkupSheet {
  name: string;
  rows: Cell[][];
}

export type TextKind = "html" | "spreadsheetml" | "delimited";

/** Decide how to read a text file from its first few kilobytes. */
export function sniffText(text: string): TextKind {
  const head = text.slice(0, 4096).replace(/^﻿/, "").trimStart().toLowerCase();
  if (head.startsWith("<?xml") || head.startsWith("<workbook") || head.startsWith("<?mso")) {
    if (head.includes("urn:schemas-microsoft-com:office:spreadsheet") || head.includes("<workbook")) return "spreadsheetml";
  }
  if (head.startsWith("<") && /<(html|table|!doctype html|body|meta|head)\b/.test(head)) return "html";
  return "delimited";
}

// ------------------------------------------------------------------ HTML tables

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", hellip: "…", euro: "€", pound: "£", yen: "¥", copy: "©", reg: "®", trade: "™", times: "×",
};

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

interface OpenTable {
  rows: Cell[][];
  row: Cell[] | null;
  cell: { parts: string[]; colspan: number } | null;
}

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;

/** Every <table> in the document becomes a sheet; nested tables are read separately. */
export function readHtmlTables(html: string): MarkupSheet[] {
  const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const done: { order: number; rows: Cell[][] }[] = [];
  const stack: (OpenTable & { order: number })[] = [];
  let opened = 0;

  const top = () => stack[stack.length - 1];
  const closeCell = (t: OpenTable) => {
    if (!t.cell) return;
    if (!t.row) t.row = [];
    const value = t.cell.parts.join("").replace(/[\s ]+/g, " ").trim();
    t.row.push(value === "" ? null : value);
    for (let k = 1; k < t.cell.colspan; k++) t.row.push(null);
    t.cell = null;
  };
  const closeRow = (t: OpenTable) => {
    closeCell(t);
    if (t.row) t.rows.push(t.row);
    t.row = null;
  };

  for (const m of text.matchAll(TOKEN)) {
    const [, slash, rawTag, attrs, content] = m;
    if (content !== undefined) {
      const t = top();
      if (t?.cell) t.cell.parts.push(decodeEntities(content));
      continue;
    }
    if (!rawTag) continue;
    const tag = rawTag.toLowerCase();
    const t = top();
    if (!slash) {
      if (tag === "table") {
        stack.push({ rows: [], row: null, cell: null, order: opened++ });
      } else if (!t) {
        continue;
      } else if (tag === "tr") {
        closeRow(t);
        t.row = [];
      } else if (tag === "td" || tag === "th") {
        closeCell(t);
        const span = /colspan\s*=\s*["']?(\d+)/i.exec(attrs ?? "");
        t.cell = { parts: [], colspan: Math.min(100, Math.max(1, span ? Number(span[1]) : 1)) };
      } else if (t.cell && (tag === "br" || tag === "p" || tag === "div" || tag === "li")) {
        t.cell.parts.push(" ");
      }
    } else if (t) {
      if (tag === "table") {
        closeRow(t);
        stack.pop();
        if (t.rows.length) done.push({ order: t.order, rows: t.rows });
      } else if (tag === "tr") closeRow(t);
      else if (tag === "td" || tag === "th") closeCell(t);
      else if (t.cell && (tag === "p" || tag === "div")) t.cell.parts.push(" ");
    }
  }
  // Unclosed tables (truncated files) still count.
  while (stack.length) {
    const t = stack.pop()!;
    closeRow(t);
    if (t.rows.length) done.push({ order: t.order, rows: t.rows });
  }
  return done.sort((x, y) => x.order - y.order).map((t, i) => ({ name: `Table ${i + 1}`, rows: t.rows }));
}

// ------------------------------------------------------------------ XML Spreadsheet 2003

const local = (name: string) => name.slice(name.indexOf(":") + 1);
const attrLocal = (attrs: Record<string, string>, name: string): string | undefined => {
  for (const k of Object.keys(attrs)) if (local(k) === name) return attrs[k];
  return undefined;
};

export function readSpreadsheetMl(xml: string): MarkupSheet[] {
  const sheets: MarkupSheet[] = [];
  let sheet: MarkupSheet | null = null;
  let row: Cell[] | null = null;
  let col = 0;
  let merge = 0;
  let data: { type: string; parts: string[] } | null = null;
  let value: Cell = null;

  const parser = new Parser();
  parser.on("openTag", (name, attrs, decode, selfClosing) => {
    const tag = local(name);
    if (tag === "Worksheet") {
      sheet = { name: decode(attrLocal(attrs(), "Name") ?? `Sheet ${sheets.length + 1}`), rows: [] };
      sheets.push(sheet);
    } else if (tag === "Row" && sheet) {
      const idx = Number(attrLocal(attrs(), "Index"));
      if (Number.isInteger(idx) && idx >= 1 && idx <= 1_048_576) while (sheet.rows.length < idx - 1) sheet.rows.push([]);
      row = [];
      col = 0;
      if (selfClosing) {
        sheet.rows.push(row);
        row = null;
      }
    } else if (tag === "Cell" && row) {
      const a = attrs();
      const idx = Number(attrLocal(a, "Index"));
      if (Number.isInteger(idx) && idx >= 1 && idx <= 16_384) col = idx - 1;
      merge = Math.min(100, Math.max(0, Number(attrLocal(a, "MergeAcross") ?? 0) || 0));
      value = null;
      if (selfClosing) {
        col += 1 + merge;
      }
    } else if (tag === "Data" && row) {
      data = { type: attrLocal(attrs(), "Type") ?? "String", parts: [] };
      if (selfClosing) data = null;
    }
  });
  parser.on("text", (text, decode) => {
    if (data) data.parts.push(decode(text));
  });
  parser.on("closeTag", (name, _decode, selfClosing) => {
    if (selfClosing) return;
    const tag = local(name);
    if (tag === "Data" && data) {
      const s = data.parts.join("");
      switch (data.type) {
        case "Number": {
          const n = Number(s);
          value = s.trim() !== "" && Number.isFinite(n) ? n : s || null;
          break;
        }
        case "DateTime":
          value = parseIsoDateTime(s.trim()) ?? (s || null);
          break;
        case "Boolean":
          value = s.trim() === "1" || s.trim().toLowerCase() === "true";
          break;
        case "Error":
          value = null;
          break;
        default:
          value = s === "" ? null : s;
      }
      data = null;
    } else if (tag === "Cell" && row) {
      while (row.length < col) row.push(null);
      row[col] = value;
      col += 1 + merge;
      value = null;
    } else if (tag === "Row" && sheet && row) {
      sheet.rows.push(row);
      row = null;
    } else if (tag === "Worksheet") {
      sheet = null;
    }
  });
  parser.on("error", (err) => {
    throw new Error(`This XML spreadsheet could not be read: ${err.message}`);
  });
  parser.parse(xml);
  return sheets;
}
