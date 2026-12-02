import { describe, expect, it } from "vitest";
import { profileTable, suggestPairs } from "../profile";
import type { Table } from "../types";

describe("profileTable", () => {
  const t: Table = {
    name: "t",
    columns: ["Invoice #", "Customer Name", "Bill Date", "Total", "Email", "Status", "Phone", "Blank"],
    rows: Array.from({ length: 50 }, (_, i) => [
      `INV-${100 + i}`,
      `Customer ${String.fromCharCode(65 + (i % 26))} ${i}`,
      `${String((i % 28) + 1).padStart(2, "0")}/0${(i % 9) + 1}/2026`,
      `${(i * 13.5 + 100).toFixed(2)}`,
      `user${i}@example.com`,
      i % 2 ? "Paid" : "Open",
      `98${String(10000000 + i * 7919).padStart(8, "0")}`,
      null,
    ]),
  };
  const kinds = Object.fromEntries(profileTable(t).columns.map((c) => [c.name, c.kind]));
  it("detects column kinds", () => {
    expect(kinds).toEqual({
      "Invoice #": "key",
      "Customer Name": "text",
      "Bill Date": "date",
      Total: "amount",
      Email: "key",
      Status: "text",
      Phone: "key",
      Blank: "empty",
    });
  });
  it("detects day-first dates", () => {
    expect(profileTable(t).columns.find((c) => c.name === "Bill Date")!.dateOrder).toBe("dmy");
  });
  it("never pairs low-cardinality columns as identifiers", () => {
    const other: Table = { ...t, columns: t.columns.map((c) => (c === "Status" ? "State" : c)) };
    const pairs = suggestPairs(t, profileTable(t), other, profileTable(other), "names");
    expect(pairs.some((p) => p.a === "Status")).toBe(false);
    expect(pairs.find((p) => p.role === "text")?.a).toBe("Customer Name");
  });
});
