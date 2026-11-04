import { describe, expect, it } from "vitest";
import { addDerivedColumns } from "../derive";
import type { Table } from "../types";

const t = (columns: string[], rows: (string | number | null)[][]): Table => ({ name: "t", columns, rows });

describe("derived net amount", () => {
  it.each([
    [["Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"], "Net amount (Deposit Amt. − Withdrawal Amt.)"],
    [["Date", "Particulars", "Debit", "Credit", "Balance"], "Net amount (Credit − Debit)"],
    [["Date", "Description", "Paid out", "Paid in", "Balance"], "Net amount (Paid in − Paid out)"],
    [["Date", "Details", "Money Out", "Money In"], "Net amount (Money In − Money Out)"],
    [["Date", "Dr", "Cr"], "Net amount (Cr − Dr)"],
  ])("adds one column for %j", (columns, name) => {
    const out = columns.indexOf(columns.find((c) => /withdrawal|debit|paid out|money out|^dr$/i.test(c))!);
    const inn = columns.indexOf(columns.find((c) => /deposit|credit|paid in|money in|^cr$/i.test(c))!);
    const rows = [0, 1, 2, 3].map((i) => columns.map((_, c) => (c === inn ? (i % 2 ? "1,000.50" : null) : c === out ? (i % 2 ? null : "250") : c === 0 ? "01/04/2026" : "x")));
    const { table, derived } = addDerivedColumns(t(columns, rows));
    expect(derived.map((d) => d.name)).toEqual([name]);
    expect(table.columns.at(-1)).toBe(name);
    expect(table.derived).toEqual([name]);
    expect(table.rows.map((r) => r.at(-1))).toEqual([-250, 1000.5, -250, 1000.5]);
  });

  it("leaves tables alone when both columns are filled on most rows (e.g. a trial balance)", () => {
    const rows = [["A", "10", "5"], ["B", "20", "7"], ["C", "30", "9"]];
    expect(addDerivedColumns(t(["Account", "Debit", "Credit"], rows)).derived).toEqual([]);
  });

  it("ignores balance columns and non-amount columns", () => {
    const rows = [["01/04/2026", "x", "100", "1,000"], ["02/04/2026", "y", "200", "1,200"]];
    expect(addDerivedColumns(t(["Paid On", "Payer", "Amount", "Closing Balance"], rows)).derived).toEqual([]);
  });

  it("keeps an empty row empty and does not change the input", () => {
    const input = t(["Debit", "Credit"], [["10", null], [null, null], [null, "4.10"]]);
    const { table } = addDerivedColumns(input);
    expect(table.rows.map((r) => r[2])).toEqual([-10, null, 4.1]);
    expect(input.columns).toEqual(["Debit", "Credit"]);
  });
});
