/**
 * Legacy and mislabelled formats: .xls (BIFF8 and BIFF5), .ods, HTML tables and XML
 * Spreadsheet 2003 saved as .xls, and files we must refuse with a helpful message.
 *
 * fixtures/workbook.{xls,ods} were written by LibreOffice and fixtures/workbook.expected.json
 * is what xlrd (an independent reader) sees in the .xls; see scripts/make-io-fixtures.py.
 * Record types LibreOffice never writes are covered by tiny files built here byte by byte.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Cell } from "../../engine/types";
import { readCfb } from "../cfb";
import { decodeEntities, readHtmlTables, readSpreadsheetMl, sniffText } from "../markup";
import { readOds } from "../ods";
import { parseFile, UnsupportedFileError } from "../parse";
import { isDateFormat, readXls } from "../xls";

const FIX = join(import.meta.dirname, "fixtures");
const bytesOf = (f: string) => new Uint8Array(readFileSync(join(FIX, f)));
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const text = (s: string) => ab(new TextEncoder().encode(s));
const expected = JSON.parse(readFileSync(join(FIX, "workbook.expected.json"), "utf8")) as { sheets: { name: string; rows: unknown[][] }[] };
const asJson = (v: Cell) => (v instanceof Date ? { date: v.toISOString().slice(0, 19) } : v);

function compareToOracle(sheets: { name: string; rows: Cell[][] }[]) {
  expect(sheets.map((s) => s.name)).toEqual(expected.sheets.map((s) => s.name));
  for (const exp of expected.sheets) {
    const got = sheets.find((s) => s.name === exp.name)!;
    expect(got.rows.length, exp.name).toBe(exp.rows.length);
    exp.rows.forEach((row, r) => {
      row.forEach((cell, c) => expect(asJson(got.rows[r][c] ?? null), `${exp.name} R${r + 1}C${c + 1}`).toEqual(cell));
    });
  }
}

describe(".xls written by LibreOffice (BIFF8)", () => {
  it("agrees with xlrd on every cell of every sheet", () => {
    compareToOracle(readXls(bytesOf("workbook.xls")));
  });
  it("reads as a workbook with the header found below the metadata lines", async () => {
    const book = await parseFile("statement.xls", ab(bytesOf("workbook.xls")));
    expect(book.format).toBe("Excel 97–2003 workbook (.xls)");
    const inv = book.sheets.find((s) => s.name === "Invoices")!;
    expect(inv.headerRow).toBe(2);
    expect(inv.table.columns).toEqual(["Invoice No", "Customer", "Invoice Date", "Amount", "Paid", "Double", "Label", "Share"]);
    expect(inv.table.rows[0].slice(0, 5)).toEqual(["INV-1001", "Acme Traders Pvt Ltd", new Date(Date.UTC(2026, 3, 1)), 10000, true]);
    expect(book.sheets.find((s) => s.name === "Hidden")!.hidden).toBe(true);
    expect(book.sheets.some((s) => s.name === "Empty")).toBe(false);
  });
});

describe(".ods written by LibreOffice", () => {
  it("agrees with xlrd's reading of the same workbook", () => {
    compareToOracle(readOds(bytesOf("workbook.ods")));
  });
  it("is routed by content even without the extension", async () => {
    const book = await parseFile("export", ab(bytesOf("workbook.ods")));
    expect(book.format).toBe("OpenDocument spreadsheet (.ods)");
  });
});

// ------------------------------------------------------------------ hand-built BIFF files

function record(type: number, body: number[] | Uint8Array): number[] {
  const b = [...body];
  return [type & 0xff, type >> 8, b.length & 0xff, b.length >> 8, ...b];
}
const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const f64 = (n: number) => [...new Uint8Array(new Float64Array([n]).buffer)];
const latin = (s: string) => [...s].map((c) => c.charCodeAt(0));
const utf16 = (s: string) => [...s].flatMap((c) => u16(c.charCodeAt(0)));
/** BIFF8 XLUnicodeString with a 2-byte length. */
const xlString = (s: string, wide = /[^\x00-\xff]/.test(s)) => [...u16(s.length), wide ? 1 : 0, ...(wide ? utf16(s) : latin(s))];

/** Wrap one stream in a minimal CFB v3 container (512-byte sectors, stream ≥ 4096 bytes). */
function cfb(streamName: string, stream: number[], opts: { loop?: boolean } = {}): Uint8Array {
  const data = stream.concat(new Array(Math.max(0, 4096 - stream.length)).fill(0));
  const nStream = Math.ceil(data.length / 512);
  const total = 512 + 512 * (2 + nStream);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((b, i) => (out[i] = b));
  dv.setUint16(0x18, 0x3e, true);
  dv.setUint16(0x1a, 3, true);
  dv.setUint16(0x1c, 0xfffe, true);
  dv.setUint16(0x1e, 9, true);
  dv.setUint16(0x20, 6, true);
  dv.setUint32(0x2c, 1, true); // one FAT sector
  dv.setUint32(0x30, 1, true); // directory at sector 1
  dv.setUint32(0x38, 4096, true);
  dv.setUint32(0x3c, 0xfffffffe, true);
  dv.setUint32(0x44, 0xfffffffe, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, i === 0 ? 0 : 0xffffffff, true);
  const fat = 512;
  for (let i = 0; i < 128; i++) dv.setUint32(fat + i * 4, 0xffffffff, true);
  dv.setUint32(fat, 0xfffffffd, true);
  dv.setUint32(fat + 4, 0xfffffffe, true);
  for (let s = 0; s < nStream; s++) dv.setUint32(fat + (2 + s) * 4, s === nStream - 1 ? (opts.loop ? 2 : 0xfffffffe) : 3 + s, true);
  const dir = 1024;
  const entry = (i: number, name: string, type: number, start: number, size: number) => {
    const o = dir + i * 128;
    [...name].forEach((c, k) => dv.setUint16(o + k * 2, c.charCodeAt(0), true));
    dv.setUint16(o + 0x40, (name.length + 1) * 2, true);
    out[o + 0x42] = type;
    dv.setUint32(o + 0x44, 0xffffffff, true);
    dv.setUint32(o + 0x48, 0xffffffff, true);
    dv.setUint32(o + 0x4c, type === 5 ? 1 : 0xffffffff, true);
    dv.setUint32(o + 0x74, start, true);
    dv.setUint32(o + 0x78, size, true);
  };
  entry(0, "Root Entry", 5, 0xfffffffe, 0);
  entry(1, streamName, 2, 2, data.length);
  out.set(data, 1536);
  return out;
}

/** A workbook with one sheet; `cells` are BIFF cell records for that sheet. */
function workbook(cells: number[], opts: { biff5?: boolean; codepage?: number; globals?: number[]; formats?: number[] } = {}) {
  const vers = opts.biff5 ? 0x0500 : 0x0600;
  const bof = (dt: number) => record(0x0809, [...u16(vers), ...u16(dt), ...(opts.biff5 ? [0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
  // XF 0: General; XF 1: built-in date format 14.
  const xf = (fmt: number) => record(0x00e0, [0, 0, ...u16(fmt), ...new Array(16).fill(0)]);
  const sheetName = opts.biff5 ? [4, ...latin("Data")] : [4, 0, ...latin("Data")];
  const globalsHead = [
    ...bof(0x0005),
    ...(opts.codepage ? record(0x0042, u16(opts.codepage)) : []),
    ...(opts.globals ?? []),
    ...(opts.formats ?? []),
    ...xf(0),
    ...xf(14),
  ];
  const boundsheetLen = 4 + 6 + sheetName.length; // record header + offset, state, kind + name
  const sheetOffset = globalsHead.length + boundsheetLen + 4; // + EOF record
  const globals = [...globalsHead, ...record(0x0085, [...u32(sheetOffset), 0, 0, ...sheetName]), ...record(0x000a, [])];
  expect(globals.length).toBe(sheetOffset);
  return cfb(opts.biff5 ? "Book" : "Workbook", [...globals, ...bof(0x0010), ...cells, ...record(0x000a, [])]);
}
const cellHead = (row: number, col: number, xf = 0) => [...u16(row), ...u16(col), ...u16(xf)];

describe("hand-built .xls records", () => {
  it("reads inline strings, booleans, errors, every RK encoding, dates and formula results", () => {
    const rkInt = (n: number, div100 = false) => ((n << 2) | 2 | (div100 ? 1 : 0)) >>> 0;
    const rkFloat = (n: number, div100 = false) => {
      const hi = new DataView(new Float64Array([n]).buffer).getUint32(4, true);
      return ((hi & 0xfffffffc) | (div100 ? 1 : 0)) >>> 0;
    };
    const cells = [
      ...record(0x0204, [...cellHead(0, 0), ...xlString("Name")]),
      ...record(0x0204, [...cellHead(0, 1), ...xlString("Value")]),
      ...record(0x0204, [...cellHead(1, 0), ...xlString("Ünïcode ₹ Ltd", true)]),
      ...record(0x027e, [...cellHead(1, 1), ...u32(rkInt(-1234))]),
      ...record(0x0204, [...cellHead(2, 0), ...xlString("cents")]),
      ...record(0x027e, [...cellHead(2, 1), ...u32(rkInt(123456, true))]),
      ...record(0x0204, [...cellHead(3, 0), ...xlString("float")]),
      ...record(0x027e, [...cellHead(3, 1), ...u32(rkFloat(2.5))]),
      ...record(0x0204, [...cellHead(4, 0), ...xlString("bool")]),
      ...record(0x0205, [...cellHead(4, 1), 1, 0]),
      ...record(0x0204, [...cellHead(5, 0), ...xlString("error")]),
      ...record(0x0205, [...cellHead(5, 1), 0x07, 1]),
      ...record(0x0204, [...cellHead(6, 0), ...xlString("date")]),
      ...record(0x0203, [...cellHead(6, 1, 1), ...f64(46113)]), // 2026-04-01 with XF 1 (format 14)
      ...record(0x0204, [...cellHead(7, 0), ...xlString("mulrk")]),
      ...record(0x00bd, [...u16(8), ...u16(1), ...u16(0), ...u32(rkInt(7)), ...u16(0), ...u32(rkInt(8)), ...u16(2)]),
      ...record(0x0204, [...cellHead(9, 0), ...xlString("formula bool")]),
      ...record(0x0006, [...cellHead(9, 1), 1, 0, 1, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0]),
      ...record(0x0204, [...cellHead(10, 0), ...xlString("formula empty")]),
      ...record(0x0006, [...cellHead(10, 1), 3, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0]),
    ];
    const [sheet] = readXls(workbook(cells));
    expect(sheet.name).toBe("Data");
    expect(sheet.rows).toEqual([
      ["Name", "Value"],
      ["Ünïcode ₹ Ltd", -1234],
      ["cents", 1234.56],
      ["float", 2.5],
      ["bool", true],
      ["error"], // error cells are empty; rows keep no trailing empties
      ["date", new Date(Date.UTC(2026, 3, 1))],
      ["mulrk"],
      [null, 7, 8],
      ["formula bool", true],
      ["formula empty"],
    ]);
  });

  it("joins a shared string split across a CONTINUE record that switches to UTF-16", () => {
    // SST with one string: "AB" compressed in the SST record, then "₹C" as UTF-16 in a CONTINUE.
    const sst = record(0x00fc, [...u32(1), ...u32(1), ...u16(4), 0, ...latin("AB")]);
    const cont = record(0x003c, [1, ...utf16("₹C")]);
    const cells = record(0x00fd, [...cellHead(0, 0), ...u32(0)]);
    const [sheet] = readXls(workbook(cells, { globals: [...sst, ...cont] }));
    expect(sheet.rows).toEqual([["AB₹C"]]);
  });

  it("reads custom date formats and leaves numbers in other formats alone", () => {
    expect(isDateFormat("dd/mm/yyyy")).toBe(true);
    expect(isDateFormat('[$-409]d-mmm-yyyy;@')).toBe(true);
    expect(isDateFormat("hh:mm")).toBe(true);
    expect(isDateFormat("[h]:mm")).toBe(false);
    expect(isDateFormat('#,##0.00 "Dr"')).toBe(false);
    expect(isDateFormat("0%")).toBe(false);
    expect(isDateFormat("General")).toBe(false);
  });

  it("reads BIFF5 (Excel 95) byte strings in the workbook's code page", () => {
    // "Привет" in Windows-1251.
    const privet = [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2];
    const cells = [
      ...record(0x0204, [...cellHead(0, 0), ...u16(privet.length), ...privet]),
      ...record(0x0203, [...cellHead(0, 1), ...f64(42.5)]),
    ];
    const [sheet] = readXls(workbook(cells, { biff5: true, codepage: 1251 }));
    expect(sheet.rows).toEqual([["Привет", 42.5]]);
  });

  it("refuses password-protected workbooks with a clear message", async () => {
    const book = workbook([], { globals: record(0x002f, [0, 0, 0, 0]) });
    await expect(parseFile("locked.xls", ab(book))).rejects.toThrow(/password-protected/);
  });

  it("fails cleanly on a damaged file whose sector chain loops", async () => {
    const book = cfb("Workbook", record(0x0809, [0, 6, 5, 0]), { loop: true });
    expect(() => readCfb(book).read("Workbook")).toThrow(/damaged/);
    await expect(parseFile("broken.xls", ab(book))).rejects.toBeInstanceOf(UnsupportedFileError);
  });

  it("does not hang or crash on truncated files", async () => {
    const full = bytesOf("workbook.xls");
    for (const n of [512, 1500, 4096, 20000, 100000]) {
      await parseFile("cut.xls", ab(full.slice(0, n))).catch((e) => expect(e).toBeInstanceOf(UnsupportedFileError));
    }
  });
});

// ------------------------------------------------------------------ text pretending to be Excel

describe("HTML tables saved as .xls", () => {
  const html = `<!DOCTYPE html><html><head><title>Statement</title><style>td{color:red}</style>
    <script>var x = "<table><tr><td>not data</td></tr></table>";</script></head><body>
    <table class="layout"><tr><td>Account: 001234&nbsp;5678</td></tr></table>
    <table border="1">
      <thead><tr><th>Date</th><th>Narration</th><th>Withdrawal&nbsp;Amt.</th><th>Deposit Amt.</th></tr></thead>
      <tbody>
        <tr><td>01/04/26</td><td>NEFT CR-ACME&amp;CO<br>INV1023</td><td></td><td>10,000.00</td></tr>
        <tr><td>02/04/26</td><td colspan="2">ATM WDL &#8377; &#x20B9;</td><td></td></tr>
      </tbody>
    </table></body></html>`;
  it("detects HTML and reads each table, ignoring scripts", () => {
    expect(sniffText(html)).toBe("html");
    const sheets = readHtmlTables(html);
    expect(sheets.map((s) => s.name)).toEqual(["Table 1", "Table 2"]);
    expect(sheets[0].rows).toEqual([["Account: 001234 5678"]]);
    expect(sheets[1].rows).toEqual([
      ["Date", "Narration", "Withdrawal Amt.", "Deposit Amt."],
      ["01/04/26", "NEFT CR-ACME&CO INV1023", null, "10,000.00"],
      ["02/04/26", "ATM WDL ₹ ₹", null, null],
    ]);
  });
  it("picks the data table and says the file was HTML", async () => {
    const book = await parseFile("statement.xls", text(html));
    expect(book.format).toBe("HTML table saved as .xls");
    const data = book.sheets.find((s) => s.table.columns.includes("Narration"))!;
    expect(data.table.rows).toHaveLength(2);
  });
  it("decodes entities", () => {
    expect(decodeEntities("A &amp; B &lt;3&gt; &#39;x&#39; &unknown; &#x1F600;")).toBe("A & B <3> 'x' &unknown; 😀");
  });
});

describe("XML Spreadsheet 2003 saved as .xls", () => {
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Ledger">
  <Table>
   <Row><Cell><Data ss:Type="String">Voucher</Data></Cell><Cell><Data ss:Type="String">Date</Data></Cell><Cell><Data ss:Type="String">Amount</Data></Cell><Cell><Data ss:Type="String">Cleared</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">V&amp;1</Data></Cell><Cell><Data ss:Type="DateTime">2026-04-01T00:00:00.000</Data></Cell><Cell><Data ss:Type="Number">1234.5</Data></Cell><Cell><Data ss:Type="Boolean">1</Data></Cell></Row>
   <Row ss:Index="4"><Cell ss:Index="3"><Data ss:Type="Number">-7</Data></Cell></Row>
  </Table>
 </Worksheet>
</Workbook>`;
  it("reads typed cells, row and cell indexes", async () => {
    expect(sniffText(xml)).toBe("spreadsheetml");
    expect(readSpreadsheetMl(xml)[0].rows).toEqual([
      ["Voucher", "Date", "Amount", "Cleared"],
      ["V&1", new Date(Date.UTC(2026, 3, 1)), 1234.5, true],
      [],
      [null, null, -7],
    ]);
    const book = await parseFile("ledger.xls", text(xml));
    expect(book.format).toBe("XML Spreadsheet 2003 saved as .xls");
    expect(book.sheets[0].name).toBe("Ledger");
    expect(book.sheets[0].table.rows).toHaveLength(2);
  });
});

describe("other mislabelled and unsupported files", () => {
  it("reads tab-separated text saved as .xls", async () => {
    const book = await parseFile("export.xls", text("Ref\tAmount\nA1\t10\nA2\t20\n"));
    expect(book.format).toBe("Tab-separated text saved as .xls");
    expect(book.sheets[0].table.rows).toEqual([["A1", "10"], ["A2", "20"]]);
  });
  it.each([
    ["statement.pdf", "%PDF-1.7\n...", /PDF/],
    ["sheet.numbers", "PK\u0003\u0004....", /Numbers/],
    ["book.xlsb", "PK\u0003\u0004....", /xlsb/],
    ["blob.csv", "\u0000\u0001\u0002\u0000\u0000binary\u0000\u0000", /does not look like a spreadsheet/],
    ["empty.csv", "", /empty/],
    ["notreally.xlsx", "PK\u0003\u0004 not a real zip", /could not be read as an Excel workbook/],
  ])("%s gives a helpful message", async (name, content, message) => {
    await expect(parseFile(name, text(content))).rejects.toThrow(message);
  });
});
