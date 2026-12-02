/**
 * Reader for legacy Excel .xls workbooks (BIFF8 from Excel 97–2003, and BIFF5 from Excel 5/95,
 * which some old export libraries still write). Values only: text, numbers, booleans, dates
 * (numbers whose cell format is a date format) and the cached results of formulas.
 *
 * Written in-house rather than using SheetJS: the npm build of SheetJS (0.18.5) has known
 * vulnerabilities when reading crafted files (see docs/DECISIONS.md).
 *
 * Spec: [MS-XLS] Excel Binary File Format (.xls) Structure.
 */
import type { Cell } from "../engine/types";
import { readCfb } from "./cfb";

export class XlsError extends Error {}

export interface XlsSheet {
  name: string;
  hidden: boolean;
  rows: Cell[][];
}

const R = {
  BOF: 0x0809,
  EOF: 0x000a,
  CONTINUE: 0x003c,
  FILEPASS: 0x002f,
  CODEPAGE: 0x0042,
  DATEMODE: 0x0022,
  FORMAT: 0x041e,
  XF: 0x00e0,
  BOUNDSHEET: 0x0085,
  SST: 0x00fc,
  LABELSST: 0x00fd,
  LABEL: 0x0204,
  RSTRING: 0x00d6,
  NUMBER: 0x0203,
  RK: 0x027e,
  MULRK: 0x00bd,
  BOOLERR: 0x0205,
  FORMULA: 0x0006,
  STRING: 0x0207,
} as const;

interface Rec {
  type: number;
  offset: number;
  /** The record body followed by the bodies of any CONTINUE records after it. */
  segs: Uint8Array[];
}

function readRecords(stream: Uint8Array): Rec[] {
  const out: Rec[] = [];
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  let o = 0;
  while (o + 4 <= stream.length) {
    const type = dv.getUint16(o, true);
    const len = dv.getUint16(o + 2, true);
    const body = stream.subarray(o + 4, Math.min(stream.length, o + 4 + len));
    if (type === R.CONTINUE && out.length) out[out.length - 1].segs.push(body);
    else out.push({ type, offset: o, segs: [body] });
    o += 4 + len;
  }
  return out;
}

/** Sequential reader over a record and its CONTINUE segments. */
class Reader {
  private i = 0;
  private pos = 0;
  constructor(
    private segs: Uint8Array[],
    private decoder: TextDecoder,
  ) {}

  private cur(): Uint8Array | null {
    while (this.i < this.segs.length && this.pos >= this.segs[this.i].length) {
      this.i++;
      this.pos = 0;
    }
    return this.i < this.segs.length ? this.segs[this.i] : null;
  }
  get done(): boolean {
    return this.cur() === null;
  }
  u8(): number {
    const s = this.cur();
    if (!s) throw new XlsError("Unexpected end of record.");
    return s[this.pos++];
  }
  u16(): number {
    return this.u8() | (this.u8() << 8);
  }
  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number) {
    while (n > 0) {
      const s = this.cur();
      if (!s) return;
      const k = Math.min(n, s.length - this.pos);
      this.pos += k;
      n -= k;
    }
  }
  /**
   * BIFF8 character array of `cch` characters. When the array runs into a CONTINUE
   * record, the continuation starts with a new option byte that says whether the rest
   * is compressed (one byte per char) or UTF-16.
   */
  chars(cch: number, high: boolean): string {
    const codes: number[] = [];
    let remaining = cch;
    while (remaining > 0) {
      let s = this.segs[this.i];
      if (!s) break;
      if (this.pos >= s.length) {
        // The characters continue in the next CONTINUE record, which starts with an option byte.
        this.i++;
        this.pos = 0;
        s = this.segs[this.i];
        if (!s || s.length === 0) break;
        high = (s[this.pos++] & 1) === 1;
        continue;
      }
      if (high) {
        while (remaining > 0 && this.pos + 1 < s.length) {
          codes.push(s[this.pos] | (s[this.pos + 1] << 8));
          this.pos += 2;
          remaining--;
        }
        if (remaining > 0 && this.pos < s.length) this.pos = s.length; // odd trailing byte: malformed
      } else {
        while (remaining > 0 && this.pos < s.length) {
          codes.push(s[this.pos++]);
          remaining--;
        }
      }
    }
    let out = "";
    for (let k = 0; k < codes.length; k += 8192) out += String.fromCharCode(...codes.slice(k, k + 8192));
    return out;
  }
  /** BIFF5 byte string in the workbook's code page. */
  bytes(n: number): string {
    const parts: number[] = [];
    for (let k = 0; k < n && !this.done; k++) parts.push(this.u8());
    return this.decoder.decode(new Uint8Array(parts));
  }
}

/** XLUnicodeString (BIFF8: u16 length, option byte, chars) or a BIFF5 byte string. */
function readString(r: Reader, biff: number, lenBytes: 1 | 2): string {
  const cch = lenBytes === 1 ? r.u8() : r.u16();
  if (biff < 8) return r.bytes(cch);
  const flags = r.u8();
  const rich = flags & 0x08 ? r.u16() : 0;
  const ext = flags & 0x04 ? r.u32() : 0;
  const s = r.chars(cch, (flags & 1) === 1);
  r.skip(rich * 4 + ext);
  return s;
}

function readSst(rec: Rec, decoder: TextDecoder): string[] {
  const r = new Reader(rec.segs, decoder);
  r.u32(); // total references
  const unique = r.u32();
  const out: string[] = [];
  for (let k = 0; k < unique && !r.done; k++) out.push(readString(r, 8, 2));
  return out;
}

function rk(v: number): number {
  let n: number;
  if (v & 0x02) {
    n = v >> 2; // 30-bit signed integer
  } else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setUint32(0, 0, true);
    buf.setUint32(4, v & 0xfffffffc, true);
    n = buf.getFloat64(0, true);
  }
  return v & 0x01 ? n / 100 : n;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** True when a number format displays a date or time (and not an elapsed duration like [h]:mm). */
export function isDateFormat(code: string): boolean {
  let s = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/[_*]./g, "");
  if (/\[(h+|m+|s+)\]/i.test(s)) return false;
  s = s.replace(/\[[^\]]*\]/g, "");
  if (/general/i.test(s)) s = s.replace(/general/gi, "");
  return /[dmyhs]/i.test(s);
}

function serialToDate(serial: number, date1904: boolean): Date | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return null;
  // 25569 = days from 1899-12-30 to 1970-01-01. Excel's fake 29 Feb 1900 (serial 60) only
  // affects serials before March 1900, which do not occur in reconciliation files.
  const days = date1904 ? serial + 1462 - 25569 : serial - 25569;
  return new Date(Math.round(days * 86_400) * 1000);
}

const CODEPAGES: Record<number, string> = {
  437: "ibm866", 850: "ibm866", 874: "windows-874", 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5",
  1200: "utf-16le", 1250: "windows-1250", 1251: "windows-1251", 1252: "windows-1252", 1253: "windows-1253",
  1254: "windows-1254", 1255: "windows-1255", 1256: "windows-1256", 1257: "windows-1257", 1258: "windows-1258",
  10000: "macintosh", 65001: "utf-8",
};

function decoderFor(codepage: number): TextDecoder {
  try {
    return new TextDecoder(CODEPAGES[codepage] ?? "windows-1252");
  } catch {
    return new TextDecoder("windows-1252");
  }
}

export function readXls(bytes: Uint8Array): XlsSheet[] {
  const cfb = readCfb(bytes);
  const stream = cfb.read("Workbook") ?? cfb.read("Book");
  if (!stream) {
    if (cfb.read("EncryptedPackage")) throw new XlsError("This workbook is password-protected. Remove the password in Excel and save it again.");
    throw new XlsError("This file is not an Excel workbook.");
  }
  const recs = readRecords(stream);
  if (!recs.length || recs[0].type !== R.BOF) {
    throw new XlsError("This .xls file is from Excel 4 or earlier, which is not supported. Open it in Excel and save as .xlsx.");
  }
  const bof = new DataView(recs[0].segs[0].buffer, recs[0].segs[0].byteOffset, recs[0].segs[0].byteLength);
  const biff = bof.getUint16(0, true) === 0x0500 ? 5 : 8;

  let decoder = decoderFor(1252);
  let date1904 = false;
  const formats = new Map<number, string>();
  const xfFormat: number[] = [];
  const sheets: { name: string; hidden: boolean; offset: number; kind: number }[] = [];
  let sst: string[] = [];

  // Workbook globals: everything up to the first EOF.
  let k = 1;
  for (; k < recs.length; k++) {
    const rec = recs[k];
    if (rec.type === R.EOF) break;
    const body = rec.segs[0];
    const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
    switch (rec.type) {
      case R.FILEPASS:
        throw new XlsError("This workbook is password-protected. Remove the password in Excel and save it again.");
      case R.CODEPAGE:
        if (body.length >= 2) decoder = decoderFor(dv.getUint16(0, true));
        break;
      case R.DATEMODE:
        if (body.length >= 2) date1904 = dv.getUint16(0, true) === 1;
        break;
      case R.FORMAT: {
        if (body.length < 3) break;
        const r = new Reader(rec.segs, decoder);
        const idx = r.u16();
        formats.set(idx, readString(r, biff, biff >= 8 ? 2 : 1));
        break;
      }
      case R.XF:
        if (body.length >= 4) xfFormat.push(dv.getUint16(2, true));
        break;
      case R.BOUNDSHEET: {
        if (body.length < 7) break;
        const r = new Reader(rec.segs, decoder);
        const offset = r.u32();
        const state = r.u8() & 0x03;
        const kind = r.u8();
        sheets.push({ name: readString(r, biff, 1), hidden: state !== 0, offset, kind });
        break;
      }
      case R.SST:
        sst = readSst(rec, decoder);
        break;
    }
  }

  const dateXf = xfFormat.map((f) => BUILTIN_DATE_FORMATS.has(f) || (formats.has(f) && isDateFormat(formats.get(f)!)));
  const numberCell = (ixfe: number, v: number): Cell => (dateXf[ixfe] ? serialToDate(v, date1904) : v);
  const byOffset = new Map(recs.map((r, i) => [r.offset, i]));

  const out: XlsSheet[] = [];
  for (const sh of sheets) {
    if (sh.kind !== 0) continue; // charts, macro sheets, VBA modules
    const start = byOffset.get(sh.offset);
    if (start === undefined || recs[start].type !== R.BOF) continue;
    const grid: Cell[][] = [];
    const put = (row: number, col: number, v: Cell) => {
      if (v === null || v === "") return;
      let line = grid[row];
      if (!line) grid[row] = line = [];
      line[col] = v;
    };
    let pendingString: { row: number; col: number } | null = null;
    for (let i = start + 1; i < recs.length; i++) {
      const rec = recs[i];
      if (rec.type === R.EOF || rec.type === R.BOF) break;
      const body = rec.segs[0];
      if (body.length < 6 && rec.type !== R.STRING) continue;
      const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
      const row = body.length >= 4 ? dv.getUint16(0, true) : 0;
      const col = body.length >= 4 ? dv.getUint16(2, true) : 0;
      switch (rec.type) {
        case R.LABELSST:
          if (body.length >= 10) put(row, col, sst[dv.getUint32(6, true)] ?? null);
          break;
        case R.LABEL:
        case R.RSTRING: {
          const r = new Reader(rec.segs, decoder);
          r.skip(6);
          put(row, col, readString(r, biff, 2));
          break;
        }
        case R.NUMBER:
          if (body.length >= 14) put(row, col, numberCell(dv.getUint16(4, true), dv.getFloat64(6, true)));
          break;
        case R.RK:
          if (body.length >= 10) put(row, col, numberCell(dv.getUint16(4, true), rk(dv.getUint32(6, true))));
          break;
        case R.MULRK: {
          const n = Math.floor((body.length - 6) / 6);
          for (let j = 0; j < n; j++) {
            const o = 4 + j * 6;
            put(row, col + j, numberCell(dv.getUint16(o, true), rk(dv.getUint32(o + 2, true))));
          }
          break;
        }
        case R.BOOLERR:
          if (body.length >= 8 && body[7] === 0) put(row, col, body[6] !== 0);
          break;
        case R.FORMULA: {
          if (body.length < 14) break;
          const ixfe = dv.getUint16(4, true);
          if (body[12] === 0xff && body[13] === 0xff) {
            const kind = body[6];
            if (kind === 0) pendingString = { row, col }; // value follows in a STRING record
            else if (kind === 1) put(row, col, body[8] !== 0);
          } else {
            put(row, col, numberCell(ixfe, dv.getFloat64(6, true)));
          }
          break;
        }
        case R.STRING:
          if (pendingString) {
            const r = new Reader(rec.segs, decoder);
            put(pendingString.row, pendingString.col, readString(r, biff, 2));
            pendingString = null;
          }
          break;
      }
    }
    const rows: Cell[][] = [];
    for (let r = 0; r < grid.length; r++) {
      const line = grid[r] ?? [];
      const filled: Cell[] = new Array(line.length);
      for (let c = 0; c < line.length; c++) filled[c] = line[c] ?? null;
      rows.push(filled);
    }
    out.push({ name: sh.name, hidden: sh.hidden, rows });
  }
  return out;
}
