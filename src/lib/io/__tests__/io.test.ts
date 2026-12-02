import { describe, expect, it } from "vitest";
import writeXlsx from "write-excel-file/node";
import { decodeText, detectHeaderRow, parseFile, rowsToTable } from "../parse";
import { buildSheets, effectiveRows, exportWorkbook } from "../export";
import { autoConfig, runMatch, type Table } from "../../engine";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("parsing", () => {
  it("skips metadata lines above the header", async () => {
    const csv = "Account statement,,\nPeriod: April 2026,,\n,,\nDate,Narration,Amount\n01/04/2026,NEFT ACME,1000\n02/04/2026,UPI BRIGHT,250.50\n";
    const book = await parseFile("bank.csv", enc(csv));
    const t = book.sheets[0].table;
    expect(book.sheets[0].headerRow).toBe(3); // 0-based: line 4 of the file
    expect(t.columns).toEqual(["Date", "Narration", "Amount"]);
    expect(t.rows).toEqual([
      ["01/04/2026", "NEFT ACME", "1000"],
      ["02/04/2026", "UPI BRIGHT", "250.50"],
    ]);
  });
  it("guesses semicolon and tab delimiters", async () => {
    expect((await parseFile("x.csv", enc("a;b\n1;2\n"))).sheets[0].table.columns).toEqual(["a", "b"]);
    expect((await parseFile("x.tsv", enc("a\tb\n1\t2\n"))).sheets[0].table.rows).toEqual([["1", "2"]]);
  });
  it("names blank and duplicate headers", () => {
    const { table } = rowsToTable("t", [["Amount", "", "Amount"], ["1", "2", "3"]]);
    expect(table.columns).toEqual(["Amount", "Column 2", "Amount (2)"]);
  });
  it("decodes BOMs and Windows-1252", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe("café");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toBe("a");
  });
  it("keeps header row 0 for plain files", () => {
    expect(detectHeaderRow([["id", "name"], ["1", "x"]])).toBe(0);
  });
  it("reports a damaged legacy .xls instead of reading it as text", async () => {
    await expect(parseFile("old.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer)).rejects.toThrow(/could not be read\. The file may be damaged/);
  });
  it("reads every sheet of an .xlsx workbook with typed cells", async () => {
    const buffer = await (writeXlsx as unknown as (s: unknown) => { toBuffer(): Promise<Buffer> })([
      { sheet: "Invoices", data: [["Invoice No", "Amount", "Date"], ["INV-1", 1200.5, { value: new Date(Date.UTC(2026, 3, 1)), format: "yyyy-mm-dd" }]] },
      { sheet: "Notes", data: [["Note", "By"], ["hello", "me"]] },
    ]).toBuffer();
    const data = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    const book = await parseFile("book.xlsx", data);
    expect(book.sheets.map((s) => s.name)).toEqual(["Invoices", "Notes"]);
    const row = book.sheets[0].table.rows[0];
    expect(row[0]).toBe("INV-1");
    expect(row[1]).toBe(1200.5);
    expect(row[2]).toBeInstanceOf(Date);
  });
});

describe("export", () => {
  const a: Table = { name: "a.csv", columns: ["ID", "Amount"], rows: [["1001", "10"], ["1002", "20"], ["1003", "30"]] };
  const b: Table = { name: "b.csv", columns: ["Ref", "Paid"], rows: [["1001", "10"], ["1002", "25"], ["9999", "5"]] };
  const config = autoConfig(a, b, "missing-rows");
  const result = runMatch(a, b, { ...config, pairs: [...config.pairs, { a: "Amount", b: "Paid", role: "compare" }] });

  it("writes a summary and one tab per bucket", () => {
    const sheets = buildSheets({ a, b, labelA: "Ledger", labelB: "Bank", config, result, decisions: new Map() });
    expect(sheets.map((s) => s.sheet)).toEqual([
      "Summary", "Matched", "Matched with differences", "Grouped", "Needs review", "Only in Ledger", "Only in Bank",
    ]);
    const diffSheet = sheets[2].data;
    expect(diffSheet.length).toBe(2);
    expect(String((diffSheet[1] as unknown[])[3])).toBe("Amount ↔ Paid: 20 → 25");
  });
  it("applies review decisions", () => {
    const fake = { ...result, rows: [{ bucket: "review" as const, aRows: [0], bRows: [0], confidence: 0.7, diffs: [], reason: "x" }] };
    expect(effectiveRows(fake, new Map([[0, "accepted"]]))[0].bucket).toBe("matched");
    expect(effectiveRows(fake, new Map([[0, "rejected"]])).map((r) => r.bucket)).toEqual(["only_a", "only_b"]);
  });
  it("produces an .xlsx blob", async () => {
    const blob = await exportWorkbook({ a, b, labelA: "A", labelB: "B", config, result, decisions: new Map() });
    expect(blob.size).toBeGreaterThan(1000);
    const head = new Uint8Array(await blob.arrayBuffer()).slice(0, 2);
    expect([...head]).toEqual([0x50, 0x4b]);
  });
});

describe("file size limits", () => {
  it("warns about large files and refuses huge ones", async () => {
    const { checkFileSize, formatBytes, MAX_FILE_BYTES } = await import("../limits");
    expect(checkFileSize(1024)).toEqual({});
    expect(checkFileSize(60 * 1024 * 1024).warning).toMatch(/Large file \(60 MB\)/);
    expect(checkFileSize(MAX_FILE_BYTES + 1).error).toMatch(/above the 300 MB/);
    expect(formatBytes(1536)).toBe("2 KB");
  });
});
